/**
 * Versioned price catalog for paid providers (PLAN-COST-CONTROLS Phase 1.5).
 *
 * Prices live in CODE, not Firestore, on purpose: a price change is a deploy
 * with review, not a console edit. Every usage event stamps the version that
 * priced it, so a later catalog change cannot silently rewrite the cost history
 * that Phase 7.3's invoice reconciliation is measured against.
 *
 * ⚠️ UNPRICED IS A FIRST-CLASS OUTCOME, NOT AN ERROR. A model this catalog does
 * not know returns `priced: false` and a NULL cost — never 0, never a guess.
 * A guessed number here would flow into the Phase 2.3 spend breaker and either
 * trip it early or, worse, never trip it. The plan's rule for the dashboard is
 * the same rule: "show 'insufficient provider data' rather than inventing a
 * number".
 *
 * The provider is Claude (Kevin, 2026-12-06; `functions/src/claude.ts`). It
 * asks for ONE fixed model id, `CLAUDE_MODEL`, so that id must have a row here:
 * `priceCatalog.test.ts` fails if it does not. Until 2026-12-09 this file held
 * Gemini prices; no event was ever recorded with them, because the phase had
 * not been deployed.
 *
 * Source for the numbers below: Anthropic's public price page,
 * https://platform.claude.com/docs/en/about-claude/pricing, first-party API,
 * global routing, standard (not batch) requests, read on the date in `asOf`.
 */

/**
 * Bump on ANY change to the numbers below. Format: YYYY-MM-DD.N so a same-day
 * correction is still distinguishable in recorded events.
 */
export const PRICE_CATALOG_VERSION = "2026-12-09.1";

/** One set of prices, USD per 1,000,000 tokens. */
export interface RateCard {
    inputPerMillionUSD: number;
    outputPerMillionUSD: number;
    /** Tokens read from the prompt cache. */
    cacheReadPerMillionUSD: number;
}

export interface TokenPrice {
    /** The prices for a prompt at or below `longPromptOverTokens`. */
    standard: RateCard;
    /**
     * Some models charge more for a long prompt. A request whose PROMPT is
     * over this many tokens pays `longPrompt` prices on ALL of its tokens, the
     * output included. The prompt length counts every input token: uncached,
     * cache reads and cache writes.
     */
    longPromptOverTokens?: number;
    longPrompt?: RateCard;
    /** When these numbers were read from the provider's price page. */
    asOf: string;
}

/**
 * Keyed by the model id as the API takes it. Keys are matched
 * case-insensitively and by longest prefix at a `-` boundary, so a dated
 * variant of an id prices off its family row.
 */
export const CLAUDE_PRICES: Readonly<Record<string, TokenPrice>> = Object.freeze({
    "claude-haiku-5-5": {
        standard: { inputPerMillionUSD: 0.10, outputPerMillionUSD: 0.50, cacheReadPerMillionUSD: 0.01 },
        longPromptOverTokens: 100_000,
        longPrompt: { inputPerMillionUSD: 0.50, outputPerMillionUSD: 2.50, cacheReadPerMillionUSD: 0.05 },
        asOf: "2026-12-09",
    },
});

export interface CostEstimate {
    /** Null when the call cannot be priced — never a guessed number. */
    estimatedCostUSD: number | null;
    /** False when the model is unknown, a token count is missing, or the call wrote to the cache. */
    priced: boolean;
    /** The catalog entry actually used, for auditability. */
    pricedAs: string | null;
    catalogVersion: string;
}

/**
 * A model id prices as a row in two cases only: it IS the row's key, or it is
 * the key plus a dated snapshot suffix (`-YYYYMMDD`, eight digits).
 *
 * It was a prefix match at a dash until codex round 6 on the Claude re-cut.
 * That priced ANY longer id as its family: an id such as
 * `claude-haiku-5-5-preview` got the family's price and did not count as
 * unpriced, and no price is known for it. A wrong price is worse than no
 * price: it feeds the Phase 2.3 breaker as if it were measured. A dated
 * snapshot is the one variant that is the same model at the same price.
 *
 * `claude-haiku-5-50` is not `claude-haiku-5-5`: neither case matches it.
 *
 * The table is a parameter so the test can prove the rule on a table with a
 * family and a longer variant. The live table has one row today.
 */
