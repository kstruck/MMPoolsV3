import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';

/**
 * PLAN-INVOICE-CHECKOUT-AMOUNT 3.3 and 3.4, against the emulator.
 *
 * The invoice used to work out its own total. With an old-style credit it
 * printed FREE, and `createCheckoutSession` then made a paid session for the
 * full price. The rule now: a paid session exists only for an amount that the
 * request named (`expectedTotal`) and the server agreed with.
 *
 * In the emulator a paid checkout completes inline (the "[Stripe Mockup]"
 * branch), so "a session was made" shows as a `checkoutSessions` document.
 */
import { createCheckoutSession } from '../../stripe';
import { BillingConfigSchema, DEFAULT_FORMAT_TIER_MAP } from '../../shared/schemas/billingConfig';

const test = ftest();
const db = admin.firestore();
const checkout = test.wrap(createCheckoutSession);

const OWNER = 'owner-shown';
const owner = { uid: OWNER, token: { email: 'owner@example.com' } };
const NONE = { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false };

const CONFIG = BillingConfigSchema.parse({
  freePlayerThreshold: 10,
  gracePeriodDays: 7,
  trialDays: 14,
  pricing: {
    season: [{ min: 11, max: 9999, price: 29 }],
    bracket: [{ min: 11, max: 9999, price: 19 }],
    squares: [{ min: 11, max: 9999, price: 0 }],
    props: [{ min: 11, max: 9999, price: 9 }],
  },
  formatTierMap: DEFAULT_FORMAT_TIER_MAP,
  features: {
    aiCommissioner: { isPremium: true, addonPrice: 19 },
    whatIfSimulator: { isPremium: true, addonPrice: 9 },
    customBranding: { isPremium: true, addonPrice: 29 },
  },
});

const TRIAL = { status: 'trial', tier: 'standard_tier', trialEndsAt: Date.now() + 86_400_000 };

async function seedPool(id: string, type: string, billing: Record<string, unknown> = TRIAL): Promise<void> {
  await db.collection('pools').doc(id).set({ name: `pool ${id}`, type, ownerId: OWNER, billing });
}

const attempt = (poolId: string, extra: Record<string, unknown> = {}) =>
  checkout({
    data: { poolId, poolName: 'x', poolType: 'NFL_PICKEM', estimatedPlayers: 40, addons: NONE, ...extra },
    auth: owner,
  } as never);

const sessionsFor = async (poolId: string) =>
  (await db.collection('checkoutSessions').where('poolId', '==', poolId).get()).docs.map((d) => d.data());
const poolBilling = async (poolId: string) => (await db.collection('pools').doc(poolId).get()).data()!.billing;

/** Nothing that checkout writes exists, and the pool is the trial it was. */
async function expectUntouched(poolId: string): Promise<void> {
  expect(await sessionsFor(poolId)).toHaveLength(0);
  const billing = await poolBilling(poolId);
  expect(billing.status).toBe('trial');
  expect(billing.pendingSessionId).toBeUndefined();
  expect(billing.paid).toBeUndefined();
}

beforeEach(async () => {
  for (const col of ['pools', 'users', 'checkoutSessions', 'billing_charges', 'coupons']) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => db.recursiveDelete(d.ref)));
  }
  await db.collection('users').doc(OWNER).set({ role: 'COMMISSIONER', email: 'owner@example.com' });
  await db.collection('settings').doc('billing_config').set(JSON.parse(JSON.stringify(CONFIG)));
});

afterAll(async () => {
  await db.collection('settings').doc('billing_config').delete();
  test.cleanup();
});

