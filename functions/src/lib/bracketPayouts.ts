import { potBreakdown, type PotSettings } from "../shared/prizePot";
import { splitPrizes } from "../shared/prizeSplit";
import { payoutsSchema } from "../shared/schemas/common";
import type { PayoutRecord } from "../shared/payoutRecords";
import type { Tournament } from "../types";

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
  ownerUid?: string;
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

export type PayoutSkipReason = "PAID_ENTRY_NOT_RANKED" | "INVALID_PAYOUT_SETTINGS";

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

/**
 * Is every result in? `tournament.isFinalized` cannot answer this: only test and
 * simulator code sets it to true. First Four games (round 0) carry no points.
 */
export function isTournamentFinished(tournament: Pick<Tournament, "games">): boolean {
  const games = Object.values(tournament.games ?? {}).filter((g) => g.round >= 1);
  const lastRound = Math.max(0, ...games.map((g) => g.round));
  return games.filter((g) => g.round === lastRound).length === 1
    && games.every((g) => g.status === "FINAL" && !!g.winnerTeamId);
}

export const hasSavedAward = (e: PayoutEntry): boolean => e.isWinner === true || (e.amountWon ?? 0) !== 0;

export interface AwardChange {
  id: string;
  from: number;
  to: number;
}

/** A person whose Payout Records do not agree with the awards this pool should have. */
export interface LedgerConflict {
  uid: string;
  recorded: number;
  intended: number;
  /** The size of the live adjustments, without sign. Nothing says what they were for, so a person must look. */
  adjustment: number;
}

/**
 * Compare the awards a pool should have with the ones it has, and with what the
 * payout ledger says was won (PLAN-BRACKET-AWARD-CORRECTIONS §4.1). A conflict
 * means the pool must not be touched until a person corrects the ledger (D2).
 */
export function reconcileBracketAwards(
  intended: ReadonlyArray<{ id: string; amount: number }>,
  entries: ReadonlyArray<PayoutEntry>,
  ledger: ReadonlyArray<Pick<PayoutRecord, "uid" | "amount" | "kind" | "supersededBy">>,
): { changes: AwardChange[]; conflicts: LedgerConflict[] } {
  const amountOf = new Map(intended.map((a) => [a.id, a.amount]));
  const changes = entries
    .map((e) => ({ id: e.id, from: e.amountWon ?? 0, to: amountOf.get(e.id) ?? 0, entry: e }))
    .filter((c) => c.from !== c.to || hasSavedAward(c.entry) !== c.to > 0)
    .map(({ id, from, to }) => ({ id, from, to }));

  // Per person, not per entry: some records carry no entry id.
  const people = new Map<string, LedgerConflict & { hasPlace: boolean }>();
  for (const r of ledger) {
    if (r.supersededBy || r.kind === "BONUS") continue;
    const p = people.get(r.uid) ?? { uid: r.uid, recorded: 0, intended: 0, adjustment: 0, hasPlace: false };
    people.set(r.uid, p);
    if (r.kind === "PLACE") {
      p.recorded += r.amount;
      p.hasPlace = true;
    } else if (r.amount !== 0) {
      // Each one counts, so that +20 and -20 do not cancel out.
      p.adjustment += Math.abs(r.amount);
    }
  }
  for (const e of entries) {
    const p = e.ownerUid ? people.get(e.ownerUid) : undefined;
    if (p) p.intended += amountOf.get(e.id) ?? 0;
  }
  const conflicts = [...people.values()]
    .filter((p) => p.adjustment !== 0 || (p.hasPlace && p.recorded !== p.intended))
    .map(({ uid, recorded, intended, adjustment }) => ({ uid, recorded, intended, adjustment }));
  return { changes, conflicts };
}
