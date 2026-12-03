import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';

/**
 * SIDE HUSTLE (props) against the emulator (PLAN-SIDE-HUSTLE-READY).
 *
 * What it pins: a stand-alone pool is created with the server's question ids
 * and a lock time; a card is a full set of answers, bought by a signed-in
 * player, within the card limit even when two requests arrive together; cards
 * close at the lock time; the commissioner's card actions and the grading are
 * callables; scores are a full recompute; the repair is a dry run by default.
 */

import { createPool } from '../../poolOps';
import { autoLockPools } from '../../autoLock';
import {
  gradeProp,
  managePropCard,
  purchasePropCard,
  recomputePropScores,
  repairPropsPools,
  setPropTiebreakerResult,
  updatePropCard,
} from '../../propBets';

const test = ftest();
const db = admin.firestore();
const create = test.wrap(createPool);
const purchase = test.wrap(purchasePropCard);
const update = test.wrap(updatePropCard);
const manage = test.wrap(managePropCard);
const grade = test.wrap(gradeProp);
const setTiebreaker = test.wrap(setPropTiebreakerResult);
const repair = test.wrap(repairPropsPools);
const runAutoLock = () =>
  (autoLockPools as unknown as { run: (event: unknown) => Promise<unknown> }).run({ scheduleTime: new Date().toISOString() });

type Doc = Record<string, any>;

const HOUR = 3_600_000;
const OWNER = 'sh-owner';
const ANN = 'sh-ann';
const BOB = 'sh-bob';
const ADMIN = 'sh-admin';
const FAKE_ADMIN = 'sh-fake-admin';
const auth = (uid: string, name: string, extra: Doc = {}) => ({ uid, token: { name, email: `${uid}@example.com`, ...extra } });
const owner = auth(OWNER, 'Olivia Owner');
const ann = auth(ANN, 'Ann');
const bob = auth(BOB, 'Bob');
const superAdmin = auth(ADMIN, 'Admin', { role: 'SUPER_ADMIN' });
/** Claims the role in the token; `users/{uid}.role` does not agree. */
const fakeAdmin = auth(FAKE_ADMIN, 'Faker', { role: 'SUPER_ADMIN' });

const poolRef = (id: string) => db.collection('pools').doc(id);
const poolDoc = async (id: string): Promise<Doc> => (await poolRef(id).get()).data() as Doc;
const cardsOf = async (id: string): Promise<Doc[]> =>
  (await poolRef(id).collection('propCards').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const code = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); }
};
const message = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as { message?: string }).message ?? String(e); }
};

const QUESTIONS = [
  { text: 'Coin toss?', options: ['Heads', 'Tails'] },
  { text: 'First score?', options: ['TD', 'FG', 'Safety'], points: 3 },
];

const payload = (over: Doc = {}): Doc => ({
  type: 'PROPS', name: 'Side Hustle', isPublic: true,
  lockDate: Date.now() + 48 * HOUR,
  props: { cost: 5, maxCards: 2, questions: QUESTIONS },
  ...over,
});

async function createProps(over: Doc = {}): Promise<string> {
  const res = (await create({ data: payload(over), auth: owner } as never)) as Doc;
  return res.poolId ?? res.id;
}

/** The pool's question ids, in order. */
const qids = async (id: string): Promise<string[]> => (await poolDoc(id)).props.questions.map((q: Doc) => q.id);
/** A full card: the given option index for each question, in order. */
const answersFor = async (id: string, picks: number[]): Promise<Record<string, number>> =>
  Object.fromEntries((await qids(id)).map((q, i) => [q, picks[i]]));

const buy = async (poolId: string, who: Doc | undefined, picks: number[] = [0, 0], over: Doc = {}) =>
  purchase({ data: { poolId, answers: await answersFor(poolId, picks), tiebreakerVal: 44, ...over }, auth: who } as never) as Promise<Doc>;

/** Close the pool the way the clock does: move the lock time into the past. */
const passLockTime = (id: string) => poolRef(id).update({ lockDate: Date.now() - 1000 });

