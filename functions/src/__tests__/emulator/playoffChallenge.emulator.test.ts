import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';

/**
 * NFL PLAYOFF CHALLENGE against the emulator (PLAN-PLAYOFF-CHALLENGE-READY).
 *
 * What it pins: a pool is created with the server's season, teams and lock
 * time; a pick is a full ranking; an edit is the caller's own entry; picks
 * close at the lock time and at the first result; the auto-lock job locks a
 * due pool; results and team saves reach THIS season's pools and no others.
 */

// The season's first kickoff. Far away by default, so that no test here depends
// on today's date; the kickoff tests move it.
const kickoff = vi.hoisted(() => ({ ms: 0 }));
vi.mock('../../shared/playoffKickoff', () => ({
  playoffKickoffFor: (season: unknown) => (season === undefined || season === null ? null : kickoff.ms),
}));

import { createPool } from '../../poolOps';
import { autoLockPools } from '../../autoLock';
import {
  managePlayoffEntry,
  saveAndPropagateResults,
  propagatePlayoffResults,
  propagateResultsToPool,
  submitPlayoffPicks,
  syncPlayoffPools,
} from '../../playoffPools';
import { playoffSeasonFor } from '../../shared/playoffRules';
import { onPoolLocked } from '../../statsTrigger';
import { HEARTBEAT_DOC } from '../../lib/heartbeat';
import { picksClosedInTransaction, revealPlayoffPicks } from '../../lib/playoffPicks';

const test = ftest();
const db = admin.firestore();
const create = test.wrap(createPool);
const submit = test.wrap(submitPlayoffPicks);
const manage = test.wrap(managePlayoffEntry);
const syncTeams = test.wrap(syncPlayoffPools);
const runAutoLock = () =>
  (autoLockPools as unknown as { run: (event: unknown) => Promise<unknown> }).run({ scheduleTime: new Date().toISOString() });

type Doc = Record<string, any>;

const SEASON = playoffSeasonFor(Date.now());
const LAST_SEASON = String(Number(SEASON) - 1);
const HOUR = 3_600_000;

const OWNER = 'po-owner';
const ANN = 'po-ann';
const BOB = 'po-bob';
const ADMIN = 'po-admin';
const auth = (uid: string, name: string, extra: Doc = {}) => ({ uid, token: { name, email: `${uid}@example.com`, ...extra } });
const owner = auth(OWNER, 'Olivia Owner');
const ann = auth(ANN, 'Ann');
const bob = auth(BOB, 'Bob');
const superAdmin = auth(ADMIN, 'Admin', { role: 'SUPER_ADMIN' });

const IDS = ['DEN', 'NE', 'JAX', 'PIT', 'HOU', 'BUF', 'LAC', 'SEA', 'CHI', 'PHI', 'CAR', 'LAR', 'SF', 'GB'];
const TEAMS = IDS.map((id, i) => ({ id, name: `Team ${id}`, conference: i < 7 ? 'AFC' : 'NFC', seed: (i % 7) + 1, eliminated: false }));
const RANKING: Record<string, number> = Object.fromEntries(IDS.map((id, i) => [id, 14 - i]));

const poolDoc = async (id: string): Promise<Doc> => (await db.collection('pools').doc(id).get()).data() as Doc;
/** The entry's picks document: where the rankings are while picks are open. */
const picksOf = async (poolId: string, entryId: string): Promise<Doc | undefined> =>
  (await db.collection('pools').doc(poolId).collection('playoffPicks').doc(entryId).get()).data();
const wLocked = test.wrap(onPoolLocked) as (event: unknown) => Promise<unknown>;
/** The commissioner's Lock: a client write of `isLocked`, then the pool trigger. */
async function commissionerLock(poolId: string): Promise<void> {
  const before = await poolDoc(poolId);
  await db.collection('pools').doc(poolId).update({ isLocked: true });
  const snap = (d: Doc) => test.firestore.makeDocumentSnapshot(d, `pools/${poolId}`);
  await wLocked({ data: test.makeChange(snap(before), snap({ ...before, isLocked: true })), params: { poolId } });
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); }
};

const payload = (over: Doc = {}): Doc => ({
  type: 'NFL_PLAYOFFS', league: 'NFL', name: 'Playoff Pool', isPublic: true,
  lockDate: Date.now() + 48 * HOUR,
  settings: {
    entryFee: 20, isListedPublic: true,
    payouts: { places: [{ rank: 1, percentage: 100 }], bonuses: [] },
    scoring: { roundMultipliers: { WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 } },
  },
  ...over,
});

async function createPlayoff(over: Doc = {}): Promise<string> {
  const res = (await create({ data: payload(over), auth: owner } as never)) as Doc;
  return res.poolId ?? res.id;
}

