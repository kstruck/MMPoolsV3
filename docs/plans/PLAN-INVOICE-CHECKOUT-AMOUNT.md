# PLAN: the invoice shows the amount that checkout charges

**STATUS: SIGNED 2026-12-18. Kevin approved option A for D1 and for D2.**

Audit finding 5 of the 2026-12-15 code audit (row 4 of
`docs/backlog/AUDIT-REMEDIATION-2026-12-15.md`). Plan-gated: money.

Companion files: `PLAN-INVOICE-CHECKOUT-AMOUNT-SWEEPS.md`,
`PLAN-INVOICE-CHECKOUT-AMOUNT-REVIEW-LOG.md`.

## 1. What is wrong (read on `origin/main` @ `07fa457e`)

The upgrade invoice (`src/components/billing/BillingInvoiceCard.tsx`) works out
its total in the browser. The server works out the charge on its own. Three
things make the two numbers differ.

**1a. An old-style credit shows FREE, and checkout charges the price.**
`BillingInvoiceCard.tsx:348-378` reads three fields on the user document:
`freePoolsAvailable`, `poolCredits[]` and `activeBundleType` /
`bundleExpiresAt`. With the "Apply Reusable Pool Credit" box ticked, or with an
old-style pass, it sets the total to 0 and prints FREE (`:762`). The click sends
`usedCredit` and `customCreditId` (`:481-482`).

The server (`functions/src/stripe.ts:566`) takes `serverPrice = quote.total`. The
quote never sees the credit. `:656-669` only checks that the credit exists. With
a positive price the request goes on to the paid path (`:776` and below) and
returns a Stripe page for the full amount. The old-style pass is never sent and
the server never reads it.

No silent charge happens: the commissioner still has to pay on the Stripe page.
But the screen promised FREE and the next page asks for money.

It has been this way since the quote engine arrived (`cb5b1348f`, 2026-07-07):
`git log -S usedCreditValidated -- functions/src/stripe.ts` shows that one
commit. An old-style credit has an effect in one case only: the price is already
0 on a tier that is not the free tier, where the credit is the "reason" the
server needs (`stripe.ts:675-678`,
`securityHardening.emulator.test.ts:196-214`).

**1b. The upgrade screen does not know the new entitlements.** The launch step
reads `bundles/` and redeems through `redeemPoolCredit`
(`LaunchStep.tsx:168-222`, `:421`). The invoice card reads only the old fields.
So a commissioner who owns a new Pool Credit or Unlimited Pass can redeem it in
the wizard and cannot on the upgrade screen. The rule that decides "which
entitlement fits this pool" lives inline in `LaunchStep.tsx`.

**1c. A "Previous payments" line that the server does not apply.**
`BillingInvoiceCard.tsx:346` subtracts `billing.pricePaid` from the subtotal
(`PricingPage.tsx:721` passes it). `stripe.ts` charges `quote.total` and
subtracts nothing. A pool that is payable again after an earlier payment shows a
lower total than Stripe asks for. Read in the code, not run.

**1d. Nothing stops a price that changed between the screen and the click.** The
server prices again at click time. A coupon that stopped being valid is dropped
and "the pool pays full price" (`stripe.ts:797-800`). A config change does the
same. The commissioner sees the new amount for the first time on the Stripe
page.

### Where the old fields stand

This is a cutover that stopped half way (`docs/archive/NOTES-WAVE3B.md:70-84`):

| Step | State |
|---|---|
| New model (`bundles/`, credits) | live; purchases and admin grants write it |
| `scripts/migrate-entitlements.mjs` | exists, dry-run by default, **never run** per the archived notes |
| Readers flipped | launch step yes; invoice card and `stripe.ts` no |
| Old-field writers left | `referral.ts:58` still adds 1 to `freePoolsAvailable` at the referral threshold |

**Not measured:** how many users hold an old-style credit or pass in
production. The script needs `./serviceAccountKey.json`, which this checkout
does not have.

## 2. Decisions for Kevin

### D1. What does the upgrade screen do with an old-style credit or pass?

- **A (recommended). Stop promising it.** The screen shows the server amount
  only. The old-style box and the old-style pass rule leave the screen. The
  server refuses a paid checkout from an old browser tab (section 3.3), so
  that tab cannot land on a Stripe page after a FREE promise.
  The old fields stay in the database, untouched. The screen offers the
  new Pool Credits and passes instead (section 3.2). Holders of an old-style
  credit get it back when the migration runs; that is a separate, signed step.
- **B. Make FREE true.** The server accepts an old-style credit or pass at a
  positive price and activates the pool for 0. Two entitlement systems then stay
  live in the money path. The old credits carry no enforced player limit, and
  the server has never checked their pool-type or size rules.
- **C. Migrate first.** Kevin runs the migration (dry run, then the write) and
  the fix follows. This is a production data change with a freeze, and it comes
  before any fix ships.

Approve A and nobody loses a balance, and no screen says FREE for a pool that
costs money. A holder of an old-style credit cannot use it until the migration.
They cannot use it today either.

### D2. A price that changed after the screen showed it

