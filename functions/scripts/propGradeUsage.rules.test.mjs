/**
 * Firestore rules test for the AI grading helper's counters
 * (PLAN-PROPS-AI-GRADE-SUGGEST, sweep GS4): `prop_grade_usage/*`.
 *
 * Run:
 *   npm --prefix functions run test:rules
 *
 * What it pins: NO client can read or write the collection. No rule names it
 * and the rules have no catch-all, so Firestore denies it. This test fails if
 * a later rule, or a catch-all, opens it: the counters are what bound the
 * cost of the feature, so a client that can reset one can run it without
 * limit.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'gridiron-gamble-uzuqo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

const OWNER = 'gu-owner';
const ADMIN = 'gu-admin';
const ANN = 'gu-ann';
const POOL = 'gu-pool';
const COLLECTION = 'prop_grade_usage';
const DOCS = [`pool_${POOL}`, 'day_2026-12-07', `day_2026-12-07_${OWNER}`];

await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', ADMIN), { role: 'SUPER_ADMIN' });
    await setDoc(doc(db, 'pools', POOL), { id: POOL, name: 'Side Hustle', type: 'PROPS', ownerId: OWNER, isLocked: true, props: { enabled: true, questions: [] } });
    for (const id of DOCS) await setDoc(doc(db, COLLECTION, id), { runs: 5, attempts: 9 });
});

const as = {
    'the pool owner': env.authenticatedContext(OWNER).firestore(),
    'a super admin': env.authenticatedContext(ADMIN, { role: 'SUPER_ADMIN' }).firestore(),
    'a player': env.authenticatedContext(ANN).firestore(),
    'a visitor': env.unauthenticatedContext().firestore(),
};

let failures = 0;
let cases = 0;
const refused = async (label, fn) => {
    cases++;
    try {
        await assertFails(fn());
        console.log(`  PASS  refused: ${label}`);
    } catch (err) {
        failures++;
        console.log(`  FAIL  refused: ${label} — ${err?.message || err}`);
    }
};

console.log('AI grading helper counters (PLAN-PROPS-AI-GRADE-SUGGEST)');
for (const [who, db] of Object.entries(as)) {
    for (const id of DOCS) {
        await refused(`${who} reads ${id}`, () => getDoc(doc(db, COLLECTION, id)));
        await refused(`${who} resets ${id}`, () => updateDoc(doc(db, COLLECTION, id), { runs: 0 }));
        await refused(`${who} overwrites ${id}`, () => setDoc(doc(db, COLLECTION, id), { runs: 0, attempts: 0 }));
        await refused(`${who} deletes ${id}`, () => deleteDoc(doc(db, COLLECTION, id)));
    }
    await refused(`${who} lists the collection`, () => getDocs(collection(db, COLLECTION)));
    await refused(`${who} creates a new counter`, () => setDoc(doc(db, COLLECTION, 'pool_other'), { runs: 0 }));
}

await env.cleanup();

// Empty-pass guard: a broken loop above must not report a short run as green.
const EXPECTED_CASES = 4 * (3 * 4 + 2);
if (cases !== EXPECTED_CASES) {
    console.error(`\nRan ${cases} cases, expected ${EXPECTED_CASES}.`);
    process.exit(1);
}
if (failures > 0) {
    console.error(`\n${failures} of ${cases} prop_grade_usage rules assertion(s) FAILED`);
    process.exit(1);
}
console.log(`\nAll ${cases} prop_grade_usage rules assertions passed.`);
