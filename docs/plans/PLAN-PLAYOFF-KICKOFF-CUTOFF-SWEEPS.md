# PLAN-PLAYOFF-KICKOFF-CUTOFF: sweeps

Run 2026-12-31 at `2aefd9de`. The commands are the source of truth. Run them again
before the code PR.

## S1. Every place that decides or shows a playoff pool's lock time

```
git grep -nE "playoffPicksClosed|picksClosedInTransaction|playoffLockDue|lockDate" -- functions/src shared src firestore.rules
```

| Site | Use | Result |
|---|---|---|
| `shared/playoffRules.ts:164` `playoffPicksClosed` | the one picks-closed rule | change: use `playoffLockAt` |
| `functions/src/poolOps.ts:426-444` | creation | change: rule A |
| `functions/src/lib/playoffPicks.ts:64` | picks, edits, deletes, reveal | no edit; follows the rule |
| `functions/src/playoffPools.ts:116` | scoring reveal | no edit; follows the rule |
| `functions/src/playoffPools.ts:211,454` | submit, a member's delete | follows the rule; add the second time check |
| `functions/src/autoLock.ts:164` | locks at `lockDate` | change: pass `playoffLockAt(pool)` |
| `functions/src/autoLock.ts:201` | reveal repair | no edit; follows the rule |
| `functions/src/reminders.ts:341` | reminder 2 hours before the lock | change |
| `functions/src/lib/aiLockFacts.ts:165,384` | the lock time the AI states | change for playoff pools only |
| `src/components/PlayoffPool/PlayoffDashboard.tsx:189,191,546` | shows the lock time | change |
| `src/components/ParticipantDashboard.tsx:439` | shows the lock time | change |
| `src/utils/poolSport.ts:185,187` | lock time on pool cards | change for playoff pools only |
| `src/components/PlayoffPool/RankingForm.tsx:53` | closes the form | no edit; follows the rule |
| `shared/propsRules.ts:127,133` | props pools | keep: `playoffLockDue` itself must not change |
| `firestore.rules:612-615` | a manager may move `lockDate` | keep (plan §3) |

## S2. Every way a playoff pool, or its lock time, is written

```
git grep -nE "collection\(['\"]pools['\"]\)\.(add|doc\(\))" -- functions/src
git grep -n "lockDate" -- functions/src/lib/poolUpdate.ts
```

| Path | Result |
|---|---|
| `createPool` | the only creator of this type; the rules refuse a client create |
| `createNFLPool` (`nflPools.ts:143`), `createBracketPool` (`bracketPools.ts:103`) | other types |
| `updatePoolSettings` | `lib/poolUpdate.ts` does not name `lockDate`; an unknown key is refused |
| Direct write by a manager | allowed by the rules while the lock is in the future: way 3 |
| Direct write by a super admin | allowed, any value; rule B still caps it |

## S3. Every live function that runs the changed code

```
git grep -lE "playoffRules|lib/playoffPicks|lib/playoffSeason|aiLockFacts" -- functions/src
```

| Module | Functions |
|---|---|
| `poolOps.ts` | `createPool` |
| `playoffPools.ts` | `submitPlayoffPicks`, `managePlayoffEntry`, `updateGlobalPlayoffResults`, `checkPlayoffScores` |
| `autoLock.ts` | `autoLockPools` |
| `statsTrigger.ts` | `onPoolLocked` (reveal) |
| `reminders.ts` | `runReminders` |
| `aiCommissioner.ts` | `onAIRequest` |

Not on the list, because they load the file but do not run the changed rule:
`calculatePlayoffScores` (only answers), `onPlayoffConfigUpdate` and
`syncPlayoffPools` (copy teams), `onWinnerUpdate` and `onWeeklyRecapCreated`.

`shared/propsRules.ts` imports `playoffLockDue` and `playoffMillis`. Neither
changes, so the Side Hustle functions are not on the list.

## S4. Tests that depend on today's date

`functions/src/__tests__/emulator/playoffChallenge.emulator.test.ts:39,75,106` uses
the current season and a lock time counted from now. `tests/e2e/playoff-pool.spec.ts`
and `tests/e2e/create-pool.spec.ts:109` create through the wizard on the real date. The other tests that name
`NFL_PLAYOFFS` write a pool document directly or call a pure function.
