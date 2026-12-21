import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { joinWaitlist, MAX_WAITLIST } from '../../waitlist';
import { createBracketEntry } from '../../bracketEntries';
import { joinBracketPool } from '../../bracketPools';
import { redeemCoupon } from '../../billing';
import { createCheckoutSession } from '../../stripe';
import { syncMyClaims } from '../../adminClaims';
import { executeSurvivorRebuyInternal } from '../../nflPools';
import { hashPoolPassword } from '../../lib/poolPassword';
import { QUOTA_COLLECTION, takeQuota } from '../../lib/callerQuota';
import { BillingConfigSchema, DEFAULT_FORMAT_TIER_MAP } from '../../shared/schemas/billingConfig';

/**
 * PLAN-SECURITY-HARDENING: the server-side abuse paths, through the real
 * callables. Each block pairs the refusal with the legitimate call beside it.
 */
const test = ftest();
const db = admin.firestore();
const waitlist = test.wrap(joinWaitlist);
const bracketEntry = test.wrap(createBracketEntry);
const bracketJoin = test.wrap(joinBracketPool);
const coupon = test.wrap(redeemCoupon);
const checkout = test.wrap(createCheckoutSession);
const claims = test.wrap(syncMyClaims);

const OWNER = 'owner', PLAYER = 'player', POOL = 'pool';
const auth = (uid: string) => ({ uid, token: { email: `${uid}@example.com` } });
const pool = () => db.collection('pools').doc(POOL);
const poolData = async () => (await pool().get()).data()!;

beforeEach(async () => {
  for (const col of ['pools', 'users', 'coupons', 'nfl_games', 'mail', 'checkoutSessions', 'billing_charges', 'pool_access_attempts', QUOTA_COLLECTION]) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => db.recursiveDelete(d.ref)));
  }
});
afterAll(() => test.cleanup());

describe('callerQuota', () => {
  it('allows up to the limit, then refuses, and starts again after the window', async () => {
    const q = [{ bucket: 't', key: 'A@example.com', max: 2, windowMs: 1000 }];
    expect(await takeQuota(db, q, 1000)).toBe(true);
    expect(await takeQuota(db, [{ ...q[0], key: 'a@EXAMPLE.com ' }], 1001)).toBe(true);
    expect(await takeQuota(db, q, 1002)).toBe(false);
    expect(await takeQuota(db, q, 2001)).toBe(true);
  });

  it('charges nothing when one of several limits refuses, and stores no address', async () => {
    const roomy = { bucket: 'roomy', key: 'x', max: 1, windowMs: 1e6 };
    const spent = { bucket: 'spent', key: 'secret@example.com', max: 1, windowMs: 1e6 };
    await takeQuota(db, [spent]);
    expect(await takeQuota(db, [roomy, spent])).toBe(false);
    expect(await takeQuota(db, [roomy])).toBe(true);
    const stored = (await db.collection(QUOTA_COLLECTION).get()).docs.map((d) => d.id + JSON.stringify(d.data())).join();
    expect(stored).not.toContain('secret@example.com');
  });

  it('cannot be passed by calling in parallel', async () => {
    const q = [{ bucket: 'race', key: 'x', max: 3, windowMs: 1e6 }];
    const results = await Promise.all(Array.from({ length: 8 }, () => takeQuota(db, q)));
    expect(results.filter(Boolean)).toHaveLength(3);
  });
});