const pick = (poolId: string, who: Doc, over: Doc = {}) =>
  submit({ data: { poolId, rankings: RANKING, tiebreaker: 44, entryId: null, entryName: null, ...over }, auth: who } as never) as Promise<Doc>;

beforeEach(async () => {
  kickoff.ms = Date.now() + 30 * 24 * HOUR;
  for (const col of ['pools', 'users', 'config', 'system', 'mail']) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => db.recursiveDelete(d.ref)));
  }
  await db.collection('users').doc(OWNER).set({ role: 'COMMISSIONER', email: 'po-owner@example.com', name: 'Olivia Owner' });
  await db.collection('users').doc(ADMIN).set({ role: 'SUPER_ADMIN', email: 'po-admin@example.com', name: 'Admin' });
  await db.doc('config/playoffs').set({ teams: TEAMS, season: SEASON, updatedAt: 1 });
});

afterAll(() => test.cleanup());

describe('createPool for NFL_PLAYOFFS', () => {
  it('stamps the server season, this season\'s saved teams, empty results, and the lock time', async () => {
    const lockDate = Date.now() + 24 * HOUR;
    const id = await createPlayoff({ lockDate, season: '1999', teams: [{ id: 'CLE', name: 'Browns' }], results: { WILD_CARD: ['CLE'] } });
    const pool = await poolDoc(id);
    expect(pool.season).toBe(SEASON);
    expect(pool.teams.map((t: Doc) => t.id)).toEqual(IDS);
    expect(pool.results).toEqual({});
    expect(pool.lockDate).toBe(lockDate);
    expect(pool.isLocked).toBe(false);
  });

  it('gives no teams when the saved field is last season\'s, or carries no season', async () => {
    await db.doc('config/playoffs').set({ teams: TEAMS, season: LAST_SEASON });
    expect((await poolDoc(await createPlayoff())).teams).toEqual([]);
    await db.doc('config/playoffs').set({ teams: TEAMS });
    expect((await poolDoc(await createPlayoff())).teams).toEqual([]);
  });

  it('refuses a new pool once this season has a result; last season\'s results do not count', async () => {
    await db.doc('system/playoff_results').set({ season: LAST_SEASON, results: { WILD_CARD: ['SEA'] } });
    expect(await code(createPlayoff())).toBe('ok');
    await db.doc('system/playoff_results').set({ results: { WILD_CARD: ['SEA'] } });
    expect(await code(createPlayoff())).toBe('ok');
    await db.doc('system/playoff_results').set({ season: SEASON, results: { WILD_CARD: ['SEA'] } });
    expect(await code(createPlayoff())).toBe('failed-precondition');
    expect((await db.collection('pools').get()).size).toBe(2);
  });

  it('refuses a lock time that is missing or already past', async () => {
    expect(await code(createPlayoff({ lockDate: Date.now() - HOUR }))).toBe('invalid-argument');
    expect(await code(createPlayoff({ lockDate: undefined }))).toBe('invalid-argument');
    expect((await db.collection('pools').get()).size).toBe(0);
  });
});

describe('createPool and the first kickoff', () => {
  const createAs = (who: Doc, over: Doc = {}) => create({ data: payload(over), auth: who } as never) as Promise<Doc>;
  const pools = async () => (await db.collection('pools').get()).size;

  it('before it: a lock time up to the kickoff is taken, a later one is refused for everyone', async () => {
    expect(await code(createAs(owner, { lockDate: kickoff.ms }))).toBe('ok');
    expect(await code(createAs(owner, { lockDate: kickoff.ms + 1 }))).toBe('invalid-argument');
    expect(await code(createAs(superAdmin, { lockDate: kickoff.ms + 1 }))).toBe('invalid-argument');
    expect(await pools()).toBe(1);
  });

  it('from it on: a member is refused, and so is a super admin role that is only in the token', async () => {
    kickoff.ms = Date.now();
    const forged = auth(OWNER, 'Olivia Owner', { role: 'SUPER_ADMIN' });
    for (const who of [owner, forged]) {
      await expect(createAs(who)).rejects.toMatchObject({ code: 'failed-precondition', message: expect.stringContaining('The playoffs have started') });
    }
    expect(await pools()).toBe(0);
  });

  it('from it on: a super admin can create, and that pool takes picks until its own lock time', async () => {
    kickoff.ms = Date.now() - HOUR;
    const res = await createAs(superAdmin);
    const id = res.poolId ?? res.id;
    expect(await code(pick(id, ann))).toBe('ok');
    await db.collection('pools').doc(id).update({ lockDate: Date.now() - 1 });
    expect(await code(pick(id, bob))).toBe('failed-precondition');
  });

  it('from it on: a stored result still refuses a super admin', async () => {
    kickoff.ms = Date.now() - HOUR;
    await db.doc('system/playoff_results').set({ season: SEASON, results: { WILD_CARD: ['SEA'] } });
    expect(await code(createAs(superAdmin))).toBe('failed-precondition');
  });
});

