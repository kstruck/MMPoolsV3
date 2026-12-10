import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';

/**
 * AI GRADING HELP against the emulator (PLAN-PROPS-AI-GRADE-SUGGEST).
 *
 * What it pins: who may ask; every refusal; the caps, also when calls arrive
 * together; that a successful call writes NOTHING to the pool, a question or
 * a card; that nothing is returned on a pool that changed during the call;
 * and that `gradeProp` with a fingerprint grades only the question the
 * commissioner read. The feed and the model are stand-ins; no network.
 */

import { gradeProp } from '../../propBets';
import { runSuggestPropGrades, SUGGEST_LIMITS, USAGE_COLLECTION, type SuggestDeps } from '../../propGradeSuggest';
import { propQuestionFingerprint, summaryGameDate } from '../../lib/propGradeFacts';
import { AIProviderError } from '../../lib/aiProviderError';
import type { GameSummaryOutcome } from '../../lib/espnGameSummary';

const test = ftest();
const db = admin.firestore();
const grade = test.wrap(gradeProp);

type Doc = Record<string, any>;

const OWNER = 'gs-owner';
const MANAGER = 'gs-manager';
const ANN = 'gs-ann';
const OTHER = 'gs-other-owner';
const ADMIN = 'gs-admin';
const FAKE_ADMIN = 'gs-fake-admin';
const GAME = '401772988';
const auth = (uid: string, extra: Doc = {}) => ({ uid, token: { name: uid, email: `${uid}@example.com`, ...extra } });
const req = (uid: string | null, extra: Doc = {}) => ({ auth: uid ? auth(uid, extra) : undefined }) as never;

const poolRef = (id: string) => db.collection('pools').doc(id);
const poolDoc = async (id: string): Promise<Doc> => (await poolRef(id).get()).data() as Doc;
const cardsOf = async (id: string): Promise<Doc[]> =>
  (await poolRef(id).collection('propCards').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const usageDocs = async (): Promise<Record<string, Doc>> =>
  Object.fromEntries((await db.collection(USAGE_COLLECTION).get()).docs.map((d) => [d.id, d.data()]));
const caught = async (p: Promise<unknown>): Promise<{ code: string; message: string; details?: Doc }> => {
  try { await p; return { code: 'ok', message: 'ok' }; } catch (e) {
    const err = e as { code?: string; message?: string; details?: Doc };
    return { code: err.code ?? 'unknown', message: err.message ?? String(e), details: err.details };
  }
};

const QUESTIONS = [
  { id: 'q_win', text: 'Who wins?', options: ['Chiefs', 'Eagles'], points: 1 },
  { id: 'q_first', text: 'First score?', options: ['TD', 'FG', 'Safety'], points: 3 },
  { id: 'q_toss', text: 'Coin toss?', options: ['Heads', 'Tails'], points: 1 },
];

async function makePool(id: string, over: Doc = {}): Promise<string> {
  await poolRef(id).set({
    // No `gameId`: the create wizard stores only the team names.
    type: 'PROPS', name: 'Side Hustle', ownerId: OWNER, managerUid: MANAGER, isLocked: true, propCardCount: 1,
    homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles',
    props: { enabled: true, cost: 5, maxCards: 2, questions: QUESTIONS },
    ...over,
  });
  await poolRef(id).collection('propCards').doc('c1').set({ userId: ANN, userName: 'Ann', purchasedAt: 1, answers: { q_win: 0, q_first: 0, q_toss: 0 }, score: 0 });
  return id;
}

const SUMMARY = {
  header: { id: GAME, competitions: [{ status: { type: { completed: true } }, competitors: [
    { homeAway: 'home', score: '27', team: { displayName: 'Kansas City Chiefs' } },
    { homeAway: 'away', score: '24', team: { displayName: 'Philadelphia Eagles' } },
  ] }] },
  scoringPlays: [{ period: { number: 1 }, text: 'Kelce 8 Yd pass from Mahomes', scoringType: { displayName: 'Touchdown' } }],
};
const found = (final = true): GameSummaryOutcome => ({ kind: 'found', summary: SUMMARY, final });
const ANSWER = {
  suggestions: [
    { questionId: 'q_win', optionIndex: 0, confidence: 'high', reason: 'Final score 27-24.' },
    { questionId: 'q_first', optionIndex: 0, confidence: 'high', reason: 'First scoring play was a touchdown.' },
    { questionId: 'q_toss', optionIndex: -1, confidence: 'low', reason: 'The coin toss is not in the facts.' },
  ],
};

let clock = 1_800_000_000_000;
/** After every time a test uses, so a pool with this lock time is open. */
const FAR_FUTURE = 4_000_000_000_000;
/** Each call gets its own time, 30 s on, so the 20 s gap never blocks a test that is not about it. */
function deps(over: Partial<SuggestDeps> = {}): SuggestDeps & { fetchSummary: ReturnType<typeof vi.fn>; ask: ReturnType<typeof vi.fn> } {
  clock += 30_000;
  const at = clock;
  return {
    fetchSummary: vi.fn(async () => found()),
    ask: vi.fn(async () => ANSWER),
    now: () => at,
    ...over,
  } as never;
}
const suggest = (poolId: string, uid: string | null, d: SuggestDeps = deps(), extra: Doc = {}) =>
  runSuggestPropGrades({ poolId, gameId: GAME }, req(uid, extra), d);

beforeEach(async () => {
  for (const col of ['pools', 'users', USAGE_COLLECTION]) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => db.recursiveDelete(d.ref)));
  }
  await db.doc('system/config').set({ propGradeSuggest: admin.firestore.FieldValue.delete() }, { merge: true });
  await db.collection('users').doc(ADMIN).set({ role: 'SUPER_ADMIN' });
  await db.collection('users').doc(FAKE_ADMIN).set({ role: 'USER' });
});

