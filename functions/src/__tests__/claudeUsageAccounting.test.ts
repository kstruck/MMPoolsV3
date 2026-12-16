import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { UsageEventInput } from '../lib/usageEvents';

/**
 * PLAN-COST-CONTROLS Phase 1.3 — ONE provider call must produce ONE usage event.
 *
 * `generateAIResponse` checks the answer INSIDE the same try block as the API
 * call: a refusal, an answer cut off at `max_tokens`, and JSON that does not
 * parse each throw there. All three are HTTP 200 and all three are billed. The
 * cost ledger's question is "did the provider run and bill us", so each of them
 * is ONE `success` event with its tokens, and never a second `error` event:
 * two events for one call would inflate `calls` in the daily rollup and make
 * the cost per call read low.
 *
 * The first cut of this phase had that double count on the provider of the
 * time (a parse failure recorded both events). It was found in self-review.
 */

const h = vi.hoisted(() => {
  class APIConnectionError extends Error {}
  class APIConnectionTimeoutError extends APIConnectionError {}
  class APIUserAbortError extends Error {}
  return {
    events: [] as UsageEventInput[],
    create: vi.fn(),
    apiKey: 'test-key' as string,
    APIConnectionError,
    APIConnectionTimeoutError,
    APIUserAbortError,
  };
});

vi.mock('../lib/usageEvents', () => ({
  recordUsageEvent: async (e: UsageEventInput) => { h.events.push(e); },
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({ value: () => h.apiKey }),
}));

vi.mock('@anthropic-ai/sdk', () => {
  class Anthropic {
    static APIConnectionError = h.APIConnectionError;
    static APIConnectionTimeoutError = h.APIConnectionTimeoutError;
    static APIUserAbortError = h.APIUserAbortError;
    messages = { create: h.create };
  }
  return { default: Anthropic };
});

import { generateAIResponse, CLAUDE_MODEL } from '../claude';

// The live id, as a literal: the mock factory runs before `../claude` loads.
const CLAUDE_MODEL_ID = 'claude-haiku-5-5';
const USAGE = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const answer = (text: string, stop_reason = 'end_turn', usage: unknown = USAGE) => ({
  model: CLAUDE_MODEL_ID,
  content: [{ type: 'text', text }],
  stop_reason,
  usage,
});
const GOOD = JSON.stringify({ headline: 'ok', summaryBullets: [], explanationSteps: [], confidence: 1 });
const CTX = { feature: 'ai.test', poolId: 'p1', userId: 'u1' };

beforeEach(() => {
  h.events.length = 0;
  h.create.mockReset();
  h.apiKey = 'test-key';
});