describe('the first kickoff closes a pool whose lock time was moved later', () => {
  it('refuses a new pick, an edit and a player delete; the commissioner can still delete', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    await db.collection('pools').doc(id).update({ lockDate: kickoff.ms + 48 * HOUR });
    expect(await code(pick(id, ann, { entryId, tiebreaker: 50 }))).toBe('ok');
    kickoff.ms = Date.now() + 5;
    await new Promise((r) => setTimeout(r, 10));
    expect(await code(pick(id, bob))).toBe('failed-precondition');
    expect(await code(pick(id, ann, { entryId }))).toBe('failed-precondition');
    expect(await code(manage({ data: { poolId: id, entryId, action: 'delete' }, auth: ann } as never))).toBe('failed-precondition');
    expect(await code(manage({ data: { poolId: id, entryId, action: 'delete' }, auth: owner } as never))).toBe('ok');
  });

  it('the lock job locks and reveals it, and one with no lock time', async () => {
    const late = await createPlayoff();
    const none = await createPlayoff();
    const entryId = (await pick(late, ann)).entryId;
    await db.collection('pools').doc(late).update({ lockDate: kickoff.ms + 48 * HOUR });
    await db.collection('pools').doc(none).update({ lockDate: admin.firestore.FieldValue.delete() });
    await runAutoLock();
    expect((await poolDoc(late)).isLocked).toBe(false);
    expect((await poolDoc(none)).isLocked).toBe(false);
    kickoff.ms = Date.now() + 5;
    await new Promise((r) => setTimeout(r, 10));
    await runAutoLock();
    const pool = await poolDoc(late);
    expect(pool).toMatchObject({ isLocked: true, picksRevealed: true });
    expect(pool.entries[entryId].rankings).toEqual(RANKING);
    expect((await poolDoc(none)).isLocked).toBe(true);
  });

  it('a lock time that cannot be read is a job failure only when the pool has no kickoff to lock at', async () => {
    const lastRun = async () => (await db.doc(HEARTBEAT_DOC).get()).data()?.autoLockPools;
    const id = await createPlayoff();
    await db.collection('pools').doc(id).update({ lockDate: 'soon' });
    await runAutoLock();
    expect(await lastRun()).toMatchObject({ ok: true });
    kickoff.ms = Date.now() - 1;
    await runAutoLock();
    expect((await poolDoc(id)).isLocked).toBe(true);
    expect(await lastRun()).toMatchObject({ ok: true });

    // A super admin pool from after the kickoff closes at its own lock time only.
    const stuck = 'made-after-kickoff';
    await db.collection('pools').doc(stuck).set({
      type: 'NFL_PLAYOFFS', season: SEASON, createdAt: Date.now(), isLocked: false, lockDate: 'soon', entries: {},
    });
    await runAutoLock();
    expect((await poolDoc(stuck)).isLocked).toBe(false);
    expect(await lastRun()).toMatchObject({ ok: false });
  });

  it('refuses a pick when the kickoff comes while the results are being read', async () => {
    const id = await createPlayoff();
    const pool = await poolDoc(id);
    kickoff.ms = Date.now() + 60_000;
    const t = { get: async () => { kickoff.ms = Date.now(); return { data: () => undefined }; } };
    expect(await picksClosedInTransaction(t as never, db, pool as never)).toBe(true);
  });
});

describe('submitPlayoffPicks: a pick is a full ranking', () => {
  it('saves a full ranking', async () => {
    const id = await createPlayoff();
    const res = await pick(id, ann);
    const pool = await poolDoc(id);
    // The picks are in the entry's own document, not on the public pool.
    expect((await picksOf(id, res.entryId))?.rankings).toEqual(RANKING);
    expect(pool.entries[res.entryId].userId).toBe(ANN);
    expect(pool.participantIds).toContain(ANN);
  });

  it('refuses the top value on every team, a short ranking, and an unknown team', async () => {
    const id = await createPlayoff();
    const all14 = Object.fromEntries(IDS.map((t) => [t, 14]));
    expect(await code(pick(id, ann, { rankings: all14 }))).toBe('invalid-argument');
    expect(await code(pick(id, ann, { rankings: { SEA: 14 } }))).toBe('invalid-argument');
    const { GB: _gb, ...rest } = RANKING;
    expect(await code(pick(id, ann, { rankings: { ...rest, DAL: 1 } }))).toBe('invalid-argument');
    expect((await poolDoc(id)).entries).toEqual({});
  });

  it('refuses every pick while the pool has no teams', async () => {
    await db.doc('config/playoffs').delete();
    const id = await createPlayoff();
    expect(await code(pick(id, ann))).toBe('invalid-argument');
  });

  it('refuses a pool of another type', async () => {
    await db.collection('pools').doc('not-playoff').set({ type: 'BRACKET', teams: TEAMS, isLocked: false, entries: {} });
    expect(await code(pick('not-playoff', ann))).toBe('failed-precondition');
  });
});

