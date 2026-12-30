# PLAN-INVOICE-CHECKOUT-AMOUNT: review log

Reviewer: codex (`gpt-5.6-terra`), read-only. Findings are copied in short form
with the answer to each. Cap: 10 rounds.

## Round 1: 2026-12-18, VERDICT REVISE, 6 findings

| # | Finding | Response |
|---|---|---|
| 1 P1 | An old tab with an old-style pass sends nothing the server can see, so it still shows FREE and opens a paid Stripe page. | **Accepted.** 3.3 is rewritten: a hosting request with no `expectedTotal` is refused when the user holds a live old-style pass. Emulator test added. |
| 2 P1 | The add-on button shows no price and has no quote, so it cannot send "the total it shows". | **Accepted.** Add-on purchases are taken out of 3.4 and S3. There is no displayed amount there to disagree with. |
| 3 P2 | The shared matcher tests the bundle snapshot; the server tests each credit's own constraints. They differ for migrated credits. | **Accepted in part.** The matcher is moved, not changed; the same limit is in the launch step today. It can only bite after the migration, which has not run. The plan states the limit and its effect (server message, nothing written, no amount promised). The credit-level check is recorded for the migration step. Reading every credit document on each render for a case that cannot occur yet is not worth it. |
| 4 P2 | `dbService.createCheckoutSession` has no `expectedTotal` parameter. | **Accepted.** Added to 3.4 and S3. |
| 5 P2 | An old tab still shows a total lowered by "Previous payments" and sends no `expectedTotal`. | **Accepted.** 3.3 refuses an old-tab request for a pool with `billing.pricePaid > 0`. Emulator test added. The deploy note names the gap. |
| 6 P3 | The launch step does not go to `?payment=success` after a redeem. | **Accepted.** The plan now names the address and where it comes from (`stripe.ts:773`). |

## Round 2: 2026-12-18, VERDICT REVISE, 1 finding

Round 1 answers 1, 2, 4, 5 and 6 were confirmed as fixed. The partial answer to
3 was judged reasonable.

| # | Finding | Response |
|---|---|---|
| 1 P1 | An old tab with a coupon that expired, or a price that changed, sends none of the three signals and still reaches a paid Stripe page for another amount. The server cannot tell a correct old tab from a wrong one. | **Accepted.** 3.3 is now one rule: a paid hosting checkout with no `expectedTotal` is refused. The three-signal table and the new read of the old fields are gone. The cost is the deploy order, now frontend first (section 6), and edits to existing tests that reach the paid path (S6). |

## Round 3: 2026-12-18, VERDICT REVISE, 3 findings

| # | Finding | Response |
|---|---|---|
| 1 High | S6 misses two paid direct calls in `tests/onboarding-flow.test.ts:350-429`. | **Accepted.** Added to S6 with the totals they get. |
| 2 High | Section 4 still said "No `expectedTotal`: goes on as today", against 3.3. | **Accepted.** The line is removed. The price-0 case has its own line. |
| 3 Medium | "Nothing is written" is false in the wizard: the launch step creates the trial pool before checkout. | **Accepted.** The plan now says what checkout does not write, states that the pool stays a trial as it does today on a failed checkout, and adds tests for both. |

## Round 4: 2026-12-18, VERDICT APPROVED

No findings. The three round 3 answers were confirmed as fixed.

## Code review round 1 — codex (`gpt-5.6-terra`), 2026-12-18, base `origin/main`

Verdict: one finding.

1. **[P2] The redeem rows tested the calculator's player count, not the stored
   pool.** `redeemableEntitlements.ts:54-56`. On the pricing page
   `estimatedPlayers` is a value the user can edit, and
   `redeemPoolCreditForPool` tests the stored pool document. A lower estimate
   could offer a credit the server refuses; a higher one could hide a valid one.

### Response

Accepted. Verified: `PricingPage.tsx` passes `estimatedPlayers={calcPlayers}`,
and the server calls `estimatedPlayersFromPayload(pool)` (`poolOps.ts`).

- The rule that reads a pool's declared size moved to `shared/poolSize.ts`
  (`declaredPoolSize`). `estimatedPlayersFromPayload` now returns it, so the
  server's behaviour is the same code as before, in one place.
- The card takes the stored pool document (`poolDoc`) and tests redemptions
  against `declaredPoolSize(poolDoc)`. The price quote still uses the
  calculator value, as before; that is what the server prices too.
- Tests: the card reads the stored size; the server function delegates to the
  shared rule; `declaredPoolSize` cases.

## Code review round 2 — codex (`gpt-5.6-terra`), 2026-12-18

Verdict: two findings, both on the fix for round 1.

1. **[P2] A legacy stored type gets a Redeem row the server refuses.** The page
   passes the checkout-normalized type (`playoff` becomes `NFL_PLAYOFFS`); the
   redeem callable tests the raw stored type with `isPoolType`.
2. **[P2] The credit path uses a different size.** `redeemPoolCreditForPool`
   tests a credit against `billing.paid.maxPlayersAllowed ?? settings.maxPlayers
   ?? maxPlayers`, not against the number the pass path uses.

### Response

Both accepted. Verified in `functions/src/entitlements.ts`: `passRefusal`
refuses a type that is not a `PoolType` and tests
`estimatedPlayersFromPayload(pool)`; the credit path casts an unknown type to
`undefined` and tests the paid ceiling.

- `shared/poolSize.ts` gains `creditPoolSize`; the server's credit path calls
  it (same expression, moved).
- `redeemableEntitlements` takes a `RedeemTarget` (`poolType`, `creditSize`,
  `passSize`). `redeemTargetOf(pool)` reads a stored pool as the server does:
  the raw type, and the two sizes. The launch step, which has no stored pool,
  passes the wizard's type and count for both sizes, as before.
- Tests: the two sizes differ; a pool with only `maxEntriesTotal`; a legacy
  `playoff` pool gets no pass row and only an untyped or `ALL` credit.

Not changed: the server's two different size rules. Whether a credit should
also read `settings.maxEntriesTotal` is the "credit pool has no enforced player
limit" item already in the tracker.

## Code review round 3 — codex (`gpt-5.6-terra`), 2026-12-18

Verdict: one finding, on the fix for round 2.

1. **[P2] For a legacy stored type the row hid credits the server accepts.**
   `redeemPoolCreditForPool` skips the constraint test when the stored type is
   not a known pool type.

### Response

Accepted. Verified: `entitlements.ts`,
`if (poolType && !creditSatisfiesPool(constraints, poolType, poolMaxPlayers)) continue;`.
The screen now makes no constraint test on a credit when the stored type is
unknown, and still offers no pass. A test pins the server line, so that a
change there fails the screen's test too.

The server behaviour itself (a typed credit can activate a pool of unknown
type) is recorded in the tracker as a new item. It is not changed here: it
decides who may redeem what, and it was not in the signed plan.

## Code review round 4 — codex (`gpt-5.6-terra`), 2026-12-18, head `57a9763e`

Verdict: clean. "No actionable correctness regressions were identified in the
diff against the specified merge base."

Own read of the diff agrees. Status: **code review converged in 4 rounds, 4
findings, all accepted.** Second reviewer: none (Greptile is paused; the PR is
opened as a draft).

## Code review round 5 — codex (`gpt-5.6-terra`), 2026-12-18, head `46cfe603`

Run for the one change made after the rebase onto `origin/main`: #899 reads
`pricePaid` for its analytics call, so the prop stays for that call only.

Verdict: clean. "No actionable regressions were identified in the diff."
Codex noted that its sandbox could not start the functions test worker; the
functions suite was run here (2,826 passed).
