import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

/**
 * PLAN-COST-CONTROLS Phase 1.3/1.4 — paid-provider usage attribution.
 *
 * The properties pinned here:
 *
 * 1. IT NEVER THROWS INTO ITS CALLER. This module observes paid calls; if a
 *    telemetry write can fail an AI generation or an SMS send, the observer has
 *    become a new failure mode for the thing it observes.
 * 2. NO CONTENT EVER REACHES FIRESTORE — no prompts, responses or phone
 *    numbers. The collection is retained 90 days and is SUPER_ADMIN readable.
 * 3. UNPRICED CALLS ARE COUNTED SEPARATELY, so a rollup of unknown-model calls
 *    cannot be mistaken for a cheap month (cost sums NULL as nothing).
 */

type MockDocRef = { __collection: string; __id: string };
type MockDocData = Record<string, unknown>;

const h = vi.hoisted(() => ({
  added: [] as { collection: string; doc: MockDocData }[],
  setCalls: [] as { id: string; data: MockDocData }[],
  addShouldThrow: false,
  // Lets a test replace commit() with one that is slow or that rejects late,
  // which is the only way to exercise the wait budget.
  commitImpl: undefined as undefined | (() => Promise<unknown>),
}));

vi.mock('firebase-admin', () => {
  const Timestamp = { fromMillis: (ms: number) => ({ __ts: ms }) };
  // The recorder writes BOTH docs in one batch (codex round 2, finding 3), so
  // the mock models a batch: staged writes are only visible after commit(), and
  // a failing commit must leave BOTH unrecorded.
  const firestore = Object.assign(() => ({
    batch: () => {
      const staged: { ref: MockDocRef; data: MockDocData }[] = [];
      return {
        set: (ref: MockDocRef, data: MockDocData) => { staged.push({ ref, data }); },
        commit: async () => {
          // `await` rather than `return`: every path here returns void, and a
          // value-returning branch trips TS7030 under noImplicitReturns.
          if (h.commitImpl) { await h.commitImpl(); return; }
          if (h.addShouldThrow) throw new Error('Firestore unavailable');
          for (const { ref, data } of staged) {
            if (ref.__collection === 'provider_usage_events') {
              h.added.push({ collection: ref.__collection, doc: data });
            } else {
              h.setCalls.push({ id: ref.__id, data });
            }
          }
        },
      };
    },
    collection: (name: string) => ({
      doc: (id?: string): MockDocRef => ({ __collection: name, __id: id ?? 'auto-id' }),
    }),
  }), { Timestamp });
  return { firestore, default: { firestore } };
});

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => ({ __server: true }),
    increment: (n: number) => ({ __inc: n }),
  },
}));

import {
  recordUsageEvent,
  dayKeyUTC,
  dailyAggregateId,
  USAGE_EVENTS_COLLECTION,
  RAW_EVENT_TTL_DAYS,
  DAILY_AGGREGATE_TTL_MONTHS,
  dailyAggregateExpiry,
  USAGE_WRITE_BUDGET_MS,
  USAGE_WAIT_WINDOW_MS,
  USAGE_WAIT_PER_WINDOW_MS,
  USAGE_MAX_UNWAITED_WRITES,
  USAGE_MAX_OPEN_WRITES,
  USAGE_SKIPPED_SHARE,
  droppedUsageWriteCount,
  resetUsageWriteBackoffForTests,
} from '../lib/usageEvents';

beforeEach(() => {
  h.added.length = 0;
  h.setCalls.length = 0;
  h.addShouldThrow = false;
  h.commitImpl = undefined;
  resetUsageWriteBackoffForTests();
});

describe('usageEvents — never throws into the caller', () => {
  it('resolves even when the Firestore write fails', async () => {
    h.addShouldThrow = true;
    // The assertion is simply that this does not reject.
    await expect(
      recordUsageEvent({ provider: 'claude', feature: 'ai.dispute', outcome: 'success' })
    ).resolves.toBeUndefined();
  });
});

