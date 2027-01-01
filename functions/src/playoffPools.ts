import { HttpsError } from "firebase-functions/v2/https";
import { ESPN_SITE_API } from './lib/espnHost';
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import type { Firestore, DocumentReference } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import { playoffSyncInWindow } from "./lib/scanBounds";
import { PlayoffPool, PlayoffEntry, PlayoffTeam } from "./types";
import { renderEmailHtml, BASE_URL, escapeHtml } from "./emailStyles";
import { sendEmail } from "./reminders";
import { assertPaidParticipantCeiling } from "./poolOps";
import { validated } from "./lib/validated";
import { updateGlobalPlayoffResultsSchema } from "./schemas/tournamentAdmin";
import { submitPlayoffPicksSchema, managePlayoffEntrySchema } from "./schemas/playoffEntries";
import { withHeartbeat } from "./lib/heartbeat";
import { syncPlayoffPoolsSchema } from "./schemas/noInputAdmin";
import { calculatePlayoffScoresSchema } from "./schemas/playoffEntries";
import { hasConfirmedRole } from "./lib/confirmedRole";
import { FREE_PLAN_PARTICIPANT_CAP, FREE_PLAN_FULL_MESSAGE } from "./shared/freePlanCap";
import {
    PLAYOFF_ENTRY_ID_PATTERN,
    PLAYOFF_FIELD_SIZE,
    PLAYOFF_MAX_ENTRIES_TOTAL,
    PLAYOFF_NAME_MAX,
    eliminatedPlayoffTeams,
    hasAnyPlayoffResult,
    isPlayoffSeason,
    playoffPicksClosed,
    playoffSeasonFor,
    validatePlayoffRankings,
    withEliminated,
} from "./shared/playoffRules";
import {
    StoredPlayoffResults,
    manualPlayoffResults,
    playoffPoolUpdate,
    playoffRevealUpdate,
    readStoredPlayoffResults,
    seasonPlayoffTeams,
} from "./lib/playoffSeason";
import { picksClosedInTransaction, playoffPicksRef, readPlayoffPicks } from "./lib/playoffPicks";
import {
    ESPN_PLAYOFF_WEEKS,
    mergePlayoffResults,
    parsePlayoffEvents,
    playoffScoreboardUrl,
} from "./lib/playoffEspn";

/** One Firestore batch holds 500 writes; each pool is one write. */
const POOLS_PER_BATCH = 400;

/**
 * Every NFL_PLAYOFFS pool of one season. Other seasons' pools are never
 * returned, and never READ: the season is part of the query (two equality
 * filters, no composite index), because the score job calls this every 30
 * minutes and the count of old pools only grows (codex r4). `createPool`
 * stamps `season` as a string, which is what the query matches.
 */
async function seasonPlayoffPools(db: Firestore, season: string) {
    const snap = await db.collection('pools')
        .where('type', '==', 'NFL_PLAYOFFS')
        .where('season', '==', season)
        .get();
    return snap.docs.filter((d) => isPlayoffSeason(d.data().season, season));
}

async function commitInChunks(db: Firestore, writes: Array<{ ref: DocumentReference; args: Array<string | FieldPath | unknown> }>) {
    for (let i = 0; i < writes.length; i += POOLS_PER_BATCH) {
        const batch = db.batch();
        for (const w of writes.slice(i, i + POOLS_PER_BATCH)) {
            const [field, value, ...rest] = w.args;
            batch.update(w.ref, field as string | FieldPath, value, ...rest);
        }
        await batch.commit();
    }
}

/** How many pools are brought in line at the same time. */
const POOLS_AT_ONCE = 10;

