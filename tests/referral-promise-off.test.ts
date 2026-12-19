import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The referral program is switched off on every screen and email a user sees
 * (Kevin, 2026-12-18), until it is rebuilt.
 *
 * It never worked: the link on the profile page carried the user's id, sign-up
 * looked that value up as a token and found nobody, no referral record was
 * ever created, and the reward was a credit that nothing can redeem. The page
 * still said "Share your unique link to earn referral credit!". The findings
 * are in docs/backlog/AUDIT-REMEDIATION-2026-12-15.md.
 *
 * These are source tests: they fail if the promise comes back before the
 * program behind it works. Delete them in the PR that rebuilds it.
 */
const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');
/** Code only: a comment may name what was removed. */
const code = (p: string) =>
  read(p)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the referral promise is off', () => {
  it('the profile page shows no referral link and no referral promise', () => {
    const profile = code('src/components/UserProfile.tsx');
    expect(profile).not.toMatch(/referral/i);
    expect(profile).not.toContain('?ref=');
  });

  it('no email carries a referral code or a ?ref= link', () => {
    const email = code('src/services/emailService.ts');
    expect(email).not.toContain('?ref=');
    expect(email).not.toMatch(/Referral Code/i);
    // The promo footer links to the plain promo address.
    expect(email).toMatch(/const getPromoSignature = \(\) =>/);
  });

  it('the welcome email is not handed the user id as a code', () => {
    expect(code('src/services/authService.ts')).not.toMatch(/sendWelcomeEmail\([^)]*user\.id\)/);
  });

  it('the share panel that promises free pools is mounted nowhere', () => {
    const mounts = ['src/components/UserProfile.tsx', 'src/components/ManagerDashboard.tsx', 'src/App.tsx']
      .filter((f) => /<ReferralSharePanel/.test(read(f)));
    expect(mounts).toEqual([]);
  });
});
