/**
 * Firestore rules test for Playoff Challenge picks
 * (PLAN-PLAYOFF-CHALLENGE-READY PR 3, C8).
 *
 * Run:
 *   npm --prefix functions run test:rules
 *
 * What it pins:
 *   A. `pools/{id}/playoffPicks/{entryId}` is read by the player who owns it
 *      and by a super admin. Another player, the commissioner and a visitor
 *      who is not signed in cannot read it, by id or by query.
 *   B. no client writes it: not the owner of the picks, not the commissioner,
 *      not a super admin.
 *   C. on the pool document, a commissioner cannot unlock once the picks are
 *      revealed, and cannot write `picksRevealed`. What still works: the Lock
 *      button, and an unlock before the reveal.
 *   D. NO COLLATERAL: a pool of another type is not touched.
 */
import { readFileSync } from 'node:fs';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'gridiron-gamble-uzuqo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

const OWNER = 'pp-owner';
const ADMIN = 'pp-admin';
const ANN = 'pp-ann';
const BOB = 'pp-bob';
const POOL = 'pp-pool';
const FUTURE = Date.now() + 10 * 86_400_000;

const PLAYOFF = {
    id: POOL,
    name: 'Playoff pool',
    type: 'NFL_PLAYOFFS',
    league: 'NFL',
    season: '2026',
    ownerId: OWNER,
    status: 'DRAFT',
    createdAt: 1,
    isLocked: false,
    picksRevealed: false,
    lockDate: FUTURE,
    teams: [],
    results: {},
    entries: { e1: { id: 'e1', userId: ANN, userName: 'Ann', totalScore: 0 } },
    participantIds: [ANN, BOB],
    settings: { entryFee: 20 },
};
const PICKS = { userId: ANN, rankings: { SEA: 14 }, tiebreaker: 44, updatedAt: 1 };

const reset = async (data) => {
    await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pools', POOL), data);
        await setDoc(doc(ctx.firestore(), 'pools', POOL, 'playoffPicks', 'e1'), PICKS);
    });
};

await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', ADMIN), { role: 'SUPER_ADMIN' });
    await setDoc(doc(ctx.firestore(), 'users', OWNER), { role: 'COMMISSIONER' });
});

const owner = env.authenticatedContext(OWNER).firestore();
const admin = env.authenticatedContext(ADMIN, { role: 'SUPER_ADMIN' }).firestore();
const ann = env.authenticatedContext(ANN).firestore();
const bob = env.authenticatedContext(BOB).firestore();
const guest = env.unauthenticatedContext().firestore();

const pool = (db) => doc(db, 'pools', POOL);
const picks = (db, id = 'e1') => doc(db, 'pools', POOL, 'playoffPicks', id);
const mine = (db, uid) => query(collection(db, 'pools', POOL, 'playoffPicks'), where('userId', '==', uid));
const all = (db) => collection(db, 'pools', POOL, 'playoffPicks');

let failures = 0;
let cases = 0;
const check = async (label, setup, promiseFn) => {
    cases++;
    await reset(setup);
    try {
        await promiseFn();
        console.log(`  PASS  ${label}`);
    } catch (err) {
        failures++;
        console.log(`  FAIL  ${label} — ${err?.message || err}`);
    }
};
const refused = (label, fn, setup = PLAYOFF) => check(`refused: ${label}`, setup, () => assertFails(fn()));
const allowed = (label, fn, setup = PLAYOFF) => check(`allowed: ${label}`, setup, () => assertSucceeds(fn()));

console.log('Playoff Challenge picks (PLAN-PLAYOFF-CHALLENGE-READY PR 3)');

