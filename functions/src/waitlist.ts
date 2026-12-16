import * as functions from "firebase-functions/v2";
import { requireQuota, takeQuota, callerIp, HOUR_MS, DAY_MS } from "./lib/callerQuota";
import { FieldValue } from "firebase-admin/firestore";
import * as admin from "firebase-admin";

import { sendEmail } from "./reminders";
import { renderEmailHtml, BASE_URL, escapeHtml } from "./emailStyles";
import { validated } from "./lib/validated";
import { joinWaitlistSchema } from "./schemas/reminderWaitlist";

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
            const waitlist = poolData?.waitlist || [];

            // Check if already on waitlist
            const isAlreadyOnList = waitlist.some((entry: any) =>
                String(entry?.email ?? "").toLowerCase() === email.toLowerCase()
            );

            if (isAlreadyOnList) {
                throw new functions.https.HttpsError("already-exists", "You are already on the waitlist.");
            }

            // The list lives on the pool document, which has a 1 MiB limit, and
            // every released square mails the whole list.
            if (waitlist.length >= MAX_WAITLIST) {
                throw new functions.https.HttpsError("resource-exhausted", "The waitlist for this pool is full.");
            }

            const entry = {
                name: name.trim(),
                email: email.trim(),
                timestamp: Date.now(),
                userId: request.auth?.uid || null // Optional: link to user if logged in
            };

            t.update(poolRef, {
                waitlist: FieldValue.arrayUnion(entry),
                updatedAt: FieldValue.serverTimestamp()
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

import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { notifyWaitlist } from "./reminders";
import { GameState } from "./types";
import { SQUARE_PRIVATE } from "./squarePrivate";

export const onSquareReleased = onDocumentUpdated("pools/{poolId}", async (event) => {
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

    // Clean up PII for released squares regardless of how they were released.
    // (Safe to run even if a release path already deleted the doc.)
    if (releasedSquaresCount > 0) {
        const cleanupDb = admin.firestore();
        await Promise.all(releasedIds.map(id =>
            cleanupDb.collection("pools").doc(event.params.poolId)
                .collection(SQUARE_PRIVATE).doc(String(id)).delete()
                .catch(err => console.error(`[SquarePrivate cleanup] Failed for #${id}:`, err))
        ));
    }

    if (!after.waitlist || after.waitlist.length === 0) return;

    if (releasedSquaresCount > 0) {
        console.log(`[Waitlist] Detected ${releasedSquaresCount} released squares in pool ${event.params.poolId}. Notifying waitlist...`);
        const db = admin.firestore();
        try {
            await notifyWaitlist(db, after, releasedSquaresCount);

            // Note: If you want to automatically clear the waitlist or handle queuing logic,
            // that logic could be added here. Currently, notifyWaitlist just sends emails.
        } catch (e) {
            console.error(`[Waitlist] Error notifying waitlist for pool ${event.params.poolId}:`, e);
        }
    }
});
