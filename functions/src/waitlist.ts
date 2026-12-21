import * as functions from "firebase-functions/v2";
import { requireQuota, takeQuota, callerIp, HOUR_MS, DAY_MS } from "./lib/callerQuota";
import * as admin from "firebase-admin";

import { sendEmail } from "./reminders";
import { renderEmailHtml, BASE_URL, escapeHtml } from "./emailStyles";
import { validated } from "./lib/validated";
import { joinWaitlistSchema } from "./schemas/reminderWaitlist";
import { WAITLIST, waitlistEntryId, legacyWaitlist, privateWaitlist, mergeWaitlists } from "./lib/waitlistStore";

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

            // PLAN-WAITLIST-PRIVACY: one private document for each person. Until
            // the migration has run, some people are still in the old array on
            // the pool document, so the duplicate check and the limit count both.
            const entryRef = poolRef.collection(WAITLIST).doc(waitlistEntryId(email));
            const privSnap = await t.get(poolRef.collection(WAITLIST));
            const waitlist = mergeWaitlists(privateWaitlist(privSnap.docs), legacyWaitlist(poolData));

            const wanted = waitlistEntryId(email);
            // By id as well: a document at this id is a duplicate even if its
            // stored email is not usable (privateWaitlist drops those).
            if (privSnap.docs.some((d) => d.id === wanted)
                || waitlist.some((entry) => waitlistEntryId(entry.email) === wanted)) {
                throw new functions.https.HttpsError("already-exists", "You are already on the waitlist.");
            }

            // Every released square mails the whole list.
            if (waitlist.length >= MAX_WAITLIST) {
                throw new functions.https.HttpsError("resource-exhausted", "The waitlist for this pool is full.");
            }

            // No write to the pool document: a join no longer runs the pool
            // triggers, and the address never reaches the public document.
            t.create(entryRef, {
                name: name.trim(),
                email: email.trim(),
                timestamp: Date.now(),
                userId: request.auth?.uid || null, // links the entry to an account when signed in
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
        console.error("Error joining waitlist:", error);
        if (error instanceof functions.https.HttpsError) {
            throw error;
        }
        throw new functions.https.HttpsError("internal", "Failed to join waitlist.");
    }
    },
);

import { onDocumentUpdated, onDocumentDeleted } from "firebase-functions/v2/firestore";
import { notifyWaitlist } from "./reminders";
import { GameState } from "./types";
import { SQUARE_PRIVATE } from "./squarePrivate";

/**
 * `retry: true` (PLAN-WAITLIST-PRIVACY §2). The list is read from the private
 * subcollection now, and that read can fail where the old list could not (it
 * came with the event). So a failed read, or a failed email, throws and the
 * event runs again. Each email carries a send-once key made from the event id
 * and the entry id, so a second run sends nothing to whoever already got one.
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
    const releasedSquaresCount = releasedIds.length;
    // This trigger runs on EVERY pool write: nothing below reads anything
    // unless a square was released.
    if (releasedSquaresCount === 0) return;

    const db = admin.firestore();
    const poolRef = db.collection("pools").doc(event.params.poolId);

    // Clean up PII for released squares regardless of how they were released.
    // (Safe to run even if a release path already deleted the doc.)
    await Promise.all(releasedIds.map(id =>
        poolRef.collection(SQUARE_PRIVATE).doc(String(id)).delete()
            .catch(err => console.error(`[SquarePrivate cleanup] Failed for #${id}:`, err))
    ));

    // A failure here throws, and the event is retried.
    const privSnap = await poolRef.collection(WAITLIST).get();
    const entries = mergeWaitlists(privateWaitlist(privSnap.docs), legacyWaitlist(event.data.after.data()));
    if (entries.length === 0) return;

    console.log(`[Waitlist] Detected ${releasedSquaresCount} released squares in pool ${event.params.poolId}. Notifying ${entries.length} on the waitlist...`);
    await notifyWaitlist(db, { ...after, id: event.params.poolId }, entries, releasedSquaresCount, { sendKey: `waitlist-${event.id}` });
});

/**
 * PLAN-WAITLIST-PRIVACY D3 = A. Firestore does not delete subcollections with
 * their document, so a deleted pool would leave its waitlist and its players'
 * contact details (`squarePrivate`) behind. Deletes them in pages; a second run
 * finds nothing and does no harm. Pools deleted before this trigger existed are
 * not touched.
 */
export const onPoolDeleted = onDocumentDeleted({ document: "pools/{poolId}", retry: true }, async (event) => {
    const db = admin.firestore();
    const poolRef = db.collection("pools").doc(event.params.poolId);
    for (const sub of [WAITLIST, SQUARE_PRIVATE]) {
        await deleteInPages(db, poolRef.collection(sub));
    }
});

const DELETE_PAGE = 300;

export async function deleteInPages(db: admin.firestore.Firestore, col: admin.firestore.CollectionReference): Promise<number> {
    let deleted = 0;
    for (;;) {
        const snap = await col.limit(DELETE_PAGE).get();
        if (snap.empty) return deleted;
        const batch = db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        deleted += snap.size;
    }
}
