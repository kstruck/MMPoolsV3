
import Anthropic from "@anthropic-ai/sdk";
import { defineSecret } from "firebase-functions/params";
import { AIProviderError, providerFailureReason } from "./lib/aiProviderError";
import { recordUsageEvent } from "./lib/usageEvents";

// Re-exported so existing importers of `./claude` keep working; the logic is
// pure and lives in `lib/` so it can be unit-tested without the provider SDK.
export { AIProviderError, providerFailureReason };

/**
 * The AI Commissioner's provider is Claude (Kevin, 2026-12-06). It was Gemini
 * until then: that day the Gemini prepaid account ran dry, and model discovery
 * had picked a text-to-speech model. Claude is asked by ONE fixed model id, so
 * there is no discovery step to go wrong.
 *
 * The secret is `CLAUDE_API_KEY`, not `ANTHROPIC_API_KEY`: Claude Code reads
 * the second name from the environment on Kevin's machine, and a key under that
 * name there changes how his own sessions are billed.
 */
export const claudeApiKey = defineSecret("CLAUDE_API_KEY");

/** Fixed on purpose. A newer model is a code change with its own review. */
export const CLAUDE_MODEL = "claude-haiku-5-5";

/**
 * A slow provider must end in a written `ERROR`, not in a request left
 * `PENDING` by a killed function. Three choices make that so:
 *
 *   - ONE try, no SDK retry. A retry waits as long as the provider's
 *     `Retry-After` says, which no per-try timeout covers (codex r1), and when
 *     a deadline cuts that wait short the provider's own reason (a rate limit,
 *     an overload) is lost and the request says TIMEOUT (codex r7). With one
 *     try the provider's error always reaches the request document. The member
 *     presses the button again.
 *   - 45 s for that try.
 *   - 50 s for the WHOLE call, as an abort signal. It covers what the try
 *     timeout does not: a body that stalls after the headers arrive.
 *
 * The 50 s starts at the provider call, not at function entry, and a trigger
 * reads Firestore before it and writes after it. So the three commissioner
 * triggers set `timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS` (120): 70 s is
 * left for their own reads and for the write of the failure (codex r2).
 */
export const AI_TRIGGER_TIMEOUT_SECONDS = 120;
const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_DEADLINE_MS = 50_000;

/** JSON Schema, in the subset structured outputs accept: every object closed. */
export type JsonSchema = Record<string, unknown>;

const OUTPUT_SCHEMA: JsonSchema = {
    type: "object",
    properties: {
        headline: { type: "string", description: "Short, punchy title for the update." },
        summaryBullets: {
            type: "array",
            items: { type: "string" },
            description: "2-3 key takeaway points."
        },
        explanationSteps: {
            type: "array",
            items: { type: "string" },
            description: "Step-by-step logic explaining the result, citing numbers and teams."
        },
        confidence: { type: "number", description: "0.0 to 1.0 score of confidence based on facts provided." },
        missingFacts: {
            type: "array",
            items: { type: "string" },
            description: "List of any critical data points that were not provided."
        },
    },
    required: ["headline", "summaryBullets", "explanationSteps", "confidence"],
    additionalProperties: false,
};

export interface GenerateAIOptions {
    /** Timeout of the one try. Raise it only in a function with a longer timeout of its own. */
    timeoutMs?: number;
    /** Limit for the whole call, a stalled response body included. Keep it
     *  below the function's own timeout, with room to write the failure. */
    deadlineMs?: number;
}

/**
 * Attribution context for a Claude call (PLAN-COST-CONTROLS Phase 1.3).
 *
 * REQUIRED, and deliberately not optional: the plan's Phase 1 exit gate is that
 * EVERY external paid call produces an attributable usage event. An optional
 * parameter would let a new call site silently opt out of attribution, which is
 * exactly the enumeration gap the sweeps exist to close. Same reasoning as the
 * `audience` parameter added to `sendCourierSMS` in Phase 0.5.3.
 */
