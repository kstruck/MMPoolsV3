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

## Round 3: 2026-12-17, VERDICT REVISE, 2 findings

Codex also reported that it found no server path that treats an active
`standard_tier` pool with `pricePaid: 0` as a trial, as revenue or as money
owed.

| # | Finding | Response |
|---|---|---|
| 1 P2 | With D1 = A, a retry after the pass ended is refused by the liveness test, but 4.5 promises success. | **Accepted.** The repeat test runs before the liveness test. Two tests added. |
| 2 P2 | With D2 = A, the add-on purchase page forgets the wizard's add-on choices (`addonSeed.ts:35-47`). | **Accepted as a stated consequence.** It is written under D2, and a test pins it. Keeping the choices without unlocking them needs a new field and is left out. |

**Status after 3 rounds: not approved.** Findings went 6, 2, 2, and the last two
were P2. The plan review stops here. The code gets its own rounds.

## Code round 1: codex (`gpt-5.6-terra`), `--base origin/main`, 2026-12-18

| # | Finding | Response |
|---|---|---|
| C1.1 P1 | A pass with a limit can activate a Squares or Props pool, and only bracket, NFL and playoff joins enforce `billing.paid.maxPlayersAllowed`. | **Accepted.** A limited pass now treats a Squares pool as 100 players and refuses a Props pool. Their join paths are not changed. Test added. |

## Code round 2: 2026-12-18

| # | Finding | Response |
|---|---|---|
| C2.1 P2 | The launch step still offers a limited pass for a Props pool or a small-limit pass for Squares, creates the trial pool, then shows the server error. | **Accepted.** The rule moved to `passCoversPool` in `shared/schemas/bundle.ts`. The server and `LaunchStep.tsx` both call it. Tests in `tests/pass-covers-pool.test.ts`. |

## Code round 3: 2026-12-18

| # | Finding | Response |
|---|---|---|
| C3.1 P2 | 9999 is the "no limit" value, but it is applied as a real limit and written as the pool's paid ceiling. | **Rejected.** Plan 4.3 says 9999 is written, and three plan rounds did not object. A ceiling of 9,999 members is not a real limit here. Leaving the number out would give the join checks, the add-on quote (`stripe.ts:539`) and the admin money profile an absent value to handle. The reason is now written beside the constant. |

## Code round 4: 2026-12-18

Clean, no findings. Nothing in the code changed after this round.
