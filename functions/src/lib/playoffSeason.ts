/**
 * NFL Playoff Challenge: the season's stored state, and what a pool must
 * change to match it.
 *
 * PURE apart from the `FieldPath` type it builds: no reads, no writes. Kept
 * out of `playoffPools.ts` so `poolOps.ts` can use it without an import cycle.
 * PLAN-PLAYOFF-CHALLENGE-READY.
 */
import { FieldPath } from "firebase-admin/firestore";
import type { PlayoffPool, PlayoffTeam } from "../types";
import {
    PLAYOFF_ROUNDS,
    PlayoffResults,
    eliminatedPlayoffTeams,
    hasAnyPlayoffResult,
    isPlayoffSeason,
    resolveRoundMultipliers,
    roundWinners,
    scorePlayoffEntry,
    withEliminated,
} from "../shared/playoffRules";

/**
 * The global results document, `system/playoff_results`.
 *
 * It carries the SEASON it belongs to. A document with no season, or with
 * another season's, is last year's: it is read as empty, so last year's
 * winners can never score in this year's pools.
 */
export interface StoredPlayoffResults {
    results: PlayoffResults;
    /** Teams the score feed reported as losers of a final game. */
    losers: string[];
    /** Both Super Bowl scores added together, once known. The tiebreaker answer. */
    superBowlTotal: number | null;
}

export function readStoredPlayoffResults(data: unknown, season: string): StoredPlayoffResults {
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    if (!isPlayoffSeason(d.season, season)) return { results: {}, losers: [], superBowlTotal: null };
    const total = d.superBowlTotal;
    return {
        results: (d.results && typeof d.results === 'object' ? d.results : {}) as PlayoffResults,
        losers: Array.isArray(d.losers) ? d.losers.filter((t): t is string => typeof t === 'string') : [],
        superBowlTotal: typeof total === 'number' && Number.isFinite(total) ? total : null,
    };
}

/**
 * What one pool document must change to match the results. Returns the
 * alternating field/value list `update()` takes, or null when nothing differs.
 *
 * Each entry's `totalScore` is written as its own field. The old code wrote
 * the whole entry object it had read earlier, so a "mark paid" or a delete
 * that landed between the read and the commit was silently undone.
 */
export function playoffPoolUpdate(pool: PlayoffPool, stored: StoredPlayoffResults): Array<string | FieldPath | unknown> | null {
    const multipliers = resolveRoundMultipliers(pool.settings?.scoring?.roundMultipliers);
    const args: Array<string | FieldPath | unknown> = [];

    for (const [entryId, entry] of Object.entries(pool.entries || {})) {
        const score = scorePlayoffEntry(entry?.rankings, stored.results, multipliers);
        if (entry?.totalScore !== score) args.push(new FieldPath('entries', entryId, 'totalScore'), score);
    }

    // Compared round by round: the key order of a stored map is not ours to
    // rely on, and a pool that is in line must produce NO write, because the
    // score job now runs this against every pool on every run.
    const sameResults = PLAYOFF_ROUNDS.every((round) =>
        JSON.stringify(roundWinners(pool.results, round)) === JSON.stringify(roundWinners(stored.results, round)));
    if (!sameResults) args.push('results', stored.results);

    const poolTotal = (pool as { superBowlTotal?: number | null }).superBowlTotal ?? null;
    if (poolTotal !== stored.superBowlTotal) args.push('superBowlTotal', stored.superBowlTotal);

    const teams = Array.isArray(pool.teams) ? pool.teams : [];
    const nextTeams = withEliminated(teams, eliminatedPlayoffTeams(teams, stored.results, stored.losers));
    if (nextTeams !== teams) args.push('teams', nextTeams);

    return args.length > 0 ? args : null;
}

/**
 * What a hand-entered save becomes. The feed's loser list is kept while any
 * winner remains, and dropped with a full reset. The tiebreaker total is the
 * one sent, else the one stored; with no Super Bowl winner there is none.
 */
export function manualPlayoffResults(
    input: { results: PlayoffResults; superBowlTotal?: number | null },
    previous: StoredPlayoffResults,
): StoredPlayoffResults {
    const any = hasAnyPlayoffResult(input.results);
    const superBowlDecided = roundWinners(input.results, 'SUPER_BOWL').length > 0;
    const sent = input.superBowlTotal;
    return {
        results: input.results,
        losers: any ? previous.losers : [],
        superBowlTotal: superBowlDecided
            ? (typeof sent === 'number' && Number.isFinite(sent) ? sent : previous.superBowlTotal)
            : null,
    };
}

/**
 * The season's team list from `config/playoffs`, or null when that document
 * is missing, has no teams, or belongs to another season. Last year's field
 * must never be stamped on this year's pools.
 */
export function seasonPlayoffTeams(config: unknown, season: string): PlayoffTeam[] | null {
    const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>;
    if (!isPlayoffSeason(c.season, season)) return null;
    return Array.isArray(c.teams) && c.teams.length > 0 ? (c.teams as PlayoffTeam[]) : null;
}
