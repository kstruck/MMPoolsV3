import { describe, it, expect, beforeEach } from 'vitest';
import * as admin from 'firebase-admin';
import functionsTest from 'firebase-functions-test';
import { finalizeTournamentPayouts, correctBracketAwards, scoreTournamentEntries } from '../../bracketScoring';
import { recordPoolPayouts } from '../../payoutRecords';

/**
 * Saved bracket awards, against real Firestore. The money rules have their own
 * unit suite (bracketPayouts.test.ts); this one pins what is written, when, and
 * what is refused (PLAN-BRACKET-PAID-PAYOUTS, PLAN-BRACKET-AWARD-CORRECTIONS).
 */
const db = admin.firestore();
const test = functionsTest({ projectId: 'demo-mmp' });
const ADMIN = 'award-admin';
const TID = 'awards-t1';
const POOL = 'awards-pool';

type Auth = { uid: string; token: Record<string, unknown> };
const adminAuth: Auth = { uid: ADMIN, token: { role: 'SUPER_ADMIN' } };
const call = (fn: any) => (data: unknown, auth: Auth = adminAuth): Promise<any> => test.wrap(fn)({ data, auth } as never) as never;
const finalize = (auth?: Auth) => call(finalizeTournamentPayouts)({ tournamentId: TID }, auth);
const correct = (data: Record<string, unknown> = {}, auth?: Auth) => call(correctBracketAwards)({ poolId: POOL, ...data }, auth);
const record = call(recordPoolPayouts);

const poolRef = (id = POOL) => db.collection('pools').doc(id);
const tournamentRef = db.collection('tournaments').doc(TID);
const award = async (id: string, pool = POOL) => {
  const d = (await poolRef(pool).collection('entries').doc(id).get()).data()!;
  return [d.amountWon, d.isWinner];
};
const NONE = [undefined, undefined];
const audits = async () => (await poolRef().collection('audit').where('type', '==', 'BRACKET_AWARDS_CORRECTED').get()).docs.map((d) => d.data());
const mailCount = async () => (await db.collection('mail').where('poolId', '==', POOL).get()).size;
const history = async (uid: string) => (await db.doc(`users/${uid}/seasonHistory/${POOL}`).get()).data();

// Four teams: W beats X, Y beats Z, then W beats Y 70-60.
const game = (round: number, homeTeamId: string, awayTeamId: string, winnerTeamId: string) =>
  ({ round, homeTeamId, awayTeamId, winnerTeamId, status: 'FINAL', homeScore: 70, awayScore: 60 });
const ALL_RIGHT = { s1: 'W', s2: 'Y', s3: 'W' }; // 40 points
const TWO_RIGHT = { s1: 'W', s2: 'Y', s3: 'Y' }; // 20 points
const ONE_RIGHT = { s1: 'W' }; // 10 points

async function seedPool(entries: Record<string, { picks?: object; paid?: boolean }>, id = POOL, settings: object = {}) {
  await poolRef(id).set({
    name: id, type: 'BRACKET', tournamentId: TID, status: 'COMPLETED', ownerId: 'owner',
    participantIds: Object.keys(entries),
    settings: { entryFee: 10, scoringSystem: 'CLASSIC', payouts: { places: [{ rank: 1, percentage: 100 }], bonuses: [] }, ...settings },
  });
  const writer = db.bulkWriter();
  for (const [uid, { picks = {}, paid = true }] of Object.entries(entries)) {
    void writer.set(poolRef(id).collection('entries').doc(uid), { ownerUid: uid, name: uid, picks, paidStatus: paid ? 'PAID' : 'UNPAID' });
  }
  await writer.close();
  await scoreTournamentEntries(db, TID);
}

/** Y wins the final after all: TWO_RIGHT becomes the best bracket. */
async function flipTheFinal() {
  await tournamentRef.update({ 'games.g3.winnerTeamId': 'Y' });
  await scoreTournamentEntries(db, TID);
}

beforeEach(async () => {
  for (const c of ['pools', 'tournaments', 'mail', 'users']) await db.recursiveDelete(db.collection(c));
  await db.doc(`users/${ADMIN}`).set({ role: 'SUPER_ADMIN' });
  await tournamentRef.set({
    isFinalized: false, seasonYear: 2026,
    games: { g1: game(1, 'W', 'X', 'W'), g2: game(1, 'Y', 'Z', 'Y'), g3: game(2, 'W', 'Y', 'W') },
    slots: { s1: { gameId: 'g1' }, s2: { gameId: 'g2' }, s3: { gameId: 'g3' } },
  });
});