beforeEach(async () => {
  for (const col of ['pools', 'users', 'admin_audit', 'mail']) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => db.recursiveDelete(d.ref)));
  }
  await db.collection('users').doc(OWNER).set({ role: 'COMMISSIONER', email: 'sh-owner@example.com', name: 'Olivia Owner' });
  await db.collection('users').doc(ADMIN).set({ role: 'SUPER_ADMIN', email: 'sh-admin@example.com', name: 'Admin' });
  await db.collection('users').doc(FAKE_ADMIN).set({ role: 'USER', email: 'sh-fake@example.com', name: 'Faker' });
});

afterAll(() => test.cleanup());

describe('createPool for PROPS', () => {
  it('gives every question its own id and points, stores the lock time, and starts the card count at 0', async () => {
    const lockDate = Date.now() + 24 * HOUR;
    const id = await createProps({ lockDate, propCardCount: 99, propTiebreakerActual: 7 });
    const pool = await poolDoc(id);
    const [a, b] = pool.props.questions;
    expect(a.id).toMatch(/^q_[A-Za-z0-9_-]{12}$/);
    expect(b.id).toMatch(/^q_[A-Za-z0-9_-]{12}$/);
    expect(a.id).not.toBe(b.id);
    expect([a.points, b.points]).toEqual([1, 3]);
    expect(pool.lockDate).toBe(lockDate);
    expect(pool.isLocked).toBe(false);
    expect(pool.propCardCount).toBe(0);
    expect(pool).not.toHaveProperty('propTiebreakerActual');
    expect(pool.props.enabled).toBe(true);
  });

  it('keeps a usable client id, replaces a repeated one, and drops a grade sent at create', async () => {
    const id = await createProps({
      props: {
        cost: 5, maxCards: 1,
        questions: [
          { id: 'mine', text: 'A?', options: ['1', '2'], correctOption: 1 },
          { id: 'mine', text: 'B?', options: ['1', '2'] },
        ],
      },
    });
    const [a, b] = (await poolDoc(id)).props.questions;
    expect(a.id).toBe('mine');
    expect(b.id).not.toBe('mine');
    expect(a).not.toHaveProperty('correctOption');
  });

  it('refuses a pool with no lock time, and one whose lock time is not in the future', async () => {
    const { lockDate: _none, ...noLock } = payload();
    expect(await code(create({ data: noLock, auth: owner } as never))).toBe('invalid-argument');
    expect(await code(create({ data: payload({ lockDate: Date.now() - HOUR }), auth: owner } as never))).toBe('invalid-argument');
  });

  it('refuses a question with one answer, a blank answer, or the same answer twice', async () => {
    const withOptions = (options: string[]) =>
      code(create({ data: payload({ props: { cost: 5, maxCards: 1, questions: [{ text: 'Q?', options }] } }), auth: owner } as never));
    expect(await withOptions(['Only'])).toBe('invalid-argument');
    expect(await withOptions(['Yes', ' '])).toBe('invalid-argument');
    expect(await withOptions(['Yes', 'yes'])).toBe('invalid-argument');
    expect(await withOptions(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('ok');
  });

  it('a pool of another type cannot be created with a card count or a tiebreaker result', async () => {
    const res = (await create({
      data: { type: 'SQUARES', name: 'Grid', costPerSquare: 5, propCardCount: 4, propTiebreakerActual: 3 },
      auth: owner,
    } as never)) as Doc;
    const pool = await poolDoc(res.poolId ?? res.id);
    expect(pool).not.toHaveProperty('propCardCount');
    expect(pool).not.toHaveProperty('propTiebreakerActual');
  });
});

describe('purchasePropCard', () => {
  it('stores a full card under the question ids, with no email, and counts it on the pool', async () => {
    const id = await createProps();
    const res = await buy(id, ann, [1, 2]);
    expect(res.cardCount).toBe(1);
    const [card] = await cardsOf(id);
    expect(card.userId).toBe(ANN);
    expect(card.answers).toEqual(await answersFor(id, [1, 2]));
    expect(card.score).toBe(0);
    expect(card.tiebreakerVal).toBe(44);
    expect(card).not.toHaveProperty('email');
    expect(card).not.toHaveProperty('userEmail');
    const pool = await poolDoc(id);
    expect(pool.propCardCount).toBe(1);
    expect(pool.entryCount).toBe(1);
  });

  it('needs a signed-in player: a name and an email are not an account', async () => {
    const id = await createProps();
    expect(await code(buy(id, undefined, [0, 0], { userName: 'Walk-in', email: 'guest@example.com' }))).toBe('unauthenticated');
    expect(await cardsOf(id)).toHaveLength(0);
  });

  it('a tiebreaker of 0 is stored as 0, and a blank one is not stored as 0', async () => {
    const id = await createProps();
    await buy(id, ann, [0, 0], { tiebreakerVal: 0 });
    await buy(id, bob, [0, 0], { tiebreakerVal: '' });
    const cards = await cardsOf(id);
    expect(cards.find((c) => c.userId === ANN)?.tiebreakerVal).toBe(0);
    expect(cards.find((c) => c.userId === BOB)).not.toHaveProperty('tiebreakerVal');
  });

  it('refuses a card that does not answer every question with one of its options', async () => {
    const id = await createProps();
    const [q1, q2] = await qids(id);
    const send = (answers: Doc) => code(purchase({ data: { poolId: id, answers }, auth: ann } as never));
    expect(await send({ [q1]: 0 })).toBe('invalid-argument'); // one missing
    expect(await send({ [q1]: 0, [q2]: 3 })).toBe('invalid-argument'); // out of range (3 options: 0..2)
    expect(await send({ [q1]: 2, [q2]: 0 })).toBe('invalid-argument'); // out of range (2 options: 0..1)
    expect(await send({ [q1]: 0, [q2]: 0, extra: 0 })).toBe('invalid-argument'); // not a question
    expect(await send({ undefined: 0 })).toBe('invalid-argument'); // the old wizard's one key
    expect(await cardsOf(id)).toHaveLength(0);
    expect((await poolDoc(id)).propCardCount).toBe(0);
  });

  it('holds the per-player card limit, also when two purchases arrive together', async () => {
    const id = await createProps({ props: { cost: 5, maxCards: 1, questions: QUESTIONS } });
    const results = await Promise.all([code(buy(id, ann)), code(buy(id, ann)), code(buy(id, ann))]);
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r === 'resource-exhausted')).toHaveLength(2);
    expect(await cardsOf(id)).toHaveLength(1);
    expect((await poolDoc(id)).propCardCount).toBe(1);
    // Another player still has their own limit.
    expect(await code(buy(id, bob))).toBe('ok');
  });

  it('closes at the lock time, and when the commissioner locks', async () => {
    const id = await createProps();
    await passLockTime(id);
    expect((await poolDoc(id)).isLocked).toBe(false);
    expect(await code(buy(id, ann))).toBe('failed-precondition');

    const other = await createProps();
    await poolRef(other).update({ isLocked: true });
    expect(await code(buy(other, ann))).toBe('failed-precondition');
  });

  it('refuses a pool that has no props game', async () => {
    await poolRef('plain-squares').set({ type: 'SQUARES', name: 'Grid', ownerId: OWNER, isLocked: false });
    expect(await message(purchase({ data: { poolId: 'plain-squares', answers: { q1: 0 } }, auth: ann } as never))).toMatch(/no Side Hustle/);
    await poolRef('off-addon').set({
      type: 'SQUARES', name: 'Grid', ownerId: OWNER, isLocked: false,
      props: { enabled: false, cost: 5, questions: [{ id: 'q1', text: 'Q?', options: ['a', 'b'] }] },
    });
    expect(await code(purchase({ data: { poolId: 'off-addon', answers: { q1: 0 } }, auth: ann } as never))).toBe('failed-precondition');
  });

  it('an add-on on a squares pool takes a card while the grid is open, and closes when it locks', async () => {
    await poolRef('addon').set({
      type: 'SQUARES', name: 'Grid', ownerId: OWNER, isLocked: false,
      // A past lockDate is not an add-on's lock: only the host pool's lock is.
      lockDate: Date.now() - HOUR,
      props: { enabled: true, cost: 5, maxCards: 1, questions: [{ id: 'q1', text: 'Q?', options: ['a', 'b'] }] },
    });
    expect(await code(purchase({ data: { poolId: 'addon', answers: { q1: 1 } }, auth: ann } as never))).toBe('ok');
    expect((await poolDoc('addon')).propCardCount).toBe(1);
    await poolRef('addon').update({ isLocked: true });
    expect(await code(purchase({ data: { poolId: 'addon', answers: { q1: 1 } }, auth: bob } as never))).toBe('failed-precondition');
  });

  // codex r4: on an add-on, `entryCount` is the HOST pool's count of its own
  // entries. A card bought or deleted must not move it.
  it('a card on an add-on does not move the host pool’s entryCount, bought or deleted', async () => {
    await poolRef('nfl-host').set({
      type: 'NFL_PICKEM', name: 'Host', ownerId: OWNER, isLocked: false, entryCount: 7,
      props: { enabled: true, cost: 5, maxCards: 1, questions: [{ id: 'q1', text: 'Q?', options: ['a', 'b'] }] },
    });
    expect(await code(purchase({ data: { poolId: 'nfl-host', answers: { q1: 1 } }, auth: ann } as never))).toBe('ok');
    expect(await poolDoc('nfl-host')).toMatchObject({ entryCount: 7, propCardCount: 1 });
    const [card] = await cardsOf('nfl-host');
    await manage({ data: { poolId: 'nfl-host', cardId: card.id, action: 'delete' }, auth: owner } as never);
    expect(await poolDoc('nfl-host')).toMatchObject({ entryCount: 7, propCardCount: 0 });
  });
});

