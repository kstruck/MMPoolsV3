/**
 * The lock facts the AI Commissioner gets for a pool. PURE — no firebase-admin,
 * no provider SDK — so it is unit-testable by itself.
 *
 * WHY THIS EXISTS. On 2026-12-13 a member asked "when does the pool lock?" and
 * the AI answered that it had no lock time, while the pool page showed
 * "Grid locks Fri, Dec 25, 2:29 PM" right above the question. The AI was not
 * wrong: the facts held teams, payouts, scores, digits and the audit trail,
 * and nothing about the lock. Its prompt tells it to list a missing fact and
 * not to guess one, so it did. The same hole was in every pool type.
 *
 * Each moment comes from the function that ENFORCES it, so the AI and the
 * server cannot state two different deadlines:
 *   - squares:        `squaresPicksCloseMs`   (the pool page reads it too)
 *   - bracket:        root `lockAt`           (`autoLock.ts` locks on it)
 *   - props, playoff: `lockDate`              (`propPicksClosed`, `playoffPicksClosed`)
 *   - NFL season:     `weekLockAtFor`, `nextLockAtFor`, `gameLockAtFor`,
 *     `isGameLockedFor`, `isWeekLockedFor` from `shared/nflLockMode.ts` — the
 *     module the server imports to enforce picks — over the FULL current week
 *     (`nflSeasonWeekFacts`). With no week to read (season over, schedule not
 *     loaded) only the rule is given, never a time: a wrong deadline is worse
 *     than none.
 */
import { squaresPicksCloseMs } from "../shared/squaresDefaults";
import { playoffMillis, playoffPicksClosed } from "../shared/playoffRules";
import { propPicksClosed } from "../shared/propsRules";
import {
    nflLockMode, lockBufferMinutesFor, weekLockAtFor, nextLockAtFor, gameLockAtFor, isGameLockedFor, isWeekLockedFor,
    type NFLLockPool,
} from "../shared/nflLockMode";
import { squaresGameHasStarted } from "./squaresGame";

export interface PoolLockFacts {
    /** ONE_TIME: the whole pool locks once. PER_WEEK / PER_GAME: NFL season pools. */
    rule: "ONE_TIME" | "PER_WEEK" | "PER_GAME";
    /** True when the pool is shut now. Always false on an NFL season pool: see `note`. */
    isLocked: boolean;
    /** True when the pool will shut by itself at `picksCloseAtUtc`. */
    locksAutomatically: boolean;
    /** When picks close, ISO 8601 in UTC. `null` when there is no set time. */
    picksCloseAtUtc: string | null;
    /** The same moment in US Eastern time, written for a person. */
    picksCloseAtEastern: string | null;
    /** Kickoff, ISO 8601 in UTC. Squares only; `null` elsewhere or when not stored. */
    gameStartUtc: string | null;
    /** Kickoff in US Eastern time, written for a person. */
    gameStartEastern: string | null;
    /** NFL season pools only: minutes before kickoff that a pick locks. */
    lockBufferMinutes: number | null;
    /** NFL season pools only: the week these times are for. `null` when no week could be read. */
    week: number | null;
    /**
     * NFL season pools only: when the whole week is closed, ISO 8601 in UTC.
     * On a PER_WEEK pool it equals `picksCloseAtUtc`. On a PER_GAME pool it is
     * when the LAST game locks, and `picksCloseAtUtc` is the NEXT game to lock.
     */
    weekClosesAtUtc: string | null;
    /** The same moment in US Eastern time, written for a person. */
    weekClosesAtEastern: string | null;
    /** How to read the fields above. The model quotes from this. */
    note: string;
}

/** Kept for the squares caller and its test. */
export type SquaresLockFacts = PoolLockFacts;

const EASTERN = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
});

const SAY_EASTERN = "The member sees this time in their own time zone on the pool page; give the Eastern time and say it is Eastern.";

/** Epoch ms from an ISO string, a number or a Firestore Timestamp. `null` for anything else, and for 0 (the "not set" value). */
function toMs(raw: unknown): number | null {
    let ms: number | null;
    if (typeof raw === "string") ms = raw ? Date.parse(raw) : null;
    else ms = playoffMillis(raw);
    return ms !== null && Number.isFinite(ms) && ms > 0 ? ms : null;
}

function stamp(ms: number | null): { utc: string | null; eastern: string | null } {
    if (ms === null) return { utc: null, eastern: null };
    return { utc: new Date(ms).toISOString(), eastern: EASTERN.format(new Date(ms)) };
}

function asRecord(pool: unknown): Record<string, unknown> {
    return pool && typeof pool === "object" ? (pool as Record<string, unknown>) : {};
}