afterAll(() => test.cleanup());

describe('suggestPropGrades: who may ask', () => {
  it('allows the owner, the manager and a confirmed super admin', async () => {
    const id = await makePool('p1');
    expect((await suggest(id, OWNER)).suggestions).toHaveLength(3);
    expect((await suggest(id, MANAGER)).suggestions).toHaveLength(3);
    expect((await suggest(id, ADMIN, deps(), { role: 'SUPER_ADMIN' })).suggestions).toHaveLength(3);
  });

  it('refuses a player, another pool\'s commissioner and a token that only claims super admin, with no feed read', async () => {
    const id = await makePool('p1');
    await makePool('p2', { ownerId: OTHER, managerUid: null });
    for (const [uid, extra] of [[ANN, {}], [OTHER, {}], [FAKE_ADMIN, { role: 'SUPER_ADMIN' }]] as const) {
      const d = deps();
      expect((await caught(suggest(id, uid, d, extra))).code).toBe('permission-denied');
      expect(d.fetchSummary).not.toHaveBeenCalled();
      expect(d.ask).not.toHaveBeenCalled();
    }
    expect(await usageDocs()).toEqual({});
  });
});

describe('suggestPropGrades: refusals', () => {
  const refused = async (id: string, d: SuggestDeps = deps()) => {
    const res = await caught(suggest(id, OWNER, d));
    return { ...res, asked: (d.ask as ReturnType<typeof vi.fn>).mock.calls.length, fetched: (d.fetchSummary as ReturnType<typeof vi.fn>).mock.calls.length };
  };

  it('the off switch', async () => {
    const id = await makePool('p1');
    await db.doc('system/config').set({ propGradeSuggest: { enabled: false } }, { merge: true });
    expect(await refused(id)).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/switched off/), fetched: 0, asked: 0 });
  });

  it('a pool that does not exist, has no props, is open, or has no game', async () => {
    expect((await refused('nope')).code).toBe('not-found');
    expect((await refused(await makePool('a', { props: { enabled: false, questions: QUESTIONS }, type: 'SQUARES' }))).message).toMatch(/no Side Hustle/);
    expect((await refused(await makePool('b', { isLocked: false, lockDate: FAR_FUTURE }))).message).toMatch(/Picks are still open/);
    // A pool that stores a game id is read from that game only.
    expect((await refused(await makePool('c', { gameId: '401000001' }))).message).toMatch(/linked to a different game/);
    expect((await caught(suggest(await makePool('d', { gameId: GAME }), OWNER))).code).toBe('ok');
    expect((await suggest(await makePool('e', { gameId: GAME }), OWNER)).game).toMatchObject({ id: GAME, linked: true });
    expect((await caught(runSuggestPropGrades({ poolId: 'd', gameId: 'abc' }, req(OWNER), deps()))).code).toBe('invalid-argument');
  });

  it('every question graded or void already', async () => {
    const id = await makePool('p1', { props: { enabled: true, questions: [{ ...QUESTIONS[0], correctOption: 0 }, { ...QUESTIONS[1], void: true }] } });
    expect(await refused(id)).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/graded already/), fetched: 0 });
  });

  it('the feed: unreachable, not found, too large, not final. None charges a run', async () => {
    const id = await makePool('p1');
    const cases: [GameSummaryOutcome, string, RegExp][] = [
      [{ kind: 'unreachable' }, 'unavailable', /did not answer/],
      [{ kind: 'not-found' }, 'failed-precondition', /was not found/],
      [{ kind: 'too-large' }, 'failed-precondition', /too large/],
      [found(false), 'failed-precondition', /not final yet/],
    ];
    for (const [outcome, code, message] of cases) {
      const res = await refused(id, deps({ fetchSummary: vi.fn(async () => outcome) }));
      expect(res).toMatchObject({ code, message: expect.stringMatching(message), asked: 0, fetched: 1 });
    }
    const usage = await usageDocs();
    expect(usage.pool_p1.runs).toBeUndefined();
    expect(Object.values(usage).some((u) => u.runs)).toBe(false);
    expect(Object.values(usage).filter((u) => u.attempts).map((u) => u.attempts)).toEqual([4, 4]);
  });

  it('questions too long for the model: not sent, and reported', async () => {
    const long = { id: 'q_long', text: 'Q'.repeat(301), options: ['a', 'b'] };
    const id = await makePool('p1', { props: { enabled: true, questions: [QUESTIONS[0], long] } });
    const d = deps();
    const res = await suggest(id, OWNER, d);
    expect(res.tooLong).toEqual(['q_long']);
    expect(d.ask.mock.calls[0][0].questions.map((q: Doc) => q.id)).toEqual(['q_win']);
    // The paid call is attributed to this pool and caller (PLAN-COST-CONTROLS Phase 1.3).
    expect(d.ask.mock.calls[0][1]).toEqual({ feature: 'ai.propGrade', poolId: id, userId: OWNER });
    const onlyLong = await makePool('p2', { props: { enabled: true, questions: [long] } });
    expect(await refused(onlyLong)).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/too long/), asked: 0 });
  });

  it('a second attempt on the same pool inside 20 seconds', async () => {
    const id = await makePool('p1');
    const first = deps();
    await suggest(id, OWNER, first);
    const soon = deps({ now: () => first.now() + SUGGEST_LIMITS.attemptGapMs - 1 });
    expect(await refused(id, soon)).toMatchObject({ code: 'resource-exhausted', message: expect.stringMatching(/Wait a few seconds/), fetched: 0 });
    const later = deps({ now: () => first.now() + SUGGEST_LIMITS.attemptGapMs });
    expect((await suggest(id, OWNER, later)).runsLeft).toBe(SUGGEST_LIMITS.runsPerPool - 2);
  });

  it('a provider failure says so with its reason, charges the run and writes nothing else', async () => {
    const id = await makePool('p1');
    const before = await poolDoc(id);
    const res = await caught(suggest(id, OWNER, deps({ ask: vi.fn(async () => { throw new AIProviderError('BILLING_ERROR', 'no credit'); }) })));
    expect(res).toMatchObject({ code: 'unavailable', message: expect.stringMatching(/AI service is not available/), details: { reason: 'BILLING_ERROR', runsLeft: SUGGEST_LIMITS.runsPerPool - 1 } });
    expect((await usageDocs()).pool_p1.runs).toBe(1);
    expect(await poolDoc(id)).toEqual(before);
    expect((await poolRef(id).collection('audit').get()).size).toBe(0);
    const plain = await caught(suggest(id, OWNER, deps({ ask: vi.fn(async () => { throw new Error('boom'); }) })));
    expect(plain.details).toMatchObject({ reason: 'UNKNOWN', runsLeft: expect.any(Number) });
  });
});

