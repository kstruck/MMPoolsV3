/**
 * Firestore rules test: what a member may write to their own `users/{uid}`.
 *
 * Run all rules tests:  npm --prefix functions run test:rules
 *
 * The browser writes this document directly, so the rules are the only server
 * validation it gets. The field formats come from
 * tests/fixtures/profile-field-cases.json, which tests/profile-fields.test.ts
 * runs against shared/profileFields.ts too: the form and the rules must give the
 * same answer for every case.
 *
 * The SUCCEED cases carry as much weight as the FAIL ones. A rule here that is
 * too strict breaks sign-in, because `syncUserToFirestore` writes this document
 * every time somebody signs in.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteField } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'gridiron-gamble-uzuqo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});
const CASES = JSON.parse(readFileSync('tests/fixtures/profile-field-cases.json', 'utf8'));

let failures = 0;
const check = async (label, promise) => {
    try { await promise; console.log(`  PASS  ${label}`); }
    catch (err) { failures++; console.log(`  FAIL  ${label} — ${err?.message || err}`); }
};

const EMAIL = 'member@example.com';
const as = (uid, claims = { email: EMAIL }) => env.authenticatedContext(uid, claims).firestore();
const seed = (uid, data) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users', uid), data));

/** Exactly what authService.syncUserToFirestore sends for a new account. */
const clientCreate = (uid, extra = {}) => ({
    id: uid, email: EMAIL, name: 'José Ñuñez', picture: null, registrationMethod: 'email',
    referralCode: uid, referralCount: 0, createdAt: Date.now(), role: 'MEMBER', provider: 'password', ...extra,
});
/** What the server's onUserCreated trigger stores when it wins the race. */
const triggerCreate = (uid, extra = {}) => ({
    id: uid, email: EMAIL, name: 'member', picture: null, registrationMethod: 'email', provider: 'password',
    role: 'MEMBER', searchEmail: EMAIL, searchName: 'member', createdAt: Date.now(), lastLogin: new Date(), ...extra,
});

console.log('REGISTRATION AND SIGN-IN keep working');
{
    let uid = 'reg-first';
    await check('a new member creates their profile',
        assertSucceeds(setDoc(doc(as(uid), 'users', uid), clientCreate(uid), { merge: true })));
    uid = 'reg-google';
    await check('a Google member creates a profile with a photo and a referrer',
        assertSucceeds(setDoc(doc(as(uid), 'users', uid), clientCreate(uid, {
            picture: 'https://lh3.googleusercontent.com/a/x=s96-c', registrationMethod: 'google', provider: 'google', referredBy: 'friend',
        }), { merge: true })));
    uid = 'reg-race';
    await seed(uid, triggerCreate(uid));
    await check('the same create, landing AFTER the server trigger, is accepted as an update',
        assertSucceeds(setDoc(doc(as(uid), 'users', uid), clientCreate(uid, { createdAt: Date.now() + 5, referredBy: 'friend' }), { merge: true })));
    uid = 'reg-noemail';
    await check('an account with no email address still registers',
        assertSucceeds(setDoc(doc(as(uid, {}), 'users', uid), clientCreate(uid, { email: '' }), { merge: true })));
    uid = 'signin';
    await seed(uid, triggerCreate(uid, { createdAt: 1_600_000_000_000, freePoolsAvailable: 2, commissionerAggregate: { pools: 4 } }));
    await check('a returning member signs in',
        assertSucceeds(setDoc(doc(as(uid), 'users', uid), {
            name: 'member', picture: null, emailVerified: true, welcomeEmailSent: true,
        }, { merge: true })));
    await check('a member saves the profile form',
        assertSucceeds(setDoc(doc(as(uid), 'users', uid), {
            name: '山田 太郎', phone: '+81 3 1234 5678', smsOptIn: true, lastLogin: Date.now(),
            socialLinks: { twitter: 'https://x.com/a', instagram: '', facebook: '', linkedin: '', other: 'https://example.com/' },
            paymentHandles: { venmo: '@a', zelle: '', cashapp: '', paypal: '', googlePay: '' },
        }, { merge: true })));
    await check('the pool wizard adds one payment handle by path',
        assertSucceeds(updateDoc(doc(as(uid), 'users', uid), { 'paymentHandles.zelle': 'a@example.com' })));
    await check('a page from before this change re-sends its whole unchanged profile',
        assertSucceeds(setDoc(doc(as(uid), 'users', uid), {
            freePoolsAvailable: 2, commissionerAggregate: { pools: 4 }, role: 'MEMBER', phone: '', lastLogin: Date.now(),
        }, { merge: true })));
}

