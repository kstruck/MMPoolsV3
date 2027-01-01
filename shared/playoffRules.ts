// NFL Playoff Challenge (pool type NFL_PLAYOFFS) — the rules, in one place.
//
// PURE: no Firebase, no I/O. The server scores with these functions and the
// pool page displays with them, so the two cannot disagree. Before this file
// there were three different default multiplier tables (server 10/12/15/20,
// wizard 1/2/3/4, rules tab 1/2/4/8) and the leaderboard used a fourth
// (`|| 1`). PLAN-PLAYOFF-CHALLENGE-READY.

import { playoffKickoffFor } from './playoffKickoff';

export const PLAYOFF_ROUNDS = ['WILD_CARD', 'DIVISIONAL', 'CONF_CHAMP', 'SUPER_BOWL'] as const;
export type PlayoffRound = (typeof PLAYOFF_ROUNDS)[number];
export type PlayoffResults = Partial<Record<PlayoffRound, string[]>>;
export type RoundMultipliers = Record<PlayoffRound, number>;

/** What the create wizard stamps on every new pool, and the one fallback. */
export const DEFAULT_ROUND_MULTIPLIERS: RoundMultipliers = {
  WILD_CARD: 1,
  DIVISIONAL: 2,
  CONF_CHAMP: 3,
  SUPER_BOWL: 4,
};

/** How many teams win in each round of a 14-team field. */
export const ROUND_WINNER_COUNT: Record<PlayoffRound, number> = {
  WILD_CARD: 6,
  DIVISIONAL: 4,
  CONF_CHAMP: 2,
  SUPER_BOWL: 1,
};

/** The size of the NFL playoff field. A pool is playable only with all of them. */
export const PLAYOFF_FIELD_SIZE = 14;

/**
 * The most entries one Playoff Challenge pool can hold, whatever its plan or
 * its own limit says.
 *
 * WHY. When picks close, every entry's rankings are copied onto the pool
 * document in one write, and a Firestore document holds 1 MiB. While picks are
 * open an entry on that document is small (no rankings), so without this limit
 * a pool could take more entries than its revealed document can hold. The
 * reveal would then fail every time, and with it the lock and the scores
 * (codex PR 3 r2). At this limit the revealed document stays under 1 MiB with
 * names of the longest size the server stores
 * (`PLAYOFF_NAME_MAX`, tested in `playoffSeason.test.ts`).
 */
export const PLAYOFF_MAX_ENTRIES_TOTAL = 500;

/** The longest player name or entry name stored on an entry, in characters. */
export const PLAYOFF_NAME_MAX = 200;

/**
 * The multipliers a pool scores with. A stored value is used when it is a
 * finite number of 0 or more (0 is a legal stored value on an old pool and
 * must score as 0 everywhere, not as 1 on one screen); anything else falls
 * back to the default for that round.
 */
export function resolveRoundMultipliers(stored: unknown): RoundMultipliers {
  const src = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_ROUND_MULTIPLIERS };
  for (const round of PLAYOFF_ROUNDS) {
    const v = src[round];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[round] = v;
  }
  return out;
}

/** Winners of one round, as a clean list of team ids. */
export function roundWinners(results: unknown, round: PlayoffRound): string[] {
  const list = (results && typeof results === 'object' ? (results as Record<string, unknown>)[round] : undefined);
  return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string' && t !== '') : [];
}

/** True when any round has at least one winner — the playoffs have started. */
export function hasAnyPlayoffResult(results: unknown): boolean {
  return PLAYOFF_ROUNDS.some((round) => roundWinners(results, round).length > 0);
}

/**
 * An entry's score: for every team that won in a round, the points the entry
 * put on that team times the round's multiplier. A team listed twice in one
 * round counts once.
 */
export function scorePlayoffEntry(
  rankings: Record<string, number> | undefined | null,
  results: unknown,
  multipliers: RoundMultipliers,
): number {
  const r = rankings || {};
  let score = 0;
  for (const round of PLAYOFF_ROUNDS) {
    for (const teamId of new Set(roundWinners(results, round))) {
      const points = r[teamId];
      if (typeof points === 'number' && Number.isFinite(points)) score += points * multipliers[round];
    }
  }
  return score;
}

/**
 * A ranking is valid when it gives every team in the pool exactly one of the
 * values 1..N, each value used once. Returns null when valid, else the reason.
 *
 * The old check allowed any value 0..N on any subset of teams, so a direct
 * call with every team on N was accepted and scored the maximum on every
 * winner.
 */
