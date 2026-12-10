import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

/**
 * PLAN-COST-CONTROLS Phase 1.3/1.4 — paid-provider usage attribution.
 * Re-cut of #820's test for the Claude provider (#842).
 *
 * The properties pinned here:
 *
 * 1. IT NEVER THROWS INTO ITS CALLER, and never holds it past the wait budget.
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
  commitImpl: undefined as undefined | (() => Promise<unknown>),
}));

vi.mock('firebase-admin', () => {
  const Timestamp = { fromMillis: (ms: number) => ({ __ts: ms }) };
  // Both docs go in one batch (codex round 2, finding 3, on #820): staged
  // writes are only visible after commit(), and a failing commit leaves BOTH
  // unrecorded.
  const firestore = Object.assign(() => ({
    batch: () => {
      const staged: { ref: MockDocRef; data: MockDocData }[] = [];
      return {
        set: (ref: MockDocRef, data: MockDocData) => { staged.push({ ref, data }); },
        commit: async () => {
          if (h.commitImpl) { await h.commitImpl(); return; }
          if (h.addShouldThrow) throw new Error('Firestore unavailable');
          for (const { ref, data } of staged) {
            if (ref.__collection === 'provider_usage_events') h.added.push({ collection: ref.__collection, doc: data });
            else h.setCalls.push({ id: ref.__id, data });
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

// The real catalog has no Claude numbers yet (see priceCatalog.ts), so the
// priced path is driven through a test table: $1/M in, $5/M out.
vi.mock('../lib/priceCatalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/priceCatalog')>();
  const TABLE = { 'test-priced-model': { inputPerMillionUSD: 1, outputPerMillionUSD: 5, asOf: 'test' } };
  return {
    ...actual,
    estimateClaudeCostUSD: (m: string | null | undefined, i: number | null | undefined, o: number | null | undefined) =>
      actual.estimateClaudeCostUSD(m, i, o, TABLE),
  };
});

import {
  recordUsageEvent,
  dayKeyUTC,
  dailyAggregateId,
  USAGE_EVENTS_COLLECTION,
  RAW_EVENT_TTL_DAYS,
  DAILY_AGGREGATE_TTL_MONTHS,
  dailyAggregateExpiry,
  USAGE_WRITE_BUDGET_MS,
} from '../lib/usageEvents';

beforeEach(() => {
  h.added.length = 0;
  h.setCalls.length = 0;
  h.addShouldThrow = false;
  h.commitImpl = undefined;
});

describe('usageEvents — never throws into the caller', () => {
  it('resolves even when the Firestore write fails', async () => {
    h.addShouldThrow = true;
    await expect(
      recordUsageEvent({ provider: 'claude', feature: 'ai.dispute', outcome: 'success' })
    ).resolves.toBeUndefined();
  });
});

describe('usageEvents — what gets written', () => {
  it('records a priced Claude call with its measured tokens and cost', async () => {
    await recordUsageEvent({
      provider: 'claude', feature: 'ai.dispute', outcome: 'success',
      poolId: 'p1', userId: 'u1', model: 'test-priced-model',
      inputTokens: 1_000_000, outputTokens: 1_000_000, latencyMs: 1234,
    });
    expect(h.added).toHaveLength(1);
    const { collection, doc } = h.added[0];
    expect(collection).toBe(USAGE_EVENTS_COLLECTION);
    expect(doc.estimatedCostUSD).toBeCloseTo(6, 6);
    expect(doc.priced).toBe(true);
    expect(doc.provider).toBe('claude');
    expect(doc.poolId).toBe('p1');
    expect(doc.userId).toBe('u1');
    expect(doc.latencyMs).toBe(1234);
    expect(doc.priceCatalogVersion).toBeTruthy();
    expect(h.setCalls[0].data.estimatedCostUSD).toEqual({ __inc: 6 });
    expect(h.setCalls[0].data.unpricedCalls).toEqual({ __inc: 0 });
  });

  it('records an unknown model as unpriced with a NULL cost, never 0 — tokens still kept', async () => {
    await recordUsageEvent({
      provider: 'claude', feature: 'ai.dispute', outcome: 'success',
      model: 'claude-unreleased-9', inputTokens: 100, outputTokens: 100,
    });
    expect(h.added[0].doc.estimatedCostUSD).toBeNull();
    expect(h.added[0].doc.priced).toBe(false);
    expect(h.added[0].doc.inputTokens).toBe(100);
    // ...and the aggregate counts it, so the rollup cannot look "cheap".
    expect(h.setCalls[0].data.unpricedCalls).toEqual({ __inc: 1 });
    expect(h.setCalls[0].data.estimatedCostUSD).toEqual({ __inc: 0 });
    expect(h.setCalls[0].data.inputTokens).toEqual({ __inc: 100 });
  });

  it('stamps a TTL expiry the configured number of days out', async () => {
    const before = Date.now();
    await recordUsageEvent({ provider: 'claude', feature: 'ai.recap', outcome: 'success' });
    const expiresAt = (h.added[0].doc.expiresAt as { __ts: number }).__ts;
    expect(expiresAt).toBeGreaterThan(before + RAW_EVENT_TTL_DAYS * 24 * 60 * 60 * 1000 - 5000);
  });

  it('increments the matching outcome counter only', async () => {
    await recordUsageEvent({ provider: 'courier', feature: 'sms.member', outcome: 'skipped' });
    const agg = h.setCalls[0].data;
    expect(agg.skipped).toEqual({ __inc: 1 });
    expect(agg.successes).toEqual({ __inc: 0 });
    expect(agg.errors).toEqual({ __inc: 0 });
  });
});

describe('usageEvents — the two writes are atomic', () => {
  it('a failed commit writes NEITHER the event nor the aggregate', async () => {
    h.addShouldThrow = true;
    await recordUsageEvent({ provider: 'claude', feature: 'ai.dispute', outcome: 'success', inputTokens: 10, outputTokens: 10 });
    expect(h.added, 'event must not land when the commit fails').toHaveLength(0);
    expect(h.setCalls, 'aggregate must not land when the commit fails').toHaveLength(0);
  });

  it('a successful commit writes BOTH', async () => {
    await recordUsageEvent({ provider: 'claude', feature: 'ai.dispute', outcome: 'success', poolId: 'p1' });
    expect(h.added).toHaveLength(1);
    expect(h.setCalls).toHaveLength(1);
  });
});

describe('usageEvents — keys', () => {
  it('day key is UTC so aggregates do not shift under DST', () => {
    expect(dayKeyUTC(new Date('2026-03-09T03:30:00Z'))).toBe('2026-03-09');
  });

  it('sanitises slashes out of the feature label and pool id so the id stays one document', () => {
    const id = dailyAggregateId('2026-12-10', 'claude', 'ai/dispute weird', 'p/1');
    expect(id).not.toContain('/');
    expect(id).toBe('2026-12-10__claude__ai_dispute_weird__p_1');
  });

  it('uses a placeholder for pool-less events so the id stays well-formed', () => {
    expect(dailyAggregateId('2026-12-10', 'courier', 'sms.security', null))
      .toBe('2026-12-10__courier__sms.security____none__');
  });
});

describe('usageEvents — telemetry carries no content (plan 1.4)', () => {
  it('the module never references a prompt, response or phone field', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'usageEvents.ts'), 'utf8');
    // Comments stripped: the header deliberately NAMES these words.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const banned of ['phoneNumber', 'e164', 'prompt', 'question', 'responseText', 'facts', 'content']) {
      expect(code, `usageEvents must not handle ${banned}`).not.toContain(banned);
    }
  });
});

describe('usageEvents — daily aggregates expire 24 months after their DAY', () => {
  it('derives the expiry from the day key, not from the clock', () => {
    const ts = dailyAggregateExpiry('2026-12-02') as unknown as { __ts: number };
    expect(ts.__ts).toBe(Date.UTC(2028, 11, 2));
    expect(DAILY_AGGREGATE_TTL_MONTHS).toBe(24);
  });

  it('normalizes a day that has no counterpart two years on', () => {
    const leap = dailyAggregateExpiry('2028-02-29') as unknown as { __ts: number };
    expect(leap.__ts).toBe(Date.UTC(2030, 2, 1));
  });

  it('stamps the aggregate write with that expiry', async () => {
    await recordUsageEvent({ provider: 'claude', feature: 'ai.winner', poolId: 'pool-1', outcome: 'success' });
    const want = dailyAggregateExpiry(dayKeyUTC(new Date())) as unknown as { __ts: number };
    expect((h.setCalls[0].data.expiresAt as { __ts: number }).__ts).toBe(want.__ts);
  });
});

// Every production call site awaits recordUsageEvent, so an unbounded commit
// could hold a finished AI answer or an accepted SMS open until the CALLER
// times out (Greptile on #820).
describe('usageEvents — the write has a wait budget', () => {
  it('returns once the budget elapses even if the commit never settles', async () => {
    vi.useFakeTimers();
    try {
      h.commitImpl = () => new Promise(() => {});
      const call = recordUsageEvent({ provider: 'courier', feature: 'sms.test', outcome: 'success', messageCount: 1 });
      let done = false;
      void call.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS - 1);
      expect(done, 'must still be waiting just before the budget').toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await call;
      expect(done, 'must have given up once the budget elapsed').toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a commit that rejects AFTER the budget does not escape as a rejection', async () => {
    vi.useFakeTimers();
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      let rejectCommit: ((e: Error) => void) | undefined;
      h.commitImpl = () => new Promise((_res, rej) => { rejectCommit = rej; });
      const call = recordUsageEvent({ provider: 'claude', feature: 'ai.winner', outcome: 'success' });
      await vi.advanceTimersByTimeAsync(USAGE_WRITE_BUDGET_MS + 1);
      await expect(call).resolves.toBeUndefined();
      rejectCommit?.(new Error('firestore unavailable'));
      await vi.advanceTimersByTimeAsync(1);
      await Promise.resolve();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      vi.useRealTimers();
    }
  });

  it('still resolves normally when the commit is prompt', async () => {
    await expect(recordUsageEvent({ provider: 'courier', feature: 'sms.member', poolId: 'pool-1', outcome: 'success', messageCount: 1 }))
      .resolves.toBeUndefined();
    expect(h.setCalls).toHaveLength(1);
  });
});
