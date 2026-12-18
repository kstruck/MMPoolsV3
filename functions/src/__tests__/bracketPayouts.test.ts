import { describe, it, expect } from 'vitest';
import { planBracketPayouts, reconcileBracketAwards, isTournamentFinished, type PayoutEntry } from '../lib/bracketPayouts';

/**
 * The money rule for bracket pools (PLAN-BRACKET-PAID-PAYOUTS, Kevin 2026-12-16:
 * "Only paid entries win"). Fee is $10 unless a case says otherwise.
 */
const entry = (id: string, rank: number | undefined, paid = true, extra: Partial<PayoutEntry> = {}): PayoutEntry =>
  ({ id, rank, paidStatus: paid ? 'PAID' : 'UNPAID', ...extra });

const places = (...percentages: number[]) => percentages.map((percentage, i) => ({ rank: i + 1, percentage }));

const plan = (entries: PayoutEntry[], list = places(100), settings: Record<string, unknown> = {}) =>
  planBracketPayouts({ entryFee: 10, payouts: { places: list, bonuses: [] }, ...settings }, entries);

/** Asserts an award plan whose figures add up, and returns id → dollars for winners. */
function awardsOf(result: ReturnType<typeof planBracketPayouts>): Record<string, number> {
  if (result.kind !== 'awards') throw new Error(`expected awards, got ${JSON.stringify(result)}`);
  const total = result.awards.reduce((sum, a) => sum + a.amount, 0);
  expect(total + result.remainder).toBe(result.pot);
  return Object.fromEntries(result.awards.map((a) => [a.id, a.amount]));
}

describe('planBracketPayouts: who can win', () => {
  it('passes an unpaid leader over and pays the first paid entry', () => {
    expect(awardsOf(plan([entry('free', 1, false), entry('a', 2), entry('b', 3)]))).toEqual({ a: 20 });
  });

  it('closes the gap an unpaid entry leaves between two paid ones', () => {
    expect(awardsOf(plan([entry('a', 1), entry('free', 2, false), entry('b', 3)], places(60, 40))))
      .toEqual({ a: 12, b: 8 });
  });

  it('gives a paid entry the whole place when it ties only with unpaid entries', () => {
    expect(awardsOf(plan([entry('free', 1, false), entry('a', 1), entry('b', 3)], places(70, 30))))
      .toEqual({ a: 14, b: 6 });
  });

  it('splits two places between two tied paid entries', () => {
    expect(awardsOf(plan([entry('a', 1), entry('b', 1), entry('c', 3)], places(50, 30, 20))))
      .toEqual({ a: 12, b: 12, c: 6 });
  });

  it('splits only the places that exist when a tie runs past the last one', () => {
    expect(awardsOf(plan([entry('a', 1), entry('b', 2), entry('c', 2), entry('d', 2)], places(50, 50))))
      .toEqual({ a: 20, b: 6, c: 6, d: 6 });
  });

  it('does not depend on the order the entries are read in', () => {
    const list = [entry('c', 5), entry('free', 1, false), entry('a', 2), entry('b', 2)];
    expect(awardsOf(plan([...list].reverse(), places(50, 30, 20)))).toEqual(awardsOf(plan(list, places(50, 30, 20))));
  });

  it('leaves a place nobody reached in the remainder', () => {
    const result = plan([entry('a', 1)], places(60, 40));
    expect(awardsOf(result)).toEqual({ a: 6 });
    expect(result).toMatchObject({ pot: 10, remainder: 4 });
  });

  it('pays the place each prize names when the list skips a place', () => {
    const skip = [{ rank: 1, percentage: 50 }, { rank: 3, percentage: 50 }];
    expect(awardsOf(plan([entry('free', 1, false), entry('a', 2), entry('b', 3)], skip))).toEqual({ a: 10 });
    expect(awardsOf(plan([entry('a', 1), entry('b', 2), entry('c', 3)], skip))).toEqual({ a: 15, c: 15 });
  });
});

