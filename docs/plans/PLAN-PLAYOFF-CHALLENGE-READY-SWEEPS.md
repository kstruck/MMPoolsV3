# PLAN-PLAYOFF-CHALLENGE-READY — sweeps

Built with grep on 2026-12-02, on the PR 1 branch. Each list is complete for
its pattern. Re-run the command to re-verify.

## Sweep 1 — every server reader or writer of the playoff season state

`grep -rn "playoff_results\|config/playoffs\|'NFL_PLAYOFFS'\|\"NFL_PLAYOFFS\"" functions/src --include=*.ts` (tests and the `shared/` mirror left out)

| Site | What it does | Season-scoped? |
|---|---|---|
| `playoffPools.ts` `seasonPlayoffPools` | the one pool query for results and team saves | yes, filters on `season` |
| `playoffPools.ts` `saveAndPropagateResults` | writes `system/playoff_results` with `season` | yes |
| `playoffPools.ts` `updateGlobalPlayoffResults` | reads the stored results | yes, `readStoredPlayoffResults` |
| `playoffPools.ts` `checkPlayoffScores` | reads the stored results | yes |
| `playoffPools.ts` `syncTeamsToSeasonPools` | reads the stored results for eliminated marks | yes |
| `playoffPools.ts` `onPlayoffConfigUpdate`, `syncPlayoffPools` | read `config/playoffs` | yes, `seasonPlayoffTeams` |
| `playoffPools.ts` `submitPlayoffPicks`, `managePlayoffEntry` | type check on one pool | one pool; not a fan-out |
| `poolOps.ts` `createPool` | reads `config/playoffs`, stamps `season` | yes |
| `autoLock.ts` `autoLockPools` | locks unlocked pools whose `lockDate` has come | yes, filters on `season` (codex r3: the job runs every minute, so it must not read old pools for ever). It writes `isLocked` only |
| `reminders.ts:227`, `:279` | reminder dispatch | unchanged by this plan |
| `billing.ts:382`, `stripe.ts:442`, `statsTrigger.ts:136`, `lib/featureFlags.ts:16`, `types.ts` | pricing key, stats, flag, types | unchanged by this plan |

## Sweep 2 — every client write to a playoff pool or to the season state

`grep -rn "updatePool(\|savePlayoffConfig\|updateGlobalPlayoffResults\|syncPlayoffPools\|managePlayoffEntry\|submitPlayoffPicks" src/components/PlayoffPool src/services/dbService.ts src/components/SuperAdmin.tsx`

| Site | Write | Path | After P6 |
|---|---|---|---|
| `PlayoffDashboard.tsx:559` | `{ isLocked }` | direct `updatePool` | still allowed (rules test C) |
| `PlayoffDashboard.tsx:248`, `:391`, `:408` | delete, mark paid | `managePlayoffEntry` callable | unaffected by rules |
| `RankingForm.tsx:156` | picks | `submitPlayoffPicks` callable | unaffected by rules |
| `PlayoffResultsManager.tsx:75`, `:104` | results | `updateGlobalPlayoffResults` callable | unaffected by rules |
| `dbService.ts` `savePlayoffConfig` | `config/playoffs` | direct, super admin only | now writes `season` |
| `SuperAdmin.tsx:3247` | team sync | `syncPlayoffPools` callable | unaffected by rules |
| `SuperAdmin.tsx:909`, `:1009` | generic pool edits by a super admin | direct `updatePool` | super-admin branch, unchanged |

No client code writes `entries`, `results`, `teams`, `superBowlTotal` or
`season` on a pool directly. So P6 breaks no existing screen.

## Sweep 3 — every round-multiplier default or fallback

`grep -rn "roundMultipliers" src functions/src --include=*.ts --include=*.tsx` (tests, help content and the `shared/` mirror left out)

| Site | Value | Status |
|---|---|---|
| `functions/src/lib/playoffSeason.ts` | `resolveRoundMultipliers` | PR 1 |
| `CreatePlayoffPool.tsx:63` | 1/2/3/4 literal default | same values as the shared default |
| `PlayoffDashboard.tsx:72` | `|| 1` every round | PR 2 (C4) |
| `PlayoffDashboard.tsx:458-461` | `?? 1 / 2 / 4 / 8` | PR 2 (C4) |
