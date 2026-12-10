import { describe, it, expect } from 'vitest';
import {
    CLAUDE_PRICES,
    PRICE_CATALOG_VERSION,
    estimateClaudeCostUSD,
    lookupModelPrice,
    type TokenPrice,
} from '../lib/priceCatalog';
import { CLAUDE_MODEL } from '../claude';

/**
 * PLAN-COST-CONTROLS Phase 1.5 — the price catalog (Claude since #842).
 *
 * The matching rules are driven through an injected table so they stay guarded
 * whether or not `CLAUDE_PRICES` has rows. The table below is written in the
 * order a naive first-match scan gets WRONG (family before its longer
 * variant), so the longest-prefix sort is what makes the test pass.
 */
const T: Record<string, TokenPrice> = {
    'claude-test': { inputPerMillionUSD: 2, outputPerMillionUSD: 10, asOf: 'test' },
    'claude-test-mini': { inputPerMillionUSD: 1, outputPerMillionUSD: 5, asOf: 'test' },
};

describe('lookupModelPrice', () => {
    it('matches exactly and case-insensitively', () => {
        expect(lookupModelPrice('claude-test', T)?.key).toBe('claude-test');
        expect(lookupModelPrice('  CLAUDE-TEST ', T)?.key).toBe('claude-test');
    });

    it('prefers the longest prefix regardless of declaration order', () => {
        expect(lookupModelPrice('claude-test-mini-20261201', T)?.key).toBe('claude-test-mini');
        expect(lookupModelPrice('claude-test-20261201', T)?.key).toBe('claude-test');
    });

    it('only matches on a "-" boundary — never a non-delimited neighbour', () => {
        expect(lookupModelPrice('claude-testmini', T)).toBeNull();
    });

    it('returns null for an empty or missing model', () => {
        expect(lookupModelPrice(null, T)).toBeNull();
        expect(lookupModelPrice('', T)).toBeNull();
        expect(lookupModelPrice('   ', T)).toBeNull();
    });
});

describe('estimateClaudeCostUSD', () => {
    it('prices measured tokens per million, to six decimals', () => {
        const est = estimateClaudeCostUSD('claude-test-mini', 1234, 567, T);
        expect(est.priced).toBe(true);
        expect(est.pricedAs).toBe('claude-test-mini');
        expect(est.estimatedCostUSD).toBe(Math.round((1234 / 1e6 * 1 + 567 / 1e6 * 5) * 1e6) / 1e6);
        expect(est.catalogVersion).toBe(PRICE_CATALOG_VERSION);
    });

    it('an unknown model is unpriced with a NULL cost — never 0, never a guess', () => {
        const est = estimateClaudeCostUSD('claude-nope', 100, 100, T);
        expect(est).toMatchObject({ estimatedCostUSD: null, priced: false, pricedAs: null });
    });

    it('missing token counts are unpriced even for a known model', () => {
        expect(estimateClaudeCostUSD('claude-test', null, 100, T)).toMatchObject({ estimatedCostUSD: null, priced: false, pricedAs: 'claude-test' });
        expect(estimateClaudeCostUSD('claude-test', 100, Number.NaN, T).priced).toBe(false);
    });
});

describe('the real catalog', () => {
    it('stamps a dated version', () => {
        expect(PRICE_CATALOG_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    });

    it('every row is a positive, dated price', () => {
        for (const [key, p] of Object.entries(CLAUDE_PRICES)) {
            expect(p.inputPerMillionUSD, key).toBeGreaterThan(0);
            expect(p.outputPerMillionUSD, key).toBeGreaterThan(0);
            expect(p.asOf, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
    });

    it('the pinned model is either priced by a row or honestly unpriced — never 0', () => {
        // Until Kevin fills the row from Anthropic's published price, the
        // pinned model must come back unpriced; once filled, it must price.
        const est = estimateClaudeCostUSD(CLAUDE_MODEL, 1000, 1000);
        if (lookupModelPrice(CLAUDE_MODEL)) expect(est.estimatedCostUSD).toBeGreaterThan(0);
        else expect(est).toMatchObject({ estimatedCostUSD: null, priced: false });
    });
});
