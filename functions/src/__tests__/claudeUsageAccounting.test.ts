import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * PLAN-COST-CONTROLS Phase 1.3: every Claude call records exactly ONE usage
 * event, attributed to the caller's feature/pool/user, with the provider's own
 * token counts. Re-cut of #820's `geminiUsageAccounting.test.ts` for Claude
 * (#842 replaced the provider).
 *
 * The double-count cases matter most: a refusal, a cut-off answer and a parse
 * failure all throw AFTER the provider answered and billed us, inside the same
 * try block as the call — one billed call must stay one event.
 */

const h = vi.hoisted(() => {
    class APIConnectionError extends Error {}
    class APIConnectionTimeoutError extends APIConnectionError {}
    class APIUserAbortError extends Error {}
    return {
        create: vi.fn(),
        events: [] as Array<Record<string, unknown>>,
        secret: { value: 'test-key' as string | undefined },
        APIConnectionError,
        APIConnectionTimeoutError,
        APIUserAbortError,
    };
});

vi.mock('@anthropic-ai/sdk', () => {
    class Anthropic {
        static APIConnectionError = h.APIConnectionError;
        static APIConnectionTimeoutError = h.APIConnectionTimeoutError;
        static APIUserAbortError = h.APIUserAbortError;
        messages = { create: h.create };
    }
    return { default: Anthropic };
});

vi.mock('firebase-functions/params', () => ({
    defineSecret: (name: string) => ({ name, value: () => h.secret.value }),
}));

vi.mock('../lib/usageEvents', () => ({
    recordUsageEvent: async (e: Record<string, unknown>) => { h.events.push(e); },
}));

import { generateAIResponse, claudeUsageTokens, CLAUDE_MODEL } from '../claude';

const GOOD = JSON.stringify({ headline: 'ok', summaryBullets: [], explanationSteps: [], confidence: 1 });
const answer = (body: string, stop_reason = 'end_turn', usage: unknown = { input_tokens: 1000, output_tokens: 200 }) =>
    ({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: body }], stop_reason, usage });
const CTX = { feature: 'ai.test', poolId: 'p1', userId: 'u1' };

beforeEach(() => {
    h.create.mockReset();
    h.events.length = 0;
    h.secret.value = 'test-key';
});

describe('generateAIResponse — usage accounting (Claude)', () => {
    it('records exactly ONE success event, attributed, with measured tokens', async () => {
        h.create.mockResolvedValue(answer(GOOD));
        const out = await generateAIResponse('sys', { a: 1 }, CTX);
        expect(out.headline).toBe('ok');
        expect(h.events).toHaveLength(1);
        expect(h.events[0]).toMatchObject({
            provider: 'claude', feature: 'ai.test', poolId: 'p1', userId: 'u1',
            outcome: 'success', model: 'claude-haiku-5-5', inputTokens: 1000, outputTokens: 200,
        });
        expect(typeof h.events[0].latencyMs).toBe('number');
    });

    it.each([
        ['malformed JSON', answer('{ "headline": "trunc'), 'BAD_JSON'],
        ['a refusal', answer('no', 'refusal'), 'REFUSAL'],
        ['a cut-off answer', answer('{"h', 'max_tokens'), 'MAX_TOKENS'],
    ])('records ONE success event, not two, when %s throws after the provider answered', async (_l, resp, reason) => {
        h.create.mockResolvedValue(resp);
        await expect(generateAIResponse('sys', {}, CTX)).rejects.toMatchObject({ reason });
        expect(h.events, 'a billed call followed by our own failure must stay one event').toHaveLength(1);
        expect(h.events[0].outcome).toBe('success');
    });

    it('records ONE error event with the short reason when the provider call fails', async () => {
        h.create.mockRejectedValue(Object.assign(new Error('402 credit balance is too low: <prompt echo>'), { status: 402, type: 'billing_error' }));
        await expect(generateAIResponse('sys', {}, CTX)).rejects.toThrow();
        expect(h.events).toHaveLength(1);
        expect(h.events[0]).toMatchObject({ outcome: 'error', errorCode: 'BILLING_ERROR', model: CLAUDE_MODEL });
        // Never the provider's message text: it can echo the prompt (plan 1.4).
        expect(JSON.stringify(h.events[0])).not.toContain('prompt echo');
        // No token counts on a failed call — they must not be invented.
        expect(h.events[0].inputTokens ?? null).toBeNull();
    });

    it('records the deadline as a TIMEOUT error event', async () => {
        h.create.mockRejectedValue(new h.APIUserAbortError('aborted'));
        await expect(generateAIResponse('sys', {}, CTX)).rejects.toMatchObject({ reason: 'TIMEOUT' });
        expect(h.events).toHaveLength(1);
        expect(h.events[0]).toMatchObject({ outcome: 'error', errorCode: 'TIMEOUT' });
    });

    it('records a skipped event, and makes no call, when the key is not configured', async () => {
        h.secret.value = '';
        await expect(generateAIResponse('sys', {}, { feature: 'ai.test' })).rejects.toMatchObject({ reason: 'NO_API_KEY' });
        expect(h.create).not.toHaveBeenCalled();
        expect(h.events).toHaveLength(1);
        expect(h.events[0]).toMatchObject({ outcome: 'skipped', errorCode: 'NO_API_KEY', poolId: null, userId: null });
    });

    it('free text with no schema returns the raw fallback and records one event', async () => {
        h.create.mockResolvedValue(answer('plain text answer'));
        const out = await generateAIResponse('sys', {}, CTX, null);
        expect(out.raw_response).toBe('plain text answer');
        expect(h.events).toHaveLength(1);
        expect(h.events[0].outcome).toBe('success');
    });
});

describe('claudeUsageTokens', () => {
    it('reads input_tokens and output_tokens', () => {
        expect(claudeUsageTokens({ usage: { input_tokens: 5, output_tokens: 7 } })).toEqual({ inputTokens: 5, outputTokens: 7 });
    });

    it('a missing or non-numeric count is null, never zero', () => {
        expect(claudeUsageTokens({})).toEqual({ inputTokens: null, outputTokens: null });
        expect(claudeUsageTokens(undefined)).toEqual({ inputTokens: null, outputTokens: null });
        expect(claudeUsageTokens({ usage: { input_tokens: '5', output_tokens: NaN } })).toEqual({ inputTokens: null, outputTokens: null });
    });

    it('does not fold cache tokens into input: they bill at other rates', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(claudeUsageTokens({ usage: { input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 100 } }))
            .toEqual({ inputTokens: 5, outputTokens: 7 });
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});