describe('updatePropCard', () => {
  it('a player changes their own card before the lock; a tiebreaker of 0 is saved', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann, [0, 0]);
    const answers = await answersFor(id, [1, 2]);
    expect(await code(update({ data: { poolId: id, cardId, answers, tiebreakerVal: 0, cardName: ' Lucky ' }, auth: ann } as never))).toBe('ok');
    const [card] = await cardsOf(id);
    expect(card.answers).toEqual(answers);
    expect(card.tiebreakerVal).toBe(0);
    expect(card.cardName).toBe('Lucky');
    const audit = (await poolRef(id).collection('audit').get()).docs.map((d) => d.get('type'));
    expect(audit).toContain('PROP_CARD_UPDATED');
    expect(audit).not.toContain('ADMIN_OVERRIDE_SQUARE_STATE');
  });

  it('keeps the stored tiebreaker when none is sent', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann, [0, 0]);
    await update({ data: { poolId: id, cardId, answers: await answersFor(id, [1, 1]) }, auth: ann } as never);
    expect((await cardsOf(id))[0].tiebreakerVal).toBe(44);
  });

  it('refuses another player\'s card, an incomplete card, and any change after the lock time', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann, [0, 0]);
    const answers = await answersFor(id, [1, 2]);
    expect(await code(update({ data: { poolId: id, cardId, answers }, auth: bob } as never))).toBe('permission-denied');
    expect(await code(update({ data: { poolId: id, cardId, answers: { [(await qids(id))[0]]: 1 } }, auth: ann } as never))).toBe('invalid-argument');
    expect(await code(update({ data: { poolId: id, cardId: 'no-such-card', answers }, auth: ann } as never))).toBe('not-found');
    await passLockTime(id);
    expect(await code(update({ data: { poolId: id, cardId, answers }, auth: ann } as never))).toBe('failed-precondition');
    expect((await cardsOf(id))[0].answers).toEqual(await answersFor(id, [0, 0]));
  });
});

