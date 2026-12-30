import { describe, it, expect } from 'vitest';
import {
    changedPropsPoolFields,
    clampPropPoints,
    lockChangeProblem,
    lockInputValue,
    mergeQuestionGrades,
    propLockEditable,
    propQuestionsFrozen,
    questionEditProblem,
} from './propsEdit';
import { propPaidSummary } from './propsBoard';

describe('clampPropPoints', () => {
    it('keeps whole points from 1 to 100; anything else becomes a value in range', () => {
        expect(clampPropPoints(5)).toBe(5);
        expect(clampPropPoints('7')).toBe(7);
        expect(clampPropPoints(-3)).toBe(1);
        expect(clampPropPoints(0)).toBe(1);
        expect(clampPropPoints(2.9)).toBe(2);
        expect(clampPropPoints(5000)).toBe(100);
        expect(clampPropPoints('')).toBe(1);
        expect(clampPropPoints('abc')).toBe(1);
    });
});

describe('questionEditProblem', () => {
    it('a question needs text and 2 to 10 different answers', () => {
        expect(questionEditProblem({ text: ' ', options: ['a', 'b'] })).toBe('The question needs text.');
        expect(questionEditProblem({ text: 'Q', options: ['a'] })).not.toBeNull();
        expect(questionEditProblem({ text: 'Q', options: new Array(11).fill(0).map((_, i) => `o${i}`) })).not.toBeNull();
        expect(questionEditProblem({ text: 'Q', options: ['a', 'b', 'c'] })).toBeNull();
    });
});

describe('mergeQuestionGrades', () => {
    it('a grade made after the editor opened is kept; the editor text wins', () => {
        const edited = [{ id: 'a', text: 'New text', options: ['x', 'y'] }, { id: 'b', text: 'B', options: ['x', 'y'] }];
        const latest = [
            { id: 'a', text: 'Old text', options: ['x', 'y'], correctOption: 0 },
            { id: 'b', text: 'B', options: ['x', 'y'], void: true },
        ];
        expect(mergeQuestionGrades(edited, latest)).toEqual([
            { id: 'a', text: 'New text', options: ['x', 'y'], correctOption: 0 },
            { id: 'b', text: 'B', options: ['x', 'y'], void: true },
        ]);
    });

    it("the editor's own old copy of a grade is dropped when the pool has cleared it", () => {
        const edited = [{ id: 'a', correctOption: 1, void: true }];
        expect(mergeQuestionGrades(edited, [{ id: 'a' }])).toEqual([{ id: 'a' }]);
    });

    it('a key with the value undefined is left out, so Firestore takes the save', () => {
        // The edit of a question with no category gave `category: undefined`.
        const edited = [{ id: 'a', text: 'Coin toss', options: ['Heads', 'Tails'], points: 5, category: undefined }];
        const merged = mergeQuestionGrades(edited, [{ id: 'a' }]);
        expect(merged).toStrictEqual([{ id: 'a', text: 'Coin toss', options: ['Heads', 'Tails'], points: 5 }]);
        expect('category' in merged[0]).toBe(false);
    });

    it('a changed question goes into the save with no undefined key', () => {
        const before = { props: { questions: [{ id: 'a', text: 'Coin toss', options: ['Heads', 'Tails'], points: 1 }] } };
        const after = { props: { questions: [{ id: 'a', text: 'Coin toss', options: ['Heads', 'Tails'], points: 5, category: undefined }] } };
        const changes = changedPropsPoolFields(before, after, before.props.questions);
        expect(changes).toStrictEqual({ 'props.questions': [{ id: 'a', text: 'Coin toss', options: ['Heads', 'Tails'], points: 5 }] });
    });

    it('a new question has no grade', () => {
        expect(mergeQuestionGrades([{ id: 'new' }], [{ id: 'a', correctOption: 0 }])).toEqual([{ id: 'new' }]);
    });
});

