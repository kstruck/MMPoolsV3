import { describe, it, expect } from 'vitest';
import { FieldPath } from 'firebase-admin/firestore';
import {
    manualPlayoffResults,
    playoffPoolUpdate,
    playoffRevealUpdate,
    readStoredPlayoffResults,
    seasonPlayoffTeams,
} from '../lib/playoffSeason';
import type { PlayoffPool } from '../types';
import { PLAYOFF_MAX_ENTRIES_TOTAL, PLAYOFF_NAME_MAX } from '../shared/playoffRules';

// PLAN-PLAYOFF-CHALLENGE-READY: the season boundary, and what one pool must
// change to match the results.

const IDS = ['DEN', 'NE', 'JAX', 'PIT', 'HOU', 'BUF', 'LAC', 'SEA', 'CHI', 'PHI', 'CAR', 'LAR', 'SF', 'GB'];
const TEAMS = IDS.map((id, i) => ({ id, name: id, conference: i < 7 ? 'AFC' : 'NFC', seed: (i % 7) + 1, eliminated: false }));
const ranking = Object.fromEntries(IDS.map((id, i) => [id, 14 - i]));

const pool = (over: Record<string, unknown> = {}): PlayoffPool => ({
    type: 'NFL_PLAYOFFS', season: '2026', teams: TEAMS, results: {},
    settings: { scoring: { roundMultipliers: { WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 } } },
    entries: {
        e1: { id: 'e1', userId: 'u1', userName: 'One', rankings: ranking, tiebreaker: 40, totalScore: 0, submittedAt: 1, paid: true },
    },
    ...over,
} as unknown as PlayoffPool);

/** The alternating field/value list as [path, value] pairs with readable paths. */
const pairs = (args: unknown[] | null) => {
    const out: Array<[string, unknown]> = [];
    for (let i = 0; i < (args?.length ?? 0); i += 2) {
        const field = args![i];
        out.push([field instanceof FieldPath ? (field as unknown as { segments: string[] }).segments?.join('/') ?? String(field) : String(field), args![i + 1]]);
    }
    return out;
};

describe('readStoredPlayoffResults', () => {
    const doc = { season: '2025', results: { WILD_CARD: ['LAR'] }, losers: ['CAR'], superBowlTotal: 42 };
    it('returns the document of the same season', () => {
        expect(readStoredPlayoffResults(doc, '2025')).toEqual({ results: { WILD_CARD: ['LAR'] }, losers: ['CAR'], superBowlTotal: 42 });
    });
    it('reads another season\'s document as empty', () => {
        expect(readStoredPlayoffResults(doc, '2026')).toEqual({ results: {}, losers: [], superBowlTotal: null });
    });
    it('reads a document with no season (last year\'s shape) as empty', () => {
        expect(readStoredPlayoffResults({ results: { WILD_CARD: ['LAR'] } }, '2026')).toEqual({ results: {}, losers: [], superBowlTotal: null });
        expect(readStoredPlayoffResults(undefined, '2026').results).toEqual({});
    });
});