- **A (recommended). Refuse and show the new price.** The screens send the
  amount they showed. If the server's amount differs, it writes nothing, creates
  no Stripe page and answers "the price changed". The screen loads the new
  quote and the commissioner clicks again.
- **B. Leave it.** The Stripe page is the first place the new amount appears.

## 3. The change (if D1 = A and D2 = A)

### 3.1 One amount on the invoice

`BillingInvoiceCard.tsx`:

- `total` becomes the quote's own `total`. No local zeroing.
- `hasUnlimitedPass`, `freePoolsAvailable`, `getEligibleCustomCredit`,
  `useCredit` and the "Apply Reusable Pool Credit" box are removed. The click no
  longer sends `usedCredit` or `customCreditId`.
- The `pricePaid` subtraction and its "Previous payments" row are removed
  (1c). The server has never applied it, so the charge does not change.
- `checkoutButtonState` loses `useCredit` and `hasUnlimitedPass`. Its other
  rules stay. Its tests for those two inputs are replaced by tests that the
  inputs no longer exist; no other case changes.

### 3.2 The upgrade screen offers the new entitlements

- The inline rule in `LaunchStep.tsx:168-222` moves, unchanged, to one pure
  function: `redeemableEntitlements(bundles, poolType, estimatedPlayers, now)`
  in `src/components/billing/redeemableEntitlements.ts`. Both screens call it.
  It already uses the server's own tests (`creditSatisfiesPool`,
  `passCoversPool`, `isPassLive`).
- **Known limit, not new:** the function tests the bundle's product snapshot.
  The server tests each credit's own `constraints`
  (`entitlements.ts:562-572`). They are the same for every bundle that a
  purchase or an admin grant makes. They differ only for a migrated old-style
  credit (`scripts/migrate-entitlements.mjs:103-136`), and the migration has
  not run. If they ever differ, the row is offered, the server refuses with its
  own message, and nothing is written. The row prints no amount, so no FREE is
  promised. The credit-level check belongs to the migration step and is
  recorded in the tracker.
- When the card has a `poolId` and the function returns a match, the card shows
  one row per match with a "Redeem" button. The button calls
  `dbService.redeemPoolCredit({ poolId, bundleId })`, the entitlement
  transaction that fix 3 completed. On success it goes to
  `/pool/<poolId>?payment=success`, the address the server's own free path
  returns (`stripe.ts:773`). On a refusal it shows the server's message and
  stays on the page.
- The row says what the redemption covers: hosting, not add-ons (fix 3, D2).
  The invoice total above it stays the server's amount. No FREE is printed
  before the server has redeemed.
- The wizard mount (`WizardStepSummary.tsx:214`, no `poolId`) shows no redeem
  row. It has no pool yet.

### 3.3 No paid Stripe page without the amount the screen showed

`stripe.ts`, hosting purchases only (`purchaseKind` `pool`), after the quote:

- `serverPrice > 0` and the request has no `expectedTotal`: throw
  `failed-precondition`, "The price on this page is out of date. Reload the
  page to see the current price." Before any write and before the Stripe gate.
- That one rule covers every old browser tab (a page loaded before the new
  frontend): the ticked old-style credit box, the old-style pass, the
  "Previous payments" line, and a coupon or price that changed. The server
  cannot tell which old tab showed the right number, so it trusts none of them.
  A reload gives the new screen.
- No read of the old fields is added. `usedCredit` and `customCreditId` stay in
  the schema, so an old tab gets the message above and not a validation error.
- `serverPrice === 0`: nothing is charged, so `expectedTotal` is not required.
  The price-0 path keeps its present rules, old-style credit included. The
  emulator test that pins the credit re-check in the transaction is not
  touched.

### 3.4 Displayed amount equals charged amount

- `checkoutPoolInputSchema` gains `expectedTotal: z.number().finite().min(0).optional()`.
- `createCheckoutSession`, for a hosting purchase: if `expectedTotal` is
  present and `Math.round(expectedTotal * 100) !== Math.round(serverPrice * 100)`,
  throw `failed-precondition` with `details: { reason: 'price-changed', total: serverPrice }`.
  Before the free path, before the Stripe gate, before any write. Both sides are
  compared in whole cents, so a float such as 28.999999 cannot cause a false
  refusal.
- Absent `expectedTotal`: 3.3 applies. So a paid Stripe page is created only
  for an amount that the request named and the server agreed with.
- `dbService.createCheckoutSession` (`src/services/dbService.ts:2776-2793`)
  gains `expectedTotal?: number` in its parameter type.
- `BillingInvoiceCard` and `LaunchStep` send `quote.total`, the number they
  print. On `price-changed` they reload the quote and say: "The price changed
  to $X. Check it and confirm again." Nothing is charged, and checkout writes
  nothing: no `checkoutSessions` document, no coupon reservation, no
  `billing.pendingSessionId`.
- The launch step creates the pool before it calls checkout
  (`LaunchStep.tsx:391-401`). So after a refusal there the pool exists, as a
  trial, exactly as it does today when checkout cannot start (`:405-409`). The
  second click reuses that pool (`:329-331`) and makes no second one.