describe('suggestPropGrades: caps', () => {
  it('the pool cap, also when calls arrive together', async () => {
    const id = await makePool('p1');
    // Each call passes the attempt gate in turn and then waits at the feed.
    // All nine are let go together, so the nine reservations race.
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const pending: Promise<{ code: string }>[] = [];
    for (let i = 0; i < 9; i++) {
      let arrived!: () => void;
      const atFeed = new Promise<void>((r) => { arrived = r; });
      pending.push(caught(suggest(id, OWNER, deps({ fetchSummary: vi.fn(async () => { arrived(); await gate; return found(); }) }))));
      await atFeed;
    }
    release();
    const results = await Promise.all(pending);
    expect(results.filter((r) => r.code === 'ok')).toHaveLength(SUGGEST_LIMITS.runsPerPool);
    expect(results.filter((r) => r.code === 'resource-exhausted')).toHaveLength(9 - SUGGEST_LIMITS.runsPerPool);
    expect((await usageDocs()).pool_p1.runs).toBe(SUGGEST_LIMITS.runsPerPool);
    const d = deps();
    const before = await usageDocs();
    expect(await caught(suggest(id, OWNER, d))).toMatchObject({ code: 'resource-exhausted', message: expect.stringMatching(/used its 5 AI grading runs/), details: { runsLeft: 0 } });
    expect(d.ask).not.toHaveBeenCalled();
    // A pool with no run left reads no feed and charges no attempt.
    expect(d.fetchSummary).not.toHaveBeenCalled();
    expect(await usageDocs()).toEqual(before);
  });

  it('the project day cap, across several pools at once', async () => {
    const first = deps();
    const day = `day_${new Date(first.now()).toISOString().slice(0, 10)}`;
    await db.collection(USAGE_COLLECTION).doc(day).set({ runs: SUGGEST_LIMITS.runsPerDay - 2 });
    const ids = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => makePool(`pool-${n}`)));
    const asks = ids.map(() => vi.fn(async () => ANSWER));
    const results = await Promise.all(ids.map((id, i) => caught(suggest(id, OWNER, deps({ now: first.now, ask: asks[i] })))));
    expect(results.filter((r) => r.code === 'ok')).toHaveLength(2);
    expect(asks.filter((a) => a.mock.calls.length > 0)).toHaveLength(2);
    expect((await usageDocs())[day].runs).toBe(SUGGEST_LIMITS.runsPerDay);
  });

  it('the caller\'s day cap', async () => {
    const first = deps();
    const day = `day_${new Date(first.now()).toISOString().slice(0, 10)}`;
    await db.collection(USAGE_COLLECTION).doc(`${day}_${OWNER}`).set({ runs: SUGGEST_LIMITS.runsPerCallerPerDay });
    const id = await makePool('p1');
    const d = deps({ now: first.now });
    expect((await caught(suggest(id, OWNER, d))).code).toBe('resource-exhausted');
    expect(d.ask).not.toHaveBeenCalled();
    expect(d.fetchSummary).not.toHaveBeenCalled();
    // Another commissioner of the same pool is not held by the owner's count.
    expect((await caught(suggest(id, MANAGER, deps({ now: () => first.now() + 60_000 })))).code).toBe('ok');
  });

  it('a caller at the attempt limit causes zero feed reads, on any pool', async () => {
    const first = deps();
    const day = `day_${new Date(first.now()).toISOString().slice(0, 10)}`;
    await db.collection(USAGE_COLLECTION).doc(`${day}_${OWNER}`).set({ attempts: SUGGEST_LIMITS.attemptsPerCallerPerDay });
    for (const id of [await makePool('p1'), await makePool('p2')]) {
      const d = deps({ now: first.now });
      expect((await caught(suggest(id, OWNER, d))).code).toBe('resource-exhausted');
      expect(d.fetchSummary).not.toHaveBeenCalled();
    }
    await db.collection(USAGE_COLLECTION).doc(`${day}_${OWNER}`).delete();
    await db.collection(USAGE_COLLECTION).doc(day).set({ attempts: SUGGEST_LIMITS.attemptsPerDay });
    const d = deps({ now: first.now });
    expect((await caught(suggest(await makePool('p3'), OWNER, d))).code).toBe('resource-exhausted');
    expect(d.fetchSummary).not.toHaveBeenCalled();
  });
});

