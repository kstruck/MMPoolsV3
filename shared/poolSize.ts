/**
 * The player count a pool document declares, or `undefined` when it declares
 * none.
 *
 * Pool types name the cap differently (bracket and playoff:
 * `settings.maxEntriesTotal`; some payloads: top-level `maxPlayers` or
 * `estimatedPlayers`). A cap of -1 or 0 means "unlimited or unset" and counts
 * as no declared size.
 *
 * ONE rule for the server and the screens. The server tests a Pool Credit or a
 * pass against this number when it redeems (`redeemPoolCreditForPool`), so a
 * screen that offers a redemption must test against the same number, not
 * against a calculator value the user can edit (PLAN-INVOICE-CHECKOUT-AMOUNT,
 * code review round 1). Total function: never throws.
 */
export function declaredPoolSize(data: unknown): number | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const d = data as {
    estimatedPlayers?: unknown;
    maxPlayers?: unknown;
    maxEntriesTotal?: unknown;
    settings?: { maxEntriesTotal?: unknown; maxPlayers?: unknown } | null;
  };
  const candidates = [
    d.estimatedPlayers,
    d.maxPlayers,
    d.maxEntriesTotal,
    d.settings?.maxEntriesTotal,
    d.settings?.maxPlayers,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
  }
  return undefined;
}
