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
 *   - NFL season:     no single moment. The rule is given, not a time: these
 *     pools lock each game or each week off the NFL schedule, and the games in
 *     the AI's facts are not a full week, so a time worked out from them could
 *     be wrong. A wrong deadline is worse than none.
 */
import { squaresPicksCloseMs } from "../shared/squaresDefaults";
import { playoffMillis, playoffPicksClosed } from "../shared/playoffRules";
import { propPicksClosed } from "../shared/propsRules";
import { nflLockMode, lockBufferMinutesFor } from "../shared/nflLockMode";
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
          + "After that no pick for that week can be made or changed. The exact time for the current week is on the picks page; "
          + "do not work one out from the games in these facts, which are not a full week."
        : `This pool has no single lock time. Each game locks by itself, ${minutes} minutes before its own kickoff. `
          + "A pick for a game that has not locked can still be changed. The exact times are on the picks page; "
          + "the commissioner can extend a week's deadline, so do not work a time out from the games in these facts.";
    return {
        ...facts({ isLocked: false, note }, null),
        rule: weekly ? "PER_WEEK" : "PER_GAME",
        lockBufferMinutes: minutes,
    };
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
