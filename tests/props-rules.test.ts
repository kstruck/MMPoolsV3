import { describe, it, expect } from 'vitest';
import {
  normalizePropQuestions,
  poolHasProps,
  propLockDue,
  propOptionsProblem,
  propPicksClosed,
  propPoints,
  rankPropCards,
  repairPropQuestionIds,
  resolvePropMaxCards,
  scorePropCard,
  validatePropAnswers,
} from '../shared/propsRules';
import { propsCreateInputSchema } from '../shared/schemas/props';

/**
 * SIDE HUSTLE rules (PLAN-SIDE-HUSTLE-READY), the pure half. The server uses
 * these in its transactions; the pool page uses the same ones in PR 2.
 */

const ids = () => {
  let n = 0;
  return () => `new${++n}`;
};

describe('propOptionsProblem — the one option-count rule', () => {
  it('accepts 2 to 10 answers with text and no repeats', () => {
    expect(propOptionsProblem(['Heads', 'Tails'])).toBeNull();
    expect(propOptionsProblem(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])).toBeNull();
  });

  it('refuses fewer than 2, more than 10, blank text, and a repeat in any case', () => {
    expect(propOptionsProblem(['Only'])).toMatch(/at least 2/);
    expect(propOptionsProblem(Array.from({ length: 11 }, (_, i) => `o${i}`))).toMatch(/at most 10/);
    expect(propOptionsProblem(['Yes', '  '])).toMatch(/needs text/);
    expect(propOptionsProblem(['Yes', ' yes '])).toMatch(/twice/);
    expect(propOptionsProblem('Yes,No')).toMatch(/list/);
    expect(propOptionsProblem(['Yes', 3])).toMatch(/needs text/);
  });

  it('is the rule the create schema uses', () => {
    const base = { type: 'PROPS', name: 'Pool', lockDate: Date.now() + 60_000, props: { cost: 5, maxCards: 1 } };
    const withOptions = (options: unknown) =>
      propsCreateInputSchema.safeParse({ ...base, props: { ...base.props, questions: [{ text: 'Q', options }] } }).success;
    expect(withOptions(['A', 'B', 'C', 'D', 'E'])).toBe(true); // was refused: the schema said 4 at most
    expect(withOptions(['', ''])).toBe(false); // was accepted: the schema did not look at the text
    expect(withOptions(['A', 'a'])).toBe(false);
    expect(withOptions(['A'])).toBe(false);
  });

  it('the create schema needs a lock time', () => {
    const base = { type: 'PROPS', name: 'Pool', props: { cost: 5, maxCards: 1, questions: [] } };
    expect(propsCreateInputSchema.safeParse(base).success).toBe(false);
    expect(propsCreateInputSchema.safeParse({ ...base, lockDate: 1_900_000_000_000 }).success).toBe(true);
    expect(propsCreateInputSchema.safeParse({ ...base, lockDate: '2027-02-14T18:30' }).success).toBe(true);
  });
});

describe('normalizePropQuestions — what the server stores at create', () => {
  it('gives every question an id and points, and trims text and options', () => {
    const out = normalizePropQuestions(
      [{ text: ' Coin toss? ', options: [' Heads ', 'Tails'] }, { text: 'MVP?', options: ['QB', 'Other'], points: 3, type: 'tiebreaker' }],
      ids(),
    );
    expect(out).toEqual([
      { id: 'new1', text: 'Coin toss?', options: ['Heads', 'Tails'], points: 1, type: 'standard' },
      { id: 'new2', text: 'MVP?', options: ['QB', 'Other'], points: 3, type: 'tiebreaker' },
    ]);
  });

  it('keeps a usable client id, replaces a repeated or unusable one, and drops a grade', () => {
    const out = normalizePropQuestions(
      [
        { id: 'keep-me', text: 'A', options: ['1', '2'], correctOption: 1, void: true },
        { id: 'keep-me', text: 'B', options: ['1', '2'] },
        { id: 'has space', text: 'C', options: ['1', '2'] },
      ],
      ids(),
    );
    expect(out.map((q) => q.id)).toEqual(['keep-me', 'new1', 'new2']);
    expect(out[0]).not.toHaveProperty('correctOption');
    expect(out[0]).not.toHaveProperty('void');
  });

  it('never gives the id of another question, even when the id maker repeats', () => {
    const repeats = ['dup', 'dup', 'dup', 'other'];
    const out = normalizePropQuestions(
      [{ text: 'A', options: ['1', '2'] }, { text: 'B', options: ['1', '2'] }],
      () => repeats.shift() as string,
    );
    expect(out.map((q) => q.id)).toEqual(['dup', 'other']);
  });

  it('throws a readable message for a question that cannot be used', () => {
    expect(() => normalizePropQuestions([{ text: '', options: ['a', 'b'] }], ids())).toThrow('Question 1 needs text.');
    expect(() => normalizePropQuestions([{ text: 'Q', options: ['a'] }], ids())).toThrow(/Question 1: .*at least 2/);
    expect(() => normalizePropQuestions('nope', ids())).toThrow(/list/);
    expect(normalizePropQuestions(undefined, ids())).toEqual([]);
  });

  it('points are whole numbers from 1 to 100, else 1', () => {
    expect([propPoints(5), propPoints(0), propPoints(1.5), propPoints(101), propPoints('3'), propPoints(undefined)]).toEqual([5, 1, 1, 1, 1, 1]);
  });

  it('the card limit is a whole number from 1 to 50, else 1', () => {
    expect([resolvePropMaxCards(3), resolvePropMaxCards(0), resolvePropMaxCards(undefined), resolvePropMaxCards(2.5), resolvePropMaxCards(999)]).toEqual([3, 1, 1, 1, 50]);
  });
});