describe('generateAIResponse — usage accounting', () => {
  it('records exactly ONE success event, with the measured tokens and who it was for', async () => {
    h.create.mockResolvedValue(answer(GOOD));
    const out = await generateAIResponse('sys', { a: 1 }, CTX);
    expect(out.headline).toBe('ok');
    expect(h.events).toHaveLength(1);
    expect(h.events[0]).toMatchObject({
      provider: 'claude',
      outcome: 'success',
      feature: 'ai.test',
      poolId: 'p1',
      userId: 'u1',
      model: CLAUDE_MODEL,
      inputTokens: 1000,
      outputTokens: 200,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    expect(typeof h.events[0].latencyMs).toBe('number');
  });

  it('passes the cache token counts through when the provider sends them', async () => {
    h.create.mockResolvedValue(answer(GOOD, 'end_turn', { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 900, cache_creation_input_tokens: 40 }));
    await generateAIResponse('sys', {}, CTX);
    expect(h.events[0].cacheReadTokens).toBe(900);
    expect(h.events[0].cacheWriteTokens).toBe(40);
  });

  it('records the model the PROVIDER says it ran, not the one that was asked for', async () => {
    // Plan 1.3: "model actually used". A dated id still prices as its family
    // row; an id of another family is recorded as it is and goes unpriced.
    h.create.mockResolvedValue({ ...answer(GOOD), model: 'claude-other-9' });
    await generateAIResponse('sys', {}, CTX);
    expect(h.events[0].model).toBe('claude-other-9');
  });

  it.each([['an empty id', '  '], ['no id', undefined]])('records a NULL model for %s: the requested id is not proof of what ran', async (_name, model) => {
    // null is unpriced in the recorder. The requested id would be priced as
    // if the provider had confirmed it (codex r5).
    h.create.mockResolvedValue({ ...answer(GOOD), model });
    await generateAIResponse('sys', {}, CTX);
    expect(h.events[0].model).toBeNull();
    expect(h.events[0].inputTokens).toBe(1000);
  });

  it('the test answer names the live model id', () => {
    expect(CLAUDE_MODEL_ID).toBe(CLAUDE_MODEL);
  });

  it('a token count the provider did not send is null, never 0', async () => {
    // 0 would price the call at nothing. null makes it unpriced.
    h.create.mockResolvedValue(answer(GOOD, 'end_turn', null));
    await generateAIResponse('sys', {}, CTX);
    expect(h.events).toHaveLength(1);
    expect(h.events[0].outcome).toBe('success');
    expect(h.events[0].inputTokens).toBeNull();
    expect(h.events[0].outputTokens).toBeNull();
  });

  // THE ASSERTION of this file: one billed call, one event. Two would double-count.
  it.each([
    ['malformed JSON', () => answer('{ "headline": "truncated…'), /Failed to parse AI JSON/],
    ['a refusal', () => answer('', 'refusal'), /declined/],
    ['an answer cut off at max_tokens', () => answer('{"headline":', 'max_tokens'), /cut off/],
  ])('records exactly ONE event, a success, for %s', async (_name, make, message) => {
    h.create.mockResolvedValue(make());
    await expect(generateAIResponse('sys', { a: 1 }, CTX)).rejects.toThrow(message);
    expect(h.events, 'a failed check after the call must not add a second event').toHaveLength(1);
    expect(h.events[0].outcome).toBe('success');
    expect(h.events[0].inputTokens).toBe(1000);
  });

  it('records ONE error event, with a short reason code, when the provider call itself fails', async () => {
    const err = new Error('upstream exploded: the prompt was "secret words"') as Error & { status?: number };
    err.status = 503;
    h.create.mockRejectedValue(err);
    await expect(generateAIResponse('sys', { a: 1 }, CTX)).rejects.toThrow();
    expect(h.events).toHaveLength(1);
    expect(h.events[0].outcome).toBe('error');
    expect(h.events[0].model).toBe(CLAUDE_MODEL);
    // A SHORT STABLE code, never the provider's message text: a prompt could
    // ride in on that text, and prompts must not enter telemetry (plan 1.4).
    expect(h.events[0].errorCode).toBe('HTTP_503');
    expect(JSON.stringify(h.events[0])).not.toContain('secret words');
    // No token counts on a failed call — they must not be invented.
    expect(h.events[0].inputTokens ?? null).toBeNull();
    expect(h.events[0].outputTokens ?? null).toBeNull();
  });

  it('records a timeout as an error event with the TIMEOUT code', async () => {
    h.create.mockRejectedValue(new h.APIConnectionTimeoutError('timed out'));
    await expect(generateAIResponse('sys', {}, CTX)).rejects.toThrow();
    expect(h.events).toHaveLength(1);
    expect(h.events[0]).toMatchObject({ outcome: 'error', errorCode: 'TIMEOUT' });
  });

  it('records a skipped event, and makes no provider call, when the API key is not set', async () => {
    // Symmetry with sendCourierSMS's missing-token path. Without this, a
    // misconfigured deployment produces NO telemetry, which reads identically
    // to "nobody used the feature".
    h.apiKey = '';
    await expect(generateAIResponse('sys', { a: 1 }, CTX)).rejects.toThrow(/CLAUDE_API_KEY is not set/);
    expect(h.create).not.toHaveBeenCalled();
    expect(h.events).toHaveLength(1);
    expect(h.events[0]).toMatchObject({ provider: 'claude', outcome: 'skipped', errorCode: 'not_configured', poolId: 'p1' });
  });

  it('free text with no schema returns the raw fallback and still records one event', async () => {
    h.create.mockResolvedValue(answer('plain text answer'));
    const out = await generateAIResponse('sys', { a: 1 }, CTX, null);
    expect(out.raw_response).toBe('plain text answer');
    expect(h.events).toHaveLength(1);
    expect(h.events[0].outcome).toBe('success');
  });

  it('an event holds no prompt, no facts and no answer text', async () => {
    h.create.mockResolvedValue(answer(JSON.stringify({ headline: 'ANSWER-TEXT', summaryBullets: [], explanationSteps: [], confidence: 1 })));
    await generateAIResponse('SYSTEM-PROMPT-TEXT', { secret: 'FACTS-TEXT' }, CTX);
    const written = JSON.stringify(h.events);
    for (const banned of ['SYSTEM-PROMPT-TEXT', 'FACTS-TEXT', 'ANSWER-TEXT']) {
      expect(written).not.toContain(banned);
    }
  });
});
