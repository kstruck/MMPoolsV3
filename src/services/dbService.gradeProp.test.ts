// What `dbService.gradeProp` and `dbService.suggestPropGrades` really send
// (PLAN-PROPS-AI-GRADE-SUGGEST §2.3): the callable's payload itself, not a
// screen-level stand-in. A manual grade must carry no `expect` key at all.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sent = vi.hoisted(() => ({ calls: [] as { name: string; options: unknown; payload: Record<string, unknown> }[], answer: {} as unknown }));

vi.mock('firebase/functions', () => ({
    httpsCallable: (_functions: unknown, name: string, options?: unknown) => async (payload: Record<string, unknown>) => {
        sent.calls.push({ name, options, payload });
        return { data: sent.answer };
    },
}));
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));

import { dbService } from './dbService';

/** The payload without the correlation id every callable carries. */
const body = (payload: Record<string, unknown>) => Object.fromEntries(Object.entries(payload).filter(([k]) => !/correlation/i.test(k)));

beforeEach(() => { sent.calls = []; sent.answer = {}; });

describe('dbService.gradeProp', () => {
    it('a manual grade sends no expect key', async () => {
        await dbService.gradeProp('pool1', 'q1', 2);
        expect(sent.calls).toHaveLength(1);
        expect(sent.calls[0].name).toBe('gradeProp');
        expect(body(sent.calls[0].payload)).toEqual({ poolId: 'pool1', questionId: 'q1', correctOptionIndex: 2 });
        expect('expect' in sent.calls[0].payload).toBe(false);
    });

    it('an accepted suggestion sends the fingerprint, the game and its link, and nothing else', async () => {
        await dbService.gradeProp('pool1', 'q1', 0, { fingerprint: 'a'.repeat(64), gameId: '401772988', linked: true, extra: 'x' } as never);
        expect(body(sent.calls[0].payload)).toEqual({ poolId: 'pool1', questionId: 'q1', correctOptionIndex: 0, expect: { fingerprint: 'a'.repeat(64), gameId: '401772988', linked: true } });
    });

    it('clear and void never send expect', async () => {
        await dbService.setPropQuestionState('pool1', 'q1', 'void');
        expect(body(sent.calls[0].payload)).toEqual({ poolId: 'pool1', questionId: 'q1', action: 'void' });
    });
});

describe('dbService.suggestPropGrades', () => {
    it('calls suggestPropGrades with the pool and the game, and returns the answer', async () => {
        sent.answer = { suggestions: [], runsLeft: 4 };
        const res = await dbService.suggestPropGrades('pool1', '401772988');
        expect(sent.calls[0].name).toBe('suggestPropGrades');
        expect(body(sent.calls[0].payload)).toEqual({ poolId: 'pool1', gameId: '401772988' });
        expect(res).toEqual({ suggestions: [], runsLeft: 4 });
    });
});