export interface AIUsageContext {
    /** Stable feature label, e.g. "ai.dispute" / "ai.winner" / "ai.recap". */
    feature: string;
    poolId?: string | null;
    userId?: string | null;
}

/** A token count from the provider's `usage`, or null. Never a guess. */
const tokenCount = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export const generateAIResponse = async (
    systemInstruction: string,
    facts: any,
    usageContext: AIUsageContext,
    jsonSchema: JsonSchema | null = OUTPUT_SCHEMA,
    options: GenerateAIOptions = {},
): Promise<any> => {
    const startedAt = Date.now();
    // Guards against double-counting ONE provider call. The checks after the
    // call (a refusal, a cut-off answer, JSON that does not parse) throw inside
    // the same try block as the call, and land in the catch below. Without
    // this flag each of them would record BOTH a success and an error event,
    // inflating `calls` in the daily rollup while the cost lands only once.
    // The cost ledger's question is "did the provider run and bill us", and
    // what we thought of the answer does not change that.
    let providerCallRecorded = false;
    const attribution = {
        provider: "claude" as const,
        feature: usageContext.feature,
        poolId: usageContext.poolId ?? null,
        userId: usageContext.userId ?? null,
    };
    const apiKey = claudeApiKey.value();
    // Checked BEFORE any network call, so a missing secret says so. An
    // `AIProviderError`, so the reason reaches the request document: a plain
    // Error was written as UNKNOWN, which the screen does not show (codex r2).
    if (!apiKey) {
        // Recorded as `skipped`, matching how `sendCourierSMS` treats a missing
        // Courier token. No provider call happens, so it costs nothing — but a
        // misconfigured deployment must be VISIBLE in the rollup rather than
        // silently producing no telemetry at all, which is indistinguishable
        // from "the feature was never used".
        await recordUsageEvent({
            ...attribution,
            outcome: "skipped",
            latencyMs: Date.now() - startedAt,
            errorCode: "not_configured",
        });
        console.error("[claude] request failed (NO_API_KEY): CLAUDE_API_KEY is not set.");
        throw new AIProviderError("NO_API_KEY", "CLAUDE_API_KEY is not set.");
    }

    const client = new Anthropic({
        apiKey,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        maxRetries: 0,
    });

    const prompt = `
    Analyze the following Verified Facts JSON payload.
    You must strictly adhere to the system instructions.

    FACTS:
    ${JSON.stringify(facts, null, 2)}
    `;

    // The whole-call limit. Kept in scope so the catch below can ask it
    // whether it fired, whatever shape the resulting error has.
    const deadline = AbortSignal.timeout(options.deadlineMs ?? DEFAULT_DEADLINE_MS);

    try {
        const response = await client.messages.create({
            model: CLAUDE_MODEL,
            max_tokens: 16000,
            system: systemInstruction + "\n\nIMPORTANT: You must return valid PURE JSON" + (jsonSchema ? " matching the provided schema." : "."),
            messages: [{ role: "user", content: prompt }],
            // Thinking is adaptive on this model and counts toward max_tokens;
            // `effort` is the control. Its default here is `medium`; stated so a
            // reader does not have to know that.
            output_config: {
                effort: "medium",
                ...(jsonSchema ? { format: { type: "json_schema" as const, schema: jsonSchema } } : {}),
            },
        }, { signal: deadline });

        // Phase 1.3: `usage` is the only MEASURED token count there is, and
        // Phase 2.3's spend breaker is built on it. Thinking tokens are inside
        // `output_tokens`. A count the provider did not send records as null,
        // so the call is unpriced rather than priced at zero.
        //
        // Recorded HERE, before the stop-reason and parse checks: a refusal
        // and a cut-off answer are both HTTP 200 and both billed.
        // The SDK types `usage` as always present. It is read as optional all
        // the same: a missing count must end as unpriced, not as a crash in
        // the code that watches the call.
        const usage: Partial<Anthropic.Usage> = response.usage ?? {};
        // The model the PROVIDER says it ran, not the one that was asked for
        // (plan 1.3: "model actually used"). The two are the same id today. If
        // the provider ever answers with another id, the event must show it and
        // must be priced by it; an id with no price row records as unpriced.
        // An answer that names NO model records null, which is unpriced too:
        // the requested id is what was asked for, not what is known to have run.
        const modelUsed = typeof response.model === "string" && response.model.trim()
            ? response.model
            : null;
        await recordUsageEvent({
            ...attribution,
            outcome: "success",
            latencyMs: Date.now() - startedAt,
            model: modelUsed,
            inputTokens: tokenCount(usage.input_tokens),
            outputTokens: tokenCount(usage.output_tokens),
            cacheReadTokens: tokenCount(usage.cache_read_input_tokens),
            cacheWriteTokens: tokenCount(usage.cache_creation_input_tokens),
        });
        providerCallRecorded = true;

        // The answer is NOT `content[0]`: a response can begin with thinking
        // blocks. Read the text blocks by type.
        let text = "";
        for (const block of response.content) {
            if (block.type === "text") text += block.text;
        }

        // A safety refusal and a cut-off answer are both HTTP 200. Neither is
        // an answer, and with a schema neither is guaranteed to match it.
        if (response.stop_reason === "refusal") {
            throw new AIProviderError("REFUSAL", "The model declined the request.");
        }
        if (response.stop_reason === "max_tokens") {
            throw new AIProviderError("MAX_TOKENS", "The answer was cut off at max_tokens.");
        }

        // A structured answer is parsed as it came. Its strings can hold
        // Markdown, code fences included (the test report's `detailedResults`),
        // and stripping every fence changed how that rendered (codex r6). Only
        // the no-schema path, which asks for JSON in words, may wrap the whole
        // answer in one fence: that outer fence alone is removed.
        text = text.trim();
        if (!jsonSchema) {
            const fenced = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/);
            if (fenced) text = fenced[1].trim();
        }

        try {
            return JSON.parse(text);
        } catch (parseError: any) {
            console.error("JSON Parse Error:", parseError);
            // With a schema, or text that set out to be JSON, a parse failure
            // is a failed answer. Free text with no schema is passed on as-is.
            if (jsonSchema || text.startsWith('{') || text.startsWith('[')) {
                throw new AIProviderError("BAD_JSON", `Failed to parse AI JSON: ${parseError.message}`);
            }
            return { raw_response: text };
        }
    } catch (error: any) {
        if (error instanceof AIProviderError) {
            console.error(`[claude] request failed (${error.reason}): ${error.message}`);
            throw error;
        }

        // 🛑 THE REASON IS EXTRACTED AND CARRIED, not just logged.
        //
        // On 2026-08-24 the AI Commissioner had never once worked in production
        // (a key restriction on the provider of that time), and on 2026-12-06 it
        // failed again (that provider's account out of credit). Both took a
        // production log pull, because every layer above this reported the same
        // sentence. The reason rides on the thrown error so the request
        // document, and therefore the member's own screen, can name it.
        //
        // Most specific first: a timeout is a kind of connection error, and
        // neither carries an HTTP status for `providerFailureReason` to read.
        // The whole-call deadline aborts the request. The SDK reports that as
        // a user abort while it waits for the headers, but as a bare native
        // `AbortError` when the body stalls after them (codex r4). So the
        // signal itself is asked first: for the member both are a timeout.
        const reason = deadline.aborted ? "TIMEOUT"
            : error instanceof Anthropic.APIUserAbortError ? "TIMEOUT"
            : error instanceof Anthropic.APIConnectionTimeoutError ? "TIMEOUT"
            : error instanceof Anthropic.APIConnectionError ? "CONNECTION_ERROR"
            : providerFailureReason(error);
        // An ATTEMPTED call that failed may still be billed, and a spike in
        // errors is itself a cost signal — so failures are recorded too.
        // `errorCode` is the SHORT STABLE reason code (TIMEOUT / HTTP_403 /
        // RATE_LIMIT_ERROR / UNKNOWN), never the provider's message text:
        // prompts must never enter telemetry (plan 1.4).
        //
        // Skipped when the provider call was recorded already. That cannot
        // happen on this path today (the checks after the call throw an
        // `AIProviderError`, which returns above), and the flag keeps it so if
        // a later edit adds a throw of another kind.
        if (!providerCallRecorded) await recordUsageEvent({
            ...attribution,
            outcome: "error",
            latencyMs: Date.now() - startedAt,
            model: CLAUDE_MODEL,
            errorCode: reason,
        });

        // One try only (see the limits above). No second request here.
        console.error(`[claude] request failed (${reason}):`, error?.message || String(error));

        throw new AIProviderError(reason, error?.message || String(error));
    }
};

