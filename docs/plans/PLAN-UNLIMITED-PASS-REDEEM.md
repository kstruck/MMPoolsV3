# PLAN: let a live Unlimited Pass activate a pool

> **STATUS: SIGNED 2026-12-18. Kevin approved option A for D1 and D2. Not merged, not deployed.
> Codex reviewed it three times and did not approve it; every finding is
> answered in the review log.**
> Finding 3 of the 2026-12-15 code audit. Tracker:
> `docs/backlog/AUDIT-REMEDIATION-2026-12-15.md`.
> Companions: `PLAN-UNLIMITED-PASS-REDEEM-SWEEPS.md`,
> `PLAN-UNLIMITED-PASS-REDEEM-REVIEW-LOG.md`.

**Classification (`mmp-change-control` §1): PLAN-GATED, money.** It changes what
activates a pool without a payment. It writes no production data when it ships.

## 1. What is wrong (read on `origin/main` @ `3c1f2364`)

1. **The launch step offers a pass that the server refuses.**
   `LaunchStep.tsx:186-193` lists a live `UNLIMITED_PASS` as "Redeem Unlimited
   Pass" and sends its bundle id to `redeemPoolCredit`.
   `redeemPoolCreditForPool` (`functions/src/entitlements.ts:423`) skips every
   bundle that is not a `CREDIT_BUNDLE`, so the call ends with
   `failed-precondition: No available Pool Credit satisfies this pool`.
2. **Nothing else redeems a pass.** S1 shows `redeemPoolCredit` is the only
   server path, and `LaunchStep.tsx` is its only caller. A pass therefore has no
   use at all today.
3. **The pool is created first.** The commissioner is left with a trial pool and
   the message "the entitlement could not be redeemed".

**Exposure.** A pass can be bought through Stripe (`stripe.ts:1101`) and granted
by a Super Admin (`adminGrantEntitlement`). Whether a pass product is on sale in
the production billing config, and whether any user owns a pass, was **not
checked**. The bug was confirmed by reading the code and by the audit's own
local run. It was not run again here.

## 2. What already exists

- `isPassLive` (`shared/schemas/bundle.ts`): active status and `termEndsAt` in
  the future. The client uses it. The server does not.
- `creditSatisfiesPool`: pool type and size test. A pass has no credit documents,
  so its limits are on `productSnapshot` (`poolType`, `maxPlayersPerPool`).
- `revokeEntitlementTxn` writes the bundle document for every scope. A redeem
  transaction that reads the bundle therefore conflicts with a revoke and runs
  again on the new state.
- No job changes `status` to `expired` when the term ends. The term must be
  checked at redeem time.
- The launch step keeps `createdPoolId`, so a second click works on the pool that
  already exists. It does not create a second pool (`LaunchStep.tsx:322-324`).

## 3. Decisions

**D1. What happens to a pool when the pass that activated it ends?**
The term ends, or a Super Admin revokes the pass.

- **A (recommended): the pool stays active.** The glossary says a pass grants
  "unlimited Pool activations during its stated term". The activation is the
  thing bought. A Pool Credit works the same way.
- B: the pool locks when the pass ends. This needs a new scheduled job that
  changes production pools, with a kill switch and a dry run. It is a much
  larger change.

**D2. The commissioner ticked add-ons in the wizard, then used a pass.**
A trial turns those add-ons on so that they can be tried. A bundle product
carries no add-on information (`productSnapshot` has name, price, pool type and
size only).

- **A (recommended): the pass covers the pool only. Add-ons go off at
  activation.** The commissioner can buy them afterwards with the existing
  add-on purchase. A free add-on that a Super Admin gave to the trial pool goes
  off too, and must be given again (see 4.4).
- B: the add-ons stay on with no payment. One pass then gives the AI
  Commissioner to every pool, and each one costs API money.

With A, the add-on purchase page does not remember what was ticked in the
wizard. Once `billing.paid` exists, `addonSeed.ts:35-47` starts from what is
unlocked, which is nothing. The commissioner ticks the add-ons again there.

A Pool Credit does B today (see "Also found" 1). This plan does not change the
credit path. The credit question goes to the tracker as its own finding.

**Not decisions, stated so that they can be challenged:**

- **No entitlement named in the request.** No screen does this today. The server
  uses a live pass that fits before it spends a credit, because the pass costs
  the commissioner nothing more.