describe('joinWaitlist', () => {
  const join = (email: string, ip = '1.1.1.1') =>
    waitlist({ data: { poolId: POOL, name: '<b>Al</b>', email }, rawRequest: { ip } } as never);

  it('a guest joins once, and the confirmation escapes what they typed', async () => {
    await pool().set({ type: 'SQUARES', name: '<img src=x>' });
    await join('a@example.com');
    expect((await pool().collection('waitlist').get()).size).toBe(1);
    await expect(join('A@example.com')).rejects.toThrow(/already on the waitlist/);
    await new Promise((r) => setTimeout(r, 300));
    const mail = (await db.collection('mail').get()).docs.map((d) => JSON.stringify(d.data()));
    expect(mail).toHaveLength(1);
    expect(mail[0]).toContain('&lt;b&gt;Al&lt;/b&gt;');
    expect(mail[0]).not.toContain('<b>Al</b>');
  });

  it('stops one address from mailing many inboxes', async () => {
    await pool().set({ type: 'SQUARES', name: 'P' });
    for (let i = 0; i < 10; i++) await join(`p${i}@example.com`);
    await expect(join('p10@example.com')).rejects.toThrow(/Too many/);
    await join('p10@example.com', '2.2.2.2');
  });

  it('mails one address five times a day at most, and a failed call does not count', async () => {
    const at = (n: number) => `9.9.9.${n}`;
    for (let i = 0; i < 6; i++) {
      await expect(waitlist({ data: { poolId: 'nope', name: 'x', email: 'v@example.com' }, rawRequest: { ip: at(i) } } as never)).rejects.toThrow(/not found/);
    }
    for (let i = 0; i < 7; i++) {
      // A fresh pool each time: the entry lives in a subcollection, which
      // set() on the pool document does not clear.
      await db.recursiveDelete(pool());
      await pool().set({ type: 'SQUARES', name: `P${i}` });
      await join('v@example.com', at(i));
      expect((await pool().collection('waitlist').get()).size).toBe(1);
    }
    await new Promise((r) => setTimeout(r, 300));
    expect((await db.collection('mail').get()).size).toBe(5);
  });

  it('refuses a full list and a pool that has no grid', async () => {
    await pool().set({ type: 'SQUARES', name: 'P', waitlist: Array.from({ length: MAX_WAITLIST }, (_, i) => ({ email: `${i}@x.co` })) });
    await expect(join('late@example.com')).rejects.toThrow(/full/);
    await pool().set({ type: 'NFL_PICKEM', name: 'P' });
    await expect(join('late@example.com')).rejects.toThrow(/does not have a waitlist/);
  });
});

describe('a bracket password is enforced by the server', () => {
  const seed = async (extra = {}) => {
    await pool().set({
      type: 'BRACKET', name: 'B', managerUid: OWNER, ownerId: OWNER, status: 'OPEN', lockAt: 0, entryCount: 0,
      participantIds: [OWNER], participantCount: 1, hasPoolPassword: true, settings: { maxEntriesPerUser: -1, maxEntriesTotal: -1 }, ...extra,
    });
    await pool().collection('private').doc('access').set({ passwordHash: hashPoolPassword('open sesame') });
  };
  const create = (uid: string, password?: string) =>
    bracketEntry({ data: { poolId: POOL, name: 'E', ...(password === undefined ? {} : { password }) }, auth: auth(uid) } as never);

  it('refuses a newcomer with no password or a wrong one, and creates nothing', async () => {
    await seed();
    await expect(create(PLAYER)).rejects.toThrow();
    await expect(create(PLAYER, 'wrong')).rejects.toThrow();
    expect((await pool().collection('entries').get()).size).toBe(0);
    expect((await poolData()).participantIds).toEqual([OWNER]);
  });

  it('accepts the right password once, then the member needs none; the owner never does', async () => {
    await seed();
    await create(PLAYER, 'open sesame');
    await create(PLAYER);
    await create(OWNER);
    expect((await pool().collection('entries').get()).size).toBe(3);
  });

  it('a pool with no password is unchanged', async () => {
    await seed();
    await db.recursiveDelete(pool().collection('private').doc('access'));
    await create(PLAYER);
    expect((await pool().collection('entries').get()).size).toBe(1);
  });

  it('joinBracketPool counts a person once and refuses a pool of another type', async () => {
    await seed();
    const join = () => bracketJoin({ data: { poolId: POOL, password: 'open sesame' }, auth: auth(PLAYER) } as never);
    await join(); await join();
    expect((await poolData()).participantCount).toBe(2);
    await seed({ type: 'NFL_PICKEM' });
    await expect(join()).rejects.toThrow(/not a bracket pool/);
    expect((await poolData()).participantIds).toEqual([OWNER]);
  });
});

