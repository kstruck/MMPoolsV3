/**
 * Firestore rules test: waitlist names and emails (PLAN-WAITLIST-PRIVACY).
 * Run all rules tests:  npm --prefix functions run test:rules
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch, deleteField } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'gridiron-gamble-uzuqo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});
let failures = 0;
const check = async (label, promise) => {
    try { await promise; console.log(`  PASS  ${label}`); }
    catch (err) { failures++; console.log(`  FAIL  ${label} — ${err?.message || err}`); }
};
const as = (uid, claims = {}) => env.authenticatedContext(uid, { email: `${uid}@example.com`, ...claims }).firestore();
const admin = as('root', { role: 'SUPER_ADMIN' });
const may = { owner: as('owner'), manager: as('manager'), 'super admin': admin };
const mayNot = { guest: env.unauthenticatedContext().firestore(), stranger: as('stranger'), player: as('player') };
const person = (n) => ({ name: 'N', email: `p${n}@example.com`, timestamp: n, userId: null });
const entries = (db) => collection(db, 'pools', 'p', 'waitlist');

const seed = (extra = {}) => env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', 'root'), { role: 'SUPER_ADMIN' });
    await setDoc(doc(db, 'pools', 'p'), { type: 'SQUARES', status: 'OPEN', ownerId: 'owner', managerUid: 'manager', participantIds: ['player'], name: 'P', ...extra });
    const batch = writeBatch(db);
    for (let i = 0; i < 100; i++) batch.set(doc(entries(db), `e${i}`), person(i));
    await batch.commit();
});

await seed();
for (const [who, db] of Object.entries(mayNot)) {
    await check(`${who} cannot list the names`, assertFails(getDocs(entries(db))));
    await check(`${who} cannot read one entry`, assertFails(getDoc(doc(entries(db), 'e1'))));
    await check(`${who} cannot remove anybody`, assertFails(deleteDoc(doc(entries(db), 'e1'))));
    await check(`${who} cannot add anybody`, assertFails(setDoc(doc(entries(db), 'new'), person(1))));
}
for (const [who, db] of Object.entries(may)) {
    await seed();
    await check(`${who} can list the names`, assertSucceeds(getDocs(entries(db))));
    await check(`${who} cannot add an address`, assertFails(setDoc(doc(entries(db), 'new'), person(1))));
    await check(`${who} cannot change an address`, assertFails(updateDoc(doc(entries(db), 'e1'), { email: 'v@example.com' })));
    await check(`${who} can remove one person`, assertSucceeds(deleteDoc(doc(entries(db), 'e0'))));
    const batch = writeBatch(db);
    for (let i = 0; i < 100; i++) batch.delete(doc(entries(db), `e${i}`));
    await check(`${who} can clear a full list in one batch`, assertSucceeds(batch.commit()));
}

console.log('THE OLD PUBLIC FIELD');
for (const [who, db] of Object.entries({ owner: may.owner, 'super admin': admin })) {
    const update = (data) => updateDoc(doc(db, 'pools', 'p'), data);
    await seed();
    await check(`${who}: an old tab cannot put names back`, assertFails(update({ name: 'New', waitlist: [person(1)] })));
    await check(`${who}: a save without the field still works`, assertSucceeds(update({ name: 'New' })));
    await seed({ waitlist: [person(1), person(2)] });
    await check(`${who}: cannot add to it`, assertFails(update({ waitlist: [person(1), person(2), person(3)] })));
    await check(`${who}: can save the same list`, assertSucceeds(update({ name: 'New 2', waitlist: [person(1), person(2)] })));
    await check(`${who}: can remove one person`, assertSucceeds(update({ waitlist: [person(2)] })));
    await check(`${who}: can remove the field`, assertSucceeds(update({ waitlist: deleteField() })));
}

await env.cleanup();
if (failures > 0) { console.error(`\n${failures} waitlist rules assertion(s) FAILED`); process.exit(1); }
console.log('\nAll waitlist rules assertions passed.');