console.log('FIELD FORMATS (shared cases)');
{
    const uid = 'formats';
    for (const { field, value, ok, why } of CASES) {
        // A different starting value for every case, so the write is a change.
        await seed(uid, triggerCreate(uid, {
            name: 'before', phone: '+1 555 000 0000', smsOptIn: false, picture: 'https://lh3.googleusercontent.com/before',
            socialLinks: { twitter: 'https://x.com/before' }, paymentHandles: { venmo: 'before' },
        }));
        const write = updateDoc(doc(as(uid), 'users', uid), { [field]: value });
        await check(`${ok ? 'accepts' : 'refuses'} ${field}: ${why}`, ok ? assertSucceeds(write) : assertFails(write));
    }
    await check('refuses socialLinks that is not a map', assertFails(updateDoc(doc(as(uid), 'users', uid), { socialLinks: 'x' })));
    await check('refuses a huge nested payload', assertFails(updateDoc(doc(as(uid), 'users', uid), {
        paymentHandles: { venmo: 'a', junk: { deep: 'x'.repeat(100_000) } },
    })));
}

console.log('SERVER-OWNED AND UNKNOWN FIELDS');
{
    const uid = 'owned';
    const forged = {
        role: 'SUPER_ADMIN', freePoolsAvailable: 99, poolCredits: [{ id: 'x' }], referralCredits: 5,
        activeBundleType: 'UNLIMITED', bundleExpiresAt: 9e12, commissionerAggregate: { pools: 99 },
        historicalStats: { wins: 99 }, managerStats: { rating: 5 }, referralCount: 50, searchEmail: 'x@example.com',
        stripeCustomerId: 'cus_x', isAdmin: true, email: 'victim@example.com', id: 'someone-else',
        referralCode: 'someone-else', referredBy: 'owned', createdAt: 1, provider: 'saml', registrationMethod: 'admin',
        emailVerified: 'yes', lastLogin: 'now',
    };
    for (const [key, value] of Object.entries(forged)) {
        await seed(uid, triggerCreate(uid, { createdAt: 1_600_000_000_000, referralCount: 1 }));
        await check(`refuses ${key} on update`, assertFails(updateDoc(doc(as(uid), 'users', uid), { [key]: value })));
        const fresh = `owned-${key}`.slice(0, 60);
        if (key !== 'createdAt') {
            const v = key === 'referredBy' ? fresh : value;
            await check(`refuses ${key} on create`, assertFails(setDoc(doc(as(fresh), 'users', fresh), clientCreate(fresh, { [key]: v }))));
        }
    }
    await seed(uid, triggerCreate(uid, { referredBy: 'friend', freePoolsAvailable: 1 }));
    await check('refuses a second referrer', assertFails(updateDoc(doc(as(uid), 'users', uid), { referredBy: 'other' })));
    await check('refuses deleting the role', assertFails(updateDoc(doc(as(uid), 'users', uid), { role: deleteField() })));
    await check('refuses deleting an entitlement', assertFails(updateDoc(doc(as(uid), 'users', uid), { freePoolsAvailable: deleteField() })));
    await check('refuses replacing the document without its server fields',
        assertFails(setDoc(doc(as(uid), 'users', uid), clientCreate(uid, { referredBy: 'friend' }))));
    await check('accepts the new address once Auth holds it',
        assertSucceeds(updateDoc(doc(as(uid, { email: 'new@example.com' }), 'users', uid), { email: 'new@example.com' })));
}

console.log('OLD PROFILES stay editable');
{
    const uid = 'legacy';
    await seed(uid, triggerCreate(uid, {
        phone: 'ask my wife', picture: 'https://old-cdn.example/p.png', name: 'x'.repeat(300),
        socialLinks: { twitter: '@kevin', myspace: 'tom' }, paymentHandles: { venmo: '<b>' },
    }));
    await check('an unrelated field can change', assertSucceeds(updateDoc(doc(as(uid), 'users', uid), { smsOptIn: true })));
    await check('one new handle can be added beside an old odd one',
        assertSucceeds(updateDoc(doc(as(uid), 'users', uid), { 'paymentHandles.zelle': 'ok' })));
    await check('an odd value can be corrected', assertSucceeds(updateDoc(doc(as(uid), 'users', uid), { phone: '555-123-4567' })));
    await check('an odd value cannot be swapped for another', assertFails(updateDoc(doc(as(uid), 'users', uid), { name: 'y'.repeat(300) })));
}

console.log('WHO MAY WRITE');
{
    await seed('victim', triggerCreate('victim'));
    await check('a member cannot edit somebody else', assertFails(updateDoc(doc(as('attacker'), 'users', 'victim'), { name: 'Hacked' })));
    await check('a member cannot create somebody else', assertFails(setDoc(doc(as('attacker'), 'users', 'newcomer'), clientCreate('newcomer'))));
    await check('a visitor cannot write', assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(), 'users', 'victim'), { name: 'Hacked' })));
    await check('a member cannot delete their profile document', assertFails(
        (await import('firebase/firestore')).deleteDoc(doc(as('victim'), 'users', 'victim'))));
    await check('a super admin can still edit a member',
        assertSucceeds(updateDoc(doc(as('root', { role: 'SUPER_ADMIN' }), 'users', 'victim'), { name: 'Fixed', email: 'fixed@example.com' })));
}

await env.cleanup();
if (failures > 0) { console.error(`\n${failures} user-profile rules assertion(s) FAILED`); process.exit(1); }
console.log('\nAll user-profile rules assertions passed.');