describe('planBracketPayouts: how big the prizes are', () => {
  it('takes charity off before the prizes', () => {
    expect(plan([entry('a', 1), entry('b', 2)], places(100), { charity: { enabled: true, percentage: 10 } }))
      .toMatchObject({ pot: 18, awards: [{ id: 'a', amount: 18 }] });
  });

  it('pays whole dollars and reports the rest, also for a fee with cents', () => {
    expect(plan([entry('a', 1), entry('b', 1), entry('c', 1)], places(100), { entryFee: 10.5 }))
      .toMatchObject({ pot: 31.5, remainder: 1.5, awards: [{ amount: 10 }, { amount: 10 }, { amount: 10 }] });
  });

  it('leaves configured bonus prizes in the remainder', () => {
    expect(plan([entry('a', 1)], [], { payouts: { places: places(80), bonuses: [{ name: 'Upsets', percentage: 20 }] } }))
      .toMatchObject({ remainder: 2, awards: [{ id: 'a', amount: 8 }] });
  });
});

describe('planBracketPayouts: nothing to award', () => {
  it.each([
    ['nobody paid', plan([entry('a', 1, false)])],
    ['there are no entries', plan([])],
    ['the pool is free', plan([entry('a', 1)], places(100), { entryFee: 0 })],
    ['no prize places are set', plan([entry('a', 1)], [])],
    ['the pool has no payout settings', plan([entry('a', 1)], [], { payouts: undefined })],
  ])('when %s', (_name, result) => {
    expect(result).toEqual({ kind: 'none' });
  });
});

describe('planBracketPayouts: refuses to guess', () => {
  it.each([undefined, 0, -1, 1.5, Number.NaN])('skips the pool when a paid entry has rank %s', (rank) => {
    expect(plan([entry('a', 1), entry('b', rank)])).toMatchObject({ kind: 'skipped', reason: 'PAID_ENTRY_NOT_RANKED' });
  });

  it('ignores a bad rank on an unpaid entry, which cannot win', () => {
    expect(awardsOf(plan([entry('a', 1), entry('free', undefined, false)]))).toEqual({ a: 10 });
  });

  it.each([
    ['the same place twice', { places: [{ rank: 1, percentage: 50 }, { rank: 1, percentage: 50 }], bonuses: [] }],
    ['places above 100%', { places: places(80, 30), bonuses: [] }],
    ['places and bonuses above 100% together', { places: places(90), bonuses: [{ name: 'x', percentage: 20 }] }],
    ['a list that is not a list', { places: 'first' }],
  ])('skips the pool for %s', (_name, payouts) => {
    expect(plan([entry('a', 1)], [], { payouts })).toMatchObject({ kind: 'skipped', reason: 'INVALID_PAYOUT_SETTINGS' });
  });

  it('skips the pool when charity takes more than the pot', () => {
    expect(plan([entry('a', 1)], places(100), { charity: { enabled: true, percentage: 150 } }))
      .toMatchObject({ kind: 'skipped', reason: 'INVALID_PAYOUT_SETTINGS' });
  });
});

describe('reconcileBracketAwards: what has to change', () => {
  const changes = (intended: Record<string, number>, entries: PayoutEntry[]) =>
    reconcileBracketAwards(Object.entries(intended).map(([id, amount]) => ({ id, amount })), entries, []).changes;
  const won = (amountWon: number) => ({ amountWon, isWinner: true });

  it.each([
    ['nothing, when the saved awards are right', { a: 20 }, [entry('a', 1, true, won(20)), entry('b', 2)], []],
    ['both entries, when the winner changed', { b: 20 }, [entry('a', 2, true, won(20)), entry('b', 1)],
      [{ id: 'a', from: 20, to: 0 }, { id: 'b', from: 0, to: 20 }]],
    ['one entry, when its amount changed', { a: 30 }, [entry('a', 1, true, won(20))], [{ id: 'a', from: 20, to: 30 }]],
    ['every winner, when nobody wins now', {}, [entry('a', 1, true, won(12)), entry('b', 2, true, won(8))],
      [{ id: 'a', from: 12, to: 0 }, { id: 'b', from: 8, to: 0 }]],
    ['an old award with cents', { a: 6 }, [entry('a', 1, true, won(6.67))], [{ id: 'a', from: 6.67, to: 6 }]],
    ['a winner flag with no amount', {}, [entry('a', 1, true, { isWinner: true })], [{ id: 'a', from: 0, to: 0 }]],
    ['a wrong amount with no winner flag', {}, [entry('a', 1, true, { amountWon: 5 })], [{ id: 'a', from: 5, to: 0 }]],
  ] as Array<[string, Record<string, number>, PayoutEntry[], unknown[]]>)('changes %s', (_name, intended, entries, expected) => {
    expect(changes(intended, entries)).toEqual(expected);
  });
});

