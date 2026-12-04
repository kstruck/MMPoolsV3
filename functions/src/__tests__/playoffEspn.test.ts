import { describe, it, expect } from 'vitest';
import {
    ESPN_PLAYOFF_WEEKS,
    TEAM_MAPPING,
    getTeamId,
    mergePlayoffResults,
    parsePlayoffEvents,
    playoffScoreboardUrl,
    roundForEspnWeek,
} from '../lib/playoffEspn';

// PLAN-PLAYOFF-CHALLENGE-READY. The event shapes below are the fields the
// ESPN scoreboard returned for the 2025 postseason (read 2026-12-02 from
// `scoreboard?seasontype=3&week=1&dates=2025` and `week=5`), cut down to what
// the parser reads.

type C = [abbr: string, score: number, winner: boolean];
const event = (year: number, type: number, week: number, status: string, a: C, b: C) => ({
    season: { year, type },
    week: { number: week },
    competitions: [{
        status: { type: { name: status } },
        competitors: [a, b].map(([abbreviation, score, winner]) => ({
            winner, score: String(score), team: { abbreviation, displayName: abbreviation },
        })),
    }],
});

const WILD_CARD_2025 = [
    event(2025, 3, 1, 'STATUS_FINAL', ['CAR', 31, false], ['LAR', 34, true]),
    event(2025, 3, 1, 'STATUS_FINAL', ['CHI', 31, true], ['GB', 27, false]),
    event(2025, 3, 1, 'STATUS_FINAL', ['JAX', 24, false], ['BUF', 27, true]),
    event(2025, 3, 1, 'STATUS_FINAL', ['PHI', 19, false], ['SF', 23, true]),
    event(2025, 3, 1, 'STATUS_FINAL', ['NE', 16, true], ['LAC', 3, false]),
    event(2025, 3, 1, 'STATUS_FINAL', ['PIT', 6, false], ['HOU', 30, true]),
];
const SUPER_BOWL_2025 = event(2025, 3, 5, 'STATUS_FINAL', ['NE', 13, false], ['SEA', 29, true]);

describe('roundForEspnWeek', () => {
    it('maps weeks 1, 2, 3 and 5; week 4 is the Pro Bowl', () => {
        expect(ESPN_PLAYOFF_WEEKS.map(roundForEspnWeek)).toEqual(['WILD_CARD', 'DIVISIONAL', 'CONF_CHAMP', 'SUPER_BOWL']);
        expect(roundForEspnWeek(4)).toBeNull();
        expect(roundForEspnWeek(6)).toBeNull();
        expect(roundForEspnWeek(undefined)).toBeNull();
    });
});

describe('playoffScoreboardUrl', () => {
    it('asks for one postseason week of one season', () => {
        expect(playoffScoreboardUrl('https://h/x', '2026', 3)).toBe('https://h/x/football/nfl/scoreboard?seasontype=3&week=3&dates=2026');
    });
});

describe('getTeamId', () => {
    it('maps all 32 ESPN abbreviations to themselves', () => {
        const ids = ['ARI', 'ATL', 'BAL', 'BUF', 'CAR', 'CHI', 'CIN', 'CLE', 'DAL', 'DEN', 'DET', 'GB', 'HOU', 'IND', 'JAX', 'KC',
            'LAC', 'LAR', 'LV', 'MIA', 'MIN', 'NE', 'NO', 'NYG', 'NYJ', 'PHI', 'PIT', 'SEA', 'SF', 'TB', 'TEN', 'WSH'];
        for (const id of ids) expect(getTeamId({ team: { abbreviation: id } })).toBe(id);
        expect(new Set(Object.values(TEAM_MAPPING)).size).toBe(32);
    });
    it('falls back to the nickname and the full name', () => {
        expect(getTeamId({ team: { name: 'Jaguars' } })).toBe('JAX');
        expect(getTeamId({ team: { displayName: 'Los Angeles Chargers' } })).toBe('LAC');
        expect(getTeamId({ team: { abbreviation: 'WAS' } })).toBe('WSH');
    });
    it('a shared city alone does not pick a team', () => {
        expect(getTeamId({ team: { location: 'Los Angeles' } })).toBeNull();
        expect(getTeamId({ team: { location: 'New York' } })).toBeNull();
        expect(getTeamId(null)).toBeNull();
    });
});