describe('managePropCard — the commissioner\'s card actions', () => {
  it('marks a card paid and unpaid, and fixes a name', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann);
    await manage({ data: { poolId: id, cardId, action: 'setPaid', isPaid: true }, auth: owner } as never);
    expect((await cardsOf(id))[0].isPaid).toBe(true);
    await manage({ data: { poolId: id, cardId, action: 'setPaid', isPaid: false }, auth: owner } as never);
    expect((await cardsOf(id))[0].isPaid).toBe(false);
    await manage({ data: { poolId: id, cardId, action: 'rename', userName: ' Ann B. ' }, auth: owner } as never);
    expect((await cardsOf(id))[0].userName).toBe('Ann B.');
  });

  it('deletes a card and lowers the counts; a second delete finds nothing and does not go below zero', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann);
    await buy(id, bob);
    await manage({ data: { poolId: id, cardId, action: 'delete' }, auth: owner } as never);
    expect((await cardsOf(id)).map((c) => c.userId)).toEqual([BOB]);
    expect(await poolDoc(id)).toMatchObject({ propCardCount: 1, entryCount: 1 });
    expect(await code(manage({ data: { poolId: id, cardId, action: 'delete' }, auth: owner } as never))).toBe('not-found');
    expect((await poolDoc(id)).propCardCount).toBe(1);
  });

  it('does not bring back a deleted card: mark-paid on a card that is gone is refused', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann);
    await manage({ data: { poolId: id, cardId, action: 'delete' }, auth: owner } as never);
    expect(await code(manage({ data: { poolId: id, cardId, action: 'setPaid', isPaid: true }, auth: owner } as never))).toBe('not-found');
    expect(await cardsOf(id)).toHaveLength(0);
  });

  it('is for the commissioner and a confirmed super admin only', async () => {
    const id = await createProps();
    const { cardId } = await buy(id, ann);
    const paid = (who: Doc) => code(manage({ data: { poolId: id, cardId, action: 'setPaid', isPaid: true }, auth: who } as never));
    expect(await paid(ann)).toBe('permission-denied'); // not even on their own card
    expect(await paid(bob)).toBe('permission-denied');
    expect(await paid(fakeAdmin)).toBe('permission-denied'); // token claim only
    expect((await cardsOf(id))[0]).not.toHaveProperty('isPaid');
    expect(await paid(superAdmin)).toBe('ok');
  });
});

