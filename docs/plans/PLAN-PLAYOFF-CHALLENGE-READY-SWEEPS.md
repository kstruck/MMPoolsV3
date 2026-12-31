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

## Sweep 4 (PR 3) — every reader or writer of an entry's `rankings` or `tiebreaker`

`grep -rnE "\.rankings|rankings[,:]|'rankings'|\.tiebreaker\b|'tiebreaker'|tiebreaker:" functions/src src shared --include=*.ts --include=*.tsx`
(tests, the `functions/src/shared` mirror, and the NFL, bracket and props files left out)

| Site | Reads or writes | After PR 3 |
|---|---|---|
| `functions/src/playoffPools.ts` `submitPlayoffPicks` | writes picks | writes the picks document; removes `rankings` and `tiebreaker` from the entry on an edit |
| `functions/src/playoffPools.ts` `managePlayoffEntry` delete | removes the entry | also deletes the picks document |
| `functions/src/playoffPools.ts` `propagateResultsToPool` | scores | reveals first, in the same write |
| `functions/src/lib/playoffSeason.ts` `playoffPoolUpdate` | reads `entry.rankings` to score | given the pool as it is after the reveal |
| `functions/src/lib/playoffSeason.ts` `playoffRevealUpdate` | writes `entries.<id>.rankings`, `.tiebreaker` | new: the one writer of picks to the pool document |
| `functions/src/lib/playoffPicks.ts` | reads picks documents | new |
| `functions/src/autoLock.ts`, `statsTrigger.ts` | call the reveal | new |
| `functions/src/schemas/playoffEntries.ts` | input schema | unchanged |
| `shared/playoffRules.ts` `scorePlayoffEntry`, `rankPlayoffEntries` | read rankings and tiebreaker | already take `undefined`; unchanged |
| `playoffBoard.ts` `buildPlayoffLeaderboard` | reads both, optional | unchanged; an entry with no rankings shows 0, and there is no result before the reveal |
| `PlayoffDashboard.tsx` my entries (tiebreaker, Top Picks) | reads both | from the player's own picks documents (`ownEntriesWithPicks`) |
| `PlayoffDashboard.tsx` leaderboard eye and tiebreaker | reads both | shown only when picks are closed and the entry has rankings |
| `PlayoffDashboard.tsx` view modal | reads both | opens only from the eye; `?.` on rankings |
| `RankingForm.tsx` | reads the entry being edited | takes `ownEntry` from the page |
| `dbService.ts` `subscribeToMyPlayoffPicks` | reads picks documents | new |
| `src/utils/testing/simulators/playoffSimulator.ts`, `simpleTestRunner.ts` | super-admin test tools; write whole entries to a pool | unchanged: an entry with rankings and no picks document is left as it is |

No other server code reads an entry's rankings: `reminders.ts`, `userProfile.ts`
and `simHarness.ts` do not.

## Sweep for P12b (2026-12-30): every read and write of the total

`grep -rn "superBowlTotal" functions/src src shared --include=*.ts --include=*.tsx` (tests left out)

| Site | Reads or writes | After P12b |
|---|---|---|
| `functions/src/schemas/tournamentAdmin.ts` | input: whole number, 0 to 500, optional | unchanged |
| `functions/src/lib/playoffSeason.ts` `manualPlayoffResults` | the sent total, else the stored one; none without a winner | unchanged |
| `functions/src/lib/playoffSeason.ts` `readStoredPlayoffResults`, `playoffPoolUpdate` | read; copy to each pool | unchanged |
| `functions/src/lib/playoffEspn.ts`, `playoffPools.ts` `checkPlayoffScores` | the feed's total wins when it has one | unchanged |
| `functions/src/playoffPools.ts` `saveAndPropagateResults` | the one writer of the results document | unchanged |
| `functions/src/poolOps.ts` create | removes a total sent by a client | unchanged |
| `src/components/PlayoffPool/PlayoffDashboard.tsx`, `playoffBoard.ts` | read from the pool, rank ties | unchanged |
| `src/components/PlayoffPool/PlayoffResultsManager.tsx` | nothing | reads the stored total, sends a changed one |
