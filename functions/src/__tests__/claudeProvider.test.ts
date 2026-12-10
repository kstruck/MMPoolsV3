import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The AI Commissioner asks Claude (Kevin, 2026-12-06). These tests drive
 * `generateAIResponse` against a stand-in for the SDK: what the request holds,
 * and what each kind of answer or failure becomes. No network, no key.
 */

const h = vi.hoisted(() => {
    class APIConnectionError extends Error {}
    class APIConnectionTimeoutError extends APIConnectionError {}
    class APIUserAbortError extends Error {}
    return {
        create: vi.fn(),
        clientOptions: [] as Array<Record<string, unknown>>,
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
        constructor(options: Record<string, unknown>) {
            h.clientOptions.push(options);
        }
    }
    return { default: Anthropic };
});

vi.mock('firebase-functions/params', () => ({
    defineSecret: (name: string) => ({ name, value: () => h.secret.value }),
}));

// The usage recorder writes to Firestore. What it is given is the subject of
// `claudeUsageAccounting.test.ts`; here it is a stand-in that does nothing.
vi.mock('../lib/usageEvents', () => ({ recordUsageEvent: async () => undefined }));

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { generateAIResponse, AIProviderError, CLAUDE_MODEL, claudeApiKey, AI_TRIGGER_TIMEOUT_SECONDS } from '../claude';

const answer = (content: unknown[], stop_reason = 'end_turn') => ({ content, stop_reason });
/** Who the call is for. Required on every call (PLAN-COST-CONTROLS 1.3). */
const CTX = { feature: 'ai.test' };
const text = (value: string) => ({ type: 'text', text: value });
const GOOD = JSON.stringify({ headline: 'H', summaryBullets: ['a'], explanationSteps: ['b'], confidence: 0.9 });

const reasonOf = async (run: Promise<unknown>): Promise<string> => {
    try {
        await run;
    } catch (e) {
        expect(e).toBeInstanceOf(AIProviderError);
        return (e as AIProviderError).reason;
    }
    throw new Error('did not throw');
};

beforeEach(() => {
    h.create.mockReset();
    h.clientOptions.length = 0;
    h.secret.value = 'test-key';
});