- **Player limit.** A pass can carry a "maximum players per pool" limit. The
  pass path records that limit where the join check reads it
  (`billing.paid.maxPlayersAllowed`), so the pool cannot grow past what the pass
  covers. `types.ts:772` already says that `billing.paid` is written at "payment
  or redemption". The credit path does not do this today ("Also found" 2), and
  this plan does not change the credit path.
- **Who may redeem for a pool.** Today the check uses the old chain
  `createdByUid || ownerId || managerUid`, and it passes when the pool has none
  of the three. With a pass that would cost the caller nothing. The check
  becomes `isPoolOwnerOrManager(pool, caller)` (`poolOps.ts:58`), the rule that
  the paid checkout already uses (`stripe.ts:397-407`). A pool with no owner
  field is refused. This applies to both paths. **It changes one case on the
  credit path:** where `ownerId` and `createdByUid` differ, the current owner
  may redeem and the first creator may not. Today it is the other way round.
- **A free pool that a pass activates.** It becomes `standard_tier`, so it does
  not take the commissioner's one free pool (`stripe.ts:641-646` counts active
  `free_tier` pools). A credit does not do this today; that belongs to
  finding 5.

## 4. The change

One function changes on the server: `redeemPoolCreditForPool`. The callable
name, its input schema and the credit path stay the same.

### 4.1 Which entitlement is used

| Request | Behaviour |
|---|---|
| `bundleId` names a pass | Pass path. A `creditId` in the same request is refused (`invalid-argument`). |
| `bundleId` names a credit bundle | Credit path, unchanged. |
| no `bundleId`, no `creditId` | The owner's live passes that fit. With more than one, the oldest `createdAt`, then the lowest id, sorted in memory (no `orderBy`, so no new index). If none, the credit path. |
| no `bundleId`, a `creditId` | Credit path, unchanged. |

### 4.2 When a pass is accepted

All of these, read inside the transaction:

1. `ownerId` is the caller.
2. `productKind` is `UNLIMITED_PASS`.
3. `isPassLive(bundle, now)`: status `active` and `termEndsAt > now`.
4. The pool's stored type is a valid pool type. An unknown type is refused. (The
   credit path skips the limit test for an unknown type. The pass path does
   not.)
5. `creditSatisfiesPool(productSnapshot limits, pool type, declared size)`. The
   declared size is `estimatedPlayersFromPayload(pool)`, the helper the create
   path already uses. A pool with no declared size passes this test. The limit
   in 4.3 then stops it from growing past the pass.

A named pass that fails gives its own message: not yours, expired, revoked, or
does not cover this pool. The pool checks stay first: the caller is the pool's
owner or manager (see section 3), and the pool type can be bought.

**Squares and Props (added after code review round 1).** Their joins do not
read the paid limit (S6). So a pass with a limit is tested against the most the
pool can hold: a Squares pool counts as 100, and a Props pool is refused (one
shared function, `passCoversPool`, which the launch step also calls). A pass
with no limit (9999) activates both.

**Not covered:** a pool that already has more members than the pass limit and
no declared size is activated, and then accepts no more members. The member
count is stored differently for each pool type, so it is not read here.

### 4.3 What is written

Only the pool document. The pass is not counted and not changed.

```
billing.status            = 'active'
billing.paidVia           = 'pass'
billing.passBundleId      = <bundle id>
billing.tier              = T
billing.maxPlayersAllowed = L
billing.paid              = { tier: T,
                              maxPlayersAllowed: L, addons: <see 4.4>, at: now }
billing.pendingSessionId  = deleted
```

`L` is the pass's `productSnapshot.maxPlayersPerPool`. A pass with no limit
carries 9999 there, and 9999 is written.

`T` is the pool's `billing.tier` when that is `standard_tier` or
`premium_tier`. In every other case (`free_tier`, absent, unknown) it is
`standard_tier`, the tier a trial pool has.

`billing.paid` is what the join checks (`bracketEntries.ts:65`,
`nflPools.ts:317`, `playoffPools.ts:292`) and the settings check
(`poolOps.ts:678`) read. Squares and props joins have no such check today. Other
readers of `billing.paid` are in sweep S7.

The result is `{ bundleId, bundleStatus: 'active', kind: 'pass' }` with no
`creditId`. The credit path adds `kind: 'credit'` and is otherwise the same.

### 4.4 Add-ons (if D2 = A)