describe('an old browser tab (no expectedTotal) cannot open a paid session', () => {
  it('the ticked old-style credit box: FREE was shown, the price is 29', async () => {
    await db.collection('users').doc(OWNER).set({ role: 'COMMISSIONER', freePoolsAvailable: 1 });
    await seedPool('p1', 'NFL_PICKEM');

    await expect(attempt('p1', { usedCredit: true })).rejects.toMatchObject({ code: 'failed-precondition' });

    await expectUntouched('p1');
    expect((await db.collection('users').doc(OWNER).get()).data()!.freePoolsAvailable).toBe(1);
  });

  it('a request with nothing special in it', async () => {
    await seedPool('p1', 'NFL_PICKEM');
    await expect(attempt('p1')).rejects.toMatchObject({ code: 'failed-precondition' });
    await expectUntouched('p1');
  });

  it('a valid coupon: no reservation is made', async () => {
    await db.collection('coupons').doc('c').set({ code: 'TEN', isActive: true, usesCount: 0, discountType: 'flat', discountValue: 10, usageLog: [] });
    await seedPool('p1', 'NFL_PICKEM');

    await expect(attempt('p1', { couponCode: 'TEN' })).rejects.toMatchObject({ code: 'failed-precondition' });

    await expectUntouched('p1');
    expect((await db.collection('coupons').doc('c').get()).data()).toMatchObject({ usesCount: 0, usageLog: [] });
  });

  it('a price of 0 charges nothing, so it goes on as before', async () => {
    await seedPool('sq', 'SQUARES');
    await attempt('sq');
    expect((await poolBilling('sq')).status).toBe('active');
  });

  it('an add-on purchase shows no price on its button, so it goes on as before', async () => {
    await seedPool('act', 'NFL_PICKEM', {
      status: 'active', tier: 'standard_tier', maxPlayersAllowed: 40,
      paid: { tier: 'standard_tier', maxPlayersAllowed: 40, addons: [], at: 1 },
    });
    await attempt('act', { purchaseKind: 'addon', addons: { ...NONE, aiCommissioner: true } });
    const sessions = await sessionsFor('act');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].amount).toBe(19);
  });
});

describe('a new screen names the amount it showed', () => {
  it('the same amount: the session is made for it', async () => {
    // Old-style fields on the user change nothing: the holder can still pay.
    await db.collection('users').doc(OWNER).set({
      role: 'COMMISSIONER', freePoolsAvailable: 2, activeBundleType: 'unlimited_1yr', bundleExpiresAt: Date.now() + 86_400_000,
    });
    await seedPool('p1', 'NFL_PICKEM');

    await attempt('p1', { expectedTotal: 29 });

    const sessions = await sessionsFor('p1');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].amount).toBe(29);
    expect((await db.collection('users').doc(OWNER).get()).data()!.freePoolsAvailable).toBe(2);
  });

  it('a float that is the same number of cents is the same amount', async () => {
    await seedPool('p1', 'NFL_PICKEM');
    await attempt('p1', { expectedTotal: 28.999999 });
    expect(await sessionsFor('p1')).toHaveLength(1);
  });

  it('FREE was shown and the price is 29: refused, and the answer carries the real amount', async () => {
    await seedPool('p1', 'NFL_PICKEM');

    await expect(attempt('p1', { expectedTotal: 0 })).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'price-changed', total: 29 },
    });

    await expectUntouched('p1');
  });

  it('the coupon stopped being valid after the screen showed 19: refused, nothing reserved', async () => {
    await db.collection('coupons').doc('c').set({ code: 'TEN', isActive: false, usesCount: 0, discountType: 'flat', discountValue: 10, usageLog: [] });
    await seedPool('p1', 'NFL_PICKEM');

    await expect(attempt('p1', { couponCode: 'TEN', expectedTotal: 19 })).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'price-changed', total: 29 },
    });

    await expectUntouched('p1');
    expect((await db.collection('coupons').doc('c').get()).data()).toMatchObject({ usesCount: 0, usageLog: [] });
  });

  it('a valid coupon and the discounted amount: the session is made for 19', async () => {
    await db.collection('coupons').doc('c').set({ code: 'TEN', isActive: true, usesCount: 0, discountType: 'flat', discountValue: 10, usageLog: [] });
    await seedPool('p1', 'NFL_PICKEM');

    await attempt('p1', { couponCode: 'TEN', expectedTotal: 19 });

    const sessions = await sessionsFor('p1');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].amount).toBe(19);
  });

  it('29 was shown and the price is now 0: refused, the pool is not activated behind the buyer', async () => {
    await seedPool('sq', 'SQUARES');
    await expect(attempt('sq', { expectedTotal: 29 })).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'price-changed', total: 0 },
    });
    expect((await poolBilling('sq')).status).toBe('trial');
  });
});
