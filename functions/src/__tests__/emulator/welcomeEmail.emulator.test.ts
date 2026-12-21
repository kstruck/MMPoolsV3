import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import { onUserCreated } from '../../userSync';
import * as reminders from '../../reminders';

/** The welcome email, through the real Auth-create trigger. */
const test = ftest();
const db = admin.firestore();
const created = test.wrap(onUserCreated);
const UID = 'welcome-user';
const user = (over: Record<string, unknown> = {}) =>
  ({ uid: UID, email: 'new@example.com', emailVerified: true, providerData: [], ...over }) as never;
const mail = async () => (await db.collection('mail').get()).docs.map((d) => d.data());

beforeEach(async () => {
  const snap = await db.collection('mail').get();
  await Promise.all([...snap.docs.map((d) => d.ref.delete()), db.collection('users').doc(UID).delete()]);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => test.cleanup());

describe('the welcome email', () => {
  it('a new account gets one, and a replayed event does not send a second', async () => {
    await created(user());
    await created(user());
    const sent = await mail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'new@example.com', reason: 'WELCOME' });
    expect(sent[0].message.html).not.toContain('confirm your email');
  });

  it('an account whose address is not confirmed is asked to confirm it', async () => {
    await created(user({ emailVerified: false }));
    expect((await mail())[0].message.html).toContain('confirm your email');
  });

  it('it is still sent when the browser wrote the profile first', async () => {
    await db.collection('users').doc(UID).set({ id: UID, name: 'Pat', email: 'new@example.com' });
    await created(user());
    expect(await mail()).toHaveLength(1);
  });

  it('an account with no email gets a profile and no email', async () => {
    await created(user({ email: undefined }));
    expect((await db.collection('users').doc(UID).get()).exists).toBe(true);
    expect(await mail()).toHaveLength(0);
  });

  it('an email problem does not fail the profile', async () => {
    vi.spyOn(reminders, 'sendEmail').mockResolvedValue('failed');
    await created(user());
    expect((await db.collection('users').doc(UID).get()).exists).toBe(true);
  });
});
