import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * PLAN-PROPS-AI-GRADE-ASSIST: Claude PROPOSES an answer per Side Hustle
 * question; the commissioner accepts or changes each one. The acceptance check
 * Kevin set is "no grade is written without a commissioner action". These
 * tests hold it three ways:
 *   1. the handler's dependencies offer no write to the pool or its cards, and
 *      a full run leaves the pool object it read untouched;
 *   2. the callable's source has no Firestore write and never calls gradeProp;
 *   3. the model's answer is checked before it reaches the screen.
 */

vi.mock('../claude', async () => {
    const { AIProviderError } = await import('../lib/aiProviderError');
    return {
        AIProviderError,
        AI_TRIGGER_TIMEOUT_SECONDS: 120,
        claudeApiKey: { value: () => 'k' },
        generateAIResponse: vi.fn(),
    };
});
vi.mock('../propBets', () => ({ isPropsCommissioner: vi.fn() }));
vi.mock('../audit', () => ({ writeAuditEvent: vi.fn() }));
vi.mock('firebase-admin', () => ({ firestore: vi.fn() }));

import { runSuggestPropGrades, type SuggestPropGradesDeps } from '../propGradeAssist';
import { AIProviderError } from '../lib/aiProviderError';
import {
    buildPropGameFacts,
    sanitizeSuggestions,
    suggestableQuestions,
} from '../lib/propGradeAssist';

const QUESTIONS = [
    { id: 'q1', text: 'Who wins?', options: ['Chiefs', 'Eagles'], points: 1 },
    { id: 'q2', text: 'Total points over 47.5?', options: ['Over', 'Under'], points: 1 },
    { id: 'q3', text: 'First score is a', options: ['Touchdown', 'Field goal', 'Safety'], points: 2 },
];

const finalSummary = () => ({
    header: {
        competitions: [{
            competitors: [
                { homeAway: 'home', score: '24', team: { displayName: 'Kansas City Chiefs', abbreviation: 'KC' }, linescores: [{ displayValue: '7' }, { displayValue: '10' }, { displayValue: '0' }, { displayValue: '7' }], winner: true },
                { homeAway: 'away', score: '17', team: { displayName: 'Philadelphia Eagles', abbreviation: 'PHI' }, linescores: [{ displayValue: '3' }], winner: false },
            ],
            status: { type: { state: 'post', completed: true, detail: 'Final' } },
        }],
    },
    scoringPlays: [{ period: { number: 1 }, clock: { displayValue: '9:12' }, team: { displayName: 'Philadelphia Eagles' }, type: { text: 'Field Goal Good' }, text: 'J. Elliott 40 Yd Field Goal', awayScore: 3, homeScore: 0 }],
    boxscore: {
        teams: [{ team: { displayName: 'Kansas City Chiefs' }, statistics: [{ label: 'Sacks', displayValue: '3' }] }],
        players: [{ team: { displayName: 'Kansas City Chiefs' }, statistics: [{ name: 'passing', labels: ['C/ATT', 'YDS', 'TD'], athletes: [{ athlete: { displayName: 'P. Mahomes' }, stats: ['25/34', '301', '2'] }] }] }],
    },
});

const lockedPool = (overrides: Record<string, unknown> = {}) => ({
    type: 'PROPS',
    ownerId: 'owner',
    gameId: '401671234',
    isLocked: true,
    props: { enabled: true, questions: QUESTIONS.map((q) => ({ ...q })) },
    billing: { featuresUnlocked: { aiCommissioner: true } },
    ...overrides,
});

function makeDeps(pool: Record<string, unknown> | null, over: Partial<SuggestPropGradesDeps> = {}) {
    const deps = {
        readPool: vi.fn(async () => pool),
        isCommissioner: vi.fn(async () => true),
        isSuperAdmin: vi.fn(async () => false),
        fetchGameSummary: vi.fn(async () => finalSummary()),
        askClaude: vi.fn(async () => ({
            suggestions: [
                { questionId: 'q1', optionIndex: 0, confidence: 'high', reason: 'Chiefs 24, Eagles 17.' },
                { questionId: 'q2', optionIndex: 1, confidence: 'medium', reason: '24 + 17 = 41, under 47.5.' },
                { questionId: 'q3', optionIndex: 1, confidence: 'high', reason: 'First scoring play was a 40 yard field goal.' },
            ],
        })),
        audit: vi.fn(async () => undefined),
        now: () => Date.UTC(2026, 11, 9),
        ...over,
    };
    return deps;
}

