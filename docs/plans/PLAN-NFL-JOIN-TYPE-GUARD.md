# PLAN-NFL-JOIN-TYPE-GUARD

**Status:** G1 to G4 APPROVED by Kevin on 2026-12-28 ("Approve all four"). Code and tests are on the branch. Not merged, not deployed.
**Created:** 2026-12-28, on branch `claude/nfl-join-type-guard` off `origin/main` at `912bffbb`.
**Classification:** plan-gated. The change is to **authorization**: it changes who the
server lets join which pool (`mmp-change-control` §1).
**Sweep:** `PLAN-NFL-JOIN-TYPE-GUARD-SWEEPS.md`. **Review:** one codex round on the code, clean (see "Evidence"). No codex round ran on this plan text itself.

## Goal

The NFL join refuses a pool that is not an NFL season pool.

## The fault

`joinNFLPoolInternal` (`functions/src/nflPools.ts:355`) checks that the pool exists,
is not over, and has room. It never reads `type`. The `joinNFLPool` callable
(`functions/src/nflPools.ts:458`) passes any pool id straight to it.

So a signed-in person can call `joinNFLPool({ poolId })` with the id of a Squares,
Bracket, Props or Playoff pool. The server then:

1. adds the uid to that pool's `participantIds`;
2. creates a Member Record with `feeOwed` stamped from `settings.entryFee`;
3. raises `entryCount`;
4. writes the participation mirror on the user's profile;
5. writes a `POOL_STATUS_CHANGED` audit event that says "joined NFL Pool".

A person already in `participantIds` of a non-NFL pool (a real Bracket or Playoff
member) who calls it gets a Member Record made by the "already a participant" branch.

## How it was found

- Codex round 2 on the UX review branch, 2026-12-22, finding 2 (recorded as C68).
- Greptile, pull request 927, 2026-12-27, P1 security: "Server still enrolls non-NFL members."

Pull request 927 (merged 2026-12-28, `912bffbb`) removed the button from the
invitation page. The server path is still open to a direct call. App Check is
monitor-only, so a direct call needs only a signed-in account.

## Production count (G3) — read-only, run once 2026-12-28T22:42:17Z

`functions/scripts/censusNonNflMembers.mjs`, totals only, wrote nothing.

| Type | Pools | Non-NFL pools with a Member Record | Member Records | role PARTICIPANT | uid not in `participantIds` |
|---|---|---|---|---|---|
| SQUARES | 10 | 10 | 19 | 15 | 16 |
| BRACKET | 1 | 1 | 3 | 2 | 0 |
| NFL_PLAYOFFS | 2 | 2 | 2 | 0 | 2 |
| PROPS | 1 | 1 | 1 | 0 | 1 |
| NFL_PICKEM | 2 | n/a | n/a | n/a | n/a |
| NFL_SURVIVOR | 1 | n/a | n/a | n/a | n/a |

- 17 pools scanned. **0 pools have a missing or unknown type**, so the guard
  cannot refuse a real NFL pool that exists today.
- **The count cannot attribute a record to the NFL join.** Member Records on
  non-NFL pools are also written by pool creation (`lib/poolCreation.ts:251`),
  `poolExceptions.ts:523` and the migrations (`backfillMemberRecords.ts`,
  `reconcilePaymentTruth.ts`). The NFL join always adds the uid to
  `participantIds`, so the 16 Squares records whose uid is not there were not
  written by it.
- Upper bound for wrong enrollments by this path: 17 (15 Squares + 2 Bracket
  role-PARTICIPANT records). The true number is not known.

## The change

One guard, in one function, plus tests.

1. `functions/src/nflPools.ts`, `joinNFLPoolInternal`: reject when the pool's
   `type` is not one of `NFL_SEASON_TYPES` (`shared/poolTypes.ts`: `NFL_PICKEM`,
   `NFL_SURVIVOR`, `NFL_MARGIN`). A missing or unknown `type` is rejected too.
   The repo treats a missing type as `SQUARES` (`poolOps.ts`, `data.type || 'SQUARES'`),
   and `createNFLPool` always stamps a type, so fail-closed is the correct default.
2. The check runs twice: on the pre-transaction read (cheap refusal, before the
   scoring lease) and on the in-transaction read, next to `assertPoolAcceptsPlay`,
   so the decision is made on the same snapshot the writes use.
3. It runs before the "already a participant" branch, so that branch can no longer
   create a Member Record on a non-NFL pool.
4. Error: `HttpsError('failed-precondition', 'NOT_AN_NFL_POOL: ...')` with a
   sentence a person can act on. See G2.
5. No audit event is written for a refused join. A refused call writes nothing.

Not changed: `submitNFLPicksInternal`, the simulator, Firestore rules, the client,
any pool document, any existing Member Record.

## Blast radius

From the sweep (complete list of callers):

| Caller | Pool types it passes | Effect of the guard |
|---|---|---|
| `joinNFLPool` callable, from `src/components/JoinPool.tsx:90` | NFL season types only, since 927 | none |
| `joinNFLPool` callable, from an old open tab (bundle from before 927) on a non-NFL `/join/` page | any | the join is now refused with a message, where before it enrolled the person wrongly |
| `joinNFLPool` callable, direct call | any | non-NFL refused. This is the fix. |
| `simJoinMembers` (`functions/src/simHarness.ts:605`), called only by `nflSeasonSimulator.ts:180` | expected: NFL season types (it is the NFL season simulator) | none expected. Not yet proven: the simulator emulator tests must pass with the guard in. |

The NFL scorer is live (playoffs). This change is in the join path, not the
scoring path. It deploys in the same functions bundle as the scorer, so the
pull request body must say so.

## Failure scenarios