function facts(part: Partial<PoolLockFacts> & Pick<PoolLockFacts, "isLocked" | "note">, closeMs: number | null): PoolLockFacts {
    const close = stamp(closeMs);
    return {
        rule: "ONE_TIME",
        locksAutomatically: !part.isLocked && closeMs !== null,
        picksCloseAtUtc: close.utc,
        picksCloseAtEastern: close.eastern,
        gameStartUtc: null,
        gameStartEastern: null,
        lockBufferMinutes: null,
        week: null,
        weekClosesAtUtc: null,
        weekClosesAtEastern: null,
        ...part,
    };
}

/**
 * Never throws: it runs before a paid provider call, and a pool document with
 * an odd shape must still get an answer, with the lock time reported as not set.
 */
export function squaresLockFacts(pool: unknown, nowMs: number): PoolLockFacts {
    const p = asRecord(pool);
    // The claim path refuses a square once the game has started, whether or
    // not the lock flag has been written yet (`squaresGameHasStarted`). So a
    // started game is a closed grid here too (codex r2): without this the AI
    // could tell a member that squares are still open in that gap.
    let started = false;
    let closeMs: number | null = null;
    try {
        started = squaresGameHasStarted(p, nowMs);
        closeMs = squaresPicksCloseMs(pool);
    } catch {
        closeMs = null;
    }
    const flagged = p.isLocked === true;
    const isLocked = flagged || started;
    // Kickoff: the scores' start time, else the pool's server-owned `gameTime`
    // (codex r3). A pool can hold only the second, and it is one of the two
    // kickoffs `squaresGameHasStarted` reads above.
    const start = stamp(toMs(asRecord(p.scores).startTime) ?? toMs(p.gameTime));

    const note = flagged
        ? "The grid is locked now. No more squares can be claimed."
        : started
            ? "The game has started. No more squares can be claimed."
            : closeMs !== null
                ? "The grid is open. It locks by itself at picksCloseAt. After that no more squares can be claimed. " + SAY_EASTERN
                : "The grid is open and has no automatic lock time. The commissioner locks it by hand. "
                  + "Claims are also refused once the game has started.";

    return facts({ isLocked, note, gameStartUtc: start.utc, gameStartEastern: start.eastern }, closeMs);
}

/** A bracket pool: entries lock at the root `lockAt`. 0 means no time is set yet. */
function bracketLockFacts(pool: unknown, nowMs: number): PoolLockFacts {
    const p = asRecord(pool);
    const lockMs = toMs(p.lockAt);
    const status = typeof p.status === "string" ? p.status.toUpperCase() : "";
    const isLocked = status === "LOCKED" || status === "LIVE" || status === "COMPLETED"
        || (lockMs !== null && nowMs >= lockMs);
    const note = isLocked
        ? "Brackets are locked now. No entry can be made or changed."
        : lockMs !== null
            ? "Brackets are open. They lock at picksCloseAt. After that no entry can be made or changed. " + SAY_EASTERN
            : "Brackets are open and no lock time is set yet. The pool gets one when the tournament is set up.";
    return facts({ isLocked, note }, lockMs);
}

/** Props pools and the Playoff Challenge: one `lockDate` for the whole pool. */
function lockDateFacts(pool: unknown, closed: boolean, what: string): PoolLockFacts {
    const lockMs = toMs(asRecord(pool).lockDate);
    const note = closed
        ? `${what} are locked now. No pick can be made or changed.`
        : lockMs !== null
            ? `${what} are open. They lock at picksCloseAt. After that no pick can be made or changed. ` + SAY_EASTERN
            : `${what} are open and no lock time is set. The commissioner locks the pool by hand.`;
    return facts({ isLocked: closed, note }, lockMs);
}

/** Pick'em, Survivor, Margin: a rule, not a moment (see the file header). */
function nflSeasonLockFacts(poolType: string, pool: unknown): PoolLockFacts {
    const p = asRecord(pool) as Parameters<typeof lockBufferMinutesFor>[0] & Record<string, unknown>;
    const settings = asRecord(p?.settings) as Parameters<typeof nflLockMode>[1];
    const weekly = nflLockMode(poolType, settings) === "WEEKLY";
    const minutes = lockBufferMinutesFor({ ...p, type: poolType });
    const note = weekly
        ? `This pool has no single lock time. Each week locks as a whole, ${minutes} minutes before that week's first kickoff. `
          + "After that no pick for that week can be made or changed. No current week could be read, so no exact time is given here; "
          + "it is on the picks page. Do not work one out from the games in these facts, which are not a full week."
        : `This pool has no single lock time. Each game locks by itself, ${minutes} minutes before its own kickoff. `
          + "A pick for a game that has not locked can still be changed. No current week could be read, so no exact times are given here; "
          + "they are on the picks page. The commissioner can extend a week's deadline, so do not work a time out from the games in these facts.";
    return {
        ...facts({ isLocked: false, note }, null),
        rule: weekly ? "PER_WEEK" : "PER_GAME",
        lockBufferMinutes: minutes,
    };
}

