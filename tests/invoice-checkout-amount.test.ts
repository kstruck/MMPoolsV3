import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { redeemableEntitlements, redeemTargetOf } from '../src/components/billing/redeemableEntitlements';
import { creditPoolSize, declaredPoolSize } from '../shared/poolSize';
import type { PoolType } from '../shared/poolTypes';

/**
 * PLAN-INVOICE-CHECKOUT-AMOUNT. The invoice shows the amount that checkout
 * charges. The server half is proved against the emulator in
 * `functions/src/__tests__/emulator/checkoutShownAmount.emulator.test.ts`.
 */
const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');
/** Code only: a comment may name what was removed. */
const code = (p: string) =>
  read(p)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

/** A pool whose credit size and pass size are the same number. */
const at = (poolType: PoolType, n: number) => ({ poolType, creditSize: n, passSize: n });

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

const creditBundle = (over: Record<string, unknown> = {}) => ({
  id: 'cb', productKind: 'CREDIT_BUNDLE', status: 'active', creditsTotal: 3, creditsUsed: 1,
  productSnapshot: { name: 'Three Pack', poolType: 'ALL', maxPlayersPerPool: 9999 },
  ...over,
});
const pass = (over: Record<string, unknown> = {}) => ({
  id: 'ps', productKind: 'UNLIMITED_PASS', status: 'active', termEndsAt: NOW + DAY,
  productSnapshot: { name: 'Season', poolType: 'ALL', maxPlayersPerPool: 9999 },
  ...over,
});

