
import * as functions from "firebase-functions/v2";
import { Timestamp } from "firebase-admin/firestore";
import * as admin from "firebase-admin";
import { GameState } from "./types";
import { writeAuditEvent, computeDigitsHash } from "./audit";
import { withHeartbeat } from "./lib/heartbeat";
import { autoLockVerdict } from "./lib/heartbeatVerdicts";
import { isUsableAxis } from "./lib/squaresGame";
import { randomInt } from "crypto";
import { SQUARES_LOCK_LEAD_MS } from "./shared/squaresDefaults";
import { playoffLockAt, playoffLockDue, playoffPicksClosed, playoffSeasonFor } from "./shared/playoffRules";
import { readPlayoffPicks, revealPlayoffPicks } from "./lib/playoffPicks";
import { playoffRevealUpdate } from "./lib/playoffSeason";
import { propLockDue } from "./shared/propsRules";

const db = admin.firestore();

// --- HELPER: GENERATE DIGITS ---
// Fisher-Yates shuffle — produces a uniform permutation of 0-9. A
// `.sort(() => Math.random() - 0.5)` shuffle is biased, which is unacceptable
// for axis numbers that determine real-money payouts.
//
// Over `crypto.randomInt`, as `lockPool` and the quarter draws in
// scoreUpdates.ts are: these numbers decide who is paid (sweep SW2).
function generateDigits(): number[] {
    const nums = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = nums.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [nums[i], nums[j]] = [nums[j], nums[i]];
    }
    return nums;
}

// Normalize a lockAt value (number | Firestore Timestamp | date string) to ms.
function toMillis(raw: any): number {
    if (typeof raw === 'number') return raw;
    return raw?.toMillis?.() ?? new Date(raw).getTime();
}

// Lock pools with bounded concurrency so the ~1PM Sunday lock wave (hundreds of
// pools due in the same run) finishes inside the scheduler budget instead of
// serializing — otherwise stragglers lock AFTER kickoff, which is unacceptable
// for a real-money grid. Each executeAutoLock is an independent per-pool
// transaction, so running them in parallel is safe.
/** Returns how many pools FAILED to lock — see the heartbeat verdict below. */
async function lockAllWithConcurrency(pools: GameState[], limit = 15): Promise<number> {
    let failed = 0;
    for (let i = 0; i < pools.length; i += limit) {
        const results = await Promise.all(pools.slice(i, i + limit).map(p => executeAutoLock(p)));
        failed += results.filter((ok) => !ok).length;
    }
    return failed;
}

// --- DEDICATED AUTO-LOCK SCHEDULER (Runs Every 1 Minute) ---
/**
 * How far ahead of its lock time a grid is locked: 30 seconds, for every pool
 * type this job handles.
 *
 * For a squares grid this was raised to 90 seconds for a while, so that this
 * job always reached a grid before `runReminders` did — that job had its own
 * auto-lock, which drew the numbers with a biased shuffle. That copy is gone
 * (plan K7): `reminders.ts` calls `executeAutoLock` below, so it no longer
 * matters which job gets there first and there is nothing to win a race
 * against. 90 seconds cost players a minute of picking for no reason.
 *
 * The number is in `shared/squaresDefaults.ts`, because the pool page shows
 * players when picks close and has to be working from the same one.
 */
export { SQUARES_LOCK_LEAD_MS };

