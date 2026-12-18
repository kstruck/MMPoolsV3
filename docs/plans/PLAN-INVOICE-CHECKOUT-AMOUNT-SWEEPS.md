# PLAN-INVOICE-CHECKOUT-AMOUNT: sweeps

Built with `grep` on `origin/main` @ `07fa457e`, 2026-12-18. Generated copies
under `functions/src/shared/` are left out.

## S1. Every reader and writer of the old entitlement fields

`grep -rn "freePoolsAvailable\|poolCredits\|activeBundleType\|bundleExpiresAt" functions/src src`

| Site | What it does | In this plan |
|---|---|---|
| `src/components/billing/BillingInvoiceCard.tsx:348-378, 576-590` | zeroes the total, renders the box | removed (3.1) |
| `functions/src/stripe.ts:656-669` | checks the credit exists | kept, untouched; a paid request with no `expectedTotal` is refused before it matters (3.3) |
| `functions/src/stripe.ts:719-742` | spends the credit on the price-0 path | kept, untouched |
| `functions/src/referral.ts:58` | adds 1 to `freePoolsAvailable` | out of scope, new tracker row |
| `functions/src/adminBillingOps.ts:209-262` | routes an admin grant to the new model | untouched |
| `functions/src/userManagement.ts:293-294` | admin read of the two fields | untouched |
| `functions/src/poolOps.ts:120` | strips `poolCredits` from a pool payload | untouched |
| `src/components/admin/monetization/UserMoneyProfile.tsx:172-178` | admin display | untouched |
| `src/components/admin/SuperAdminBillingPanel.tsx:1513-1537` | admin display and grant form | untouched |
| `src/types/index.ts:618-621` | type | untouched |
| `scripts/migrate-entitlements.mjs` | the migration, never run | untouched |

## S2. Every sender of `usedCredit` / `customCreditId`

`grep -rn "usedCredit\|customCreditId" src functions/src shared tests`

| Site | In this plan |
|---|---|
| `BillingInvoiceCard.tsx:481-482` | the only sender; removed |
| `src/services/dbService.ts:2783-2784` | parameter type; kept (optional) |
| `shared/schemas/quote.ts:278-279` | schema; kept |
| `functions/src/stripe.ts:473, 578, 657-742` | server; 3.3 |
| `functions/src/__tests__/billingCheckoutSchema.test.ts:42` | schema test; untouched |
| `functions/src/__tests__/emulator/securityHardening.emulator.test.ts:207` | price-0 credit race; untouched |
| `src/services/callableParams.test.ts:16-20` | payload helper test; untouched |

## S3. Every caller of `createCheckoutSession`

`grep -rn "createCheckoutSession" src`

| Site | Purchase | Sends `expectedTotal` (3.4) |
|---|---|---|
| `BillingInvoiceCard.tsx:474` | pool hosting | yes |
| `LaunchStep.tsx:394` | pool hosting | yes |
| `AddonUpgradeButton.tsx:47` | add-on | no: the button shows no price (`:23-27`) |
| `src/services/dbService.ts:2776-2793` | the typed wrapper all of them use | gains `expectedTotal?: number` |
| `BillingInvoiceCard.tsx:954, 1015, 1079` | bundle | no (out of scope) |
| `PricingPage.tsx:848, 906, 969` | bundle | no (out of scope) |

## S4. Every money figure on the invoice card that is not the server quote

Read of `BillingInvoiceCard.tsx:340-420` and `:720-776`.

| Line | Figure | After |
|---|---|---|
| `:346` | `subtotal = quote.subtotal - pricePaid` | `quote.subtotal` |
| `:376` | `discount = min(subtotal, quote.discount)` | `quote.discount` |
| `:377` | `standardTotal = subtotal - discount` | removed |
| `:378` | `total = 0` with a credit or pass | `quote.total` |
| `:745-748` | "Previous payments" row | removed |
| `:770` | "$0.00 FREE" due today, wizard only | kept: it is the trial, and the wizard charges nothing |

## S5. Every mount of the invoice card

| Site | `poolId` | Redeem row (3.2) |
|---|---|---|
| `PricingPage.tsx:712` | yes | yes |
| `admin/WizardStepSummary.tsx:214` (`AdminPanel.tsx:704`) | no | no |

## S6. Tests that pin behaviour this plan changes

| Test | Change |
|---|---|
| `checkoutButtonState.test.ts:76, 79, 120, 123` | four expectations use `useCredit` / `hasUnlimitedPass`; replaced, see 3.1 |

Tests that call `createCheckoutSession` and may reach the paid path with no
`expectedTotal` (`grep -rln "createCheckoutSession" functions/src/__tests__ tests`):
`checkoutOwnership.test.ts`, `checkoutPricingType.test.ts`,
`securityHardening.test.ts`, `simCreationBypass.test.ts`,
`emulator/buyflowWebhook.emulator.test.ts`,
`emulator/checkoutPricingType.emulator.test.ts`,
`emulator/securityHardening.emulator.test.ts`, and in the root suite
`tests/onboarding-flow.test.ts:350-405` and `:407-429` (two direct paid calls;
they get the totals the server computes there, 49 and 59). Each call that
expects a paid
session gets the `expectedTotal` it would show, and nothing else in the test
changes. A call that expects a refusal for another reason must still be refused
for THAT reason: the new check sits after the ownership, pool-type and quote
checks. The exact list of edited calls goes into the PR body.

The source tests (`tests/addon-purchase.test.ts`,
`tests/buyflow-quote-invariants.test.ts`,
`tests/upgrade-carries-selection.test.ts`,
`tests/callable-correlation-coverage.test.ts`) read source text; any that
matches a removed line is listed in the PR body with the reason.
