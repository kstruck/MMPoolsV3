import { describe, it, expect } from 'vitest';
import { buildSeedPayload, canAddSeedOption, canRemoveSeedOption, seedFormOptions, seedFormProblem } from './seedQuestion';
import { repairPoolLine } from './propsRepairReport';

describe('seed question form', () => {
    it('a new seed starts with two empty answers', () => {
        expect(seedFormOptions(null)).toEqual(['', '']);
    });

    it('editing a seed with 3 or more answers keeps every answer', () => {
        expect(seedFormOptions({ options: ['A', 'B', 'C', 'D'] })).toEqual(['A', 'B', 'C', 'D']);
    });

    it('answers go from 2 to 10', () => {
        expect(canRemoveSeedOption(['a', 'b'])).toBe(false);
        expect(canRemoveSeedOption(['a', 'b', 'c'])).toBe(true);
        expect(canAddSeedOption(new Array(9).fill('x'))).toBe(true);
        expect(canAddSeedOption(new Array(10).fill('x'))).toBe(false);
    });

    it('names the problem: no text, too few answers, a repeated answer', () => {
        expect(seedFormProblem('', ['a', 'b'])).not.toBeNull();
        expect(seedFormProblem('Q?', ['a', ''])).not.toBeNull();
        expect(seedFormProblem('Q?', ['a', 'a'])).not.toBeNull();
        expect(seedFormProblem('Q?', ['a', 'b', 'c'])).toBeNull();
    });

    it('the saved seed carries all of its answers, trimmed', () => {
        const payload = buildSeedPayload(' Q? ', [' a ', 'b', 'c '], ['Game']);
        expect(payload.text).toBe('Q?');
        expect(payload.options).toEqual(['a', 'b', 'c']);
        expect(payload.categories).toEqual(['Game']);
    });
});

describe('repairPoolLine', () => {
    const pool = { poolId: 'p1', changed: true, idsAssigned: 0, cardsRekeyed: 0, cardsUnmatched: 0, scoresChanged: 0, emailsRemoved: 0 };

    it('says what a repair would change', () => {
        expect(repairPoolLine({ ...pool, idsAssigned: 2, cardsRekeyed: 3, scoresChanged: 1 } as never))
            .toBe('p1: 2 question id(s) to assign; 3 card(s) to move; 1 score(s) to correct');
    });

    it('a missing card count reads "missing", not -1', () => {
        expect(repairPoolLine({ ...pool, cardCount: { stored: -1, actual: 4 } } as never)).toBe('p1: card count missing, real 4');
    });

    it('a pool with nothing to do says so', () => {
        expect(repairPoolLine({ ...pool, changed: false } as never)).toBe('p1: nothing to change');
    });
});