describe('submitPlayoffPicks: an edit is the caller\'s own entry', () => {
  it('refuses another player\'s entry id and leaves that entry alone', async () => {
    const id = await createPlayoff();
    const annEntry = (await pick(id, ann)).entryId;
    const reversed = Object.fromEntries(IDS.map((t, i) => [t, i + 1]));
    expect(await code(pick(id, bob, { entryId: annEntry, rankings: reversed }))).toBe('permission-denied');
    const entry = (await poolDoc(id)).entries[annEntry];
    expect(entry.userId).toBe(ANN);
    const picks = await picksOf(id, annEntry);
    expect(picks?.rankings).toEqual(RANKING);
    expect(picks?.userId).toBe(ANN);
  });

  it('refuses a made-up entry id, so it cannot be used to skip the entry caps', async () => {
    const id = await createPlayoff({ settings: { ...payload().settings, maxEntriesPerUser: 1 } });
    await pick(id, ann);
    expect(await code(pick(id, ann, { entryId: 'made-up-id' }))).toBe('not-found');
    expect(await code(pick(id, ann))).toBe('resource-exhausted');
    expect(Object.keys((await poolDoc(id)).entries)).toHaveLength(1);
  });

  it('refuses an entry id that is a field path', async () => {
    const id = await createPlayoff();
    expect(await code(pick(id, ann, { entryId: 'settings.entryFee' }))).toBe('invalid-argument');
    expect(await code(pick(id, ann, { entryId: 'a/b' }))).toBe('invalid-argument');
  });

  it('an edit changes the picks and keeps the paid flag', async () => {
    const id = await createPlayoff();
    const first = await pick(id, ann);
    const entryId = first.entryId;
    // One time for the entry, its picks document and the reply (codex PR 3
    // r3): the page tells by it that the picks it holds are of this save.
    expect(typeof first.savedAt).toBe('number');
    expect((await poolDoc(id)).entries[entryId].submittedAt).toBe(first.savedAt);
    expect((await picksOf(id, entryId))?.updatedAt).toBe(first.savedAt);
    await manage({ data: { poolId: id, entryId, action: 'togglePaid', value: true }, auth: owner } as never);
    const reversed = Object.fromEntries(IDS.map((t, i) => [t, i + 1]));
    const second = await pick(id, ann, { entryId, rankings: reversed, tiebreaker: 51, entryName: 'Ann Two' });
    const entry = (await poolDoc(id)).entries[entryId];
    expect(entry.submittedAt).toBe(second.savedAt);
    expect((await picksOf(id, entryId))?.updatedAt).toBe(second.savedAt);
    const picks = await picksOf(id, entryId);
    expect(picks?.rankings).toEqual(reversed);
    expect(picks?.tiebreaker).toBe(51);
    expect(entry.entryName).toBe('Ann Two');
    expect(entry.paid).toBe(true);
  });

  it('enforces the pool-wide entry limit', async () => {
    const id = await createPlayoff({ settings: { ...payload().settings, maxEntriesTotal: 1 } });
    await pick(id, ann);
    expect(await code(pick(id, bob))).toBe('resource-exhausted');
  });

  // codex PR 3 r2: the revealed pool document must hold every entry's picks,
  // so a pool takes 500 entries at most, whatever its own limit says.
  it('refuses entry 501, with no pool limit set', async () => {
    const id = await createPlayoff();
    await db.collection('pools').doc(id).update({ 'billing.status': 'trial' });
    const entry = (n: number) => ({ id: `x${n}`, userId: `u${n}`, userName: 'P', entryName: 'P', totalScore: 0, submittedAt: 1 });
    const fill = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`x${n}`, entry(n)]));
    await db.collection('pools').doc(id).update({ entries: fill(499) });
    expect(await code(pick(id, ann))).toBe('ok');
    expect(Object.keys((await poolDoc(id)).entries)).toHaveLength(500);
    expect(await code(pick(id, bob))).toBe('resource-exhausted');
    // An edit of an entry in a full pool is still allowed.
    const annEntry = Object.entries((await poolDoc(id)).entries as Record<string, Doc>).find(([, e]) => e.userId === ANN)![0];
    expect(await code(pick(id, ann, { entryId: annEntry, tiebreaker: 50 }))).toBe('ok');
  });
});

