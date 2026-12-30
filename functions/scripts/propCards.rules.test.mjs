/**
 * Firestore rules test for the Side Hustle (props) rules
 * (PLAN-SIDE-HUSTLE-READY): `match /propCards/{cardId}` and
 * `propsServerFieldsUnchanged()`.
 *
 * Run:
 *   npm --prefix functions run test:rules
 *
 * What it pins:
 *   A. before picks close, a card is read by its player, the commissioner and
 *      a super admin, and by NO other player; a player's list needs their own
 *      uid as its filter;
 *   B. once picks are closed (locked, or past the lock time of a stand-alone
 *      pool) every signed-in user reads every card; a visitor who is not
 *      signed in never does;
 *   C. an add-on has no lock time of its own: a past `lockDate` on a squares
 *      pool opens nothing;
 *   D. NO client writes a card: not the player, not the commissioner, not a
 *      super admin;
 *   E. on the pool document the commissioner cannot write the card count or
 *      the tiebreaker result, cannot change the questions once a card exists,
 *      and can move the lock time only future to future;
 *   F. what the commissioner's screens still do keeps working.
 *
 * Every case starts from a freshly written pool and cards (`reset`).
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

const OWNER = 'pc-owner';
const MANAGER = 'pc-manager';
const ADMIN = 'pc-admin';
const ANN = 'pc-ann';
const BOB = 'pc-bob';
const POOL = 'pc-pool';
const DAY = 86_400_000;
const FUTURE = Date.now() + 10 * DAY;
const PAST = Date.now() - DAY;

const QUESTIONS = [
    { id: 'q1', text: 'Coin toss?', options: ['Heads', 'Tails'], points: 1, type: 'standard' },
    { id: 'q2', text: 'First score?', options: ['TD', 'FG', 'Safety'], points: 1, type: 'standard' },
];

const PROPS_POOL = {
    id: POOL,
    name: 'Side Hustle',
    type: 'PROPS',
    ownerId: OWNER,
    managerUid: MANAGER,
    status: 'DRAFT',
    createdAt: 1,
    isLocked: false,
    lockDate: FUTURE,
    propCardCount: 0,
    props: { enabled: true, cost: 5, maxCards: 2, questions: QUESTIONS },
};
const SQUARES_ADDON = {
    id: POOL,
    name: 'Squares with props',
    type: 'SQUARES',
    ownerId: OWNER,
    status: 'DRAFT',
    createdAt: 1,
    isLocked: false,
    props: { enabled: true, cost: 5, maxCards: 1, questions: QUESTIONS },
};

const ANN_CARD = { userId: ANN, userName: 'Ann', cardName: 'Card #1', purchasedAt: 1, answers: { q1: 0, q2: 1 }, score: 0, tiebreakerVal: 44 };
const BOB_CARD = { userId: BOB, userName: 'Bob', cardName: 'Card #1', purchasedAt: 2, answers: { q1: 1, q2: 2 }, score: 0 };

const reset = async (poolData) => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'users', ADMIN), { role: 'SUPER_ADMIN' });
        await setDoc(doc(db, 'pools', POOL), poolData);
        await setDoc(doc(db, 'pools', POOL, 'propCards', 'ann-card'), ANN_CARD);
        await setDoc(doc(db, 'pools', POOL, 'propCards', 'bob-card'), BOB_CARD);
    });
};

const as = {
    owner: env.authenticatedContext(OWNER).firestore(),
    manager: env.authenticatedContext(MANAGER).firestore(),
    admin: env.authenticatedContext(ADMIN, { role: 'SUPER_ADMIN' }).firestore(),
    ann: env.authenticatedContext(ANN).firestore(),
    bob: env.authenticatedContext(BOB).firestore(),
    visitor: env.unauthenticatedContext().firestore(),
};
const pool = (db) => doc(db, 'pools', POOL);
const card = (db, id) => doc(db, 'pools', POOL, 'propCards', id);
const cards = (db) => collection(db, 'pools', POOL, 'propCards');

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
const refused = (label, setup, fn) => check(`refused: ${label}`, setup, () => assertFails(fn()));
const allowed = (label, setup, fn) => check(`allowed: ${label}`, setup, () => assertSucceeds(fn()));

console.log('Side Hustle rules (PLAN-SIDE-HUSTLE-READY)');

// ---- A. before picks close ---------------------------------------------------------
console.log('\nA. before picks close');
await allowed('a player reads their own card', PROPS_POOL, () => getDoc(card(as.ann, 'ann-card')));
await refused('a second player reads another player\'s card', PROPS_POOL, () => getDoc(card(as.bob, 'ann-card')));
await refused('a player lists the whole collection', PROPS_POOL, () => getDocs(cards(as.bob)));
await refused('a player lists another player\'s cards', PROPS_POOL, () => getDocs(query(cards(as.bob), where('userId', '==', ANN))));
await allowed('a player lists their own cards', PROPS_POOL, () => getDocs(query(cards(as.bob), where('userId', '==', BOB))));
await allowed('the owner reads a card', PROPS_POOL, () => getDoc(card(as.owner, 'ann-card')));
await allowed('the owner lists the whole collection', PROPS_POOL, () => getDocs(cards(as.owner)));
await allowed('the manager reads a card', PROPS_POOL, () => getDoc(card(as.manager, 'bob-card')));
await allowed('the manager lists the whole collection', PROPS_POOL, () => getDocs(cards(as.manager)));
await allowed('a super admin lists the whole collection', PROPS_POOL, () => getDocs(cards(as.admin)));
await refused('a visitor who is not signed in reads a card', PROPS_POOL, () => getDoc(card(as.visitor, 'ann-card')));

// ---- B. once picks are closed --------------------------------------------------------
console.log('\nB. once picks are closed');
const LOCKED = { ...PROPS_POOL, isLocked: true };
const PAST_LOCK = { ...PROPS_POOL, lockDate: PAST };
await allowed('locked: a second player reads another player\'s card', LOCKED, () => getDoc(card(as.bob, 'ann-card')));
await allowed('locked: a player lists the whole collection', LOCKED, () => getDocs(cards(as.bob)));
await allowed('past the lock time, not yet locked: a second player reads the card', PAST_LOCK, () => getDoc(card(as.bob, 'ann-card')));
await allowed('past the lock time, not yet locked: a player lists the whole collection', PAST_LOCK, () => getDocs(cards(as.bob)));
await refused('locked: a visitor who is not signed in still reads nothing', LOCKED, () => getDocs(cards(as.visitor)));
const { lockDate: _noLock, ...NO_LOCK } = PROPS_POOL;
await refused('a stand-alone pool with no lock time, not locked: still private', NO_LOCK, () => getDoc(card(as.bob, 'ann-card')));

// ---- C. an add-on --------------------------------------------------------------------
console.log('\nC. a props add-on on a squares pool');
await refused('open grid: a second player reads another player\'s card', SQUARES_ADDON, () => getDoc(card(as.bob, 'ann-card')));
await refused('a past lockDate on a squares pool opens nothing', { ...SQUARES_ADDON, lockDate: PAST }, () => getDoc(card(as.bob, 'ann-card')));
await allowed('locked grid: a second player reads the card', { ...SQUARES_ADDON, isLocked: true }, () => getDoc(card(as.bob, 'ann-card')));
await allowed('open grid: the player reads their own card', SQUARES_ADDON, () => getDoc(card(as.ann, 'ann-card')));

// ---- D. no client writes a card -------------------------------------------------------
console.log('\nD. no client writes a card');
await refused('a player changes their own answers', PROPS_POOL, () => updateDoc(card(as.ann, 'ann-card'), { answers: { q1: 1, q2: 1 } }));
await refused('a player gives their own card a score', PROPS_POOL, () => updateDoc(card(as.ann, 'ann-card'), { score: 99 }));
await refused('a player creates a card', PROPS_POOL, () => setDoc(card(as.ann, 'second'), ANN_CARD));
await refused('a player deletes their own card', PROPS_POOL, () => deleteDoc(card(as.ann, 'ann-card')));
await refused('the owner marks a card paid', PROPS_POOL, () => updateDoc(card(as.owner, 'ann-card'), { isPaid: true }));
await refused('the owner deletes a card', PROPS_POOL, () => deleteDoc(card(as.owner, 'ann-card')));
await refused('the manager renames a card\'s player', PROPS_POOL, () => updateDoc(card(as.manager, 'ann-card'), { userName: 'X' }));
await refused('a super admin writes a card', PROPS_POOL, () => updateDoc(card(as.admin, 'ann-card'), { isPaid: true }));
await refused('a super admin deletes a card', PROPS_POOL, () => deleteDoc(card(as.admin, 'ann-card')));

// ---- E. the pool document ---------------------------------------------------------------
console.log('\nE. server-owned on the pool document');
const WITH_CARDS = { ...PROPS_POOL, propCardCount: 2 };
const GRADED = [{ ...QUESTIONS[0], correctOption: 0 }, QUESTIONS[1]];
await refused('propCardCount', PROPS_POOL, () => updateDoc(pool(as.owner), { propCardCount: 0 + 5 }));
await refused('propCardCount reset to zero, to unfreeze the questions', WITH_CARDS, () => updateDoc(pool(as.owner), { propCardCount: 0 }));
await refused('propTiebreakerActual', PROPS_POOL, () => updateDoc(pool(as.owner), { propTiebreakerActual: 44 }));
// codex r2/r3: the two counters are for the callables alone, a super admin's
// browser included. The question freeze is not: the super admin can correct a
// question after the first card.
await refused('propCardCount, by a super admin', WITH_CARDS, () => updateDoc(pool(as.admin), { propCardCount: 0 }));
await refused('propTiebreakerActual, by a super admin', PROPS_POOL, () => updateDoc(pool(as.admin), { propTiebreakerActual: 40 }));
await allowed('a super admin edits another field of the pool', WITH_CARDS, () => updateDoc(pool(as.admin), { name: 'Renamed' }));
await refused('propCardCount on a squares add-on', SQUARES_ADDON, () => updateDoc(pool(as.owner), { propCardCount: 3 }));
await refused('cards exist: remove a question', WITH_CARDS, () => updateDoc(pool(as.owner), { 'props.questions': [QUESTIONS[0]] }));
await refused('cards exist: re-order the questions', WITH_CARDS, () => updateDoc(pool(as.owner), { 'props.questions': [QUESTIONS[1], QUESTIONS[0]] }));
await refused('cards exist: add a question', WITH_CARDS, () =>
    updateDoc(pool(as.owner), { 'props.questions': [...QUESTIONS, { id: 'q3', text: 'New?', options: ['a', 'b'], points: 1, type: 'standard' }] }));
await refused('cards exist: write a grade from the browser', WITH_CARDS, () => updateDoc(pool(as.owner), { 'props.questions': GRADED }));
await refused('cards exist: a stale tab drops a grade', { ...WITH_CARDS, props: { ...WITH_CARDS.props, questions: GRADED } }, () =>
    updateDoc(pool(as.owner), { props: { ...WITH_CARDS.props, questions: QUESTIONS } }));
await refused('cards exist on a squares add-on: remove a question', { ...SQUARES_ADDON, propCardCount: 1 }, () =>
    updateDoc(pool(as.owner), { 'props.questions': [QUESTIONS[0]] }));
await refused('lockDate moved to the past', PROPS_POOL, () => updateDoc(pool(as.owner), { lockDate: PAST }));
await refused('lockDate moved after it has passed (reopen cards after kickoff)', PAST_LOCK, () => updateDoc(pool(as.owner), { lockDate: FUTURE }));
await refused('lockDate cleared', PROPS_POOL, () => updateDoc(pool(as.owner), { lockDate: null }));

// ---- F. what the commissioner's screens still do -------------------------------------------
console.log('\nF. the commissioner\'s screens');
await allowed('no cards yet: edit the questions', PROPS_POOL, () => updateDoc(pool(as.owner), { 'props.questions': [QUESTIONS[0]] }));
await allowed('cards exist: a whole-object save with the same questions', WITH_CARDS, () =>
    updateDoc(pool(as.owner), { name: 'Renamed', props: { ...WITH_CARDS.props, cost: 10 } }));
await allowed('cards exist: the Lock button', WITH_CARDS, () => updateDoc(pool(as.owner), { isLocked: true }));
await allowed('lockDate moved while it is still in the future', PROPS_POOL, () => updateDoc(pool(as.owner), { lockDate: FUTURE + DAY }));
await allowed('lockDate set on an old pool that has none', NO_LOCK, () => updateDoc(pool(as.owner), { lockDate: FUTURE }));
await allowed('a squares pool with no props at all: an ordinary save', { ...SQUARES_ADDON, props: null }, () => updateDoc(pool(as.owner), { name: 'Renamed' }));
const { props: _noProps, ...NO_PROPS } = SQUARES_ADDON;
await allowed('a pool with no props field: an ordinary save', NO_PROPS, () => updateDoc(pool(as.owner), { name: 'Renamed' }));
const { type: _noType, ...NO_TYPE } = NO_PROPS;
await allowed('a pool with no type field: an ordinary save', NO_TYPE, () => updateDoc(pool(as.owner), { name: 'Renamed' }));
await allowed('a squares pool: lockDate in the past is not this function\'s business', SQUARES_ADDON, () => updateDoc(pool(as.owner), { lockDate: PAST }));

await env.cleanup();

// Empty-pass guard: a broken loop above must not report a short run as green.
const EXPECTED_CASES = 11 + 6 + 4 + 9 + 16 + 9;
if (cases !== EXPECTED_CASES) {
    console.error(`\nRan ${cases} cases, expected ${EXPECTED_CASES}.`);
    process.exit(1);
}
if (failures > 0) {
    console.error(`\n${failures} of ${cases} propCards rules assertion(s) FAILED`);
    process.exit(1);
}
console.log(`\nAll ${cases} propCards rules assertions passed.`);
