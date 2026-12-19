# Code audit remediation tracker

Source: the independent Codex code audit of 2026-12-15 at `b462efce`, 13
findings, rated 3/5. Goal: fix them one PR at a time.

- Numbers here follow Kevin's brief, not the audit file, which uses another order.
- All 13 were checked on 2026-12-15 by reading `origin/main` @ `b462efce`, the
  audited commit, so nothing was already fixed. "Confirmed" means the code path
  was read. It does not mean it was run, unless the row says so.
- Plan = needs a signed `PLAN-*.md` first (`mmp-change-control` §1).
- This file dies when every row is merged or rejected.

## Status

| # | Severity | Finding | Verdict | Plan | Status | PR |
|---|---|---|---|---|---|---|
| 1 | High | Unpaid bracket entries can win money | CONFIRMED | yes | merged 2026-12-16, not deployed; Kevin chose "only paid entries win" | [PR 886](https://github.com/kstruck/MMPoolsV3/pull/886) |
| 2 | High | A second finalization leaves old winners | CONFIRMED | yes | merged 2026-12-18, not deployed; plan signed 2026-12-16 (`docs/plans/PLAN-BRACKET-AWARD-CORRECTIONS.md`). Needs a Super Admin screen next | [PR 889](https://github.com/kstruck/MMPoolsV3/pull/889) |
| 3 | High | Unlimited Pass cannot be redeemed | CONFIRMED | yes | merged 2026-12-18, not deployed; plan signed 2026-12-18 (`docs/plans/PLAN-UNLIMITED-PASS-REDEEM.md`): a pool stays active after its pass ends, add-ons go off at activation | [PR 897](https://github.com/kstruck/MMPoolsV3/pull/897) |
| 4 | High | Invoice and checkout amounts disagree | CONFIRMED | yes | built; plan signed 2026-12-18 (`docs/plans/PLAN-INVOICE-CHECKOUT-AMOUNT.md`): old-style credits leave the screen, a paid checkout must name the amount shown. Deploy `www` first, then functions | [#902](https://github.com/kstruck/MMPoolsV3/pull/902) (draft) |
| 5 | High | Two free activations at the same time | CONFIRMED | yes | not started | none |
| 6 | High | NFL settings can reopen a closed deadline | CONFIRMED, narrow | yes | not started | none |
| 7 | High | A missing NFL score becomes zero | CONFIRMED, wider than reported | yes | not started | none |
| 8 | Medium | Margin ranks disagree | CONFIRMED | yes | not started | none |
| 9 | Medium | Finished pools counted as active | CONFIRMED | yes | not started | none |
| 10 | High | Old sign-in callbacks update the page | CONFIRMED | no | not started | none |
| 11 | High | Squares wizard loses recent typing | CONFIRMED | no | not started | none |
| 12 | Medium | Winner listeners pile up | CONFIRMED | no | not started | none |
| 13 | Medium | Accessibility gaps | CONFIRMED (the two named examples) | no | not started | none |

Review status: findings 1 and 2 are in their PRs and plan review logs. Every other row has none.

## Baseline, measured 2026-12-15 at `b462efce` (Windows, Node 24.18.0, npm 11.16.0)

| Check | Result |
|---|---|
| Root tests | 4,902 passed, 5 skipped |
| Functions unit tests | 2,739 passed |
| Emulator tests | 1,127 passed, 2 expected failures, 10 skipped |
| Firestore rules | 20 of 20 test files passed |
| Both typechecks, both builds, all three audit gates | exit 0 |
| Lint | 972 warnings, 0 errors (cap 993) |

The two expected failures are findings 1 and 6. The finding 1 fix turns the first into a normal test. Emulators ran on separate
ports, because another session had the default ones open. Prerender and
Playwright were not run.

## Detail

### 1. Unpaid bracket entries can win money
- **Root cause:** `finalizeTournamentPayouts` sizes the pot from `PAID` entries and awards to every ranked entry.
- **Files:** `functions/src/bracketScoring.ts`, `poolPot.emulator.test.ts`.
- **Solution, tests, decisions:** `docs/plans/PLAN-BRACKET-PAID-PAYOUTS.md`.
- **Exposure is smaller than "High" suggests:** no screen or schedule calls the function, and nothing reads the saved figure.

### 2. A second finalization leaves old winners
- **Root cause:** it only writes positive awards. It never clears `amountWon` / `isWinner`, skips a pool with a zero pot or no places, only warns on an unfinished tournament, and commits in separate batches of 400.
- **Files:** `functions/src/bracketScoring.ts`.
- **Solution:** compute the full intended set, write only differences, clear entries that no longer win, refuse an unfinished tournament.
- **Decided 2026-12-16:** preview then confirm; a ledger conflict stops the pool; no email after a correction; an unfinished tournament is always refused.
- **Trap:** nothing in the application sets `tournament.isFinalized` to true, so it cannot be the test for "finished". Use the championship game's `FINAL` status, as `BracketAwards.tsx` and the scorer do.
- **Tests:** unchanged second run; changed leader; removed place; zero pot; failure between batches.
- **Note:** `amountWon` has no settled marker. Settled history is in Payout Records, which this function never touches. A changed award that already has a Payout Record should be reported, not overwritten.

### 3. Unlimited Pass cannot be redeemed
- **Root cause:** `LaunchStep.tsx` offers a live pass and calls `redeemPoolCredit`; `redeemPoolCreditForPool` skips every bundle that is not a `CREDIT_BUNDLE`. The pool is created first, so a failure leaves a trial pool.
- **Files:** `functions/src/entitlements.ts`, `LaunchStep.tsx`, `dbService.ts`.
- **Solution:** in the same transaction, accept an owned, active, unexpired pass that fits the pool, and use no credit. Retry on the pool already created.
- **Tests:** valid, expired and revoked pass; two pools on one pass; repeated request; ordinary credit unchanged.
- **Also found (2026-12-17, read in the code, not run):** a Pool Credit keeps the add-ons that the trial turned on, with no payment. A pool activated by a credit has no enforced player limit, because the join check reads `billing.paid.maxPlayersAllowed` and the credit path does not write `billing.paid`. Neither is fixed by finding 3.

### 4. Invoice and checkout amounts disagree
- **Root cause:** `BillingInvoiceCard.tsx` sets the total to $0 for a legacy pass or a selected legacy credit. `createCheckoutSession` charges `quote.total`, which knows neither.
- **Files:** `BillingInvoiceCard.tsx`, `checkoutButtonState.ts`, `PricingPage.tsx`, `functions/src/stripe.ts`.
- **Solution:** the server returns one amount and one redemption result; the screen shows that and nothing it worked out itself.
- **Decision needed:** what a legacy pass or credit is still worth.
- **Tests:** coupon, free tier, bundle, credit and add-on combinations; shown amount equals charged amount.
- **Also found:** no server code reads `activeBundleType`, so a legacy pass always shows FREE and never is. The server checks a custom credit only for `isUsed`; the screen also checks expiry, pool type and size.
- **Also found (2026-12-18, code review of fix 4; read in the code, not run; not fixed):** for a pool whose stored type is not a known pool type (a legacy `playoff`), `redeemPoolCreditForPool` makes no constraint test on a Pool Credit (`functions/src/entitlements.ts`, `if (poolType && !creditSatisfiesPool(...)) continue;`). A credit sold for one format or one size can activate such a pool. The upgrade invoice mirrors the server. How many such pools exist is not measured.
- **Also found (2026-12-18, read in the code, not run):**
  - `referral.ts:58` still grants the referral reward as an old-style credit (`freePoolsAvailable`). No screen can use it at a positive price. Proposed next small fix: grant a new-model Pool Credit.
  - The invoice subtracts `billing.pricePaid` as "Previous payments"; the server never does. In the plan.
  - The cutover to the new entitlement model stopped half way: `scripts/migrate-entitlements.mjs` was never run per the archived notes, and how many users hold an old-style credit or pass in production is not measured (no service account key in this checkout).
  - The launch step tests a credit bundle by its product snapshot; the server tests each credit's own constraints. They differ only for migrated credits. To fix with the migration.

### 5. Two free activations at the same time
- **Root cause:** in `createCheckoutSession` the one-free-pool query runs before the transaction. Inside it, a credit is spent without checking the balance or `isUsed` again.
- **Files:** `functions/src/stripe.ts`.
- **Solution:** one owner-level allocation document, read and written in the activation transaction; check the credit there too.
- **Decision needed:** which pools count toward the limit (see below).
- **Tests:** real simultaneous calls in the emulator; retry; cancellation; balance never below zero.
- **Also found:** pools that *launch* free are stored as `billing.status: 'free'`, but the query counts only `'active'`, so they are not counted. `cancelPool` does not change `billing`, so a canceled free pool keeps its place.

### 6. NFL settings can reopen a closed deadline
- **Root cause:** `updatePoolSettings` raises `lockRevision` but does not save the old deadline. Pinned by `it.fails()` in `goldenArc.emulator.test.ts`.
- **Files:** `functions/src/poolOps.ts`, `functions/src/lib/effectiveLock.ts`.
- **Solution:** save elapsed deadlines inside the existing settings transaction.
- **Why narrow:** for Survivor and Margin, any submission or the 15-minute reminder pass already saves the deadline. Pick'em deadlines have no such save, so check them in the plan.
- **Tests:** the pinned case; race with a first submission; future week; explicit extension.

### 7. A missing NFL score becomes zero
- **Root cause:** the parser in `nflSchedule.ts` writes both scores when *either* is present, and `safeInt` turns the missing one into 0. `hasReportedScores` then accepts it.
- **Files:** `functions/src/nflSchedule.ts`, `functions/src/nflScoringEngine.ts`.
- **Solution:** write scores only when both are valid; otherwise keep the final pending and fetch again.
- **Tests:** each side missing, both missing, bad text, real 0, later correction.
- **Also found:** when a final arrives with *no* scores, the saved in-progress score is used in its place (`fresh.scores ?? existing.scores`) and the game is not marked as missing. An old in-progress score can become the final result.
- **Note:** the scorer is live. This fix deploys into it.

### 8. Margin ranks disagree
- **Root cause:** `nflPools.ts` saves `index + 1` and `NFLStandings.tsx` shows `index + 1`; `nflFinalize.ts` shares a rank on a full tie (`cascadeRanks`).
- **Solution:** move `cascadeRanks` to `shared/` and use it in all three. The alphabet only orders rows.
- **Tests:** ties at first and second, negative totals, unscored rows, two entries for one member.

### 9. Finished pools counted as active
- **Root cause:** `isFinishedPool` (`lib/poolInclusion.ts`) ignores `finalizedAt` and `FINAL`, and compares case exactly. `isTerminalPool` (`lib/autoScoreDecisions.ts`) and `poolSport.ts` do not.
- **Solution:** one shared rule for "finished"; keep admin close, settlement, cancel and simulation separate.
- **Tests:** one table of cases run on both sides.
- **Decision needed:** whether to run a correction, after a dry run. Nothing is run by the fix.

### 10. Old sign-in callbacks update the page
- **Root cause:** `authService.onAuthStateChanged` waits for the profile sync, then calls back and attaches a listener without checking that the user is still current.
- **Solution:** a counter raised on each change and on teardown, checked after each wait.
- **Tests:** late success and late failure after sign-out, account switch and unmount.
- **Note:** the app's own sign-out reloads the page, which hides that case. Page state only; no server access problem was found.

### 11. Squares wizard loses recent typing
- **Root cause:** `DebouncedInputs.tsx` holds text for 500 ms and drops it when the step unmounts. Used by `WizardStepBasics.tsx` and `WizardStepMatchup.tsx`.
- **Solution:** update the parent at once; delay only expensive saves.
- **Tests:** Next, Back, step jump, submit, cancel; input and text area.

### 12. Winner listeners pile up
- **Root cause:** `ParticipantDashboard.tsx` calls `subscribeToWinners` for every pool on every feed update and drops each unsubscribe function.
- **Solution:** a map of listeners by pool id; remove on roster change, account change and unmount.
- **Tests:** repeated and overlapping rosters; count is zero after unmount.

### 13. Accessibility gaps
- **Root cause:** a clickable `div` as a link (`AboutPage.tsx`); labels not tied to inputs (`WizardStepBasics.tsx`, `DebouncedInputs.tsx`).
- **Solution:** a real link; pass ids through the inputs. Do the inputs with 11.
- **Not checked one by one:** the other lint accessibility warnings.

## New defects found while checking

Each is in the row it belongs to. Two more belong to no row:

- **N1.** The bracket finalizer does not take charity off the pot. The pool page and `calculatePoolPot` do. Covered by D2 of the finding 1 plan.
- **N2.** Bracket bonus prizes can be configured and are shown, but the finalizer never awards them. Needs a decision.

## Later phases

Simplification and documentation (phases 4 and 5 of the brief) start after the
correctness rows. Checked so far: `README.md` still claims 1,000+ random
combinations for a suite of 26 tests, and `eslint.config.js` still says only
errors block CI.

## Referral program (found 2026-12-18; read in the code, not run; production not measured)

Started as "the referral reward grants an old-style credit". Reading the whole path shows that the program does not work at any step. Kevin's decision, 2026-12-18: turn the promise off now, rebuild later as its own plan. The profile page's referral box, the `?ref=` in the email footer and the "Your Referral Code" line of the welcome email are removed (`tests/referral-promise-off.test.ts`). Items 1 to 9 below stay open for the rebuild; no server code, rule or data is changed.

1. **The live link resolves to nobody.** The profile page shows `/?ref=<uid>` (`src/components/UserProfile.tsx:229`), and promo emails use the same code. Sign-up passes that value to `resolveReferralToken`, which looks it up as a document id in `referralTokens` (`functions/src/referral.ts`). A uid is not a token id, so the answer is `not-found` and `referredBy` is never set (`src/services/authService.ts:73-93`).
2. **The token link is dead code.** `ReferralSharePanel.tsx` builds `/#/?ref=<token>`, but no screen mounts that panel, and the app uses `BrowserRouter`, where `window.location.search` is empty for a `/#/?ref=` address (`src/App.tsx:158-167`).
3. **No referral record is ever created.** `referralService.createReferralRecord` has no caller, and no server code writes `referrals`. `creditReferralOnPayment` therefore always stops at `referralsSnap.empty`.
4. **The reward field is dead.** At the threshold the trigger increments `users.freePoolsAvailable`, which nothing can redeem.
5. **Any activation would count, not only a payment.** The trigger fires on every change of `billing.status` to `active`: a free pool, a Pool Credit, a pass, a 100% coupon.
6. **The reward is not safe against two events at once.** The pending referral is read outside the transaction.
7. **`rewardType: 'discount'` does nothing on the server.** The Super Admin setting exists; no server code reads it.
8. **The referrer's counter cannot be written.** Sign-up tries to increment another user's `referralCount` from the browser; the rules do not allow a user to update another user's document.
9. **A client may create a `referrals` document** for itself with any `referrerId` (`firestore.rules:1507`). Harmless today only because of items 1 to 4.