describe('picks close at the lock time and at the first result', () => {
  it('refuses a new pick and an edit once the lock time has passed, with isLocked still false', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    await db.collection('pools').doc(id).update({ lockDate: Date.now() - 1000 });
    expect((await poolDoc(id)).isLocked).toBe(false);
    expect(await code(pick(id, bob))).toBe('failed-precondition');
    expect(await code(pick(id, ann, { entryId }))).toBe('failed-precondition');
  });

  it('refuses a pick once any result exists, even if the commissioner unlocked the pool', async () => {
    const id = await createPlayoff();
    await db.collection('pools').doc(id).update({ isLocked: false, results: { WILD_CARD: ['SEA'] } });
    expect(await code(pick(id, ann))).toBe('failed-precondition');
  });

  it('a player cannot delete their entry after the lock time; the commissioner can', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    await db.collection('pools').doc(id).update({ lockDate: Date.now() - 1000 });
    expect(await code(manage({ data: { poolId: id, entryId, action: 'delete' }, auth: ann } as never))).toBe('failed-precondition');
    await manage({ data: { poolId: id, entryId, action: 'delete' }, auth: owner } as never);
    const pool = await poolDoc(id);
    expect(pool.entries).toEqual({});
    expect(pool.participantIds).not.toContain(ANN);
  });

  it('deleting one of two entries keeps the player a participant', async () => {
    const id = await createPlayoff();
    const first = (await pick(id, ann)).entryId;
    await new Promise((r) => setTimeout(r, 5));
    await pick(id, ann);
    await manage({ data: { poolId: id, entryId: first, action: 'delete' }, auth: ann } as never);
    const pool = await poolDoc(id);
    expect(Object.keys(pool.entries)).toHaveLength(1);
    expect(pool.participantIds).toContain(ANN);
  });
});

describe('autoLockPools', () => {
  it('locks a playoff pool whose lock time has come and leaves one that is waiting', async () => {
    const due = await createPlayoff();
    const waiting = await createPlayoff();
    await db.collection('pools').doc(due).update({ lockDate: Date.now() - 1000 });
    await runAutoLock();
    expect((await poolDoc(due)).isLocked).toBe(true);
    expect((await poolDoc(waiting)).isLocked).toBe(false);
  });

  it('does not lock or touch a pool of last season', async () => {
    await db.collection('pools').doc('old').set({ type: 'NFL_PLAYOFFS', season: LAST_SEASON, isLocked: false, lockDate: Date.now() - 1000, name: 'Old' });
    await runAutoLock();
    expect((await poolDoc('old')).isLocked).toBe(false);
  });
});

