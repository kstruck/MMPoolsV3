import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { reserveSquare, reserveSquares } from '../../squares';
import { QUOTA_COLLECTION } from '../../lib/callerQuota';
import { CLAIM_EMAILS_PER_INBOX_DAY, CLAIM_EMAILS_PER_IP_HOUR } from '../../lib/squaresConfirmation';
import { emailHash } from '../../emailPrefs';
import * as reminders from '../../reminders';

/** The claim confirmation email, through the real callable. */
const test = ftest();
const db = admin.firestore();
const reserveMany = test.wrap(reserveSquares);
const reserveOne = test.wrap(reserveSquare);

const POOL = 'claim-email-pool';
const OWNER = 'owner-1';

const seed = (over: Record<string, unknown> = {}) => db.collection('pools').doc(POOL).set({
  type: 'SQUARES', name: 'Al & Bo <b>', ownerId: OWNER, isLocked: false,
  costPerSquare: 2.5, maxSquaresPerPlayer: 0, participantIds: [OWNER],
  squares: Array.from({ length: 100 }, (_, i) => ({ id: i, owner: null })),
  scores: { current: null, q1: null, half: null, q3: null, final: null, gameStatus: 'pre' },
  venmo: '@org', ruleVariations: { reverseWinners: true, quarterlyRollover: true },
  ...over,
});
const claim = (squareIds: number[], over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => reserveMany({
  data: { poolId: POOL, squareIds, customerDetails: { name: 'Pat <i>', email: 'pat@example.com' }, pickedAsName: 'Pat <i>', ...over },
  rawRequest: { ip: '1.1.1.1' }, ...extra,
} as never);
const mail = async () => (await db.collection('mail').get()).docs.map((d) => d.data());
const owned = async () => ((await db.collection('pools').doc(POOL).get()).data()!.squares as { owner: string | null }[]).filter((s) => s.owner).length;

beforeEach(async () => {
  for (const col of ['pools', 'mail', 'email_optouts', QUOTA_COLLECTION]) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => db.recursiveDelete(d.ref)));
  }
  await seed();
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => test.cleanup());

describe('the squares claim confirmation', () => {
  it('sends ONE email for the whole selection, with the squares, the total and how to pay', async () => {
    await claim([4, 5, 6]);
    const sent = await mail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'pat@example.com', poolId: POOL, reason: 'SQUARES_CLAIMED' });
    const html = sent[0].message.html as string;
    expect(html).toContain('#4, #5, #6');
    expect(html).toContain('$7.50');
    expect(html).toContain('https://venmo.com/u/org');
    expect(html).toContain(`/pool/${POOL}`);
  });

  it('escapes the names people typed', async () => {
    await claim([1]);
    const html = (await mail())[0].message.html as string;
    expect(html).toContain('Pat &lt;i&gt;');
    expect(html).toContain('Al &amp; Bo &lt;b&gt;');
    expect(html).not.toContain('<i>');
  });

  it.each([
    ['No Email Confirmation', 0], ['false', 0], [false, 0],
    ['Email Confirmation', 1], ['true', 1],
  ])('the organizer\'s setting %s sends %i', async (emailConfirmation, count) => {
    await seed({ emailConfirmation });
    await claim([1]);
    expect(await mail()).toHaveLength(count);
  });

  it('sends nothing without one plain address — a list is not an address', async () => {
    for (const [i, email] of [undefined, '', 'nope', 'a@example.com,b@example.com'].entries()) {
      await claim([i], { customerDetails: { name: 'Pat', email } });
    }
    expect(await owned()).toBe(4);
    expect(await mail()).toHaveLength(0);
  });

  it('claiming squares you already hold sends nothing more', async () => {
    const auth = { auth: { uid: 'u1', token: { name: 'Pat', email: 'pat@example.com' } } };
    await claim([1], {}, auth);
    await claim([1], {}, auth);
    expect(await mail()).toHaveLength(1);
  });

  it('a refused claim sends nothing', async () => {
    await claim([1]);
    await expect(claim([1, 2], { customerDetails: { name: 'Zed', email: 'z@example.com' }, pickedAsName: 'Zed' })).rejects.toThrow();
    expect((await mail()).map((m) => m.to)).toEqual(['pat@example.com']);
  });

  it('the single-square callable sends nothing: old tabs call it once per square', async () => {
    await reserveOne({ data: { poolId: POOL, squareId: 1, customerDetails: { name: 'Pat', email: 'pat@example.com' } } } as never);
    expect(await mail()).toHaveLength(0);
  });

  it('ATTACK: one inbox cannot be flooded; the claims still stand', async () => {
    for (let i = 0; i <= CLAIM_EMAILS_PER_INBOX_DAY; i++) await claim([i], {}, { rawRequest: { ip: `9.9.9.${i}` } });
    expect(await mail()).toHaveLength(CLAIM_EMAILS_PER_INBOX_DAY);
    expect(await owned()).toBe(CLAIM_EMAILS_PER_INBOX_DAY + 1);
  });

  it('ATTACK: one address cannot mail many inboxes, but the organizer can enter their players', async () => {
    const to = (i: number) => ({ customerDetails: { name: `P${i}`, email: `p${i}@example.com` }, pickedAsName: `P${i}` });
    for (let i = 0; i <= CLAIM_EMAILS_PER_IP_HOUR; i++) await claim([i], to(i));
    expect(await mail()).toHaveLength(CLAIM_EMAILS_PER_IP_HOUR);

    await claim([50], { ...to(50), onBehalf: true }, { auth: { uid: OWNER, token: { name: 'Org', email: 'org@example.com' } } });
    expect((await mail()).map((m) => m.to)).toContain('p50@example.com');
  });

  it('an unsubscribed player still gets their own receipt; a typed address does not', async () => {
    await db.collection('email_optouts').doc(emailHash('pat@example.com')).set({ email: 'pat@example.com' });
    const as = (email_verified: boolean) => ({ auth: { uid: 'u1', token: { name: 'Pat', email: 'Pat@example.com', email_verified } } });
    await claim([1]);
    await claim([2], {}, as(false));
    expect(await mail()).toHaveLength(0);
    await claim([3], {}, as(true));
    expect(await mail()).toHaveLength(1);
  });

  it('an email problem never fails the claim', async () => {
    vi.spyOn(reminders, 'sendEmail').mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(claim([7])).resolves.toMatchObject({ success: true, reserved: [7] });
    expect(await owned()).toBe(1);
  });
});
