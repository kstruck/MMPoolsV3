/**
 * NFL Playoff Challenge: where a player's picks are kept until picks close,
 * and how they are put on the pool document ("revealed") when they do.
 *
 * WHY (PLAN-PLAYOFF-CHALLENGE-READY, C8 / PR 3). The pool document is readable
 * by anyone who has its link (`allow get: if true`, for guest share links).
 * Every entry, with its rankings and its tiebreaker guess, used to live in the
 * `entries` map on that document, so any visitor could read every player's
 * picks before the lock and copy the best ones.
 *
 * NOW. While picks are open, the rankings and the tiebreaker of an entry live
 * in `pools/{poolId}/playoffPicks/{entryId}`. The rules let only that player
 * (and a super admin) read it, and let no client write it. The entry on the
 * pool document carries the name, the owner, the paid mark and the score only.
 *
 * REVEAL. When picks close, the server copies each picks document onto its
 * entry on the pool document and sets `picksRevealed: true`. From then on the
 * leaderboard, "view picks" and the scoring read the pool document, as they
 * always did. A revealed pool is closed for good (`playoffPicksClosed`), and
 * the rules refuse a commissioner's unlock.
 *
 * Kept out of `playoffPools.ts` so `autoLock.ts` and `statsTrigger.ts` can use
 * it without an import cycle (playoffPools -> reminders -> autoLock).
 */
import * as admin from "firebase-admin";
import { FieldPath } from "firebase-admin/firestore";
import type { DocumentReference, Firestore, Transaction } from "firebase-admin/firestore";
import type { PlayoffPool } from "../types";
import { hasAnyPlayoffResult, playoffPicksClosed } from "../shared/playoffRules";
import { PlayoffPicks, playoffRevealUpdate, readStoredPlayoffResults } from "./playoffSeason";

/** The subcollection of a pool that holds one picks document per entry. */
export const PLAYOFF_PICKS_COLLECTION = 'playoffPicks';

export const playoffPicksRef = (poolRef: DocumentReference, entryId: string): DocumentReference =>
    poolRef.collection(PLAYOFF_PICKS_COLLECTION).doc(entryId);

/**
 * Every picks document of one pool, read inside a transaction. A pool holds at
 * most a few hundred entries, so this is one bounded read.
 */
export async function readPlayoffPicks(t: Transaction, poolRef: DocumentReference): Promise<Map<string, PlayoffPicks>> {
    const snap = await t.get(poolRef.collection(PLAYOFF_PICKS_COLLECTION));
    const picks = new Map<string, PlayoffPicks>();
    for (const doc of snap.docs) {
        const d = doc.data() as { rankings?: unknown; tiebreaker?: unknown };
        if (!d.rankings || typeof d.rankings !== 'object') continue;
        picks.set(doc.id, {
            rankings: d.rankings as Record<string, number>,
            tiebreaker: typeof d.tiebreaker === 'number' && Number.isFinite(d.tiebreaker) ? d.tiebreaker : 0,
        });
    }
    return picks;
}

/**
 * Are picks closed for this pool, read inside a transaction?
 *
 * The pool's own copy of the results is not enough. The season's results
 * document is written FIRST and the pools are brought in line after it, in
 * batches; a pick sent in that gap would be a pick made after a result is
 * known (codex r2). So the season's document is read in the same transaction.
 */
export async function picksClosedInTransaction(t: Transaction, db: Firestore, pool: PlayoffPool): Promise<boolean> {
    if (playoffPicksClosed(pool, Date.now())) return true;
    const season = (pool as { season?: unknown }).season;
    if (season === undefined || season === null) return false;
    const snap = await t.get(db.collection('system').doc('playoff_results'));
    // The clock again: the lock time may have come during that read.
    return hasAnyPlayoffResult(readStoredPlayoffResults(snap.data(), String(season)).results)
        || playoffPicksClosed(pool, Date.now());
}

/**
 * Reveal ONE pool's picks, in a transaction. Returns true when it wrote.
 *
 * It does nothing when the pool is not a Playoff Challenge pool, when its
 * picks are still open, or when it is already revealed. So it is safe to call
 * from every place that notices a closed pool, as often as they like.
 *
 * An entry that was deleted is not brought back: only entries that are on the
 * pool document at this read get their picks, and the read and the write are
 * one transaction.
 *
 * `afterRead` exists for the test only: it runs between the reads and the
 * write, which is the moment a race needs.
 */
export async function revealPlayoffPicks(
    poolRef: DocumentReference,
    afterRead?: () => Promise<void> | void,
): Promise<boolean> {
    const db = admin.firestore();
    return db.runTransaction(async (t) => {
        const snap = await t.get(poolRef);
        if (!snap.exists) return false;
        const pool = snap.data() as PlayoffPool;
        if (pool.type !== 'NFL_PLAYOFFS') return false;
        if ((pool as { picksRevealed?: unknown }).picksRevealed === true) return false;
        if (!(await picksClosedInTransaction(t, db, pool))) return false;
        const picks = await readPlayoffPicks(t, poolRef);
        if (afterRead) await afterRead();
        const { args } = playoffRevealUpdate(pool, picks);
        if (args.length === 0) return false;
        const [field, value, ...rest] = args;
        t.update(poolRef, field as string | FieldPath, value, ...rest);
        return true;
    });
}
