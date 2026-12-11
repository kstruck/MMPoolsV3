import { describe, it, expect } from 'vitest';
import {
  estimateClaudeCostUSD,
  lookupTokenPrice,
  PRICE_CATALOG_VERSION,
  CLAUDE_PRICES,
  type TokenPrice,
} from '../lib/priceCatalog';
import { CLAUDE_MODEL } from '../claude';

/**
 * PLAN-COST-CONTROLS Phase 1.5 — the price catalog.
 *
 * What this file pins:
 *
 * 1. UNPRICED IS NULL, NEVER ZERO. An unknown model or a missing token count
 *    returns a null cost. A 0 would be read downstream as "this call was free"
 *    and would sum into a rollup that looks like a small bill.
 * 2. THE LIVE MODEL HAS A PRICE. `claude.ts` asks for one fixed model id. If
 *    that id changes and nobody adds a row here, every call goes unpriced and
 *    the spend breaker of Phase 2.3 sees nothing. That is a build failure, not
 *    a surprise on the first invoice.
 * 3. THE LONG-PROMPT RATE CARD moves the WHOLE request, output included, and
 *    the prompt length counts cache tokens.
 * 4. AN ID PRICES AS A ROW ONLY WHEN IT IS THE ROW, or the row plus a dated
 *    snapshot suffix. Any other longer id is unpriced. Proved with a table of
 *    its own, because the live table has one row.
 */

describe('priceCatalog — the live model', () => {
  it('has a row for the model claude.ts asks for', () => {
    expect(lookupTokenPrice(CLAUDE_MODEL)?.key).toBe(CLAUDE_MODEL);
    expect(estimateClaudeCostUSD(CLAUDE_MODEL, { inputTokens: 1, outputTokens: 1 }).priced).toBe(true);
  });

  it('prices a short prompt on the standard card', () => {
    // 50,000 in at $0.10/M = $0.005; 10,000 out at $0.50/M = $0.005.
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 50_000, outputTokens: 10_000 });
    expect(r.priced).toBe(true);
    expect(r.estimatedCostUSD).toBeCloseTo(0.01, 6);
    expect(r.pricedAs).toBe('claude-haiku-5-5');
    expect(r.catalogVersion).toBe(PRICE_CATALOG_VERSION);
  });

  it('keeps sub-cent costs: a small request is not rounded to $0.00', () => {
    // 2,000 in + 300 out = $0.0002 + $0.00015. Cents would make this 0.
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 2_000, outputTokens: 300 });
    expect(r.estimatedCostUSD).toBeCloseTo(0.00035, 6);
    expect(r.estimatedCostUSD).toBeGreaterThan(0);
  });

  it('one token is not rounded away, and the same call summed 1000 times is exact', () => {
    // 1 uncached input token is $0.0000001. Six decimals made it 0.
    expect(estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 1, outputTokens: 0 }).estimatedCostUSD).toBe(0.0000001);
    // 1 cache-read token is $0.00000001, the smallest price in the catalog.
    expect(estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1 }).estimatedCostUSD).toBe(0.00000001);
    // 1,234 in + 567 out = $0.0001234 + $0.0002835 = $0.0004069 a call.
    const one = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 1_234, outputTokens: 567 }).estimatedCostUSD!;
    expect(one).toBe(0.0004069);
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += one;
    expect(sum).toBeCloseTo(0.4069, 9);
  });

  it('a prompt of exactly 100,000 tokens is still on the standard card', () => {
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 100_000, outputTokens: 0 });
    expect(r.estimatedCostUSD).toBeCloseTo(0.01, 6);
  });

  it('a prompt over 100,000 tokens moves the WHOLE request to the long-prompt card', () => {
    // 100,001 in at $0.50/M, and the 10,000 out at $2.50/M, not $0.50/M.
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 100_001, outputTokens: 10_000 });
    // 0.0500005 + 0.025 = 0.0750005: the last token is not rounded away.
    expect(r.estimatedCostUSD).toBe(0.0750005);
    // Five times the standard card. A marginal reading would be far below it.
    const standard = 100_001 / 1e6 * 0.1 + 10_000 / 1e6 * 0.5;
    expect(r.estimatedCostUSD! / standard).toBeCloseTo(5, 3);
  });

  it('cache reads count toward the prompt length, and are priced at the cache-read rate', () => {
    // 60,000 uncached + 50,000 cache read = 110,000: over the threshold.
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 60_000, outputTokens: 0, cacheReadTokens: 50_000 });
    expect(r.estimatedCostUSD).toBeCloseTo(0.0325, 6);
    // Below the threshold: the standard cache-read rate.
    const small = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 1_000, outputTokens: 0, cacheReadTokens: 10_000 });
    expect(small.estimatedCostUSD).toBeCloseTo(0.0002, 6);
  });

  it('a call that wrote to the cache is UNPRICED: the totals do not say which write price applied', () => {
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: 1_000, outputTokens: 100, cacheWriteTokens: 5_000 });
    expect(r.priced).toBe(false);
    expect(r.estimatedCostUSD).toBeNull();
    expect(r.pricedAs).toBe('claude-haiku-5-5');
  });
});