describe('suggestPropGrades: what it returns and what it writes', () => {
  it('returns the game, the checked suggestions and a fingerprint; sends only open questions', async () => {
    const id = await makePool('p1', { props: { enabled: true, questions: [...QUESTIONS, { id: 'q_done', text: 'Done?', options: ['y', 'n'], correctOption: 1 }] } });
    const d = deps();
    const res = await suggest(id, OWNER, d);
    expect(res.game).toEqual({ id: GAME, linked: false, date: summaryGameDate(SUMMARY), away: 'Philadelphia Eagles', home: 'Kansas City Chiefs', awayScore: '24', homeScore: '27' });
    expect(res.runsLeft).toBe(SUGGEST_LIMITS.runsPerPool - 1);
    expect(res.teamsMatch).toBe(true);
    expect(res.suggestions).toEqual([
      { questionId: 'q_win', optionIndex: 0, confidence: 'high', reason: 'Final score 27-24.', fingerprint: propQuestionFingerprint(QUESTIONS[0]), text: QUESTIONS[0].text, options: QUESTIONS[0].options },
      { questionId: 'q_first', optionIndex: 0, confidence: 'high', reason: 'First scoring play was a touchdown.', fingerprint: propQuestionFingerprint(QUESTIONS[1]), text: QUESTIONS[1].text, options: QUESTIONS[1].options },
      { questionId: 'q_toss', optionIndex: null, confidence: 'low', reason: 'The coin toss is not in the facts.', fingerprint: propQuestionFingerprint(QUESTIONS[2]), text: QUESTIONS[2].text, options: QUESTIONS[2].options },
    ]);
    const sent = d.ask.mock.calls[0][0];
    expect(sent.questions).toEqual(QUESTIONS.map(({ id: qid, text, options }) => ({ id: qid, text, options })));
    expect(sent.facts.home.score).toBe('27');
    expect(d.fetchSummary).toHaveBeenCalledWith(GAME);
  });

  it('drops what the model made up: an unknown question and an answer outside the options', async () => {
    const id = await makePool('p1');
    const res = await suggest(id, OWNER, deps({ ask: vi.fn(async () => ({ suggestions: [
      { questionId: 'q_ghost', optionIndex: 0, confidence: 'high', reason: 'x' },
      { questionId: 'q_win', optionIndex: 7, confidence: 'high', reason: 'x' },
      { questionId: 'q_first', optionIndex: 2, confidence: 'low', reason: 'ok' },
    ] })) }));
    expect(res.suggestions.map((s) => [s.questionId, s.optionIndex])).toEqual([['q_first', 2]]);
  });

  it('THE WRITE ALLOWLIST: the pool, every question and every card are unchanged; only usage and one audit event are new', async () => {
    const id = await makePool('p1');
    const poolBefore = await poolDoc(id);
    const cardsBefore = await cardsOf(id);
    const collectionsBefore = (await db.listCollections()).map((c) => c.id).sort();
    await suggest(id, OWNER);
    expect(await poolDoc(id)).toEqual(poolBefore);
    expect(await cardsOf(id)).toEqual(cardsBefore);
    expect((await poolRef(id).listCollections()).map((c) => c.id).sort()).toEqual(['audit', 'propCards']);
    expect((await db.listCollections()).map((c) => c.id).sort()).toEqual([...new Set([...collectionsBefore, USAGE_COLLECTION])].sort());
    const audit = (await poolRef(id).collection('audit').get()).docs.map((d) => d.data());
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ type: 'PROP_GRADES_SUGGESTED', payload: { asked: 3, suggested: 2, high: 2, tooLong: 0 } });
    // The audit event holds counts, never an answer.
    expect(JSON.stringify(audit[0])).not.toMatch(/optionIndex|Final score|touchdown/i);
    expect(Object.keys(await usageDocs()).sort()).toEqual(expect.arrayContaining(['pool_p1']));
  });
});

