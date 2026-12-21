import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { joinWaitlist, onSquareReleased, onPoolDeleted, MAX_WAITLIST } from '../../waitlist';
import { onPoolParticipantChange } from '../../billing';
import { syncParticipantIndices } from '../../participant';
import { creditReferralOnPayment } from '../../referral';
import { onPoolRosterFieldsChange } from '../../rosterAggregate';
import { onPoolLocked } from '../../statsTrigger';
import { onGameComplete } from '../../postGameEmail';
import { WAITLIST, waitlistEntryId } from '../../lib/waitlistStore';
import { QUOTA_COLLECTION } from '../../lib/callerQuota';
// @ts-expect-error — .mjs has no declaration file; typed via RunMigration below.
import { run as runMigrationRaw } from '../../../scripts/backfillWaitlistPrivate.mjs';

type Totals = { pools: number; entries: number; moved: number; merged: number; skipped: number; skippedEntries: number; reversedPools: number; reversedEntries: number };
type RunMigration = (db: admin.firestore.Firestore, opts: { commit?: boolean; reverse?: boolean; log?: (s: string) => void }) => Promise<Totals>;
const runMigration = runMigrationRaw as RunMigration;

/**
 * PLAN-WAITLIST-PRIVACY §6, "Tests in PR 1": the join, the release mail, the
 * pool-delete trigger, the migration script, and every pool trigger (sweep S2)
 * under a write that only removes `waitlist`.
 */
const test = ftest();
const db = admin.firestore();
const wJoin = test.wrap(joinWaitlist);
const wReleased = test.wrap(onSquareReleased) as (event: unknown) => Promise<unknown>;
const wDeleted = test.wrap(onPoolDeleted) as (event: unknown) => Promise<unknown>;

const POOL = 'wl-pool', OWNER = 'owner';
const poolRef = () => db.collection('pools').doc(POOL);
type StoredEntry = { id: string; name?: string; email: string; timestamp: number; userId?: string | null };
const privateEntries = async (): Promise<StoredEntry[]> =>
  (await poolRef().collection(WAITLIST).get()).docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoredEntry, 'id'>) }));
const mailTo = async () => (await db.collection('mail').get()).docs.map((d) => d.data().to as string).sort();
const settle = () => new Promise((r) => setTimeout(r, 300));

let ip = 0;
const join = (email: string, name = 'Al') =>
  wJoin({ data: { poolId: POOL, name, email }, rawRequest: { ip: `10.0.${Math.floor(++ip / 200)}.${ip % 200}` } } as never);

const squares = (owned: number) =>
  Array.from({ length: 100 }, (_, i) => ({ id: i, owner: i < owned ? `P${i}` : null }));
const snap = (data: Record<string, unknown>) => test.firestore.makeDocumentSnapshot(data, `pools/${POOL}`);
const release = (before: Record<string, unknown>, after: Record<string, unknown>, id = 'evt-1') =>
  wReleased({ data: test.makeChange(snap(before), snap(after)), params: { poolId: POOL }, id });

beforeEach(async () => {
  for (const col of ['pools', 'users', 'mail', 'participant_index', 'notifications', QUOTA_COLLECTION]) {
    const s = await db.collection(col).get();
    await Promise.all(s.docs.map((d) => db.recursiveDelete(d.ref)));
  }
});
afterAll(() => test.cleanup());

describe('joinWaitlist writes one private document and never the pool', () => {
  it('stores the entry under the email hash, and the pool document is not written', async () => {
    const updatedAt = admin.firestore.Timestamp.fromMillis(1_000);
    await poolRef().set({ type: 'SQUARES', name: 'P', updatedAt });
    await join(' Al@Example.com ');
    const entries = await privateEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe(waitlistEntryId('al@example.com'));
    expect(entries[0]).toMatchObject({ name: 'Al', email: 'Al@Example.com', userId: null });
    const pool = (await poolRef().get()).data()!;
    expect(pool).not.toHaveProperty('waitlist');
    expect(pool.updatedAt.toMillis()).toBe(1_000);
  });

  it('refuses a duplicate in either place, whatever the case', async () => {
    await poolRef().set({ type: 'SQUARES', name: 'P', waitlist: [{ name: 'Old', email: 'old@example.com', timestamp: 1 }] });
    await join('new@example.com');
    await expect(join('NEW@example.com')).rejects.toThrow(/already on the waitlist/);
    await expect(join('Old@Example.com')).rejects.toThrow(/already on the waitlist/);
    expect(await privateEntries()).toHaveLength(1);
  });

  it('counts both places toward the limit', async () => {
    const half = MAX_WAITLIST / 2;
    await poolRef().set({
      type: 'SQUARES', name: 'P',
      waitlist: Array.from({ length: half }, (_, i) => ({ name: 'L', email: `legacy${i}@x.co`, timestamp: i })),
    });
    for (let i = 0; i < half; i++) await join(`new${i}@x.co`);
    await expect(join('late@x.co')).rejects.toThrow(/full/);
    expect(await privateEntries()).toHaveLength(half);
  });
});

