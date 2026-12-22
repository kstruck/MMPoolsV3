import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { joinWaitlist, onSquareReleased, onPoolDeleted, MAX_WAITLIST } from '../../waitlist';
import { waitlistEntryId } from '../../lib/waitlistEntries';
import { QUOTA_COLLECTION } from '../../lib/callerQuota';
import { onPoolParticipantChange } from '../../billing';
import { syncParticipantIndices } from '../../participant';
import { creditReferralOnPayment } from '../../referral';
import { onPoolRosterFieldsChange } from '../../rosterAggregate';
import { onPoolLocked } from '../../statsTrigger';
import { onGameComplete } from '../../postGameEmail';
// @ts-expect-error a plain script, without types
import { migrate, reverse, entryId, planPool, MAX_ENTRIES } from '../../../scripts/backfillWaitlistPrivate.mjs';

/** PLAN-WAITLIST-PRIVACY: names and emails stay off the public pool document. */
const test = ftest();
const db = admin.firestore();
const join = test.wrap(joinWaitlist);
const POOL = 'pool';
const ref = db.collection('pools').doc(POOL);
const list = ref.collection('waitlist');
const person = (n: string | number, timestamp = 1) => ({ name: `N${n}`, email: `p${n}@example.com`, timestamp, userId: null });
const squares = (owners: Record<number, string>) => Array.from({ length: 100 }, (_, id) => ({ id, owner: owners[id] ?? null }));
const grid = (owners: Record<number, string>, extra = {}) => ({ type: 'SQUARES', name: 'P', squares: squares(owners), ...extra });
const add = (n: string | number, timestamp = 1) => list.doc(waitlistEntryId(person(n).email)).set(person(n, timestamp));
const call = (email: string) => join({ data: { poolId: POOL, name: 'Al', email }, rawRequest: { ip: '1.1.1.1' } } as never);
const mailTo = async () => (await db.collection('mail').get()).docs.map((d) => d.data().to).sort();
const snap = (data: object) => test.firestore.makeDocumentSnapshot(data, `pools/${POOL}`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fire = (trigger: any, before: object, after: object, event = {}) =>
  test.wrap(trigger)({ data: test.makeChange(snap(before), snap(after)), params: { poolId: POOL }, id: 'e1', time: new Date().toISOString(), ...event } as never);

beforeEach(async () => {
  for (const col of ['pools', 'users', 'mail', QUOTA_COLLECTION]) await db.recursiveDelete(db.collection(col));
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => test.cleanup());

describe('joinWaitlist', () => {
  it('writes one private entry and leaves the public document alone', async () => {
    await ref.set(grid({}));
    await call('Al@Example.com');
    expect((await ref.get()).data()).toEqual(grid({}));
    const docs = (await list.get()).docs;
    expect(docs.map((d) => d.id)).toEqual([waitlistEntryId('al@example.com')]);
    expect(docs[0].data()).toMatchObject({ name: 'Al', email: 'Al@Example.com', userId: null });
  });

  it('finds a duplicate in the private place and in the old array', async () => {
    await ref.set(grid({}, { waitlist: [person(1)] }));
    await add(2);
    await expect(call('P1@example.com')).rejects.toThrow(/already on the waitlist/);
    await expect(call('P2@example.com')).rejects.toThrow(/already on the waitlist/);
  });

  it('counts both places toward the limit, and a person in both only once', async () => {
    await ref.set(grid({}, { waitlist: Array.from({ length: MAX_WAITLIST - 1 }, (_, i) => person(i)) }));
    await add(0);
    await call('last@example.com');
    await expect(call('late@example.com')).rejects.toThrow(/full/);
  });
});

describe('onSquareReleased', () => {
  const before = grid({ 3: 'Al', 4: 'Bo' });
  const after = grid({ 4: 'Bo' }, { waitlist: [person(1), person(2)] });

  it('mails both places, once for each person, also when the event runs twice', async () => {
    await ref.set(after);
    await add(2); await add(3);
    await fire(onSquareReleased, before, after);
    await fire(onSquareReleased, before, after);
    expect(await mailTo()).toEqual(['p1@example.com', 'p2@example.com', 'p3@example.com']);
    const audit = (await ref.collection('audit').get()).docs.map((d) => d.data());
    expect(audit[0]).toMatchObject({ type: 'NOTIFICATION_SENT', payload: { waitlistCount: 3, releasedCount: 1 } });
    expect(JSON.stringify(audit)).not.toContain('@');
    await fire(onSquareReleased, before, after, { id: 'e2' });
    expect(await mailTo()).toHaveLength(6);
  });

  it('fails, so that it runs again, when an email was not queued; the others go out', async () => {
    await ref.set(after);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const real = db.collection.bind(db);
    let failed = false;
    vi.spyOn(db, 'collection').mockImplementation((name) => {
      if (name === 'mail' && !failed) { failed = true; throw new Error('unavailable'); }
      return real(name);
    });
    await expect(fire(onSquareReleased, before, after)).rejects.toThrow(/1 of 2/);
    expect(await mailTo()).toHaveLength(1);
    await fire(onSquareReleased, before, after);
    expect(await mailTo()).toEqual(['p1@example.com', 'p2@example.com']);
  });

  it('stops trying when the release is old', async () => {
    await ref.set(after);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await fire(onSquareReleased, before, after, { time: new Date(Date.now() - 2 * 3600e3).toISOString() });
    expect(await mailTo()).toEqual([]);
  });

  it('deletes the details of a free square, and not of one that was claimed again', async () => {
    const was = grid({ 3: 'Al', 5: 'Cy' });
    await ref.set(grid({ 5: 'New owner' }));
    for (const id of ['3', '5']) await ref.collection('squarePrivate').doc(id).set({ email: 'x@example.com' });
    await fire(onSquareReleased, was, grid({}));
    expect((await ref.collection('squarePrivate').get()).docs.map((d) => d.id)).toEqual(['5']);
  });
});

describe('onPoolDeleted', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const deleted = () => (test.wrap(onPoolDeleted) as any)({ data: snap(grid({})), params: { poolId: POOL } });
  const seed = async () => { await add(1); await ref.collection('squarePrivate').doc('3').set({ email: 'x@example.com' }); await ref.collection('audit').doc('a').set({ a: 1 }); };
  const left = async () => (await ref.listCollections()).map((c) => c.id).sort();

  it('removes the waitlist and the player details, and nothing else', async () => {
    await seed();
    await deleted();
    expect(await left()).toEqual(['audit']);
  });

  it('does nothing when the pool is back', async () => {
    await seed(); await ref.set(grid({}));
    await deleted();
    expect(await left()).toEqual(['audit', 'squarePrivate', 'waitlist']);
  });
});

describe('the migration', () => {
  const quiet = { log: () => undefined };

  it('uses the same id as the server', () => {
    expect(entryId(' Al@Example.com ')).toBe(waitlistEntryId('al@example.com'));
  });

  it('writes nothing in a dry run, and prints no name or email', async () => {
    const pool = grid({}, { waitlist: [person(1), person(2)] });
    await ref.set(pool);
    const lines: string[] = [];
    expect(await migrate(db, { log: (l: string) => lines.push(l) })).toMatchObject({ pools: 1, people: 2, moved: 2, merged: 0 });
    expect((await ref.get()).data()).toEqual(pool);
    expect((await list.get()).size).toBe(0);
    expect(lines.join()).toContain(POOL);
    expect(lines.join()).not.toMatch(/@|N1/);
  });

  it('moves everybody, keeps the earlier time, removes only the old field, and is then done', async () => {
    await ref.set(grid({ 1: 'Al' }, { waitlist: [person(1, 5), person(2, 5), { ...person(1, 3), email: 'P1@example.com ' }] }));
    await add(2, 9);
    await db.collection('pools').doc('other').set({ name: 'no list' });
    expect(await migrate(db, { commit: true, ...quiet })).toEqual({ pools: 1, people: 3, moved: 1, merged: 2, skippedPools: 0, skippedPeople: 0 });
    expect((await ref.get()).data()).toEqual(grid({ 1: 'Al' }));
    expect((await list.get()).docs.map((d) => [d.data().email, d.data().timestamp]).sort()).toEqual([['p1@example.com', 3], ['p2@example.com', 5]]);
    expect(await migrate(db, { commit: true, ...quiet })).toMatchObject({ pools: 0 });
  });

  it('leaves a pool it cannot move complete, and reports it', async () => {
    const pool = grid({}, { waitlist: [person(1), { name: 'no email' }] });
    await ref.set(pool);
    expect(await migrate(db, { commit: true, ...quiet })).toMatchObject({ moved: 0, skippedPools: 1, skippedPeople: 2 });
    expect((await ref.get()).data()).toEqual(pool);
    expect(planPool(Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => person(i)), new Map()).skip).toMatch(/more than/);
    expect(planPool('text', new Map()).skip).toMatch(/not a list/);
  });

  it('can be undone', async () => {
    await ref.set(grid({}, { waitlist: [person(1)] }));
    await add(2);
    expect(await reverse(db, quiet)).toEqual({ pools: 1, people: 1 });
    expect((await list.get()).size).toBe(1);
    await reverse(db, { commit: true, ...quiet });
    expect((await ref.get()).data()!.waitlist).toEqual([person(1), person(2)]);
    expect((await list.get()).size).toBe(0);
  });

  it('wakes the pool triggers without an email and without a new value', async () => {
    const after = grid({ 1: 'Al' }, { participantIds: ['al'], ownerId: 'boss', status: 'LOCKED', isLocked: true, billing: { status: 'free' }, scores: { gameStatus: 'post' } });
    (after.squares[1] as Record<string, unknown>).reservedByUid = 'al';
    const before = { ...after, waitlist: [person(1)] };
    await ref.set(after);
    await add(1);
    const triggers = [onPoolParticipantChange, syncParticipantIndices, creditReferralOnPayment, onPoolRosterFieldsChange, onPoolLocked, onSquareReleased, onGameComplete];
    // Every write already re-stamps these two times (participant.ts).
    const dump = async () => {
      const out: Record<string, unknown> = {};
      const walk = async (cols: admin.firestore.CollectionReference[]) => {
        for (const c of cols) for (const d of await c.listDocuments()) {
          const { lastActiveAt, joinedAt, ...rest } = (await d.get()).data() ?? {}; // eslint-disable-line @typescript-eslint/no-unused-vars
          out[d.path] = rest;
          await walk(await d.listCollections());
        }
      };
      await walk(['pools', 'users', 'mail', 'referrals'].map((c) => db.collection(c)));
      return out;
    };
    await fire(syncParticipantIndices, before, after); // the index that production already has
    const was = await dump();
    for (const t of triggers) await fire(t, before, after);
    expect(await dump()).toEqual(was);
  });
});