describe('gradeProp', () => {
  async function gradedPool() {
    const id = await createProps();
    await buy(id, ann, [0, 2]); // will get both right
    await buy(id, bob, [0, 0]); // will get the first right
    const [q1, q2] = await qids(id);
    return { id, q1, q2 };
  }
  const scores = async (id: string) => Object.fromEntries((await cardsOf(id)).map((c) => [c.userId, c.score]));

  it('is refused while picks are open', async () => {
    const { id, q1 } = await gradedPool();
    expect(await message(grade({ data: { poolId: id, questionId: q1, correctOptionIndex: 0 }, auth: owner } as never))).toMatch(/Lock the pool/);
    expect((await poolDoc(id)).props.questions[0]).not.toHaveProperty('correctOption');
  });

  it('scores every card from all graded questions, with each question\'s points', async () => {
    const { id, q1, q2 } = await gradedPool();
    await passLockTime(id);
    await grade({ data: { poolId: id, questionId: q1, correctOptionIndex: 0 }, auth: owner } as never);
    expect(await scores(id)).toEqual({ [ANN]: 1, [BOB]: 1 });
    await grade({ data: { poolId: id, questionId: q2, correctOptionIndex: 2 }, auth: owner } as never);
    expect(await scores(id)).toEqual({ [ANN]: 4, [BOB]: 1 });
    // A regrade is a full recompute, not an addition.
    await grade({ data: { poolId: id, questionId: q2, correctOptionIndex: 0 }, auth: owner } as never);
    expect(await scores(id)).toEqual({ [ANN]: 1, [BOB]: 4 });
  });

  it('refuses an answer that is not an option of the question, and a question the pool does not have', async () => {
    const { id, q1 } = await gradedPool();
    await passLockTime(id);
    expect(await code(grade({ data: { poolId: id, questionId: q1, correctOptionIndex: 2 }, auth: owner } as never))).toBe('invalid-argument');
    expect(await code(grade({ data: { poolId: id, questionId: 'nope', correctOptionIndex: 0 }, auth: owner } as never))).toBe('not-found');
    expect(await scores(id)).toEqual({ [ANN]: 0, [BOB]: 0 });
  });

  it('a void question scores for nobody; clear takes a grade off', async () => {
    const { id, q1, q2 } = await gradedPool();
    await passLockTime(id);
    await grade({ data: { poolId: id, questionId: q1, correctOptionIndex: 0 }, auth: owner } as never);
    await grade({ data: { poolId: id, questionId: q2, correctOptionIndex: 2 }, auth: owner } as never);

    await grade({ data: { poolId: id, questionId: q2, action: 'void' }, auth: owner } as never);
    expect(await scores(id)).toEqual({ [ANN]: 1, [BOB]: 1 });
    let q = (await poolDoc(id)).props.questions[1];
    expect(q.void).toBe(true);
    expect(q).not.toHaveProperty('correctOption');

    await grade({ data: { poolId: id, questionId: q1, action: 'clear' }, auth: owner } as never);
    expect(await scores(id)).toEqual({ [ANN]: 0, [BOB]: 0 });
    expect((await poolDoc(id)).props.questions[0]).not.toHaveProperty('correctOption');

    // Grading a void question again takes the void mark off.
    await grade({ data: { poolId: id, questionId: q2, correctOptionIndex: 0 }, auth: owner } as never);
    q = (await poolDoc(id)).props.questions[1];
    expect(q).not.toHaveProperty('void');
    expect(await scores(id)).toEqual({ [ANN]: 0, [BOB]: 3 });
  });

  it('is for the commissioner and a confirmed super admin only', async () => {
    const { id, q1 } = await gradedPool();
    await passLockTime(id);
    const send = (who: Doc) => code(grade({ data: { poolId: id, questionId: q1, correctOptionIndex: 0 }, auth: who } as never));
    expect(await send(ann)).toBe('permission-denied');
    expect(await send(fakeAdmin)).toBe('permission-denied');
    expect(await send(superAdmin)).toBe('ok');
  });

  it('scores more cards than one batch can hold, and a second run writes nothing', async () => {
    const id = await createProps();
    const [q1, q2] = await qids(id);
    const cards = poolRef(id).collection('propCards');
    // 450 cards: more than one chunk of 200, and with the old single batch
    // close to the 500-write limit. Half pick option 0 on q1.
    for (let start = 0; start < 450; start += 150) {
      const batch = db.batch();
      for (let i = start; i < start + 150; i++) {
        batch.set(cards.doc(`c${i}`), { userId: `u${i}`, purchasedAt: i, answers: { [q1]: i % 2, [q2]: 0 }, score: 0 });
      }
      await batch.commit();
    }
    await passLockTime(id);
    const res = (await grade({ data: { poolId: id, questionId: q1, correctOptionIndex: 0 }, auth: owner } as never)) as Doc;
    expect(res).toMatchObject({ updated: 450, written: 225 });
    const all = await cardsOf(id);
    expect(all.filter((c) => c.score === 1)).toHaveLength(225);
    expect(all.filter((c) => c.score === 0)).toHaveLength(225);
    expect(await recomputePropScores(poolRef(id))).toEqual({ cards: 450, written: 0 });
  }, 120_000);

  it('skips a card that is deleted after the cards are listed, and scores the others', async () => {
    const { id, q1 } = await gradedPool();
    await passLockTime(id);
    const annCard = (await cardsOf(id)).find((c) => c.userId === ANN)!.id as string;
    await poolRef(id).update({
      'props.questions': (await poolDoc(id)).props.questions.map((q: Doc) => (q.id === q1 ? { ...q, correctOption: 0 } : q)),
    });

    // Between the listing and the scoring: the scoring still holds the card's
    // reference. It must not fail on it, and must not write it back.
    const result = await recomputePropScores(poolRef(id), async () => {
      await manage({ data: { poolId: id, cardId: annCard, action: 'delete' }, auth: owner } as never);
    });
    expect(result).toEqual({ cards: 2, written: 1 });

    const left = await cardsOf(id);
    expect(left.map((c) => c.userId)).toEqual([BOB]);
    expect(left[0].score).toBe(1);
  });
});

