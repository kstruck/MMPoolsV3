import { describe, it, expect } from 'vitest';
import { assertShownAmount } from '../lib/checkoutAmount';
import { checkoutPoolInputSchema } from '../shared/schemas/quote';

/** PLAN-INVOICE-CHECKOUT-AMOUNT 3.3 and 3.4. */
describe('assertShownAmount', () => {
  const refusal = (expected: number | undefined, price: number) => {
    try {
      assertShownAmount(expected, price);
      return null;
    } catch (e) {
      const err = e as { code: string; details?: unknown };
      return { code: err.code, details: err.details };
    }
  };

  it('allows the same amount', () => {
    expect(refusal(29, 29)).toBeNull();
    expect(refusal(0, 0)).toBeNull();
    expect(refusal(19.5, 19.5)).toBeNull();
  });

  it('compares whole cents, so float noise is not a change', () => {
    expect(refusal(28.999999, 29)).toBeNull();
    expect(refusal(0.1 + 0.2, 0.3)).toBeNull();
    expect(refusal(29, 28.995)).toBeNull();
  });

  it('refuses one cent of difference, in both directions, with the server amount', () => {
    expect(refusal(28.99, 29)).toEqual({ code: 'failed-precondition', details: { reason: 'price-changed', total: 29 } });
    expect(refusal(29.01, 29)).toEqual({ code: 'failed-precondition', details: { reason: 'price-changed', total: 29 } });
    expect(refusal(0, 29)).toEqual({ code: 'failed-precondition', details: { reason: 'price-changed', total: 29 } });
    expect(refusal(29, 0)).toEqual({ code: 'failed-precondition', details: { reason: 'price-changed', total: 0 } });
  });

  it('with no amount named: refuses when there is something to pay, allows when there is not', () => {
    expect(refusal(undefined, 29)).toEqual({ code: 'failed-precondition', details: { reason: 'amount-not-confirmed' } });
    expect(refusal(undefined, 0.01)).toMatchObject({ code: 'failed-precondition' });
    expect(refusal(undefined, 0)).toBeNull();
  });
});

describe('checkoutPoolInputSchema.expectedTotal', () => {
  const base = {
    poolId: 'p', poolName: 'n', poolType: 'NFL_PICKEM', estimatedPlayers: 40,
    addons: { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false },
  };

  it('is optional, and a number of dollars from 0 up', () => {
    expect(checkoutPoolInputSchema.safeParse(base).success).toBe(true);
    expect(checkoutPoolInputSchema.parse({ ...base, expectedTotal: 0 }).expectedTotal).toBe(0);
    expect(checkoutPoolInputSchema.parse({ ...base, expectedTotal: 29.5 }).expectedTotal).toBe(29.5);
  });

  it('refuses a negative, non-finite or non-number value', () => {
    for (const bad of [-1, Infinity, NaN, '29', null]) {
      expect(checkoutPoolInputSchema.safeParse({ ...base, expectedTotal: bad }).success).toBe(false);
    }
  });
});
