/**
 * Firestore rules test for `playoffServerFieldsUnchanged()`
 * (PLAN-PLAYOFF-CHALLENGE-READY).
 *
 * Run:
 *   npm --prefix functions run test:rules
 *
 * What it pins:
 *   A. a Playoff Challenge commissioner cannot write entries, results, teams,
 *      the tiebreaker total or the season from a browser;
 *   B. the lock time can be moved only while it is still in the future, and
 *      only to a time in the future;
 *   C. what the commissioner's page still does keeps working: the Lock
 *      button, a rename, and a full-object resend of unchanged values;
 *   D. a SUPER_ADMIN's client writes are unchanged (current posture);
 *   E. NO COLLATERAL: the same field names on a pool of another type are not
 *      touched by this function.
 *
 * Every case starts from a freshly written pool (`reset`).
 */
import { readFileSync } from 'node:fs';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'gridiron-gamble-uzuqo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

const OWNER = 'psf-owner';
const ADMIN = 'psf-admin';
const POOL = 'psf-pool';
const DAY = 86_400_000;
const FUTURE = Date.now() + 10 * DAY;
const PAST = Date.now() - DAY;

const TEAMS = [{ id: 'SEA', name: 'Seattle Seahawks', conference: 'NFC', seed: 1, eliminated: false }];
const ENTRY = { id: 'e1', userId: 'someone', rankings: { SEA: 1 }, totalScore: 0, tiebreaker: 40 };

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
    lockDate: FUTURE,
    teams: TEAMS,
    results: {},
    entries: { e1: ENTRY },
    settings: { entryFee: 20 },
};

const reset = async (data) => {
    await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pools', POOL), data);
    });
};

await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', ADMIN), { role: 'SUPER_ADMIN' });
    await setDoc(doc(ctx.firestore(), 'users', OWNER), { role: 'COMMISSIONER' });
});

const owner = env.authenticatedContext(OWNER).firestore();
const admin = env.authenticatedContext(ADMIN, { role: 'SUPER_ADMIN' }).firestore();
const pool = (db) => doc(db, 'pools', POOL);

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
const refused = (label, setup, patch) =>
    check(`refused: ${label}`, setup, () => assertFails(updateDoc(pool(owner), patch)));
const allowed = (label, setup, patch, db = owner) =>
    check(`allowed: ${label}`, setup, () => assertSucceeds(updateDoc(pool(db), patch)));

console.log('playoffServerFieldsUnchanged (PLAN-PLAYOFF-CHALLENGE-READY)');

// ---- A. server-owned ------------------------------------------------------------
console.log('\nA. server-owned on a Playoff Challenge pool');
await refused('entries — give an entry a score', PLAYOFF, { 'entries.e1.totalScore': 999 });
await refused('entries — mark an entry paid', PLAYOFF, { 'entries.e1.paid': true });
await refused('entries — rewrite a ranking', PLAYOFF, { 'entries.e1.rankings': { SEA: 14 } });
await refused('entries — add an entry', PLAYOFF, { 'entries.e2': { ...ENTRY, id: 'e2' } });
await refused('results — name a winner', PLAYOFF, { results: { WILD_CARD: ['SEA'] } });
await refused('teams — swap the field', PLAYOFF, { teams: [] });
await refused('superBowlTotal — set the tiebreaker answer', PLAYOFF, { superBowlTotal: 40 });
await refused('season — move the pool to another season', PLAYOFF, { season: '2025' });

// ---- B. the lock time -----------------------------------------------------------
console.log('\nB. the lock time');
await allowed('lockDate moved while it is still in the future', PLAYOFF, { lockDate: FUTURE + DAY });
await refused('lockDate moved to the past', PLAYOFF, { lockDate: PAST });
await refused('lockDate moved after it has passed (reopen after kickoff)', { ...PLAYOFF, lockDate: PAST }, { lockDate: FUTURE });
await refused('lockDate cleared', PLAYOFF, { lockDate: null });
await refused('lockDate set to a string', PLAYOFF, { lockDate: '2027-01-10T18:00' });
const { lockDate: _none, ...NO_LOCK } = PLAYOFF;
await allowed('lockDate set on an old pool that has none', NO_LOCK, { lockDate: FUTURE });

// ---- C. what the commissioner page still does -------------------------------------
console.log('\nC. the commissioner page');
await allowed('isLocked: true — the Lock button', PLAYOFF, { isLocked: true });
await allowed('isLocked: false — unlock (the server still closes picks)', { ...PLAYOFF, isLocked: true }, { isLocked: false });
await allowed('an ordinary field', PLAYOFF, { name: 'Renamed' });
await allowed('a full-object resend of unchanged values', PLAYOFF, {
    name: 'Renamed', entries: PLAYOFF.entries, results: PLAYOFF.results, teams: PLAYOFF.teams, season: PLAYOFF.season, lockDate: PLAYOFF.lockDate,
});

// ---- D. super admin ---------------------------------------------------------------
console.log('\nD. a SUPER_ADMIN client write is unchanged');
await allowed('super admin: results', PLAYOFF, { results: { WILD_CARD: ['SEA'] } }, admin);
await allowed('super admin: entries', PLAYOFF, { 'entries.e1.paid': true }, admin);

// ---- E. no collateral -------------------------------------------------------------
console.log('\nE. other pool types are not touched by this function');
const BRACKET = { ...PLAYOFF, type: 'BRACKET', league: 'NCAA' };
await allowed('BRACKET: a field named results', BRACKET, { results: { x: 1 } });
await allowed('BRACKET: a field named teams', BRACKET, { teams: [] });
await allowed('BRACKET: lockDate in the past', BRACKET, { lockDate: PAST });
const PROPS = { ...PLAYOFF, type: 'PROPS' };
await allowed('PROPS: a field named entries', PROPS, { 'entries.e1.paid': true });
// A pool from before `type` existed has no such field. Reading a missing
// field is a rules ERROR, and an error denies: the function must not make
// every manager update of those pools fail (codex r3).
const { type: _noType, ...NO_TYPE } = PLAYOFF;
await allowed('a pool with no type field: rename', NO_TYPE, { name: 'Renamed' });
await allowed('a pool with no type field: a field named season', NO_TYPE, { season: '2027' });

await env.cleanup();

// Empty-pass guard: a broken loop above must not report a short run as green.
const EXPECTED_CASES = 8 + 6 + 4 + 2 + 6;
if (cases !== EXPECTED_CASES) {
    console.error(`\nRan ${cases} cases, expected ${EXPECTED_CASES}.`);
    process.exit(1);
}
if (failures > 0) {
    console.error(`\n${failures} of ${cases} playoffServerFields rules assertion(s) FAILED`);
    process.exit(1);
}
console.log(`\nAll ${cases} playoffServerFields rules assertions passed.`);