describe('suggestPropGrades: the pool changed during the call', () => {
  /** A model stand-in that changes the pool before it answers. */
  const during = (change: () => Promise<unknown>) => deps({ ask: vi.fn(async () => { await change(); return ANSWER; }) });

  it('picks reopened: refused, nothing returned', async () => {
    const id = await makePool('p1');
    const res = await caught(suggest(id, OWNER, during(() => poolRef(id).update({ isLocked: false, lockDate: FAR_FUTURE }))));
    expect(res).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/Picks are still open/) });
  });

  it('the caller lost the role: refused', async () => {
    const id = await makePool('p1');
    const res = await caught(suggest(id, MANAGER, during(() => poolRef(id).update({ managerUid: null }))));
    expect(res.code).toBe('permission-denied');
  });

  it('the switch went off: refused', async () => {
    const id = await makePool('p1');
    const res = await caught(suggest(id, OWNER, during(() => db.doc('system/config').set({ propGradeSuggest: { enabled: false } }, { merge: true }))));
    expect(res.message).toMatch(/switched off/);
  });

  it('the pool was linked to another game: refused', async () => {
    const id = await makePool('p1');
    const res = await caught(suggest(id, OWNER, during(() => poolRef(id).update({ gameId: '401000001' }))));
    expect(res).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/linked to a different game/) });
  });

  it('the pool\'s game link was removed, or added, meanwhile: refused', async () => {
    const linked = await makePool('p1', { gameId: GAME });
    const gone = await caught(suggest(linked, OWNER, during(() => poolRef(linked).update({ gameId: null }))));
    expect(gone).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/game changed while the AI was reading/) });
    expect(gone.details).toEqual({ runsLeft: SUGGEST_LIMITS.runsPerPool - 1 }); // the run was charged: the refusal says the count
    const plain = await makePool('p2');
    const added = await caught(suggest(plain, OWNER, during(() => poolRef(plain).update({ gameId: GAME }))));
    expect(added).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/game changed while the AI was reading/) });
  });

  it('warns, and does not refuse, when the game read is not the pool\'s teams', async () => {
    const id = await makePool('p1', { homeTeam: 'Dallas Cowboys', awayTeam: 'New York Giants' });
    expect((await suggest(id, OWNER)).teamsMatch).toBe(false);
    const noTeams = await makePool('p2', { homeTeam: null, awayTeam: null });
    expect((await suggest(noTeams, OWNER)).teamsMatch).toBeNull();
  });

  it('a question graded, voided, reworded or removed meanwhile loses its row; the rest stay', async () => {
    const id = await makePool('p1');
    const res = await suggest(id, OWNER, during(() => poolRef(id).update({ 'props.questions': [
      { ...QUESTIONS[0], correctOption: 1 },
      { ...QUESTIONS[1], text: 'First score of the SECOND half?' },
      QUESTIONS[2],
    ] })));
    expect(res.suggestions.map((s) => s.questionId)).toEqual(['q_toss']);
  });
});