- **Add-on purchases are not covered.** `AddonUpgradeButton.tsx:23-27` shows no
  price by design, so there is no displayed amount to compare, and
  `tests/addon-purchase.test.ts` pins that. The Stripe page is the first price
  the buyer sees there. Unchanged.
- Bundle purchases (`bundleType`) are priced from the package list and show no
  per-pool quote. Unchanged.

## 4. Tests

Unit (root):
- `redeemableEntitlements`: credit with credits left, used-up bundle, live pass,
  expired pass, limited pass on Props, wrong pool type, size over the limit.
- `checkoutButtonState`: the cases that remain, with the two inputs gone.
- Invoice card: with a user document that holds `freePoolsAvailable: 3`, an old
  `poolCredits` entry and `activeBundleType: 'unlimited_1yr'`, the total is the
  quote total and no "Apply Reusable Pool Credit" text is rendered.
- Invoice card: `pricePaid > 0` does not change the total.
- Source test: neither screen builds a `usedCredit` payload, and both hosting
  callers pass `expectedTotal`.
- Redeem row: a refusal from `redeemPoolCredit` shows the message and does not
  navigate.
- Launch step: a `price-changed` refusal keeps the created pool id, and the
  next click does not call create again.

Functions unit:
- Schema accepts `expectedTotal`, refuses a negative or non-finite one.

Emulator (`createCheckoutSession` against the Firestore emulator, Stripe key
unset so no network call is possible):
- Old tab (no `expectedTotal`), `usedCredit: true`, price 29: refused, no
  `checkoutSessions` doc, no `billing.pendingSessionId`, pool unchanged,
  `freePoolsAvailable` unchanged. **Fails on today's code** (a pending session
  for 29 is written).
- Old tab, nothing special in the request, price 29: refused, nothing written.
  **Fails on today's code.**
- Old tab, valid coupon, price 29 lowered to 19: refused, no coupon
  reservation. **Fails on today's code.**
- Old tab, price 0 (free tier): goes on as today.
- New screen (`expectedTotal: 29`), user holds old-style fields, price 29: goes
  on. The holder can still pay.
- After each refusal on a trial pool: the pool is still a trial, with no
  `checkoutSessions` document and no `billing.pendingSessionId`.
- `expectedTotal: 0`, price 29: refused with `price-changed` and `total: 29`,
  nothing written.
- `expectedTotal: 29`, price 29: goes on as today.
- A coupon that is valid at quote time and invalid at click time, with the
  discounted `expectedTotal`: refused, no coupon reservation.
- The existing "one credit, three pools at price 0" test still passes, unedited.

## 4a. Found while building (2026-12-18, after the signature)

- **A fourth way the two numbers differed.** With a pool picked on the pricing
  page, the calculator's format buttons still changed the type the invoice was
  quoted for (`PricingPage.tsx:514`), while the server prices the pool's stored
  type. Under 3.4 that would be a refusal that a reload could not clear. The
  invoice is now quoted as `checkoutPricingType(pool.type)`, the server's own
  rule. One line; pinned by a test.
- **The card tests are source tests.** Section 4 named render tests for the
  invoice card. The card needs live Firebase subscriptions to render a total,
  and the repo has no harness for that. The same facts are pinned on the source
  (`tests/invoice-checkout-amount.test.ts`): no old-style field, no
  `pricePaid`, three money figures that are the quote's own, the order of
  redeem then navigate. The server half is proved by behaviour in the emulator.
- **Existing tests edited**, as S6 said: `tests/onboarding-flow.test.ts` (2
  calls) and `checkoutPricingType.emulator.test.ts` (2 calls) name the amount
  they would show; `checkoutButtonState.test.ts` loses the two inputs; and
  `tests/pass-covers-pool.test.ts` follows the pass rule to the shared function
  it moved to. No assertion about an amount or an outcome was changed.

## 5. Out of scope

- Running the migration, and deleting the old fields.
- The referral reward (`referral.ts:58`), which still grants an old-style
  credit. New tracker row; next small fix.
- A credit that keeps trial add-ons on for free, and the missing player limit on
  a credit pool (found in fix 3, in the tracker).
- Whether an earlier payment should lower a later charge. The server does not do
  it today and this plan does not change the server's price.
- Bundle purchase amounts.

## 6. Deploy

**The `www` frontend first, then functions.** This is the reverse of the usual
order, and it matters.

- Frontend first: the new screens send `expectedTotal`. The old server ignores
  a field it does not know (`checkoutPoolInputSchema` is a plain `z.object`), so
  every checkout works in the gap.
- Then functions: from that moment a paid checkout needs `expectedTotal`. A tab
  that was opened before the frontend deploy gets the "reload the page"
  message, and a reload fixes it.
- Functions first would stop every paid hosting checkout on the live site until
  the frontend is deployed, because a reload would load the old screen again.

The redeem row needs `redeemPoolCredit` with the fix 3 change for a pass; a
Pool Credit redeems on today's functions. No rules, no index, no data change.
