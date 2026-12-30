import { describe, it, expect } from 'vitest';
import { providerFailureReason, AIProviderError } from '../lib/aiProviderError';

/**
 * The AI Commissioner had never once worked in production (2026-08-24): the
 * key of the provider of that time carried an HTTP-referrer restriction. On
 * 2026-12-06 it failed again: that provider's account was out of credit.
 *
 * Diagnosing each took a production log pull, because every layer above the
 * provider reported the same sentence for a config mistake, a transient
 * network failure and an empty model response. This extracts the reason so the
 * request document — and therefore the member's own screen — can name it.
 *
 * The provider is Claude from 2026-12-06. The shapes below are the fields the
 * Anthropic SDK's `APIError` carries: `status`, `type`, and `errorCode`.
 */

/** As the SDK throws it: an Error with the API's fields on it. */
const apiError = (fields: Record<string, unknown>, message = 'provider said no') =>
  Object.assign(new Error(message), fields);

describe('providerFailureReason', () => {
  it('names an account with no credit — the failure of 2026-12-06, on the new provider', () => {
    expect(providerFailureReason(apiError({ status: 402, type: 'billing_error' }))).toBe('BILLING_ERROR');
  });

  it('prefers the error code to the type: a spend cap is a 429 that is not a rate limit', () => {
    expect(providerFailureReason(apiError({
      status: 429,
      type: 'rate_limit_error',
      errorCode: 'enforced_spend_limit_reached',
    }))).toBe('ENFORCED_SPEND_LIMIT_REACHED');
  });

  it('reads the type for a bad key, a rate limit and an overload', () => {
    expect(providerFailureReason(apiError({ status: 401, type: 'authentication_error' }))).toBe('AUTHENTICATION_ERROR');
    expect(providerFailureReason(apiError({ status: 429, type: 'rate_limit_error' }))).toBe('RATE_LIMIT_ERROR');
    expect(providerFailureReason(apiError({ status: 529, type: 'overloaded_error' }))).toBe('OVERLOADED_ERROR');
  });

  it('falls back to the HTTP status when there is no type', () => {
    expect(providerFailureReason(apiError({ status: 503 }))).toBe('HTTP_503');
    expect(providerFailureReason(apiError({ status: 500, type: '', errorCode: null }))).toBe('HTTP_500');
  });

  it('never reads the message: it is for a person and can change', () => {
    const body = JSON.stringify({ error: { type: 'billing_error', message: 'credit balance is too low' } });
    expect(providerFailureReason(new Error(body))).toBe('UNKNOWN');
  });

  it('NEVER throws — it runs inside a catch block', () => {
    for (const bad of [undefined, null, 0, '', 'plain text', {}, [], new Error('nope')]) {
      expect(() => providerFailureReason(bad)).not.toThrow();
      expect(typeof providerFailureReason(bad)).toBe('string');
    }
  });

  it('says UNKNOWN rather than inventing a reason', () => {
    expect(providerFailureReason(new Error('socket hang up'))).toBe('UNKNOWN');
    expect(providerFailureReason(undefined)).toBe('UNKNOWN');
  });
});

describe('AIProviderError', () => {
  it('keeps the reason machine-readable and the message human', () => {
    const e = new AIProviderError('BILLING_ERROR', 'Your credit balance is too low.');
    expect(e).toBeInstanceOf(Error);
    expect(e.reason).toBe('BILLING_ERROR');
    expect(e.message).toContain('too low');
    expect(e.name).toBe('AIProviderError');
  });
});
