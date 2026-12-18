# PLAN-UNLIMITED-PASS-REDEEM: review log

Reviewer: codex (`gpt-5.6-terra`), read-only. Findings are copied in short form
with the answer to each. Cap: 10 rounds.

## Round 1: 2026-12-17, VERDICT REVISE, 6 findings

| # | Finding | Response |
|---|---|---|
| 1 P1 | A pool with no owner field passes the owner check (`entitlements.ts:378-382`). | **Accepted.** The pool must name an owner and it must be the caller, for both paths. Test added. |
| 2 P1 | An unknown pool type skips the limit test, and an absent size satisfies a size limit. | **Accepted in part.** The pass path refuses an unknown type. A declared size is tested with the helper the create path uses. A pool with no declared size is allowed, because finding 3 now stops it from growing past the limit. A pool already over the limit with no declared size is named in the plan as not covered. |
| 3 P1 | A pass pool can grow past the pass limit, because the join check reads `billing.paid` only. | **Accepted.** The pass path writes `billing.paid` with the pass limit. `types.ts:772` already documents `paid` as written at "payment or redemption". Sweep S7 lists the readers. The credit path is not changed. |
| 4 P1 | "Oldest first" needs an order, and the plan claimed no index. | **Accepted.** Sorted in memory by `createdAt`, then id. No `orderBy`. Test added. |
| 5 P2 | "Revoke before redeem" does not prove the retry claim. Add a test that revokes after the redeem has read the pass. | **Accepted in part.** The server SDK holds a lock on a document that a transaction has read, so a second writer waits. A test cannot place a write between the read and the commit; it can only hang or run in order. Added instead: a redeem and a revoke started together many times, with the two legal end states asserted. |
| 6 P2 | Deploy order is not stated. | **Accepted.** Functions first, verify, then `www`. |

## Round 2: 2026-12-17, VERDICT REVISE, 2 findings

| # | Finding | Response |
|---|---|---|
| 1 P1 | The owner rule can block a legitimate manager. `isPoolOwnerOrManager` (`poolOps.ts:58-61`) is the rule the paid checkout uses. | **Accepted.** The redeem check becomes `isPoolOwnerOrManager`, which also refuses a pool with no owner field. The plan names the one case this changes on the credit path. |
| 2 P2 | A free-tier pool activated by a pass keeps `billing.tier: 'free_tier'` and takes the one-free-pool slot (`stripe.ts:637-650`). | **Accepted, with a different fix.** The pass path writes `standard_tier` on the pool. The free-pool count in `createCheckoutSession` is not edited here, because finding 5 rewrites it. The same gap on the credit path is left to finding 5. |
