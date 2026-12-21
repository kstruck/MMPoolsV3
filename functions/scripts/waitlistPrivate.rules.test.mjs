/**
 * Firestore rules test for PLAN-WAITLIST-PRIVACY.
 *
 * Run through `npm --prefix functions run test:rules` (one emulator for every
 * *.rules.test.mjs), or alone:
 *   npx firebase emulators:exec --only firestore --project demo-mmp \
 *     "node functions/scripts/waitlistPrivate.rules.test.mjs"
 *
 * Verifies:
 *   - pools/{poolId}/waitlist: guest, another user and a player cannot read or
 *     delete; owner, manager and super admin can; no client creates or updates
 *   - "Clear List": the manager deletes 100 entries in ONE batch
 *   - the old public array may only shrink, for a super admin too (§4)
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, arrayUnion } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'demo-mmp',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

const POOL = 'wl-pool', OWNER = 'owner', MANAGER = 'manager', PLAYER = 'player', OTHER = 'other', ADMIN = 'admin';
const LEGACY = [
    { name: 'A', email: 'a@example.com', timestamp: 1 },
    { name: 'B', email: 'b@example.com', timestamp: 2 },
];

async function reseed({ entries = 2, legacy = LEGACY } = {}) {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'pools', POOL), {
            type: 'SQUARES', name: 'P', ownerId: OWNER, managerUid: MANAGER, status: 'OPEN',
            participantIds: [OWNER, PLAYER], squares: [{ id: 0, owner: 'Player', ownerUid: PLAYER }],
            ...(legacy ? { waitlist: legacy } : {}),
        });
        for (let i = 0; i < entries; i++) {
            await setDoc(doc(db, 'pools', POOL, 'waitlist', `e${i}`), { name: `N${i}`, email: `n${i}@example.com`, timestamp: i, userId: null });
        }
    });
}

const as = (uid) => env.authenticatedContext(uid).firestore();
const superAdmin = () => env.authenticatedContext(ADMIN, { role: 'SUPER_ADMIN' }).firestore();
const guest = () => env.unauthenticatedContext().firestore();
const entry = (db, id = 'e0') => doc(db, 'pools', POOL, 'waitlist', id);

let failures = 0;
async function check(label, promise) {
    try { await promise; console.log(`  ok  ${label}`); }
    catch (e) { failures++; console.error(`  FAIL ${label}: ${e?.message ?? e}`); }
}

console.log('WAITLIST SUBCOLLECTION');
await reseed();
for (const [who, db] of [['a guest', guest()], ['another user', as(OTHER)], ['a player in the pool', as(PLAYER)]]) {
    await check(`${who} cannot read an entry`, assertFails(getDoc(entry(db))));
    await check(`${who} cannot list the waitlist`, assertFails(getDocs(collection(db, 'pools', POOL, 'waitlist'))));
    await check(`${who} cannot delete an entry`, assertFails(deleteDoc(entry(db))));
}
for (const [who, db] of [['the owner', as(OWNER)], ['the manager', as(MANAGER)], ['a super admin', superAdmin()]]) {
    await reseed();
    await check(`${who} can list the waitlist`, assertSucceeds(getDocs(collection(db, 'pools', POOL, 'waitlist'))));
    await check(`${who} cannot create an entry`, assertFails(setDoc(entry(db, 'new'), { name: 'X', email: 'x@example.com', timestamp: 9 })));
    await check(`${who} cannot change an entry`, assertFails(updateDoc(entry(db), { email: 'x@example.com' })));
    await check(`${who} can delete an entry`, assertSucceeds(deleteDoc(entry(db))));
}
await check('a guest still reads the public pool document', assertSucceeds(getDoc(doc(guest(), 'pools', POOL))));

console.log('CLEAR LIST: 100 DELETES IN ONE BATCH');
await reseed({ entries: 100 });
{
    const db = as(MANAGER);
    const batch = writeBatch(db);
    for (let i = 0; i < 100; i++) batch.delete(entry(db, `e${i}`));
    await check('the manager clears a full list in one batch', assertSucceeds(batch.commit()));
}

console.log('THE OLD PUBLIC ARRAY MAY ONLY SHRINK');
const pool = (db) => doc(db, 'pools', POOL);
for (const [who, db] of [['the manager', () => as(MANAGER)], ['a super admin', superAdmin]]) {
    await reseed();
    await check(`${who} can take one person off`, assertSucceeds(updateDoc(pool(db()), { waitlist: [LEGACY[1]] })));
    await reseed();
    await check(`${who} can clear it`, assertSucceeds(updateDoc(pool(db()), { waitlist: [] })));
    await reseed();
    await check(`${who} cannot add an address`, assertFails(updateDoc(pool(db()), { waitlist: arrayUnion({ name: 'V', email: 'v@example.com', timestamp: 3 }) })));
    // After the migration the field is gone: an old tab saving its copy is refused.
    await reseed({ legacy: null });
    await check(`${who} cannot put names back after the migration`, assertFails(updateDoc(pool(db()), { waitlist: LEGACY })));
    await check(`${who} can still save other settings`, assertSucceeds(updateDoc(pool(db()), { name: 'Renamed' })));
}

await env.cleanup();
assert.strictEqual(failures, 0, `${failures} waitlist rules check(s) failed`);
console.log('OK — waitlist rules behave correctly.');
