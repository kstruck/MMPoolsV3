import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { escapeHtml, renderEmailHtml } from '../emailStyles';
import { evaluateQuota } from '../lib/callerQuota';
import { maskEmail, maskPhone } from '../lib/maskPii';
import { isAppCheckEnforced, parseEnforceList } from '../lib/appCheckPolicy';
import { rebuyWeekProblem } from '../lib/survivorRebuy';

describe('email HTML', () => {
  const EVIL = '"><img src=x onerror=alert(1)>';
  it('escapes the title, the link and the button text in one central place', () => {
    const html = renderEmailHtml(EVIL, '<p>body</p>', `https://www.marchmeleepools.com/${EVIL}`, EVIL);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('<p>body</p>');
  });
  it('escapes a value that is not a string instead of throwing', () => {
    expect(escapeHtml(5)).toBe('5');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(['<b>'])).toBe('&lt;b&gt;');
  });
});

describe('evaluateQuota', () => {
  it('refuses a batch that does not fit, whole', () => {
    const prev = { windowStart: 0, count: 8 };
    expect(evaluateQuota(prev, { max: 10, windowMs: 100, cost: 3 }, 50)).toEqual({ allowed: false, next: prev });
    expect(evaluateQuota(prev, { max: 10, windowMs: 100, cost: 2 }, 50).allowed).toBe(true);
    expect(evaluateQuota(prev, { max: 10, windowMs: 100, cost: 3 }, 100)).toEqual({ allowed: true, next: { windowStart: 100, count: 3 } });
  });
});

describe('log masking', () => {
  it('never returns the whole address or number', () => {
    expect(maskEmail('kevin.person@example.com')).not.toContain('kevin.person');
    expect(maskPhone('+15551234567')).not.toContain('5551234');
  });
});

describe('App Check policy', () => {
  const monitor = { mode: 'monitor' as const, privileged: false };
  const admin = { mode: 'monitor' as const, privileged: true };
  it('enforces nothing by default', () => {
    for (const env of [{}, { APP_CHECK_ENFORCE: '' }, { APP_CHECK_ENFORCE: ' , ' }]) {
      expect(isAppCheckEnforced('x', admin, env)).toBe(false);
    }
  });
  it('enforces the admin tier and named callables only', () => {
    const env = { APP_CHECK_ENFORCE: 'admin, createCheckoutSession' };
    expect([...parseEnforceList(env.APP_CHECK_ENFORCE)]).toEqual(['admin', 'createCheckoutSession']);
    expect(isAppCheckEnforced('anyAdmin', admin, env)).toBe(true);
    expect(isAppCheckEnforced('createCheckoutSession', monitor, env)).toBe(true);
    expect(isAppCheckEnforced('joinNFLPool', monitor, env)).toBe(false);
  });
  it('never enforces an exempt callable or the emulator', () => {
    expect(isAppCheckEnforced('logClientError', { mode: 'exempt', privileged: true }, { APP_CHECK_ENFORCE: 'admin,logClientError' })).toBe(false);
    expect(isAppCheckEnforced('x', admin, { APP_CHECK_ENFORCE: 'admin', FUNCTIONS_EMULATOR: 'true' })).toBe(false);
  });
  it('no env file in the repo turns it on', () => {
    const dir = path.resolve(__dirname, '../..');
    for (const f of readdirSync(dir).filter((n) => n.startsWith('.env'))) {
      expect(readFileSync(path.join(dir, f), 'utf8'), f).not.toMatch(/^\s*APP_CHECK_ENFORCE\s*=\s*\S/m);
    }
  });
});

describe('rebuyWeekProblem', () => {
  const f = { week: 3, eliminatedWeek: 3, rebuyDeadlineWeek: 6, latestStartedWeek: 3 as number | null };
  it('accepts the week the player went out and the next one', () => {
    expect(rebuyWeekProblem(f)).toBeNull();
    expect(rebuyWeekProblem({ ...f, week: 4 })).toBeNull();
    expect(rebuyWeekProblem({ ...f, week: 4, latestStartedWeek: null })).toBeNull();
  });
  it('refuses an earlier week, a far week and a closed deadline', () => {
    expect(rebuyWeekProblem({ ...f, week: 2 })).toMatch(/WRONG_WEEK/);
    expect(rebuyWeekProblem({ ...f, week: 5 })).toMatch(/WRONG_WEEK/);
    expect(rebuyWeekProblem({ ...f, latestStartedWeek: 7 })).toMatch(/PAST_DEADLINE/);
  });
});
