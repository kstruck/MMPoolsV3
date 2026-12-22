import * as functions from "firebase-functions/v2";
import { requireQuota, takeQuota, callerIp, HOUR_MS, DAY_MS } from "./lib/callerQuota";
import * as admin from "firebase-admin";

import { onDocumentDeleted, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { sendEmail, notifyWaitlist } from "./reminders";
import { renderEmailHtml, BASE_URL, escapeHtml } from "./emailStyles";
import { validated } from "./lib/validated";
import { joinWaitlistSchema } from "./schemas/reminderWaitlist";
import { WAITLIST, waitlistEntryId, legacyWaitlist, getWaitlist } from "./lib/waitlistEntries";
import { GameState } from "./types";
import { SQUARE_PRIVATE } from "./squarePrivate";

/** One full grid's worth of people waiting for one full grid. */
export const MAX_WAITLIST = 100;

export const joinWaitlist = validated(
    // PUBLIC (guest flow): strict { poolId, name, email } is the gate.
    { schema: joinWaitlistSchema, label: "joinWaitlist", auth: "public", appCheck: "monitor" },
    async (input, request) => {
    const db = admin.firestore();
    const { poolId, name, email } = input;

    // PUBLIC, and it mails an address the caller typed. Without a limit it was
    // an open mailer: any script could send our confirmation to any inbox.
    const tooMany = "Too many waitlist requests. Try again later.";
    await requireQuota(db, [
        { bucket: "waitlist:ip", key: callerIp(request), max: 10, windowMs: HOUR_MS },
    ], tooMany);

    const poolRef = db.collection("pools").doc(poolId);
    let poolName = "March Melee Pool"; // Default

    try {
        await db.runTransaction(async (t) => {
            const doc = await t.get(poolRef);
            if (!doc.exists) {
                throw new functions.https.HttpsError("not-found", "Pool not found.");
            }

            const poolData = doc.data();
            // Only a squares grid has a waitlist. No `type` means squares: the
            // field did not exist when the app was squares-only.
            if ((poolData?.type || "SQUARES") !== "SQUARES") {
                throw new functions.https.HttpsError("failed-precondition", "This pool does not have a waitlist.");
            }
            poolName = poolData?.name || poolName;

            // Private entries, plus the old public array until it is migrated.
            const privateEntries = await t.get(poolRef.collection(WAITLIST).select());
            const ids = new Set([
                ...legacyWaitlist(poolData).map((e) => waitlistEntryId(e.email)),
                ...privateEntries.docs.map((d) => d.id),
            ]);
            const entryId = waitlistEntryId(email);

            if (ids.has(entryId)) {
                throw new functions.https.HttpsError("already-exists", "You are already on the waitlist.");
            }

            // Every released square mails the whole list.
            if (ids.size >= MAX_WAITLIST) {
                throw new functions.https.HttpsError("resource-exhausted", "The waitlist for this pool is full.");
            }

            t.create(poolRef.collection(WAITLIST).doc(entryId), {
                name: name.trim(),
                email: email.trim(),
                timestamp: Date.now(),
                userId: request.auth?.uid || null // Optional: link to user if logged in
            });
        });

        // The recipient's limit is taken HERE, for a join that really happened.
        // Taken up front, five calls with a made-up pool id would have locked
        // somebody else's address out of every waitlist for a day (codex r2).
        // Over the limit the join still stands; only the email is skipped.
        if (!(await takeQuota(db, [{ bucket: "waitlist:to", key: email, max: 5, windowMs: DAY_MS }]))) {
            return { success: true };
        }

        // Send Confirmation Email
        const subject = `You're on the Waitlist: ${poolName}`;
        const body = `
            <p>Hi ${escapeHtml(name)},</p>
            <p>You have successfully joined the waitlist for <strong>${escapeHtml(poolName)}</strong>.</p>
            <p>If a square becomes available, we will notify you immediately via email.</p>
        `;
        const html = renderEmailHtml("Waitlist Confirmed", body, `${BASE_URL}/pool/${encodeURIComponent(poolId)}`, "View Pool");

        // Fire and forget email (don't block response) - checking promise for clean logs though
        sendEmail(db, email, subject, html, { poolId, reason: 'WAITLIST_JOIN' })
            .catch(err => console.error("Failed to send waitlist confirmation email:", err));

        return { success: true };
    } catch (error: any) {
        console.error("Could not join the waitlist", error);
        if (error instanceof functions.https.HttpsError) {
            throw error;
        }
        throw new functions.https.HttpsError("internal", "Failed to join waitlist.");
    }
    },
);

/** After this long "squares are available" is old news, and the retries stop. */
const NOTIFY_WITHIN_MS = HOUR_MS;

/**
 * `retry: true`: the waitlist is now a separate read, which can fail. Everything
 * here is safe to run twice: the clean-up asks the live grid, and each email has
 * a send-once key.
 */
export const onSquareReleased = onDocumentUpdated({ document: "pools/{poolId}", retry: true }, async (event) => {
    if (!event.data) return;

    const before = event.data.before.data() as GameState;
    const after = event.data.after.data() as GameState;

    if (!before.squares || !after.squares) return;

    // Determine which squares went from owned -> unowned.
    const releasedIds: number[] = [];
    for (let i = 0; i < 100; i++) {
        const ownerBefore = before.squares[i]?.owner;
        const ownerAfter = after.squares[i]?.owner;
        if (ownerBefore && !ownerAfter) {
            releasedIds.push(before.squares[i].id);
        }
    }
    // Before any read: this runs on every write to every pool.
    if (releasedIds.length === 0) return;

    const db = admin.firestore();
    const { poolId } = event.params;
    const poolRef = db.collection("pools").doc(poolId);

    // Clean up PII for released squares regardless of how they were released.
    // (Safe to run even if a release path already deleted the doc.) Only where
    // the square is STILL free: on a late or repeated run somebody may have
    // claimed it, and the document is then theirs.
    await db.runTransaction(async (t) => {
        const live = (await t.get(poolRef)).data() as GameState | undefined;
        const taken = new Set((live?.squares ?? []).filter((s) => s.owner).map((s) => s.id));
        for (const id of releasedIds) {
            if (!taken.has(id)) t.delete(poolRef.collection(SQUARE_PRIVATE).doc(String(id)));
        }
    }).catch((err) => console.error(`[SquarePrivate cleanup] Failed for pool ${poolId}:`, err));

    if (Date.now() - Date.parse(event.time) > NOTIFY_WITHIN_MS) {
        console.error(`[Waitlist] Gave up notifying the waitlist of pool ${poolId}: the release is too old.`);
        return;
    }
    const people = await getWaitlist(db, poolId, after);
    await notifyWaitlist(db, { id: poolId, name: after.name }, people, releasedIds.length, event.id);
});

/**
 * Firestore keeps the subcollections of a deleted document. Names, emails and
 * phone numbers must not outlive their pool.
 */
export const onPoolDeleted = onDocumentDeleted({ document: "pools/{poolId}", retry: true }, async (event) => {
    const db = admin.firestore();
    const poolRef = db.collection("pools").doc(event.params.poolId);
    // A pool put back from a backup before a late run of this event.
    if ((await poolRef.get()).exists) return;
    for (const sub of [WAITLIST, SQUARE_PRIVATE]) await db.recursiveDelete(poolRef.collection(sub));
});
