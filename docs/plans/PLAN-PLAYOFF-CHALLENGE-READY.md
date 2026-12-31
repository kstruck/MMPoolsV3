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
| C8 picks private before lock | done, PR 3 (task #49). See "PR 3" below |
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
privacy before lock (moved to PR 3). C9 minor items.

### PR 3 (picks private; task #49, stacked on the Side Hustle client branch)

**Classification: plan-gated** (authorization and scoring).

The pool document is `allow get: if true`, and every entry's rankings and
tiebreaker were on it. Any visitor with the link could read every pick before
the lock.

- **Where picks are while open.** `pools/{id}/playoffPicks/{entryId}` holds
  `userId`, `rankings`, `tiebreaker`, `updatedAt`. `submitPlayoffPicks` writes
  it in the same transaction as the entry. The entry on the pool document
  holds the name, the owner, the paid mark and the score: no rankings.
- **Who reads a picks document.** The player who owns it, and a super admin.
  **The commissioner does NOT**, before or after the lock: a commissioner can
  play in the pool. After the lock the pool document has the picks. No client
  writes a picks document.
- **Reveal.** When picks close the server copies each picks document onto its
  entry (`entries.<id>.rankings`, `.tiebreaker`) and sets `picksRevealed:
  true`, in one transaction that read the pool, so an entry deleted meanwhile
  does not come back. Only entries on the pool document get picks.
- **Where the reveal runs.** (1) `executeAutoLock`, in the transaction that
  sets `isLocked`. (2) `onPoolLocked`, the pool trigger, for a commissioner's
  Lock. (3) `propagateResultsToPool`, before the scores, in the same write:
  an entry is never scored without its picks. (4) `autoLockPools` also looks
  each minute for this season's pools with `picksRevealed == false` whose
  picks are closed, and reveals them. That is the repair for (2).
- **A revealed pool is closed for good.** `playoffPicksClosed` returns true
  when `picksRevealed` is true. The rules refuse a commissioner's unlock after
  the reveal, and refuse any commissioner write of `picksRevealed`.
- **Old pools.** No migration. An entry with rankings on the pool document and
  no picks document keeps them; the reveal sets the marker only. An edit of
  such an entry moves its picks to a picks document and takes them off the
  pool. `createPool` stamps `picksRevealed: false`; a pick on a pool that has
  no marker stamps it too.
- **No new index, no new function.** The new query is three equality filters.

Behaviour changes: a commissioner's Lock on a Playoff Challenge pool cannot be
undone once the picks are revealed (seconds). A wrong result saved by hand in
Super Admin reveals every pool of the season; only a console edit undoes that.
The commissioner sees no picks before the lock.

Not done here: a picks document is not removed when a pool document is deleted
(no server code deletes a pool's subcollections today; `propCards` is the same).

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
- **CLOSED in PR 3 (C8): picks were readable before lock.** The picks moved to
  a subcollection with no migration of live documents: see "PR 3" above.
- **Live state not checked:** `system/config.poolTypeFlags.NFL_PLAYOFFS`.

## Out of scope

Billing and checkout for this pool type. Moving entries to a subcollection.
Co-commissioner support for playoff pools. Any change to last season's pools.

## Addendum 2026-12-30: P12b, type the Super Bowl total by hand

**Goal.** A tie on points is broken by the actual Super Bowl total. The server
accepts that total from Super Admin (P12), but the Manage Results screen has no
box for it, so only the ESPN feed can set it. If the feed is late or wrong, a
tie stays open and the prize with it. Kevin asked for the box on 2026-12-30.

**Trigger.** Scoring: the number decides who wins a tie.

**Change.** Client only, `PlayoffResultsManager.tsx`. No schema, function or
rules change, so no functions deploy; `www` is rebuilt.

1. A box "Super Bowl total points", under the Super Bowl winners. It starts
   with the stored total of THIS season, or empty.
2. It is off until a Super Bowl winner is picked. The server drops a total with
   no winner (`manualPlayoffResults`), and a box that is ignored is a lie.
3. A whole number from 0 to 500, the server's own limits. Anything else stops
   the save with a message.
4. The total is sent ONLY when the admin changed it. Otherwise the screen could
   put back the value it loaded over one the feed stored since.
5. Empty with nothing stored: allowed, the winners are saved and the total
   waits. Empty after a stored total: refused with a message, because the
   server keeps the stored total and the admin would believe it was removed.
   Rules 3 to 5 apply only while a Super Bowl winner is picked. With none, no
   total is checked or sent, and the server clears the stored one.
6. A save that fails replaces the form with a message. The server stores the
   results before it copies them to the pools, so only a fresh read shows what
   was stored. A save that works closes the screen at once.
7. A read of the stored results that fails shows a message in place of the
   form. Before, the form opened empty, and a save then removed every stored
   winner and the total.

**Tradeoff.** The score job overwrites a hand-typed total with the feed's total
once ESPN reports the game final (`found.superBowlTotal ?? previous`). Kept: the
feed is the normal source, and a hand entry covers its absence. The screen says
so. A lasting override of a WRONG feed would need a server change; not built.

**Out of scope.** Validation of the saved field; the race between a hand save
and the score job (both write the whole results document, as before this).