describe('propQuestionsFrozen', () => {
    it('a commissioner is frozen once a card exists; a super admin is not', () => {
        expect(propQuestionsFrozen({ propCardCount: 0 }, false)).toBe(false);
        expect(propQuestionsFrozen({}, false)).toBe(false);
        expect(propQuestionsFrozen({ propCardCount: 1 }, false)).toBe(true);
        expect(propQuestionsFrozen({ propCardCount: 1 }, true)).toBe(false);
    });
});

describe('changedPropsPoolFields', () => {
    const before = {
        id: 'p', type: 'PROPS', name: 'Old', isPublic: true, isLocked: false, propCardCount: 2,
        reminders: undefined, lockDate: 5_000,
        props: { enabled: true, cost: 5, maxCards: 1, payouts: [100], questions: [{ id: 'a', text: 'A', options: ['x', 'y'] }] },
    };

    it('an unchanged screen writes nothing', () => {
        expect(changedPropsPoolFields(before, { ...before })).toEqual({});
    });

    it('writes only the changed fields; fields inside props go by dotted path', () => {
        const after = { ...before, name: 'New', props: { ...before.props, cost: 10 } };
        expect(changedPropsPoolFields(before, after)).toEqual({ name: 'New', 'props.cost': 10 });
    });

    it('never writes a field the server owns, and never the whole props object', () => {
        const after = { ...before, isLocked: true, propCardCount: 0, entryCount: 9, propTiebreakerActual: 44, reminders: { lock: {} }, billing: { tier: 'x' } };
        expect(changedPropsPoolFields(before, after)).toEqual({});
    });

    it('changed questions carry the grades the pool has now', () => {
        const after = { ...before, props: { ...before.props, questions: [{ id: 'a', text: 'A edited', options: ['x', 'y'] }] } };
        const latest = [{ id: 'a', text: 'A', options: ['x', 'y'], correctOption: 1 }];
        expect(changedPropsPoolFields(before, after, latest)).toEqual({
            'props.questions': [{ id: 'a', text: 'A edited', options: ['x', 'y'], correctOption: 1 }],
        });
    });

    it('the lock time is written only when it is a new, real time', () => {
        expect(changedPropsPoolFields(before, { ...before, lockDate: 9_000 })).toEqual({ lockDate: 9_000 });
        expect(changedPropsPoolFields(before, { ...before, lockDate: undefined })).toEqual({});
    });

    it('payouts are written as one field', () => {
        const after = { ...before, props: { ...before.props, payouts: [60, 40] } };
        expect(changedPropsPoolFields(before, after)).toEqual({ 'props.payouts': [60, 40] });
    });
});

describe('lock time', () => {
    it('can move only while it is ahead, or was never set', () => {
        expect(propLockEditable({ lockDate: 2_000 }, 1_000)).toBe(true);
        expect(propLockEditable({}, 1_000)).toBe(true);
        expect(propLockEditable({ lockDate: 500 }, 1_000)).toBe(false);
        expect(propLockEditable({ lockDate: 2_000, isLocked: true }, 1_000)).toBe(false);
    });

    it('a changed lock time must be a future time, and the old one must not have passed', () => {
        expect(lockChangeProblem(2_000, 2_000, 1_000)).toBeNull();
        expect(lockChangeProblem(2_000, 3_000, 1_000)).toBeNull();
        expect(lockChangeProblem(undefined, 3_000, 1_000)).toBeNull();
        expect(lockChangeProblem(2_000, 900, 1_000)).toMatch(/future/);
        expect(lockChangeProblem(500, 3_000, 1_000)).toMatch(/closed/);
        expect(lockChangeProblem(2_000, undefined, 1_000)).toMatch(/Set a lock/);
    });

    it('no stored lock time gives an empty input', () => {
        expect(lockInputValue(undefined)).toBe('');
        expect(lockInputValue(new Date(2030, 0, 2, 3, 4).getTime())).toBe('2030-01-02T03:04');
    });
});

describe('propPaidSummary', () => {
    it('counts the paid cards', () => {
        expect(propPaidSummary([{ isPaid: true }, { isPaid: false }, {}])).toBe('1 of 3');
    });
});