describe('setPropTiebreakerResult', () => {
  it('stores the actual value once picks are closed; 0 is a value; null clears it', async () => {
    const id = await createProps();
    expect(await code(setTiebreaker({ data: { poolId: id, value: 45 }, auth: owner } as never))).toBe('failed-precondition');
    await passLockTime(id);
    await setTiebreaker({ data: { poolId: id, value: 45 }, auth: owner } as never);
    expect((await poolDoc(id)).propTiebreakerActual).toBe(45);
    await setTiebreaker({ data: { poolId: id, value: 0 }, auth: owner } as never);
    expect((await poolDoc(id)).propTiebreakerActual).toBe(0);
    await setTiebreaker({ data: { poolId: id, value: null }, auth: owner } as never);
    expect(await poolDoc(id)).not.toHaveProperty('propTiebreakerActual');
  });

  it('is for the commissioner and a confirmed super admin only', async () => {
    const id = await createProps();
    await passLockTime(id);
    expect(await code(setTiebreaker({ data: { poolId: id, value: 45 }, auth: ann } as never))).toBe('permission-denied');
    expect(await code(setTiebreaker({ data: { poolId: id, value: 45 }, auth: fakeAdmin } as never))).toBe('permission-denied');
    expect(await code(setTiebreaker({ data: { poolId: id, value: 45 }, auth: superAdmin } as never))).toBe('ok');
  });
});

