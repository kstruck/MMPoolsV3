/**
 * Who may see which brackets, and when a pool is open. Pure, so it is tested
 * without a browser. The server and firestore.rules make the real decision; this
 * file keeps the page from asking for what they will refuse.
 */
import type { BracketEntry, BracketPool, User } from '../../types';
import { isPoolOwner, isSuperAdmin } from '../../utils/auth';

/** An entry without its picks: what a commissioner gets before the lock. */
export type BracketRosterEntry = Omit<BracketEntry, 'picks' | 'tieBreakerPrediction'>;

type AccessPool = Pick<BracketPool, 'status'> & { ownerId?: string; managerUid?: string; participantIds?: string[] };

/** True when the pool is closed for picks and every bracket is shown. The same three statuses as firestore.rules. */
export const bracketsRevealed = (pool: Pick<BracketPool, 'status'>): boolean =>
    pool.status === 'LOCKED' || pool.status === 'LIVE' || pool.status === 'COMPLETED';

/**
 * Which entries the page may ask for. Firestore refuses a whole query when one
 * document in it could be forbidden, so asking for too much returns nothing.
 */
export function entryScope(pool: AccessPool, user: User | null | undefined): 'all' | 'own' | 'none' {
    if (!user?.id) return 'none';
    if (isSuperAdmin(user)) return 'all';
    const isInside = isPoolOwner(user, pool) || (pool.participantIds ?? []).includes(user.id);
    return isInside && bracketsRevealed(pool) ? 'all' : 'own';
}

/** The server's rule (createBracketEntry): only a limit above 0 is a limit. */
export const underEntryLimit = (ownCount: number, limit: number | null | undefined): boolean =>
    !(Number(limit) > 0) || ownCount < Number(limit);

/**
 * The lock time the commissioner chose, or `undefined` to use the tournament's.
 * A time in the box that came from the tournament is not a choice: it may be old
 * by now, and it wins over a time that was saved before.
 */
export const chosenLockAt = (
    inBox: number | undefined, saved: number | undefined, fromTournament: (number | undefined)[],
): number | undefined =>
    inBox && fromTournament.includes(inBox) ? undefined : inBox || saved || undefined;

/**
 * What Publish saves. The commissioner's own lock time wins, then the
 * tournament's. 0 is "no time yet", and it is written, so that it replaces a time
 * that was saved before. `null` means the time has passed: the pool would lock at once.
 */
export function publishUpdate(
    chosenLockAt: number | null | undefined, tournamentLockAt: number | null | undefined, now: number,
): { status: 'OPEN'; lockAt: number } | null {
    const lockAt = chosenLockAt || tournamentLockAt || 0;
    return lockAt === 0 || lockAt > now ? { status: 'OPEN', lockAt } : null;
}
