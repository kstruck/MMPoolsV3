# PLAN-NFL-JOIN-TYPE-GUARD — sweeps

Built 2026-12-28 on `origin/main` at `912bffbb`. Each list is the complete output
of the command shown, minus tests and the generated `functions/src/shared/` mirror.

## Sweep 1 — every caller of the NFL join

```
grep -rn "joinNFLPoolInternal\|joinNFLPool\b" functions/src functions/scripts src scripts \
  --include=*.ts --include=*.tsx --include=*.mjs | grep -v "__tests__\|\.test\.\|functions/src/shared"
```

Code sites (comments left out):

| Site | What it is |
|---|---|
| `functions/src/nflPools.ts:355` | `joinNFLPoolInternal`, the function to guard |
| `functions/src/nflPools.ts:458-462` | `joinNFLPool` callable. `validated`, App Check `monitor`. Calls the internal function with the caller's uid. |
| `functions/src/index.ts:72` | export of the callable |
| `functions/src/simHarness.ts:28`, `:605` | `simJoinMembers`. Sim-run scoped (`getVerifiedSimPool` checks `simRunId`, not `type`). |
| `src/services/dbService.ts:2193-2200` | client wrapper `dbService.joinNFLPool` |
| `src/components/JoinPool.tsx:90` | the only client call of the wrapper. Guarded by `joinsOnJoinPage` since 927. |

No script in `functions/scripts` or `scripts` calls it today.

Client callers of `simJoinMembers`:

```
grep -rn "simJoinMembers" src functions/src --include=*.ts --include=*.tsx | grep -v __tests__
```

Only `src/utils/testing/simulators/nflSeasonSimulator.ts:180` (the NFL season simulator).

## Sweep 2 — the type list to reuse

```
grep -rn "NFL_PICKEM.*NFL_SURVIVOR\|isNFLSeasonPoolType\|NFL_SEASON_TYPES" functions/src shared --include=*.ts
```

- `shared/poolTypes.ts`: `NFL_SEASON_TYPES` = `NFL_PICKEM`, `NFL_SURVIVOR`, `NFL_MARGIN`; `isNflSeasonType`. Canonical.
- Already imported server-side by `consensus.ts:18`, `lib/lockRuleVersion.ts:16`, `migrations/backfillProfileData.ts:5`.
- Parallel copies exist (`lib/aiLockFacts.ts:366`, `billing.ts:381`, `lib/banter.ts:69`). Not touched here.

The guard uses `NFL_SEASON_TYPES` from `./shared/poolTypes`. No new list.

## Sweep 3 — other server paths that add a uid to `participantIds`

```
grep -n "arrayUnion(uid)\|arrayUnion(ctx" functions/src/*.ts
```

| Site | Format (read from the file name, not traced) |
|---|---|
| `functions/src/nflPools.ts:347` | NFL (`stageEnrollment`, used by the join and the implicit join) |
| `functions/src/bracketEntries.ts:119`, `functions/src/bracketPools.ts:428` | Bracket |
| `functions/src/participant.ts:280`, `:371` | shared participant flows |
| `functions/src/playoffPools.ts:307` | Playoff |

These are not changed. Whether each checks its own pool type was **not** swept
here. It is a separate question from this plan.

## Sweep 4 — existing tests that join through this path

```
grep -rln "joinNFLPoolInternal\|joinNFLPool" functions/src/__tests__ tests src/__tests__
```

`emulator/invitePath`, `emulator/memberRecord`, `emulator/multiEntry`,
`emulator/poolSettlement`, `memberRecord.plan.test.ts`, `nflPickMembership.test.ts`,
`nflPoolsSchema.test.ts`, `securityHardening.test.ts`,
`tests/callable-correlation-coverage.test.ts`, `src/__tests__/joinPoolNonNfl.dom.test.tsx`.

These must stay green with the guard in. Any fixture among them that joins a pool
without an NFL `type` will fail and must be read before it is changed: it would
show a real caller this sweep missed.

## Verified after the code landed (2026-12-28)

- The simulator: the full emulator suite, simulator suites included, passes with
  the guard in (59 files passed).
- Production: 0 pools with a missing or unknown type. Member Record counts are in
  the plan; they cannot be attributed to this path.

## Sweep 5 — other writers of Member Records (why the count cannot attribute)

`lib/poolCreation.ts:251`, `poolExceptions.ts:523`, `setPaidStatus.ts:34`,
`migrations/backfillMemberRecords.ts:260`, `migrations/reconcilePaymentTruth.ts:292/411/627`.