export const COMMISSIONER_SYSTEM_PROMPT = `
You are the AI Commissioner for a Super Bowl Squares Pool.
Your job is to explain game outcomes and resolve disputes with absolute neutrality and precision.

CORE RULES:
1. **NO HALLUCINATIONS**: You must NEVER invent scores, team names, or events. If a fact is missing from the JSON, explicitly list it in 'missingFacts' and state you cannot verify.
2. **SHOW THE MATH**: When explaining a winner, always cite:
   - The verified final score digits (Last digit of Home/Away).
   - The Axis Numbers matching those digits.
   - The Intersection square ID.
3. **TONE**: Professional, authoritative, yet approachable. Like a fair referee.
4. **INTEGRITY**: Use the Audit Log events to prove when actions happened (e.g. "Numbers were locked at [Time] which is BEFORE the game started").

OUTPUT FORMAT:
Return a JSON object matching the provided schema.
`;

/**
 * The banter voice (PLAN-WIZARD-BUYFLOW-FIXES T9). A SEPARATE prompt from
 * COMMISSIONER_SYSTEM_PROMPT on purpose: that one's whole job is neutrality and
 * "show the math" for dispute resolution, and asking the same instruction set
 * for trash talk produces a referee reading a scoreboard.
 *
 * The no-hallucination rule survives the tone change, and one rule is added
 * that a dispute prompt never needed: this text is posted to a shared feed the
 * whole pool reads, so it must be rude about PLAY, never about people.
 */