describe('onSquareReleased mails the waitlist from both places, once', () => {
  const before = { type: 'SQUARES', name: 'P', squares: squares(2) };
  const after = { type: 'SQUARES', name: 'P', squares: squares(1) };

  async function seed() {
    await poolRef().set(after);
    const col = poolRef().collection(WAITLIST);
    await col.doc(waitlistEntryId('priv@example.com')).set({ name: 'Priv', email: 'priv@example.com', timestamp: 5 });
    await col.doc(waitlistEntryId('both@example.com')).set({ name: 'Both', email: 'both@example.com', timestamp: 9 });
  }
  const legacy = [{ name: 'Legacy', email: 'legacy@example.com', timestamp: 1 }, { name: 'B', email: 'BOTH@example.com', timestamp: 2 }];

  it('sends one email to each address, also when the event runs twice', async () => {
    await seed();
    await release({ ...before, waitlist: legacy }, { ...after, waitlist: legacy });
    expect(await mailTo()).toEqual(['BOTH@example.com', 'legacy@example.com', 'priv@example.com']);
    // A retry of the SAME event: the send-once keys stop every second copy.
    await release({ ...before, waitlist: legacy }, { ...after, waitlist: legacy });
    expect(await mailTo()).toHaveLength(3);
    // A NEW release is news again.
    await release({ ...before, waitlist: legacy }, { ...after, waitlist: legacy }, 'evt-2');
    expect(await mailTo()).toHaveLength(6);
  });

  it('sends nothing when no square was released', async () => {
    await seed();
    await release(after, { ...after, name: 'Renamed' });
    expect(await mailTo()).toEqual([]);
  });
});

describe('onPoolDeleted (D3 = A)', () => {
  it('deletes the waitlist and squarePrivate, and nothing else', async () => {
    await poolRef().set({ type: 'SQUARES', name: 'P' });
    // 301 waitlist documents: more than one page of deletes (DELETE_PAGE = 300).
    const batch = db.batch();
    for (let i = 0; i < 301; i++) batch.set(poolRef().collection(WAITLIST).doc(`w${i}`), { email: `${i}@x.co` });
    for (let i = 0; i < 5; i++) batch.set(poolRef().collection('squarePrivate').doc(String(i)), { squareId: i, email: `${i}@x.co` });
    await batch.commit();
    await poolRef().collection('audit').doc('a').set({ message: 'kept' });
    await poolRef().delete();
    const event = { data: snap({ type: 'SQUARES' }), params: { poolId: POOL } };
    await wDeleted(event);
    await wDeleted(event); // a second run does no harm
    expect((await poolRef().collection(WAITLIST).get()).size).toBe(0);
    expect((await poolRef().collection('squarePrivate').get()).size).toBe(0);
    expect((await poolRef().collection('audit').get()).size).toBe(1);
  });
});

