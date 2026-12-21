import { describe, it, expect } from 'vitest';
import { waitlistEntryId, legacyWaitlist, mergeWaitlists } from '../lib/waitlistStore';
// @ts-expect-error — .mjs has no declaration file; typed via the casts below.
import * as script from '../../scripts/backfillWaitlistPrivate.mjs';

type Entry = { name: string; email: string; timestamp: number; userId?: string | null };
type Plan = {
  action: string;
  creates: Array<{ id: string; entry: Entry }>;
  timestampFixes: Array<{ id: string; timestamp: number }>;
  counts: { entries: number; moved: number; merged: number };
};
const plan = script.planWaitlistMigration as (legacy: unknown, existing?: Array<{ id: string; data: unknown }>) => Plan;
const reverse = script.planWaitlistReverse as (legacy: unknown, existing?: Array<{ id: string; data: unknown }>) => { array: Entry[]; deleteIds: string[] };
const scriptId = script.waitlistEntryId as (email: string) => string;
const MAX = script.MAX_ENTRIES_PER_POOL as number;

describe('PLAN-WAITLIST-PRIVACY: the entry id', () => {
  it('is the same in the script and on the server, whatever the case and spaces', () => {
    for (const email of ['a@example.com', ' A@Example.COM ', 'x.y+z@sub.example.co.uk']) {
      expect(scriptId(email)).toBe(waitlistEntryId(email));
      expect(waitlistEntryId(email)).toBe(waitlistEntryId(email.trim().toLowerCase()));
    }
  });
});

describe('waitlistStore', () => {
  it('legacyWaitlist keeps only entries with a usable email', () => {
    expect(legacyWaitlist(undefined)).toEqual([]);
    expect(legacyWaitlist({ waitlist: 'junk' })).toEqual([]);
    expect(legacyWaitlist({ waitlist: [{ email: 'no-at' }, null, { email: ' a@x.co ', name: 'A', timestamp: 3 }] }))
      .toEqual([{ email: 'a@x.co', name: 'A', timestamp: 3 }]);
  });

  it('mergeWaitlists keeps one entry per email, the earlier join, in join order', () => {
    const merged = mergeWaitlists(
      [{ email: 'b@x.co', name: 'B', timestamp: 9 }, { email: 'a@x.co', name: 'A', timestamp: 5 }],
      [{ email: 'B@X.co', name: 'B0', timestamp: 2 }],
    );
    expect(merged.map((e) => [e.email, e.timestamp])).toEqual([['B@X.co', 2], ['a@x.co', 5]]);
  });
});

describe('planWaitlistMigration', () => {
  const a = { name: 'A', email: 'a@x.co', timestamp: 3 };
  const b = { name: 'B', email: 'B@x.co', timestamp: 1 };

  it('does nothing for a pool without the field', () => {
    expect(plan(undefined).action).toBe('none');
  });

  it('moves new entries and merges one already there, keeping the earlier time', () => {
    const p = plan([a, b], [{ id: waitlistEntryId('b@x.co'), data: { ...b, email: 'b@x.co', timestamp: 7 } }]);
    expect(p.action).toBe('migrate');
    expect(p.creates).toEqual([{ id: waitlistEntryId('a@x.co'), entry: { ...a, userId: null } }]);
    expect(p.timestampFixes).toEqual([{ id: waitlistEntryId('b@x.co'), timestamp: 1 }]);
    expect(p.counts).toEqual({ entries: 2, moved: 1, merged: 1 });
  });

  it('does not move the time of an entry that joined earlier in its private place', () => {
    const p = plan([a], [{ id: waitlistEntryId('a@x.co'), data: { ...a, timestamp: 1 } }]);
    expect(p.timestampFixes).toEqual([]);
    expect(p.counts).toEqual({ entries: 1, moved: 0, merged: 1 });
  });

  it('merges an email repeated in the old array', () => {
    const p = plan([a, { ...a, email: 'A@X.CO', timestamp: 1 }]);
    expect(p.creates).toHaveLength(1);
    expect(p.creates[0].entry.timestamp).toBe(1);
    expect(p.counts).toEqual({ entries: 2, moved: 1, merged: 1 });
  });

  it('an empty array is still migrated: the field goes', () => {
    expect(plan([])).toMatchObject({ action: 'migrate', counts: { entries: 0, moved: 0, merged: 0 } });
  });

  it('moves more than 100, and skips a pool over the transaction limit', () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 'n', email: `${i}@x.co`, timestamp: i }));
    expect(plan(list(150)).counts.moved).toBe(150);
    expect(plan(list(MAX + 1)).action).toBe('skip-too-many');
  });

  it('skips the whole pool for one entry without a usable email, and a field that is not a list', () => {
    expect(plan([a, { name: 'x', email: 'nope' }])).toMatchObject({ action: 'skip-bad-email', creates: [] });
    expect(plan([a, null])).toMatchObject({ action: 'skip-bad-email' });
    expect(plan({ 0: a })).toMatchObject({ action: 'skip-not-list' });
  });
});

describe('planWaitlistReverse', () => {
  it('puts every private entry back once, the earlier join kept, and deletes the private documents', () => {
    const r = reverse([{ name: 'B', email: 'b@x.co', timestamp: 1 }], [
      { id: 'b', data: { name: 'B', email: 'B@x.co', timestamp: 7 } },
      { id: 'c', data: { name: 'C', email: 'c@x.co', timestamp: 4 } },
    ]);
    expect(r.array.map((e) => [e.email, e.timestamp])).toEqual([['b@x.co', 1], ['c@x.co', 4]]);
    expect(r.deleteIds).toEqual(['b', 'c']);
  });
});