export const autoLockPools = functions.scheduler.onSchedule(
    { schedule: "every 1 minutes", timeoutSeconds: 300, memory: "512MiB" },
    withHeartbeat('autoLockPools', async () => {
    const now = Date.now();
    // A pool SELECTED for auto-lock whose deadline is unparseable can never
    // lock — it is skipped silently, every minute, forever. Counted so the
    // heartbeat says so instead of reporting a clean run.
    let invalidDeadlines = 0;
    console.log(`[AutoLock] Starting auto-lock check at ${new Date(now).toISOString()}`);

    try {
        // Query SQUARES pools (legacy path — reminders.lock.enabled)
        const squaresSnapshot = await db.collection("pools")
            .where("reminders.lock.enabled", "==", true)
            .where("isLocked", "==", false)
            .get();

        // Query BRACKET pools — these use a root-level lockAt field and status
        // They don't require reminders.lock.enabled; any pool with a lockAt should auto-lock.
        const bracketSnapshot = await db.collection("pools")
            .where("type", "==", "BRACKET")
            .where("status", "in", ["DRAFT", "OPEN"])
            .where("lockAt", "<=", now + 30000)
            .get();

        // Query NFL_PLAYOFFS pools — they lock at the root-level `lockDate`
        // (PLAN-PLAYOFF-CHALLENGE-READY). Before this query nothing locked a
        // Playoff Challenge pool but the commissioner's button.
        //
        // THIS SEASON ONLY (codex r3): this job runs every minute, so a query
        // that also returned every old pool nobody locked would read each of
        // them 525,600 times a year, for good. Three EQUALITY filters, so no
        // composite index is needed; the lock time is compared below. An old
        // pool needs no lock from here: the server refuses its picks by its
        // lock time and by its results whatever `isLocked` says.
        const playoffSnapshot = await db.collection("pools")
            .where("type", "==", "NFL_PLAYOFFS")
            .where("isLocked", "==", false)
            .where("season", "==", playoffSeasonFor(now))
            .get();

        // Query stand-alone PROPS pools: they lock at the root-level
        // `lockDate` too (PLAN-SIDE-HUSTLE-READY item 3). Two EQUALITY
        // filters, so no composite index; the lock time is compared below.
        //
        // What bounds it: a pool leaves this set the minute it is locked, and
        // every pool made from now on has a lock time, so the set is the pools
        // still open for cards. A pool from before lock times existed has no
        // `lockDate`; while its commissioner leaves it unlocked it stays in
        // the set and is read each run. There is no season to filter on, and
        // a `lockDate <=` range filter here would need a composite index.
        const propsSnapshot = await db.collection("pools")
            .where("type", "==", "PROPS")
            .where("isLocked", "==", false)
            .get();

        console.log(`[AutoLock] Found ${squaresSnapshot.size} SQUARES pools, ${bracketSnapshot.size} BRACKET pools, ${playoffSnapshot.size} unlocked NFL_PLAYOFFS pools, ${propsSnapshot.size} unlocked PROPS pools`);

        // Collect the pools that are actually due (lockAt within 30s), then lock
        // them with bounded concurrency below.
        const duePools: GameState[] = [];

        for (const doc of squaresSnapshot.docs) {
            const pool = { ...doc.data(), id: doc.id } as GameState;
            const raw = pool.reminders?.lock?.lockAt;
            if (!raw) continue;
            const lockAtNum = toMillis(raw);
            if (isNaN(lockAtNum)) {
                invalidDeadlines++;
                console.warn(`[AutoLock] Invalid lockAt for pool ${pool.id}:`, raw);
                continue;
            }
            if (lockAtNum - now <= SQUARES_LOCK_LEAD_MS) duePools.push(pool);
        }

        for (const doc of bracketSnapshot.docs) {
            const pool = { ...doc.data(), id: doc.id } as GameState;
            const raw = (pool as any).lockAt;
            if (!raw) continue;
            const lockAtNum = toMillis(raw);
            if (isNaN(lockAtNum)) {
                invalidDeadlines++;
                console.warn(`[AutoLock] Invalid lockAt for BRACKET pool ${pool.id}:`, raw);
                continue;
            }
            if (lockAtNum - now <= SQUARES_LOCK_LEAD_MS) duePools.push(pool);
        }

        for (const doc of playoffSnapshot.docs) {
            const pool = { ...doc.data(), id: doc.id } as GameState;
            const lockDate: unknown = doc.get('lockDate');
            // The stored time or the first kickoff, whichever is earlier. So a
            // pool with a bad or a missing lock time locks at the kickoff.
            const lockAt = playoffLockAt(doc.data());
            if (playoffLockDue(lockDate, now) === 'invalid') {
                // Only a pool with no kickoff either can never lock. The rest
                // must not make the job report a failure every minute.
                if (lockAt === null) invalidDeadlines++;
                console.warn(`[AutoLock] Invalid lockDate for NFL_PLAYOFFS pool ${pool.id}:`, lockDate);
            }
            if (playoffLockDue(lockAt, now) === 'due') {
                duePools.push(pool);
            }
        }

        for (const doc of propsSnapshot.docs) {
            const pool = { ...doc.data(), id: doc.id } as GameState;
            const lockDate: unknown = doc.get('lockDate');
            const verdict = propLockDue(lockDate, now);
            if (verdict === 'invalid') {
                invalidDeadlines++;
                console.warn(`[AutoLock] Invalid lockDate for PROPS pool ${pool.id}:`, lockDate);
            } else if (verdict === 'due') {
                duePools.push(pool);
            }
        }

        console.log(`[AutoLock] Locking ${duePools.length} due pool(s) with bounded concurrency`);
        let failed = await lockAllWithConcurrency(duePools);

        // PLAYOFF PICKS STILL TO REVEAL (PLAN-PLAYOFF-CHALLENGE-READY PR 3).
        // The lock above reveals a pool's picks in its own transaction, and
        // so does the pool trigger when a commissioner locks. This is the
        // repair for a reveal that did not happen: a trigger that failed, or
        // a pool closed some other way. Three EQUALITY filters, so no
        // composite index. A pool leaves this set when it is revealed.
        const unrevealedSnapshot = await db.collection("pools")
            .where("type", "==", "NFL_PLAYOFFS")
            .where("season", "==", playoffSeasonFor(now))
            .where("picksRevealed", "==", false)
            .get();
        let revealsDue = 0;
        for (const doc of unrevealedSnapshot.docs) {
            if (!playoffPicksClosed(doc.data(), now)) continue;
            revealsDue++;
            try {
                if (await revealPlayoffPicks(doc.ref)) console.log(`[AutoLock] Revealed picks: ${doc.id}`);
            } catch (e) {
                failed++;
                console.error(`[AutoLock] Failed to reveal picks for pool ${doc.id}:`, e);
            }
        }

        console.log(`[AutoLock] Completed auto-lock check`);
        // A pool that failed to lock leaves picks OPEN past its deadline. The
        // per-pool catch stops one failure taking the batch down, which meant a
        // run where none of the due pools locked still reported healthy.
        return autoLockVerdict({ duePools: duePools.length + revealsDue, failed, invalidDeadlines });
    } catch (error) {
        // Caught so a scheduled run cannot become an unhandled rejection — but
        // NO pool was locked, and this job runs every minute on the path that
        // closes pick submission. A healthy heartbeat here would be a lie.
        console.error(`[AutoLock] Critical error:`, error);
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}));


// --- EXECUTE AUTO LOCK ---
/**
 * True when the pool was locked; false when the transaction failed.
 *
 * THE ONE AUTO-LOCK. Exported because the reminders job calls it too (plan
 * K7): a squares grid whose time has passed is locked by this function
 * whichever job notices first. It is a transaction that re-reads the pool and
 * does nothing if the grid is already locked, so two callers cannot both draw.
 */
export async function executeAutoLock(pool: GameState): Promise<boolean> {
    const poolRef = db.collection('pools').doc(pool.id);

    try {
        await db.runTransaction(async (t) => {
            const doc = await t.get(poolRef);
            if (!doc.exists) return; // Deleted?
            const currentPool = doc.data() as any;

            if (currentPool.isLocked) {
                console.log(`[AutoLock] Skipped - already locked: ${pool.id}`);
                return;
            }

            const updates: any = {
                isLocked: true,
                updatedAt: Timestamp.now(),
            };

            const type = currentPool.type || 'SQUARES';

            // Specific logic per pool type
            if (type === 'SQUARES') {
                updates.lockGrid = true; // Legacy/UI sync

                // THE NUMBERS ARE DRAWN ONCE (PLAN-SQUARES-REOPEN D9; sweep SW2).
                // This used to draw a fresh set on every auto-lock, so a grid
                // that had been locked by hand and then unlocked by an old
                // browser bundle (which leaves the numbers in place) was
                // re-rolled at kickoff. `lockPool` keeps a grid's numbers; so
                // does this. `unlockSquaresPool` is the one way to discard them.
                if (!isUsableAxis(currentPool.axisNumbers)) {
                    const axisNumbers = {
                        home: generateDigits(),
                        away: generateDigits(),
                    };
                    updates.axisNumbers = axisNumbers;

                    // Handle 4-Set initialization
                    if (currentPool.numberSets === 4) {
                        updates.quarterlyNumbers = {
                            q1: axisNumbers
                        };
                    }

                    // Log Digits Generation
                    const digitsHash = computeDigitsHash({ home: axisNumbers.home, away: axisNumbers.away, poolId: pool.id, period: 'q1' });
                    await writeAuditEvent({
                        poolId: pool.id,
                        type: 'DIGITS_GENERATED',
                        message: 'Auto-Generated Axis Numbers upon Auto-Lock',
                        severity: 'INFO',
                        actor: { uid: 'system', role: 'SYSTEM', label: 'AutoLock' },
                        payload: { period: 'initial', commitHash: digitsHash, numberSets: currentPool.numberSets }
                        // NO dedupeKey - prevent read-after-write error
                    }, t);
                }
            } else if (type === 'BRACKET') {
                updates.status = 'LOCKED';
                updates.lockAt = Timestamp.now(); // Ensure sync
            }
            // PROPS and NFL_PLAYOFFS just use isLocked: true

            // A Playoff Challenge pool's picks go on the pool document in the
            // same transaction as the lock (lib/playoffPicks.ts). The read is
            // here because a transaction does all its reads before its writes.
            const revealArgs = type === 'NFL_PLAYOFFS' && currentPool.picksRevealed !== true
                ? playoffRevealUpdate(currentPool, await readPlayoffPicks(t, poolRef)).args
                : [];

            t.update(poolRef, updates);
            if (revealArgs.length > 0) {
                const [field, value, ...rest] = revealArgs;
                t.update(poolRef, field as string, value, ...rest);
            }

            // Generic Audit Log
            await writeAuditEvent({
                poolId: pool.id,
                type: 'POOL_LOCKED',
                message: 'Auto-locked by system (Timer)',
                severity: 'INFO',
                actor: { uid: 'system', role: 'SYSTEM', label: 'AutoLock' }
                // NO dedupeKey - auto-lock should only happen once anyway
            }, t);
        });

        console.log(`[AutoLock] SUCCESSFULLY LOCKED: ${pool.id}`);
        return true;
    } catch (e) {
        console.error(`[AutoLock] Failed to lock pool ${pool.id}:`, e);
        return false;
    }
}