export function validatePlayoffRankings(rankings: unknown, teamIds: readonly string[]): string | null {
  const ids = Array.from(new Set(teamIds.filter((t) => typeof t === 'string' && t !== '')));
  const n = ids.length;
  if (n === 0) return 'The playoff teams are not set for this pool yet.';
  if (!rankings || typeof rankings !== 'object' || Array.isArray(rankings)) return 'Rankings are missing.';
  const entries = Object.entries(rankings as Record<string, unknown>);
  if (entries.length !== n) return `Rank all ${n} teams. You ranked ${entries.length}.`;
  const known = new Set(ids);
  const used = new Set<number>();
  for (const [teamId, points] of entries) {
    if (!known.has(teamId)) return `Unknown team in rankings: ${teamId}`;
    if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > n) {
      return `Invalid ranking value for ${teamId}: must be a whole number from 1 to ${n}.`;
    }
    if (used.has(points)) return `Each ranking value can be used once. ${points} is used more than once.`;
    used.add(points);
  }
  return null;
}

/**
 * The NFL season a playoff belongs to, as the pool's `season` string. The
 * playoffs of the 2026 season are played in January and February 2027, so
 * January through July belong to the year before.
 */
export function playoffSeasonFor(nowMs: number): string {
  const d = new Date(nowMs);
  const year = d.getUTCFullYear();
  return String(d.getUTCMonth() <= 6 ? year - 1 : year);
}

/** True when a pool (or a config doc) carries exactly this season. */
export function isPlayoffSeason(stored: unknown, season: string): boolean {
  return stored !== undefined && stored !== null && String(stored) === season;
}

/** A stored instant as milliseconds: a number, or a Firestore Timestamp. Null when it is not a real time. */
export function playoffMillis(value: unknown): number | null {
  const finite = (ms: unknown) => (typeof ms === 'number' && Number.isFinite(ms) ? ms : null);
  if (typeof value === 'number') return finite(value);
  if (value && typeof value === 'object') {
    const v = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof v.toMillis === 'function') return finite(v.toMillis());
    const s = typeof v.seconds === 'number' ? v.seconds : v._seconds;
    if (typeof s === 'number') return finite(s * 1000);
  }
  return null;
}

/**
 * When a pool REALLY locks by the clock: its own `lockDate` or the season's
 * first kickoff, whichever is earlier. Null when it has neither.
 *
 * The rules let a commissioner move `lockDate` to any future time, so the stored
 * value alone could keep picks open during the games. Read this, never
 * `lockDate`, for a Playoff Challenge pool.
 *
 * A pool created AT or AFTER the kickoff keeps its own lock time: `createPool`
 * lets only a super admin make one. `createdAt` is written by the server and the
 * rules refuse a commissioner's change to it.
 */
export function playoffLockAt(
  pool: { lockDate?: unknown; season?: unknown; createdAt?: unknown },
): number | null {
  const lockAt = playoffMillis(pool.lockDate);
  const kickoff = playoffKickoffFor(pool.season);
  if (kickoff === null) return lockAt;
  const createdAt = playoffMillis(pool.createdAt);
  if (createdAt !== null && createdAt >= kickoff) return lockAt;
  return lockAt === null ? kickoff : Math.min(lockAt, kickoff);
}

/**
 * Are picks closed? Closed when the commissioner locked the pool, when the
 * lock time (`playoffLockAt`) has passed, or when any playoff result exists. The last two hold
 * whatever `isLocked` says, so unlocking a pool after kickoff reopens nothing.
 *
 * Closed for good once the picks are REVEALED (`picksRevealed`): from then on
 * every player's rankings are on the pool document for all to read, so a pick
 * made or changed after that would be a pick made with the others in view.
 */
export function playoffPicksClosed(
  pool: {
    isLocked?: unknown; lockDate?: unknown; season?: unknown; createdAt?: unknown;
    results?: unknown; picksRevealed?: unknown;
  } | undefined | null,
  nowMs: number,
): boolean {
  if (!pool) return true;
  if (pool.picksRevealed === true) return true;
  if (pool.isLocked === true) return true;
  const lockAt = playoffLockAt(pool);
  if (lockAt !== null && nowMs >= lockAt) return true;
  return hasAnyPlayoffResult(pool.results);
}

/**
 * Is a Playoff Challenge pool due to lock?
 *
 * `none`: the pool has no lock time (an old pool; the commissioner locks it).
 * `invalid`: it has one that cannot be read, so it can never lock by itself.
 * `due`: the lock time has come. Unlike a squares grid there is no lead time:
 * the server refuses picks from the lock time itself, so this lock only makes
 * the pool page say so.
 */
export function playoffLockDue(lockDate: unknown, nowMs: number): 'none' | 'invalid' | 'waiting' | 'due' {
  if (lockDate === undefined || lockDate === null || lockDate === '') return 'none';
  const at = playoffMillis(lockDate);
  if (at === null) return 'invalid';
  return at <= nowMs ? 'due' : 'waiting';
}

export interface PlayoffTeamLike {
  id: string;
  seed?: number;
  eliminated?: boolean;
}