describe('runSuggestPropGrades: proposes, never grades', () => {
    it('returns one suggestion per question and leaves the pool it read untouched', async () => {
        const pool = lockedPool();
        const before = JSON.parse(JSON.stringify(pool));
        const deps = makeDeps(pool);

        const result = await runSuggestPropGrades('p1', deps);

        expect(result.suggestions.map((s) => [s.questionId, s.optionIndex])).toEqual([['q1', 0], ['q2', 1], ['q3', 1]]);
        // No correctOption, no void, no score: the pool object is byte-for-byte what was read.
        expect(pool).toEqual(before);
        for (const q of (pool.props as any).questions) {
            expect(q.correctOption).toBeUndefined();
            expect(q.void).toBeUndefined();
        }
        // The only side effect is the audit line, and it carries counts only.
        expect(deps.audit).toHaveBeenCalledTimes(1);
        expect(deps.audit).toHaveBeenCalledWith({ suggested: 3, unsure: 0 });
    });

    it('the dependency surface has no way to write a grade or a card', () => {
        const keys = Object.keys(makeDeps(lockedPool())).sort();
        expect(keys).toEqual(['askClaude', 'audit', 'fetchGameSummary', 'isCommissioner', 'isSuperAdmin', 'now', 'readPool']);
    });

    it('refuses a caller who is not the commissioner, before ESPN or Claude is asked', async () => {
        const deps = makeDeps(lockedPool(), { isCommissioner: vi.fn(async () => false) });
        await expect(runSuggestPropGrades('p1', deps)).rejects.toMatchObject({ code: 'permission-denied' });
        expect(deps.fetchGameSummary).not.toHaveBeenCalled();
        expect(deps.askClaude).not.toHaveBeenCalled();
    });

    it('refuses while picks are open (no answer key before the lock)', async () => {
        const deps = makeDeps(lockedPool({ isLocked: false, lockDate: Date.UTC(2027, 0, 1) }));
        await expect(runSuggestPropGrades('p1', deps)).rejects.toMatchObject({ code: 'failed-precondition' });
        expect(deps.askClaude).not.toHaveBeenCalled();
    });

    it('needs the AI Commissioner add-on, unless a confirmed super admin asks', async () => {
        const unpaid = lockedPool({ billing: { featuresUnlocked: { aiCommissioner: false } } });
        const deps = makeDeps(unpaid);
        await expect(runSuggestPropGrades('p1', deps)).rejects.toMatchObject({ code: 'failed-precondition' });
        expect(deps.askClaude).not.toHaveBeenCalled();

        const admin = makeDeps(unpaid, { isSuperAdmin: vi.fn(async () => true) });
        await expect(runSuggestPropGrades('p1', admin)).resolves.toBeTruthy();
    });

    it('refuses a pool with no linked game', async () => {
        const deps = makeDeps(lockedPool({ gameId: undefined }));
        await expect(runSuggestPropGrades('p1', deps)).rejects.toMatchObject({ code: 'failed-precondition' });
        expect(deps.fetchGameSummary).not.toHaveBeenCalled();
    });

    it('refuses until ESPN says the game is final', async () => {
        const live = finalSummary();
        live.header.competitions[0].status = { type: { state: 'in', completed: false, detail: 'Q3' } } as any;
        const deps = makeDeps(lockedPool(), { fetchGameSummary: vi.fn(async () => live) });
        await expect(runSuggestPropGrades('p1', deps)).rejects.toThrow(/not final/);
        expect(deps.askClaude).not.toHaveBeenCalled();
    });

    it('names the provider failure and writes nothing', async () => {
        const deps = makeDeps(lockedPool(), { askClaude: vi.fn(async () => { throw new AIProviderError('RATE_LIMITED', 'slow down'); }) });
        await expect(runSuggestPropGrades('p1', deps)).rejects.toThrow(/RATE_LIMITED/);
        expect(deps.audit).not.toHaveBeenCalled();
    });

    it('sends Claude only the facts and the questions, never the cards', async () => {
        const deps = makeDeps(lockedPool());
        await runSuggestPropGrades('p1', deps);
        const sent = (vi.mocked(deps.askClaude).mock.calls[0] as unknown[])[0] as Record<string, any>;
        expect(Object.keys(sent).sort()).toEqual(['game', 'questions']);
        expect(sent.questions[2]).toEqual({ questionId: 'q3', text: 'First score is a', options: [{ index: 0, text: 'Touchdown' }, { index: 1, text: 'Field goal' }, { index: 2, text: 'Safety' }] });
    });
});