describe('redeemableEntitlements — one rule for the wizard and the upgrade invoice', () => {
  it('offers a bundle with credits left and a live pass, with the labels the screens print', () => {
    expect(redeemableEntitlements([creditBundle(), pass()], at('NFL_PICKEM', 40), NOW)).toEqual([
      { bundleId: 'cb', kind: 'CREDIT_BUNDLE', label: 'Pool Credit — Three Pack (2 left)' },
      { bundleId: 'ps', kind: 'UNLIMITED_PASS', label: 'Unlimited Pass — Season' },
    ]);
  });

  it('does not offer a used-up, revoked or exhausted bundle', () => {
    expect(redeemableEntitlements([creditBundle({ creditsUsed: 3 })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
    expect(redeemableEntitlements([creditBundle({ status: 'revoked' })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
    expect(redeemableEntitlements([creditBundle({ status: 'exhausted' })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
  });

  it('does not offer an expired or revoked pass', () => {
    expect(redeemableEntitlements([pass({ termEndsAt: NOW - 1 })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
    expect(redeemableEntitlements([pass({ status: 'revoked' })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
  });

  it('respects pool type and size, for a credit and for a pass', () => {
    const bracketOnly = { name: 'B', poolType: 'BRACKET', maxPlayersPerPool: 9999 };
    const small = { name: 'S', poolType: 'ALL', maxPlayersPerPool: 25 };
    for (const make of [creditBundle, pass]) {
      expect(redeemableEntitlements([make({ productSnapshot: bracketOnly })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
      expect(redeemableEntitlements([make({ productSnapshot: bracketOnly })], at('BRACKET', 40), NOW)).toHaveLength(1);
      expect(redeemableEntitlements([make({ productSnapshot: small })], at('NFL_PICKEM', 40), NOW)).toEqual([]);
      expect(redeemableEntitlements([make({ productSnapshot: small })], at('NFL_PICKEM', 25), NOW)).toHaveLength(1);
    }
  });

  it('a pass with a player limit is not offered for Props, nor for Squares under 100', () => {
    const limited = (n: number) => pass({ productSnapshot: { name: 'L', poolType: 'ALL', maxPlayersPerPool: n } });
    expect(redeemableEntitlements([limited(5000)], at('PROPS', 10), NOW)).toEqual([]);
    expect(redeemableEntitlements([limited(50)], at('SQUARES', 10), NOW)).toEqual([]);
    expect(redeemableEntitlements([limited(100)], at('SQUARES', 100), NOW)).toHaveLength(1);
  });

  it('ignores a document it does not know', () => {
    expect(redeemableEntitlements([{ id: 'x' }, { id: 'y', productKind: 'OTHER', status: 'active' }], at('BRACKET', 20), NOW)).toEqual([]);
  });
});

describe('the invoice card works out no amount of its own', () => {
  const card = code('src/components/billing/BillingInvoiceCard.tsx');

  it('reads none of the old-style entitlement fields', () => {
    expect(card).not.toMatch(/freePoolsAvailable|poolCredits|activeBundleType|bundleExpiresAt/);
    expect(card).not.toMatch(/usedCredit|customCreditId|useCredit|hasUnlimitedPass/);
    expect(card).not.toContain('Apply Reusable Pool Credit');
    expect(code('src/components/billing/checkoutButtonState.ts')).not.toMatch(/useCredit|hasUnlimitedPass/);
  });

  it('takes no earlier payment off the total', () => {
    // `pricePaid` is still a prop, for the analytics event only (#899: a
    // checkout counts as an initial purchase when nothing was paid before).
    // It appears in the props and in that one call, and in no arithmetic.
    const uses = card.split('\n').filter((l) => /pricePaid/.test(l)).map((l) => l.trim());
    expect(uses).toEqual([
      'pricePaid?: number;',
      'pricePaid = 0,',
      'hostingCheckout(response.sessionUrl, pricePaid === 0 ? total : undefined);',
    ]);
  });

  it('prints the quote\'s own subtotal, discount and total', () => {
    expect(card).toMatch(/const subtotal = quote\?\.subtotal \?\? 0;/);
    expect(card).toMatch(/const discount = quote\?\.discount \?\? 0;/);
    expect(card).toMatch(/const total = quote\?\.total \?\? 0;/);
    // The only assignments to those three names.
    expect(card.match(/const (subtotal|discount|total) =/g)).toHaveLength(3);
  });

  it('prices a picked pool as the type checkout uses, not the calculator\'s format button', () => {
    expect(code('src/components/PricingPage.tsx')).toMatch(
      /poolId=\{selectedPoolId \|\| undefined\}[\s\S]{0,400}poolType=\{checkoutPricingType\(/,
    );
  });
});

describe('both hosting checkouts name the amount on screen', () => {
  it('the invoice card sends its total, and reloads the price when the server says it changed', () => {
    const card = code('src/components/billing/BillingInvoiceCard.tsx');
    expect(card).toMatch(/expectedTotal: total,/);
    expect(card).toMatch(/details\?\.reason === 'price-changed'\) retryQuote\(\)/);
  });

  it('the launch step sends the quote total, reloads the price, and keeps the pool it created', () => {
    const launch = code('src/components/wizard/create/LaunchStep.tsx');
    expect(launch).toMatch(/expectedTotal: quote\?\.total,/);
    expect(launch).toMatch(/reason === 'price-changed'\) \{\s*setQuoteReloadKey\(/);
    // A second click reuses the pool: the id is set once and never cleared.
    expect(launch).toMatch(/if \(createdPoolId\) return createdPoolId;/);
    expect(launch.match(/setCreatedPoolId\(/g)).toHaveLength(1);
  });

  it('no screen sends the old credit flags', () => {
    for (const f of [
      'src/components/billing/BillingInvoiceCard.tsx',
      'src/components/wizard/create/LaunchStep.tsx',
      'src/components/billing/AddonUpgradeButton.tsx',
      'src/components/PricingPage.tsx',
    ]) {
      expect(code(f)).not.toMatch(/usedCredit|customCreditId/);
    }
  });
});

describe('the redeem row on the upgrade invoice', () => {
  const card = code('src/components/billing/BillingInvoiceCard.tsx');

  it('uses the shared rule and the entitlement transaction', () => {
    expect(card).toMatch(/redeemableEntitlements\(/);
    expect(card).toMatch(/dbService\.redeemPoolCredit\(\{ poolId, bundleId: ent\.bundleId \}\)/);
    expect(code('src/components/wizard/create/LaunchStep.tsx')).toMatch(/redeemableEntitlements\(\s*bundles,\s*\{ poolType,/);
  });

  // codex code round 1: on the pricing page `estimatedPlayers` is a calculator
  // value. The server redeems against the stored pool.
  it('tests a redemption against the STORED pool size, the number the server uses', () => {
    expect(card).toMatch(/= redeemTargetOf\(poolDoc\);/);
    expect(card).toMatch(/\{ poolType: storedType, creditSize: storedCreditSize, passSize: storedPassSize \}/);
    expect(code('src/components/PricingPage.tsx')).toMatch(/poolDoc=\{selectedPoolData\}/);
    expect(code('functions/src/poolOps.ts')).toMatch(
      /export function estimatedPlayersFromPayload\([^)]*\): number \| undefined \{\s*return declaredPoolSize\(data\);/,
    );
  });

  // codex code round 2. The server tests a credit and a pass against
  // DIFFERENT numbers, and against the stored type.
  it('reads a stored pool the way the server does: raw type, two sizes', () => {
    const pool = { type: 'BRACKET', billing: { paid: { maxPlayersAllowed: 30 } }, settings: { maxEntriesTotal: 100, maxPlayers: 60 }, maxPlayers: 70 };
    // The pass size is the first declared number: top-level `maxPlayers` comes
    // before `settings.maxEntriesTotal` (`declaredPoolSize`).
    expect(redeemTargetOf(pool)).toEqual({ poolType: 'BRACKET', creditSize: 30, passSize: 70 });
    expect(creditPoolSize({ settings: { maxPlayers: 60 }, maxPlayers: 70 })).toBe(60);
    expect(creditPoolSize({ maxPlayers: 70 })).toBe(70);
    expect(creditPoolSize({ settings: { maxEntriesTotal: 100 } })).toBeUndefined();
    expect(redeemTargetOf(null)).toEqual({ poolType: undefined, creditSize: undefined, passSize: undefined });
    expect(code('functions/src/entitlements.ts')).toMatch(/const poolMaxPlayers = creditPoolSize\(pool\);/);
  });

  it('a pool that declares only maxEntriesTotal: a small credit is offered, a small pass is not', () => {
    const target = redeemTargetOf({ type: 'BRACKET', settings: { maxEntriesTotal: 100 } });
    const small = { name: 'S', poolType: 'ALL', maxPlayersPerPool: 50 };
    expect(redeemableEntitlements([creditBundle({ productSnapshot: small })], target, NOW)).toHaveLength(1);
    expect(redeemableEntitlements([pass({ productSnapshot: small })], target, NOW)).toEqual([]);
  });

  // codex code round 3: for a type it does not know, the server refuses a
  // pass and makes no constraint test on a credit.
  it('a legacy stored type (`playoff`): no pass; any credit with one left, as on the server', () => {
    const target = redeemTargetOf({ type: 'playoff', maxPlayers: 500 });
    expect(target.poolType).toBeUndefined();
    expect(redeemableEntitlements([pass()], target, NOW)).toEqual([]);
    expect(redeemableEntitlements([creditBundle()], target, NOW)).toHaveLength(1);
    const typedAndSmall = { name: 'P', poolType: 'BRACKET', maxPlayersPerPool: 25 };
    expect(redeemableEntitlements([creditBundle({ productSnapshot: typedAndSmall })], target, NOW)).toHaveLength(1);
    expect(redeemableEntitlements([creditBundle({ creditsUsed: 3 })], target, NOW)).toEqual([]);
    expect(code('functions/src/entitlements.ts')).toMatch(
      /if \(poolType && !creditSatisfiesPool\(constraints, poolType, poolMaxPlayers\)\) continue;/,
    );
  });

  it('declaredPoolSize reads the first positive number a pool declares', () => {
    expect(declaredPoolSize({ estimatedPlayers: 40, settings: { maxEntriesTotal: 80 } })).toBe(40);
    expect(declaredPoolSize({ settings: { maxEntriesTotal: 80 } })).toBe(80);
    expect(declaredPoolSize({ maxPlayers: 25 })).toBe(25);
    expect(declaredPoolSize({ settings: { maxPlayers: 12 } })).toBe(12);
    for (const none of [{ settings: { maxEntriesTotal: -1 } }, { estimatedPlayers: 0 }, { estimatedPlayers: '40' }, {}, null, undefined, 'x']) {
      expect(declaredPoolSize(none)).toBeUndefined();
    }
  });

  it('is shown only for a real pool, never in the wizard mount', () => {
    expect(card).toMatch(/\{!isWizard && poolId && redeemables\.length > 0 && \(/);
  });

  it('goes to the pool only after the server redeemed; a refusal shows the message and stays', () => {
    const handler = card.slice(card.indexOf('const handleRedeem'), card.indexOf('return (', card.indexOf('const handleRedeem')));
    const redeemAt = handler.indexOf('await dbService.redeemPoolCredit');
    const goAt = handler.indexOf('window.location.href');
    const catchAt = handler.indexOf('} catch');
    expect(redeemAt).toBeGreaterThan(-1);
    expect(goAt).toBeGreaterThan(redeemAt);
    expect(catchAt).toBeGreaterThan(goAt);
    expect(handler.slice(catchAt)).toMatch(/setRedeemError\(/);
    expect(handler.slice(catchAt)).not.toMatch(/window\.location/);
  });
});
