/**
 * Firestore rules test for the ADR 0005 Phase 2 entry-read tightening + the
 * standings projection (PLAN-PLAYER-PROFILES.md).
 *
 * Run:
 *   npx firebase emulators:exec --only firestore \
 *     "node functions/scripts/entriesStandings.rules.test.mjs"
 *
 * Verifies (NFL pool, LOCKED):
 *   - a member reads their OWN entry
 *   - a member CANNOT read another member's entry (pre-FINAL)
 *   - the pool OWNER and MANAGER cannot read another member's entry either —
 *     PLAN-COMMISSIONER-BLIND-PICKS T3, 2026-08-12. They used to be able to, at
 *     any time, which is exactly what that plan removed; commissioner reads now
 *     go through the `getPoolPicks` callable, which has a server-side clock.
 *   - a SUPER_ADMIN still reads every entry (Kevin's ruling: superadmin only)
 *   - members read /standings/current; non-participants and guests cannot
 * Verifies (NFL pool, FINAL): a member CAN read another member's entry
 * Verifies (BRACKET pool): nobody but the owner of an entry and a super admin reads it
 *   while picks can still change; members, the owner and the manager read all after the lock
 */
import { readFileSync } from 'node:fs';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where } from 'firebase/firestore';

const PROJECT_ID = 'gridiron-gamble-uzuqo';

const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

const OWNER = 'owner1';
const MANAGER = 'manager1';
const ALICE = 'alice';
const BOB = 'bob';
const OUTSIDER = 'outsider';
const ADMIN = 'superadmin1';

await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    // NFL pickem pool, locked mid-season
    await setDoc(doc(db, 'pools', 'nfl1'), {
        type: 'NFL_PICKEM', status: 'LOCKED', isLocked: true,
        ownerId: OWNER, managerUid: MANAGER,
        participantIds: [OWNER, ALICE, BOB],
    });
    // The commissioner plays too — the case PLAN-COMMISSIONER-BLIND-PICKS calls
    // the most likely way to ship a visible regression.
    await setDoc(doc(db, 'pools', 'nfl1', 'entries', OWNER), { ownerUid: OWNER, picks: { g9: 'SF' } });
    await setDoc(doc(db, 'pools', 'nfl1', 'entries', ALICE), { ownerUid: ALICE, picks: { g9: 'KC' } });
    await setDoc(doc(db, 'pools', 'nfl1', 'entries', BOB), { ownerUid: BOB, picks: { g9: 'BUF' } });
    await setDoc(doc(db, 'pools', 'nfl1', 'standings', 'current'), {
        poolType: 'NFL_PICKEM', lastScoredWeek: 1,
        rows: [{ ownerUid: ALICE, userName: 'Alice', totalScore: 9 }],
    });
    // Same pool shape but FINAL
    await setDoc(doc(db, 'pools', 'nfl2'), {
        type: 'NFL_PICKEM', status: 'FINAL',
        ownerId: OWNER, participantIds: [ALICE, BOB],
    });
    await setDoc(doc(db, 'pools', 'nfl2', 'entries', BOB), { ownerUid: BOB, picks: { g9: 'BUF' } });
    // Bracket pool, locked — coarse read is by design
    await setDoc(doc(db, 'pools', 'br1'), {
        type: 'BRACKET', status: 'LOCKED', isLocked: true,
        ownerId: OWNER, participantIds: [ALICE, BOB],
    });
    await setDoc(doc(db, 'pools', 'br1', 'entries', 'bobEntry'), { ownerUid: BOB, picks: { s1: 't1' } });
});

const alice = env.authenticatedContext(ALICE).firestore();
const owner = env.authenticatedContext(OWNER).firestore();
const manager = env.authenticatedContext(MANAGER).firestore();
const outsider = env.authenticatedContext(OUTSIDER).firestore();
const superadmin = env.authenticatedContext(ADMIN, { role: 'SUPER_ADMIN' }).firestore();
const guest = env.unauthenticatedContext().firestore();