describe('usageEvents — what gets written', () => {
  it('records a priced Claude call with its measured tokens and cost', async () => {
    await recordUsageEvent({
      provider: 'claude', feature: 'ai.dispute', outcome: 'success',
      poolId: 'p1', userId: 'u1', model: 'claude-haiku-5-5',
      inputTokens: 50_000, outputTokens: 10_000, latencyMs: 1234,
    });
    expect(h.added).toHaveLength(1);
    const { collection, doc } = h.added[0];
    expect(collection).toBe(USAGE_EVENTS_COLLECTION);
    // 50,000 in at $0.10/M + 10,000 out at $0.50/M.
    expect(doc.estimatedCostUSD).toBeCloseTo(0.01, 6);
    expect(doc.priced).toBe(true);
    expect(doc.poolId).toBe('p1');
    expect(doc.latencyMs).toBe(1234);
    expect(doc.priceCatalogVersion).toBeTruthy();
  });

  it('records an unknown model as unpriced with a NULL cost, never 0', async () => {
    await recordUsageEvent({
      provider: 'claude', feature: 'ai.dispute', outcome: 'success',
      model: 'claude-unreleased-9', inputTokens: 100, outputTokens: 100,
    });
    expect(h.added[0].doc.estimatedCostUSD).toBeNull();
    expect(h.added[0].doc.priced).toBe(false);
    // ...and the aggregate counts it, so the rollup cannot look "cheap".
    expect(h.setCalls[0].data.unpricedCalls).toEqual({ __inc: 1 });
    expect(h.setCalls[0].data.estimatedCostUSD).toEqual({ __inc: 0 });
  });

  it('stamps a TTL expiry the configured number of days out', async () => {
    const before = Date.now();
    await recordUsageEvent({ provider: 'claude', feature: 'ai.recap', outcome: 'success' });
    const expiresAt = (h.added[0].doc.expiresAt as { __ts: number }).__ts;
    const expectedMin = before + RAW_EVENT_TTL_DAYS * 24 * 60 * 60 * 1000 - 5000;
    expect(expiresAt).toBeGreaterThan(expectedMin);
  });

  it('increments the matching outcome counter only', async () => {
    await recordUsageEvent({ provider: 'courier', feature: 'sms.member', outcome: 'skipped' });
    const agg = h.setCalls[0].data;
    expect(agg.skipped).toEqual({ __inc: 1 });
    expect(agg.successes).toEqual({ __inc: 0 });
    expect(agg.errors).toEqual({ __inc: 0 });
  });
});

describe('usageEvents — unpricedCalls means UNKNOWN cost, not zero cost', () => {
  const inc = (field: string) => (h.setCalls[0].data[field] as { __inc: number }).__inc;

  it('a skipped event is not counted: no provider request was made', async () => {
    await recordUsageEvent({ provider: 'courier', feature: 'sms.member', poolId: 'p1', outcome: 'skipped', messageCount: 0, errorCode: 'killswitch_disabled' });
    expect(inc('skipped')).toBe(1);
    expect(inc('unpricedCalls'), 'a skipped send read as unknown spend').toBe(0);
  });

  it('a skipped AI call (no API key) is not counted', async () => {
    await recordUsageEvent({ provider: 'claude', feature: 'ai.winner', outcome: 'skipped', errorCode: 'not_configured' });
    expect(inc('unpricedCalls')).toBe(0);
  });

  it('a sent SMS IS counted: the catalog has no SMS price', async () => {
    await recordUsageEvent({ provider: 'courier', feature: 'sms.member', poolId: 'p1', outcome: 'success', messageCount: 1 });
    expect(inc('unpricedCalls')).toBe(1);
  });

  it('a failed AI call IS counted: whether it was billed is not known', async () => {
    await recordUsageEvent({ provider: 'claude', feature: 'ai.winner', outcome: 'error', model: 'claude-haiku-5-5', errorCode: 'HTTP_503' });
    expect(inc('unpricedCalls')).toBe(1);
  });

  it('a priced AI call is not counted', async () => {
    await recordUsageEvent({ provider: 'claude', feature: 'ai.winner', outcome: 'success', model: 'claude-haiku-5-5', inputTokens: 10, outputTokens: 10 });
    expect(inc('unpricedCalls')).toBe(0);
  });
});