/**
 * Bring ONE pool in line with the results, in a transaction. Returns true
 * when it wrote.
 *
 * The scores are written as `entries.<id>.totalScore`. Written from an
 * earlier read, that path RE-CREATES an entry the commissioner deleted in
 * between, as an object with a score and nothing else, and the leaderboard
 * then fails on its missing rankings (Greptile, PR #828). Read and write in
 * one transaction, so a delete or a "mark paid" either lands before the read
 * or waits for the commit.
 *
 * REVEAL FIRST, THEN SCORE, IN THIS ONE WRITE (PR 3). While picks are open an
 * entry has no rankings on the pool document: they are in its picks document
 * (`lib/playoffPicks.ts`). A result closes picks, so a pool that is not yet
 * revealed gets its picks put on the entries here, and the scores are worked
 * out from the pool as it will be after that. Scoring an entry that is not
 * revealed would give it 0. With no result stored (a reset by hand) an open
 * pool is NOT revealed: nothing has closed its picks.
 *
 * `afterRead` exists for the test only: it runs between the read and the
 * write, which is the moment the race needs.
 */
export const propagateResultsToPool = async (
    ref: DocumentReference,
    stored: StoredPlayoffResults,
    afterRead?: () => Promise<void> | void,
): Promise<boolean> => {
    return admin.firestore().runTransaction(async (t) => {
        const snap = await t.get(ref);
        if (!snap.exists) return false;
        let pool = snap.data() as PlayoffPool;
        let revealArgs: Array<string | FieldPath | unknown> = [];
        const revealed = (pool as { picksRevealed?: unknown }).picksRevealed === true;
        if (!revealed && (hasAnyPlayoffResult(stored.results) || playoffPicksClosed(pool, Date.now()))) {
            const reveal = playoffRevealUpdate(pool, await readPlayoffPicks(t, ref));
            revealArgs = reveal.args;
            pool = reveal.pool;
        }
        if (afterRead) await afterRead();
        const args = [...revealArgs, ...(playoffPoolUpdate(pool, stored) ?? [])];
        if (args.length === 0) return false;
        const [field, value, ...rest] = args;
        t.update(ref, field as string | FieldPath, value, ...rest);
        return true;
    });
};

/**
 * Bring every pool OF ONE SEASON in line with the results. A full recompute
 * from the results each time: a pool that is already in line gets no write, so
 * running it twice changes nothing the second time.
 *
 * One pool that fails does not stop the others. The failure is thrown at the
 * end, so the job reports itself unhealthy; the next run brings that pool in
 * line.
 */
export const propagatePlayoffResults = async (stored: StoredPlayoffResults, season: string): Promise<{ pools: number; written: number }> => {
    const db = admin.firestore();
    const pools = await seasonPlayoffPools(db, season);
    let written = 0;
    const failed: string[] = [];
    for (let i = 0; i < pools.length; i += POOLS_AT_ONCE) {
        const settled = await Promise.allSettled(
            pools.slice(i, i + POOLS_AT_ONCE).map((doc) => propagateResultsToPool(doc.ref, stored)),
        );
        settled.forEach((outcome, index) => {
            if (outcome.status === 'fulfilled') {
                if (outcome.value) written++;
            } else {
                failed.push(pools[i + index].id);
                logger.error(`propagatePlayoffResults: pool ${pools[i + index].id} failed`, outcome.reason);
            }
        });
    }
    if (failed.length > 0) {
        throw new Error(`Playoff results did not reach ${failed.length} of ${pools.length} pool(s): ${failed.slice(0, 10).join(', ')}`);
    }
    return { pools: pools.length, written };
};

/** Save the season's results, then bring every pool of that season in line. */
export const saveAndPropagateResults = async (stored: StoredPlayoffResults, season: string): Promise<number> => {
    const db = admin.firestore();
    await db.collection('system').doc('playoff_results').set({
        results: stored.results,
        losers: stored.losers,
        superBowlTotal: stored.superBowlTotal,
        season,
        updatedAt: Date.now(),
    });
    return (await propagatePlayoffResults(stored, season)).pools;
};

