/**
 * One-time migration (PLAN-WAITLIST-PRIVACY §5): move waitlist names and
 * emails off the public pool document.
 *
 * For each pool that has a `waitlist` field, ONE transaction reads the pool and
 * its private entries in /pools/{poolId}/waitlist/{entryId}, creates the
 * entries that are missing, and deletes the `waitlist` field. A pool is changed
 * completely or not at all, and a join at the same moment is not lost.
 *
 *   - Dry run is the default. Only `--commit` writes.
 *   - It prints pool ids and counts. It NEVER prints a name or an email.
 *   - entryId = SHA-256 of the trimmed, lower-cased email (the same as
 *     functions/src/lib/waitlistStore.ts waitlistEntryId).
 *   - A person in both places keeps the earlier join time.
 *   - Every entry moves, also in a list of more than 100. A pool with more than
 *     400 entries is skipped and reported: one transaction must hold it.
 *   - An entry without a usable email skips the WHOLE pool, reported. Nothing
 *     is dropped without a decision.
 *   - `updatedAt` is not changed.
 *   - A second run finds nothing to do.
 *
 * `--reverse` (plan §7, the undo): copies the private entries back into the
 * `waitlist` array and deletes the private documents. That makes the emails
 * public again. Dry run unless `--commit` is given too.
 *
 * Usage:
 *   node functions/scripts/backfillWaitlistPrivate.mjs                 # dry run
 *   node functions/scripts/backfillWaitlistPrivate.mjs --commit        # apply
 *   node functions/scripts/backfillWaitlistPrivate.mjs --reverse [--commit]
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 node functions/scripts/backfillWaitlistPrivate.mjs --commit
 * A production run needs scripts/service-account.json, a full Firestore export
 * first, and Kevin. The agent does not write production data.
 */
import admin from 'firebase-admin';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const WAITLIST = 'waitlist';
export const MAX_ENTRIES_PER_POOL = 400;

export function waitlistEntryId(email) {
    return createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex');
}

function usableEmail(e) {
    return typeof e === 'string' && e.includes('@') && e.trim().length > 0;
}

function toEntry(raw) {
    return {
        name: typeof raw.name === 'string' ? raw.name : '',
        email: raw.email.trim(),
        timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : 0,
        userId: typeof raw.userId === 'string' ? raw.userId : null,
    };
}

/**
 * Pure planner, no Firestore. `legacy` is the pool's `waitlist` field as stored;
 * `existing` is the private subcollection as [{ id, data }].
 *
 * Returns { action, creates, timestampFixes, counts }:
 *   action 'none'          the pool has no `waitlist` field
 *   action 'skip-not-list' the field is not an array (reported, untouched)
 *   action 'skip-bad-email' an entry has no usable email (reported, untouched)
 *   action 'skip-too-many' more than MAX_ENTRIES_PER_POOL (reported, untouched)
 *   action 'migrate'       creates / timestampFixes to write, then the field goes
 * counts: { entries, moved, merged } — `entries` is the length of the old array,
 * `moved` the documents created, `merged` the ones already there (or repeated in
 * the array). moved + merged === entries for a 'migrate'.
 */
export function planWaitlistMigration(legacy, existing = []) {
    const empty = { creates: [], timestampFixes: [] };
    if (legacy === undefined) return { action: 'none', ...empty, counts: { entries: 0, moved: 0, merged: 0 } };
    if (!Array.isArray(legacy)) return { action: 'skip-not-list', ...empty, counts: { entries: 0, moved: 0, merged: 0 } };
    const entries = legacy.length;
    if (legacy.some((e) => !e || typeof e !== 'object' || !usableEmail(e.email))) {
        return { action: 'skip-bad-email', ...empty, counts: { entries, moved: 0, merged: 0 } };
    }
    if (entries > MAX_ENTRIES_PER_POOL) {
        return { action: 'skip-too-many', ...empty, counts: { entries, moved: 0, merged: 0 } };
    }

    const have = new Map(existing.map((d) => [d.id, d.data]));
    const creates = new Map();
    const timestampFixes = new Map();
    let merged = 0;
    for (const raw of legacy) {
        const entry = toEntry(raw);
        const id = waitlistEntryId(entry.email);
        if (creates.has(id)) {
            merged++;
            if (entry.timestamp < creates.get(id).timestamp) creates.set(id, entry);
        } else if (have.has(id)) {
            merged++;
            const current = timestampFixes.get(id) ?? have.get(id)?.timestamp;
            if (typeof current !== 'number' || entry.timestamp < current) timestampFixes.set(id, entry.timestamp);
        } else {
            creates.set(id, entry);
        }
    }
    return {
        action: 'migrate',
        creates: [...creates].map(([id, entry]) => ({ id, entry })),
        timestampFixes: [...timestampFixes].map(([id, timestamp]) => ({ id, timestamp })),
        counts: { entries, moved: creates.size, merged },
    };
}

/**
 * Pure planner for `--reverse`: the array to write back (old array entries plus
 * the private ones, once per email, earlier join kept) and the ids to delete.
 */
export function planWaitlistReverse(legacy, existing = []) {
    const byId = new Map();
    const add = (raw) => {
        if (!raw || typeof raw !== 'object' || !usableEmail(raw.email)) return;
        const entry = toEntry(raw);
        const id = waitlistEntryId(entry.email);
        const seen = byId.get(id);
        if (!seen || entry.timestamp < seen.timestamp) byId.set(id, entry);
    };
    (Array.isArray(legacy) ? legacy : []).forEach(add);
    existing.forEach((d) => add(d.data));
    return {
        array: [...byId.values()].sort((a, b) => a.timestamp - b.timestamp),
        deleteIds: existing.map((d) => d.id),
    };
}