describe('generateAIResponse (Claude)', () => {
    it('reads the key from the CLAUDE_API_KEY secret, not ANTHROPIC_API_KEY', () => {
        expect((claudeApiKey as unknown as { name: string }).name).toBe('CLAUDE_API_KEY');
    });

    it('asks one fixed model for JSON that matches the schema', async () => {
        h.create.mockResolvedValue(answer([text(GOOD)]));
        const out = await generateAIResponse('SYSTEM RULES', { score: 7 }, CTX);
        expect(out.headline).toBe('H');

        // One try: an SDK retry waits out the provider's Retry-After, and a deadline
        // that cuts the wait short would hide the provider's own reason (codex r1, r7).
        expect(h.clientOptions[0]).toMatchObject({ apiKey: 'test-key', timeout: 45_000, maxRetries: 0 });
        const req = h.create.mock.calls[0][0];
        expect(CLAUDE_MODEL).toBe('claude-haiku-5-5');
        expect(req.model).toBe('claude-haiku-5-5');
        expect(req.system).toContain('SYSTEM RULES');
        expect(req.messages).toHaveLength(1);
        expect(req.messages[0].role).toBe('user');
        expect(req.messages[0].content).toContain('"score": 7');
        expect(req.output_config.format.type).toBe('json_schema');
        // Structured outputs refuse an open object.
        expect(req.output_config.format.schema.additionalProperties).toBe(false);
        expect(req.output_config.format.schema.required).toContain('headline');
        // This model answers 400 to a sampling parameter or a thinking budget.
        for (const key of ['temperature', 'top_p', 'top_k', 'thinking']) expect(req).not.toHaveProperty(key);
    });

    it('reads the text blocks by type: the answer can come after a thinking block', async () => {
        h.create.mockResolvedValue(answer([{ type: 'thinking', thinking: '', signature: 's' }, text(GOOD)]));
        expect((await generateAIResponse('S', {}, CTX)).confidence).toBe(0.9);
    });

    it('a safety refusal is a failure with the reason REFUSAL, not an answer', async () => {
        h.create.mockResolvedValue(answer([text('I cannot help with that.')], 'refusal'));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('REFUSAL');
    });

    it('a cut-off answer is a failure with the reason MAX_TOKENS', async () => {
        h.create.mockResolvedValue(answer([text('{"headline": "H", "summ')], 'max_tokens'));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('MAX_TOKENS');
    });

    it('with a schema, text that is not JSON is BAD_JSON', async () => {
        h.create.mockResolvedValue(answer([text('Here is my answer.')]));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('BAD_JSON');
    });

    it('with no schema it sends no format, takes fenced JSON, and passes free text on', async () => {
        h.create.mockResolvedValue(answer([text('```json\n{"ok": true}\n```')]));
        expect(await generateAIResponse('S', {}, CTX, null)).toEqual({ ok: true });
        expect(h.create.mock.calls[0][0].output_config).not.toHaveProperty('format');

        h.create.mockResolvedValue(answer([text('All good.')]));
        expect(await generateAIResponse('S', {}, CTX, null)).toEqual({ raw_response: 'All good.' });
    });

    it('leaves code fences inside a structured answer alone', async () => {
        // The report's `detailedResults` is Markdown; the old cleanup removed
        // every fence in the whole text before the parse (codex r6).
        const md = 'Result:\n```json\n{"a": 1}\n```\nDone.';
        h.create.mockResolvedValue(answer([text(JSON.stringify({ headline: 'H', summaryBullets: [], explanationSteps: [md], confidence: 1 }))]));
        expect((await generateAIResponse('S', {}, CTX)).explanationSteps[0]).toBe(md);

        // With no schema, only a fence around the WHOLE answer is removed.
        h.create.mockResolvedValue(answer([text('```json\n' + JSON.stringify({ note: md }) + '\n```')]));
        expect(await generateAIResponse('S', {}, CTX, null)).toEqual({ note: md });
    });

    it('takes a longer timeout when the caller gives one', async () => {
        h.create.mockResolvedValue(answer([text(GOOD)]));
        await generateAIResponse('S', {}, CTX, undefined, { timeoutMs: 120_000 });
        expect(h.clientOptions[0].timeout).toBe(120_000);
    });

    it('holds the WHOLE call to a deadline below the trigger timeout', async () => {
        // The try timeout does not cover a body that stalls after the headers.
        // The signal does.
        const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
        h.create.mockResolvedValue(answer([text(GOOD)]));

        await generateAIResponse('S', {}, CTX);
        expect(timeoutSpy).toHaveBeenLastCalledWith(50_000);
        expect(h.create.mock.calls[0][1].signal).toBe(timeoutSpy.mock.results[0].value);

        await generateAIResponse('S', {}, CTX, undefined, { timeoutMs: 120_000, deadlineMs: 270_000 });
        expect(timeoutSpy).toHaveBeenLastCalledWith(270_000);
        timeoutSpy.mockRestore();
    });

    it('a call stopped by that deadline is a TIMEOUT', async () => {
        h.create.mockRejectedValue(new h.APIUserAbortError('Request was aborted.'));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('TIMEOUT');
    });

    it('is a TIMEOUT too when the body stalls after the headers: a bare AbortError, not an SDK class', async () => {
        // The deadline has fired; what the SDK throws then is a native error
        // with no status and no type (codex r4).
        const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
        h.create.mockRejectedValue(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('TIMEOUT');
        timeoutSpy.mockRestore();

        // The same bare error with the deadline NOT fired is not called a timeout.
        h.create.mockRejectedValue(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('UNKNOWN');
    });

    it('a rate limit reaches the request as itself, never as a TIMEOUT', async () => {
        h.create.mockRejectedValue(Object.assign(new Error('429'), { status: 429, type: 'rate_limit_error' }));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('RATE_LIMIT_ERROR');
        expect(h.create).toHaveBeenCalledTimes(1);
    });

    it('carries the API error type as the reason (an account with no credit)', async () => {
        h.create.mockRejectedValue(Object.assign(new Error('402 credit balance is too low'), { status: 402, type: 'billing_error' }));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('BILLING_ERROR');
    });

    it('names a timeout and a dropped connection, which have no HTTP status', async () => {
        h.create.mockRejectedValue(new h.APIConnectionTimeoutError('timed out'));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('TIMEOUT');
        h.create.mockRejectedValue(new h.APIConnectionError('socket hang up'));
        expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('CONNECTION_ERROR');
    });

    it('a missing secret fails before any request, with a reason the screen can show', async () => {
        for (const missing of [undefined, '']) {
            h.secret.value = missing;
            expect(await reasonOf(generateAIResponse('S', {}, CTX))).toBe('NO_API_KEY');
        }
        expect(h.create).not.toHaveBeenCalled();
        expect(h.clientOptions).toHaveLength(0);
    });
});

describe('the commissioner triggers leave room to write a failure', () => {
    // The provider deadline (50 s) starts at the provider call. A trigger reads
    // Firestore before it and must write the failure after it, so its own
    // timeout has to be longer than the 60 s default (codex r2).
    const src = readFileSync(join(__dirname, '..', 'aiCommissioner.ts'), 'utf8');

    it('the trigger timeout is well above the provider deadline', () => {
        expect(AI_TRIGGER_TIMEOUT_SECONDS).toBe(120);
    });

    it('every function that binds the key sets that timeout', () => {
        const bound = src.match(/secrets: \[claudeApiKey\]/g) ?? [];
        expect(bound).toHaveLength(3);
        expect(src.match(/secrets: \[claudeApiKey\],\s*(?:\/\/[^\n]*\s*)*timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS,/g) ?? []).toHaveLength(3);
    });
});

describe('the admin test callables stay inside the browser wait', () => {
    // The browser callers set no callable timeout, so they wait the Firebase
    // default of 70 s. A server deadline past that finishes a paid request
    // nobody is waiting for (codex r3).
    const src = readFileSync(join(__dirname, '..', 'aiTesting.ts'), 'utf8');

    it('the whole-call deadline is under 70 s, and the per-try timeout is under the deadline', () => {
        const m = src.match(/const AI_TESTING_OPTIONS = \{ timeoutMs: ([\d_]+), deadlineMs: ([\d_]+) \};/);
        expect(m).not.toBeNull();
        const [timeoutMs, deadlineMs] = [m![1], m![2]].map((n) => Number(n.replace(/_/g, '')));
        expect(deadlineMs).toBeLessThan(70_000);
        expect(timeoutMs).toBeLessThan(deadlineMs);
    });

    it('every callable gives a schema: none asks for JSON in words only', () => {
        // Prose from a schema-less call came back as `{ raw_response }` and the
        // callable reported success without the fields the browser reads (codex r5).
        //
        // The schema is the 4th argument: the 3rd says who the call is for
        // (PLAN-COST-CONTROLS 1.3), and it holds a `?? null` of its own. So the
        // check is on a `null` that is a whole argument, not on the word.
        expect(src).not.toMatch(/generateAIResponse\([^;]*,\s*null\s*[,)]/);
        for (const name of ['SCENARIO_GENERATION_SCHEMA', 'VALIDATION_SCHEMA', 'REPORT_SCHEMA']) {
            expect(src, name).toMatch(new RegExp(`facts,\\s*\\{ feature: "ai\\.test\\.[a-z]+", userId: [^}]*\\},\\s*${name},\\s*AI_TESTING_OPTIONS`));
        }
        // Structured outputs refuse an open object: one closing line per `required`.
        expect(src.match(/additionalProperties: false/g) ?? []).toHaveLength((src.match(/\brequired: \[/g) ?? []).length);
    });

    it('all three callables pass those options', () => {
        expect(src.match(/AI_TESTING_OPTIONS\n\s*\);/g) ?? []).toHaveLength(3);
    });
});

describe('the Gemini code is gone (Kevin, 2026-12-06)', () => {
    // `@google/generative-ai` stayed in the dependencies after the switch to
    // Claude (#842), with no importer. A dead SDK is still installed, audited
    // and shipped with every deploy.
    const functionsRoot = join(__dirname, '..', '..');
    // The Gemini SDKs by name, old and new. Not every `@google/` package: one
    // that is not a Gemini SDK would not bring Gemini back.
    const GEMINI_SDKS = ['@google/generative-ai', '@google/genai'];

    it('no Google AI SDK is a dependency of the functions', () => {
        const pkg = JSON.parse(readFileSync(join(functionsRoot, 'package.json'), 'utf8'));
        const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
        expect(deps.filter((d) => GEMINI_SDKS.includes(d))).toEqual([]);
        expect(deps).toContain('@anthropic-ai/sdk');
    });

    it('the lockfile does not install one either', () => {
        const lock = JSON.parse(readFileSync(join(functionsRoot, 'package-lock.json'), 'utf8'));
        const installed = Object.keys(lock.packages).filter((p) => GEMINI_SDKS.some((sdk) => p === `node_modules/${sdk}` || p.endsWith(`/node_modules/${sdk}`)));
        expect(installed).toEqual([]);
    });

    it('the Gemini provider module does not exist', () => {
        expect(existsSync(join(functionsRoot, 'src', 'gemini.ts'))).toBe(false);
    });
});