export const submitPlayoffPicks = validated(
    // Gate bounds shape only; team membership and the full-ranking rule need
    // pool context and stay below.
    { schema: submitPlayoffPicksSchema, label: "submitPlayoffPicks", appCheck: "monitor" },
    async (input, request) => {
    const { poolId, rankings, tiebreaker, entryId, entryName } = input;
    const uid = request.auth!.uid;
    // Bounded: the name is stored on the entry, and the size of an entry is
    // what `PLAYOFF_MAX_ENTRIES_TOTAL` is worked out from.
    const userName = String((request.auth!.token.name as string) || 'Anonymous').slice(0, PLAYOFF_NAME_MAX);
    const db = admin.firestore();

    // An entry id becomes one segment of a field path. It is checked before
    // anything is read, and an edit must name an entry the caller owns (below).
    if (entryId && !PLAYOFF_ENTRY_ID_PATTERN.test(entryId)) {
        throw new HttpsError('invalid-argument', 'Invalid entry id.');
    }

    const poolRef = db.collection('pools').doc(poolId);
    const tiebreakerValue = Number(tiebreaker) || 0;
    const savedName = entryName || userName; // Save custom name or fallback
    const newKey = `${uid}_${Date.now()}`;
    let pool!: PlayoffPool;

    // Transactional write: the lock, the ranking, the ownership of an edited
    // entry and the caps are all checked against fresh state, so concurrent
    // submits cannot race past any of them.
    const { key, savedAt: keySavedAt } = await db.runTransaction(async (t) => {
        const freshSnap = await t.get(poolRef);
        if (!freshSnap.exists) throw new HttpsError('not-found', 'Pool not found');
        const fresh = freshSnap.data() as PlayoffPool;
        if (fresh.type !== 'NFL_PLAYOFFS') throw new HttpsError('failed-precondition', 'This is not a Playoff Challenge pool.');
        pool = fresh;

        // Closed by the commissioner, by the lock time, or by the first result.
        if (await picksClosedInTransaction(t, db, fresh)) throw new HttpsError('failed-precondition', 'Pool is locked');

        // The field must be COMPLETE before anyone ranks it. The teams are
        // saved in Super Admin as they clinch; a ranking made on 10 teams
        // cannot be compared with one made on 14, and it would be refused as
        // an edit once the other four are added.
        const teamCount = (fresh.teams || []).length;
        if (teamCount > 0 && teamCount !== PLAYOFF_FIELD_SIZE) {
            throw new HttpsError('failed-precondition', `The playoff field is not complete yet (${teamCount} of ${PLAYOFF_FIELD_SIZE} teams). Picks open when every team is set.`);
        }

        // VALIDATION: a ranking gives every team exactly one of the values
        // 1..N. Scoring multiplies rankings[teamId] directly, so anything
        // looser lets a direct call put the top value on every team.
        const rankingError = validatePlayoffRankings(rankings, (fresh.teams || []).map((team) => team.id));
        if (rankingError) throw new HttpsError('invalid-argument', rankingError);

        const entries = fresh.entries || {};

        // THE PICKS ARE NOT WRITTEN TO THE POOL DOCUMENT (PR 3). Anyone with
        // the pool's link can read that document. The rankings and the
        // tiebreaker go to the entry's own picks document, which only this
        // player can read, and are put on the pool document when picks close
        // (`lib/playoffPicks.ts`). The pool is open here (checked above), so
        // it is not revealed.
        // ONE time for the picks document and for the entry on the pool
        // (`submittedAt`). The page gets the two by two listeners; equal
        // times tell it that the picks it holds are the ones of this save,
        // not of the save before (codex PR 3 r3).
        const savedAt = Date.now();
        // The time stored on the pick is before the lock, not only the time of
        // the check above.
        if (playoffPicksClosed(fresh, savedAt)) throw new HttpsError('failed-precondition', 'Pool is locked');
        const picksDoc = { userId: uid, rankings, tiebreaker: tiebreakerValue, updatedAt: savedAt };
        // A pool made before the marker existed gets it now, so the job that
        // looks for closed pools still to reveal can find it.
        const markerArgs: Array<string | unknown> = (fresh as { picksRevealed?: unknown }).picksRevealed === undefined
            ? ['picksRevealed', false]
            : [];

        if (entryId) {
            // EDIT. Only the caller's own, existing entry. Only the name
            // fields are written on the pool, so `paid` and the reminder
            // marks survive. Rankings an older build left on the entry are
            // removed: they are public there.
            const existing = entries[entryId];
            if (!existing) throw new HttpsError('not-found', 'Entry not found');
            if (existing.userId !== uid) throw new HttpsError('permission-denied', 'You can edit only your own entry.');
            t.set(playoffPicksRef(poolRef, entryId), picksDoc);
            t.update(
                poolRef,
                new FieldPath('entries', entryId, 'rankings'), FieldValue.delete(),
                new FieldPath('entries', entryId, 'tiebreaker'), FieldValue.delete(),
                new FieldPath('entries', entryId, 'entryName'), savedName,
                new FieldPath('entries', entryId, 'userName'), userName,
                new FieldPath('entries', entryId, 'submittedAt'), savedAt,
                ...markerArgs,
            );
            return { key: entryId, savedAt };
        }

        // NEW ENTRY.
        const userEntries = Object.values(entries).filter(e => e.userId === uid);
        const maxEntries = fresh.settings?.maxEntriesPerUser || 50; // Default to 50 to avoid blocking if unset
        if (userEntries.length >= maxEntries) {
            throw new HttpsError('resource-exhausted', `Max entries reached (${maxEntries})`);
        }
        const maxTotal = Number((fresh.settings as { maxEntriesTotal?: number } | undefined)?.maxEntriesTotal) || 0;
        if (maxTotal > 0 && Object.keys(entries).length >= maxTotal) {
            throw new HttpsError('resource-exhausted', `This pool is full (${maxTotal} entries).`);
        }
        // The hard limit, for every plan: the revealed pool document must
        // hold every entry's picks (see PLAYOFF_MAX_ENTRIES_TOTAL).
        if (Object.keys(entries).length >= PLAYOFF_MAX_ENTRIES_TOTAL) {
            throw new HttpsError('resource-exhausted', `This pool is full. A Playoff Challenge pool holds ${PLAYOFF_MAX_ENTRIES_TOTAL} entries at most.`);
        }

        // Enforce 10-player Free Plan participant lock
        const billingStatus = fresh.billing?.status ?? 'free';
        if (billingStatus === 'free' && Object.keys(entries).length >= FREE_PLAN_PARTICIPANT_CAP) {
            throw new HttpsError('failed-precondition', FREE_PLAN_FULL_MESSAGE);
        }
        // Paid-ceiling gate (NOTES-WAVE2 A2, PLAN 6b(iii)): a PAID pool cannot
        // exceed its purchased participant ceiling. No-op for free/trial pools.
        assertPaidParticipantCeiling(fresh.billing, Object.keys(entries).length);

        // No rankings and no tiebreaker here: see `picksDoc` above.
        const entryData: PlayoffEntry = {
            userId: uid,
            userName,
            entryName: savedName,
            totalScore: 0,
            submittedAt: savedAt,
            id: newKey,
        };
        t.set(playoffPicksRef(poolRef, newKey), picksDoc);
        t.update(
            poolRef,
            new FieldPath('entries', newKey), entryData,
            'participantIds', FieldValue.arrayUnion(uid),
            ...markerArgs,
        );
        return { key: newKey, savedAt };
    });

    // 5. Send Confirmation Email
    try {
        const userEmail = request.auth!.token.email;
        if (userEmail) {
            // Construct Pick List. Every piece of user text is escaped.
            const pickList = (pool.teams || [])
                .map(t => ({ ...t, rank: rankings[t.id] || 0 }))
                .sort((a, b) => b.rank - a.rank)
                .map(t => `<li style="margin-bottom: 5px;"><strong>${t.rank} pts:</strong> ${escapeHtml(String(t.name))} (${escapeHtml(String(t.seed))})</li>`)
                .join('');

            // Body Content (Inner HTML)
            const bodyContent = `
                <p>Hi ${escapeHtml(userName)},</p>
                <p>Your picks for <strong>${escapeHtml(String(pool.name))}</strong> have been saved.</p>

                <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0; color: #1f2937;">
                    <p style="margin: 0; font-weight: bold;">Entry: <span style="color: #c24208;">${escapeHtml(savedName)}</span></p>
                    <p style="margin: 5px 0 0 0;">Tiebreaker: <strong>${tiebreakerValue}</strong> (Total Points)</p>
                </div>

                <h3 style="color: #334155; font-size: 16px; margin-bottom: 15px;">Your Rankings</h3>
                <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px;">
                    <ul style="padding-left: 20px; margin: 0; color: #475569; font-size: 14px;">
                        ${pickList}
                    </ul>
                </div>
            `;

            // Render Standard Template
            const poolUrl = `${BASE_URL}/pool/${poolId}`;
            const emailHtml = renderEmailHtml('Entry Confirmed! ✅', bodyContent, poolUrl, 'View Your Entry');

            // Send via Firestore Trigger
            await sendEmail(db, userEmail, `Entry Confirmed: ${pool.name}`, emailHtml);
        }
    } catch (emailErr) {
        console.error("Failed to send confirmation email:", emailErr);
        // Non-blocking
    }

    // `savedAt`: the page waits for an entry with this time before it lets
    // the player edit again (see `ownEntriesWithPicks`).
    return { success: true, entryId: key, savedAt: keySavedAt };
    },
);