describe('usageEvents — the two writes are atomic', () => {
  it('a failed commit writes NEITHER the event nor the aggregate', async () => {
    // Written as two separate awaits, the event could land while the aggregate
    // increment failed — leaving the rollup reading LOW while real calls were
    // billed. The rollup is what the Phase 2.3 breaker and the Phase 6 cost
    // card read, so an undercount there is a breaker that does not trip
    // (codex round 2, finding 3).
    h.addShouldThrow = true;
    await recordUsageEvent({
      provider: 'claude', feature: 'ai.dispute', outcome: 'success',
      model: 'claude-haiku-5-5', inputTokens: 10, outputTokens: 10,
    });
    expect(h.added, 'event must not land when the commit fails').toHaveLength(0);
    expect(h.setCalls, 'aggregate must not land when the commit fails').toHaveLength(0);
  });

  it('a successful commit writes BOTH', async () => {
    await recordUsageEvent({
      provider: 'claude', feature: 'ai.dispute', outcome: 'success',
      model: 'claude-haiku-5-5', inputTokens: 10, outputTokens: 10, poolId: 'p1',
    });
    expect(h.added).toHaveLength(1);
    expect(h.setCalls).toHaveLength(1);
  });
});

describe('usageEvents — keys', () => {
  it('day key is UTC so aggregates do not shift under DST', () => {
    // 03:30Z on Mar 9 is Mar 8 in ET; a local-time key would bucket it to the
    // 8th and make a daily rollup jump or double-count at the DST boundary.
    expect(dayKeyUTC(new Date('2026-03-09T03:30:00Z'))).toBe('2026-03-09');
  });

  it('sanitises slashes out of the feature label so the id stays one document', () => {
    // Firestore treats '/' as a path separator: an unsanitised label would
    // write to a nested collection instead of the intended aggregate doc.
    const id = dailyAggregateId('2026-08-23', 'claude', 'ai/dispute weird', 'p1');
    expect(id).not.toContain('/');
    expect(id).toBe('2026-08-23__claude__ai_dispute_weird__p1');
  });

  it('uses a placeholder for pool-less events so the id stays well-formed', () => {
    expect(dailyAggregateId('2026-08-23', 'courier', 'sms.security', null))
      .toBe('2026-08-23__courier__sms.security____none__');
  });
});

describe('usageEvents — telemetry carries no content (plan 1.4)', () => {
  it('the module never references a prompt, response or phone field', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'lib', 'usageEvents.ts'), 'utf8'
    );
    // Strip comments first: the header deliberately NAMES these words to say
    // they must never be written, and matching those would make this guard
    // pass/fail on prose rather than on the code.
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    for (const banned of ['phoneNumber', 'e164', 'prompt', 'question', 'responseText', 'facts']) {
      expect(code, `usageEvents must not handle ${banned}`).not.toContain(banned);
    }
  });
});

// D3 gives daily aggregates 24 months. The code claimed that retention in a
// comment while writing no expiry field at all, so the collection would have
// accumulated forever — found by codex round 1 on the Phase 1 re-cut. These
// pin the behaviour that makes the claim true, and in particular the part that
// is easy to get wrong: the expiry is derived from the DAY, so the repeated
// merge-increments onto one aggregate doc cannot push the window out.
describe('usageEvents — daily aggregates expire 24 months after their DAY', () => {
  it('derives the expiry from the day key, not from the clock', () => {
    const ts = dailyAggregateExpiry('2026-12-02') as unknown as { __ts: number };
    expect(ts.__ts).toBe(Date.UTC(2028, 11, 2));
    expect(DAILY_AGGREGATE_TTL_MONTHS).toBe(24);
  });

  it('is idempotent — the same day key always yields the same timestamp', () => {
    // The guard against an expiry taken from `now`: every write that touches
    // one aggregate doc must compute an identical value, or the last call of
    // the day would silently set the retention window for that day.
    const a = dailyAggregateExpiry('2026-07-04') as unknown as { __ts: number };
    const b = dailyAggregateExpiry('2026-07-04') as unknown as { __ts: number };
    expect(a.__ts).toBe(b.__ts);
    expect(a.__ts).toBe(Date.UTC(2028, 6, 4));
  });

  it('normalizes a day that has no counterpart two years on', () => {
    // 2028-02-29 + 24mo has no 2030-02-29; Date.UTC rolls it to 2030-03-01
    // rather than producing an invalid timestamp.
    const leap = dailyAggregateExpiry('2028-02-29') as unknown as { __ts: number };
    expect(leap.__ts).toBe(Date.UTC(2030, 2, 1));
  });

  it('stamps the aggregate write with that expiry', async () => {
    await recordUsageEvent({
      provider: 'claude',
      feature: 'ai.winner',
      poolId: 'pool-1',
      outcome: 'success',
      model: 'claude-haiku-5-5',
      inputTokens: 10,
      outputTokens: 20,
      latencyMs: 5,
    });
    // setCalls entries are { id, data } — the aggregate is the one write here.
    expect(h.setCalls).toHaveLength(1);
    const agg = h.setCalls[0].data;
    const dayKey = dayKeyUTC(new Date());
    const want = dailyAggregateExpiry(dayKey) as unknown as { __ts: number };
    expect((agg.expiresAt as { __ts: number }).__ts).toBe(want.__ts);
  });
});