describe('playoffPoolUpdate', () => {
    it('writes each changed score as its own field, never the whole entry', () => {
        const stored = { results: { WILD_CARD: ['SEA'] }, losers: [], superBowlTotal: null };
        const got = pairs(playoffPoolUpdate(pool(), stored));
        const score = got.find(([path]) => path.includes('totalScore'));
        expect(score?.[1]).toBe(ranking.SEA);
        // No write carries an entry object: `paid` set in between is not undone.
        expect(got.every(([, value]) => !(value && typeof value === 'object' && 'userId' in (value as object)))).toBe(true);
        expect(got.find(([path]) => path === 'results')?.[1]).toEqual(stored.results);
    });
    it('returns null when the pool already matches (a second run writes nothing)', () => {
        const stored = { results: { WILD_CARD: ['SEA'] }, losers: [], superBowlTotal: null };
        const p = pool({ results: stored.results });
        p.entries.e1.totalScore = ranking.SEA;
        (p as unknown as { superBowlTotal: null }).superBowlTotal = null;
        expect(playoffPoolUpdate(p, stored)).toBeNull();
    });
    it('treats the same winners in another key order, or with empty rounds, as the same results', () => {
        const stored = { results: { WILD_CARD: ['SEA'], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] }, losers: [], superBowlTotal: null };
        const p = pool({ results: { SUPER_BOWL: [], WILD_CARD: ['SEA'] } });
        p.entries.e1.totalScore = ranking.SEA;
        expect(playoffPoolUpdate(p, stored)).toBeNull();
    });
    it('uses the pool\'s own multipliers', () => {
        const p = pool({ settings: { scoring: { roundMultipliers: { WILD_CARD: 10, DIVISIONAL: 12, CONF_CHAMP: 15, SUPER_BOWL: 20 } } } });
        const got = pairs(playoffPoolUpdate(p, { results: { SUPER_BOWL: ['SEA'] }, losers: [], superBowlTotal: 42 }));
        expect(got.find(([path]) => path.includes('totalScore'))?.[1]).toBe(ranking.SEA * 20);
        expect(got.find(([path]) => path === 'superBowlTotal')?.[1]).toBe(42);
    });
    it('marks the feed\'s losers eliminated on the pool\'s teams', () => {
        const got = pairs(playoffPoolUpdate(pool(), { results: { WILD_CARD: ['LAR'] }, losers: ['CAR'], superBowlTotal: null }));
        const teams = got.find(([path]) => path === 'teams')?.[1] as Array<{ id: string; eliminated: boolean }>;
        expect(teams.filter((t) => t.eliminated).map((t) => t.id)).toEqual(['CAR']);
    });
    it('a reset clears scores, results and eliminated marks', () => {
        const p = pool({ results: { WILD_CARD: ['SEA'] }, teams: TEAMS.map((t) => (t.id === 'GB' ? { ...t, eliminated: true } : t)) });
        p.entries.e1.totalScore = 99;
        const got = pairs(playoffPoolUpdate(p, { results: { WILD_CARD: [], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] }, losers: [], superBowlTotal: null }));
        expect(got.find(([path]) => path.includes('totalScore'))?.[1]).toBe(0);
        expect((got.find(([path]) => path === 'teams')?.[1] as Array<{ eliminated: boolean }>).some((t) => t.eliminated)).toBe(false);
    });
});

describe('manualPlayoffResults', () => {
    const previous = { results: { WILD_CARD: ['LAR'] }, losers: ['CAR'], superBowlTotal: 42 };
    it('keeps the feed\'s losers while any winner remains', () => {
        expect(manualPlayoffResults({ results: { WILD_CARD: ['LAR', 'CHI'] } }, previous).losers).toEqual(['CAR']);
    });
    it('a full reset drops the losers and the tiebreaker total', () => {
        const got = manualPlayoffResults({ results: { WILD_CARD: [], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] } }, previous);
        expect(got).toEqual({ results: { WILD_CARD: [], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: [] }, losers: [], superBowlTotal: null });
    });
    it('the total needs a Super Bowl winner; a sent total beats the stored one', () => {
        expect(manualPlayoffResults({ results: { WILD_CARD: ['LAR'] }, superBowlTotal: 50 }, previous).superBowlTotal).toBeNull();
        expect(manualPlayoffResults({ results: { SUPER_BOWL: ['SEA'] }, superBowlTotal: 50 }, previous).superBowlTotal).toBe(50);
        expect(manualPlayoffResults({ results: { SUPER_BOWL: ['SEA'] } }, previous).superBowlTotal).toBe(42);
    });
});