/**
 * Which teams are out.
 *
 * Two sources, joined: the losers the score feed reported, and what the
 * winners prove. Once a round has all of its winners, every team that did not
 * win it is out — except that the two top seeds do not play in the Wild Card
 * round. The second source is used only for a full 14-team field, because the
 * winner counts are for that field.
 */
export function eliminatedPlayoffTeams(
  teams: readonly PlayoffTeamLike[],
  results: unknown,
  knownLosers: readonly string[] = [],
): Set<string> {
  const ids = new Set(teams.map((t) => t.id));
  const out = new Set<string>(knownLosers.filter((t) => ids.has(t)));
  if (teams.length !== PLAYOFF_FIELD_SIZE) return out;
  for (const round of PLAYOFF_ROUNDS) {
    const winners = new Set(roundWinners(results, round));
    if (winners.size < ROUND_WINNER_COUNT[round]) continue;
    for (const team of teams) {
      if (winners.has(team.id)) continue;
      if (round === 'WILD_CARD' && Number(team.seed) === 1) continue;
      out.add(team.id);
    }
  }
  return out;
}

/** The team list with `eliminated` set from the results. Same array when nothing changed. */
export function withEliminated<T extends PlayoffTeamLike>(teams: readonly T[], eliminated: Set<string>): T[] {
  let changed = false;
  const next = teams.map((team) => {
    const flag = eliminated.has(team.id);
    if (Boolean(team.eliminated) === flag) return team;
    changed = true;
    return { ...team, eliminated: flag };
  });
  return changed ? next : (teams as T[]);
}

/**
 * Ranks for a leaderboard. Higher score first. A tie on score is broken by
 * the tiebreaker (the guess closest to the actual Super Bowl total wins) once
 * that total is known. Entries still tied share a rank: 1, 1, 3.
 */
export function rankPlayoffEntries<T extends { totalScore: number; tiebreaker?: number }>(
  entries: readonly T[],
  actualTotal: number | null | undefined,
): Array<T & { rank: number }> {
  const known = typeof actualTotal === 'number' && Number.isFinite(actualTotal);
  const distance = (e: T) =>
    known && typeof e.tiebreaker === 'number' && Number.isFinite(e.tiebreaker)
      ? Math.abs(e.tiebreaker - (actualTotal as number))
      : Number.POSITIVE_INFINITY;
  const sorted = [...entries].sort((a, b) => b.totalScore - a.totalScore || (known ? distance(a) - distance(b) : 0));
  const out: Array<T & { rank: number }> = [];
  sorted.forEach((entry, index) => {
    const prev = out[index - 1];
    const tied = prev && prev.totalScore === entry.totalScore && (!known || distance(prev) === distance(entry));
    out.push({ ...entry, rank: tied ? prev.rank : index + 1 });
  });
  return out;
}

/** One Wild Card game: the higher seed hosts. */
export interface WildCardMatchup<T> {
  conference: string;
  home: T;
  away: T;
}

/**
 * The Wild Card round, read from the seeds: in each conference seed 2 hosts
 * seed 7, 3 hosts 6 and 4 hosts 5, and seed 1 has the bye. Returns null
 * unless the field is complete: 14 teams, two conferences, seeds 1 to 7 once
 * each in both. No dates and no times: nothing here knows them.
 */
export function wildCardMatchups<T extends { id: string; seed?: number; conference?: string }>(
  teams: readonly T[] | null | undefined,
): { matchups: Array<WildCardMatchup<T>>; byes: T[] } | null {
  if (!Array.isArray(teams) || teams.length !== PLAYOFF_FIELD_SIZE) return null;
  const byConference = new Map<string, Map<number, T>>();
  for (const team of teams) {
    const conference = typeof team?.conference === 'string' ? team.conference : '';
    const seed = Number(team?.seed);
    if (!conference || !Number.isInteger(seed) || seed < 1 || seed > 7) return null;
    const seeds = byConference.get(conference) ?? new Map<number, T>();
    if (seeds.has(seed)) return null;
    seeds.set(seed, team);
    byConference.set(conference, seeds);
  }
  if (byConference.size !== 2) return null;
  const matchups: Array<WildCardMatchup<T>> = [];
  const byes: T[] = [];
  for (const conference of [...byConference.keys()].sort()) {
    const seeds = byConference.get(conference) as Map<number, T>;
    if (seeds.size !== 7) return null;
    byes.push(seeds.get(1) as T);
    for (const [home, away] of [[2, 7], [3, 6], [4, 5]] as const) {
      matchups.push({ conference, home: seeds.get(home) as T, away: seeds.get(away) as T });
    }
  }
  return { matchups, byes };
}

/** A playoff entry id: letters, digits, `_` and `-` only, so it is one field-path segment. */
export const PLAYOFF_ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;
