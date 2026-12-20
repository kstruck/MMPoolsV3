import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { sendContactMessage, CONTACT_MESSAGES, CONTACT_MAX_PER_HOUR, CONTACT_MAX_PER_DAY_TOTAL } from '../../contact';
import { SUPPORT_EMAIL } from '../../lib/siteConfig';
import { QUOTA_COLLECTION, takeQuota, DAY_MS } from '../../lib/callerQuota';
import * as reminders from '../../reminders';

/** The contact forms, through the real callable. */
const test = ftest();
const db = admin.firestore();
const send = test.wrap(sendContactMessage);

const INPUT = {
  source: 'contact' as const, name: 'Al <b>', email: 'visitor@example.com',
  topic: 'Technical Issue', message: 'Line one\n<img src=x>', sendCopy: false,
};
const call = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  send({ data: { ...INPUT, ...over }, rawRequest: { ip: '1.1.1.1' }, ...extra } as never);
const all = async (name: string) => (await db.collection(name).get()).docs.map((d) => d.data());

beforeEach(async () => {
  for (const col of [CONTACT_MESSAGES, 'mail', QUOTA_COLLECTION]) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => test.cleanup());

describe('sendContactMessage', () => {
  it('a visitor with no account: the message is saved, and support is emailed', async () => {
    expect(await call()).toEqual({ success: true });

    const saved = await all(CONTACT_MESSAGES);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ source: 'contact', email: INPUT.email, message: INPUT.message, userId: null });

    const mail = await all('mail');
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: SUPPORT_EMAIL, replyTo: INPUT.email });
    expect(mail[0].message.subject).toBe('Contact: Technical Issue');
    expect(mail[0].message.html).toContain('Line one<br/>&lt;img src=x&gt;');
    expect(mail[0].message.html).not.toContain('<img src=x>');
  });

  it('reports an error when support could not be emailed, and still keeps the message', async () => {
    vi.spyOn(reminders, 'sendEmail').mockResolvedValue('failed');
    await expect(call()).rejects.toThrow(/could not be sent/);
    expect(await all(CONTACT_MESSAGES)).toHaveLength(1);
  });

  it('sends a copy only to the caller\'s own verified address', async () => {
    const as = (email_verified: boolean) => ({ auth: { uid: 'u1', token: { email: 'me@example.com', email_verified } } });
    await call({ sendCopy: true });
    await call({ sendCopy: true }, as(false));
    expect((await all('mail')).map((m) => m.to)).toEqual([SUPPORT_EMAIL, SUPPORT_EMAIL]);

    await call({ sendCopy: true }, as(true));
    const to = (await all('mail')).map((m) => m.to);
    expect(to).toContain('me@example.com');
    expect(to).not.toContain(INPUT.email);
  });

  it('limits one network address, and all senders together', async () => {
    for (let i = 0; i < CONTACT_MAX_PER_HOUR; i++) await call();
    await expect(call()).rejects.toThrow(/Too many messages/);
    expect(await all(CONTACT_MESSAGES)).toHaveLength(CONTACT_MAX_PER_HOUR);
    await call({}, { rawRequest: { ip: '2.2.2.2' } });

    const total = { bucket: 'contact:all', key: 'all', max: CONTACT_MAX_PER_DAY_TOTAL, windowMs: DAY_MS };
    while (await takeQuota(db, [total])) { /* use up the day */ }
    await expect(call({}, { rawRequest: { ip: '3.3.3.3' } })).rejects.toThrow(/Too many messages/);
  }, 30_000);

  it('refuses bad input and saves nothing', async () => {
    for (const bad of [{ email: 'a@x.co,b@x.co' }, { message: '   ' }, { message: 'x'.repeat(5001) }, { to: 'x@x.co' }]) {
      await expect(call(bad)).rejects.toThrow(/Invalid request/);
    }
    expect(await all(CONTACT_MESSAGES)).toHaveLength(0);
  });
});
