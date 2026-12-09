/**
 * Reading NFL postseason results out of the ESPN scoreboard feed.
 *
 * PURE: no Firebase, no fetch. `checkPlayoffScores` fetches; this file decides
 * what the payload means, so it can be tested with recorded payloads.
 * PLAN-PLAYOFF-CHALLENGE-READY.
 */
import { PLAYOFF_ROUNDS, PlayoffResults, PlayoffRound, roundWinners } from "../shared/playoffRules";

// Helper: Normalize team ID or Name for matching
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const TEAM_MAPPING: Record<string, string> = {
    'kc': 'KC', 'kansascity': 'KC', 'chiefs': 'KC',
    'buf': 'BUF', 'buffalo': 'BUF', 'bills': 'BUF',
    'bal': 'BAL', 'baltimore': 'BAL', 'ravens': 'BAL',
    'hou': 'HOU', 'houston': 'HOU', 'texans': 'HOU',
    'cle': 'CLE', 'cleveland': 'CLE', 'browns': 'CLE',
    'mia': 'MIA', 'miami': 'MIA', 'dolphins': 'MIA',
    'pit': 'PIT', 'pittsburgh': 'PIT', 'steelers': 'PIT',
    'sf': 'SF', 'sanfrancisco': 'SF', '49ers': 'SF',
    'dal': 'DAL', 'dallas': 'DAL', 'cowboys': 'DAL',
    'det': 'DET', 'detroit': 'DET', 'lions': 'DET',
    'tb': 'TB', 'tampabay': 'TB', 'buccaneers': 'TB', 'bucs': 'TB',
    'phi': 'PHI', 'philadelphia': 'PHI', 'eagles': 'PHI',
    'lar': 'LAR', 'losangelesrams': 'LAR', 'rams': 'LAR',
    'gb': 'GB', 'greenbay': 'GB', 'packers': 'GB',
    'cin': 'CIN', 'cincinnati': 'CIN', 'bengals': 'CIN',
    'jax': 'JAX', 'jacksonville': 'JAX', 'jaguars': 'JAX',
    'lac': 'LAC', 'losangeleschargers': 'LAC', 'chargers': 'LAC',
    'sea': 'SEA', 'seattle': 'SEA', 'seahawks': 'SEA',
    'min': 'MIN', 'minnesota': 'MIN', 'vikings': 'MIN',
    'no': 'NO', 'neworleans': 'NO', 'saints': 'NO',
    'lv': 'LV', 'lasvegas': 'LV', 'raiders': 'LV',
    'den': 'DEN', 'denver': 'DEN', 'broncos': 'DEN',
    'atl': 'ATL', 'atlanta': 'ATL', 'falcons': 'ATL',
    'car': 'CAR', 'carolina': 'CAR', 'panthers': 'CAR',
    'chi': 'CHI', 'chicago': 'CHI', 'bears': 'CHI',
    'ind': 'IND', 'indianapolis': 'IND', 'colts': 'IND',
    'ten': 'TEN', 'tennessee': 'TEN', 'titans': 'TEN',
    'nyg': 'NYG', 'newyorkgiants': 'NYG', 'giants': 'NYG',
    'nyj': 'NYJ', 'newyorkjets': 'NYJ', 'jets': 'NYJ',
    'wsh': 'WSH', 'was': 'WSH', 'washington': 'WSH', 'commanders': 'WSH',
    'ari': 'ARI', 'arizona': 'ARI', 'cardinals': 'ARI',
    'ne': 'NE', 'newengland': 'NE', 'patriots': 'NE'
};

/**
 * Our team id for an ESPN competitor. The abbreviation is tried first, then
 * the nickname, then the full name, and the city LAST: two cities have two
 * teams ("Los Angeles", "New York"), so a city alone must never decide.
 */
export const getTeamId = (competitor: unknown): string | null => {
    const espnTeam = competitor as { team?: { abbreviation?: string; name?: string; location?: string; displayName?: string } } | null | undefined;
    if (!espnTeam) return null;
    const abbrev = espnTeam.team?.abbreviation || '';
    const name = espnTeam.team?.name || ''; // e.g. "Packers"
    const location = espnTeam.team?.location || ''; // e.g. "Green Bay"
    const displayName = espnTeam.team?.displayName || ''; // e.g. "Green Bay Packers"

    if (TEAM_MAPPING[normalize(abbrev)]) return TEAM_MAPPING[normalize(abbrev)];
    if (TEAM_MAPPING[normalize(name)]) return TEAM_MAPPING[normalize(name)];
    if (TEAM_MAPPING[normalize(displayName)]) return TEAM_MAPPING[normalize(displayName)];
    if (TEAM_MAPPING[normalize(location)]) return TEAM_MAPPING[normalize(location)];

    return null;
};

