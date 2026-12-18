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
/**
 * The player ceiling the server tests a POOL CREDIT against when it redeems.
 * It is not `declaredPoolSize`: the credit path has always read the paid
 * ceiling first and never `settings.maxEntriesTotal`. The two are kept apart
 * so that neither path changes; a screen that offers a redemption calls the
 * one the server calls for that kind (code review round 2).
 */
export function creditPoolSize(data: unknown): number | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const d = data as {
    billing?: { paid?: { maxPlayersAllowed?: number } | null } | null;
    settings?: { maxPlayers?: number } | null;
    maxPlayers?: number;
  };
  return d.billing?.paid?.maxPlayersAllowed ?? d.settings?.maxPlayers ?? d.maxPlayers;
}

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