describe('seasonPlayoffTeams', () => {
    it('returns the teams of this season\'s config only', () => {
        expect(seasonPlayoffTeams({ season: '2026', teams: TEAMS }, '2026')).toBe(TEAMS);
        expect(seasonPlayoffTeams({ season: '2025', teams: TEAMS }, '2026')).toBeNull();
        // Last year's saved config has no season at all.
        expect(seasonPlayoffTeams({ teams: TEAMS }, '2026')).toBeNull();
        expect(seasonPlayoffTeams({ season: '2026', teams: [] }, '2026')).toBeNull();
        expect(seasonPlayoffTeams(undefined, '2026')).toBeNull();
    });
});

// PR 3: what a reveal writes, and the pool the scores are then worked out from.
describe('playoffRevealUpdate', () => {
    const open = () => pool({
        picksRevealed: false,
        entries: {
            e1: { id: 'e1', userId: 'u1', userName: 'One', totalScore: 0, submittedAt: 1, paid: true },
            e2: { id: 'e2', userId: 'u2', userName: 'Two', totalScore: 0, submittedAt: 2 },
        },
    });
    const picks = new Map([
        ['e1', { rankings: ranking, tiebreaker: 40 }],
        ['gone', { rankings: ranking, tiebreaker: 9 }],
    ]);

    // codex PR 3 r2. A Firestore document holds 1 MiB (1,048,576 bytes). A
    // full pool, with every name at its longest and made of 3-byte characters
    // (the most bytes a stored character unit takes), must fit when revealed.
    // The JSON length in bytes is a close stand-in for the stored size: it
    // counts every key and string, and is larger for numbers.
    it('a full pool with the longest names stays under the document limit when revealed', () => {
        const long = '€'.repeat(PLAYOFF_NAME_MAX);
        const entries: Record<string, unknown> = {};
        const all = new Map<string, { rankings: Record<string, number>; tiebreaker: number }>();
        for (let n = 0; n < PLAYOFF_MAX_ENTRIES_TOTAL; n++) {
            const id = `${'u'.repeat(28)}_${1_800_000_000_000 + n}`;
            entries[id] = { id, userId: 'u'.repeat(28), userName: long, entryName: long, totalScore: 9999, submittedAt: 1_800_000_000_000, paid: true, paidReminderSentAt: 1_800_000_000_000 };
            all.set(id, { rankings: ranking, tiebreaker: 999 });
        }
        const { pool: merged } = playoffRevealUpdate(pool({ picksRevealed: false, entries }), all);
        const bytes = Buffer.byteLength(JSON.stringify(merged), 'utf8');
        expect(Object.keys(merged.entries!)).toHaveLength(500);
        expect(bytes).toBeLessThan(900_000);
    });

    it('writes the picks of entries on the pool only, by nested path, and the marker', () => {
        const { args } = playoffRevealUpdate(open(), picks);
        expect(pairs(args)).toEqual([
            ['entries/e1/rankings', ranking],
            ['entries/e1/tiebreaker', 40],
            ['picksRevealed', true],
        ]);
    });

    it('returns the pool as it will be, so the scores use the revealed picks', () => {
        const { pool: merged } = playoffRevealUpdate(open(), picks);
        expect(merged.entries.e1.rankings).toEqual(ranking);
        expect(merged.entries.e1.paid).toBe(true);
        expect(merged.entries.e2.rankings).toBeUndefined();
        expect(merged.entries).not.toHaveProperty('gone');
        const update = playoffPoolUpdate(merged, { results: { WILD_CARD: ['SEA'] }, losers: [], superBowlTotal: null });
        expect(pairs(update)).toContainEqual(['entries/e1/totalScore', ranking.SEA]);
    });

    it('writes nothing for a pool that is revealed and in line', () => {
        const revealed = pool({ picksRevealed: true });
        expect(playoffRevealUpdate(revealed, new Map([['e1', { rankings: ranking, tiebreaker: 40 }]])).args).toEqual([]);
    });

    it('leaves an entry with no picks document as it is (a pool from before)', () => {
        expect(pairs(playoffRevealUpdate(pool(), new Map()).args)).toEqual([['picksRevealed', true]]);
    });
});
