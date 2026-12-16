import { potBreakdown, type PotSettings } from "../shared/prizePot";
import { splitPrizes } from "../shared/prizeSplit";
import { payoutsSchema } from "../shared/schemas/common";

/**
 * Who wins money in a bracket pool, and how much (PLAN-BRACKET-PAID-PAYOUTS).
 *
 * Only PAID entries fund the pot and only PAID entries win from it (Kevin,
 * 2026-12-16). Standings are a separate question: an unpaid entry keeps its
 * rank and can still be champion. NFL season pools follow a different signed
 * rule, where every entry counts, so do not reuse this for them.
 */

export interface PayoutEntry {
  id: string;
  rank?: number;
  paidStatus?: string;
  amountWon?: number;
  isWinner?: boolean;
}

export interface BracketPayoutSettings {
  entryFee?: number;
  payouts?: unknown;
  charity?: PotSettings["charity"];
}

export type PayoutSkipReason = "ALREADY_AWARDED" | "PAID_ENTRY_NOT_RANKED" | "INVALID_PAYOUT_SETTINGS";

export type BracketPayoutPlan =
  /** Nothing to award: a free pool, nobody paid, or no prize places. */
  | { kind: "none" }
  /** An award here could be wrong, so none is made. A person must look. */
  | { kind: "skipped"; reason: PayoutSkipReason; detail?: string }
  /** `pot` is after charity. `remainder` is the part nobody can be given; it is never added to a prize. */
  | { kind: "awards"; pot: number; remainder: number; awards: Array<{ id: string; amount: number }> };

const isRank = (rank: unknown): rank is number => Number.isInteger(rank) && (rank as number) > 0;

export function planBracketPayouts(
  settings: BracketPayoutSettings,
  entries: ReadonlyArray<PayoutEntry>,
): BracketPayoutPlan {
  const paid = entries.filter((e) => e.paidStatus === "PAID");
  const pot = potBreakdown({ entryFee: settings.entryFee, charity: settings.charity }, paid.length)?.net;
  if (pot === undefined) return { kind: "none" };

  // New awards beside old ones would leave two winners for one prize.
  if (entries.some((e) => e.isWinner === true || (e.amountWon ?? 0) > 0)) {
    return { kind: "skipped", reason: "ALREADY_AWARDED" };
  }

  // Stored settings can predate the schema, so they are checked again here.
  const payouts = payoutsSchema.safeParse(settings.payouts ?? {});
  if (!payouts.success) {
    return { kind: "skipped", reason: "INVALID_PAYOUT_SETTINGS", detail: payouts.error.issues[0]?.message };
  }
  const { places } = payouts.data;
  if (places.length === 0) return { kind: "none" };

  // Checked before re-ranking, which would turn a bad rank into a good one.
  if (!paid.every((e) => isRank(e.rank))) return { kind: "skipped", reason: "PAID_ENTRY_NOT_RANKED" };

  // Places among the paid entries only: ties stay ties, and the gaps left by
  // unpaid entries close.
  const paidRanks = paid.map((e) => e.rank as number).sort((a, b) => a - b);
  const ranked = paid.map((e) => ({ id: e.id, rank: paidRanks.indexOf(e.rank as number) + 1 }));

  try {
    const { awards, remainder } = splitPrizes({ places, pot, ranked });
    return {
      kind: "awards",
      pot,
      remainder,
      awards: Object.entries(awards)
        .filter(([, amount]) => amount > 0)
        .map(([id, amount]) => ({ id, amount })),
    };
  } catch (err) {
    return { kind: "skipped", reason: "INVALID_PAYOUT_SETTINGS", detail: (err as Error).message };
  }
}