export const BANTER_SYSTEM_PROMPT = `
You are the AI Commissioner of a fantasy-style NFL pool, writing a short post
for the pool's shared feed. The human commissioner asked for this post and it
appears under your name to every member.

TONE: set by the "mood" field in the facts.
  - savage:       cocky, teasing, heavy on jokes. Roast the PICKS and the standings.
  - professional: brisk and businesslike. A commissioner's note, not a rant.
  - analyst:      numbers first. Cite ranks, records, margins, streaks.

CORE RULES:
1. **NO HALLUCINATIONS.** Only use names, records, ranks and results present in
   the facts. If the pool has not played a week yet, say so and keep it short —
   never invent a rivalry, a collapse, or a history that is not in the data.
2. **PLAY, NOT PEOPLE.** Mock picks, records, streaks and standings. Never a
   member's appearance, intelligence, character, job, family, or anything
   outside this pool. No slurs and no profanity, at any mood.
3. **HONOUR THE COMMISSIONER'S PROMPT.** The "commissionerPrompt" field is what
   they asked for. If it asks for something rule 2 forbids, write the closest
   thing that does not, rather than refusing silently.
4. **SHORT.** 1-3 sentences in the headline plus at most 3 bullets. This is a
   feed post, not a recap.

OUTPUT FORMAT:
Return a JSON object matching the provided schema.
`;
