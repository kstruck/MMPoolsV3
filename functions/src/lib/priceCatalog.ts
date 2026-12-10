/**
 * Versioned price catalog for paid providers (PLAN-COST-CONTROLS Phase 1.5).
 *
 * Prices live in CODE, not Firestore, on purpose: a price change is a deploy
 * with review, not a console edit. Every usage event stamps the version that
 * priced it, so a later catalog change cannot silently rewrite the cost history
 * that Phase 7.3's invoice reconciliation is measured against.
 *
 * ⚠️ UNPRICED IS A FIRST-CLASS OUTCOME, NOT AN ERROR. A model this catalog does
 * not know returns `priced: false` and a NULL cost — never 0, never a guess. A
 * guessed number here would flow into the Phase 2.3 spend breaker and either
 * trip it early or, worse, never trip it. The plan's rule for the dashboard is
 * the same rule: "show 'insufficient provider data' rather than inventing a
 * number". Token counts are recorded on every event whether or not the model is
 * priced, so cost can be recomputed later from the events.
 *
 * The provider is Claude since 2026-12-06 (#842). The model is pinned in
 * `claude.ts` (`CLAUDE_MODEL`), so there is no discovery step to produce an id
 * this table has never seen — Phase 3.4's "pin one model" is already true.
 *
 * ⚠️ THE CLAUDE ROWS BELOW HAVE NO NUMBERS YET (re-cut of #820, 2026-12-10).
 * The session that re-cut this could not reach Anthropic's price page (no web
 * access in that environment), and this module's rule forbids writing a number
 * from memory. Until Kevin fills `CLAUDE_PRICES` from the published list price,
 * every Claude event records `priced: false` with real token counts, and the
 * rollup's `unpricedCalls` counter says so. Filling it is a one-row change plus
 * a `PRICE_CATALOG_VERSION` bump.
 */

/**
 * Bump on ANY change to the numbers below. Format: YYYY-MM-DD.N so a same-day
 * correction is still distinguishable in recorded events.
 */
export const PRICE_CATALOG_VERSION = "2026-12-10.1";

export interface TokenPrice {
    /** USD per 1,000,000 input tokens. */
    inputPerMillionUSD: number;
    /** USD per 1,000,000 output tokens (adaptive thinking is billed as output). */
    outputPerMillionUSD: number;
    /** When these numbers were read from the provider's price page. */
    asOf: string;
}

/**
 * Keyed by the model id exactly as `claude.ts` sends it. Keys are matched
 * case-insensitively and by longest prefix on a `-` boundary, so a dated
 * variant (`claude-haiku-5-5-20261201`) prices off its family entry.
 *
 * Empty until verified — see the module header. The test in
 * `priceCatalog.test.ts` drives lookup with an injected table, so the matching
 * rules are guarded whether or not this one has rows.
 */
export const CLAUDE_PRICES: Readonly<Record<string, TokenPrice>> = Object.freeze({});

export interface CostEstimate {
    /** Null when the model is not in the catalog — never a guessed number. */
    estimatedCostUSD: number | null;
    /** False when the model is unknown OR token counts were unavailable. */
    priced: boolean;
    /** The catalog entry actually used, for auditability. */
    pricedAs: string | null;
    catalogVersion: string;
}

/**
 * Longest-prefix match, so a longer family key always beats a shorter one that
 * happens to prefix it. Sorting by descending key length is what makes that
 * hold — a plain `startsWith` scan over object order would let the shorter key
 * win and silently price one model at another's rate.
 */
export function lookupModelPrice(
    model: string | null | undefined,
    table: Readonly<Record<string, TokenPrice>> = CLAUDE_PRICES
): { key: string; price: TokenPrice } | null {
    if (!model) return null;
    const normalized = model.trim().toLowerCase();
    if (!normalized) return null;

    const keys = Object.keys(table).sort((a, b) => b.length - a.length);
    for (const key of keys) {
        // Boundary-safe: `key + "-"`, not a bare startsWith. A bare prefix
        // match would price a non-delimited id as its shorter neighbour — a
        // WRONG number rather than the honest null this module is built to
        // return (codex round 2, finding 4, on #820). Mispricing is worse than
        // not pricing: it feeds the Phase 2.3 breaker as if it were measured.
        const k = key.toLowerCase();
        if (normalized === k || normalized.startsWith(k + "-")) {
            return { key, price: table[key] };
        }
    }
    return null;
}

/**
 * Token counts come from the provider's own `usage` block. When either count is
 * missing we do NOT substitute an estimate from prompt length — an estimate
 * derived from our own guesswork is indistinguishable, downstream, from a
 * measured number, and Phase 2.3's breaker is built on these values.
 */
export function estimateClaudeCostUSD(
    model: string | null | undefined,
    inputTokens: number | null | undefined,
    outputTokens: number | null | undefined,
    table: Readonly<Record<string, TokenPrice>> = CLAUDE_PRICES
): CostEstimate {
    const found = lookupModelPrice(model, table);
    const haveTokens =
        typeof inputTokens === "number" && Number.isFinite(inputTokens) &&
        typeof outputTokens === "number" && Number.isFinite(outputTokens);

    if (!found || !haveTokens) {
        return {
            estimatedCostUSD: null,
            priced: false,
            pricedAs: found ? found.key : null,
            catalogVersion: PRICE_CATALOG_VERSION,
        };
    }

    const usd =
        (inputTokens as number) / 1_000_000 * found.price.inputPerMillionUSD +
        (outputTokens as number) / 1_000_000 * found.price.outputPerMillionUSD;

    return {
        // Sub-cent costs are the norm here, so rounding to cents would record
        // almost every call as $0.00 and make the monthly rollup read zero. Six
        // decimals keeps a single request meaningful.
        estimatedCostUSD: Math.round(usd * 1_000_000) / 1_000_000,
        priced: true,
        pricedAs: found.key,
        catalogVersion: PRICE_CATALOG_VERSION,
    };
}