describe('gradeProp with a fingerprint (an accepted suggestion)', () => {
  const call = (id: string, questionId: string, index: number, fingerprint?: string, linked = false) =>
    grade({ data: { poolId: id, questionId, correctOptionIndex: index, ...(fingerprint ? { expect: { fingerprint, gameId: GAME, linked } } : {}) }, auth: auth(OWNER) } as never);
  const fp = (q: Doc) => propQuestionFingerprint(q);

  it('grades and rescores when the question is the one that was read', async () => {
    const id = await makePool('p1');
    await call(id, 'q_first', 0, fp(QUESTIONS[1]));
    expect((await poolDoc(id)).props.questions[1].correctOption).toBe(0);
    expect((await cardsOf(id))[0].score).toBe(3);
  });

  it('refuses a question graded or voided meanwhile, and leaves it as it was', async () => {
    const id = await makePool('p1');
    await call(id, 'q_win', 1); // someone grades it by hand
    expect(await caught(call(id, 'q_win', 0, fp(QUESTIONS[0])))).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/graded while you were reading/) });
    expect((await poolDoc(id)).props.questions[0].correctOption).toBe(1);
    await grade({ data: { poolId: id, questionId: 'q_toss', action: 'void' }, auth: auth(OWNER) } as never);
    expect((await caught(call(id, 'q_toss', 0, fp(QUESTIONS[2])))).message).toMatch(/graded while you were reading/);
    expect((await poolDoc(id)).props.questions[2].void).toBe(true);
  });

  it('refuses when only the wording changed or an option moved', async () => {
    const reworded = await makePool('p1', { props: { enabled: true, questions: [{ ...QUESTIONS[0], text: 'Who LOSES?' }] } });
    expect((await caught(call(reworded, 'q_win', 0, fp(QUESTIONS[0])))).message).toMatch(/This question changed/);
    const reordered = await makePool('p2', { props: { enabled: true, questions: [{ ...QUESTIONS[0], options: ['Eagles', 'Chiefs'] }] } });
    expect((await caught(call(reordered, 'q_win', 0, fp(QUESTIONS[0])))).message).toMatch(/This question changed/);
    for (const id of [reworded, reordered]) {
      expect((await poolDoc(id)).props.questions[0]).not.toHaveProperty('correctOption');
      expect((await cardsOf(id))[0].score).toBe(0);
    }
  });

  it('on a pool that stores its game: the suggestion must be from the game the pool is linked to now', async () => {
    const same = await makePool('p1', { gameId: GAME });
    await call(same, 'q_win', 0, fp(QUESTIONS[0]), true);
    expect((await poolDoc(same)).props.questions[0].correctOption).toBe(0);
    const relinked = await makePool('p2', { gameId: '401000001' });
    expect(await caught(call(relinked, 'q_win', 0, fp(QUESTIONS[0]), true))).toMatchObject({ code: 'failed-precondition', message: expect.stringMatching(/game changed/) });
    expect((await poolDoc(relinked)).props.questions[0]).not.toHaveProperty('correctOption');
    expect((await cardsOf(relinked))[0].score).toBe(0);
  });

  it('a link that was removed, or added, after the read also refuses', async () => {
    // Read while linked; the link is gone now.
    const unlinked = await makePool('p1');
    expect((await caught(call(unlinked, 'q_win', 0, fp(QUESTIONS[0]), true))).message).toMatch(/game changed/);
    // Read while not linked; the pool stores a game now (even the same one).
    const linkedSince = await makePool('p2', { gameId: GAME });
    expect((await caught(call(linkedSince, 'q_win', 0, fp(QUESTIONS[0]), false))).message).toMatch(/game changed/);
    for (const id of [unlinked, linkedSince]) {
      expect((await poolDoc(id)).props.questions[0]).not.toHaveProperty('correctOption');
      expect((await cardsOf(id))[0].score).toBe(0);
    }
  });

  it('without a fingerprint, a regrade still works as before', async () => {
    const id = await makePool('p1');
    await call(id, 'q_win', 1);
    await call(id, 'q_win', 0);
    expect((await poolDoc(id)).props.questions[0].correctOption).toBe(0);
    expect((await cardsOf(id))[0].score).toBe(1);
  });
});