// ---- A. who reads a picks document -----------------------------------------------
console.log('\nA. reading picks');
await allowed('the player reads their own picks by id', () => getDoc(picks(ann)));
await allowed('the player reads their own picks by a query on their uid', () => getDocs(mine(ann, ANN)));
await allowed('a super admin reads picks', () => getDoc(picks(admin)));
await refused('another player reads the picks by id', () => getDoc(picks(bob)));
await refused('another player queries the first player\'s uid', () => getDocs(mine(bob, ANN)));
await refused('another player lists every picks document', () => getDocs(all(bob)));
await refused('the commissioner reads a player\'s picks before the lock', () => getDoc(picks(owner)));
await refused('the commissioner lists every picks document', () => getDocs(all(owner)));
await refused('the commissioner reads picks on a locked pool too (the pool document has them then)',
    () => getDoc(picks(owner)), { ...PLAYOFF, isLocked: true, picksRevealed: true });
await refused('a visitor who is not signed in reads picks', () => getDoc(picks(guest)));
await refused('a visitor who is not signed in lists picks', () => getDocs(all(guest)));

// ---- B. no client writes ---------------------------------------------------------
console.log('\nB. writing picks');
await refused('the player changes their own picks', () => updateDoc(picks(ann), { rankings: { SEA: 1 } }));
await refused('the player creates a picks document', () => setDoc(picks(ann, 'e2'), PICKS));
await refused('the player deletes their picks', () => deleteDoc(picks(ann)));
await refused('another player takes over the picks', () => updateDoc(picks(bob), { userId: BOB }));
await refused('the commissioner writes picks', () => setDoc(picks(owner), PICKS));
await refused('a super admin writes picks from a browser', () => setDoc(picks(admin), PICKS));

// ---- C. the pool document --------------------------------------------------------
console.log('\nC. the lock and the reveal marker');
const REVEALED = { ...PLAYOFF, isLocked: true, picksRevealed: true };
await refused('the commissioner unlocks after the reveal', () => updateDoc(pool(owner), { isLocked: false }), REVEALED);
await refused('the commissioner removes isLocked after the reveal',
    () => updateDoc(pool(owner), { isLocked: null }), REVEALED);
await refused('the commissioner sets picksRevealed', () => updateDoc(pool(owner), { picksRevealed: true }));
await refused('the commissioner clears picksRevealed', () => updateDoc(pool(owner), { picksRevealed: false }), REVEALED);
await refused('the commissioner clears picksRevealed and unlocks in one write',
    () => updateDoc(pool(owner), { picksRevealed: false, isLocked: false }), REVEALED);
await allowed('the Lock button', () => updateDoc(pool(owner), { isLocked: true }));
await allowed('an unlock before the reveal', () => updateDoc(pool(owner), { isLocked: false }), { ...PLAYOFF, isLocked: true });
await allowed('a rename on a revealed pool', () => updateDoc(pool(owner), { name: 'Renamed' }), REVEALED);
await allowed('a resend of unchanged values on a revealed pool',
    () => updateDoc(pool(owner), { name: 'Renamed', isLocked: true, picksRevealed: true }), REVEALED);
const { picksRevealed: _none, ...OLD } = PLAYOFF;
await allowed('an old pool with no marker: lock and unlock', async () => {
    await updateDoc(pool(owner), { isLocked: true });
    await updateDoc(pool(owner), { isLocked: false });
}, OLD);

// ---- D. no collateral ------------------------------------------------------------
console.log('\nD. other pool types');
const BRACKET = { ...REVEALED, type: 'BRACKET', league: 'NCAA' };
await allowed('BRACKET: unlock with a field named picksRevealed', () => updateDoc(pool(owner), { isLocked: false }), BRACKET);
await allowed('BRACKET: a field named picksRevealed', () => updateDoc(pool(owner), { picksRevealed: false }), BRACKET);

await env.cleanup();

// Empty-pass guard: a broken loop above must not report a short run as green.
const EXPECTED_CASES = 11 + 6 + 10 + 2;
if (cases !== EXPECTED_CASES) {
    console.error(`\nRan ${cases} cases, expected ${EXPECTED_CASES}.`);
    process.exit(1);
}
if (failures > 0) {
    console.error(`\n${failures} of ${cases} playoffPicks rules assertion(s) FAILED`);
    process.exit(1);
}
console.log(`\nAll ${cases} playoffPicks rules assertions passed.`);