describe('reconcileBracketAwards: the payout ledger', () => {
  const entries = [entry('a1', 1, true, { ownerUid: 'ann' }), entry('a2', 2, true, { ownerUid: 'ann' }), entry('b1', 3, true, { ownerUid: 'bob' })];
  const intended = [{ id: 'a1', amount: 20 }, { id: 'a2', amount: 10 }];
  const conflicts = (...ledger: Array<Parameters<typeof reconcileBracketAwards>[2][number]>) =>
    reconcileBracketAwards(intended, entries, ledger).conflicts;

  it('accepts records that add up for a person with two entries', () => {
    expect(conflicts({ uid: 'ann', kind: 'PLACE', amount: 20 }, { uid: 'ann', kind: 'PLACE', amount: 10 })).toEqual([]);
  });

  it('reports a wrong amount, and a prize for someone who did not win', () => {
    expect(conflicts({ uid: 'ann', kind: 'PLACE', amount: 20 }, { uid: 'bob', kind: 'PLACE', amount: 10 })).toEqual([
      { uid: 'ann', recorded: 20, intended: 30, adjustment: 0 },
      { uid: 'bob', recorded: 10, intended: 0, adjustment: 0 },
    ]);
  });

  it('accepts a prize that was corrected to 0, and ignores the replaced record and bonuses', () => {
    expect(conflicts(
      { uid: 'bob', kind: 'PLACE', amount: 10, supersededBy: 'x' },
      { uid: 'bob', kind: 'PLACE', amount: 0 },
      { uid: 'bob', kind: 'BONUS', amount: 5 },
    )).toEqual([]);
  });

  it('does not let an adjustment hide an old prize, or two adjustments hide each other', () => {
    expect(conflicts({ uid: 'bob', kind: 'PLACE', amount: 20 }, { uid: 'bob', kind: 'ADJUSTMENT', amount: -20 })).toHaveLength(1);
    expect(conflicts({ uid: 'bob', kind: 'ADJUSTMENT', amount: 20 }, { uid: 'bob', kind: 'ADJUSTMENT', amount: -20 })).toHaveLength(1);
    expect(conflicts({ uid: 'bob', kind: 'ADJUSTMENT', amount: 0 })).toEqual([]);
  });
});

describe('isTournamentFinished', () => {
  const game = (round: number, over: object = {}) => ({ round, status: 'FINAL', winnerTeamId: 'W', ...over });
  const finished = (...games: object[]) =>
    isTournamentFinished({ games: Object.fromEntries(games.map((g, i) => [`g${i}`, g])) } as never);

  it('needs one final, and every game decided', () => {
    expect(finished(game(1), game(1), game(2))).toBe(true);
    expect(finished(game(0, { status: 'SCHEDULED', winnerTeamId: null }), game(1), game(1), game(2))).toBe(true);
  });

  it.each([
    ['there are no games', []],
    ['the final is in progress', [game(1), game(1), game(2, { status: 'IN_PROGRESS' })]],
    ['the final has no winner', [game(1), game(1), game(2, { winnerTeamId: null })]],
    ['an earlier game is not finished', [game(1, { status: 'IN_PROGRESS' }), game(1), game(2)]],
    ['the last round still has two games', [game(1), game(1)]],
  ])('is false when %s', (_name, games) => {
    expect(finished(...games)).toBe(false);
  });
});
