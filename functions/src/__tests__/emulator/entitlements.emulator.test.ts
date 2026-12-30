import { describe, it, expect, beforeEach } from 'vitest';
import * as admin from 'firebase-admin';
import { grantEntitlementTxn, redeemPoolCreditForPool, revokeEntitlementTxn } from '../../entitlements';

/**
 * Unlimited Pass redemption against real Firestore (PLAN-UNLIMITED-PASS-REDEEM).
 * The rules are in the unit suite (entitlements.test.ts). This file pins what a
 * fake cannot: the real query for "no entitlement named", and a redeem that
 * runs at the same time as a revoke.
 */
const db = admin.firestore();
const OWNER = 'pass-owner';
const DAY = 86_400_000;
const SNAP = { name: 'Season Pass', price: 99, poolType: 'ALL' as const, maxPlayersPerPool: 9999 };

const poolRef = (id: string) => db.collection('pools').doc(id);
const billing = async (id: string) => (await poolRef(id).get()).data()!.billing;
const bundle = async (id: string) => (await db.collection('bundles').doc(id).get()).data()!;

function grant(bundleId: string, over: Record<string, unknown> = {}) {
  return db.runTransaction(async (txn) => {
    grantEntitlementTxn(txn, {
      ownerId: OWNER, productKind: 'UNLIMITED_PASS', source: 'PURCHASE', productSnapshot: SNAP,
      termEndsAt: Date.now() + 30 * DAY, bundleId, ...over,
    } as never);
  });
}
const grantCredit = (bundleId: string) =>
  grant(bundleId, { productKind: 'CREDIT_BUNDLE', creditsTotal: 1, termEndsAt: undefined });
const seedPool = (id: string, over: Record<string, unknown> = {}) =>
  poolRef(id).set({
    name: id, ownerId: OWNER, type: 'NFL_PICKEM',
    billing: { status: 'trial', tier: 'standard_tier', pricePaid: 0, featuresUnlocked: { aiCommissioner: true } },
    ...over,
  });
const revoke = (bundleId: string, scope: 'pass' | 'bundle' = 'pass') =>
  db.runTransaction((txn) => revokeEntitlementTxn(txn, { bundleId, scope, reason: 'test', nowMs: Date.now() }));
const redeem = (poolId: string, preferBundleId?: string) =>
  redeemPoolCreditForPool({ ownerId: OWNER, poolId, preferBundleId });

beforeEach(async () => {
  await db.recursiveDelete(db.collection('pools'));
  await db.recursiveDelete(db.collection('bundles'));
});

describe('Unlimited Pass redemption', () => {
  it('a named pass activates two pools and is not changed', async () => {
    await grant('pass-a');
    await seedPool('pool-1');
    await seedPool('pool-2');
    const before = await bundle('pass-a');

    await expect(redeem('pool-1', 'pass-a')).resolves.toEqual({ bundleId: 'pass-a', bundleStatus: 'active', kind: 'pass' });
    await redeem('pool-2', 'pass-a');

    expect(await billing('pool-1')).toMatchObject({
      status: 'active', paidVia: 'pass', passBundleId: 'pass-a', tier: 'standard_tier', maxPlayersAllowed: 9999,
      paid: { tier: 'standard_tier', maxPlayersAllowed: 9999, addons: [] },
      featuresUnlocked: { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false },
    });
    expect((await billing('pool-2')).passBundleId).toBe('pass-a');
    expect(await bundle('pass-a')).toEqual(before);
  });

  it('with nothing named, the real query finds the oldest live pass and spends no credit', async () => {
    await grant('pass-new', { createdAt: 3000 });
    await grant('pass-old', { createdAt: 2000 });
    await grant('pass-ended', { createdAt: 1000, termEndsAt: 1 });
    await grant('pass-other-owner', { createdAt: 500, ownerId: 'someone-else' });
    await grantCredit('credits');
    await seedPool('pool-1');

    await expect(redeem('pool-1')).resolves.toMatchObject({ bundleId: 'pass-old', kind: 'pass' });
    expect((await bundle('credits')).creditsUsed).toBe(0);
  });

  it('with no live pass, a credit is spent as before', async () => {
    await grant('pass-ended', { termEndsAt: 1 });
    await grantCredit('credits');
    await seedPool('pool-1');

    await expect(redeem('pool-1')).resolves.toMatchObject({ bundleId: 'credits', kind: 'credit' });
    expect(await billing('pool-1')).toMatchObject({ status: 'active', paidVia: 'credit', creditBundleId: 'credits' });
    expect((await bundle('credits')).creditsUsed).toBe(1);
  });

  it('refuses a pass that was revoked first, by either kind of revoke, and leaves the pool a trial', async () => {
    await grant('pass-a');
    await grant('pass-b');
    await revoke('pass-a', 'pass');
    await revoke('pass-b', 'bundle');
    await seedPool('pool-1');

    await expect(redeem('pool-1', 'pass-a')).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(redeem('pool-1', 'pass-b')).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(redeem('pool-1')).rejects.toMatchObject({ code: 'failed-precondition' });
    expect((await billing('pool-1')).status).toBe('trial');
  });

  it('keeps the pool active after its pass is revoked, and answers a repeat request', async () => {
    await grant('pass-a');
    await seedPool('pool-1');
    await redeem('pool-1', 'pass-a');
    await revoke('pass-a');

    await expect(redeem('pool-1', 'pass-a')).resolves.toMatchObject({ bundleId: 'pass-a', kind: 'pass' });
    expect((await billing('pool-1')).status).toBe('active');
  });

  it('a redeem and a revoke started together end in one of the two legal states', async () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const passId = `race-pass-${i}`;
      const poolId = `race-pool-${i}`;
      await grant(passId);
      await seedPool(poolId);

      const [redeemed] = await Promise.allSettled(
        i % 2 ? [redeem(poolId, passId), revoke(passId)] : [redeem(poolId, passId), revoke(passId)].reverse(),
      ).then((r) => (i % 2 ? r : r.reverse()));

      const status = (await billing(poolId)).status;
      // The redeem succeeded exactly when the pool is active. A refused redeem
      // never leaves an active pool behind, and a successful one always does.
      expect(status).toBe(redeemed.status === 'fulfilled' ? 'active' : 'trial');
      expect((await bundle(passId)).status).toBe('expired');
      outcomes.add(status);
    }
    expect([...outcomes].every((s) => s === 'active' || s === 'trial')).toBe(true);
  }, 60_000);
});