const DATED_SNAPSHOT_SUFFIX = /-\d{8}$/;

/** Costs are kept to nine decimals of a dollar. See `estimateClaudeCostUSD`. */
const COST_DECIMALS_FACTOR = 1_000_000_000;

export function lookupTokenPrice(
    model: string | null | undefined,
    table: Readonly<Record<string, TokenPrice>> = CLAUDE_PRICES,
): { key: string; price: TokenPrice } | null {
    if (!model) return null;
    const normalized = model.trim().toLowerCase();
    if (!normalized) return null;

    // The id as it is first: a row whose own key ends in eight digits must
    // win over the same id read as "family plus date".
    for (const key of [normalized, normalized.replace(DATED_SNAPSHOT_SUFFIX, "")]) {
        if (Object.prototype.hasOwnProperty.call(table, key)) {
            return { key, price: table[key] };
        }
    }
    return null;
}

/** The token counts of one call, as the provider's own `usage` reports them. */
export interface TokenCounts {
    /** Uncached input tokens (`usage.input_tokens`). */
    inputTokens: number | null | undefined;
    /** Output tokens, thinking included (`usage.output_tokens`). */
    outputTokens: number | null | undefined;
    /** `usage.cache_read_input_tokens`. Missing counts as 0. */
    cacheReadTokens?: number | null;
    /** `usage.cache_creation_input_tokens`. Missing counts as 0. */
    cacheWriteTokens?: number | null;
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * Token counts come from the provider's own `usage`. When the input or output
 * count is missing we do NOT substitute an estimate from prompt length — an
 * estimate derived from our own guesswork is indistinguishable, downstream,
 * from a measured number, and Phase 2.3's breaker is built on these values.
 *
 * A call that WROTE to the prompt cache is also unpriced: a cache write has
 * two prices (5-minute and 1-hour) and the totals do not say which applied.
 * `claude.ts` sets no `cache_control` today, so that count is 0 on every call;
 * this is the honest answer for the day somebody turns caching on.
 */
export function estimateClaudeCostUSD(model: string | null | undefined, tokens: TokenCounts): CostEstimate {
    const found = lookupTokenPrice(model);
    const cacheRead = tokens.cacheReadTokens ?? 0;
    const cacheWrite = tokens.cacheWriteTokens ?? 0;
    const measured =
        isCount(tokens.inputTokens) && isCount(tokens.outputTokens) && isCount(cacheRead) && isCount(cacheWrite);

    if (!found || !measured || cacheWrite > 0) {
        return {
            estimatedCostUSD: null,
            priced: false,
            pricedAs: found ? found.key : null,
            catalogVersion: PRICE_CATALOG_VERSION,
        };
    }

    const input = tokens.inputTokens as number;
    const output = tokens.outputTokens as number;
    // The long-prompt test is on the whole prompt, and it moves EVERY token of
    // the request to the other rate card. Not a marginal rate.
    const promptTokens = input + cacheRead + cacheWrite;
    const { price } = found;
    const long = price.longPrompt && price.longPromptOverTokens !== undefined && promptTokens > price.longPromptOverTokens;
    const card = long ? price.longPrompt! : price.standard;

    const usd =
        input / 1_000_000 * card.inputPerMillionUSD +
        cacheRead / 1_000_000 * card.cacheReadPerMillionUSD +
        output / 1_000_000 * card.outputPerMillionUSD;

    return {
        // Sub-cent costs are the norm here, so rounding to cents would record
        // almost every call as $0.00 and make the monthly rollup read zero.
        //
        // NINE decimals, and the rounding is only there to remove float noise.
        // The smallest price of one token in the catalog is $0.00000001 (a
        // standard cache read), so nine decimals keeps every token exactly. It
        // was six, which cut up to half a millionth of a dollar from each
        // call, always the same way for the same token counts, and the daily
        // rollup sums these (codex round 7 on the Claude re-cut). Round for
        // display where it is displayed, not here.
        estimatedCostUSD: Math.round(usd * COST_DECIMALS_FACTOR) / COST_DECIMALS_FACTOR,
        priced: true,
        pricedAs: found.key,
        catalogVersion: PRICE_CATALOG_VERSION,
    };
}
