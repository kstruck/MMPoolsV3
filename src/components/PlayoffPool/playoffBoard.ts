/**
 * The Playoff Challenge leaderboard, as data. PURE: no React, no Firebase.
 *
 * The pool page used to work this out inline with its own multiplier fallback
 * (`|| 1`, and 1/2/4/8 on the rules tab) and broke a tie on the entry NAME.
 * It now reads the same rules the server scores with (`shared/playoffRules`).
 * PLAN-PLAYOFF-CHALLENGE-READY C3 / C4.
 */
import {
  PLAYOFF_ROUNDS,
  PLAYOFF_FIELD_SIZE,
  PLAYOFF_MAX_ENTRIES_TOTAL,
  rankPlayoffEntries,
  resolveRoundMultipliers,
  roundWinners,
  type PlayoffRound,
} from '@shared/playoffRules';

export interface BoardEntry {
  id?: string;
  userId: string;
  userName: string;
  entryName?: string;
  rankings?: Record<string, number>;
  tiebreaker?: number;
  paid?: boolean;
}

export type BoardRow<T extends BoardEntry> = T & {
  /** The key of the entry in `pool.entries`: the id the server knows it by. */
  entryKey: string;
  roundScores: Record<PlayoffRound, number>;
  totalScore: number;
  rank: number;
  /** How far the tiebreaker guess is from the actual total; null until that is known. */
  tiebreakerOff: number | null;
};

interface BoardPool<T extends BoardEntry> {
  entries?: Record<string, T> | null;
  results?: unknown;
  settings?: { scoring?: { roundMultipliers?: unknown } | null } | null;
  superBowlTotal?: number | null;
}

/** The actual Super Bowl total, when it is known. */
export function knownSuperBowlTotal(pool: { superBowlTotal?: number | null }): number | null {
  const total = pool.superBowlTotal;
  return typeof total === 'number' && Number.isFinite(total) ? total : null;
}

/**
 * Every entry with its score for each round, its total and its rank.
 *
 * Order: higher total first. A tie on the total is broken by the tiebreaker
 * (the guess closest to the actual Super Bowl total) once that total is
 * known. Entries that are still tied share a rank; among them the order is by
 * name, only so that the list does not move between renders.
 */
export function buildPlayoffLeaderboard<T extends BoardEntry>(pool: BoardPool<T>): Array<BoardRow<T>> {
  const multipliers = resolveRoundMultipliers(pool.settings?.scoring?.roundMultipliers);
  const actual = knownSuperBowlTotal(pool);

  const scored = Object.entries(pool.entries || {}).map(([entryKey, entry]) => {
    const roundScores = {} as Record<PlayoffRound, number>;
    let totalScore = 0;
    for (const round of PLAYOFF_ROUNDS) {
      let score = 0;
      for (const teamId of new Set(roundWinners(pool.results, round))) {
        const points = entry.rankings?.[teamId];
        if (typeof points === 'number' && Number.isFinite(points)) score += points * multipliers[round];
      }
      roundScores[round] = score;
      totalScore += score;
    }
    const guess = entry.tiebreaker;
    const tiebreakerOff = actual !== null && typeof guess === 'number' && Number.isFinite(guess)
      ? Math.abs(guess - actual)
      : null;
    return { ...entry, entryKey, roundScores, totalScore, tiebreakerOff };
  });

  // Name order first; the rank sort is stable, so ties keep it.
  scored.sort((a, b) => (a.entryName || a.userName || '').localeCompare(b.entryName || b.userName || ''));
  return rankPlayoffEntries(scored, actual) as Array<BoardRow<T>>;
}

/** Can picks be made on this field? The server refuses until all 14 teams are set. */
export function playoffFieldReady(teams: readonly unknown[] | null | undefined): boolean {
  return Array.isArray(teams) && teams.length === PLAYOFF_FIELD_SIZE;
}

/** How many more entries this player may add. `null` means the pool sets no limit of its own. */
export function entriesLeftForPlayer(
  pool: { settings?: { maxEntriesPerUser?: unknown; maxEntriesTotal?: unknown } | null; entries?: Record<string, { userId: string }> | null },
  userId: string,
): number {
  const entries = Object.values(pool.entries || {});
  // The server's own default when the pool stores no per-player limit.
  const perPlayer = Number(pool.settings?.maxEntriesPerUser) || 50;
  let left = perPlayer - entries.filter((e) => e.userId === userId).length;
  const total = Number(pool.settings?.maxEntriesTotal) || 0;
  if (total > 0) left = Math.min(left, total - entries.length);
  // The server's hard limit for every pool, whatever the pool's own says.
  left = Math.min(left, PLAYOFF_MAX_ENTRIES_TOTAL - entries.length);
  return Math.max(0, left);
}

/**
 * A player's picks for one entry, from `pools/{id}/playoffPicks/{entryId}`.
 * While picks are open the pool document holds no rankings (anyone with the
 * link can read it); the player's own picks come from these documents.
 */
export interface OwnPlayoffPicks {
  rankings: Record<string, number>;
  tiebreaker: number;
  /** The time of the save. The entry on the pool has the same time as `submittedAt`. */
  updatedAt?: number;
}

/** True when this entry's rankings are on the pool document, so they may be shown. */
export function entryPicksShown(entry: { rankings?: Record<string, number> }): boolean {
  return !!entry.rankings && Object.keys(entry.rankings).length > 0;
}

/**
 * One player's entries, each with its picks.
 *
 * Open pool: the picks come from the player's own picks documents. Revealed
 * pool: the pool document is the record, so its rankings are used as they are.
 * An entry with no picks document (a pool from before picks were private)
 * keeps what the pool document has.
 *
 * NOT IN STEP. The entry and its picks come by two listeners. A save writes
 * one time to both (`submittedAt` on the entry, `updatedAt` on the picks).
 * When the two times differ, one listener is behind: the picks in hand may be
 * the ones of the save before. The entry then gets NO picks, so the page
 * shows "loading" and does not open an edit on old picks (codex PR 3 r3).
 * The same holds while NEITHER listener has the page's own last save yet
 * (`savedAt`, from the reply of the save).
 */
export function ownEntriesWithPicks<T extends BoardEntry>(
  pool: { entries?: Record<string, T>; picksRevealed?: boolean },
  userId: string | undefined,
  picks: Record<string, OwnPlayoffPicks>,
  savedAt: Record<string, number> = {},
): Array<T & { id: string }> {
  if (!userId || !pool.entries) return [];
  return Object.entries(pool.entries)
    .filter(([, entry]) => entry.userId === userId)
    .map(([id, entry]) => {
      const own = pool.picksRevealed === true ? undefined : picks[id];
      if (!own) return { ...entry, id };
      const submittedAt = (entry as { submittedAt?: unknown }).submittedAt;
      // `savedAt[id]`: this page saved the entry at that time. An entry that
      // is older than that has not arrived yet, and its picks are old too.
      const behindOwnSave = id in savedAt && !(typeof submittedAt === 'number' && submittedAt >= savedAt[id]);
      const inStep = own.updatedAt === submittedAt && !behindOwnSave;
      return inStep
        ? { ...entry, id, rankings: own.rankings, tiebreaker: own.tiebreaker }
        : { ...entry, id, rankings: undefined, tiebreaker: undefined };
    });
}
