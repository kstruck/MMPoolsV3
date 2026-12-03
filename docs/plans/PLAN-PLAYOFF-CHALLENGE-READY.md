# PLAN-PLAYOFF-CHALLENGE-READY

Written 2026-12-02 by Claude, at Kevin's direction: "fix everything that needs a
fix in order for the pool to be ready to go." ACP board tasks #43 (server) and
#44 (client).

**Classification (mmp-change-control §1): plan-gated.** It changes
authorization (`firestore.rules`, who may write an entry), scoring (how a
ranking is checked and scored) and production data (which pools a result or a
team save reaches). It does not touch money: Stripe and the billing path are
unchanged.

**Sign-off:** Kevin asked for this work to be done overnight without stopping
and said "I will approve anything that needs approval." The plan and the code
are in one pull request; his merge is the sign-off. Nothing here is deployed by
the author.

## Implementation status

| Item | Status |
|---|---|
| P1 entry ownership and entry id | done, PR 1 |
| P2 full-ranking check | done, PR 1 |
| P3 lock at the lock time (server, auto-lock job, required at create) | done, PR 1 |
| P4 teams stamped by the server at create | done, PR 1 |
| P5 season scope for results and team saves | done, PR 1 |
| P6 rules: entries, results, teams, tiebreaker total, season, lock time | done, PR 1 |
| P7 scores written per field, in chunks | done, PR 1 |
| P8 score feed asks for each playoff week by name | done, PR 1 |
| P9 eliminated teams marked from results | done, PR 1 |
| P10 emails escape user text | done, PR 1 |
| P11 one multiplier default; whole numbers of 1 or more | done: server and wizard PR 1, pool page PR 2 |
| P12 tiebreaker: the actual Super Bowl total is stored | done: stored PR 1, leaderboard rank PR 2 |
| C1 to C7, C9 client items | done, PR 2 (task #44) |
| C8 picks private before lock | NOT done; ACP task #49, a PR of its own |
| `PLAYOFF_CREATION_OPEN` | `false` in PR 2. Kevin flips it to sell (a one-line PR and a `www` rebuild) |

## Goal

The NFL Playoff Challenge (`type: 'NFL_PLAYOFFS'`) is safe to sell for the
playoffs of the 2026 season (January and February 2027).

## What the review found (2026-12-02, read from code)

1. Any signed-in user could overwrite any entry by sending its `entryId`, and a
   made-up `entryId` skipped the entry caps and the free-plan cap.
2. A ranking was not checked as a ranking: the top value on every team was
   accepted.
3. Nothing closed picks at the lock time. Only the commissioner's button did.
4. A new pool was stamped with a fixed 2023-24 team list by the wizard.
5. Results and team saves were written to every Playoff pool ever made, and the
   score job continued from whatever last season left in `system/playoff_results`.
6. A commissioner could write entries, results and teams from a browser.
7. The score job read only ESPN's current week.
8. Three different default multiplier tables.
9. The tiebreaker was collected and never used.

## Approach

### PR 1 (server; this PR)

- **P1.** `submitPlayoffPicks`: an `entryId` must match `^[A-Za-z0-9_-]{1,200}$`
  and name an existing entry whose `userId` is the caller. An edit writes only
  `rankings`, `tiebreaker`, `entryName`, `userName`, `submittedAt`. All checks
  run inside the transaction. Adds the pool-wide `maxEntriesTotal` check.
- **P2.** `validatePlayoffRankings` (`shared/playoffRules.ts`): every pool team
  exactly once, values a permutation of 1..N. No teams means no picks.
- **P3.** `playoffPicksClosed`: closed when `isLocked`, when `now >= lockDate`,
  or when any result exists (the pool's own, or the season's document, read
  in the same transaction). `autoLockPools` locks due `NFL_PLAYOFFS` pools of
  this season (three equality filters, no new index). Picks also need the
  complete 14-team field. `createPool` requires a `lockDate` in
  the future.
- **P4.** `createPool` sets `season`, `teams` (this season's `config/playoffs`,
  else none), `results: {}`, `entries: {}`. The wizard sends no teams.
- **P5.** `playoffSeasonFor(now)`: January to July belong to the year before.
  `system/playoff_results` and `config/playoffs` carry `season`. A document of
  another season, or with none, reads as empty. Results and team saves reach
  only pools whose `season` matches.
- **P6.** `playoffServerFieldsUnchanged()` in `firestore.rules`.
- **P7.** One `totalScore` field per entry; 400 pools per batch. The score
  job brings the pools in line on every run that has a stored result, so a
  run that failed part-way is repaired by the next one.
- **P8.** `scoreboard?seasontype=3&week={1,2,3,5}&dates={season}` each run;
  events of another season are skipped.
- **P9.** Losers from the feed, plus every non-winner of a complete round.
- **P10.** `escapeHtml` on names in both emails.
- **P11.** `DEFAULT_ROUND_MULTIPLIERS` 1/2/3/4; schema `int().min(1).max(100)`.
- **P12.** `superBowlTotal` on the results document and on each pool.

### PR 2 (client; task #44, stacked on PR 1)

C1 remove the hardcoded Wild Card schedule. C2 a `PLAYOFF_CREATION_OPEN` switch
for the create card and the route. C3 leaderboard ranks with
`rankPlayoffEntries`. C4 pool page uses `resolveRoundMultipliers`. C5 marketing
and help copy. C6 "Reset Default Teams" removed. C7 wizard parity. C8 picks
privacy before lock (see open questions). C9 minor items.

## Key decisions and tradeoffs

- **Season as the boundary, not a "closed" flag.** Last season's pools are left
  exactly as they are. No migration, so no prod-data mutation outside the
  normal flow. Cost: a pool with no `season` field is never scored again.
  Checked: `createPool` now always stamps it.
- **The server fallback multiplier changes from 10/12/15/20 to 1/2/3/4.** It is
  used only by a pool with no stored multipliers. Such a pool can only be an
  old one, and old pools are no longer rescored.
- **Picks close at the first result even when unlocked.** The commissioner
  keeps the Lock and Unlock button; unlocking after kickoff reopens nothing.
- **Teams may be empty at create.** Pools are sold in December; the field is
  known in January. Picks are refused until the field is saved.
- **`calculatePlayoffScores` stays.** It is a no-op with no caller. Removing
  the export makes the next deploy ask to delete a function; not worth a prompt.
- **Entry edits no longer reset `totalScore`.** Picks are closed once any
  result exists, so a score is always 0 while an edit is possible.

## Risks and open questions

- **Deploy order.** Functions before rules, as always. PR 1's small client
  edits (wizard sends no teams, saved config carries the season, results
  manager loads this season only) need a `www` rebuild in Coolify. Until then:
  the old wizard still works (the server ignores its teams) unless the lock
  date is blank, which the server now refuses with a message.
- **`config/playoffs` in production has no `season` today** (not read; inferred
  from `dbService.savePlayoffConfig` never writing one). So after deploy, new
  pools get no teams until Kevin saves the Playoff Challenge Configuration
  once with the new `www`. That is the intended behaviour.
- **OPEN (C8): picks are readable before lock.** Entries live in a map on the
  pool document, and `allow get: if true`. Closing it needs entries moved to a
  subcollection: a data migration of live documents. Not in these two PRs
  unless a no-migration way is found; it will be listed as an open finding.
- **Live state not checked:** `system/config.poolTypeFlags.NFL_PLAYOFFS`.

## Out of scope

Billing and checkout for this pool type. Moving entries to a subcollection.
Co-commissioner support for playoff pools. Any change to last season's pools.
