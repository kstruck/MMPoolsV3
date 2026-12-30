import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { joinNFLPool, joinNFLPoolInternal } from '../../nflPools';

/**
 * PLAN-NFL-JOIN-TYPE-GUARD — the NFL join refuses a pool that is not an NFL
 * season pool, through the REAL callable.
 *
 * Before the guard `joinNFLPoolInternal` never read `type`: a signed-in caller
 * holding the id of a Squares, Bracket, Props or Playoff pool was written into
 * its `participantIds`, given a Member Record with `feeOwed` stamped from the
 * pool's entry fee, counted in `entryCount`, and mirrored onto their profile.
 * The invitation page stopped offering that in PR #927; this pins the server.
 *
 * Every refusal is checked for what it must NOT write, because the fault was
 * the writes, not the return value.
 */
const test = ftest();
const db = admin.firestore();
const wJoin = test.wrap(joinNFLPool);

const OWNER = 'jtg-owner';
const JOINER = 'jtg-joiner';
const SEATED = 'jtg-seated'; // already in participantIds of the Bracket pool

const REFUSED: Array<{ id: string; type?: string }> = [
  { id: 'jtg-squares', type: 'SQUARES' },
  { id: 'jtg-bracket', type: 'BRACKET' },
  { id: 'jtg-props', type: 'PROPS' },
  { id: 'jtg-playoffs', type: 'NFL_PLAYOFFS' },
  { id: 'jtg-typeless' }, // no `type` field at all
  { id: 'jtg-unknown', type: 'NFL_SOMETHING_NEW' },
];
const ALLOWED = [
  { id: 'jtg-pickem', type: 'NFL_PICKEM' },
  { id: 'jtg-survivor', type: 'NFL_SURVIVOR' },
  { id: 'jtg-margin', type: 'NFL_MARGIN' },
];

const poolDoc = (id: string, type: string | undefined, participantIds: string[]) => ({
  id, name: `Pool ${id}`, ownerId: OWNER, createdByUid: OWNER,
  ...(type === undefined ? {} : { type }),
  status: 'OPEN', season: 'jtg-season', seasonType: 2,
  participantIds,
  settings: { entryFee: 25 },
});

const FLIP = 'jtg-flip'; // reads as NFL before the transaction, is a Bracket pool inside it

const auth = (uid: string) => ({ uid, token: { name: uid } });

beforeAll(async () => {
  for (const uid of [OWNER, JOINER, SEATED]) {
    await db.collection('users').doc(uid).set({ name: uid, role: 'PARTICIPANT', email: `${uid}@example.com` });
  }
  for (const p of REFUSED) {
    await db.collection('pools').doc(p.id).set(poolDoc(p.id, p.type, p.id === 'jtg-bracket' ? [OWNER, SEATED] : [OWNER]));
  }
  for (const p of ALLOWED) {
    await db.collection('pools').doc(p.id).set(poolDoc(p.id, p.type, [OWNER]));
  }
  await db.collection('pools').doc(FLIP).set(poolDoc(FLIP, 'BRACKET', [OWNER]));
}, 60000);

afterAll(async () => {
  for (const p of [...REFUSED, ...ALLOWED, { id: FLIP }]) {
    await db.recursiveDelete(db.collection('pools').doc(p.id)).catch(() => undefined);
  }
  for (const uid of [OWNER, JOINER, SEATED]) {
    await db.recursiveDelete(db.collection('users').doc(uid)).catch(() => undefined);
  }
  await test.cleanup();
});