/** A game as `nfl_games` stores it, as far as the lock rules read it. */
export interface NFLWeekGame {
    id?: unknown;
    startTime?: unknown;
    status?: unknown;
    [key: string]: unknown;
}

/** A game as the model gets it: the stored game plus when its pick locks in THIS pool. */
export type NFLWeekGameFacts<G> = G & {
    kickoffUtc: string | null;
    kickoffEastern: string | null;
    /** `null` only when the game has no usable kickoff. */
    pickLocksAtUtc: string | null;
    pickLocksAtEastern: string | null;
    pickIsLocked: boolean | null;
};

export interface NFLSeasonWeekFacts<G> {
    lock: PoolLockFacts;
    games: NFLWeekGameFacts<G>[];
}

const kickoffOf = (g: NFLWeekGame): number | null =>
    typeof g.startTime === "number" && Number.isFinite(g.startTime) && g.startTime > 0 ? g.startTime : null;

/**
 * The lock facts and the games of ONE week of a Pick'em, Survivor or Margin
 * pool, with real times.
 *
 * `weekGames` MUST be the full week. The week deadline is measured from the
 * week's first kickoff (weekly pools) or its last (per-game pools), so a part
 * of a week gives a wrong time. That is why `onAIRequest` used to send only
 * the rule: it held `limit(32)` games of the season, not a week.
 *
 * Every time comes from `shared/nflLockMode.ts`, which the server imports to
 * enforce picks, so buffer presets, a commissioner's extension, the confidence
 * kickoff ceiling and a hard-lock pool's frozen deadline are all folded in.
 *
 * Never throws. With no usable game it returns the rule-only facts.
 */
export function nflSeasonWeekFacts<G extends NFLWeekGame>(
    poolType: string,
    pool: unknown,
    week: number,
    weekGames: readonly G[],
    nowMs: number,
): NFLSeasonWeekFacts<G> {
    const bare = (g: G): NFLWeekGameFacts<G> => {
        const k = stamp(kickoffOf(g));
        return { ...g, kickoffUtc: k.utc, kickoffEastern: k.eastern, pickLocksAtUtc: null, pickLocksAtEastern: null, pickIsLocked: null };
    };
    try {
        const p = { ...asRecord(pool), type: poolType } as NFLLockPool;
        // The lock rules take a numeric kickoff. A game without one cannot be
        // placed in the week, so it is sent to the model with no lock time.
        const timed = weekGames.filter((g) => kickoffOf(g) !== null);
        if (!Number.isFinite(week) || timed.length === 0) {
            return { lock: nflSeasonLockFacts(poolType, pool), games: weekGames.map(bare) };
        }
        const lockGames = timed.map((g) => ({
            startTime: kickoffOf(g) as number,
            status: typeof g.status === "string" ? g.status : null,
        }));
        const starts = lockGames.map((g) => g.startTime);
        const weekly = nflLockMode(poolType, p.settings) === "WEEKLY";
        const minutes = lockBufferMinutesFor(p);

        const weekCloseMs = weekLockAtFor(p, week, starts);
        const weekLocked = isWeekLockedFor(p, week, lockGames, nowMs);
        // The next lock still ahead. On a weekly pool that is the week deadline.
        const nextMs = weekLocked ? null : nextLockAtFor(p, week, starts, nowMs);
        const next = stamp(nextMs);
        const weekClose = stamp(weekCloseMs);

        const games = weekGames.map((g): NFLWeekGameFacts<G> => {
            const start = kickoffOf(g);
            if (start === null) return bare(g);
            const lg = { startTime: start, status: typeof g.status === "string" ? g.status : null };
            // Weekly: every game of the week closes at the week deadline.
            const at = stamp(weekly ? weekCloseMs : gameLockAtFor(p, week, lg));
            const k = stamp(start);
            return {
                ...g,
                kickoffUtc: k.utc,
                kickoffEastern: k.eastern,
                pickLocksAtUtc: at.utc,
                pickLocksAtEastern: at.eastern,
                pickIsLocked: isGameLockedFor(p, week, lg, lockGames, nowMs),
            };
        });

        const note = weekLocked
            ? `Week ${week} is locked. No pick for week ${week} can be made or changed.`
            : weekly
                ? `Week ${week} locks as a whole at picksCloseAt, ${minutes} minutes before the week's first kickoff. `
                  + `After that no pick for week ${week} can be made or changed. ` + SAY_EASTERN
                : `Each game of week ${week} locks by itself, ${minutes} minutes before its own kickoff; each game in the facts has its own pickLocksAt. `
                  + "picksCloseAt is the NEXT game to lock. weekClosesAt is when the last game locks. "
                  + "A pick for a game that has not locked can still be changed. " + SAY_EASTERN;

        return {
            lock: {
                rule: weekly ? "PER_WEEK" : "PER_GAME",
                isLocked: weekLocked,
                locksAutomatically: !weekLocked && nextMs !== null,
                picksCloseAtUtc: next.utc,
                picksCloseAtEastern: next.eastern,
                gameStartUtc: null,
                gameStartEastern: null,
                lockBufferMinutes: minutes,
                week,
                weekClosesAtUtc: weekClose.utc,
                weekClosesAtEastern: weekClose.eastern,
                note,
            },
            games,
        };
    } catch {
        return { lock: poolLockFacts(poolType, pool, nowMs), games: weekGames.map(bare) };
    }
}

