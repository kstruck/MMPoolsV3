
import * as functions from "firebase-functions/v2";
import { maskEmail } from "./lib/maskPii";
import { FieldValue } from "firebase-admin/firestore";
import * as admin from "firebase-admin";
// Fixed imports
import { GameState, NotificationLog, Square, AuditLogEvent, Pool, PlayoffPool, PropsPool, AuditEventType, PlayoffEntry, BracketPool, User, BracketEntry, NFLGame, NFLPickemPool, NFLSurvivorPool, NFLMarginPool, NFLPickemEntry, SurvivorEntry, MarginEntry, WaitlistEntry } from "./types";
import { renderEmailHtml, BASE_URL, escapeHtml } from "./emailStyles";
import { isOptedOut, buildUnsubUrl, getPrefs, EmailCategory } from "./emailPrefs";
import { courierAuthToken, sendCourierSMS } from "./notifications/smsService";
import {
    DeliveryTally, DeliveryOutcome, newDeliveryTally, recordDelivery, recordPoolError,
} from "./lib/deliveryTally";
import { getSquarePrivateMap, getSquareEmails } from "./squarePrivate";
import { withHeartbeat } from "./lib/heartbeat";
import { reminderPassVerdict } from "./lib/heartbeatVerdicts";
import {
    effectiveLockSettings, usesWeeklyHardLock, resolveHardWeekLock, frozenHardLockFor, ensureHardLockFreezeForPoolDoc,
    effectiveWeekLockAt,
} from "./lib/effectiveLock";
import { nflReminderTier, nflNonPickerUids } from "./lib/nflNonPickers";
import { usesWeeklyLock, gameHasStarted } from "./shared/nflLockMode";
import { playoffLockAt } from "./shared/playoffRules";
import type { MemberRecord } from "./shared/memberRecord";
import { poolIsOver, type SettleablePool } from "./lib/settlement";



// --- HELPERS ---

/**
 * Sends an email by writing to the /mail collection (triggered by EmailJS or other service).
 * Honors unsubscribe opt-outs and injects the per-recipient unsubscribe link
 * (templates carry a {{UNSUB_URL}} placeholder in the footer).
 *
 * Returns its outcome and records it in `tally` when one is passed. It still
 * never throws — a failed reminder email must not take down the pass — but the
 * failure is no longer invisible. `skipped` (no address, opted out) is NOT a
 * failure; see lib/deliveryTally.ts. Callers outside the reminder pass pass no
 * tally and are unaffected.
 */