Every key of `billing.featuresUnlocked` is set to `false`, except a key that is
already in `billing.paid.addons` (a purchase, or a Super Admin grant on a pool
that has paid). The new `billing.paid.addons` holds exactly the keys that stay
on. If D2 = B, nothing in `featuresUnlocked` changes and `billing.paid.addons`
holds every key that is on.

**Known cost (S5).** On a trial pool, a Super Admin grant writes
`featuresUnlocked` only, so it looks the same as a ticked trial add-on. It goes
off too. The Super Admin must grant it again after the pass activates the pool.
The alternative is to keep every add-on that is on, which is option B.

### 4.5 Repeat requests

This test runs after the owner check and **before** the pass is tested for
being live, because of D1: the pool stays active after the pass ends, so a late
retry must still get its answer.

- The pool is active with `paidVia: 'pass'`, the caller owns the bundle in
  `billing.passBundleId`, the request names that bundle or no bundle, and it
  names no `creditId`: success, nothing written. A lost reply can be sent again,
  also after the pass has expired or was revoked.
- The pool is already active in any other case: `failed-precondition`, as
  today.

### 4.6 Screens

- `LaunchStep.tsx`: no logic change is expected. The retry already works.
- `BillingGate.tsx:117`: a pool with `paidVia: 'pass'` gets the same "paid"
  banner as a credit pool, with the words "Unlimited Pass".
- `src/types/index.ts`: add `passBundleId`.

## 5. Tests

Unit (`functions/src/__tests__/entitlements.test.ts`, the existing fake):

- a named live pass activates the pool and spends no credit;
- two pools on one pass; the pass document is unchanged;
- the same pool and pass again: success, no second write; the same after the
  pass has expired, and after it was revoked;
- `addonSeed` on a pass-activated pool starts with no add-on ticked (D2 = A);
- expired term with status still `active`; status `revoked`; status `expired`;
- another owner's pass; wrong pool type; pool larger than the pass limit;
- a hard-closed pool type is refused before anything is written;
- a pass with a `creditId` is refused;
- a pool with no owner field is refused, for a pass and for a credit, and
  nothing is written;
- a `managerUid` who is not the owner may redeem; a `createdByUid` who is no
  longer the `ownerId` may not;
- a `free_tier` pool becomes `standard_tier`, so the one-free-pool query no
  longer matches it;
- a pool with an unknown type is refused for a pass;
- a pool with no declared size and a five-player pass: activated, and
  `billing.paid.maxPlayersAllowed` is 5;
- two live passes: the older one is used;
- `assertPaidParticipantCeiling` refuses a join at the pass limit, and
  `assertPaidCeilingForUpdate` refuses a higher cap;
- no entitlement named: the pass is used and the credit count does not move;
- add-ons go off, and a paid add-on stays on (if D2 = A);
- every existing credit test passes with no edit.

Emulator (new `entitlements.emulator.test.ts`): the real query for "no
entitlement named", a named pass, two pools on one pass, a revoke before the
redeem, and a redeem and a revoke started together many times. In that last
test, each run must end in one of two states: the pool is active and the redeem
succeeded, or the pool is not active and the redeem was refused.

Screen: `src/__tests__/billingGate.test.tsx` gets a `paidVia: 'pass'` case.

The new tests must fail on today's code first.

## 6. Out of scope

- The invoice card that shows FREE for an old-style pass (finding 4).
- Old user fields `activeBundleType` and `bundleExpiresAt`. Nothing is removed.
- A job that marks a pass `expired` when its term ends.
- The credit path.

## 7. Also found

1. **A Pool Credit keeps trial add-ons on for free.** `redeemPoolCreditForPool`
   never writes `featuresUnlocked`, and the trial turned the ticked add-ons on.
   Read in the code, not run.
2. **A pool activated by a credit has no enforced player limit.** The join check
   reads `billing.paid.maxPlayersAllowed` only (`poolOps.ts:269-274`). The
   credit path writes `billing.maxPlayersAllowed` and no `billing.paid`. Read in
   the code, not run. The credit path also skips the limit test for an unknown
   pool type.

Both go to the tracker as new findings.

## 8. Deploy

Order: **functions first** (`redeemPoolCredit`), check that the function is
live, then the `www` frontend (banner text) in Coolify. The live frontend
already offers the pass, so the function is the part that fixes the bug. No
rules, no data change. No new index: the pass query uses the same three equality
filters as the credit query, and `firestore.indexes.json:148` already declares
that index. Deploying activates nothing by itself.
