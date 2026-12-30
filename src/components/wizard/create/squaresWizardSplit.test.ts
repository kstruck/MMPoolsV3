import { describe, it, expect } from 'vitest';
import { squaresCreateInputSchema } from '@shared/schemas';
import { periodBase, squaresPot, type PayoutPool } from '@shared/squaresPayouts';
import { buildSquaresPayload } from './buildSquaresPayload';
import {
  charityShare, isWizardSplitBalanced, storedPayoutSplit, squaresWizardSchema, wizardSplitTotal,
} from './squaresWizardSplit';

const base = { type: 'SQUARES' as const, name: 'Grid', costPerSquare: 10 };
const split = (q1: number, half: number, q3: number, final: number) => ({ q1, half, q3, final });
const charity = (percentage: number, enabled = true) => ({ enabled, percentage, name: 'Rescue' });
const formOk = (squaresPayouts: unknown, c?: unknown) =>
  squaresWizardSchema.safeParse({ ...base, squaresPayouts, ...(c ? { charity: c } : {}) }).success;

describe('squares wizard: quarters + charity = 100', () => {
  it('the screenshot case is refused: quarters 90 + charity 40 = 130', () => {
    expect(wizardSplitTotal(split(15, 20, 15, 40), charity(40))).toBe(130);
    expect(formOk(split(15, 20, 15, 40), charity(40))).toBe(false);
  });

  it('quarters that total 100 are refused once a charity share is on', () => {
    expect(formOk(split(25, 25, 25, 25), charity(40))).toBe(false);
  });

  it('quarters + charity = 100 passes', () => {
    expect(formOk(split(15, 20, 15, 10), charity(40))).toBe(true);
    expect(isWizardSplitBalanced(split(15, 20, 15, 10), charity(40))).toBe(true);
  });

  it('charity off: the four alone must total 100, and a number left in the box is ignored', () => {
    expect(charityShare(charity(40, false))).toBe(0);
    expect(formOk(split(25, 25, 25, 25), charity(40, false))).toBe(true);
    expect(formOk(split(15, 20, 15, 10), charity(40, false))).toBe(false);
    expect(formOk(split(25, 25, 25, 25))).toBe(true);
    expect(formOk(split(25, 25, 25, 24))).toBe(false);
  });

  it('the rule still fires while a later step holds a value of the wrong type', () => {
    const r = squaresWizardSchema.safeParse({
      ...base, week: 'not-a-number', squaresPayouts: split(15, 20, 15, 40), charity: charity(40),
    });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    expect(paths).toContain('squaresPayouts');
  });

  it('the error lands on squaresPayouts, the field the payouts step validates', () => {
    const r = squaresWizardSchema.safeParse({ ...base, squaresPayouts: split(15, 20, 15, 40), charity: charity(40) });
    expect(r.success ? [] : r.error.issues.map((i) => i.path.join('.'))).toEqual(['squaresPayouts']);
  });
});

describe('squares wizard: what is sent to the server', () => {
  it('converts to shares of the prize pot, which the create contract accepts', () => {
    const p = buildSquaresPayload({ ...base, squaresPayouts: split(15, 20, 15, 10), charity: charity(40) }) as Record<string, any>;
    expect(p.squaresPayouts.q1).toBeCloseTo(25, 9);
    expect(p.squaresPayouts.half).toBeCloseTo(100 / 3, 9);
    expect(p.squaresPayouts.q3).toBeCloseTo(25, 9);
    expect(p.squaresPayouts.final).toBeCloseTo(50 / 3, 9);
    expect(squaresCreateInputSchema.safeParse(p).success).toBe(true);
  });

  it('a split with thirds still totals 100 for the server', () => {
    for (const c of [1, 7, 33, 40, 67, 99]) {
      const rest = 100 - c;
      const s = split(rest / 3, rest / 3, rest / 6, rest / 6);
      const p = buildSquaresPayload({ ...base, squaresPayouts: s, charity: charity(c) });
      expect(squaresCreateInputSchema.safeParse(p).success).toBe(true);
    }
  });

  it('charity off sends the numbers as typed', () => {
    expect(storedPayoutSplit(split(10, 20, 10, 60), charity(40, false))).toEqual(split(10, 20, 10, 60));
  });

  it('an unbalanced split is not repaired: the server refuses it', () => {
    const p = buildSquaresPayload({ ...base, squaresPayouts: split(15, 20, 15, 40), charity: charity(40) });
    expect(squaresCreateInputSchema.safeParse(p).success).toBe(false);
  });

  it('charity at 100 stores the even split and pays nothing', () => {
    expect(storedPayoutSplit(split(0, 0, 0, 0), charity(100))).toEqual(split(25, 25, 25, 25));
  });

  it('each prize is the typed share of the WHOLE pot: $1000 pot, 40% charity', () => {
    const c = charity(40);
    const pool: PayoutPool = {
      costPerSquare: 10,
      squares: Array.from({ length: 100 }, () => ({ owner: 'x' })),
      payouts: storedPayoutSplit(split(15, 20, 15, 10), c),
      charity: c,
    };
    expect(squaresPot(pool)).toMatchObject({ gross: 1000, charity: 400, net: 600 });
    expect(periodBase(pool, 'q1')).toBe(150);
    expect(periodBase(pool, 'half')).toBe(200);
    expect(periodBase(pool, 'q3')).toBe(150);
    expect(periodBase(pool, 'final')).toBe(100);
  });
});
