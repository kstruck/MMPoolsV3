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
    // Every email goes through this template and its promo footer.
    for (const file of ['functions/src/emailStyles.ts', 'shared/emailPromo.ts', 'functions/src/userSync.ts']) {
      expect(code(file)).not.toContain('?ref=');
      expect(code(file)).not.toMatch(/Referral Code/i);
    }
  });

  it('the share panel that promises free pools is mounted nowhere', () => {
    const mounts = ['src/components/UserProfile.tsx', 'src/components/Dashboards/GlobalCommissionerDashboard.tsx', 'src/App.tsx']
      .filter((f) => /<ReferralSharePanel/.test(read(f)));
    expect(mounts).toEqual([]);
  });
});
