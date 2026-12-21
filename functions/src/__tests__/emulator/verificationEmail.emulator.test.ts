import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { sendVerificationEmail, VERIFICATION_EMAILS_PER_HOUR } from '../../verificationEmail';
import { QUOTA_COLLECTION } from '../../lib/callerQuota';
import * as reminders from '../../reminders';

/** The branded verification email. Auth is stubbed: this suite runs Firestore only. */
const test = ftest();
const db = admin.firestore();
const send = test.wrap(sendVerificationEmail);
const LINK = 'https://marchmeleepools.com/auth/action?mode=verifyEmail&oobCode=abc&lang=en';

let account: Record<string, unknown>;
const call = (extra: Record<string, unknown> = {}) =>
  send({ data: null, auth: { uid: 'v1', token: { email: 'old@example.com' } }, ...extra } as never);
const mail = async () => (await db.collection('mail').get()).docs.map((d) => d.data());

beforeEach(async () => {
  for (const col of ['mail', QUOTA_COLLECTION]) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
  account = { uid: 'v1', email: 'now@example.com', emailVerified: false, displayName: 'Al <b>' };
  vi.spyOn(admin.auth(), 'getUser').mockImplementation(async () => account as never);
  vi.spyOn(admin.auth(), 'generateEmailVerificationLink').mockResolvedValue(LINK);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => test.cleanup());

describe('sendVerificationEmail', () => {
  it('sends the link in the site template, to the address on the ACCOUNT and not the token', async () => {
    expect(await call()).toEqual({ success: true, alreadyVerified: false });
    expect(admin.auth().generateEmailVerificationLink).toHaveBeenCalledWith('now@example.com');
    const sent = await mail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'now@example.com', transactional: true });
    const html = sent[0].message.html as string;
    expect(html).toContain('email-logo.png');
    expect(html).toContain(`href="${LINK.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('Al &lt;b&gt;');
  });

  it('a confirmed account gets no email', async () => {
    account.emailVerified = true;
    expect(await call()).toEqual({ success: true, alreadyVerified: true });
    expect(await mail()).toHaveLength(0);
  });

  it('needs a sign-in, and an address on the account', async () => {
    await expect(call({ auth: undefined })).rejects.toThrow(/logged in/);
    account.email = undefined;
    await expect(call()).rejects.toThrow(/no email address/);
  });

  it('stops after the hourly limit', async () => {
    for (let i = 0; i < VERIFICATION_EMAILS_PER_HOUR; i++) await call();
    await expect(call()).rejects.toThrow(/Too many/);
    expect(await mail()).toHaveLength(VERIFICATION_EMAILS_PER_HOUR);
  });

  it('answers `unavailable` when nothing was sent, so the browser can fall back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const queue = vi.spyOn(reminders, 'sendEmail').mockResolvedValue('failed');
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    queue.mockRestore();
    vi.spyOn(admin.auth(), 'generateEmailVerificationLink').mockRejectedValue(new Error('no permission'));
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(await mail()).toHaveLength(0);
  });
});
