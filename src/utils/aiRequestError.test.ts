import { describe, it, expect } from 'vitest';
import { aiRequestErrorText } from './aiRequestError';

describe('aiRequestErrorText', () => {
  it('names an out-of-credit provider account', () => {
    for (const code of ['RESOURCE_EXHAUSTED', 'HTTP_429', 'BILLING_DISABLED']) {
      expect(aiRequestErrorText('AI_FAILED', code)).toMatch(/out of credit/);
    }
  });

  it('names a key / setup fault', () => {
    expect(aiRequestErrorText('AI_FAILED', 'API_KEY_HTTP_REFERRER_BLOCKED')).toMatch(/not set up correctly/);
    expect(aiRequestErrorText('AI_FAILED', 'HTTP_403')).toMatch(/not set up correctly/);
  });

  it('names a busy provider', () => {
    expect(aiRequestErrorText('AI_FAILED', 'HTTP_503')).toMatch(/busy/);
  });

  it('names the pool-level codes', () => {
    expect(aiRequestErrorText('AI_NOT_UNLOCKED')).toMatch(/not turned on/);
    expect(aiRequestErrorText('POOL_NOT_FOUND')).toMatch(/could not be found/);
  });

  it('gives a plain sentence, never the word ERROR, for an old request with no codes', () => {
    const t = aiRequestErrorText(undefined, undefined);
    expect(t).toMatch(/could not answer this question/);
    expect(t).not.toMatch(/ERROR/);
    expect(aiRequestErrorText('AI_FAILED', 'UNKNOWN')).toBe(t);
  });
});