describe('a survivor rebuy is for a real week', () => {
  const game = (week: number, hoursFromNow: number) => db.collection('nfl_games').doc(`g${week}`)
    .set({ season: 2026, seasonType: 2, week, startTime: Date.now() + hoursFromNow * 3_600_000 });
  const seed = async (eliminatedWeek: number) => {
    await pool().set({ type: 'NFL_SURVIVOR', name: 'S', ownerId: OWNER, status: 'OPEN', season: 2026, participantIds: [PLAYER],
      settings: { entryFee: 10, rebuyCost: 10, maxRebuys: 3, rebuyDeadlineWeek: 4 } });
    await pool().collection('members').doc(PLAYER).set({ uid: PLAYER, paidStatus: 'UNPAID' });
    await pool().collection('entries').doc(PLAYER).set({ ownerUid: PLAYER, status: 'ELIMINATED', eliminatedWeek, strikesUsed: 1, strikeWeeks: [eliminatedWeek], rebuysUsed: 0, usedTeams: [], picks: {} });
  };
  const rebuy = (week: number) => executeSurvivorRebuyInternal(db, { actorUid: PLAYER, subjectUid: PLAYER }, { poolId: POOL, week });
  const entry = async () => (await pool().collection('entries').doc(PLAYER).get()).data()!;

  it('sending an old week does not get past the deadline', async () => {
    await seed(3); await game(5, -24);
    await expect(rebuy(3)).rejects.toThrow(/PAST_DEADLINE/);
    expect((await entry()).status).toBe('ELIMINATED');
  });

  it('sending a later week does not buy strike-free weeks', async () => {
    await seed(1); await game(1, -24); await game(2, 48);
    await expect(rebuy(4)).rejects.toThrow(/WRONG_WEEK/);
    await expect(rebuy(0.5 as number)).rejects.toThrow(/WRONG_WEEK/);
    await rebuy(2);
    expect(await entry()).toMatchObject({ status: 'ALIVE', lastRebuyWeek: 2 });
  });
});

describe('money and bans', () => {
  it('checking a coupon does not use it up', async () => {
    await pool().set({ type: 'SQUARES', name: 'P', ownerId: OWNER });
    await db.collection('coupons').doc('c').set({ code: 'SAVE10', isActive: true, usesCount: 0, maxUses: 1, discountType: 'PERCENT', discountValue: 10, usageLog: [] });
    const redeem = (uid: string) => coupon({ data: { couponCode: 'SAVE10', poolId: POOL }, auth: auth(uid) } as never);
    await redeem(OWNER); await redeem(OWNER);
    expect((await db.collection('coupons').doc('c').get()).data()).toMatchObject({ usesCount: 0, usageLog: [] });
    await expect(redeem(PLAYER)).rejects.toThrow(/owner/);
  });

  // A credit is only spent on the $0 path, so the format is priced at $0 here.
  it('one free-pool credit opens one pool, even when two checkouts race', async () => {
    await db.collection('settings').doc('billing_config').set(JSON.parse(JSON.stringify(BillingConfigSchema.parse({
      freePlayerThreshold: 10, gracePeriodDays: 7, trialDays: 14,
      pricing: { season: [{ min: 11, max: 9999, price: 0 }], bracket: [{ min: 11, max: 9999, price: 19 }], squares: [{ min: 11, max: 9999, price: 9 }], props: [{ min: 11, max: 9999, price: 9 }] },
      formatTierMap: DEFAULT_FORMAT_TIER_MAP,
      features: { aiCommissioner: { isPremium: true, addonPrice: 19 }, whatIfSimulator: { isPremium: true, addonPrice: 9 }, customBranding: { isPremium: true, addonPrice: 29 } },
    }))));
    await db.collection('users').doc(OWNER).set({ role: 'MEMBER', freePoolsAvailable: 1 });
    const ids = ['r1', 'r2', 'r3'];
    for (const id of ids) await db.collection('pools').doc(id).set({ name: id, type: 'NFL_PICKEM', ownerId: OWNER, billing: { status: 'trial', tier: 'standard_tier', trialEndsAt: Date.now() + 864e5 } });
    const NONE = { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false };
    const results = await Promise.allSettled(ids.map((poolId) => checkout({
      data: { poolId, poolName: 'x', poolType: 'NFL_PICKEM', estimatedPlayers: 40, addons: NONE, usedCredit: true }, auth: auth(OWNER),
    } as never)));
    await db.collection('settings').doc('billing_config').delete();
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await db.collection('users').doc(OWNER).get()).data()!.freePoolsAvailable).toBe(0);
    const active = (await Promise.all(ids.map((id) => db.collection('pools').doc(id).get()))).filter((d) => d.data()!.billing.status === 'active');
    expect(active).toHaveLength(1);
  });

  it('a banned account is refused by the wrapper, but can still refresh its own claims', async () => {
    await db.collection('users').doc(PLAYER).set({ role: 'BANNED' });
    await pool().set({ type: 'BRACKET', status: 'OPEN', name: 'B', lockAt: 0, managerUid: OWNER, settings: { maxEntriesPerUser: -1, maxEntriesTotal: -1 } });
    await expect(bracketEntry({ data: { poolId: POOL, name: 'E' }, auth: auth(PLAYER) } as never)).rejects.toThrow(/banned/);
    await claims({ data: {}, auth: auth(PLAYER) } as never).catch((e: Error) => expect(e.message).not.toMatch(/banned/));
  });
});
