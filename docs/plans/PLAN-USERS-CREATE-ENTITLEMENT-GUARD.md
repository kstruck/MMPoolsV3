# PLAN-USERS-CREATE-ENTITLEMENT-GUARD

**Class:** plan-gated — **authorization** (`firestore.rules`). Trigger: a change
to who may write server-owned entitlement fields. (mmp-change-control §1.)

**Status:** implemented on `fix/users-create-entitlement-guard`, gates partial
(see §6). Authored against `origin/main` @ `e26a850`.

## 1. Goal

Close a payment-bypass hole in the `users/{uid}` write rule: the CREATE branch
did not protect the five server-owned credit/entitlement fields that the UPDATE
branch has always protected.

## 2. The finding (confirmed against `e26a850`)

The rule (`firestore.rules`, `match /users/{userId}`) has two self-write
branches:

- **UPDATE** (`resource != null`): blocks `diff().affectedKeys().hasAny([role,
  referralCredits, freePoolsAvailable, poolCredits, activeBundleType,
  bundleExpiresAt])`.
- **CREATE** (`resource == null`): checked **only** `role ∈
  {MEMBER, PARTICIPANT}`. No constraint on the five entitlement fields.

Exploit chain, each link verified in-repo:

1. **Rule gap.** A fresh account can self-create `users/{uid}` with
   `freePoolsAvailable: 9999` (or a forged `poolCredits[]` entry) as long as
   `role` is MEMBER/PARTICIPANT.
2. **Trigger doesn't clean up.** `onUserCreated` (`functions/src/userSync.ts`)
   is an async `auth.user().onCreate`, not a blocking `beforeUserCreated`. Its
   exists-path (`createUserProfileIfMissing`) only FILLS missing index fields
   (`email`/`searchEmail`/`searchName`/`lastLogin`) — it never touches the
   entitlement fields, so a client-written doc keeps them.
3. **Server trusts the fields.** `functions/src/stripe.ts` reads
   `userData.freePoolsAvailable > 0` to gate a $0 pool activation (~:665) and
   `FieldValue.increment(-1)` to spend it (~:729); a forged `poolCredits[].id`
   takes the same $0 path (~:661). These user-doc fields are the entitlement
   source of truth at checkout.
4. **Timing is attacker-controlled.** The real client does `getDoc → setDoc(merge)`
   right after signup (`authService.syncUserToFirestore`), so winning the create
   race is the normal timing; lose it and accounts are free, so retry.

**Impact:** free activation of paid pools (platform-revenue bypass) and forged
referral credit. Not a cross-user data breach. Severity: **important** (money
integrity).

**Doc correction:** `mmp-architecture-contract` §2 states the create branch is
guarded for these fields ("cannot create with a role other than
MEMBER/PARTICIPANT and cannot touch role, referralCredits, …"). That was an
overstatement of the rule as written; this plan makes the code match the
documented intent. Update that skill line after merge (deploy sync step,
mmp-change-control Rule 2).

## 3. Approach

One clause on the CREATE branch, mirroring the UPDATE protection:

```
(resource == null
  && (request.resource.data.role == 'MEMBER' || request.resource.data.role == 'PARTICIPANT')
  && !request.resource.data.keys().hasAny([
    'referralCredits', 'freePoolsAvailable',
    'poolCredits', 'activeBundleType', 'bundleExpiresAt'
  ])) || …
```

`role` is deliberately NOT in the create `hasAny` list — create REQUIRES it and
already constrains it to MEMBER/PARTICIPANT. The five remaining fields are
Admin-SDK-stamped only (`referral.ts`, `stripe.ts`, `adminBillingOps.ts`), which
bypass rules.

## 4. Key decisions & tradeoffs

- **`keys().hasAny` on create, not `hasOnly` an allowlist.** A create payload is
  a large, evolving set (id/email/name/picture/registrationMethod/referralCode/
  referralCount/createdAt/role/provider/welcomeEmailSent/referredBy/…). A deny
  list of the five sensitive keys is surgical and won't break when signup adds a
  benign field; a `hasOnly` allowlist would. `members/{uid}` uses `hasOnly`
  because its writable surface is exactly two fields — different shape, correct
  there, wrong here.
- **Blocks the field even with a legitimate (zero) value.** A create carrying
  `freePoolsAvailable: 0` is also denied — simplest correct rule, and the real
  signup payload sets none of the five, so nothing legitimate regresses
  (regression asserted by test cases 5–6).

## 5. Risk / out of scope

- **Risk: breaking signup.** Mitigated: `LEGIT_CREATE` in the test mirrors
  `authService.syncUserToFirestore` and asserts MEMBER + PARTICIPANT creates
  still succeed (cases 5–6). The real payload carries none of the five keys.
- **Out of scope:** the `referrals` create rule's unpinned `referrerId` —
  reviewed and NOT exploitable (`creditReferralOnPayment` blocks
  `referrerId === ownerId` and only credits a server-written referral tied to a
  real paid activation). The `shareClicks` auth-only create (analytics, already
  acknowledged in-rule). The `isLocked`-not-rules-protected soft spot
  (mmp-architecture-contract §6, invariant #4) — separate concern.

## 6. Implementation status & gates

| Item | State |
|---|---|
| `firestore.rules` create-branch guard | ✅ done |
| `functions/scripts/usersEntitlementFields.rules.test.mjs` (9 cases) | ✅ done |
| `run-rules-tests.mjs` `MIN_FILES` 18 → 19 | ✅ done |

**Gates — honest status (cloud container):**

- `npm --prefix functions run test:rules` (the gate that exercises this change):
  **NOT run locally** — the Firestore emulator jar download is blocked here
  (`storage.googleapis.com` not on the proxy allowlist). It runs in CI
  (`emulator-tests` job) on the PR, where it is not blocked. Red/green reasoned
  by construction: against `e26a850` (no fix) cases 1–4 `assertFails` on a write
  the current create branch ALLOWS → 4 failures (red); with the fix all 9 pass
  (green). Run on the Windows box to see it directly:
  `npm --prefix functions run test:rules`.
- `codex exec review --base origin/main`: **OWED** — `codex` is not installed in
  this container and no `OPENAI_API_KEY` is present. Must run before merge
  (CLAUDE.md §2c). Not counted as a round; not satisfied.
- qodo / Greptile: run on the PR once opened (draft → ready).
- Other gate-list commands (`npx tsc -b`, functions typecheck/build, root
  vitest, lint:ratchet): do not exercise this change (it touches only
  `.rules` + two `.mjs` scripts, none in the TS build or vitest graph).

**Review log:** OWED (codex). No `-REVIEW-LOG.md` written yet — add it when the
codex rounds run.