/** ESPN postseason week numbers that are playoff rounds. Week 4 is the Pro Bowl. */
export const ESPN_PLAYOFF_WEEKS = [1, 2, 3, 5] as const;

export function roundForEspnWeek(week: unknown): PlayoffRound | null {
    if (week === 1) return 'WILD_CARD';
    if (week === 2) return 'DIVISIONAL';
    if (week === 3) return 'CONF_CHAMP';
    if (week === 5) return 'SUPER_BOWL';
    return null;
}

/** The scoreboard address for one postseason week of one season. */
export function playoffScoreboardUrl(host: string, season: string, week: number): string {
    return `${host}/football/nfl/scoreboard?seasontype=3&week=${week}&dates=${encodeURIComponent(season)}`;
}

interface EspnCompetitor {
    winner?: boolean;
    score?: string | number;
    team?: { abbreviation?: string; name?: string; location?: string; displayName?: string };
}
interface EspnEvent {
    season?: { year?: number | string; type?: number };
    week?: { number?: number };
    competitions?: Array<{ status?: { type?: { name?: string } }; competitors?: EspnCompetitor[] }>;
}

export interface ParsedPlayoffFeed {
    winners: PlayoffResults;
    losers: string[];
    /** Both teams' final scores added together, when the Super Bowl is final. */
    superBowlTotal: number | null;
    /** Display names of final-game teams that did not map to one of our ids. */
    unmapped: string[];
}

/**
 * Winners, losers and the Super Bowl total from scoreboard events.
 *
 * Counted: postseason games (season type 3) of `season` that are FINAL and
 * name a winner. Not counted: any other season, the Pro Bowl week, a game
 * that is not final, a final with no winner flagged.
 */
export function parsePlayoffEvents(events: unknown, season: string): ParsedPlayoffFeed {
    const winners: Record<PlayoffRound, string[]> = { WILD_CARD: [], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] };
    const losers: string[] = [];
    const unmapped: string[] = [];
    let superBowlTotal: number | null = null;

    for (const raw of Array.isArray(events) ? events : []) {
        const event = raw as EspnEvent | null | undefined;
        const game = event?.competitions?.[0];
        if (!game) continue;
        if (event?.season?.type !== 3) continue; // Only Postseason
        // A feed that falls back to another season must not score this one.
        if (event?.season?.year !== undefined && String(event.season.year) !== season) continue;
        const round = roundForEspnWeek(event?.week?.number);
        if (!round) continue;
        if (game?.status?.type?.name !== 'STATUS_FINAL') continue;

        const competitors: EspnCompetitor[] = Array.isArray(game.competitors) ? game.competitors : [];
        const winner = competitors.find((c) => c?.winner === true);
        if (!winner) continue;

        const winnerId = getTeamId(winner);
        if (!winnerId) {
            unmapped.push(String(winner?.team?.displayName ?? 'unknown'));
            continue;
        }
        if (!winners[round].includes(winnerId)) winners[round].push(winnerId);

        for (const c of competitors) {
            if (c === winner) continue;
            const loserId = getTeamId(c);
            if (loserId && !losers.includes(loserId)) losers.push(loserId);
            else if (!loserId) unmapped.push(String(c?.team?.displayName ?? 'unknown'));
        }

        if (round === 'SUPER_BOWL') {
            const scores = competitors.map((c) => parseInt(String(c?.score), 10));
            if (scores.length === 2 && scores.every((s) => Number.isFinite(s))) superBowlTotal = scores[0] + scores[1];
        }
    }

    return { winners, losers, superBowlTotal, unmapped };
}

/** Stored results plus newly found winners. `changed` is false when nothing was added. */
export function mergePlayoffResults(
    current: unknown,
    found: PlayoffResults,
): { results: Record<PlayoffRound, string[]>; changed: boolean } {
    const results = { WILD_CARD: [], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] } as Record<PlayoffRound, string[]>;
    let changed = false;
    for (const round of PLAYOFF_ROUNDS) {
        const have = roundWinners(current, round);
        results[round] = [...new Set(have)];
        for (const teamId of roundWinners(found, round)) {
            if (!results[round].includes(teamId)) {
                results[round].push(teamId);
                changed = true;
            }
        }
    }
    return { results, changed };
}