export const managePlayoffEntry = validated(
    // Discriminated on action; togglePaid's value is now a strict boolean
    // (was written raw into entries.{id}.paid).
    { schema: managePlayoffEntrySchema, label: "managePlayoffEntry", appCheck: "monitor" },
    async (input, request) => {
    const { poolId, entryId, action } = input;
    const value = input.action === 'togglePaid' ? input.value : undefined;
    const uid = request.auth!.uid;
    // CLAIM+DOC (PLAN-AUDIT-BACKEND-RESIDUE 17d). This flag widens `isManager`
    // below, so a bare `token.role === 'SUPER_ADMIN'` let a demoted admin with an
    // un-expired token toggle payment and edit entries on any pool. The doc read
    // only happens when the claim already says SUPER_ADMIN.
    const isAdmin = await hasConfirmedRole(request, 'SUPER_ADMIN');
    const db = admin.firestore();

    if (!PLAYOFF_ENTRY_ID_PATTERN.test(entryId)) throw new HttpsError('invalid-argument', 'Invalid entry id.');

    const poolRef = db.collection('pools').doc(poolId);
    const poolSnap = await poolRef.get();
    if (!poolSnap.exists) throw new HttpsError('not-found', 'Pool not found');

    const pool = poolSnap.data() as PlayoffPool;
    if (pool.type !== 'NFL_PLAYOFFS') throw new HttpsError('failed-precondition', 'This is not a Playoff Challenge pool.');
    const isManager = pool.ownerId === uid || isAdmin;
    const entry = pool.entries?.[entryId];

    if (!entry) throw new HttpsError('not-found', 'Entry not found');

    if (action === 'togglePaid') {
        if (!isManager) throw new HttpsError('permission-denied', 'Only managers can update payment status');

        // Update status. In a transaction, and only if the entry is still
        // there: a nested-field write to an entry deleted a moment ago would
        // bring it back as `{ paid }` and nothing else (same class as the
        // score write; Greptile, PR #828).
        await db.runTransaction(async (t) => {
            const freshSnap = await t.get(poolRef);
            const stillThere = (freshSnap.data() as PlayoffPool | undefined)?.entries?.[entryId];
            if (!stillThere) throw new HttpsError('not-found', 'Entry not found');
            t.update(poolRef, new FieldPath('entries', entryId, 'paid'), value);
        });

        // SEND RECEIPT EMAIL (If paid)
        if (value === true) {
            try {
                // Get user email
                let recipientEmail = '';
                // Try to find email from User collection if not on entry
                if (entry.userId) {
                    const uSnap = await db.collection('users').doc(entry.userId).get();
                    if (uSnap.exists) recipientEmail = uSnap.data()?.email;
                }

                if (recipientEmail) {
                    const subject = `Payment Received: ${pool.name}`;
                    const body = `
                        <p>Hi ${escapeHtml(String(entry.userName ?? ''))},</p>
                        <p>Your payment for <strong>${escapeHtml(String(pool.name))}</strong> has been received/confirmed by the pool manager.</p>

                        <div style="background-color: #ecfdf5; border: 1px solid #10b981; border-radius: 8px; padding: 15px; margin: 20px 0; color: #064e3b;">
                            <p style="margin: 0; font-weight: bold; font-size: 18px;">PAID ✅</p>
                            <p style="margin: 5px 0 0 0;">Entry: ${escapeHtml(String(entry.entryName || entry.userName || ''))}</p>
                            ${pool.settings?.entryFee ? `<p style="margin: 5px 0 0 0;">Amount: $${escapeHtml(String(pool.settings.entryFee))}</p>` : ''}
                        </div>

                        <p>You are all set! Good luck in the playoffs.</p>
                    `;
                    const html = renderEmailHtml('Payment Receipt', body, `${BASE_URL}/pool/${poolId}`, 'View Pool');
                    // Payment receipts are transactional — exempt from marketing opt-out
                    await sendEmail(db, recipientEmail, subject, html, { transactional: true });
                }
            } catch (err) {
                console.error("Failed to send receipt email:", err);
                // Non-blocking
            }
        }

        return { success: true, message: `Entry marked as ${value ? 'Paid' : 'Unpaid'}` };
    }

    if (action === 'delete') {
        // Checked against fresh state: the lock may have landed since the read above.
        await db.runTransaction(async (t) => {
            const freshSnap = await t.get(poolRef);
            if (!freshSnap.exists) throw new HttpsError('not-found', 'Pool not found');
            const fresh = freshSnap.data() as PlayoffPool;
            const target = fresh.entries?.[entryId];
            if (!target) throw new HttpsError('not-found', 'Entry not found');
            const isOwner = target.userId === uid;

            // Managers can delete anytime. Owners can delete before picks close.
            if (!isOwner && !isManager) {
                throw new HttpsError('permission-denied', 'You do not have permission to delete this entry');
            }
            if (isOwner && !isManager && await picksClosedInTransaction(t, db, fresh)) {
                throw new HttpsError('failed-precondition', 'Cannot delete entry after pool is locked');
            }

            // The picks document goes with the entry. Left behind, it would
            // be a ranking with no entry; the reveal ignores those, but it is
            // the player's data and the entry is gone.
            t.delete(playoffPicksRef(poolRef, entryId));

            // A player with no entry left is no longer a participant.
            const stillIn = Object.entries(fresh.entries || {})
                .some(([id, e]) => id !== entryId && e.userId === target.userId);
            if (stillIn || !target.userId) {
                t.update(poolRef, new FieldPath('entries', entryId), FieldValue.delete());
            } else {
                t.update(
                    poolRef,
                    new FieldPath('entries', entryId), FieldValue.delete(),
                    'participantIds', FieldValue.arrayRemove(target.userId),
                );
            }
        });
        return { success: true, message: 'Entry deleted' };
    }

    // Unreachable: the discriminated union admits only the two actions above.
    throw new HttpsError('invalid-argument', 'Invalid action');
    },
);