describe('joinNFLPool refuses a pool that is not an NFL season pool (emulator)', () => {
  for (const p of REFUSED) {
    it(`refuses ${p.type ?? 'a pool with no type'} and writes nothing`, async () => {
      const ref = db.collection('pools').doc(p.id);
      const before = (await ref.get()).data();

      await expect(wJoin({ data: { poolId: p.id }, auth: auth(JOINER) } as never))
        .rejects.toMatchObject({ code: 'failed-precondition', message: expect.stringContaining('NOT_AN_NFL_POOL') });

      // The pool document is exactly what it was: no roster slot, no entryCount.
      expect((await ref.get()).data()).toEqual(before);
      // No Member Record for anyone — so no `feeOwed` was stamped.
      expect((await ref.collection('members').get()).size).toBe(0);
      // No participation mirror on the caller's profile.
      expect((await db.collection('users').doc(JOINER).collection('participations').doc(p.id).get()).exists).toBe(false);
    }, 60000);
  }

  it('refuses a caller who is ALREADY in participantIds of a Bracket pool, and makes no Member Record', async () => {
    // The "already a participant" branch creates a Member Record too
    // (backfill-on-touch), so the guard has to run before it.
    const ref = db.collection('pools').doc('jtg-bracket');
    const before = (await ref.get()).data();

    await expect(wJoin({ data: { poolId: 'jtg-bracket' }, auth: auth(SEATED) } as never))
      .rejects.toMatchObject({ code: 'failed-precondition', message: expect.stringContaining('NOT_AN_NFL_POOL') });

    expect((await ref.get()).data()).toEqual(before);
    expect((await ref.collection('members').doc(SEATED).get()).exists).toBe(false);
  }, 60000);

  it('the check INSIDE the transaction decides: an NFL type on the first read does not carry a Bracket pool through', async () => {
    // Every refusal above is stopped by the first check, before the transaction
    // starts, so they would stay green with the second check deleted (Greptile on
    // PR #947). This drives `joinNFLPoolInternal` with a db whose plain
    // `pools/{id}.get()` answers "NFL_PICKEM" while the transaction reads the
    // real document, a Bracket pool: the shape of a type that changed between
    // the two reads. Only the in-transaction check can refuse it.
    const realPools = db.collection('pools');
    const staleDb = Object.create(db) as admin.firestore.Firestore;
    staleDb.runTransaction = db.runTransaction.bind(db) as typeof db.runTransaction;
    staleDb.collection = ((name: string) => {
      if (name !== 'pools') return db.collection(name);
      const pools = Object.create(realPools) as typeof realPools;
      pools.doc = ((id: string) => {
        const ref = realPools.doc(id);
        if (id !== FLIP) return ref;
        ref.get = (async () => {
          const real = await realPools.doc(id).get();
          return { exists: true, id, ref, data: () => ({ ...real.data(), type: 'NFL_PICKEM' }) };
        }) as unknown as typeof ref.get;
        return ref;
      }) as typeof realPools.doc;
      return pools;
    }) as typeof db.collection;

    const ref = db.collection('pools').doc(FLIP);
    const before = (await ref.get()).data();
    expect(before!.type).toBe('BRACKET');

    await expect(joinNFLPoolInternal(staleDb, { subjectUid: JOINER, subjectName: JOINER }, FLIP))
      .rejects.toMatchObject({ code: 'failed-precondition', message: expect.stringContaining('NOT_AN_NFL_POOL') });

    expect((await ref.get()).data()).toEqual(before);
    expect((await ref.collection('members').get()).size).toBe(0);
    expect((await db.collection('users').doc(JOINER).collection('participations').doc(FLIP).get()).exists).toBe(false);
  }, 60000);

  for (const p of ALLOWED) {
    it(`still joins ${p.type}`, async () => {
      await wJoin({ data: { poolId: p.id }, auth: auth(JOINER) } as never);

      const ref = db.collection('pools').doc(p.id);
      expect((await ref.get()).data()!.participantIds).toContain(JOINER);
      const m = (await ref.collection('members').doc(JOINER).get()).data()!;
      expect(m.role).toBe('PARTICIPANT');
      expect((await db.collection('users').doc(JOINER).collection('participations').doc(p.id).get()).exists).toBe(true);
    }, 60000);
  }
});