| Scenario | Result with the guard |
|---|---|
| An NFL pool document has no `type` | Join refused. Not expected: `createNFLPool` always writes `type`. A read-only production count can confirm (G3). |
| A new NFL format is added later and `NFL_SEASON_TYPES` is not updated | Join refused for that format until the list is updated. The list is the shared contract already used by `consensus.ts` and `lockRuleVersion.ts`. |
| The pool type changes between the two reads | The in-transaction check decides. |
| The guard has a defect and refuses a real NFL join | Existing emulator suites (`invitePath`, `memberRecord`, `multiEntry`, `poolSettlement`) fail. They join real NFL pools through the callable. |

## Tests

Extend existing suites. No new framework.

- **Emulator** (`functions/src/__tests__/emulator/invitePath.emulator.test.ts`, or a
  sibling file): for each of `SQUARES`, `BRACKET`, `PROPS`, `NFL_PLAYOFFS`, a missing
  type and an unknown type: the call is rejected with `failed-precondition`, and the
  pool document, the members sub-collection and the user's participation mirror are
  unchanged. For each of the three NFL types: the join still works. One case for the
  "already a participant" branch on a Bracket pool: no Member Record is created.
- **Unit**: the pure predicate, if one is extracted.
- **Mutation check**: remove the guard and confirm the new tests fail.
- All eight gates in `AGENTS.md` §2e, the audit gate in three trees, and one codex
  round on the code (`-m gpt-5.6-terra`).

## Evidence — 2026-12-28, head `d084d79c`

| Gate | Result |
|---|---|
| `npm --prefix functions run typecheck` / `run build` | exit 0 / exit 0 |
| `npm --prefix functions test` | 163 files, 2863 passed |
| `npm --prefix functions run test:emulator` | 59 files passed, 1 skipped; 1233 passed, 1 expected fail, 10 skipped. Includes the simulator suites. |
| `npm --prefix functions run test:rules` | 23/23 files passed |
| `npx tsc -b` / `npm run build` | exit 0 / exit 0 |
| `npm run lint:ratchet` | 892 warnings, cap 893 |
| `npx vitest run` | 5290 passed, 1 failed, 5 skipped. The failure is `tests/pre-commit-file-count.test.ts`, a known timing flake; rerun alone: 6 of 6 pass. |
| audit gate, three trees (npm 11.16.0) | exit 0 ×3 |
| Mutation: guard switched off | new emulator file: 7 of 10 fail. File restored. |
| Codex round 1 (`codex exec review --base origin/main`) | clean, no findings. Model `gpt-6.3-astra`: the ChatGPT login now refuses `gpt-5.6-terra` ("not supported when using Codex with a ChatGPT account"). Codex did not run the emulator suite. |
| Greptile on #947 (2026-12-28) | Security: "appears safe to merge". Two P2 findings, both absorbed: deploy by name (this section's rollout), and a test that only the in-transaction check can pass (`jtg-flip`; with that check removed it fails, 1 of 11). That new test has no codex round. |
| `security-audit` on #947 | FAILED, not caused by this diff: two new high advisories on `node-forge` 1.4.3 in `functions/package-lock.json` (GHSA-9qhm-wq3j-j774, GHSA-q5xr-2c22-5qfr). Not fixed here. |

The branch was 1 commit behind `origin/main` (`713fb20c`, docs only) when the round ran.

## Rollout

1. Kevin signs off this plan (G1 to G4). Done 2026-12-28.
2. Code + tests on this branch. Gates. Codex round. Pull request #947.
3. Kevin merges.
4. Kevin deploys **by name** (`AGENTS.md` §3: no full `--only functions` deploy
   until the CPU quota is raised). Rules do not change. The frontend does not change.

   ```
   git -C D:\march-melee-pools pull --ff-only origin main
   npm --prefix functions ci
   npx firebase deploy --only functions:joinNFLPool,functions:simJoinMembers --project gridiron-gamble-uzuqo
   ```

   **Why these two and no others.** The changed code is `assertNFLSeasonPool`
   and its two call sites, all inside `joinNFLPoolInternal`. Sweep 1 lists every
   caller of that function: the `joinNFLPool` callable and `simJoinMembers`.
   Other functions bundle `nflPools.ts` but never run the changed lines, so a
   stale revision of them behaves the same.
5. Check after deploy: `npx firebase functions:list | Select-String "joinNFLPool"`, then
   one real NFL join on a test pool still works.

Avoid deploying during a live NFL game window.

## Rollback

Revert the one commit, then deploy the same two functions by name:
`npx firebase deploy --only functions:joinNFLPool,functions:simJoinMembers --project gridiron-gamble-uzuqo`.
The guard changes no data, so there is nothing to restore.

## Out of scope

- Cleaning up wrong records that already exist in production. That is a prod-data
  mutation (kill-switch, dry-run, its own plan). It depends on G3.
- `submitNFLPicksInternal` on a non-NFL pool. It needs membership or ownership
  first. Its behaviour past that gate was not traced here.
- Whether each other format's own join checks its own pool type (sweep 3).
- App Check enforcement.
- The `/join/` page (done in 927).

## Decisions (all four approved as recommended, Kevin, 2026-12-28)

| # | Question | Decided |
|---|---|---|
| G1 | Ship the guard with no on/off switch? | Yes. A switch that defaults to off leaves the hole open, and a switch that defaults to on is not a safer state than the code itself. Rollback is a one-commit revert. |
| G2 | Error code and text | `failed-precondition`, text: "NOT_AN_NFL_POOL: This pool is not joined here. Open the pool page to enter." |
| G3 | Count wrong records in production now, read-only, totals only? | Yes, one read, before the code lands. It sizes the clean-up question and confirms no NFL pool lacks a `type`. It writes nothing. |
| G4 | When to deploy | After merge, outside a live NFL game window, as a functions-only deploy. |
