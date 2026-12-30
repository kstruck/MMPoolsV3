import { z } from 'zod';
import { squaresCreateInputSchema } from '@shared/schemas';

/**
 * How the squares wizard counts the payout split (Kevin, 2026-12-13).
 *
 * IN THE WIZARD the four quarters and the charity share are all shares of the
 * WHOLE pot, so together they must come to 100: charity 40 leaves 60 to spread
 * over the quarters. Before this, the step checked the quarters alone, and a
 * commissioner who made room for the charity share was told their split was
 * wrong.
 *
 * THE STORED POOL IS UNCHANGED. `@shared/squaresPayouts` takes charity off the
 * top and pays each quarter its percent of what is LEFT, and the create
 * contract (`squaresCreateInputSchema`) still requires those four to total 100.
 * `storedPayoutSplit` converts on the way out, so the payout engine, the server
 * check and every existing pool keep the meaning they have always had.
 */

const QUARTERS = ['q1', 'half', 'q3', 'final'] as const;
type Quarter = typeof QUARTERS[number];
export type QuarterSplit = Record<Quarter, number>;

const EPSILON = 1e-9;

const n = (x: unknown): number => {
  const v = typeof x === 'number' ? x : Number(x);
  return Number.isFinite(v) ? v : 0;
};

const asRecord = (raw: unknown): Record<string, unknown> =>
  (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

/** The charity share of the whole pot: 0 when charity is off, clamped to 0–100. */
export function charityShare(charity: unknown): number {
  const c = asRecord(charity);
  return c.enabled === true ? Math.min(100, Math.max(0, n(c.percentage))) : 0;
}

/** The four quarters added together, as typed. */
export function quartersTotal(split: unknown): number {
  const s = asRecord(split);
  return QUARTERS.reduce((sum, q) => sum + n(s[q]), 0);
}

/** Quarters plus the charity share. The wizard requires exactly 100. */
export function wizardSplitTotal(split: unknown, charity: unknown): number {
  return quartersTotal(split) + charityShare(charity);
}

export function isWizardSplitBalanced(split: unknown, charity: unknown): boolean {
  return Math.abs(wizardSplitTotal(split, charity) - 100) < EPSILON;
}

/**
 * Wizard quarters (share of the whole pot) → stored quarters (share of the
 * prize pot, the part left after charity).
 *
 * A balanced wizard split always comes out totalling 100. An unbalanced one
 * comes out unbalanced, and the server refuses it — this never repairs a split
 * the commissioner did not choose.
 *
 * Charity at 100 leaves no prize pot, so there is nothing to divide by; the
 * even split is stored, and it pays nothing.
 */
export function storedPayoutSplit(split: unknown, charity: unknown): QuarterSplit {
  const s = asRecord(split);
  const rest = 100 - charityShare(charity);
  if (rest <= EPSILON) return { q1: 25, half: 25, q3: 25, final: 25 };
  const scale = 100 / rest;
  return { q1: n(s.q1) * scale, half: n(s.half) * scale, q3: n(s.q3) * scale, final: n(s.final) * scale };
}

const quarter = z.number().min(0).max(100);
const wizardFields = squaresCreateInputSchema.extend({
  // The create contract's own "four total 100" rule is dropped here and
  // replaced by the object-level rule below, which also counts charity.
  squaresPayouts: z.object({ q1: quarter, half: quarter, q3: quarter, final: quarter }).optional(),
});
const splitFields = wizardFields.pick({ squaresPayouts: true, charity: true });

/** The schema the squares WIZARD FORM validates against. Not the create contract. */
export const squaresWizardSchema = wizardFields.refine(
  (v) => !v.squaresPayouts || isWizardSplitBalanced(v.squaresPayouts, v.charity),
  {
    message: 'The four quarters plus the charity share must add up to exactly 100%.',
    path: ['squaresPayouts'],
    // Zod skips an object-level rule when ANY field has a type error. The
    // payouts step validates long before the later steps are filled in, so
    // this rule is tied to the two fields it reads and nothing else.
    when: (payload) => splitFields.safeParse(payload.value).success,
  },
);