/**
 * How far back `onAIRequest` looks for a game that has kicked off and is not
 * FINAL. A game is final a few hours after kickoff, so a game older than this
 * that is still not final is a stale document (a postponed game left
 * SCHEDULED), and it must not hold the AI on an old week for ever.
 */
export const AI_WEEK_HOLD_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/**
 * The week the AI Commissioner talks about.
 *
 * The reminders' rule (`loadWeekContext`) is "the earliest week that still has
 * a game to START". That is right for a reminder, which is about the next
 * lock. It is wrong for a question such as "who won this week": from the last
 * kickoff of a week until that game ends, no game of the week is still to
 * start, so the rule already says NEXT week (the limit recorded on #871).
 *
 * So a week is HELD while one of its games has kicked off and is not over:
 * `startTime <= now` and a status that is neither FINAL nor CANCELLED. A game
 * that the feed still calls SCHEDULED a minute after kickoff counts as not
 * over, which is the safe reading. When no game is held, the answer is
 * `nextWeek`, the reminders' week, unchanged.
 *
 * Pure. `recentGames` is the season's games that kicked off inside
 * `AI_WEEK_HOLD_LOOKBACK_MS`; games of a different season type are ignored.
 */
export function aiCurrentWeek(
    nextWeek: number | null,
    recentGames: readonly NFLWeekGame[],
    seasonType: number,
    nowMs: number,
): number | null {
    let held: number | null = null;
    for (const g of recentGames) {
        if (Number(g.seasonType) !== seasonType) continue;
        const start = kickoffOf(g);
        if (start === null || start > nowMs || start <= nowMs - AI_WEEK_HOLD_LOOKBACK_MS) continue;
        if (g.status === "FINAL" || g.status === "CANCELLED") continue;
        const week = Number(g.week);
        if (!Number.isInteger(week) || week <= 0) continue;
        if (held === null || week < held) held = week;
    }
    if (held === null) return nextWeek;
    // Never LATER than the reminders' week: a held game can only keep an
    // earlier week open, it cannot skip one.
    return nextWeek === null ? held : Math.min(held, nextWeek);
}

/** True for the three pool types that lock off the NFL schedule, week by week. */
export function isNFLSeasonPoolType(poolType: string | undefined | null): boolean {
    return poolType === "NFL_PICKEM" || poolType === "NFL_SURVIVOR" || poolType === "NFL_MARGIN";
}

/**
 * The lock facts for any pool type. Never throws, for the reason given on
 * `squaresLockFacts`: on any failure the pool gets facts that say the lock
 * time is not known, and the AI then says so.
 */
export function poolLockFacts(poolType: string | undefined | null, pool: unknown, nowMs: number): PoolLockFacts {
    try {
        const p = asRecord(pool);
        switch (poolType) {
            case "BRACKET":
                return bracketLockFacts(pool, nowMs);
            case "PROPS":
                return lockDateFacts(pool, propPicksClosed({ ...p, type: "PROPS" }, nowMs), "Picks");
            case "NFL_PLAYOFFS":
                return lockDateFacts(pool, playoffPicksClosed(p, nowMs), "Picks");
            case "NFL_PICKEM":
            case "NFL_SURVIVOR":
            case "NFL_MARGIN":
                return nflSeasonLockFacts(poolType, pool);
            default:
                return squaresLockFacts(pool, nowMs);
        }
    } catch {
        return facts({ isLocked: false, locksAutomatically: false, note: "The lock time of this pool is not known." }, null);
    }
}
