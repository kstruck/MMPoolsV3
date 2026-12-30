/**
 * Firestore rules test: the shape of every other document a browser may write.
 *
 * Who may write each one was already tested. This covers WHAT they may write:
 * the real payload the site sends must pass; extra keys, wrong types, forged
 * authors and oversized text must not.
 *
 * Run all rules tests:  npm --prefix functions run test:rules
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { addDoc, collection, doc, getDoc, serverTimestamp, setDoc, updateDoc, arrayUnion } from 'firebase/firestore';

const env = await initializeTestEnvironment({
    projectId: 'gridiron-gamble-uzuqo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});
let failures = 0;
const check = async (label, promise) => {
    try { await promise; console.log(`  PASS  ${label}`); }
    catch (err) { failures++; console.log(`  FAIL  ${label} — ${err?.message || err}`); }
};
const OWNER = 'owner', PLAYER = 'player', POOL = 'pool-1';
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
const poolDoc = {
    type: 'SQUARES', status: 'OPEN', ownerId: OWNER, managerUid: OWNER, participantIds: [OWNER, PLAYER],
    name: 'Office Pool', billing: { featuresUnlocked: { aiCommissioner: true } },
    waitlist: [{ name: 'A', email: 'a@example.com', timestamp: 1 }, { name: 'B', email: 'b@example.com', timestamp: 2 }],
};
const reseed = (extra = {}) => env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'pools', POOL), { ...poolDoc, ...extra });
    await setDoc(doc(ctx.firestore(), 'pools', POOL, 'members', PLAYER), { uid: PLAYER, paidStatus: 'UNPAID' });
});
await reseed();

/** One accepted payload, then the same payload with one thing wrong at a time. */
async function payloads(name, uid, sub, good, bad) {
    console.log(name);
    const add = (data) => addDoc(collection(as(uid), 'pools', POOL, sub), data);
    await check('accepts what the site sends', assertSucceeds(add(good)));
    for (const [why, patch] of Object.entries(bad)) await check(`refuses ${why}`, assertFails(add({ ...good, ...patch })));
}

await payloads('MESSAGES', PLAYER, 'messages',
    { authorUid: PLAYER, authorName: "O'Brien <3", kind: 'COMMISSIONER', text: '<script>alert(1)</script> is only text', timestamp: Date.now() },
    {
        'an extra key': { pinned: true }, 'a name that is not text': { authorName: { a: 1 } }, 'a very long name': { authorName: 'x'.repeat(201) },
        'a second author id': { userId: OWNER }, 'text that is a list': { text: ['a'] }, 'very long text': { text: 'x'.repeat(2001) },
    });

await payloads('AI REQUESTS', PLAYER, 'ai_requests',
    { userId: PLAYER, poolId: POOL, question: 'Who leads?', category: 'INSIGHT', status: 'PENDING', createdAt: Date.now() },
    {
        'an extra key': { model: 'expensive' }, 'an empty question': { question: '' }, 'a very long question': { question: 'x'.repeat(2001) },
        'a question that is not text': { question: { a: 1 } }, 'an unknown category': { category: 'ADMIN' }, 'an unknown mood': { mood: 'x' },
        'a finished status': { status: 'COMPLETED' }, 'another pool': { poolId: 'pool-2' },
    });

await payloads('ANNOUNCEMENTS', OWNER, 'announcements',
    { poolId: POOL, authorId: OWNER, subject: 'Lock is at 1 PM', message: 'Line one\nLine two', createdAt: serverTimestamp(), readBy: [] },
    {
        'an extra key': { html: '<b>x</b>' }, 'another author': { authorId: PLAYER }, 'a very long message': { message: 'x'.repeat(5001) },
        'an empty subject': { subject: '' }, 'a subject with a line break': { subject: 'a\nBcc: x@example.com' },
        'a message that is not text': { message: 5 }, 'another pool': { poolId: 'pool-2' },
    });
await check('refuses an announcement from a player', assertFails(addDoc(collection(as(PLAYER), 'pools', POOL, 'announcements'),
    { poolId: POOL, authorId: PLAYER, subject: 'x', message: 'y', createdAt: serverTimestamp(), readBy: [] })));

await payloads('SHARE CLICKS', PLAYER, 'shareClicks',
    { platform: 'twitter', clickedAt: Date.now(), referrer: null },
    { 'an extra key': { uid: 'x' }, 'a very long referrer': { referrer: 'x'.repeat(2049) }, 'a platform that is not text': { platform: 1 } });

console.log('MEMBER SELF-REPORT');
{
    const ref = doc(as(PLAYER), 'pools', POOL, 'members', PLAYER);
    await check('accepts a paid report', assertSucceeds(updateDoc(ref, { memberReportedPaid: true, memberReportedAt: Date.now() })));
    await check('refuses a report that is not true or false', assertFails(updateDoc(ref, { memberReportedPaid: 'x'.repeat(5000) })));
    await check('refuses a time that is not a time', assertFails(updateDoc(ref, { memberReportedAt: { a: 1 } })));
}