// --- NFL LOCKED: own yes; other's no for EVERYONE but SUPER_ADMIN ---
await assertSucceeds(getDoc(doc(alice, 'pools', 'nfl1', 'entries', ALICE)));
await assertFails(getDoc(doc(alice, 'pools', 'nfl1', 'entries', BOB)));
// The commissioner-blind pair. If either of these two starts SUCCEEDING, the
// owner/manager clauses have been re-added to the entries read rule and every
// pool's commissioner can read every member's picks before kickoff again.
await assertFails(getDoc(doc(owner, 'pools', 'nfl1', 'entries', BOB)));
await assertFails(getDoc(doc(manager, 'pools', 'nfl1', 'entries', BOB)));
// ...and the owner still reads their OWN entry, which is what keeps a
// commissioner who plays from losing their own picks.
await assertSucceeds(getDoc(doc(owner, 'pools', 'nfl1', 'entries', OWNER)));
await assertSucceeds(getDoc(doc(superadmin, 'pools', 'nfl1', 'entries', BOB)));
await assertFails(getDoc(doc(outsider, 'pools', 'nfl1', 'entries', BOB)));

// --- Standings projection: participants yes, outsiders/guests no, writes never ---
await assertSucceeds(getDoc(doc(alice, 'pools', 'nfl1', 'standings', 'current')));
await assertSucceeds(getDoc(doc(owner, 'pools', 'nfl1', 'standings', 'current')));
await assertFails(getDoc(doc(outsider, 'pools', 'nfl1', 'standings', 'current')));
await assertFails(getDoc(doc(guest, 'pools', 'nfl1', 'standings', 'current')));
await assertFails(setDoc(doc(alice, 'pools', 'nfl1', 'standings', 'current'), { rows: [] }));

// --- NFL FINAL: participant reads another's entry ---
await assertSucceeds(getDoc(doc(alice, 'pools', 'nfl2', 'entries', BOB)));

// --- BRACKET LOCKED: coarse participant read unchanged ---
await assertSucceeds(getDoc(doc(alice, 'pools', 'br1', 'entries', 'bobEntry')));
await assertFails(getDoc(doc(outsider, 'pools', 'br1', 'entries', 'bobEntry')));

// --- BRACKET: who sees whose bracket, by status (PLAN-BRACKET-LAUNCH-BUGS) ---
// The queries are the two that the pool page makes.
const everyEntry = (db, pool) => query(collection(db, 'pools', pool, 'entries'), orderBy('score', 'desc'));
const ownEntries = (db, pool, uid) => query(collection(db, 'pools', pool, 'entries'), where('ownerUid', '==', uid));
const BRACKET_STATES = [
    ['OPEN', {}, false],
    // A manager can write both of these from a browser while picks can still change.
    ['OPEN', { isLocked: true }, false],
    ['FINAL', { isLocked: true }, false],
    ['LOCKED', {}, true],
    ['LIVE', {}, true],
    ['COMPLETED', {}, true],
];
for (const [i, [status, extra, revealed]] of BRACKET_STATES.entries()) {
    const id = `br-state-${i}`;
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'pools', id), {
            type: 'BRACKET', status, ownerId: OWNER, managerUid: MANAGER, participantIds: [ALICE, BOB], ...extra,
        });
        await setDoc(doc(db, 'pools', id, 'entries', 'aliceEntry'), { ownerUid: ALICE, score: 1, picks: { s: 'DUKE' } });
        await setDoc(doc(db, 'pools', id, 'entries', 'bobEntry'), { ownerUid: BOB, score: 2, picks: { s: 'UNC' } });
    });
    const expected = revealed ? assertSucceeds : assertFails;
    for (const reader of [alice, owner, manager]) {
        await expected(getDoc(doc(reader, 'pools', id, 'entries', 'bobEntry')));
        await expected(getDocs(everyEntry(reader, id)));
    }
    await assertSucceeds(getDocs(ownEntries(alice, id, ALICE)));
    await assertSucceeds(getDocs(everyEntry(superadmin, id)));
    await assertFails(getDoc(doc(outsider, 'pools', id, 'entries', 'bobEntry')));
    await assertFails(getDocs(everyEntry(outsider, id)));
    await assertFails(getDocs(everyEntry(guest, id)));
}

// --- BRACKET: only the server counts entries (the paid ceiling and the pot read it) ---
await assertFails(updateDoc(doc(owner, 'pools', 'br-state-0'), { entryCount: 999 }));
await assertFails(updateDoc(doc(manager, 'pools', 'br-state-0'), { entryCount: 999 }));
await assertSucceeds(updateDoc(doc(owner, 'pools', 'br-state-0'), { status: 'OPEN', lockAt: 4102444800000 }));

await env.cleanup();
console.log('entriesStandings.rules.test.mjs: ALL ASSERTIONS PASSED');