describe('the callable source writes no grade', () => {
    const src = readFileSync(join(__dirname, '..', 'propGradeAssist.ts'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');

    it('has no Firestore write and no call to gradeProp or the score recompute', () => {
        expect(src).not.toMatch(/\.(set|update|delete|create)\s*\(/);
        expect(src).not.toMatch(/runTransaction|batch\s*\(/);
        expect(src).not.toMatch(/gradeProp|recomputePropScores|correctOption/);
    });
});

describe('sanitizeSuggestions', () => {
    const asked = suggestableQuestions(QUESTIONS);

    it('drops unknown questions, duplicates and out-of-range options', () => {
        const out = sanitizeSuggestions({
            suggestions: [
                { questionId: 'nope', optionIndex: 0, confidence: 'high', reason: 'x' },
                { questionId: 'q1', optionIndex: 5, confidence: 'high', reason: 'bad index' },
                { questionId: 'q1', optionIndex: 0, confidence: 'high', reason: 'second answer ignored' },
                { questionId: 'q2', optionIndex: -1, confidence: 'high', reason: 'Not in the box score.' },
                { questionId: 'q3', optionIndex: 1.5, confidence: 'certain', reason: 'y' },
            ],
        }, asked);
        expect(out).toEqual([
            { questionId: 'q1', optionIndex: null, confidence: 'low', reason: 'bad index' },
            { questionId: 'q2', optionIndex: null, confidence: 'low', reason: 'Not in the box score.' },
            { questionId: 'q3', optionIndex: null, confidence: 'low', reason: 'y' },
        ]);
    });

    it('fills a skipped question as "could not tell", in pool order', () => {
        const out = sanitizeSuggestions({ suggestions: [{ questionId: 'q3', optionIndex: 2, confidence: 'medium', reason: 'Safety in Q1.' }] }, asked);
        expect(out.map((s) => s.questionId)).toEqual(['q1', 'q2', 'q3']);
        expect(out[0].optionIndex).toBeNull();
        expect(out[2]).toEqual({ questionId: 'q3', optionIndex: 2, confidence: 'medium', reason: 'Safety in Q1.' });
    });

    it('survives garbage', () => {
        expect(sanitizeSuggestions(null, asked).every((s) => s.optionIndex === null)).toBe(true);
        expect(sanitizeSuggestions({ suggestions: 'x' }, asked)).toHaveLength(3);
    });
});

describe('buildPropGameFacts', () => {
    it('extracts score, scoring plays, team and player stats from a final game', () => {
        const r = buildPropGameFacts(finalSummary());
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const facts = r.facts as any;
        expect(facts.teams[0]).toMatchObject({ team: 'Kansas City Chiefs', finalScore: '24', winner: true, scoreByPeriod: ['7', '10', '0', '7'] });
        expect(facts.scoringPlays[0]).toMatchObject({ period: 1, team: 'Philadelphia Eagles', text: 'J. Elliott 40 Yd Field Goal' });
        expect(facts.teamStats[0].stats).toEqual([{ stat: 'Sacks', value: '3' }]);
        expect(facts.playerStats[0].categories[0].athletes[0]).toEqual({ name: 'P. Mahomes', stats: { 'C/ATT': '25/34', YDS: '301', TD: '2' } });
    });

    it('is not ok for a game in progress, or no data', () => {
        const live = finalSummary();
        live.header.competitions[0].status = { type: { state: 'in', completed: false } } as any;
        expect(buildPropGameFacts(live)).toEqual({ ok: false, reason: 'GAME_NOT_FINAL' });
        expect(buildPropGameFacts(null)).toEqual({ ok: false, reason: 'NO_GAME_DATA' });
        expect(buildPropGameFacts({ header: {} })).toEqual({ ok: false, reason: 'NO_GAME_DATA' });
    });

    it('skips questions with fewer than two options', () => {
        expect(suggestableQuestions([{ id: 'a', text: 't', options: ['only'] }, { text: 'no id', options: ['a', 'b'] }])).toEqual([]);
    });
});
