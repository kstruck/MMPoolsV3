import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { passCoversPool } from '../shared/schemas/bundle';

/**
 * PLAN-UNLIMITED-PASS-REDEEM. One rule decides whether a pass may activate a
 * pool. The server enforces it and the launch step offers by it, so the launch
 * step never creates a trial pool for a pass the server will refuse.
 */
describe('passCoversPool', () => {
  const any = { poolType: 'ALL' as const, maxPlayersPerPool: 9999 };
  const limited = (n: number) => ({ poolType: 'ALL' as const, maxPlayersPerPool: n });

  it('a pass with no limit covers every pool type and size', () => {
    for (const type of ['SQUARES', 'PROPS', 'BRACKET', 'NFL_PICKEM'] as const) {
      expect(passCoversPool(any, type, undefined)).toBe(true);
      expect(passCoversPool(any, type, 5000)).toBe(true);
    }
  });

  it('a limited pass tests the declared size, and allows a pool with none where joins enforce the limit', () => {
    expect(passCoversPool(limited(50), 'NFL_PICKEM', 50)).toBe(true);
    expect(passCoversPool(limited(50), 'NFL_PICKEM', 51)).toBe(false);
    expect(passCoversPool(limited(50), 'BRACKET', undefined)).toBe(true);
  });

  it('a limited pass never covers Props, and covers Squares only from 100', () => {
    expect(passCoversPool(limited(5000), 'PROPS', 10)).toBe(false);
    expect(passCoversPool(limited(99), 'SQUARES', 10)).toBe(false);
    expect(passCoversPool(limited(100), 'SQUARES', undefined)).toBe(true);
  });

  it('respects the pass pool type, and refuses a pass with no valid limit', () => {
    expect(passCoversPool({ poolType: 'BRACKET', maxPlayersPerPool: 9999 }, 'NFL_PICKEM', 10)).toBe(false);
    expect(passCoversPool({ poolType: 'BRACKET', maxPlayersPerPool: 9999 }, 'BRACKET', 10)).toBe(true);
    expect(passCoversPool(undefined, 'BRACKET', 10)).toBe(false);
    expect(passCoversPool({ poolType: 'ALL', maxPlayersPerPool: 0 }, 'BRACKET', 10)).toBe(false);
  });

  it('the launch step and the server both call it', () => {
    const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');
    // The launch step reaches it through `redeemableEntitlements`, the one rule
    // it now shares with the upgrade invoice (PLAN-INVOICE-CHECKOUT-AMOUNT 3.2).
    expect(read('src/components/billing/redeemableEntitlements.ts')).toMatch(/passCoversPool\(constraints, poolType/);
    expect(read('src/components/wizard/create/LaunchStep.tsx')).toMatch(/redeemableEntitlements\(\s*bundles,\s*\{ poolType,/);
    expect(read('functions/src/entitlements.ts')).toMatch(/passCoversPool\(pass\.productSnapshot/);
  });
});