describe('results reach this season\'s pools only', () => {
  const lastSeasonPool = {
    type: 'NFL_PLAYOFFS', season: LAST_SEASON, isLocked: true, teams: TEAMS,
    results: { WILD_CARD: ['GB'], SUPER_BOWL: ['GB'] },
    settings: { scoring: { roundMultipliers: { WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 } } },
    entries: { old: { id: 'old', userId: 'u-old', rankings: RANKING, totalScore: 5, tiebreaker: 40 } },
  };

  it('scores this season\'s pool, keeps paid, marks losers out, and leaves last season\'s pool as it was', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    await manage({ data: { poolId: id, entryId, action: 'togglePaid', value: true }, auth: owner } as never);
    await db.collection('pools').doc('last-season').set(lastSeasonPool);
    const { season: _s, ...noSeason } = lastSeasonPool;
    await db.collection('pools').doc('no-season').set(noSeason);

    const count = await saveAndPropagateResults(
      { results: { WILD_CARD: ['SEA', 'NE'], DIVISIONAL: ['SEA'] }, losers: ['GB'], superBowlTotal: null },
      SEASON,
    );
    expect(count).toBe(1);

    const pool = await poolDoc(id);
    expect(pool.entries[entryId].totalScore).toBe(RANKING.SEA * 1 + RANKING.NE * 1 + RANKING.SEA * 2);
    expect(pool.entries[entryId].paid).toBe(true);
    expect(pool.results.DIVISIONAL).toEqual(['SEA']);
    expect(pool.teams.find((t: Doc) => t.id === 'GB').eliminated).toBe(true);

    expect(await poolDoc('last-season')).toEqual(lastSeasonPool);
    expect(await poolDoc('no-season')).toEqual(noSeason);
    expect((await db.doc('system/playoff_results').get()).data()?.season).toBe(SEASON);
  });

  it('a second run with the same results changes nothing', async () => {
    const id = await createPlayoff();
    await pick(id, ann);
    const stored = { results: { WILD_CARD: ['SEA'] }, losers: [], superBowlTotal: null };
    await saveAndPropagateResults(stored, SEASON);
    const first = await db.collection('pools').doc(id).get();
    await saveAndPropagateResults(stored, SEASON);
    const second = await db.collection('pools').doc(id).get();
    expect(second.data()).toEqual(first.data());
    expect(second.updateTime?.toMillis()).toBe(first.updateTime?.toMillis());
  });

  it('refuses picks while the field is only part saved', async () => {
    const id = await createPlayoff();
    const ten = TEAMS.slice(0, 10);
    await db.collection('pools').doc(id).update({ teams: ten });
    const ranking = Object.fromEntries(ten.map((t, i) => [t.id, 10 - i]));
    expect(await code(pick(id, ann, { rankings: ranking }))).toBe('failed-precondition');
  });

  // codex r2: the season's document is written before the pools are brought
  // in line. In that gap the pool's own results are still empty.
  it('closes picks and owner deletes as soon as the season has a result, before the pool has it', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    await db.doc('system/playoff_results').set({ season: SEASON, results: { WILD_CARD: ['SEA'] } });
    expect((await poolDoc(id)).results).toEqual({});

    expect(await code(pick(id, bob))).toBe('failed-precondition');
    expect(await code(pick(id, ann, { entryId }))).toBe('failed-precondition');
    expect(await code(manage({ data: { poolId: id, entryId, action: 'delete' }, auth: ann } as never))).toBe('failed-precondition');
    // The commissioner may still remove an entry.
    expect(await code(manage({ data: { poolId: id, entryId, action: 'delete' }, auth: owner } as never))).toBe('ok');
  });

  it('last season\'s results document does not close this season\'s picks', async () => {
    const id = await createPlayoff();
    await db.doc('system/playoff_results').set({ season: LAST_SEASON, results: { WILD_CARD: ['SEA'] } });
    expect(await code(pick(id, ann))).toBe('ok');
  });

  // Greptile, PR #828: the score is written as `entries.<id>.totalScore`. An
  // entry deleted between the read and the write must stay deleted, and not
  // come back as an object that holds a score and nothing else.
  it('does not bring back an entry that is deleted while the scores are written', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    const ref = db.collection('pools').doc(id);
    const stored = { results: { WILD_CARD: ['SEA'] }, losers: [], superBowlTotal: null };

    let deleted: Promise<unknown> | null = null;
    await propagateResultsToPool(ref, stored, async () => {
      // Started between the read and the write, once (the transaction may
      // run again). The delete is given time to land: with no transaction it
      // lands here, and the write that follows brings the entry back. With a
      // transaction it either waits for the commit or makes this run again.
      deleted ??= manage({ data: { poolId: id, entryId, action: 'delete' }, auth: owner } as never) as Promise<unknown>;
      await Promise.race([deleted, new Promise((resolve) => setTimeout(resolve, 1500))]);
    });
    await deleted;

    const pool = await poolDoc(id);
    expect(pool.entries[entryId]).toBeUndefined();
    expect(pool.results).toEqual({ WILD_CARD: ['SEA'] });
  });

  // codex r2: a run that saved the results and then failed part-way through
  // the pools leaves some pools behind, with nothing new in the feed to
  // trigger another save. The repair pass must not depend on new results.
  it('brings a pool that was left behind in line, and writes nothing when all are in line', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    const stored = { results: { WILD_CARD: ['SEA'] }, losers: ['GB'], superBowlTotal: null };
    await db.doc('system/playoff_results').set({ ...stored, season: SEASON });

    expect(await propagatePlayoffResults(stored, SEASON)).toEqual({ pools: 1, written: 1 });
    const pool = await poolDoc(id);
    expect(pool.entries[entryId].totalScore).toBe(RANKING.SEA);
    expect(pool.results).toEqual({ WILD_CARD: ['SEA'] });
    expect(await propagatePlayoffResults(stored, SEASON)).toEqual({ pools: 1, written: 0 });
  });
});

