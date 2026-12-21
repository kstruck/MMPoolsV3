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

  it('falls back to the plain email when the server cannot send', async () => {
    callable.mockRejectedValue({ code: 'functions/not-found' });
    await authService.sendVerificationEmail(user);
    expect(plain).toHaveBeenCalledWith(user);
  });

  it('does not go around the limit', async () => {
    callable.mockRejectedValue({ code: 'functions/resource-exhausted' });
    await expect(authService.sendVerificationEmail(user)).rejects.toMatchObject({ code: 'functions/resource-exhausted' });
    expect(plain).not.toHaveBeenCalled();
  });
});
