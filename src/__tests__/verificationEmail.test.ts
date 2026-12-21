import { describe, it, expect, beforeEach, vi } from 'vitest';

const callable = vi.hoisted(() => vi.fn());
const plain = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', () => ({ httpsCallable: () => callable }));
vi.mock('firebase/auth', () => ({ GoogleAuthProvider: class {}, sendEmailVerification: plain }));
vi.mock('firebase/firestore', () => ({}));
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../analytics', () => ({ measure: vi.fn() }));
vi.mock('../services/referralService', () => ({ referralService: {} }));
vi.mock('../utils/logger', () => ({ logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { authService } from '../services/authService';

const user = { uid: 'u1' } as never;
beforeEach(() => { callable.mockReset(); plain.mockReset(); });

describe('sendVerificationEmail', () => {
  it('uses the branded email, and does not send the plain one as well', async () => {
    callable.mockResolvedValue({ data: { success: true } });
    await authService.sendVerificationEmail(user);
    expect(plain).not.toHaveBeenCalled();
  });

  it.each(['functions/unavailable', 'functions/not-found'])('falls back to the plain email on %s: nothing was sent', async (code) => {
    callable.mockRejectedValue({ code });
    await authService.sendVerificationEmail(user);
    expect(plain).toHaveBeenCalledWith(user);
  });

  // `internal` is what the SDK reports for a lost connection.
  it.each(['functions/resource-exhausted', 'functions/internal', 'functions/deadline-exceeded'])('sends no second email on %s', async (code) => {
    callable.mockRejectedValue({ code });
    await expect(authService.sendVerificationEmail(user)).rejects.toMatchObject({ code });
    expect(plain).not.toHaveBeenCalled();
  });
});