describe('propPicksClosed and propLockDue', () => {
  const NOW = 1_800_000_000_000;

  it('a stand-alone pool closes when locked, and at its lock time', () => {
    expect(propPicksClosed({ type: 'PROPS', isLocked: false, lockDate: NOW + 1 }, NOW)).toBe(false);
    expect(propPicksClosed({ type: 'PROPS', isLocked: false, lockDate: NOW }, NOW)).toBe(true);
    expect(propPicksClosed({ type: 'PROPS', isLocked: true, lockDate: NOW + 1 }, NOW)).toBe(true);
    // A pool from before lock times existed: open until the commissioner locks it.
    expect(propPicksClosed({ type: 'PROPS', isLocked: false }, NOW)).toBe(false);
  });

  it('an add-on has no lock time of its own: it closes when its host pool locks', () => {
    expect(propPicksClosed({ type: 'SQUARES', isLocked: false, lockDate: NOW - 1 }, NOW)).toBe(false);
    expect(propPicksClosed({ type: 'SQUARES', isLocked: true }, NOW)).toBe(true);
    expect(propPicksClosed({ isLocked: false }, NOW)).toBe(false);
  });

  it('a missing pool is closed', () => {
    expect(propPicksClosed(undefined, NOW)).toBe(true);
  });

  it('the auto-lock verdicts', () => {
    expect(propLockDue(undefined, NOW)).toBe('none');
    expect(propLockDue('not a date', NOW)).toBe('invalid');
    expect(propLockDue(NOW + 3_600_000, NOW)).toBe('waiting');
    expect(propLockDue(NOW - 1, NOW)).toBe('due');
  });

  it('poolHasProps: a stand-alone pool, or an add-on that is switched on', () => {
    expect(poolHasProps({ type: 'PROPS' })).toBe(true);
    expect(poolHasProps({ type: 'SQUARES', props: { enabled: true } })).toBe(true);
    expect(poolHasProps({ type: 'SQUARES', props: { enabled: false } })).toBe(false);
    expect(poolHasProps({ type: 'SQUARES' })).toBe(false);
    expect(poolHasProps(null)).toBe(false);
  });
});

const QUESTIONS = [
  { id: 'q1', text: 'Coin toss?', options: ['Heads', 'Tails'], points: 1 },
  { id: 'q2', text: 'First score?', options: ['TD', 'FG', 'Safety'], points: 3 },
];

describe('validatePropAnswers — a card answers every question, with an option of that question', () => {
  it('accepts a full card', () => {
    expect(validatePropAnswers({ q1: 0, q2: 2 }, QUESTIONS)).toBeNull();
  });

  it('refuses a missing answer, an index out of range, a fraction, and a key that is not a question', () => {
    expect(validatePropAnswers({ q1: 0 }, QUESTIONS)).toMatch(/every question/);
    expect(validatePropAnswers({ q1: 0, q2: 3 }, QUESTIONS)).toMatch(/not an option/);
    expect(validatePropAnswers({ q1: -1, q2: 0 }, QUESTIONS)).toMatch(/not an option/);
    expect(validatePropAnswers({ q1: 0.5, q2: 0 }, QUESTIONS)).toMatch(/not an option/);
    expect(validatePropAnswers({ q1: 0, q2: 0, q9: 0 }, QUESTIONS)).toMatch(/does not have/);
    expect(validatePropAnswers(null, QUESTIONS)).toMatch(/missing/);
    expect(validatePropAnswers([0, 1], QUESTIONS)).toMatch(/missing/);
  });

  it('refuses every card on a pool with no questions, or with a question that has no id', () => {
    expect(validatePropAnswers({}, [])).toMatch(/no questions/);
    expect(validatePropAnswers({ undefined: 0 }, [{ text: 'No id', options: ['a', 'b'] }])).toMatch(/repair/);
    expect(validatePropAnswers({ q1: 0 }, [QUESTIONS[0], QUESTIONS[0]])).toMatch(/repair/);
  });
});