describe('autoLockPools for PROPS', () => {
  it('locks a pool whose lock time has come, and leaves one that is still waiting', async () => {
    const due = await createProps();
    const waiting = await createProps();
    await passLockTime(due);
    await runAutoLock();
    expect((await poolDoc(due)).isLocked).toBe(true);
    expect((await poolDoc(waiting)).isLocked).toBe(false);
  });

  it('leaves a pool from before lock times existed alone', async () => {
    await poolRef('legacy').set({ type: 'PROPS', name: 'Old', ownerId: OWNER, isLocked: false, props: { enabled: true, cost: 5, questions: [] } });
    await runAutoLock();
    expect((await poolDoc('legacy')).isLocked).toBe(false);
  });
});

describe('repairPropsPools', () => {
  /** A pool as the old wizard saved it: questions with no ids, and the cards that produced. */
  async function seedLegacy(id: string, questions: Doc[]) {
    await poolRef(id).set({ type: 'PROPS', name: 'Old', ownerId: OWNER, isLocked: false, props: { enabled: true, cost: 5, maxCards: 1, questions } });
    await poolRef(id).collection('propCards').doc('c1').set({
      userId: ANN, userName: 'Ann', purchasedAt: 1, answers: { undefined: 1 }, score: 0, email: 'ann@example.com',
    });
  }

  it('is a dry run unless told otherwise: it reports and writes nothing', async () => {
    await seedLegacy('one-q', [{ text: 'Only?', options: ['a', 'b'] }]);
    const before = await poolDoc('one-q');
    const res = (await repair({ data: {}, auth: superAdmin } as never)) as Doc;
    expect(res).toMatchObject({ dryRun: true, scanned: 1, needingRepair: 1 });
    expect(res.pools[0]).toMatchObject({ poolId: 'one-q', idsAssigned: 1, cardsRekeyed: 1, cardsUnmatched: 0, emailsRemoved: 1, cardCount: { stored: -1, actual: 1 } });
    expect(await poolDoc('one-q')).toEqual(before);
    expect((await cardsOf('one-q'))[0]).toMatchObject({ answers: { undefined: 1 }, email: 'ann@example.com' });
    const audit = (await db.collection('admin_audit').get()).docs.map((d) => d.data());
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'PROPS_POOLS_REPAIR', actorUid: ADMIN });
    expect(audit[0].metadata).toMatchObject({ dryRun: true });
  });

  it('applied: one question without an id gets one and the card follows it; a second run changes nothing', async () => {
    await seedLegacy('one-q', [{ text: 'Only?', options: ['a', 'b'], correctOption: 1 }]);
    const res = (await repair({ data: { dryRun: false }, auth: superAdmin } as never)) as Doc;
    expect(res).toMatchObject({ dryRun: false, needingRepair: 1 });
    const pool = await poolDoc('one-q');
    const [q] = pool.props.questions;
    expect(q.id).toMatch(/^q_/);
    expect(q).toMatchObject({ points: 1, correctOption: 1 });
    expect(pool.propCardCount).toBe(1);
    const [card] = await cardsOf('one-q');
    expect(card.answers).toEqual({ [q.id]: 1 });
    expect(card.score).toBe(1);
    expect(card).not.toHaveProperty('email');

    const again = (await repair({ data: { dryRun: false }, auth: superAdmin } as never)) as Doc;
    expect(again).toMatchObject({ scanned: 1, needingRepair: 0 });
    expect(await poolDoc('one-q')).toEqual(pool);
  });

  it('applied: with several questions without ids the card cannot be moved, and is reported', async () => {
    await seedLegacy('two-q', [{ text: 'A?', options: ['a', 'b'] }, { text: 'B?', options: ['a', 'b'] }]);
    const res = (await repair({ data: { dryRun: false, poolId: 'two-q' }, auth: superAdmin } as never)) as Doc;
    expect(res.pools[0]).toMatchObject({ idsAssigned: 2, cardsRekeyed: 0, cardsUnmatched: 1, emailsRemoved: 1 });
    const ids = (await poolDoc('two-q')).props.questions.map((q: Doc) => q.id);
    expect(new Set(ids).size).toBe(2);
    const [card] = await cardsOf('two-q');
    expect(card.answers).toEqual({ undefined: 1 });
    expect(card).not.toHaveProperty('email');
  });

  // codex r1: a card the repair cannot move still gets the score the repaired
  // questions give. Here the stored score (9) is one no question gives.
  it('applied: a card that is not moved is scored again from the repaired questions', async () => {
    await poolRef('stale').set({
      type: 'PROPS', name: 'Old', ownerId: OWNER, isLocked: true, propCardCount: 1,
      props: { enabled: true, cost: 5, maxCards: 1, questions: [{ id: 'q_a', text: 'A?', options: ['a', 'b'], points: 2, correctOption: 1 }] },
    });
    await poolRef('stale').collection('propCards').doc('c1').set({ userId: ANN, userName: 'Ann', purchasedAt: 1, answers: { q_a: 1 }, score: 9 });
    const res = (await repair({ data: { dryRun: false, poolId: 'stale' }, auth: superAdmin } as never)) as Doc;
    expect(res.pools[0]).toMatchObject({ cardsRekeyed: 0, scoresChanged: 1, changed: true });
    expect((await cardsOf('stale'))[0].score).toBe(2);
    const again = (await repair({ data: { dryRun: false, poolId: 'stale' }, auth: superAdmin } as never)) as Doc;
    expect(again).toMatchObject({ needingRepair: 0 });
  });

  it('a pool that needs nothing is not reported', async () => {
    const id = await createProps();
    await buy(id, ann);
    const res = (await repair({ data: { dryRun: false }, auth: superAdmin } as never)) as Doc;
    expect(res).toMatchObject({ scanned: 1, needingRepair: 0 });
  });

  it('is for a confirmed super admin only', async () => {
    expect(await code(repair({ data: {}, auth: owner } as never))).toBe('permission-denied');
    expect(await code(repair({ data: {}, auth: fakeAdmin } as never))).toBe('permission-denied');
  });
});