describe('syncPlayoffPools', () => {
  it('copies the saved field onto this season\'s pools only', async () => {
    await db.doc('config/playoffs').delete();
    const id = await createPlayoff();
    expect((await poolDoc(id)).teams).toEqual([]);
    await db.collection('pools').doc('last-season').set({ type: 'NFL_PLAYOFFS', season: LAST_SEASON, teams: [{ id: 'CLE' }] });

    await db.doc('config/playoffs').set({ teams: TEAMS, season: SEASON });
    const res = (await syncTeams({ data: {}, auth: superAdmin } as never)) as Doc;
    expect(res.count).toBe(1);
    expect((await poolDoc(id)).teams.map((t: Doc) => t.id)).toEqual(IDS);
    expect((await poolDoc('last-season')).teams).toEqual([{ id: 'CLE' }]);
  });

  it('refuses to copy a field saved for another season', async () => {
    await db.doc('config/playoffs').set({ teams: TEAMS, season: LAST_SEASON });
    expect(await code(syncTeams({ data: {}, auth: superAdmin } as never))).toBe('failed-precondition');
  });
});

// PR 3 (C8). The pool document is readable by anyone with its link, so the
// picks are kept off it until they close.
describe('picks are private until they close', () => {
  const reversed = Object.fromEntries(IDS.map((t, i) => [t, i + 1]));
  const noPicksOnPool = (pool: Doc) => {
    for (const entry of Object.values(pool.entries as Record<string, Doc>)) {
      expect(entry).not.toHaveProperty('rankings');
      expect(entry).not.toHaveProperty('tiebreaker');
    }
    expect(JSON.stringify(pool)).not.toContain('"rankings"');
  };

  it('a new pool is marked not revealed', async () => {
    expect((await poolDoc(await createPlayoff())).picksRevealed).toBe(false);
  });

  it('a pick and an edit put no rankings and no tiebreaker on the pool document', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    noPicksOnPool(await poolDoc(id));
    expect(await picksOf(id, entryId)).toMatchObject({ userId: ANN, rankings: RANKING, tiebreaker: 44 });

    await pick(id, ann, { entryId, rankings: reversed, tiebreaker: 51 });
    const pool = await poolDoc(id);
    noPicksOnPool(pool);
    expect(pool.picksRevealed).toBe(false);
    expect(await picksOf(id, entryId)).toMatchObject({ userId: ANN, rankings: reversed, tiebreaker: 51 });
  });

  it('an edit takes rankings an older build left on the pool document off it', async () => {
    const id = await createPlayoff();
    await db.collection('pools').doc(id).update({
      picksRevealed: admin.firestore.FieldValue.delete(),
      entries: { old1: { id: 'old1', userId: ANN, userName: 'Ann', rankings: RANKING, tiebreaker: 40, totalScore: 0, submittedAt: 1 } },
    });
    await pick(id, ann, { entryId: 'old1', rankings: reversed, tiebreaker: 51 });
    const pool = await poolDoc(id);
    noPicksOnPool(pool);
    expect(pool.picksRevealed).toBe(false);
    expect((await picksOf(id, 'old1'))?.rankings).toEqual(reversed);
  });

  it('deleting an entry deletes its picks document', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    const keep = (await pick(id, bob)).entryId;
    await manage({ data: { poolId: id, entryId, action: 'delete' }, auth: ann } as never);
    expect(await picksOf(id, entryId)).toBeUndefined();
    expect(await picksOf(id, keep)).toBeDefined();
  });

  it('the auto-lock reveals the picks in the same write as the lock', async () => {
    const id = await createPlayoff();
    const a = (await pick(id, ann)).entryId;
    const b = (await pick(id, bob, { rankings: reversed, tiebreaker: 30 })).entryId;
    await db.collection('pools').doc(id).update({ lockDate: Date.now() - 1000 });
    await runAutoLock();
    const pool = await poolDoc(id);
    expect(pool.isLocked).toBe(true);
    expect(pool.picksRevealed).toBe(true);
    expect(pool.entries[a]).toMatchObject({ rankings: RANKING, tiebreaker: 44, userId: ANN });
    expect(pool.entries[b]).toMatchObject({ rankings: reversed, tiebreaker: 30, userId: BOB });
  });

  it('the commissioner\'s lock reveals the picks, and an open pool is not revealed', async () => {
    const id = await createPlayoff();
    const open = await createPlayoff();
    const a = (await pick(id, ann)).entryId;
    await pick(open, ann);
    await commissionerLock(id);
    const pool = await poolDoc(id);
    expect(pool.picksRevealed).toBe(true);
    expect(pool.entries[a].rankings).toEqual(RANKING);
    expect(pool.entries[a].tiebreaker).toBe(44);

    expect(await revealPlayoffPicks(db.collection('pools').doc(open))).toBe(false);
    noPicksOnPool(await poolDoc(open));
  });

  it('a revealed pool stays closed when the commissioner unlocks it', async () => {
    const id = await createPlayoff();
    const entryId = (await pick(id, ann)).entryId;
    await commissionerLock(id);
    await db.collection('pools').doc(id).update({ isLocked: false });
    expect(await code(pick(id, bob))).toBe('failed-precondition');
    expect(await code(pick(id, ann, { entryId, rankings: reversed }))).toBe('failed-precondition');
    expect((await poolDoc(id)).entries[entryId].rankings).toEqual(RANKING);
  });

  it('the first result reveals the picks and scores them in one run', async () => {
    const id = await createPlayoff();
    const a = (await pick(id, ann)).entryId;
    const b = (await pick(id, bob, { rankings: reversed })).entryId;
    await saveAndPropagateResults({ results: { WILD_CARD: ['SEA', 'NE'] }, losers: [], superBowlTotal: null }, SEASON);
    const pool = await poolDoc(id);
    expect(pool.picksRevealed).toBe(true);
    expect(pool.entries[a].rankings).toEqual(RANKING);
    expect(pool.entries[a].totalScore).toBe(RANKING.SEA + RANKING.NE);
    expect(pool.entries[b].rankings).toEqual(reversed);
    expect(pool.entries[b].totalScore).toBe(reversed.SEA + reversed.NE);
    expect(pool.entries[a].totalScore).toBeGreaterThan(0);
  });

  it('results after a reveal score the revealed picks', async () => {
    const id = await createPlayoff();
    const a = (await pick(id, ann)).entryId;
    await db.collection('pools').doc(id).update({ lockDate: Date.now() - 1000 });
    await runAutoLock();
    await saveAndPropagateResults({ results: { WILD_CARD: ['SEA'], DIVISIONAL: ['SEA'] }, losers: [], superBowlTotal: null }, SEASON);
    expect((await poolDoc(id)).entries[a].totalScore).toBe(RANKING.SEA * 3);
  });

  it('a results reset with no result does not reveal an open pool', async () => {
    const id = await createPlayoff();
    await pick(id, ann);
    await propagateResultsToPool(db.collection('pools').doc(id), { results: {}, losers: [], superBowlTotal: null });
    const pool = await poolDoc(id);
    expect(pool.picksRevealed).toBe(false);
    noPicksOnPool(pool);
  });

  it('a reveal runs once: a second one writes nothing', async () => {
    const id = await createPlayoff();
    await pick(id, ann);
    const ref = db.collection('pools').doc(id);
    await ref.update({ isLocked: true });
    expect(await revealPlayoffPicks(ref)).toBe(true);
    const first = await ref.get();
    expect(await revealPlayoffPicks(ref)).toBe(false);
    await runAutoLock();
    const second = await ref.get();
    expect(second.data()).toEqual(first.data());
    expect(second.updateTime?.toMillis()).toBe(first.updateTime?.toMillis());
  });

  it('the lock job reveals a locked pool that a missed trigger left unrevealed', async () => {
    const id = await createPlayoff();
    const a = (await pick(id, ann)).entryId;
    await db.collection('pools').doc(id).update({ isLocked: true });
    expect((await poolDoc(id)).picksRevealed).toBe(false);
    await runAutoLock();
    const pool = await poolDoc(id);
    expect(pool.picksRevealed).toBe(true);
    expect(pool.entries[a].rankings).toEqual(RANKING);
  });

  it('does not bring back an entry that is deleted while the picks are revealed', async () => {
    const id = await createPlayoff();
    const gone = (await pick(id, ann)).entryId;
    const kept = (await pick(id, bob)).entryId;
    const ref = db.collection('pools').doc(id);
    await ref.update({ isLocked: true });

    let deleted: Promise<unknown> | null = null;
    await revealPlayoffPicks(ref, async () => {
      deleted ??= manage({ data: { poolId: id, entryId: gone, action: 'delete' }, auth: owner } as never) as Promise<unknown>;
      await Promise.race([deleted, new Promise((resolve) => setTimeout(resolve, 1500))]);
    });
    await deleted;

    const pool = await poolDoc(id);
    expect(pool.entries[gone]).toBeUndefined();
    expect(pool.entries[kept].rankings).toEqual(RANKING);
    expect(pool.picksRevealed).toBe(true);
  });

  it('a picks document with no entry is not put on the pool', async () => {
    const id = await createPlayoff();
    const ref = db.collection('pools').doc(id);
    await ref.collection('playoffPicks').doc('ghost').set({ userId: BOB, rankings: RANKING, tiebreaker: 1 });
    await ref.update({ isLocked: true });
    await revealPlayoffPicks(ref);
    const pool = await poolDoc(id);
    expect(pool.picksRevealed).toBe(true);
    expect(pool.entries).toEqual({});
  });
});
