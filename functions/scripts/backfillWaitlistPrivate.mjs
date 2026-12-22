#!/usr/bin/env node
/**
 * One-time migration (PLAN-WAITLIST-PRIVACY §5): move waitlist names and emails
 * off the public pool document, into /pools/{poolId}/waitlist/{entryId}.
 *
 * DRY RUN is the default. Only --commit writes. It prints pool ids and counts,
 * never a name or an email. Safe to run again: a second run finds nothing to do.
 *
 *   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\keys\mmp.json"
 *   node functions/scripts/backfillWaitlistPrivate.mjs             # dry run
 *   node functions/scripts/backfillWaitlistPrivate.mjs --commit
 *   node functions/scripts/backfillWaitlistPrivate.mjs --reverse   # undo, dry run
 *
 * ⚠️ --reverse --commit makes the names and emails PUBLIC again. It is only for
 * putting back the code from before this change (plan §7).
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const admin = createRequire(import.meta.url)('firebase-admin');
const WAITLIST = 'waitlist';
/** One transaction holds a whole list. A longer one is reported, not touched. */
export const MAX_ENTRIES = 400;

/** The same id as waitlistEntryId() in functions/src/lib/waitlistEntries.ts. */
export const entryId = (email) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');

const millis = (v) => (typeof v?.toMillis === 'function' ? v.toMillis() : Number(v) || 0);

/**
 * What to do with one pool. `existing` is id -> entry, from the private place.
 * Returns { skip } or { set: id -> entry, merged }.
 */
export function planPool(list, existing) {
    if (!Array.isArray(list)) return { skip: 'the field is not a list' };
    if (list.length > MAX_ENTRIES) return { skip: `more than ${MAX_ENTRIES} entries` };
    if (list.some((e) => typeof e?.email !== 'string' || !e.email.includes('@'))) return { skip: 'an entry has no usable email' };
    const set = new Map();
    let merged = 0;
    for (const e of list) {
        const id = entryId(e.email);
        const entry = { name: String(e.name ?? ''), email: e.email.trim(), timestamp: millis(e.timestamp), userId: e.userId ?? null };
        const other = set.get(id) ?? existing.get(id);
        if (other) merged++;
        // In both places: keep the entry that is there, with the earlier time.
        set.set(id, other ? { ...other, timestamp: Math.min(millis(other.timestamp), entry.timestamp) } : entry);
    }
    return { set, merged };
}

export async function migrate(db, { commit = false, log = console.log } = {}) {
    const total = { pools: 0, people: 0, moved: 0, merged: 0, skippedPools: 0, skippedPeople: 0 };
    const pools = await db.collection('pools').select(WAITLIST).get();
    for (const { ref } of pools.docs.filter((d) => d.get(WAITLIST) !== undefined)) {
        const result = await db.runTransaction(async (t) => {
            const list = (await t.get(ref)).get(WAITLIST);
            if (list === undefined) return null; // gone since the first read
            const existing = new Map((await t.get(ref.collection(WAITLIST))).docs.map((d) => [d.id, d.data()]));
            const plan = planPool(list, existing);
            if (!plan.skip && commit) {
                for (const [id, entry] of plan.set) t.set(ref.collection(WAITLIST).doc(id), entry);
                t.update(ref, { [WAITLIST]: admin.firestore.FieldValue.delete() });
            }
            return { ...plan, people: Array.isArray(list) ? list.length : 0 };
        });
        if (!result) continue;
        total.pools++;
        total.people += result.people;
        if (result.skip) {
            total.skippedPools++;
            total.skippedPeople += result.people;
            log(`SKIPPED pool ${ref.id}: ${result.skip} (${result.people} entries)`);
            continue;
        }
        total.moved += result.people - result.merged;
        total.merged += result.merged;
        log(`${commit ? 'MOVED' : 'WOULD MOVE'} pool ${ref.id}: ${result.people} entries, ${result.merged} merged with one that is there`);
    }
    return total;
}

export async function reverse(db, { commit = false, log = console.log } = {}) {
    const total = { pools: 0, people: 0 };
    const pools = await db.collection('pools').select().get();
    for (const { ref } of pools.docs) {
        const people = await db.runTransaction(async (t) => {
            const pool = await t.get(ref);
            const entries = await t.get(ref.collection(WAITLIST));
            if (!pool.exists || entries.empty) return 0;
            const list = pool.get(WAITLIST) ?? [];
            const there = new Set(list.map((e) => entryId(String(e?.email ?? ''))));
            if (commit) {
                t.update(ref, { [WAITLIST]: [...list, ...entries.docs.filter((d) => !there.has(d.id)).map((d) => d.data())] });
                for (const d of entries.docs) t.delete(d.ref);
            }
            return entries.size;
        });
        if (!people) continue;
        total.pools++;
        total.people += people;
        log(`${commit ? 'PUT BACK' : 'WOULD PUT BACK'} pool ${ref.id}: ${people} entries`);
    }
    return total;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const args = process.argv.slice(2);
    const unknown = args.filter((a) => !['--commit', '--reverse'].includes(a));
    if (unknown.length) { console.error(`Unknown option: ${unknown.join(' ')}`); process.exit(2); }
    const commit = args.includes('--commit');
    const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
    const projectId = process.env.GCLOUD_PROJECT || (emulator ? 'demo-mmp' : 'gridiron-gamble-uzuqo');
    if (!emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        console.error('Set GOOGLE_APPLICATION_CREDENTIALS (or FIRESTORE_EMULATOR_HOST). Nothing was read or written.');
        process.exit(2);
    }
    admin.initializeApp(emulator ? { projectId } : { projectId, credential: admin.credential.applicationDefault() });
    const what = args.includes('--reverse') ? reverse : migrate;
    console.log(`=== ${what === reverse ? 'PUT BACK the public waitlist' : 'Move the waitlist'}: ${commit ? 'COMMIT' : 'DRY RUN'}, project ${projectId}${emulator ? ' (emulator)' : ''} ===`);
    what(admin.firestore(), { commit }).then((total) => {
        console.log('TOTAL', JSON.stringify(total));
        console.log(commit ? 'Done.' : 'No writes were made.');
        process.exit(0);
    }).catch((e) => { console.error(e); process.exit(1); });
}
