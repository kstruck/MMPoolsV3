/**
 * Firestore rules test for the `users/{uid}` CREATE-branch entitlement guard
 * (PLAN-USERS-CREATE-ENTITLEMENT-GUARD).
 *
 * Run:
 *   npx firebase emulators:exec --only firestore \
 *     "node functions/scripts/usersEntitlementFields.rules.test.mjs"
 *
 * ## Why this rule exists
 *
 * `users/{uid}` self-writes are gated by a two-branch rule. The UPDATE branch
 * (`resource != null`) blocks a client from changing six server-owned fields:
 * `role`, `referralCredits`, `freePoolsAvailable`, `poolCredits`,
 * `activeBundleType`, `bundleExpiresAt`. The CREATE branch (`resource == null`)
 * only checked that `role` is MEMBER/PARTICIPANT — it placed NO constraint on
 * the five credit/entitlement fields.
 *
 * Those fields are the entitlement source of truth at checkout:
 * `functions/src/stripe.ts` reads `users/{uid}.freePoolsAvailable > 0` (and the
 * `poolCredits[]` array) to activate a paid pool for $0, then decrements it. The
 * UPDATE branch protects them precisely because they are trusted — but a fresh
 * account self-CREATES its own `users/{uid}` doc (`authService.syncUserToFirestore`
 * does `getDoc -> setDoc(merge)` the instant after signup), and the server-side
 * `onUserCreated` Auth trigger is asynchronous and, on the exists-path, only
 * FILLS missing index fields — it never clears entitlement fields. So a client
 * that wins the create race could ship `freePoolsAvailable: 9999` (or a forged
 * `poolCredits` entry) and self-grant free paid pools. Accounts are free, so the
 * race is retryable until the create lands first.
 *
 * The fix mirrors the UPDATE protection onto CREATE: a self-create payload may
 * not carry any of the five entitlement keys. The server stamps them later via
 * the Admin SDK (referral.ts, stripe.ts, adminBillingOps.ts), which bypasses
 * rules.
 *
 * ## ⚠️ What this test is really for
 *
 * The guard is `keys().hasAny([...])` on the CREATE branch, a near-twin of the
 * `affectedKeys().hasAny([...])` on the UPDATE branch — exactly the kind of line
 * someone later "tidies" as a duplicate. The SUCCEED cases matter as much as the
 * FAIL ones: a real signup payload (id/email/name/role/referralCode/
 * referralCount/...) carries none of the five keys and MUST still create, or the
 * fix breaks every new account.
 */
import { readFileSync } from 'node:fs';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

const PROJECT_ID = 'gridiron-gamble-uzuqo';

const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

// Distinct uids per create case: a denied create leaves no doc, but an allowed
// one does, and a second write to the same id would take the UPDATE branch.
const U_FREE = 'ent-free';
const U_CREDITS = 'ent-credits';
const U_BUNDLE = 'ent-bundle';
const U_BUNDLE_EXPIRY = 'ent-bundle-expiry';
const U_REFCREDITS = 'ent-refcredits';
const U_OK_MEMBER = 'ent-ok-member';
const U_OK_PARTICIPANT = 'ent-ok-participant';
const U_BAD_ROLE = 'ent-bad-role';
const U_UPDATE = 'ent-update';

// A realistic signup payload (authService.syncUserToFirestore), minus the five
// entitlement keys. `referralCode`/`referralCount` are NOT blocked — only
// `referralCredits` is — so they belong here to prove the guard is surgical.
// `referralCode` is the caller's own uid and `email` is the one on their token:
// both are checked by the profile rules (userProfileFields.rules.test.mjs), so
// each case builds its payload for its own uid.
const legitCreate = (uid) => ({
    email: 'a@example.com',
    name: 'A Member',
    picture: null,
    registrationMethod: 'email',
    referralCode: uid,
    referralCount: 0,
    createdAt: Date.now(),
    provider: 'password',
});

// Seed the UPDATE-branch user doc with rules disabled (a real one is created by
// the server trigger / Admin SDK, which bypass rules).
await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', U_UPDATE), {
        ...legitCreate(U_UPDATE),
        role: 'MEMBER',
        freePoolsAvailable: 0,
    });
});

let failures = 0;
const check = async (label, promise) => {
    try {
        await promise;
        console.log(`  PASS  ${label}`);
    } catch (err) {
        failures++;
        console.log(`  FAIL  ${label} — ${err?.message || err}`);
    }
};