describe('parsePlayoffEvents', () => {
    it('reads the six Wild Card winners and losers of the 2025 season', () => {
        const got = parsePlayoffEvents(WILD_CARD_2025, '2025');
        expect(got.winners.WILD_CARD).toEqual(['LAR', 'CHI', 'BUF', 'SF', 'NE', 'HOU']);
        expect(got.losers).toEqual(['CAR', 'GB', 'JAX', 'PHI', 'LAC', 'PIT']);
        expect(got.superBowlTotal).toBeNull();
        expect(got.unmapped).toEqual([]);
    });
    it('reads the Super Bowl winner and the total of both scores', () => {
        const got = parsePlayoffEvents([SUPER_BOWL_2025], '2025');
        expect(got.winners.SUPER_BOWL).toEqual(['SEA']);
        expect(got.superBowlTotal).toBe(42);
    });
    it('another season\'s games do not count', () => {
        const got = parsePlayoffEvents([...WILD_CARD_2025, SUPER_BOWL_2025], '2026');
        expect(got.winners).toEqual({ WILD_CARD: [], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] });
        expect(got.losers).toEqual([]);
        expect(got.superBowlTotal).toBeNull();
    });
    it('skips the regular season, the Pro Bowl week, and games that are not final', () => {
        const got = parsePlayoffEvents([
            event(2025, 2, 1, 'STATUS_FINAL', ['KC', 30, true], ['DAL', 3, false]),
            event(2025, 3, 4, 'STATUS_FINAL', ['KC', 30, true], ['DAL', 3, false]),
            event(2025, 3, 2, 'STATUS_IN_PROGRESS', ['KC', 30, true], ['DAL', 3, false]),
            event(2025, 3, 2, 'STATUS_FINAL', ['KC', 30, false], ['DAL', 3, false]),
        ], '2025');
        expect(got.winners.DIVISIONAL).toEqual([]);
        expect(got.losers).toEqual([]);
    });
    it('reports a final-game team it cannot map, and does not guess', () => {
        const got = parsePlayoffEvents([event(2025, 3, 1, 'STATUS_FINAL', ['XYZ', 30, true], ['DAL', 3, false])], '2025');
        expect(got.winners.WILD_CARD).toEqual([]);
        expect(got.unmapped).toEqual(['XYZ']);
    });
    it('survives a payload that is not a list', () => {
        expect(parsePlayoffEvents(undefined, '2025').winners.WILD_CARD).toEqual([]);
        expect(parsePlayoffEvents([{}, null, { competitions: [] }], '2025').losers).toEqual([]);
    });
});

describe('mergePlayoffResults', () => {
    it('adds new winners and says so', () => {
        const got = mergePlayoffResults({ WILD_CARD: ['LAR'] }, { WILD_CARD: ['LAR', 'CHI'], DIVISIONAL: ['SEA'] });
        expect(got.changed).toBe(true);
        expect(got.results).toEqual({ WILD_CARD: ['LAR', 'CHI'], DIVISIONAL: ['SEA'], CONF_CHAMP: [], SUPER_BOWL: [] });
    });
    it('a second run with the same feed changes nothing', () => {
        const first = mergePlayoffResults({}, { WILD_CARD: ['LAR', 'CHI'] });
        const second = mergePlayoffResults(first.results, { WILD_CARD: ['LAR', 'CHI'] });
        expect(second.changed).toBe(false);
        expect(second.results).toEqual(first.results);
    });
    it('keeps a hand-entered winner the feed does not have', () => {
        const got = mergePlayoffResults({ CONF_CHAMP: ['NE'] }, { WILD_CARD: ['LAR'] });
        expect(got.results.CONF_CHAMP).toEqual(['NE']);
    });
});
