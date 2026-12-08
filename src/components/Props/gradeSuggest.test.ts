import { describe, it, expect } from 'vitest';
import { errorRunsLeft, gameDayText, localDayOf, shownSuggestions, storedGameId, suggestBlockReason, suggestErrorText, suggestionStillValid, type PropGradeSuggestion } from './gradeSuggest';

const q = (id: string, over: Record<string, unknown> = {}) => ({ id, text: `${id}?`, options: ['a', 'b'], ...over });
const s = (questionId: string, over: Partial<PropGradeSuggestion> = {}): PropGradeSuggestion =>
    ({ questionId, optionIndex: 0, confidence: 'high', reason: 'r', fingerprint: 'f'.repeat(64), text: `${questionId}?`, options: ['a', 'b'], ...over });

describe('shownSuggestions', () => {
    it('keeps a well-formed row, with the question as the server read it', () => {
        expect(shownSuggestions([s('q1')])).toEqual([s('q1')]);
        expect(shownSuggestions([s('q1', { optionIndex: null, confidence: 'low' })])).toHaveLength(1);
    });

    it('drops a row with an answer outside its own options, a second row for a question, and junk', () => {
        const rows = shownSuggestions([
            s('a', { optionIndex: 2 }), s('b', { optionIndex: -1 }), s('c', { optionIndex: 0.5 }),
            s('d'), s('d', { optionIndex: 1 }),
            { ...s('e'), text: undefined } as never, { ...s('f'), options: 'ab' } as never, { ...s('g'), options: ['a', 2] } as never, null as never,
        ]);
        expect(rows.map((r) => [r.questionId, r.optionIndex])).toEqual([['d', 0]]);
    });
});

describe('suggestionStillValid', () => {
    const [row] = shownSuggestions([s('q1')]);
    it('is false when the screen has another wording than the server read (an edit made just before the run)', () => {
        const [serverRow] = shownSuggestions([s('q1', { text: 'q1, second half?' })]);
        expect(suggestionStillValid(serverRow, [q('q1')])).toBe(false);
        expect(suggestionStillValid(serverRow, [q('q1', { text: 'q1, second half?' })])).toBe(true);
    });
    it('is true while the question is unchanged and open', () => {
        expect(suggestionStillValid(row, [q('q1')])).toBe(true);
        expect(suggestionStillValid(row, [q('q1', { points: 9 })])).toBe(true);
    });
    it('is false once the question is graded, void, gone, reworded or its options changed', () => {
        expect(suggestionStillValid(row, [q('q1', { correctOption: 1 })])).toBe(false);
        expect(suggestionStillValid(row, [q('q1', { void: true })])).toBe(false);
        expect(suggestionStillValid(row, [])).toBe(false);
        expect(suggestionStillValid(row, [q('q1', { text: 'other?' })])).toBe(false);
        expect(suggestionStillValid(row, [q('q1', { options: ['b', 'a'] })])).toBe(false);
        expect(suggestionStillValid(row, [q('q1', { options: ['a', 'b', 'c'] })])).toBe(false);
    });
});

describe('suggestBlockReason', () => {
    const ok = { picksClosed: true, openQuestions: 2, hasGame: true, runsLeft: null };
    it('is null when the button may be pressed', () => {
        expect(suggestBlockReason(ok)).toBeNull();
        expect(suggestBlockReason({ ...ok, runsLeft: 1 })).toBeNull();
    });
    it('says why not, most important reason first', () => {
        expect(suggestBlockReason({ ...ok, picksClosed: false, hasGame: false })).toMatch(/Picks are still open/);
        expect(suggestBlockReason({ ...ok, openQuestions: 0 })).toMatch(/Every question is graded/);
        expect(suggestBlockReason({ ...ok, hasGame: false })).toMatch(/Pick the game first/);
        expect(suggestBlockReason({ ...ok, runsLeft: 0 })).toMatch(/used all its AI grading runs/);
    });
});

describe('storedGameId and localDayOf', () => {
    it('takes a feed id and nothing else', () => {
        expect(storedGameId({ gameId: '401772988' })).toBe('401772988');
        expect(storedGameId({ gameId: 401 })).toBe('401');
        for (const bad of [{}, null, undefined, { gameId: '' }, { gameId: 'abc' }, { gameId: '1'.repeat(16) }, { gameId: null }]) expect(storedGameId(bad as never)).toBeNull();
    });
    it('gives the local day of a time, or null', () => {
        expect(localDayOf(new Date(2027, 1, 14, 18, 30).getTime())).toBe('2027-02-14');
        for (const bad of [undefined, null, 'x', NaN, Infinity]) expect(localDayOf(bad)).toBeNull();
    });
});

describe('gameDayText', () => {
    it('writes the day a game was played, and null when there is none', () => {
        expect(gameDayText(new Date(2027, 1, 14, 18, 30).toISOString())).toBe('Feb 14, 2027');
        for (const bad of [null, undefined, '', 'soon', 5]) expect(gameDayText(bad)).toBeNull();
    });
});

describe('errorRunsLeft', () => {
    it('reads a whole count of zero or more from the refusal, and nothing else', () => {
        expect(errorRunsLeft({ details: { reason: 'BILLING_ERROR', runsLeft: 3 } })).toBe(3);
        expect(errorRunsLeft({ details: { runsLeft: 0 } })).toBe(0);
        for (const bad of [{ details: { runsLeft: -1 } }, { details: { runsLeft: 1.5 } }, { details: { runsLeft: '2' } }, { details: null }, {}, null, new Error('x')]) {
            expect(errorRunsLeft(bad)).toBeNull();
        }
    });
});

describe('suggestErrorText', () => {
    it("shows the server's own sentence, with the provider's reason when there is one", () => {
        expect(suggestErrorText({ code: 'functions/failed-precondition', message: 'The game is not final yet. Try again after it ends.' })).toBe('The game is not final yet. Try again after it ends.');
        expect(suggestErrorText({ code: 'functions/resource-exhausted', message: 'Wait a few seconds, then try again.' })).toBe('Wait a few seconds, then try again.');
        expect(suggestErrorText({ code: 'functions/unavailable', message: 'The AI service is not available right now.', details: { reason: 'BILLING_ERROR' } })).toBe('The AI service is not available right now. Reason: BILLING_ERROR');
        expect(suggestErrorText({ code: 'functions/unavailable', message: 'The AI service is not available right now.', details: { reason: 'UNKNOWN' } })).toBe('The AI service is not available right now.');
    });
    it('falls back for anything that is not a sentence from the server', () => {
        expect(suggestErrorText({ code: 'functions/internal', message: 'INTERNAL' }, 'fallback')).toBe('fallback');
        expect(suggestErrorText({ code: 'functions/unavailable', message: 'internal' }, 'fallback')).toBe('fallback');
        expect(suggestErrorText(new Error('boom'), 'fallback')).toBe('fallback');
        expect(suggestErrorText(null, 'fallback')).toBe('fallback');
        expect(suggestErrorText({ code: 'functions/failed-precondition', message: '' }, 'fallback')).toBe('fallback');
    });
});
