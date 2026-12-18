# PLAN-UNLIMITED-PASS-REDEEM: sweeps

Run 2026-12-17 on `3c1f2364`. Re-run a command before you rely on its table.

**S1: every path that redeems an entitlement**

```
git grep -nE "redeemPoolCredit(ForPool)?\b" -- functions/src src shared ':!*__tests__*' ':!*.test.*'
```

One server function, `redeemPoolCreditForPool`, behind one callable,
`redeemPoolCredit` (`index.ts:50`). One caller in the app:
`LaunchStep.tsx:414`, through `dbService.redeemPoolCredit`. The other hits are
comments. `createCheckoutSession` does not read `bundles` (S4).

**S2: every reader of a pass**

```
git grep -nE "UNLIMITED_PASS|isPassLive|termEndsAt" -- functions/src src shared ':!*__tests__*' ':!*.test.*' ':!functions/src/shared'
```

The server grants a pass (`entitlements.ts`, `stripe.ts:1101`) and ends one
(`revokeEntitlementTxn`). It never reads `termEndsAt` and never calls
`isPassLive`. The client calls `isPassLive` in `LaunchStep.tsx` only.

**S3: every reader of how a pool was activated**

```
git grep -nE "paidVia|creditBundleId|passBundleId" -- functions/src src shared scripts tests
```

| Site | Use |
|---|---|
| `entitlements.ts:451-452` | writes `paidVia: 'credit'` and `creditBundleId` |
| `BillingGate.tsx:117` | shows the paid banner when `paidVia === 'credit'` |
| `src/types/index.ts:1103` | type, `paidVia?: string` |
| two test files | assert the credit values |

No server code reads `paidVia`. `passBundleId` does not exist yet.

**S4: every read of the `bundles` collection on the server**

```
git grep -nE "collection\(.bundles.\)" -- functions/src ':!*__tests__*'
```

Grant (`entitlements.ts:90`), revoke (`:262`), redeem (`:397`, `:401`) and the
purchase idempotency read (`stripe.ts:1107`). The redeem query at `:401` uses
three equality filters, and `firestore.indexes.json:148` declares that index
(`ownerId`, `productKind`, `status`). The new pass query has the same shape, so
it needs no new index. Ordering is done in memory.

**S5: who can turn an add-on on**

```
git grep -n "featuresUnlocked" -- functions/src ':!*__tests__*' ':!functions/src/shared'
```

| Writer | When |
|---|---|
| `lib/poolCreation.ts` | at creation: a trial turns the ticked add-ons on |
| `stripe.ts` | at payment: from the paid snapshot |
| `adminBillingOps.ts` `adminSetPoolFeature` | Super Admin grant. It writes `paid.addons` too, but only when `billing.paid` exists |
| `entitlements.ts` | never |

So on a trial pool a Super Admin grant and a ticked trial add-on look the same:
`featuresUnlocked.<key> = true` and nothing else.

**S6: who enforces a player limit after activation**

```
git grep -n "maxPlayersAllowed" -- functions/src ':!*__tests__*' ':!functions/src/shared'
```

`assertPaidParticipantCeiling` and `assertPaidCeilingForUpdate` (`poolOps.ts`)
read `billing.paid.maxPlayersAllowed` and return early when `billing.paid` is
absent. The credit path writes `billing.maxPlayersAllowed` and no
`billing.paid`.

```
git grep -nE "assertPaidParticipantCeiling|assertPaidCeilingForUpdate" -- functions/src ':!*__tests__*'
```

Join: `bracketEntries.ts:65`, `nflPools.ts:317`, `playoffPools.ts:292`.
Settings: `poolOps.ts:678`. Squares and props joins do not call it.

**S7: every reader of `billing.paid`, which the pass path will now write**

```
git grep -nE "billing\??\.paid\b|paid\?\.|paid\.(tier|addons|maxPlayersAllowed)" -- functions/src src ':!*__tests__*' ':!*.test.*' ':!functions/src/shared'
```

| Reader | What it does with a pass pool |
|---|---|
| `poolOps.ts` join and settings checks | enforce the pass limit and the add-on list. Intended. |
| `adminBillingOps.ts` `adminSetPoolFeature` | now also writes `paid.addons`, so a later Super Admin grant is told apart from a trial add-on. |
| `stripe.ts:525-547` add-on purchase | reads owned add-ons, the player limit and the tier from `paid`. A pass pool quotes add-ons at its own tier and limit. |
| `stripe.ts:1317-1382` payment finalize | overwrites or merges `paid` on a later purchase. |
| `addonSeed.ts`, `addonablePools.ts` | seed the add-on picker from what is unlocked. |
| `BillingGate.tsx` | does not read `paid`. |

The build must run the add-on purchase tests against a pass pool before this
table is trusted.