describe('backfillWaitlistPrivate.mjs against the emulator', () => {
  // Plan §5: the script never prints a name or an email. Every line is kept
  // and checked after each run.
  const printed: string[] = [];
  const quiet = (line: string) => { printed.push(line); };
  afterEach(() => {
    expect(printed.filter((l) => l.includes('@'))).toEqual([]);
    printed.length = 0;
  });
  const updatedAt = admin.firestore.Timestamp.fromMillis(42);

  async function seed() {
    await poolRef().set({
      type: 'SQUARES', name: 'P', updatedAt,
      waitlist: [
        { name: 'A', email: 'a@example.com', timestamp: 3 },
        { name: 'B', email: 'B@example.com', timestamp: 1 },
      ],
    });
    // B joined again after the functions deploy: in both places, later time.
    await poolRef().collection(WAITLIST).doc(waitlistEntryId('b@example.com')).set({ name: 'B', email: 'b@example.com', timestamp: 7, userId: null });
    await db.collection('pools').doc('no-field').set({ type: 'SQUARES', name: 'N' });
    await db.collection('pools').doc('bad-email').set({ type: 'SQUARES', waitlist: [{ name: 'X', email: 'not-an-email' }] });
    await db.collection('pools').doc('too-many').set({
      type: 'SQUARES', waitlist: Array.from({ length: 401 }, (_, i) => ({ name: 'T', email: `t${i}@x.co`, timestamp: i })),
    });
  }

  it('prints something (the no-address check below is not vacuous)', async () => {
    await seed();
    await runMigration(db, { log: quiet });
    expect(printed.some((l) => l.includes('WOULD MIGRATE pool wl-pool'))).toBe(true);
  });

  it('dry run writes nothing; commit moves, merges, skips and keeps updatedAt; a second run finds nothing', async () => {
    await seed();
    const dry = await runMigration(db, { log: quiet });
    expect(dry).toMatchObject({ pools: 3, entries: 404, moved: 1, merged: 1, skipped: 2, skippedEntries: 402 });
    expect((await poolRef().get()).data()!.waitlist).toHaveLength(2);

    const done = await runMigration(db, { commit: true, log: quiet });
    expect(done).toMatchObject({ moved: 1, merged: 1, skipped: 2 });
    const pool = (await poolRef().get()).data()!;
    expect(pool).not.toHaveProperty('waitlist');
    expect(pool.updatedAt.toMillis()).toBe(42);
    const byEmail = Object.fromEntries((await privateEntries()).map((e) => [e.email.toLowerCase(), e]));
    expect(Object.keys(byEmail).sort()).toEqual(['a@example.com', 'b@example.com']);
    expect(byEmail['b@example.com'].timestamp).toBe(1); // the earlier join kept
    expect((await db.collection('pools').doc('bad-email').get()).data()!.waitlist).toHaveLength(1);
    expect((await db.collection('pools').doc('too-many').get()).data()!.waitlist).toHaveLength(401);

    const again = await runMigration(db, { log: quiet });
    expect(again).toMatchObject({ moved: 0, merged: 0, pools: 2, skipped: 2 });
  });

  it('--reverse puts the entries back in the array and deletes the private documents', async () => {
    await seed();
    await runMigration(db, { commit: true, log: quiet });
    const back = await runMigration(db, { commit: true, reverse: true, log: quiet });
    expect(back).toMatchObject({ reversedPools: 1, reversedEntries: 2 });
    const pool = (await poolRef().get()).data()!;
    expect(pool.waitlist.map((e: { email: string }) => e.email.toLowerCase()).sort()).toEqual(['a@example.com', 'b@example.com']);
    expect(await privateEntries()).toHaveLength(0);
  });
});

describe('sweep S2: every pool trigger under a write that only removes `waitlist`', () => {
  // The migration writes each pool once. Each trigger must do nothing, or write
  // only the values that are there already, and send no email (plan §5).
  type Wrapped = (event: unknown) => Promise<unknown>;
  const triggers: Array<[string, Wrapped]> = [
    ['onPoolParticipantChange', test.wrap(onPoolParticipantChange) as Wrapped],
    ['syncParticipantIndices', test.wrap(syncParticipantIndices) as Wrapped],
    ['creditReferralOnPayment', test.wrap(creditReferralOnPayment) as Wrapped],
    ['onPoolRosterFieldsChange', test.wrap(onPoolRosterFieldsChange) as Wrapped],
    ['onPoolLocked', test.wrap(onPoolLocked) as Wrapped],
    ['onSquareReleased', test.wrap(onSquareReleased) as Wrapped],
    ['onGameComplete', test.wrap(onGameComplete) as Wrapped],
  ];

  const after: Record<string, unknown> = {
    type: 'SQUARES', name: 'Grid', ownerId: OWNER, managerUid: OWNER, status: 'OPEN', isLocked: false,
    squares: squares(3).map((s) => (s.owner ? { ...s, ownerUid: `uid-${s.id}`, isPaid: true } : s)),
    participantIds: [OWNER, 'uid-0', 'uid-1', 'uid-2'], entryCount: 3,
    billing: { status: 'free' }, scores: { current: null, q1: null, half: null, q3: null, final: null },
  };
  const before = { ...after, waitlist: [{ name: 'W', email: 'w@example.com', timestamp: 1 }] };

  async function dumpAll(): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    const walk = async (cols: admin.firestore.CollectionReference[]) => {
      for (const c of cols) {
        for (const d of (await c.get()).docs) {
          out[d.ref.path] = d.data();
          await walk(await d.ref.listCollections());
        }
      }
    };
    await walk(await db.listCollections());
    return out;
  }

  it('each trigger writes nothing new and mails nobody', async () => {
    await poolRef().set(after);
    await db.collection('users').doc(OWNER).set({ email: 'owner@example.com', name: 'Owner' });
    // Production pools have been through these triggers before: settle once.
    for (const [, run] of triggers) await run({ data: test.makeChange(snap(after), snap(after)), params: { poolId: POOL } });
    await settle();
    const settled = await dumpAll();

    for (const [name, run] of triggers) {
      await run({ data: test.makeChange(snap(before), snap(after)), params: { poolId: POOL }, id: `mig-${name}` });
      await settle();
      expect(await dumpAll(), name).toEqual(settled);
    }
    expect(await mailTo()).toEqual([]);
  });
});