export const calculatePlayoffScores = validated(
    { schema: calculatePlayoffScoresSchema, label: "calculatePlayoffScores", auth: "required", appCheck: "monitor" },
    async ({ poolId }, request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
    const db = admin.firestore();

    const poolRef = db.collection('pools').doc(poolId);
    const poolSnap = await poolRef.get();
    if (!poolSnap.exists) throw new HttpsError('not-found', 'Pool not found');

    // We do nothing here, just acknowledge. Calculation is done via global triggers now.
    // Kept to avoid breaking legacy frontend calls if any exist.
    return { success: true, message: "Use Global Update instead" };
});

export const updateGlobalPlayoffResults = validated(
    // Wrapper upgrades the old doc-only role check to claim+doc (sweep C5).
    { schema: updateGlobalPlayoffResultsSchema, label: "updateGlobalPlayoffResults", role: "SUPER_ADMIN", appCheck: "monitor" },
    async (input) => {
        const season = playoffSeasonFor(Date.now());
        const snap = await admin.firestore().collection('system').doc('playoff_results').get();
        const previous = readStoredPlayoffResults(snap.data(), season);
        const count = await saveAndPropagateResults(manualPlayoffResults(input, previous), season);
        return { success: true, poolsUpdated: count, season };
    },
);

// Scheduled Function: Check ESPN Scores
export const checkPlayoffScores = onSchedule("every 30 minutes", withHeartbeat('checkPlayoffScores', async () => {
    // PLAN-AUDIT-SCAN-BOUNDS 1.3: the NFL postseason lives in Jan–early Feb;
    // this job used to fetch ESPN every 30 minutes YEAR-ROUND (~17,500
    // fetches/yr for ~3 useful weeks). Off-window it returns healthy with an
    // explicit detail so monitors don't cry wolf. The config read is fail-open
    // to the window: in-window, a config error still syncs.
    let forceActive: boolean | undefined;
    try {
        const cfg = await admin.firestore().doc("system/config").get();
        forceActive = (cfg.data() as { playoffSync?: { forceActive?: boolean } } | undefined)?.playoffSync?.forceActive;
    } catch {
        forceActive = undefined;
    }
    if (!playoffSyncInWindow(new Date(), forceActive)) {
        logger.info("checkPlayoffScores: off-season skip (window Jan 1 – Feb 20 UTC; override system/config.playoffSync.forceActive)");
        return { ok: true, detail: { offSeasonSkip: true } };
    }

    const season = playoffSeasonFor(Date.now());
    logger.info(`Checking ESPN Playoff Scores for the ${season} season...`);

    try {
        // Every playoff week of THIS season is asked for by name, every run.
        // The bare scoreboard returns only ESPN's current week, so a final
        // missed before ESPN rolled the week was never picked up.
        const events: unknown[] = [];
        const failures: string[] = [];
        for (const week of ESPN_PLAYOFF_WEEKS) {
            const resp = await fetch(playoffScoreboardUrl(ESPN_SITE_API, season, week));
            // A 429 or 5xx used to return undefined, which the wrapper reads as
            // success — so a sustained ESPN outage would keep stamping fresh healthy
            // beats while playoff results were never propagated.
            if (!resp.ok) {
                failures.push(`week ${week}: HTTP ${resp.status}`);
                continue;
            }
            const data = await resp.json();
            if (Array.isArray(data?.events)) events.push(...data.events);
        }
        if (failures.length === ESPN_PLAYOFF_WEEKS.length) {
            return { ok: false, error: `ESPN scoreboard failed for every playoff week (${failures.join('; ')})` };
        }

        const found = parsePlayoffEvents(events, season);
        for (const name of found.unmapped) logger.warn(`Could not map ESPN team to ID: ${name}`);

        // 1. Get this season's stored results (another season's read as empty)
        const db = admin.firestore();
        const docSnap = await db.collection('system').doc('playoff_results').get();
        const previous = readStoredPlayoffResults(docSnap.data(), season);

        // 2. Join what the feed has with what is stored
        const merged = mergePlayoffResults(previous.results, found.winners);
        const losers = [...new Set([...previous.losers, ...found.losers])];
        const superBowlTotal = found.superBowlTotal ?? previous.superBowlTotal;
        const hasUpdates = merged.changed
            || losers.length !== previous.losers.length
            || superBowlTotal !== previous.superBowlTotal;

        // 3. Save when the feed has something new. Then bring the pools in
        // line EVERY run, new results or not: if an earlier run saved the
        // results and then failed part-way through the pools, the feed has
        // nothing new for the next run, and the pools it missed would stay
        // stale for good (codex r2). A pool already in line gets no write.
        const stored: StoredPlayoffResults = { results: merged.results, losers, superBowlTotal };
        let repaired = 0;
        if (hasUpdates) {
            logger.info("Propagating new playoff results...");
            await saveAndPropagateResults(stored, season);
        } else if (hasAnyPlayoffResult(stored.results)) {
            repaired = (await propagatePlayoffResults(stored, season)).written;
            if (repaired > 0) logger.warn(`checkPlayoffScores: ${repaired} pool(s) were behind the stored results and were brought in line.`);
        } else {
            logger.info("No new playoff results found.");
        }
        if (failures.length > 0) {
            return { ok: false, error: `ESPN scoreboard failed for ${failures.join('; ')}`, detail: { hasUpdates, repaired } };
        }
        return { detail: { hasUpdates, repaired, season, unmapped: found.unmapped.length } };

    } catch (error) {
        // Caught so a scheduled run does not become an unhandled rejection —
        // but nothing was checked, and a healthy heartbeat would say otherwise.
        logger.error("Error checking playoff scores:", error);
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}));

/**
 * Copy the season's teams onto every pool of that season, with `eliminated`
 * set from the stored results. Pools of other seasons are left alone.
 */
async function syncTeamsToSeasonPools(db: Firestore, teams: PlayoffTeam[], season: string): Promise<number> {
    const resultsSnap = await db.collection('system').doc('playoff_results').get();
    const stored = readStoredPlayoffResults(resultsSnap.data(), season);
    const marked = withEliminated(teams, eliminatedPlayoffTeams(teams, stored.results, stored.losers));
    const pools = await seasonPlayoffPools(db, season);
    await commitInChunks(db, pools.map((doc) => ({ ref: doc.ref, args: ['teams', marked] })));
    return pools.length;
}

export const onPlayoffConfigUpdate = onDocumentWritten("config/playoffs", async (event) => {
    const after = event.data?.after.data();
    const season = playoffSeasonFor(Date.now());
    const teams = seasonPlayoffTeams(after, season);

    // Deleted, no teams, or not this season's config: nothing to copy.
    if (!teams) {
        logger.info(`Playoff Config Sync: config/playoffs has no teams for the ${season} season. Nothing synced.`);
        return;
    }

    const count = await syncTeamsToSeasonPools(admin.firestore(), teams, season);
    logger.info(`Playoff Config Sync: Updated ${count} pools of the ${season} season with new team data.`);
});

/**
 * Callable function to manually force a sync of the global playoff config to
 * this season's pools. Useful if the trigger fails or for retro-fixing.
 */
export const syncPlayoffPools = validated(
    // SUPER_ADMIN only — this fans out a write across every playoff pool of the season.
    { schema: syncPlayoffPoolsSchema, label: "syncPlayoffPools", role: "SUPER_ADMIN", appCheck: "monitor" },
    async () => {
    const db = admin.firestore();
    const season = playoffSeasonFor(Date.now());
    const configSnap = await db.doc("config/playoffs").get();
    if (!configSnap.exists) {
        throw new HttpsError('not-found', 'Global Playoff Config not found');
    }

    const teams = seasonPlayoffTeams(configSnap.data(), season);
    if (!teams) {
        throw new HttpsError('failed-precondition', `Global Config has no teams saved for the ${season} season. Save the Playoff Challenge Configuration first.`);
    }

    const count = await syncTeamsToSeasonPools(db, teams, season);
    if (count === 0) {
        return { success: true, count: 0, message: `No ${season} playoff pools found.` };
    }
    logger.info(`Manual Playoff Sync: Updated ${count} pools of the ${season} season.`);
    return { success: true, count, message: `Successfully synced ${count} pools.` };
    },
);