async function migratePool(db, poolRef, commit) {
    const work = async (t) => {
        const poolSnap = t ? await t.get(poolRef) : await poolRef.get();
        const col = poolRef.collection(WAITLIST);
        const privSnap = t ? await t.get(col) : await col.get();
        const existing = privSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
        const plan = planWaitlistMigration(poolSnap.data()?.waitlist, existing);
        if (t && plan.action === 'migrate') {
            for (const { id, entry } of plan.creates) t.create(col.doc(id), entry);
            for (const { id, timestamp } of plan.timestampFixes) t.update(col.doc(id), { timestamp });
            // Only the field: `updatedAt` stays as it was.
            t.update(poolRef, { waitlist: admin.firestore.FieldValue.delete() });
        }
        return plan;
    };
    return commit ? db.runTransaction((t) => work(t)) : work(null);
}

async function reversePool(db, poolRef, commit) {
    const work = async (t) => {
        const poolSnap = t ? await t.get(poolRef) : await poolRef.get();
        const col = poolRef.collection(WAITLIST);
        const privSnap = t ? await t.get(col) : await col.get();
        const existing = privSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
        const plan = planWaitlistReverse(poolSnap.data()?.waitlist, existing);
        if (t && plan.deleteIds.length > 0) {
            t.update(poolRef, { waitlist: plan.array });
            for (const id of plan.deleteIds) t.delete(col.doc(id));
        }
        return plan;
    };
    return commit ? db.runTransaction((t) => work(t)) : work(null);
}

export async function run(db, { commit = false, reverse = false, log = console.log } = {}) {
    const mode = `${reverse ? 'REVERSE' : 'FORWARD'}, ${commit ? 'COMMIT' : 'DRY RUN'}`;
    log(`\n=== Waitlist privacy migration (${mode}) ===\n`);
    const pools = await db.collection('pools').get();
    const totals = { pools: 0, entries: 0, moved: 0, merged: 0, skipped: 0, skippedEntries: 0, reversedPools: 0, reversedEntries: 0 };

    for (const doc of pools.docs) {
        if (reverse) {
            // Any pool may have private entries; read only those that do.
            const priv = await doc.ref.collection(WAITLIST).limit(1).get();
            if (priv.empty) continue;
            const plan = await reversePool(db, doc.ref, commit);
            totals.reversedPools++;
            totals.reversedEntries += plan.deleteIds.length;
            log(`${commit ? 'REVERSED' : 'WOULD REVERSE'} pool ${doc.id}: ${plan.deleteIds.length} private entries, array of ${plan.array.length}`);
            continue;
        }
        if (!('waitlist' in doc.data())) continue;
        const plan = await migratePool(db, doc.ref, commit);
        if (plan.action === 'none') continue; // the field went between the scan and the read
        totals.pools++;
        totals.entries += plan.counts.entries;
        if (plan.action === 'migrate') {
            totals.moved += plan.counts.moved;
            totals.merged += plan.counts.merged;
            log(`${commit ? 'MIGRATED' : 'WOULD MIGRATE'} pool ${doc.id}: ${plan.counts.entries} entries, ${plan.counts.moved} moved, ${plan.counts.merged} merged`);
        } else {
            totals.skipped++;
            totals.skippedEntries += plan.counts.entries;
            log(`SKIPPED pool ${doc.id}: ${plan.action}, ${plan.counts.entries} entries. Needs a decision.`);
        }
    }

    log(`\n--- Summary (${mode}) ---`);
    if (reverse) {
        log(`pools reversed:   ${totals.reversedPools}`);
        log(`private entries:  ${totals.reversedEntries}`);
    } else {
        log(`pools with the field: ${totals.pools}`);
        log(`entries in arrays:    ${totals.entries}`);
        log(`moved:                ${totals.moved}`);
        log(`merged:               ${totals.merged}`);
        log(`skipped pools:        ${totals.skipped} (${totals.skippedEntries} entries)`);
    }
    log(commit ? '\nDone.' : '\nNo writes made. Re-run with --commit to apply.');
    return totals;
}

// Only touch Firestore when run directly (not when imported by a test).
const IS_MAIN = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (IS_MAIN) {
    const PROJECT_ID = process.env.GCLOUD_PROJECT || 'gridiron-gamble-uzuqo';
    if (process.env.FIRESTORE_EMULATOR_HOST) {
        admin.initializeApp({ projectId: PROJECT_ID });
        console.log(`Connected to EMULATOR at ${process.env.FIRESTORE_EMULATOR_HOST} (project ${PROJECT_ID})`);
    } else {
        const saPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'service-account.json');
        if (!existsSync(saPath)) {
            console.error(`Missing service account for prod run: ${saPath}`);
            console.error('Set FIRESTORE_EMULATOR_HOST for an emulator run instead.');
            process.exit(1);
        }
        admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(saPath, 'utf8'))) });
        console.log('Connected to PRODUCTION Firestore.');
    }
    run(admin.firestore(), { commit: process.argv.includes('--commit'), reverse: process.argv.includes('--reverse') })
        .then(() => process.exit(0))
        .catch((e) => { console.error(e); process.exit(1); });
}