// Every production call site awaits recordUsageEvent, so an unbounded
// batch.commit() can hold a finished AI answer or an accepted SMS open
// until the CALLER times out — the module header promises this recorder will
// not become a new way for paid calls to fail, and swallowing a rejection only
// covers half of that. Found by Greptile on the Phase 1 re-cut.
describe('usageEvents — the write has a wait budget', () => {
  it('returns once the budget elapses even if the commit never settles', async () => {
    vi.useFakeTimers();
    try {
      // A commit that never resolves: without a budget this await is forever.
      h.commitImpl = () => new Promise(() => {});
      const call = recordUsageEvent({
        provider: 'courier',
        feature: 'sms.test',
        outcome: 'success',
        messageCount: 1,
      });
      let done = false;
      void call.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS - 1);
      expect(done, 'must still be waiting just before the budget').toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await call;
      expect(done, 'must have given up once the budget elapsed').toBe(true);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('a commit that rejects AFTER the budget does not escape as a rejection', async () => {
    // The ordering that makes an unhandled rejection: we stop waiting first,
    // and the write fails afterwards with nobody left on the await.
    vi.useFakeTimers();
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      let rejectCommit: ((e: Error) => void) | undefined;
      h.commitImpl = () => new Promise((_res, rej) => { rejectCommit = rej; });
      const call = recordUsageEvent({
        provider: 'claude',
        feature: 'ai.winner',
        outcome: 'success',
        model: 'claude-haiku-5-5',
      });
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS + 1);
      await expect(call).resolves.toBeUndefined();
      rejectCommit?.(new Error('firestore unavailable'));
      await vi.advanceTimersByTimeAsync(1);
      await Promise.resolve();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  // The budget bounds ONE call. A job that sends to 270 members one at a time
  // would still pay it 270 times, which is the job's whole timeout (codex r1 on
  // the Claude re-cut). The limit is on the SUM of the waits in a window.
  // A send that reached the provider. A SKIPPED one has a smaller share of
  // the limits, and has its own test below.
  const sms = { provider: 'courier' as const, feature: 'sms.member', outcome: 'success' as const, messageCount: 1 };
  const skippedSms = { provider: 'courier' as const, feature: 'sms.member', outcome: 'skipped' as const, messageCount: 0 };

  it('skipped events cannot push out the event of a call that was made', async () => {
    // Codex r10. Member SMS is off, Firestore is stalled, and a reminder run
    // records a skip for every recipient. Then the same instance sends a paid
    // ops SMS: its event must still be written.
    vi.useFakeTimers();
    try {
      let commits = 0;
      h.commitImpl = () => { commits++; return new Promise<void>(() => {}); };
      const run = (async () => { for (let i = 0; i < 200; i++) await recordUsageEvent(skippedSms); })();
      await vi.advanceTimersByTimeAsync(USAGE_WAIT_PER_WINDOW_MS + 1);
      await run;
      const skippedLimit = USAGE_MAX_UNWAITED_WRITES * USAGE_SKIPPED_SHARE;
      expect(commits, 'skipped events started writes past their share').toBe(skippedLimit);
      expect(droppedUsageWriteCount()).toBe(200 - skippedLimit);

      // The paid events: each one still starts its write, up to the full limit.
      const paid = USAGE_MAX_UNWAITED_WRITES - skippedLimit;
      for (let i = 0; i < paid; i++) {
        await recordUsageEvent({ provider: 'courier', feature: 'sms.ops', outcome: 'success', messageCount: 1 });
      }
      expect(commits, 'a paid event was dropped behind skipped ones').toBe(USAGE_MAX_UNWAITED_WRITES);
      expect(droppedUsageWriteCount()).toBe(200 - skippedLimit);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('a burst of skipped events in one moment stops at its share of the hard limit', async () => {
    vi.useFakeTimers();
    try {
      let commits = 0;
      h.commitImpl = () => { commits++; return new Promise<void>(() => {}); };
      const calls = Array.from({ length: USAGE_MAX_OPEN_WRITES }, () => recordUsageEvent(skippedSms));
      expect(commits).toBe(USAGE_MAX_OPEN_WRITES * USAGE_SKIPPED_SHARE);
      // A call that was made still gets a place.
      const paid = recordUsageEvent({ provider: 'claude', feature: 'ai.winner', outcome: 'success', model: 'claude-haiku-5-5', inputTokens: 1, outputTokens: 1 });
      expect(commits).toBe(USAGE_MAX_OPEN_WRITES * USAGE_SKIPPED_SHARE + 1);
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS + 1);
      await Promise.all([...calls, paid]);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('against a stalled backend, a loop waits for the window allowance in total and no more', async () => {
    vi.useFakeTimers();
    try {
      let commits = 0;
      const open: (() => void)[] = [];
      h.commitImpl = () => { commits++; return new Promise<void>((resolve) => { open.push(resolve); }); };

      // 200 sends, one after the other, as the reminder job does them.
      let finished = false;
      const start = Date.now();
      const run = (async () => {
        for (let i = 0; i < 200; i++) await recordUsageEvent(sms);
        finished = true;
      })();
      await vi.advanceTimersByTimeAsync(USAGE_WAIT_PER_WINDOW_MS - 1);
      expect(finished, 'the allowance was not used').toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await run;
      expect(Date.now() - start, 'the loop waited past the window allowance').toBeLessThanOrEqual(USAGE_WAIT_PER_WINDOW_MS + 1);

      // Writes start only until 20 are open with nobody waiting: a stalled
      // backend is not sent 200 commits (codex r2). The others are dropped,
      // and counted.
      expect(commits, 'writes started past the unwaited-write limit').toBe(USAGE_MAX_UNWAITED_WRITES);
      expect(droppedUsageWriteCount()).toBe(200 - USAGE_MAX_UNWAITED_WRITES);

      // The backend recovers and the next window starts: a call waits again.
      for (const resolve of open.splice(0)) resolve();
      await vi.advanceTimersByTimeAsync(USAGE_WAIT_WINDOW_MS);
      let done = false;
      const later = recordUsageEvent(sms).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS - 1);
      expect(done, 'must wait again in a new window').toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await later;
      expect(done).toBe(true);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('writes that are slow but UNDER the per-call budget are bounded too', async () => {
    // Codex r5: 300 writes at 1.9 s each never pass the 2 s budget, and
    // would cost 570 s of a 540 s job. The sum is what is limited.
    vi.useFakeTimers();
    try {
      h.commitImpl = () => new Promise<void>((resolve) => { setTimeout(resolve, 1900); });
      let finished = false;
      const start = Date.now();
      const run = (async () => {
        for (let i = 0; i < 300; i++) await recordUsageEvent(sms);
        finished = true;
      })();
      await vi.advanceTimersByTimeAsync(USAGE_WAIT_PER_WINDOW_MS + 1);
      expect(finished, '300 slow writes held the loop past the window allowance').toBe(true);
      await run;
      expect(Date.now() - start).toBeLessThanOrEqual(USAGE_WAIT_PER_WINDOW_MS + 1);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('calls that OVERLAP each get the per-call budget, and a burst past 20 drops NOTHING', async () => {
    // Codex r6 asked for the allowance to be reserved up front. Rejected: on a
    // healthy backend that would give the 4th overlapping call no wait at all.
    // Codex r8: the drop limit counted writes that were still being waited
    // for, so the 21st call of a healthy burst lost its event.
    vi.useFakeTimers();
    try {
      const burst = USAGE_MAX_UNWAITED_WRITES * 3;
      let commits = 0;
      h.commitImpl = () => { commits++; return new Promise<void>((resolve) => { setTimeout(resolve, 100); }); };
      let done = 0;
      const calls = Array.from({ length: burst }, () => recordUsageEvent(sms).then(() => { done++; }));
      await vi.advanceTimersByTimeAsync(99);
      expect(done, 'an overlapping call did not wait for its write').toBe(0);
      await vi.advanceTimersByTimeAsync(2);
      await Promise.all(calls);
      expect(done).toBe(burst);
      expect(commits, 'a healthy burst lost a write').toBe(burst);
      expect(droppedUsageWriteCount()).toBe(0);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('waits that OVERLAP are counted once: a healthy burst does not use up the window', async () => {
    // Codex r9. 60 calls end in one moment and each waits 100 ms. Summed, that
    // is the whole 6 s allowance for 0.1 s of real time, and every later call
    // in the minute would not be waited for.
    vi.useFakeTimers();
    try {
      h.commitImpl = () => new Promise<void>((resolve) => { setTimeout(resolve, 100); });
      for (let burst = 0; burst < 5; burst++) {
        const calls = Array.from({ length: 60 }, () => recordUsageEvent(sms));
        await vi.advanceTimersByTimeAsync(100);
        await Promise.all(calls);
      }
      // 5 bursts took 0.5 s of real time. A slow write is still waited for.
      h.commitImpl = () => new Promise<void>((resolve) => { setTimeout(resolve, 1900); });
      let done = false;
      const call = recordUsageEvent(sms).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(1899);
      expect(done, 'the bursts used up the allowance').toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await call;
      expect(done).toBe(true);
      expect(droppedUsageWriteCount()).toBe(0);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('overlapping waits against a STALLED backend still stop at the window allowance', async () => {
    // The union is bounded as the sum was: waiters that keep arriving cannot
    // hold "somebody is waiting" open past 6 s in a window.
    vi.useFakeTimers();
    try {
      h.commitImpl = () => new Promise<void>(() => {});
      const start = Date.now();
      const waits: { from: number; to: number }[] = [];
      const calls: Promise<void>[] = [];
      // A new caller every 500 ms for 20 s. Each is granted what is left.
      for (let i = 0; i < 40; i++) {
        const from = Date.now() - start;
        calls.push(recordUsageEvent(sms).then(() => { waits.push({ from, to: Date.now() - start }); }));
        await vi.advanceTimersByTimeAsync(500);
      }
      await Promise.all(calls);
      expect(waits).toHaveLength(40);
      // The callers of the first 6 s are all released by 6 s.
      for (const w of waits.filter((x) => x.from < USAGE_WAIT_PER_WINDOW_MS)) {
        expect(w.to, `caller from ${w.from} ms was still waiting past the allowance`).toBeLessThanOrEqual(USAGE_WAIT_PER_WINDOW_MS);
      }
      // The first caller did wait: the allowance is used, not skipped.
      expect(waits.find((x) => x.from === 0)?.to).toBe(USAGE_WRITE_BUDGET_MS);
      // A caller that arrives after it is spent does not wait at all.
      for (const w of waits.filter((x) => x.from >= USAGE_WAIT_PER_WINDOW_MS)) {
        expect(w.to, `caller from ${w.from} ms waited`).toBe(w.from);
      }
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('a burst that arrives in ONE moment against a stalled backend is stopped at the hard limit', async () => {
    // Codex r9. The unwaited limit sees nothing here: when write N starts,
    // writes 1..N-1 are all still being waited for.
    vi.useFakeTimers();
    try {
      let commits = 0;
      h.commitImpl = () => { commits++; return new Promise<void>(() => {}); };
      const calls = Array.from({ length: USAGE_MAX_OPEN_WRITES + 50 }, () => recordUsageEvent(sms));
      expect(commits, 'writes started past the hard limit').toBe(USAGE_MAX_OPEN_WRITES);
      expect(droppedUsageWriteCount()).toBe(50);
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS + 1);
      await Promise.all(calls);
      // They all timed out together. Nothing more starts while they are open.
      await recordUsageEvent(sms);
      expect(commits).toBe(USAGE_MAX_OPEN_WRITES);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('the hard limit is above what one instance runs at one time', () => {
    // 80 is the gen-2 default and lib/globalOptions.ts does not change it.
    expect(USAGE_MAX_OPEN_WRITES).toBeGreaterThan(80);
    expect(USAGE_MAX_OPEN_WRITES).toBeGreaterThan(USAGE_MAX_UNWAITED_WRITES);
  });

  it('a write that began in the OLD window does not spend the new window when it ends', async () => {
    // Codex r8. Three slow writes begin just before the rollover and end just
    // after it. Charged to the new window, they use up its 6 s and the next
    // calls get no wait.
    vi.useFakeTimers();
    try {
      // Opens the window.
      await recordUsageEvent(sms);
      await vi.advanceTimersByTimeAsync(USAGE_WAIT_WINDOW_MS - 1000);

      h.commitImpl = () => new Promise<void>((resolve) => { setTimeout(resolve, 1900); });
      const old = [recordUsageEvent(sms), recordUsageEvent(sms), recordUsageEvent(sms)];
      await vi.advanceTimersByTimeAsync(1000);          // the rollover
      const first = recordUsageEvent(sms);              // opens the new window
      await vi.advanceTimersByTimeAsync(1900);
      await Promise.all([...old, first]);

      // New window so far: `first` waited 1.9 s. The old three must add nothing,
      // so two more 1.9 s waits still fit (5.7 s), and each one is waited for.
      for (let i = 0; i < 2; i++) {
        let done = false;
        const call = recordUsageEvent(sms).then(() => { done = true; });
        await vi.advanceTimersByTimeAsync(1899);
        expect(done, `new-window call ${i + 2} was not waited for`).toBe(false);
        await vi.advanceTimersByTimeAsync(2);
        await call;
      }
      expect(droppedUsageWriteCount()).toBe(0);
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('a write that settles frees its place: the limit is on OPEN writes, not on writes', async () => {
    // 3 x the limit, one after the other, each one prompt: none is dropped.
    for (let i = 0; i < USAGE_MAX_UNWAITED_WRITES * 3; i++) {
      await recordUsageEvent({ provider: 'courier', feature: 'sms.member', poolId: 'p', outcome: 'success', messageCount: 1 });
    }
    expect(droppedUsageWriteCount()).toBe(0);
    expect(h.setCalls).toHaveLength(USAGE_MAX_UNWAITED_WRITES * 3);
  });

  it('a write that REJECTS frees its place too', async () => {
    h.addShouldThrow = true;
    for (let i = 0; i < USAGE_MAX_UNWAITED_WRITES * 2; i++) {
      await recordUsageEvent({ provider: 'courier', feature: 'sms.member', outcome: 'success', messageCount: 1 });
    }
    h.addShouldThrow = false;
    await recordUsageEvent({ provider: 'courier', feature: 'sms.member', outcome: 'success', messageCount: 1 });
    expect(droppedUsageWriteCount()).toBe(0);
    expect(h.setCalls).toHaveLength(1);
  });

  it('a write that FAILS at once spends none of the window allowance', async () => {
    h.addShouldThrow = true;
    await recordUsageEvent({ provider: 'courier', feature: 'sms.member', outcome: 'success', messageCount: 1 });
    h.addShouldThrow = false;
    vi.useFakeTimers();
    try {
      h.commitImpl = () => new Promise(() => {});
      let done = false;
      const call = recordUsageEvent({ provider: 'courier', feature: 'sms.member', outcome: 'success', messageCount: 1 }).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS - 1);
      expect(done, 'a fast failure must not use up the wait').toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await call;
    } finally {
      h.commitImpl = undefined;
      vi.useRealTimers();
    }
  });

  it('still resolves normally, and fast, when the commit is prompt', async () => {
    await expect(recordUsageEvent({
      provider: 'courier',
      feature: 'sms.member',
      poolId: 'pool-1',
      outcome: 'success',
      messageCount: 1,
    })).resolves.toBeUndefined();
    expect(h.setCalls).toHaveLength(1);
  });
});