describe('scorePropCard', () => {
  it('adds the points of each graded question the card got right', () => {
    const graded = [{ ...QUESTIONS[0], correctOption: 0 }, { ...QUESTIONS[1], correctOption: 2 }];
    expect(scorePropCard({ q1: 0, q2: 2 }, graded)).toBe(4);
    expect(scorePropCard({ q1: 1, q2: 2 }, graded)).toBe(3);
    expect(scorePropCard({ q1: 1, q2: 0 }, graded)).toBe(0);
  });

  it('an ungraded question and a void question score for nobody', () => {
    expect(scorePropCard({ q1: 0, q2: 2 }, QUESTIONS)).toBe(0);
    const oneVoid = [{ ...QUESTIONS[0], correctOption: 0 }, { ...QUESTIONS[1], correctOption: 2, void: true }];
    expect(scorePropCard({ q1: 0, q2: 2 }, oneVoid)).toBe(1);
  });

  it('option 0 as the correct answer counts (0 is not "ungraded")', () => {
    expect(scorePropCard({ q1: 0 }, [{ ...QUESTIONS[0], correctOption: 0 }])).toBe(1);
  });

  it('a card with no answers scores 0 and does not throw', () => {
    expect(scorePropCard(undefined, [{ ...QUESTIONS[0], correctOption: 0 }])).toBe(0);
  });
});

describe('rankPropCards — score, then closest to the tiebreaker, level cards share a rank', () => {
  const card = (name: string, score: number, tiebreakerVal?: number) => ({ name, score, tiebreakerVal });
  const order = (rows: ReturnType<typeof rankPropCards<ReturnType<typeof card>>>) => rows.map((r) => `${r.rank}:${r.card.name}`);

  it('with no actual value known, cards level on score share a rank and the next rank skips', () => {
    const ranked = rankPropCards([card('a', 5, 40), card('b', 7, 10), card('c', 5, 44), card('d', 1)], undefined);
    expect(order(ranked)).toEqual(['1:b', '2:a', '2:c', '4:d']);
    expect(ranked[1].tiebreakerDiff).toBeNull();
  });

  it('with the actual value known, the closer guess is ahead; over or under does not matter', () => {
    const ranked = rankPropCards([card('a', 5, 40), card('b', 5, 47), card('c', 5, 60)], 45);
    expect(order(ranked)).toEqual(['1:b', '2:a', '3:c']);
    expect(ranked.map((r) => r.tiebreakerDiff)).toEqual([2, 5, 15]);
  });

  it('the same distance is a shared rank; a card with no tiebreaker is behind those that have one', () => {
    const ranked = rankPropCards([card('none', 5), card('under', 5, 40), card('over', 5, 50), card('top', 9)], 45);
    expect(order(ranked)).toEqual(['1:top', '2:under', '2:over', '4:none']);
  });

  it('0 is a real actual value and a real guess', () => {
    const ranked = rankPropCards([card('three', 5, 3), card('zero', 5, 0)], 0);
    expect(order(ranked)).toEqual(['1:zero', '2:three']);
    expect(ranked[0].tiebreakerDiff).toBe(0);
  });

  it('a higher score always beats a better tiebreaker', () => {
    expect(order(rankPropCards([card('close', 4, 45), card('far', 5, 99)], 45))).toEqual(['1:far', '2:close']);
  });
});

describe('repairPropQuestionIds — pools saved without question ids', () => {
  it('one question without an id: it gets one, and the old card key can be moved', () => {
    const out = repairPropQuestionIds([{ text: 'Only', options: ['a', 'b'] }], ids());
    expect(out.questions).toEqual([{ id: 'new1', text: 'Only', options: ['a', 'b'], points: 1 }]);
    expect(out).toMatchObject({ assigned: 1, ambiguous: false, rekey: { undefined: 'new1' } });
  });

  it('several questions without ids: all get one, and the old key cannot be moved', () => {
    const out = repairPropQuestionIds([{ text: 'A', options: ['a', 'b'] }, { text: 'B', options: ['a', 'b'] }], ids());
    expect(out.questions.map((q) => q.id)).toEqual(['new1', 'new2']);
    expect(out).toMatchObject({ assigned: 2, ambiguous: true, rekey: {} });
  });

  it('keeps good ids and grades; gives a new id to a repeated one; changes nothing on a second run', () => {
    const stored = [
      { id: 'q1', text: 'A', options: ['a', 'b'], correctOption: 1, points: 2 },
      { id: 'q1', text: 'B', options: ['a', 'b'] },
    ];
    const first = repairPropQuestionIds(stored, ids());
    expect(first.questions).toEqual([
      { id: 'q1', text: 'A', options: ['a', 'b'], correctOption: 1, points: 2 },
      { id: 'new1', text: 'B', options: ['a', 'b'], points: 1 },
    ]);
    const second = repairPropQuestionIds(first.questions, ids());
    expect(second.assigned).toBe(0);
    expect(second.questions).toEqual(first.questions);
  });
});

// codex r5: the stand-alone pool page must use the server's closed rule, not
// `isLocked` alone. Between the lock time and the auto-lock job's write the
// two differ, and the page then offered a card the server refused.
describe('the props pool page uses the server closed rule', () => {
  it('passes propPicksClosed, not pool.isLocked, to the card form', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/PropsPoolDashboard/PropsPoolDashboard.tsx', 'utf8');
    expect(src).toContain('const picksClosed = propPicksClosed(pool, now);');
    expect(src).toContain('isLocked={picksClosed}');
    expect(src).not.toContain('isLocked={pool.isLocked}');
  });
});