console.log('users/{uid} create-branch entitlement guard (PLAN-USERS-CREATE-ENTITLEMENT-GUARD)');

const asUser = (uid) => env.authenticatedContext(uid, { email: 'a@example.com' }).firestore();

// 1 — the attack this rule exists to stop: forge the universal free-pool credit
// on self-create. stripe.ts reads this to activate a paid pool for $0.
await check(
    'a user CANNOT self-create with a forged freePoolsAvailable',
    assertFails(setDoc(doc(asUser(U_FREE), 'users', U_FREE), {
        ...legitCreate(U_FREE), role: 'MEMBER', freePoolsAvailable: 9999,
    })),
);

// 2 — the same bypass via the custom-credit array (stripe.ts matches
// poolCredits[].id for a $0 activation).
await check(
    'a user CANNOT self-create with a forged poolCredits array',
    assertFails(setDoc(doc(asUser(U_CREDITS), 'users', U_CREDITS), {
        ...legitCreate(U_CREDITS), role: 'MEMBER',
        poolCredits: [{ id: 'forged', isUsed: false }],
    })),
);

// 3 — the bundle entitlement pair, ONE FIELD PER CASE (codex, 2026-12-08). The
// rule denies a create that has ANY protected key, so one case that sends both
// still passes when either key is dropped from the guard.
await check(
    'a user CANNOT self-create with a forged activeBundleType',
    assertFails(setDoc(doc(asUser(U_BUNDLE), 'users', U_BUNDLE), {
        ...legitCreate(U_BUNDLE), role: 'MEMBER', activeBundleType: 'UNLIMITED',
    })),
);
await check(
    'a user CANNOT self-create with a forged bundleExpiresAt',
    assertFails(setDoc(doc(asUser(U_BUNDLE_EXPIRY), 'users', U_BUNDLE_EXPIRY), {
        ...legitCreate(U_BUNDLE_EXPIRY), role: 'MEMBER', bundleExpiresAt: 9999999999999,
    })),
);

// 4 — referral credits (the referral economy's currency; referral.ts awards it).
await check(
    'a user CANNOT self-create with a forged referralCredits',
    assertFails(setDoc(doc(asUser(U_REFCREDITS), 'users', U_REFCREDITS), {
        ...legitCreate(U_REFCREDITS), role: 'MEMBER', referralCredits: 9999,
    })),
);

// 5 — 🛑 THE CASE THAT WOULD BREAK EVERY SIGNUP. A real client create carries no
// entitlement key, so it must still pass. If this fails, the guard is too wide.
await check(
    'a user CAN still self-create a normal MEMBER profile',
    assertSucceeds(setDoc(doc(asUser(U_OK_MEMBER), 'users', U_OK_MEMBER), {
        ...legitCreate(U_OK_MEMBER), role: 'MEMBER',
    })),
);

// 6 — PARTICIPANT is still accepted during the role-rename migration window.
await check(
    'a user CAN still self-create a PARTICIPANT profile (migration window)',
    assertSucceeds(setDoc(doc(asUser(U_OK_PARTICIPANT), 'users', U_OK_PARTICIPANT), {
        ...legitCreate(U_OK_PARTICIPANT), role: 'PARTICIPANT',
    })),
);

// 7 — existing behaviour, kept as a regression guard: a self-create cannot mint
// a privileged role. (No SUPER_ADMIN claim on this context, so isSuperAdmin()
// is false too.)
await check(
    'a user CANNOT self-create with a privileged role',
    assertFails(setDoc(doc(asUser(U_BAD_ROLE), 'users', U_BAD_ROLE), {
        ...legitCreate(U_BAD_ROLE), role: 'SUPER_ADMIN',
    })),
);

// 8 — the UPDATE-branch protection this fix mirrors: it must still hold, so the
// two branches cannot drift apart again.
await check(
    'a user CANNOT update freePoolsAvailable on their existing doc',
    assertFails(updateDoc(doc(asUser(U_UPDATE), 'users', U_UPDATE), {
        freePoolsAvailable: 9999,
    })),
);

// 9 — no collateral: an ordinary self-edit still works.
await check(
    'a user CAN still update an ordinary profile field',
    assertSucceeds(updateDoc(doc(asUser(U_UPDATE), 'users', U_UPDATE), {
        name: 'Renamed',
    })),
);

await env.cleanup();

if (failures > 0) {
    console.error(`\n${failures} users-entitlement rules assertion(s) FAILED`);
    process.exit(1);
}
console.log('\nAll users-entitlement rules assertions passed.');
