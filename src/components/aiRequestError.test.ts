import { describe, it, expect } from 'vitest';
import { aiRequestErrorText } from './aiRequestError';

describe('aiRequestErrorText', () => {
    it('says nothing for a request that did not fail', () => {
        expect(aiRequestErrorText({ status: 'PENDING' })).toBeNull();
        expect(aiRequestErrorText({ status: 'COMPLETED', error: 'AI_FAILED' })).toBeNull();
    });

    it('names an out-of-credit provider as our problem, with the code (2026-12-06)', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'BILLING_ERROR' });
        expect(text?.message).toContain('on our side');
        expect(text?.reason).toBe('BILLING_ERROR');
    });

    it('says the same for each failure of the service itself', () => {
        for (const errorDetail of ['ENFORCED_SPEND_LIMIT_REACHED', 'RATE_LIMIT_ERROR', 'OVERLOADED_ERROR', 'AUTHENTICATION_ERROR', 'NO_API_KEY', 'TIMEOUT', 'CONNECTION_ERROR']) {
            const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail });
            expect(text?.message, errorDetail).toContain('on our side');
            expect(text?.reason).toBe(errorDetail);
        }
    });

    it('does not say "Try again" for a request the service refuses each time (2026-12-13, spend limit)', () => {
        for (const errorDetail of ['INVALID_REQUEST_ERROR', 'NOT_FOUND_ERROR', 'REQUEST_TOO_LARGE']) {
            const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail });
            expect(text?.message, errorDetail).toContain('on our side');
            expect(text?.message, errorDetail).not.toMatch(/try again/i);
            expect(text?.reason).toBe(errorDetail);
        }
    });

    it('tells the member to ask again when the model declined the question', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'REFUSAL' });
        expect(text?.message).toContain('Ask it in a different way');
    });

    it('says the pool does not have the feature', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_NOT_UNLOCKED' });
        expect(text?.message).toBe('This pool does not have the AI Commissioner.');
        expect(text?.reason).toBe('');
    });

    it('gives another code as the reason', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'BAD_JSON' });
        expect(text?.message).toBe('The AI Commissioner could not answer. Try again later.');
        expect(text?.reason).toBe('BAD_JSON');
    });

    it('gives no reason for UNKNOWN, or for an old request with no code', () => {
        expect(aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'UNKNOWN' })?.reason).toBe('');
        expect(aiRequestErrorText({ status: 'ERROR' })).toEqual({
            message: 'The AI Commissioner could not answer. Try again later.',
            reason: '',
        });
    });
});