describe('finalizeTournamentPayouts: first awards', () => {
  it('pays the first PAID entry and leaves the unpaid leader its rank', async () => {
    await seedPool({ free: { picks: ALL_RIGHT, paid: false }, ann: { picks: TWO_RIGHT }, bob: { picks: ONE_RIGHT } });

    expect(await finalize()).toMatchObject({ payoutCount: 1, skippedPools: [] });
    expect(await award('free')).toEqual(NONE);
    expect((await poolRef().collection('entries').doc('free').get()).data()!.rank).toBe(1);
    expect(await award('ann')).toEqual([20, true]);
    expect(await award('bob')).toEqual(NONE);
  });

  it('records more than 500 awards in one commit', async () => {
    await seedPool(Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`e${i}`, {}])));

    expect(await finalize()).toMatchObject({ payoutCount: 501, skippedPools: [] });
    expect((await poolRef().collection('entries').where('amountWon', '==', 10).get()).size).toBe(501);
  }, 60000);

  it('changes nothing on a second run and emails nobody twice, but retries a lost email', async () => {
    await seedPool({ ann: { picks: ALL_RIGHT }, bob: {} });
    await db.doc('users/ann').set({ email: 'ann@example.com' });
    await db.doc('users/bob').set({ email: 'bob@example.com' });

    expect(await finalize()).toMatchObject({ payoutCount: 1, unchangedPools: 0, recapEmails: 2 });
    const { completedAt } = (await history('ann'))!;
    expect(await finalize()).toMatchObject({ payoutCount: 0, unchangedPools: 1, recapEmails: 0, skippedPools: [] });
    expect(await mailCount()).toBe(2);
    expect((await history('ann'))!.completedAt).toBe(completedAt);

    await db.collection('mail').doc(`bracket-recap:${POOL}:bob`).delete();
    expect(await finalize()).toMatchObject({ recapEmails: 1 });
    expect(await mailCount()).toBe(2);
  });

  it('reports a changed winner without touching it, and still pays the other pools', async () => {
    await seedPool({ ann: { picks: ALL_RIGHT }, bob: { picks: TWO_RIGHT } });
    await finalize();
    await seedPool({ cat: {} }, 'second-pool');
    await flipTheFinal();

    expect(await finalize()).toMatchObject({ payoutCount: 1, skippedPools: [{ poolId: POOL, reason: 'NEEDS_CORRECTION' }] });
    expect(await award('ann')).toEqual([20, true]);
    expect(await award('bob')).toEqual(NONE);
    expect(await award('cat', 'second-pool')).toEqual([10, true]);
  });

  it.each([
    ['the final is in progress', { 'games.g3.status': 'IN_PROGRESS' }],
    ['the final has no winner', { 'games.g3.winnerTeamId': null }],
    ['an earlier game is not finished', { 'games.g1.status': 'IN_PROGRESS' }],
  ])('refuses both callables when %s', async (_name, change) => {
    await seedPool({ ann: { picks: ALL_RIGHT } });
    await tournamentRef.update(change);

    await expect(finalize()).rejects.toThrow('TOURNAMENT_NOT_FINISHED');
    await expect(correct()).rejects.toThrow('TOURNAMENT_NOT_FINISHED');
    expect(await award('ann')).toEqual(NONE);
  });

  it('refuses standings that are older than the results, and sends no email about them', async () => {
    await seedPool({ ann: { picks: ALL_RIGHT }, bob: { picks: TWO_RIGHT } });
    await db.doc('users/ann').set({ email: 'ann@example.com' });
    await tournamentRef.update({ 'games.g3.winnerTeamId': 'Y' });

    expect(await finalize()).toMatchObject({ payoutCount: 0, recapEmails: 0, historyWrites: 0, skippedPools: [{ poolId: POOL, reason: 'STANDINGS_OUT_OF_DATE' }] });
    await expect(correct()).rejects.toThrow('STANDINGS_OUT_OF_DATE');
    expect(await award('ann')).toEqual(NONE);
  });
});