export async function sendEmail(
    db: admin.firestore.Firestore,
    to: string,
    subject: string,
    html: string,
    context?: Record<string, unknown>,
    tally?: DeliveryTally,
): Promise<DeliveryOutcome> {
    if (!to || !to.includes('@')) {
        console.warn(`Skipping email to invalid address: ${maskEmail(to)}`);
        return recordDelivery(tally, 'skipped');
    }

    try {
        // Opt-out check + unsubscribe link. Fail-open: if this infra is ever
        // unavailable, deadline/payment emails still go out — a broken
        // unsubscribe store must never silently suppress critical mail.
        let unsubUrl: string | null = null;
        try {
            // Transactional mail (password resets, payment receipts) is exempt from
            // marketing opt-out — flag via context.transactional
            if (!context?.transactional && await isOptedOut(db, to)) {
                console.log(`Skipping email to ${maskEmail(to)}: recipient has unsubscribed`);
                return recordDelivery(tally, 'skipped');
            }
            // Per-category opt-out (senders tag mail via context.category).
            const category = context?.category as EmailCategory | undefined;
            if (!context?.transactional && category) {
                const prefs = await getPrefs(db, to);
                if (prefs.categories[category] === false) {
                    console.log(`Skipping email to ${maskEmail(to)}: opted out of '${category}' emails`);
                    return recordDelivery(tally, 'skipped');
                }
            }
            unsubUrl = await buildUnsubUrl(db, to);
        } catch (prefError) {
            console.warn("Unsubscribe infra unavailable — sending without opt-out check:", prefError);
        }
        const finalHtml = unsubUrl ? html.replace(/\{\{UNSUB_URL\}\}/g, unsubUrl) : html;

        // `idempotencyKey` (optional) makes the enqueue once-only: the mail doc is
        // CREATED under that id, so a retry after a crash between the enqueue and
        // the caller's own progress stamp finds it and sends nothing (qodo #4 on
        // #715, "settled members can receive repeat emails"). It is not stored.
        const { idempotencyKey, ...mailContext } = context ?? {};
        const mailDoc = {
            to,
            message: {
                // One line, always: pool and player names reach this text.
                subject: subject.replace(/[\r\n]+/g, ' '),
                html: finalHtml,
            },
            ...mailContext, // e.g. poolId, reason
            createdAt: FieldValue.serverTimestamp(),
        };
        if (typeof idempotencyKey === 'string' && idempotencyKey) {
            const mailRef = db.collection("mail").doc(idempotencyKey.replace(/\//g, '_'));
            try {
                await mailRef.create(mailDoc);
            } catch (createError) {
                const code = (createError as { code?: unknown }).code;
                if (code !== 6 && code !== 'already-exists') throw createError;
                // Queued by an earlier attempt. Normally that means delivered, or on
                // its way, and a retry must not send a second copy — 'skipped'.
                // BUT the mail extension stamps `delivery.state: 'ERROR'` when it
                // gave up, and that mail never reached anyone (qodo #2 on #720):
                // treating it as done would stamp the member notified for ever.
                // DELETE it and CREATE it afresh rather than overwrite: whether the
                // extension reacts to an update is not something this code can
                // verify (codex), but a brand-new document is a create under any
                // trigger. Not atomic, and it need not be — a crash between the two
                // leaves no document, and the next retry simply creates it.
                const existing = (await mailRef.get()).data() as { delivery?: { state?: string } } | undefined;
                if (existing?.delivery?.state === 'ERROR') {
                    await mailRef.delete();
                    try {
                        await mailRef.create(mailDoc);
                    } catch (recreateError) {
                        const recreateCode = (recreateError as { code?: unknown }).code;
                        if (recreateCode !== 6 && recreateCode !== 'already-exists') throw recreateError;
                        // A concurrent attempt re-created it between the delete and here.
                        return recordDelivery(tally, 'skipped');
                    }
                    console.log(`Email to ${maskEmail(to)} had failed delivery (${idempotencyKey}); re-queued`);
                    return recordDelivery(tally, 'queued');
                }
                console.log(`Email to ${maskEmail(to)} already queued (${idempotencyKey}); not re-sending`);
                return recordDelivery(tally, 'skipped');
            }
        } else {
            await db.collection("mail").add(mailDoc);
        }
        console.log(`Email queued for ${maskEmail(to)}: ${subject}`);
        return recordDelivery(tally, 'queued');
    } catch (error) {
        console.error("Error queuing email:", error);
        return recordDelivery(tally, 'failed');
    }
}

/**
 * Idempotency check: Creates a notification log if it doesn't exist.
 * Returns true if created (should send), false if already exists (skip).
 */
async function createNotificationOnce(db: admin.firestore.Firestore, dedupeKey: string, logData: Omit<NotificationLog, 'id'>): Promise<boolean> {
    const ref = db.collection("notifications").doc(dedupeKey);

    try {
        await db.runTransaction(async (t) => {
            const doc = await t.get(ref);
            if (doc.exists) {
                throw new Error("ALREADY_SENT");
            }
            t.set(ref, { ...logData, id: dedupeKey });
        });
        return true;
    } catch (e: unknown) {
        const error = e as Error;
        if (error.message === "ALREADY_SENT") {
            return false;
        }
        throw e;
    }
}

async function logAudit(db: admin.firestore.Firestore, poolId: string, message: string, type: AuditEventType, payload?: Record<string, unknown>) {
    const auditRef = db.collection("pools").doc(poolId).collection("audit").doc();
    const event: AuditLogEvent = {
        id: auditRef.id,
        poolId,
        timestamp: Date.now(),
        type,
        message,
        severity: "INFO",
        actor: { uid: "SYSTEM", role: "SYSTEM", label: "SmartReminders" },
        // Left out when absent: Firestore refuses `undefined`, and the error
        // used to skip whatever came after the log line (the host's email).
        ...(payload && { payload }),
        ...(payload?.dedupeKey ? { dedupeKey: payload.dedupeKey as string } : {}),
    };
    await auditRef.set(event);
}

// --- SCHEDULED REMINDER LOGIC ---

// --- WHICH CHECKS A POOL GETS ---

export type ReminderCheck = 'SQUARES_PAYMENT' | 'SQUARES_LOCK' | 'PLAYOFF' | 'BRACKET' | 'NFL_NON_PICKER';

/** The fields of a pool document that decide its reminder checks. */
export interface ReminderRoutedPool extends SettleablePool {
    type?: unknown;
    reminders?: { payment?: { enabled?: unknown } | null; lock?: { enabled?: unknown } | null } | null;
}

/**
 * The reminder checks `runReminders` runs for one pool, in order.
 *
 * A pool that is over — cancelled, closed by any route, settled or finalized
 * (`poolIsOver`) — gets NO playoff pre-lock notice and NO bracket 24h / 1h /
 * locked notice. Each of those tells a member to act on a pool that takes no
 * more action. Before this, only the NFL non-picker check asked the question
 * (#723's audit left the other four unread), so a cancelled playoff or bracket
 * pool with a lock time still ahead of it emailed every member on schedule.
 * Those two checks send notices; the only things they write are their own
 * already-sent markers and the audit line for the send.
 *
 * Three checks are deliberately NOT gated here:
 *  - NFL_NON_PICKER carries its own `poolIsOver` return, placed after the
 *    `season` check it has always had. It is still dispatched so that one
 *    place owns that rule.
 *  - SQUARES_LOCK and SQUARES_PAYMENT are unchanged. Besides emailing, the
 *    lock check AUTO-LOCKS the grid and draws its digits, and the payment
 *    check AUTO-RELEASES unpaid squares. Withholding either on a finished
 *    pool changes what is written to a production pool, so it takes a
 *    PLAN-*.md (mmp-change-control §1; qodo #1 on #726) and a product
 *    decision that has not been made.
 */
export function reminderChecksFor(pool: ReminderRoutedPool): ReminderCheck[] {
    // Spelled `pool.type === '<TYPE>'` on purpose: scanBounds.test.ts reads this
    // file for exactly that text to prove every dispatched type is also in the
    // q1 union query of runReminders.
    const over = poolIsOver(pool);
    if (pool.type === 'SQUARES' || pool.type === 'PROPS' || !pool.type) {
        const checks: ReminderCheck[] = [];
        if (!pool.reminders) return checks;
        if (pool.reminders.payment?.enabled && pool.type === 'SQUARES') checks.push('SQUARES_PAYMENT');
        if (pool.reminders.lock?.enabled && (pool.type === 'SQUARES' || !pool.type)) checks.push('SQUARES_LOCK');
        return checks;
    }
    if (pool.type === 'NFL_PLAYOFFS') return over ? [] : ['PLAYOFF'];
    if (pool.type === 'BRACKET') return over ? [] : ['BRACKET'];
    if (pool.type === 'NFL_PICKEM' || pool.type === 'NFL_SURVIVOR' || pool.type === 'NFL_MARGIN') return ['NFL_NON_PICKER'];
    return [];
}

// Cadence: every 15 minutes. The reminder tiers are hour-granularity windows
// (T-24h..T-18h and T-4h..T-0h — lib/nflNonPickers.ts), so 5-minute polling bought no earlier delivery
// — it just ran the whole-collection pool scan 3x as often. Kevin's call,
// 2026-07-23, after #262 memoized the per-pool NFL week lookup. A 15-minute
// cadence still lands every reminder inside its multi-hour window; see
// PLAN-READS-RUNREMINDERS.md §4.
//
// ⚠️ `secrets: [courierAuthToken]` is NEW and it is a BEHAVIOUR CHANGE, not
// housekeeping (codex r2, P2). Gen-2 functions only see a secret they bind, and
// this job never bound it — so `courierAuthToken.value()` has always been empty
// here and **every SMS reminder this job tried to send has silently not been
// sent**, for as long as the job has existed. Nothing surfaced it because
// `sendCourierSMS`'s boolean had no reader; adding the reader is what exposed
// it. The secret itself already exists (userManagement binds it), so this adds
// no new deploy prerequisite. On deploy, SMS reminders start actually going out
// to members who have a phone number and have opted in. Reverting is deleting
// this one option — the job keeps working, minus SMS.
//
// SIZING (item 14, PLAN-AUDIT-BACKEND-RESIDUE §1): 540s/512MiB. This job had NO
// explicit sizing, so it ran on the Gen-2 default of 60 SECONDS — and the shape
// of that failure is the reason the audit named this job specifically. It scans
// the bounded pool union above and then SENDS email and SMS per pool, so the
// wall lands mid-send: some members notified, some not, and the only trace is a
// timeout with no indication that anything was half-delivered.
// 540s/512MiB is the repo's ceiling for a scan-and-write job — the same values
// nflFinalizeSweepJob and recomputeGlobalStatsDaily carry. It stays under the
// 900s cadence gap, so two runs still cannot overlap.
export const runReminders = functions.scheduler.onSchedule(
    { schedule: "every 15 minutes", timeoutSeconds: 540, memory: "512MiB", secrets: [courierAuthToken] },
    withHeartbeat('runReminders', async () => {
    const db = admin.firestore();
    const now = Date.now();
    let failedPools = 0;
    const delivery = newDeliveryTally();
    console.log(`[runReminders] Starting reminder check at ${new Date(now).toISOString()}`);
    // PLAN-AUDIT-SCAN-BOUNDS 1.1: bounded union instead of a full-collection
    // scan (was 96 × total-pools-ever reads/day). Sweep S1 proves the union
    // covers every pool the loop does anything with:
    //  - q1: NFL/bracket/playoff pools are fetched WHOLESALE — NFL reminders
    //    default ON with no config, the bracket 'locked' trigger is flag-free,
    //    and checkNFLNonPickerReminders also writes the hard-lock freeze. Do
    //    NOT narrow q1 to reminder flags.
    //  - q2/q3: squares/legacy sends each require the explicit enabled flag
    //    the query matches. A .limit() was rejected: it drops pools silently.
    const [typePools, paymentPools, lockPools] = await Promise.all([
        db.collection("pools").where("type", "in",
            ["NFL_PICKEM", "NFL_SURVIVOR", "NFL_MARGIN", "NFL_PLAYOFFS", "BRACKET"]).get(),
        db.collection("pools").where("reminders.payment.enabled", "==", true).get(),
        db.collection("pools").where("reminders.lock.enabled", "==", true).get(),
    ]);
    const poolDocsById = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const d of [...typePools.docs, ...paymentPools.docs, ...lockPools.docs]) {
        if (!poolDocsById.has(d.id)) poolDocsById.set(d.id, d);
    }
    const poolsSnapshot = { size: poolDocsById.size, docs: Array.from(poolDocsById.values()) };
    console.log(`[runReminders] Found ${poolsSnapshot.size} pools to check ` +
        `(types:${typePools.size} payment:${paymentPools.size} lock:${lockPools.size})`);

    // ONE week lookup per (season, seasonType) for the whole run, instead of one
    // per NFL pool. Scoped to this run on purpose — see WeekContextCache.
    const weekCache = newWeekContextCache();

    for (const doc of poolsSnapshot.docs) {
        try {
            const poolData = doc.data();
            const pool = { ...poolData, id: doc.id } as unknown as Pool; // Better type casting

            // Which checks this pool gets — and which a finished pool does NOT —
            // is decided in one pure place: reminderChecksFor.
            for (const check of reminderChecksFor(poolData as ReminderRoutedPool)) {
                if (check === 'SQUARES_PAYMENT') await checkPaymentReminders(db, pool as GameState, now, delivery);
                else if (check === 'SQUARES_LOCK') await checkLockReminders(db, pool as GameState, now, delivery);
                else if (check === 'PLAYOFF') await checkPlayoffReminders(db, pool as PlayoffPool, now, delivery);
                else if (check === 'BRACKET') await checkBracketReminders(db, pool as BracketPool, now, delivery);
                else await checkNFLNonPickerReminders(db, pool as NFLSeasonPool, now, weekCache, delivery);
            }

        } catch (poolError: unknown) {
            failedPools++;
            console.error(`[runReminders] Error processing pool ${doc.id}:`, poolError);
        }
    }
    console.log(`[runReminders] Completed reminder check`);

    // Per-pool catches stop one bad pool from silencing reminders for all the
    // others — which meant a run where every pool threw still reported healthy.
    // Reminders are the last thing standing between a member and a missed lock.
    //
    // THREE ways a reminder is lost, counted apart because they mean different
    // things (the KNOWN GAP this comment used to describe is now closed):
    //   failedPools          — the pool's handler threw out to this loop;
    //   delivery.poolErrors  — a handler swallowed its own error, so the pool
    //                          was never fully evaluated;
    //   delivery.failed      — a send was attempted and did not get through.
    // `delivery.skipped` (no address, unsubscribed, opted out of the category)
    // is NOT a failure and never degrades the run — see lib/deliveryTally.ts.
    return reminderPassVerdict({ failedPools, delivery });
}),
);

// --- PLAYOFF REMINDER LOGIC ---
async function checkPlayoffReminders(db: admin.firestore.Firestore, pool: PlayoffPool, now: number, tally?: DeliveryTally) {
    // 1. Check if locking soon (Start of Wild Card is traditionally the lock)
    const lockTime = playoffLockAt(pool);
    if (!lockTime) return;

    // Time Check: Is it within 2 hours of lock?
    const msUntilLock = lockTime - now;
    const hoursUntilLock = msUntilLock / (1000 * 60 * 60);

    // Only send if between 0 and 2 hours
    if (hoursUntilLock > 2 || hoursUntilLock <= 0) return;

    // 2. Find Unpaid Entries that haven't been reminded
    const entries = pool.entries || {};
    const updates: Record<string, unknown> = {};
    const emailsToSend: { email: string, name: string, entryName: string, phone?: string, smsOptIn?: boolean }[] = [];

    for (const [entryId, entry] of Object.entries(entries) as [string, PlayoffEntry][]) {
        if (!entry.paid && !entry.paymentReminderSent) {
            // Need user email. PlayoffEntry stores userId.
            // Ideally we'd have it denormalized, but let's try to fetch or skip if missing.
            // Optimization: Maybe we fetched all users? No, too expensive.
            // Only fetch if we are going to send.

            // Wait - we can't fetch individual users inside this loop efficiently if there are many.
            // But usually pools are small (10-50 ppl).
            if (entry.userId) {
                const userSnap = await db.collection('users').doc(entry.userId).get();
                if (userSnap.exists) {
                    const userData = userSnap.data();
                    const email = userData?.email;
                    if (email) {
                        emailsToSend.push({
                            email,
                            name: entry.userName,
                            entryName: entry.entryName || 'Entry',
                            phone: userData?.phone,
                            smsOptIn: userData?.smsOptIn
                        });
                        // Mark as sent immediately in memory updates
                        updates[`entries.${entryId}.paymentReminderSent`] = true;
                    }
                }
            }
        }
    }

    if (emailsToSend.length > 0) {
        console.log(`[PlayoffReminders] Sending ${emailsToSend.length} payment reminders for pool ${pool.id}`);

        // Send Emails and SMS
        for (const recipient of emailsToSend) {
            const subject = `Action Required: Payment Due for ${pool.name}`;
            const body = `
                <p>Hi ${escapeHtml(recipient.name)},</p>
                <p>The pool <strong>${escapeHtml(pool.name)}</strong> locks in less than 2 hours!</p>
                <p>Your entry "<strong>${escapeHtml(recipient.entryName)}</strong>" is currently marked as <strong>Unpaid</strong>.</p>
                
                <div style="background-color: #fff1f2; border: 1px solid #e11d48; border-radius: 8px; padding: 15px; margin: 20px 0; color: #9f1239;">
                    <p style="margin: 0; font-weight: bold;">⚠️ Payment Needed</p>
                    <p style="margin: 5px 0 0 0;">Please pay the pool manager to secure your spot.</p>
                </div>

                ${pool.settings?.paymentInstructions ? `<p><strong>Instructions:</strong> ${escapeHtml(pool.settings.paymentInstructions)}</p>` : ''}
            `;
            const html = renderEmailHtml('Payment Reminder', body, `${BASE_URL}/pool/${pool.id}`, 'View Pool');

            // Queue Email
            await sendEmail(db, recipient.email, subject, html, { category: 'reminders' }, tally);

            // Send SMS if opted in and pool enables SMS
            if (pool.reminders?.smsEnabled && recipient.smsOptIn && recipient.phone) {
                const smsMessage = `Hi ${recipient.name}, your entry "${recipient.entryName}" in ${pool.name} is Unpaid. Pool locks in < 2 hours!`;
                recordDelivery(tally, await sendCourierSMS(recipient.phone, smsMessage, 'member'));
            }
        }

        // Apply Updates (mark as sent)
        await db.collection('pools').doc(pool.id).update(updates);
    }
}

/**
 * The reserved, unpaid squares a payment reminder may be sent for: those whose
 * grace period (`reminders.payment.graceMinutes`) is over.
 *
 * Before 2026-12-25 the grace period was stored and shown but never read, so a
 * reminder went out on the first 15-minute run after a claim. Measured on a
 * live pool: six squares claimed at 16:13 and 16:15 UTC, "6 Unpaid Squares"
 * sent to the host and "Pending Payment" to the player at 16:21. The host
 * marked them paid inside the hour, and the email read as a false alarm.
 *
 * The clock is `claimedAt`, which every claim writes. `reservedAt` is read as
 * a fallback only: it is null on purpose (see `planClaim` in
 * shared/squaresClaim.ts; it is the switch for auto-release). A square with
 * neither timestamp predates `claimedAt`, so it is long past any grace period
 * and stays eligible, as it always was.
 *
 * This decides emails only. Auto-release below keeps its own rule.
 */
export function unpaidSquaresPastGrace(squares: Square[], graceMinutes: unknown, now: number): Square[] {
    const minutes = typeof graceMinutes === 'number' && Number.isFinite(graceMinutes) && graceMinutes > 0 ? graceMinutes : 0;
    const graceMs = minutes * 60 * 1000;
    return squares.filter(s => {
        if (s.isPaid || !s.owner) return false;
        const since = s.claimedAt ?? s.reservedAt;
        if (typeof since !== 'number' || !Number.isFinite(since)) return true;
        return now - since >= graceMs;
    });
}

export async function checkPaymentReminders(db: admin.firestore.Firestore, pool: GameState, now: number, tally?: DeliveryTally) {
    const settings = pool.reminders!.payment;

    const bucketSizeMs = settings.repeatEveryHours * 60 * 60 * 1000;
    const timeBucket = Math.floor(now / bucketSizeMs);

    // Identify unpaid squares past grace period
    const unpaidSquares = unpaidSquaresPastGrace(pool.squares, settings.graceMinutes, now);

    if (unpaidSquares.length === 0) return;

    // HOST REMINDER
    const hostKey = `PAY_HOST:${pool.id}:${timeBucket}`;
    const hostSent = await createNotificationOnce(db, hostKey, {
        poolId: pool.id,
        type: 'PAYMENT_HOST',
        recipient: pool.contactEmail,
        sentAt: now,
        status: 'SENT',
        metadata: { count: unpaidSquares.length }
    });

    if (hostSent) {
        const emailBody = `
            <p>Hi ${escapeHtml(pool.managerName)},</p>
            <p>You have ${unpaidSquares.length} squares that are reserved but unpaid.</p>
        `;
        const html = renderEmailHtml(`Action Needed: Unpaid Squares`, emailBody, `${BASE_URL}/pool/${pool.id}`, 'Manage Pool');
        await sendEmail(db, pool.contactEmail, `Action Needed: ${unpaidSquares.length} Unpaid Squares`, html, { category: 'reminders' }, tally);
        await logAudit(db, pool.id, `Sent payment reminder to host (${unpaidSquares.length} unpaid)`, 'NOTIFICATION_SENT', { dedupeKey: hostKey });
    }

    // USER REMINDERS (Optional)
    if (settings.notifyUsers) {
        // Emails live in the restricted squarePrivate subcollection, keyed by squareId.
        const privateMap = await getSquarePrivateMap(db, pool.id);
        const squaresByOwner = unpaidSquares.reduce((acc, s) => {
            const email = privateMap.get(s.id)?.email;
            if (email) {
                if (!acc[email]) acc[email] = [];
                acc[email].push(s);
            }
            return acc;
        }, {} as Record<string, Square[]>);

        for (const [email, squares] of Object.entries(squaresByOwner)) {
            const userKey = `PAY_USER:${pool.id}:${email}:${timeBucket}`;
            const userSent = await createNotificationOnce(db, userKey, {
                poolId: pool.id,
                type: 'PAYMENT_USER',
                recipient: email,
                sentAt: now,
                status: 'SENT',
                metadata: { squares: squares.map(s => s.id) }
            });

            if (userSent) {
                if (userSent) {
                    const emailBody = `
                    <p>You have ${squares.length} squares pending payment in <strong>${escapeHtml(pool.name)}</strong>.</p>
                    <p>Please pay the host: ${escapeHtml(pool.paymentInstructions || 'See pool details')}</p>
                `;
                    const html = renderEmailHtml(`Payment Reminder`, emailBody, `${BASE_URL}/pool/${pool.id}`, 'View Pool');
                    await sendEmail(db, email, `Reminder: ${squares.length} Squares Pending Payment`, html, { category: 'reminders' }, tally);
                }
            }
        }
    }

    // AUTO-RELEASE LOGIC
    if (settings.autoRelease && settings.autoReleaseHours) {
        const releaseThresholdMs = settings.autoReleaseHours * 60 * 60 * 1000;

        // Find squares that have exceeded the auto-release threshold
        const squaresToRelease = pool.squares.filter(s => {
            if (s.isPaid || !s.owner) return false;
            if (!s.reservedAt) return false; // Can't auto-release without reservedAt timestamp
            return (now - s.reservedAt) > releaseThresholdMs;
        });

        if (squaresToRelease.length > 0) {
            const poolRef = db.collection("pools").doc(pool.id);

            try {
                await db.runTransaction(async (t) => {
                    const doc = await t.get(poolRef);
                    if (!doc.exists) return;

                    const currentPool = doc.data() as GameState;
                    const updatedSquares = currentPool.squares.map(s => {
                        const shouldRelease = squaresToRelease.some(r => r.id === s.id);
                        if (shouldRelease) {
                            // PII cleanup for released squares is handled by onSquareReleased.
                            return {
                                ...s,
                                owner: null,
                                guestDeviceKey: null,
                                guestClaimId: null,
                                reservedAt: null,
                                reservedByUid: null
                            };
                        }
                        return s;
                    });

                    t.update(poolRef, {
                        squares: updatedSquares,
                        updatedAt: FieldValue.serverTimestamp()
                    });
                });

                // Log audit event
                await logAudit(db, pool.id, `Auto-released ${squaresToRelease.length} unpaid squares after ${settings.autoReleaseHours} hours`, 'NOTIFICATION_SENT', {
                    releasedSquares: squaresToRelease.map(s => s.id),
                    autoReleaseHours: settings.autoReleaseHours
                });

                // The waitlist is mailed by the onSquareReleased trigger.

                // Notify host
                const emailBody = `
                    <p>Hi ${escapeHtml(pool.managerName)},</p>
                    <p><strong>${squaresToRelease.length} squares</strong> have been automatically released due to non-payment after ${settings.autoReleaseHours} hours.</p>
                    <p>Released squares: ${squaresToRelease.map(s => `#${s.id}`).join(', ')}</p>
                `;
                const html = renderEmailHtml(`Squares Auto-Released`, emailBody, `${BASE_URL}/pool/${pool.id}`, 'View Pool');
                await sendEmail(db, pool.contactEmail, `${squaresToRelease.length} Squares Auto-Released: ${pool.name}`, html, undefined, tally);

                console.log(`[AutoRelease] Released ${squaresToRelease.length} squares from pool ${pool.id}`);
            } catch (e) {
                console.error(`[AutoRelease] Error releasing squares for pool ${pool.id}:`, e);
            }
        }
    }
}

// --- WAITLIST NOTIFICATION ---
/**
 * Tries everybody, then THROWS when an email could not be queued, so that the
 * trigger runs again. `eventId` makes each email send-once for one release.
 */
export async function notifyWaitlist(
    db: admin.firestore.Firestore,
    pool: { id: string; name: string },
    people: Map<string, WaitlistEntry>,
    releasedCount: number,
    eventId: string,
) {
    if (people.size === 0) return;

    const emailSubject = `Squares Available: ${pool.name}`;
    const emailBody = `
        <p>Good news! <strong>${releasedCount} squares</strong> have just become available in ${escapeHtml(pool.name)}.</p>
        <p>First come, first served! Click below to claim your squares now.</p>
    `;
    const html = renderEmailHtml(`Squares Available!`, emailBody, `${BASE_URL}/pool/${pool.id}`, 'Claim Squares Now');

    let failed = 0;
    for (const [entryId, entry] of people) {
        const outcome = await sendEmail(db, entry.email, emailSubject, html, {
            category: 'announcements',
            idempotencyKey: `waitlist-${eventId}-${entryId}`,
        });
        if (outcome === 'failed') failed++;
    }
    if (failed > 0) throw new Error(`[Waitlist] ${failed} of ${people.size} emails were not queued for pool ${pool.id}`);

    await logAudit(db, pool.id, `Notified ${people.size} waitlisted users about ${releasedCount} released squares`, 'NOTIFICATION_SENT', {
        waitlistCount: people.size,
        releasedCount
    });
}

// Removed duplicate import

export async function checkLockReminders(db: admin.firestore.Firestore, pool: GameState | PropsPool, now: number, tally?: DeliveryTally) {
    const settings = pool.reminders!.lock;
    if (!settings.lockAt) return;

    // Robust handling of lockAt (could be number or Timestamp)
    const lockAtNum = typeof settings.lockAt === 'number'
        ? settings.lockAt
        : (settings.lockAt as admin.firestore.Timestamp)?.toMillis?.() || new Date(settings.lockAt as number | string | Date).getTime();

    if (isNaN(lockAtNum)) {
        console.warn(`[checkLockReminders] Invalid lockAt for pool ${pool.id}:`, settings.lockAt);
        return;
    }

    const msUntilLock = lockAtNum - now;
    const minutesUntilLock = msUntilLock / 1000 / 60;

    if (minutesUntilLock <= 0) {
        // Time has passed: Execute Auto-Lock if not already locked
        if (!pool.isLocked) {
            if (pool.type === 'SQUARES' || !pool.type) {
                // ONE AUTO-LOCK FOR A SQUARES GRID (plan K7). This file had its
                // own copy: it drew the numbers with a biased
                // `sort(() => Math.random() - 0.5)` and REPLACED numbers a grid
                // already had. It is gone. The grid is locked by the same
                // function the every-minute job uses (`autoLock.ts`): numbers
                // that exist are kept, missing ones are drawn with
                // `crypto.randomInt`, in a transaction that does nothing if the
                // grid is already locked — so it no longer matters which of
                // the two jobs gets to a grid first.
                //
                // Loaded HERE, not at the top of the file: nothing about how
                // this module loads changes for the checks that are not this
                // one.
                const { executeAutoLock } = await import("./autoLock");
                await executeAutoLock(pool as GameState);
            } else {
                // TODO: Implement auto-lock for Props
                console.log(`[AutoLock] Props pool auto-lock not implemented yet: ${pool.id}`);
            }
        }
        return;
    }

    for (const scheduleMin of settings.scheduleMinutes) {
        // Window: +/- 10 minutes
        const diff = Math.abs(minutesUntilLock - scheduleMin);
        if (diff <= 10) {
            const key = `LOCK:${pool.id}:${settings.lockAt}:${scheduleMin}`;
            const sent = await createNotificationOnce(db, key, {
                poolId: pool.id,
                type: 'LOCK_COUNTDOWN',
                recipient: 'ALL_PARTICIPANTS', // conceptual
                sentAt: now,
                status: 'SENT',
                metadata: { minutesLeft: scheduleMin }
            });

            if (sent) {
                // Email Host
                const contactEmail = pool.contactEmail;
                if (contactEmail) {
                    const hostBody = `<p>Your pool <strong>${escapeHtml(pool.name)}</strong> locks soon.</p>`;
                    const hostHtml = renderEmailHtml(`Pool Locking Soon`, hostBody, `${BASE_URL}/pool/${pool.id}`, 'Manage Pool');
                    await sendEmail(db, contactEmail, `Pool Locking in ${Math.round(minutesUntilLock / 60)} Hours`, hostHtml, { category: 'reminders' }, tally);
                }

                if (pool.type === 'SQUARES' || !pool.type) {
                    const uniqueEmails = await getSquareEmails(db, pool.id);
                    for (const email of uniqueEmails) {
                        const userBody = `<p>The pool locks in approximately ${Math.round(minutesUntilLock / 60)} hours.</p>`;
                        const userHtml = renderEmailHtml(`Grid Locking Soon: ${pool.name}`, userBody, `${BASE_URL}/pool/${pool.id}`, 'Check Your Squares');
                        await sendEmail(db, email, `Grid Locking Soon: ${pool.name}`, userHtml, { category: 'reminders' }, tally);
                    }
                }

                await logAudit(db, pool.id, `Sent lock reminder (${scheduleMin} min warning)`, 'NOTIFICATION_SENT', { dedupeKey: key });
            }
        }
    }
}

// --- WINNER ANNOUNCEMENT TRIGGER ---

export const onWinnerComputed = functions.firestore.onDocumentCreated("pools/{poolId}/winners/{period}", async (event) => {
    const db = admin.firestore();
    const snapshot = event.data;
    if (!snapshot) return;

    const poolId = event.params.poolId;
    const winnerData = snapshot.data();
    const period = event.params.period;

    const poolDoc = await db.collection("pools").doc(poolId).get();
    const pool = poolDoc.data() as GameState;

    if (!pool.reminders?.winner?.enabled) return;

    const settings = pool.reminders.winner;
    if (!settings.channels.includes("email")) return;

    const key = `WIN:${pool.id}:${period}:${winnerData.squareId}`;

    // Check key manually since we are in a trigger, createNotificationOnce is safe
    const sent = await createNotificationOnce(db, key, {
        poolId: pool.id,
        type: 'WINNER_ANNOUNCEMENT',
        recipient: 'ALL',
        sentAt: Date.now(),
        status: 'SENT',
        metadata: { period, winner: winnerData.owner }
    });

    if (sent) {
        const uniqueEmails = await getSquareEmails(db, pool.id);

        // Add Host
        if (pool.contactEmail && !uniqueEmails.includes(pool.contactEmail)) {
            uniqueEmails.push(pool.contactEmail);
        }

        const subject = `Winner Alert: ${period.toUpperCase()} - ${winnerData.owner}`;

        // Construct body content (no H2 needed, title handled by wrapper)
        const bodyContent = `
                <p><strong>${period.toUpperCase()} Winner:</strong> ${escapeHtml(winnerData.owner)}</p>
                <p><strong>Square:</strong> ${Math.floor(winnerData.squareId / 10)} - ${winnerData.squareId % 10}</p>
                <p><strong>Amount:</strong> $${winnerData.amount}</p>
                ${settings.includeDigits ? `<p><strong>Winning Digits:</strong> Home ${winnerData.homeDigit} - Away ${winnerData.awayDigit}</p>` : ''}
            `;

        const html = renderEmailHtml(`${pool.name} Winner Alert`, bodyContent, `${BASE_URL}/pool/${pool.id}`, 'View Full Grid');

        // Batch send (naive loop for MVP)
        for (const email of uniqueEmails) {
            await sendEmail(db, email, subject, html, { category: 'results' });
        }

        await logAudit(db, pool.id, `Sent winner announcement for ${period}`, 'NOTIFICATION_SENT', { dedupeKey: key });
    }
});

// --- BRACKET REMINDER LOGIC ---
export type BracketTrigger = '24h' | '1h' | 'locked' | null;

/**
 * Which bracket lock reminder is due, given hours until lock. Pure so the
 * cadence guarantee below can be TESTED rather than asserted in prose.
 *
 * WINDOW WIDTH IS LOAD-BEARING. `checkBracketReminders` fires each trigger at
 * most once (createNotificationOnce dedupe), so a window that falls entirely
 * between two polls is a reminder NEVER sent — not merely delayed. runReminders
 * polls every 15 minutes (#265), so every window here MUST be wider than 15
 * minutes or a lock can slip through it. These are 0.4h = 24 min > 15 min,
 * which guarantees at least one poll lands in-band; the dedupe absorbs the 1–2
 * polls that do. The old windows were 0.2h = 12 min < 15 min and were missable
 * under the new cadence — codex review of #265, verified by the polling
 * simulation in reminderBracketCadence.test.ts. If the cadence changes again,
 * these bounds must stay wider than the new interval.
 *
 * '24h' and '1h' stay gated on the pool's auto flags; 'locked' is not gated,
 * matching the original behaviour.
 */
export function bracketReminderTrigger(
    hoursUntilLock: number,
    reminders: { auto24h?: boolean; auto1h?: boolean } | undefined,
): BracketTrigger {
    if (hoursUntilLock <= 24 && hoursUntilLock > 23.6 && reminders?.auto24h) return '24h';
    if (hoursUntilLock <= 1 && hoursUntilLock > 0.6 && reminders?.auto1h) return '1h';
    if (hoursUntilLock <= 0 && hoursUntilLock > -0.4) return 'locked';
    return null;
}

async function checkBracketReminders(db: admin.firestore.Firestore, pool: BracketPool, now: number, tally?: DeliveryTally) {
    if (!pool.lockAt) return;

    const msUntilLock = pool.lockAt - now;
    const hoursUntilLock = msUntilLock / (1000 * 60 * 60);

    const trigger = bracketReminderTrigger(hoursUntilLock, pool.reminders);
    if (!trigger) return;

    let emailSubject = '';
    let emailBody = '';
    let smsBody = '';

    if (trigger === '24h') {
        emailSubject = `24 Hours to Lock: ${pool.name}`;
        emailBody = `<p>Your bracket pool <strong>${escapeHtml(pool.name)}</strong> locks in exactly 24 hours. Make sure your entries are filled out and paid.</p>`;
        smsBody = `Pool ${pool.name} locks in 24 hours! Get your bracket in.`;
    } else if (trigger === '1h') {
        emailSubject = `1 Hour WARNING: ${pool.name}`;
        emailBody = `<p>Your bracket pool <strong>${escapeHtml(pool.name)}</strong> is locking in 1 HOUR! Finalize your entries now.</p>`;
        smsBody = `1 HOUR WARNING! Pool ${pool.name} locks soon.`;
    } else { // 'locked'
        emailSubject = `Pool Locked: ${pool.name}`;
        emailBody = `<p>Your bracket pool <strong>${escapeHtml(pool.name)}</strong> is now locked. Good luck!</p>`;
        smsBody = `Pool ${pool.name} is now locked! Good luck.`;
    }

    const key = `BRACKET_REMINDER:${pool.id}:${trigger}`;
    const sent = await createNotificationOnce(db, key, {
        poolId: pool.id,
        type: 'LOCK_COUNTDOWN',
        recipient: 'ALL_PARTICIPANTS',
        sentAt: now,
        status: 'SENT',
        metadata: { trigger }
    });

    if (sent) {
        const entriesSnap = await db.collection('pools').doc(pool.id).collection('entries').get();
        const uids = entriesSnap.docs.map(doc => (doc.data() as BracketEntry).ownerUid).filter(Boolean); // using BracketEntry for typings
        const uniqueUids = Array.from(new Set(uids)) as string[];

        let smsSentCount = 0;
        let emailsSentCount = 0;

        for (const uid of uniqueUids) {
            const userDoc = await db.collection('users').doc(uid).get();
            if (!userDoc.exists) continue;
            const userData = userDoc.data() as User;

            if (userData.email) {
                const html = renderEmailHtml(emailSubject, emailBody, `${BASE_URL}/pool/${pool.id}`, 'View Pool');
                await sendEmail(db, userData.email, emailSubject, html, { category: 'reminders' }, tally);
                emailsSentCount++;
            }

            if (pool.reminders?.smsEnabled && userData.smsOptIn && userData.phone) {
                recordDelivery(tally, await sendCourierSMS(userData.phone, smsBody, 'member'));
                smsSentCount++;
            }
        }

        await logAudit(db, pool.id, `Sent ${trigger} bracket reminder (${emailsSentCount} emails, ${smsSentCount} SMS)`, 'NOTIFICATION_SENT', { dedupeKey: key });
    }
}

// --- NFL SEASON POOL NON-PICKER REMINDERS ---

type NFLSeasonPool = NFLPickemPool | NFLSurvivorPool | NFLMarginPool;

/** The upcoming week and its full slate, or null when there is no next week. */
export type WeekContext = { week: number; weekGames: NFLGame[] } | null;

/**
 * Per-RUN memo for {@link getWeekContext}, keyed by `season|seasonType`.
 *
 * MUST NOT be module-level. `now` advances between runs, and a stale entry
 * would remind members about the wrong slate — the one failure this job exists
 * to prevent.
 */
export type WeekContextCache = Map<string, Promise<WeekContext>>;

export function newWeekContextCache(): WeekContextCache {
    return new Map();
}

/**
 * Resolve the upcoming week for a season, at most once per (season, seasonType)
 * per run.
 *
 * WHY THIS IS MEMOIZED. The answer depends only on (season, seasonType) and the
 * run's `now` — never on the pool. Every NFL pool in a run was recomputing an
 * identical result, and the first query scans the WHOLE remaining season (305
 * documents in 2026) to learn one integer. Measured 2026-07-23 via Firestore
 * Query Insights: 780 executions per 6h at 305 docs each, ~966K reads/day, the
 * single largest source of Firestore reads in the application. The comment this
 * replaced called it "the cheap bail-out path".
 *
 * See PLAN-READS-RUNREMINDERS.md for the measurement and for the bounded-query
 * follow-up that is deliberately NOT in this change.
 */
export function getWeekContext(
    db: admin.firestore.Firestore,
    // NOT narrowed to string. Firestore returns whatever was persisted, and the
    // create path stores `season` untransformed, so a numeric 2026 is reachable
    // at runtime however the Pool type is declared.
    season: string | number,
    seasonType: number,
    now: number,
    cache: WeekContextCache,
): Promise<WeekContext> {
    // The TYPE is part of the key. Firestore equality is type-sensitive, so a
    // numeric 2026 and a string '2026' are different queries with different
    // results — but `${season}` renders both as "2026". Keying on the rendered
    // value alone would let a numeric-season pool (which matches no
    // string-season game and resolves null) poison every string-season pool
    // behind it and silently suppress their reminders. Found by codex review.
    const key = `${typeof season}:${season}|${seasonType}`;
    let inflight = cache.get(key);
    if (!inflight) {
        // Cache the PROMISE, not the resolved value, so concurrent callers
        // share one query rather than racing to issue duplicates.
        //
        // Evict on rejection. A cached REJECTED promise would make one
        // transient read failure suppress reminders for every remaining pool in
        // that season for the rest of the run — the per-pool try/catch in
        // runReminders exists precisely so one failure cannot do that, and
        // caching the rejection would defeat it. Successful results stay.
        // Found by codex review.
        inflight = loadWeekContext(db, season, seasonType, now).catch((err) => {
            cache.delete(key);
            throw err;
        });
        cache.set(key, inflight);
    }
    return inflight;
}

// Exported for `aiCommissioner.ts` (onAIRequest), so the AI Commissioner's
// "current week" is this one and cannot drift from the reminders'.
export async function loadWeekContext(
    db: admin.firestore.Firestore,
    season: string | number,
    seasonType: number,
    now: number,
): Promise<WeekContext> {
    // One query on the existing (season, startTime) composite index.
    // seasonType is filtered in memory: an equality filter on it would
    // require a (season, seasonType, startTime) index that doesn't exist.
    const futureSnap = await db.collection('nfl_games')
        .where('season', '==', season)
        .where('startTime', '>', now)
        .get();

    const futureGames = futureSnap.docs
        .map(d => d.data() as NFLGame)
        .filter(g => Number(g.seasonType) === seasonType);
    if (futureGames.length === 0) return null; // Season over (or not ingested yet)

    const week = Math.min(...futureGames.map(g => g.week));

    // Fetch the FULL week (equality-only query, mirrors nflPools.ts — no
    // composite index needed) so the lock reflects the week's true earliest
    // kickoff even after the first game has started, and so pick'em
    // completeness covers every game of the week.
    const weekSnap = await db.collection('nfl_games')
        .where('season', '==', season)
        .where('seasonType', '==', seasonType)
        .where('week', '==', week)
        .get();
    const weekGames = weekSnap.docs.map(d => d.data() as NFLGame);
    if (weekGames.length === 0) return null;

    return { week, weekGames };
}

/**
 * Targeted reminders for members who haven't completed their picks for the
 * upcoming NFL week. Two tiers: T-24h (18h-24h before the week's first game
 * locks) and T-4h (0-4h before) — `nflReminderTier`. Unlike the generic lock
 * reminders, this only emails the members who still have picks outstanding.
 *
 * WHO COUNTS AS A NON-PICKER is decided from the ROSTER (Member Records ∪
 * entries), not from the entries collection alone — `nflNonPickerUids` says
 * why. A member who joined and never submitted has no entry document, and
 * until 2026-09-10 that made them invisible to this reminder; Week 1 of the
 * 2026 season went out with zero reminders to four live pools because of it.
 *
 * Default ON: pools without a reminders config still get these; commissioners
 * opt out via pool.reminders.lock.enabled === false.
 */
export async function checkNFLNonPickerReminders(
    db: admin.firestore.Firestore,
    pool: NFLSeasonPool,
    now: number,
    // Defaulted so every existing caller keeps its current behaviour: a private
    // cache is a no-op memo for a single pool. runReminders passes ONE cache for
    // the whole run, which is where the saving comes from.
    weekCache: WeekContextCache = newWeekContextCache(),
    tally?: DeliveryTally,
) {
    try {
        // PLAN-SPLIT-POT-SETTLEMENT (codex code-review r9): a pool that is over —
        // settled, cancelled, closed or finalized — takes no picks, so it gets no
        // "you haven't picked" email. `poolIsOver` covers lowercase `archived`.
        if (!pool.season || poolIsOver(pool as SettleablePool)) return;

        // --- 1. Determine the current week ---
        // Shared across every pool in this run — see getWeekContext.
        const seasonType = Number((pool as unknown as { seasonType?: string | number }).seasonType || 2);
        const weekContext = await getWeekContext(db, pool.season, seasonType, now, weekCache);
        if (!weekContext) return;
        const { week, weekGames } = weekContext;

        // The hard-lock freeze is established BEFORE the reminder off-switch on
        // purpose: it is enforcement state, not a notification. Tying it to the
        // reminders opt-out would mean a pool with reminders disabled never froze a
        // deadline, and could then be reopened by widening the buffer after the fact.
        try {
            await ensureHardLockFreezeForPoolDoc(
                db.collection('pools').doc(pool.id) as never,
                db.runTransaction.bind(db) as never,
                pool as { type?: string; settings?: { lockBufferMinutes?: number }; hardLockByWeek?: Record<string, unknown> },
                week,
                weekGames.map(g => g.startTime),
            );
        } catch (e) {
            // Best-effort: a failed freeze must not stop reminders. submitNFLPicks and
            // proxyPick freeze too, so this is one of several writers.
            console.warn(`[runReminders] hard-lock freeze failed for pool ${pool.id} week ${week}:`, e);
        }

        // Off switch (default ON when the reminders config is absent — NFL pools
        // predate per-pool reminder settings).
        const reminders = (pool as unknown as { reminders?: { lock?: { enabled?: boolean } } }).reminders;
        if (reminders?.lock?.enabled === false) return;

        // --- 2. Effective week lock (mirrors nflPools.ts submitNFLPicks) ---
        // effectiveLockSettings applies the Survivor/Margin hard weekly deadline
        // (buffer snapped to a preset, overrides dropped) exactly as the submit path
        // does — otherwise a "last call" email could quote a deadline LATER than the
        // one the server enforces, telling members to pick after picks had closed.
        const settings = effectiveLockSettings(
          pool.settings as Parameters<typeof effectiveLockSettings>[0],
          (pool as unknown as { type?: string }).type,
        );
        // The SAME helper the submit path enforces with: buffer, a commissioner
        // extension as a floor, and — on a stamped confidence pool — the kickoff
        // ceiling. Hand-rolling `max(override, kickoff - buffer)` here omitted the
        // ceiling, so an extension past kickoff made the email quote a deadline
        // the server would refuse (qodo on #689).
        // Mirrors shared/nflLockMode `isWeekLockedFor`, mode by mode, so the email
        // never quotes a deadline the server does not enforce:
        //  - WEEKLY: the clock deadline is the week's earliest kickoff INCLUDING a
        //    cancelled opener (`weekLockDecision` / `weekLockAtFor` take every game
        //    — a Thursday cancellation does not reopen the sheet on Sunday; codex
        //    r4), and a confidence week is closed once ANY game has STARTED even
        //    while the feed still shows the earliest as SCHEDULED (qodo). A
        //    CANCELLED game is not "started" (`gameHasStarted`).
        //  - PER_GAME: the reminder is about the first PLAYABLE game — a cancelled
        //    opener has nothing to pick and must not silence the week (codex r2) —
        //    and only that game's own status can lock it early.
        const playableGames = weekGames.filter(g => g.status !== 'CANCELLED');
        if (playableGames.length === 0) return;
        const weeklyLock = usesWeeklyLock(pool.type, pool.settings as Parameters<typeof usesWeeklyLock>[1]);
        const clockGames = weeklyLock ? weekGames : playableGames;
        const rawLock = effectiveWeekLockAt(clockGames.map(g => g.startTime), week, settings);
        const firstPlayable = playableGames.reduce((a, b) => (b.startTime < a.startTime ? b : a));
        const started = weeklyLock ? playableGames.some(gameHasStarted) : gameHasStarted(firstPlayable);
        if (settings.kickoffCeiling && started) return;
        if (now >= rawLock) return;

        // Hard-lock pools: fold in (and establish) the earliest-ever freeze. This
        // pass runs every 15 minutes and sees the week ~36h out, so it normally
        // freezes the deadline long before it arrives — which is what stops a late
        // buffer widening from reopening a week that has already closed.
        // The freeze was established above (before the reminders off-switch); fold it
        // in so the "last call" email quotes the deadline the server enforces.
        const poolType = (pool as unknown as { type?: string }).type;
        const effectiveLock = usesWeeklyHardLock(poolType)
          ? resolveHardWeekLock(frozenHardLockFor(pool as { hardLockByWeek?: Record<string, unknown> }, week), rawLock)
          : rawLock;

        // --- 3. Send windows: bail fast before touching the roster ---
        const hoursUntilLock = (effectiveLock - now) / (1000 * 60 * 60);
        const tier = nflReminderTier(hoursUntilLock);
        if (!tier) return;

        // --- 4. Find non-pickers — from the ROSTER, not the entries collection ---
        // Same two reads and the same canonical-record filter as
        // sendManualReminder (manualReminders.ts): an entry document only exists
        // once a member has submitted, so "entries without picks" can never name
        // the member who has never picked at all. `joinedAt` is restated so the
        // discriminator `resolveReminderTargets` reads cannot be dropped by a
        // projection (the #344 lesson).
        const poolRef = db.collection('pools').doc(pool.id);
        const [membersSnap, entriesSnap] = await Promise.all([
            poolRef.collection('members').get(),
            poolRef.collection('entries').get(),
        ]);
        // Completion is judged on the PLAYABLE slate: a member who has picked every
        // game that can still be picked is not chased for a cancelled one (codex r3).
        const weekGameIds = playableGames.map(g => g.id);
        const nonPickerUids = nflNonPickerUids({
            poolType: pool.type,
            week,
            weekGameIds,
            members: membersSnap.docs.map(d => {
                const m = d.data() as MemberRecord;
                return { id: d.id, role: m.role, userName: m.userName, joinedAt: m.joinedAt };
            }),
            entries: entriesSnap.docs.map(d => {
                const e = d.data() as NFLPickemEntry | SurvivorEntry | MarginEntry;
                return {
                    id: d.id,
                    ownerUid: e.ownerUid,
                    userName: e.userName,
                    picks: (e.picks ?? null) as Record<string, unknown> | null,
                    status: (e as SurvivorEntry).status,
                };
            }),
        });
        if (nonPickerUids.size === 0) return;

        const lockDateStr = new Date(effectiveLock).toLocaleString('en-US', {
            weekday: 'short', month: 'short', day: 'numeric',
            hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York'
        }) + ' ET';
        const hoursLeft = Math.max(1, Math.round(hoursUntilLock));
        const picksWord = pool.type === 'NFL_PICKEM' ? 'picks' : 'pick';
        // A per-game pool (PLAN-CONFIDENCE-PER-GAME-LOCK / straight Pick'em) locks
        // one game at a time, starting with this kickoff; a weekly pool locks the
        // whole sheet then. Say which, so the email never promises a later
        // deadline than the server enforces.
        const lockLabel = weeklyLock ? `Week ${week} locks:` : `Week ${week}'s first game locks:`;
        const lockNote = weeklyLock
            ? `Don't get caught with an empty slate — lock in your ${picksWord} now.`
            : `Every game locks at its own kickoff, so get your ${picksWord} in before the first one.`;

        // Subject and body must agree on WHAT locks (qodo on #689): a per-game
        // member told "the week locks" would believe later games close too.
        const whatLocks = weeklyLock ? `Week ${week}` : `Week ${week}'s first game`;
        const subject = tier === '24H'
            ? `You haven't picked yet — ${whatLocks} locks in ~${hoursLeft} hours`
            : `Last call: ${whatLocks} locks soon — ${pool.name}`;
        const title = tier === '24H' ? `Week ${week} Pick Reminder` : `Last Call: Week ${week}`;

        let sentCount = 0;
        for (const uid of nonPickerUids) {
            // One send per tier per week per user
            const key = `NFL_NONPICK_${tier}:${pool.id}:${uid}:${week}`;
            const shouldSend = await createNotificationOnce(db, key, {
                poolId: pool.id,
                type: 'LOCK_COUNTDOWN',
                recipient: uid,
                sentAt: now,
                status: 'SENT',
                metadata: { tier, week, effectiveLock }
            });
            if (!shouldSend) continue;

            const userSnap = await db.collection('users').doc(uid).get();
            const email = userSnap.exists ? (userSnap.data() as User)?.email : undefined;
            if (!email) continue;

            const body = `
                <p>You haven't made your Week ${week} ${picksWord} in <strong>${escapeHtml(pool.name)}</strong> yet.</p>
                <p><strong>${lockLabel}</strong> ${lockDateStr}</p>
                <p>${lockNote}</p>
            `;
            const html = renderEmailHtml(title, body, `${BASE_URL}/pool/${pool.id}`, 'Make Your Picks');
            await sendEmail(db, email, subject, html, { poolId: pool.id, category: 'reminders' }, tally);
            sentCount++;
        }

        if (sentCount > 0) {
            // Its own catch, deliberately (codex r2): this runs AFTER every email
            // has been sent, so a failed audit write is a lost log line, not a lost
            // reminder. Left inside the outer catch it would increment poolErrors
            // and mark the whole run unhealthy on a successful delivery pass —
            // a false alarm on the signal this PR exists to make trustworthy.
            try {
                await logAudit(db, pool.id, `Sent T-${tier} non-picker reminders for Week ${week} (${sentCount} emails)`, 'NOTIFICATION_SENT', { tier, week, sentCount });
            } catch (auditErr) {
                console.warn(`[NFLNonPickerReminders] audit write failed for pool ${pool.id} (${sentCount} emails already sent):`, auditErr);
            }
        }
    } catch (e) {
        // Tolerate transient/mocked db failures — never break the scheduler loop.
        // COUNTED, though: this catch sits OUTSIDE the whole handler, so a pool
        // that lands here had its reminders skipped entirely and the run loop's
        // own `failedPools` never sees it.
        recordPoolError(tally);
        console.error(`[NFLNonPickerReminders] Error for pool ${pool.id}:`, e);
    }
}