describe('priceCatalog — unpriced is null, never 0', () => {
  it('returns a NULL cost for an unknown model', () => {
    const r = estimateClaudeCostUSD('claude-unreleased-9', { inputTokens: 1000, outputTokens: 1000 });
    expect(r.priced).toBe(false);
    expect(r.estimatedCostUSD).toBeNull();
    expect(r.pricedAs).toBeNull();
    expect(r.catalogVersion).toBe(PRICE_CATALOG_VERSION);
  });

  it.each([
    [null, 100],
    [100, null],
    [undefined, 100],
    [Number.NaN, 100],
    [100, Number.POSITIVE_INFINITY],
    [-1, 100],
  ])('returns a NULL cost when a token count is missing or not a count (%s, %s)', (i, o) => {
    const r = estimateClaudeCostUSD('claude-haiku-5-5', { inputTokens: i as number | null, outputTokens: o as number | null });
    expect(r.priced).toBe(false);
    expect(r.estimatedCostUSD).toBeNull();
    // The model WAS found. Recording that separates "we know the price but
    // have no tokens" from "we have never heard of this model".
    expect(r.pricedAs).toBe('claude-haiku-5-5');
  });

  it('handles null, empty and undefined model ids', () => {
    expect(lookupTokenPrice(null)).toBeNull();
    expect(lookupTokenPrice('   ')).toBeNull();
    expect(estimateClaudeCostUSD(undefined, { inputTokens: 1, outputTokens: 1 }).priced).toBe(false);
  });
});

describe('priceCatalog — the catalog is well-formed', () => {
  it('every price is a positive finite number, with a date', () => {
    for (const [key, price] of Object.entries(CLAUDE_PRICES)) {
      const cards = [price.standard, ...(price.longPrompt ? [price.longPrompt] : [])];
      for (const card of cards) {
        for (const value of [card.inputPerMillionUSD, card.outputPerMillionUSD, card.cacheReadPerMillionUSD]) {
          expect(Number.isFinite(value) && value > 0, `${key}: bad price ${value}`).toBe(true);
        }
      }
      expect(price.asOf, `${key}: missing asOf`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // A long-prompt card and its threshold come as a pair.
      expect(price.longPrompt === undefined, `${key}: longPrompt without a threshold, or the reverse`)
        .toBe(price.longPromptOverTokens === undefined);
    }
  });

  it('the version is a date and a counter', () => {
    expect(PRICE_CATALOG_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });
});

describe('priceCatalog — model id matching', () => {
  const card = (usd: number) => ({ inputPerMillionUSD: usd, outputPerMillionUSD: usd, cacheReadPerMillionUSD: usd });
  const TABLE: Record<string, TokenPrice> = {
    'model-a': { standard: card(1), asOf: '2026-01-01' },
    'model-a-lite': { standard: card(2), asOf: '2026-01-01' },
    // A row whose own key ends in eight digits.
    'model-b-20260101': { standard: card(3), asOf: '2026-01-01' },
    'model-b': { standard: card(4), asOf: '2026-01-01' },
  };

  it('an id that IS a row prices as that row, the longer variant included', () => {
    expect(lookupTokenPrice('model-a', TABLE)?.key).toBe('model-a');
    expect(lookupTokenPrice('model-a-lite', TABLE)?.key).toBe('model-a-lite');
  });

  it('a dated snapshot prices as its row', () => {
    expect(lookupTokenPrice('model-a-20261001', TABLE)?.key).toBe('model-a');
    expect(lookupTokenPrice('model-a-lite-20261001', TABLE)?.key).toBe('model-a-lite');
  });

  it('a row whose own key is dated wins over the family row', () => {
    expect(lookupTokenPrice('model-b-20260101', TABLE)?.price.standard.inputPerMillionUSD).toBe(3);
    expect(lookupTokenPrice('model-b-20260202', TABLE)?.price.standard.inputPerMillionUSD).toBe(4);
  });

  it.each([
    'model-a-preview',          // a variant nobody priced
    'model-a-001',              // digits, but not a date suffix
    'model-a-lite-preview-02',
    'model-a-2026100',          // seven digits
    'model-a-202610011',        // nine digits
    'model-a-20261001-beta',    // a date, then more
    'model-alite',              // a longer word, not a variant
    'model',                    // shorter than every key
  ])('an id that is not a row and not a dated snapshot is UNPRICED: %s', (id) => {
    // A prefix match priced each of these as "model-a": a wrong number,
    // where null is the honest one (codex r6).
    expect(lookupTokenPrice(id, TABLE)).toBeNull();
  });

  it('the live table: a longer id is unpriced, and is counted as unpriced', () => {
    for (const id of ['claude-haiku-5-50', 'claude-haiku-5-5-preview', 'claude-haiku-5']) {
      expect(lookupTokenPrice(id), id).toBeNull();
      const r = estimateClaudeCostUSD(id, { inputTokens: 1000, outputTokens: 1000 });
      expect(r.priced, id).toBe(false);
      expect(r.estimatedCostUSD, id).toBeNull();
    }
  });

  it('is case-insensitive and ignores outer spaces', () => {
    expect(lookupTokenPrice('  Claude-Haiku-5-5 ')?.key).toBe('claude-haiku-5-5');
  });

  it('a dated variant of the live id prices as its family row', () => {
    expect(lookupTokenPrice('claude-haiku-5-5-20261001')?.key).toBe('claude-haiku-5-5');
  });
});
