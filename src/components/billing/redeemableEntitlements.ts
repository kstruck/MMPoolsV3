import type { PoolType } from '@shared/poolTypes';
import { creditSatisfiesPool, isPassLive, passCoversPool, type BundleDoc, type BundlePoolType } from '@shared/schemas';

/**
 * A Pool Credit bundle or an Unlimited Pass that the user owns and that fits
 * one pool. `kind` tells the two apart; both are redeemed with
 * `dbService.redeemPoolCredit({ poolId, bundleId })`.
 */
export interface RedeemableEntitlement {
  bundleId: string;
  kind: 'CREDIT_BUNDLE' | 'UNLIMITED_PASS';
  label: string;
}

/**
 * Which of the user's bundles can activate a pool of this type and size.
 *
 * ONE rule for every screen that offers a redemption. The launch step and the
 * upgrade invoice each had their own: the invoice read old fields on the user
 * document and knew nothing of `bundles/`, so the same commissioner could
 * redeem in the wizard and not on the upgrade page
 * (PLAN-INVOICE-CHECKOUT-AMOUNT 1b).
 *
 * It uses the tests the server enforces (`creditSatisfiesPool`,
 * `passCoversPool`, `isPassLive`), so it does not offer what the server will
 * refuse. Known limit: it reads the bundle's product snapshot, and the server
 * reads each credit's own constraints. They are the same for every bundle a
 * purchase or an admin grant makes. The server stays the judge either way.
 *
 * Pure: `now` is passed in.
 */
export function redeemableEntitlements(
  bundles: ReadonlyArray<Record<string, unknown>>,
  poolType: PoolType,
  estimatedPlayers: number | undefined,
  now: number,
): RedeemableEntitlement[] {
  const matches: RedeemableEntitlement[] = [];
  for (const raw of bundles) {
    const b = raw as {
      id?: unknown;
      productKind?: unknown;
      status?: BundleDoc['status'];
      termEndsAt?: number;
      creditsTotal?: unknown;
      creditsUsed?: unknown;
      productSnapshot?: { poolType?: BundlePoolType; maxPlayersPerPool?: number; name?: string };
    };
    const snapshot = b.productSnapshot ?? {};
    const constraints = {
      poolType: snapshot.poolType,
      maxPlayersPerPool: snapshot.maxPlayersPerPool,
    };
    // Same size test the server enforces: pool player count within the
    // entitlement's ceiling, and pool type matches (or 'ALL').
    if (!creditSatisfiesPool(constraints, poolType, estimatedPlayers)) continue;

    if (b.productKind === 'UNLIMITED_PASS') {
      // `passCoversPool` is the server's own rule (a limited pass is not
      // for a Props pool, nor a Squares pool under 100). Offering a pass
      // that fails it would create the trial pool and then show an error.
      if (
        passCoversPool(constraints, poolType, estimatedPlayers) &&
        b.status !== undefined &&
        isPassLive({ productKind: 'UNLIMITED_PASS', status: b.status, termEndsAt: b.termEndsAt }, now)
      ) {
        matches.push({
          bundleId: String(b.id),
          kind: 'UNLIMITED_PASS',
          label: snapshot.name ? `Unlimited Pass — ${snapshot.name}` : 'Unlimited Pass',
        });
      }
    } else if (b.productKind === 'CREDIT_BUNDLE') {
      const total = Number(b.creditsTotal ?? 0);
      const used = Number(b.creditsUsed ?? 0);
      if (b.status === 'active' && used < total) {
        matches.push({
          bundleId: String(b.id),
          kind: 'CREDIT_BUNDLE',
          label: snapshot.name
            ? `Pool Credit — ${snapshot.name} (${total - used} left)`
            : `Pool Credit (${total - used} left)`,
        });
      }
    }
  }
  return matches;
}
