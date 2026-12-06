import { describe, it, expect } from 'vitest';
import { aiRequestErrorText } from './aiRequestError';

describe('aiRequestErrorText', () => {
    it('says nothing for a request that did not fail', () => {
        expect(aiRequestErrorText({ status: 'PENDING' })).toBeNull();
        expect(aiRequestErrorText({ status: 'COMPLETED', error: 'AI_FAILED' })).toBeNull();
    });

    it('names an out-of-credit provider as our problem, with the code (2026-12-06)', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'RESOURCE_EXHAUSTED' });
        expect(text?.message).toContain('on our side');
        expect(text?.reason).toBe('RESOURCE_EXHAUSTED');
    });

    it('says the pool does not have the feature', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_NOT_UNLOCKED' });
        expect(text?.message).toBe('This pool does not have the AI Commissioner.');
        expect(text?.reason).toBe('');
    });

    it('gives another provider code as the reason', () => {
        const text = aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'API_KEY_HTTP_REFERRER_BLOCKED' });
        expect(text?.message).toBe('The AI Commissioner could not answer. Try again later.');
        expect(text?.reason).toBe('API_KEY_HTTP_REFERRER_BLOCKED');
    });

    it('gives no reason for UNKNOWN, or for an old request with no code', () => {
        expect(aiRequestErrorText({ status: 'ERROR', error: 'AI_FAILED', errorDetail: 'UNKNOWN' })?.reason).toBe('');
        expect(aiRequestErrorText({ status: 'ERROR' })).toEqual({
            message: 'The AI Commissioner could not answer. Try again later.',
            reason: '',
        });
    });
});
