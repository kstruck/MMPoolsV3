# PLAN-BRACKET-AWARD-CORRECTIONS: sweeps

Run 2026-12-16 on `bf2a7942`. Re-run a command before you rely on its table.

**S1: every writer of a saved bracket award**

```
git grep -nE "amountWon|isWinner" -- functions/src shared
```

Only `bracketScoring.ts` writes them. `lib/bracketPayouts.ts` reads them.
`types.ts` declares them. `backfill.ts` has a local variable with the same name.

**S2: everything that can change the answer after the first award**

```
git grep -nE "scoreTournamentEntries\(|paidStatus:" -- functions/src
```

| Site | Effect |
|---|---|
| `espnBracket.ts` (3 calls), `scoreBracketEntries` (2 calls) | score and rank move |
| `bracketOps.ts` `paidStatus` toggle | pot and who can win move |
| `migrations/reconcilePaymentTruth.ts`, `backfillMemberRecords.ts` | admin tools that write a paid status |
| Pool settings edits | fee, places and charity; editability after lock was not traced |

The finalizer and the correction recompute from current data, so none of these
needs its own change.

**S3: every writer of a Payout Record**

```
git grep -ln "payoutRecords" -- functions/src
```

`recordPoolPayouts` writes both documents. `setPayoutSettled` changes only the
private one. The other files read them. The only client callers are in
`PaymentLedgerNFL.tsx` and the simulator, so a bracket pool can have a record
today only through a direct call to the callable.

**S4: who sets `tournament.isFinalized`**

```
git grep -n "isFinalized" -- functions/src src
```

Every tournament import and creator writes `false`. Only test and simulator code
writes `true` (`src/utils/testing/`). `updateTournamentData` accepts the field
from a super admin, but no screen sends `true`.