console.log('POOL TEXT');
{
    const update = (data) => updateDoc(doc(as(OWNER), 'pools', POOL), data);
    for (const [why, data] of Object.entries({
        'a new name': { name: 'Büro-Pool <2027>' }, 'contact details': { contactEmail: 'o@example.com', contactPhone: '+44 20 7946 0958' },
        'payment instructions with line breaks': { paymentInstructions: 'Pay Bob.\nBy Friday.' },
        'a charity link': { charity: { enabled: true, name: 'Red Cross', percentage: 10, url: 'https://redcross.org' } },
        'a charity link with no scheme': { charity: { enabled: true, name: 'Red Cross', percentage: 10, url: 'redcross.org/give' } },
        // Every checked field in one write: the rules engine stops at 1000
        // expressions per request, and a full wizard save must stay under it.
        'a full save of every text field': {
            name: 'N', managerName: 'M', contactEmail: 'o@example.com', contactPhone: '555 123 4567', venmo: 'a', zelle: 'b',
            cashapp: 'c', paypal: 'd', paymentInstructions: 'e', description: 'f', slug: 's', urlSlug: 's', id: POOL,
            charity: { name: 'x', url: 'https://example.com' }, waitlist: [], homeTeam: 'A', awayTeam: 'B', costPerSquare: 5,
            season: '2026', lockDate: Date.now() + 9e6, settings: { a: 1 }, branding: { logoUrl: '' }, updatedAt: Date.now(),
        },
        'a slug': { urlSlug: 'office-pool-2027' }, 'its own id': { id: POOL },
        'taking one person off the waitlist': { waitlist: [poolDoc.waitlist[1]] }, 'clearing the waitlist': { waitlist: [] },
    })) { await reseed(); await check(`accepts ${why}`, assertSucceeds(update(data))); }
    for (const [why, data] of Object.entries({
        'a very long name': { name: 'x'.repeat(201) }, 'a name that is not text': { name: ['x'] }, 'a name with a line break': { name: 'a\nb' },
        'very long instructions': { paymentInstructions: 'x'.repeat(5001) }, 'an email that is not text': { contactEmail: { a: 1 } },
        'a javascript: charity link': { charity: { name: 'x', url: 'javascript:alert(1)' } },
        'a javascript: link behind a space': { charity: { name: 'x', url: ' JavaScript:alert(1)' } },
        'a javascript: link split by a line break': { charity: { name: 'x', url: 'java\nscript:alert(1)' } },
        'a javascript: link followed by a line break': { charity: { name: 'x', url: 'javascript:alert(1)\n' } },
        'a data: charity link': { charity: { name: 'x', url: 'data:text/html,x' } },
        'a slug that breaks out of a link': { urlSlug: 'x" onclick="' }, "another pool's id": { id: 'pool-2' },
        'adding an address to the waitlist': { waitlist: arrayUnion({ name: 'V', email: 'victim@example.com', timestamp: 3 }) },
        'replacing a waitlist address': { waitlist: [{ name: 'V', email: 'victim@example.com', timestamp: 3 }] },
    })) { await reseed(); await check(`refuses ${why}`, assertFails(update(data))); }
    await reseed({ name: 'x'.repeat(400) });
    await check('an older pool with a long name can still change something else', assertSucceeds(update({ costPerSquare: 5 })));
    // codex r1: one old odd value must not block the fields beside it.
    const old = { contactPhone: 'x'.repeat(90), description: 'x'.repeat(6000), urlSlug: 'old slug!', charity: { enabled: false, name: 'C', url: 'javascript:1' } };
    for (const [why, data] of Object.entries({
        'its contact email': { contactEmail: 'new@example.com' }, 'its instructions': { paymentInstructions: 'new' }, 'its slug': { slug: 'new-slug' },
        'its charity switch': { charity: { ...old.charity, enabled: true } }, 'the odd value itself': { contactPhone: '555 123 4567' },
    })) { await reseed(old); await check(`an older pool with odd values can change ${why}`, assertSucceeds(update(data))); }
    await reseed(old);
    await check('but not swap one odd value for another', assertFails(update({ urlSlug: 'another bad one!' })));
}

console.log('REFERRALS AND QUOTAS');
{
    const good = { referrerId: OWNER, referredUserId: PLAYER, status: 'pending', createdAt: Date.now(), creditAwarded: false };
    const add = (d) => addDoc(collection(as(PLAYER), 'referrals'), d);
    await check('accepts a referral record', assertSucceeds(add(good)));
    await check('refuses a self-referral', assertFails(add({ ...good, referrerId: PLAYER })));
    await check('refuses a referrer that is not text', assertFails(add({ ...good, referrerId: { a: 1 } })));
    await check('nobody can reset a use counter', assertFails(setDoc(doc(as(PLAYER), 'call_quotas', 'x'), { count: 0 })));
    await check('nobody can write a contact message directly', assertFails(setDoc(doc(as(PLAYER), 'contact_messages', 'x'), { message: 'x' })));
    await check('nobody can read contact messages', assertFails(getDoc(doc(as(PLAYER), 'contact_messages', 'x'))));
}

await env.cleanup();
if (failures > 0) { console.error(`\n${failures} client-payload rules assertion(s) FAILED`); process.exit(1); }
console.log('\nAll client-payload rules assertions passed.');
