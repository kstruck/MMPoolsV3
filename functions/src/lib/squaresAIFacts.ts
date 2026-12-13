/**
 * The lock facts the AI Commissioner gets for a squares pool. PURE — no
 * firebase-admin, no provider SDK — so it is unit-testable by itself.
 *
 * WHY THIS EXISTS. On 2026-12-13 a member asked "when does the pool lock?" and
 * the AI answered that it had no lock time, while the pool page showed
 * "Grid locks Fri, Dec 25, 2:29 PM" right above the question. The AI was not
 * wrong: the squares facts held teams, payouts, scores, digits and the audit
 * trail, and nothing about the lock. Its prompt tells it to list a missing
 * fact and not to guess one, so it did.
 *
 * The moment comes from `squaresPicksCloseMs`, the same function the pool page
 * reads, so the AI and the page cannot state two different deadlines.
 */
import { squaresPicksCloseMs } from "../shared/squaresDefaults";

export interface SquaresLockFacts {
    /** True when the grid is shut now. */
    isLocked: boolean;
    /** True when the grid will shut by itself at `picksCloseAtUtc`. */
    locksAutomatically: boolean;
    /** When picks close, ISO 8601 in UTC. `null` when there is no set time. */
    picksCloseAtUtc: string | null;
    /** The same moment in US Eastern time, written for a person. */
    picksCloseAtEastern: string | null;
    /** Kickoff, ISO 8601 in UTC. `null` when the pool has none stored. */
    gameStartUtc: string | null;
    /** Kickoff in US Eastern time, written for a person. */
    gameStartEastern: string | null;
    /** How to read the fields above. The model quotes from this. */
    note: string;
}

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

/** Epoch ms from an ISO string or a number. `null` for anything else. */
function toMs(raw: unknown): number | null {
    const ms = typeof raw === "number" ? raw : typeof raw === "string" && raw ? Date.parse(raw) : NaN;
    return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function stamp(ms: number | null): { utc: string | null; eastern: string | null } {
    if (ms === null) return { utc: null, eastern: null };
    return { utc: new Date(ms).toISOString(), eastern: EASTERN.format(new Date(ms)) };
}

/**
 * Never throws: it runs before a paid provider call, and a pool document with
 * an odd shape must still get an answer, with the lock time reported as not set.
 */
export function squaresLockFacts(pool: unknown): SquaresLockFacts {
    const p = (pool && typeof pool === "object" ? pool : {}) as {
        isLocked?: unknown;
        scores?: { startTime?: unknown } | null;
    };
    const isLocked = p.isLocked === true;
    let closeMs: number | null = null;
    try {
        closeMs = squaresPicksCloseMs(pool);
    } catch {
        closeMs = null;
    }
    const close = stamp(closeMs);
    const start = stamp(toMs(p.scores?.startTime));

    const note = isLocked
        ? "The grid is locked now. No more squares can be claimed."
        : closeMs !== null
            ? "The grid is open. It locks by itself at picksCloseAt. After that no more squares can be claimed. "
              + "The member sees this time in their own time zone on the pool page; give the Eastern time and say it is Eastern."
            : "The grid is open and has no automatic lock time. The commissioner locks it by hand. "
              + "Claims are also refused once the game has started.";

    return {
        isLocked,
        locksAutomatically: !isLocked && closeMs !== null,
        picksCloseAtUtc: close.utc,
        picksCloseAtEastern: close.eastern,
        gameStartUtc: start.utc,
        gameStartEastern: start.eastern,
        note,
    };
}