describe('correctBracketAwards', () => {
  const reason = 'The final result was corrected';

  /** ann holds $20, and then bob becomes the winner. */
  async function wrongWinner() {
    await seedPool({ ann: { picks: ALL_RIGHT }, bob: { picks: TWO_RIGHT } });
    await finalize();
    await flipTheFinal();
  }

  it('previews without writing, then moves the prize and logs the old and new amounts', async () => {
    await wrongWinner();
    const changes = [{ id: 'ann', from: 20, to: 0 }, { id: 'bob', from: 0, to: 20 }];

    const preview = await correct();
    expect(preview).toMatchObject({ applied: false, pot: 20, changes, conflicts: [] });
    expect(await award('ann')).toEqual([20, true]);
    expect(await audits()).toEqual([]);

    const mailBefore = await mailCount();
    expect(await correct({ previewId: preview.previewId, reason })).toMatchObject({ applied: true, changes });
    expect(await award('ann')).toEqual(NONE);
    expect(await award('bob')).toEqual([20, true]);
    expect(await audits()).toMatchObject([{ actor: { uid: ADMIN }, payload: { reason, changes } }]);
    expect(await history('ann')).toMatchObject({ isChampion: false, finalRank: 2 });
    expect(await history('bob')).toMatchObject({ isChampion: true, finalRank: 1 });
    expect(await mailCount()).toBe(mailBefore);

    await expect(correct({ previewId: preview.previewId, reason })).rejects.toThrow('PREVIEW_STALE');
    expect(await finalize()).toMatchObject({ payoutCount: 0, unchangedPools: 1, skippedPools: [] });
  });

  it('refuses a preview that a later payment made wrong', async () => {
    await seedPool({ ann: { picks: ALL_RIGHT }, bob: { picks: TWO_RIGHT, paid: false } });
    await finalize();
    await flipTheFinal();
    const { previewId } = await correct();
    await poolRef().collection('entries').doc('bob').update({ paidStatus: 'PAID' });

    await expect(correct({ previewId, reason })).rejects.toThrow('PREVIEW_STALE');
    expect(await award('ann')).toEqual([10, true]);
    expect(await audits()).toEqual([]);
  });

  it.each([
    ['nobody has paid any more', async () => { await poolRef().collection('entries').doc('ann').update({ paidStatus: 'UNPAID' }); await poolRef().collection('entries').doc('bob').update({ paidStatus: 'UNPAID' }); }],
    ['the prize places were removed', () => poolRef().update({ 'settings.payouts.places': [] })],
  ])('clears the old award when %s', async (_name, change) => {
    await wrongWinner();
    await change();
    const { previewId, changes } = await correct();
    expect(changes).toEqual([{ id: 'ann', from: 20, to: 0 }]);

    await correct({ previewId, reason });
    expect(await award('ann')).toEqual(NONE);
    expect(await award('bob')).toEqual(NONE);
  });

  it('stops on a ledger conflict until the ledger is corrected', async () => {
    await wrongWinner();
    const paid = await record({ poolId: POOL, awards: [{ uid: 'ann', amount: 20, kind: 'PLACE', place: 1, settled: true }] });

    const blocked = await correct();
    expect(blocked.conflicts).toEqual([{ uid: 'ann', recorded: 20, intended: 0, adjustment: 0 }]);
    await expect(correct({ previewId: blocked.previewId, reason })).rejects.toThrow('LEDGER_CONFLICT');
    expect(await finalize()).toMatchObject({ skippedPools: [{ poolId: POOL, reason: 'LEDGER_CONFLICT' }] });
    expect(await award('ann')).toEqual([20, true]);

    await record({ poolId: POOL, awards: [{ uid: 'ann', amount: 0, kind: 'PLACE', settled: false, supersedes: paid.awardIds[0] }] });
    const { previewId, conflicts } = await correct();
    expect(conflicts).toEqual([]);
    await correct({ previewId, reason });
    expect(await award('bob')).toEqual([20, true]);
  });

  it('reports a ledger conflict even when the saved awards are right', async () => {
    await seedPool({ ann: { picks: ALL_RIGHT }, bob: {} });
    await finalize();
    await record({ poolId: POOL, awards: [{ uid: 'bob', amount: 20, kind: 'PLACE', settled: true }] });

    expect(await finalize()).toMatchObject({ unchangedPools: 0, skippedPools: [{ poolId: POOL, reason: 'LEDGER_CONFLICT' }] });
  });

  it('saves and logs more than 500 changes together', async () => {
    await seedPool(Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`e${i}`, {}])));
    await finalize();
    await poolRef().update({ 'settings.payouts.places': [] });

    const { previewId } = await correct();
    await correct({ previewId, reason });
    expect((await poolRef().collection('entries').where('isWinner', '==', true).get()).size).toBe(0);
    const logged = (await audits()).map((a) => a.payload.changes.length).sort((a: number, b: number) => a - b);
    expect(logged).toEqual([1, 500]);
  }, 60000);

  it('refuses a commissioner and a member, and a pool that is not a bracket', async () => {
    await wrongWinner();
    for (const uid of ['owner', 'bob']) {
      await expect(correct({}, { uid, token: {} })).rejects.toMatchObject({ code: 'permission-denied' });
    }
    await poolRef().update({ type: 'SQUARES' });
    await expect(correct()).rejects.toMatchObject({ code: 'not-found' });
  });
});
