# User flows: what a person can do in a pool, and which browser test does it

One row per thing a person does. "Browser test" means a Playwright test in
`tests/e2e/` that does it in a real page and then reads what was written. A
server rule proved only in the emulator suite is NOT counted here.

When a change touches a row, run that test. When a change adds a flow, add the
row and the test in the same PR.

## Playoff Challenge (`NFL_PLAYOFFS`)

Test file: `tests/e2e/playoff-pool.spec.ts`. One pool, from the wizard to the
Super Bowl.

| Who | Flow | Where | Browser test |
|---|---|---|---|
| Commissioner | Create the pool before the field is known | `/create/playoff` | yes, as a super admin: `PLAYOFF_CREATION_OPEN` is `false` |
| Commissioner | Create the pool as a plain member | `/create/playoff` | **no**, add it when the switch opens |
| Visitor | Is asked to sign in | `/pool/:id` | yes |
| Player | Sees "Picks open when the playoff field is set" | `/pool/:id` | yes |
| Super admin | Enters 14 teams; they reach a pool that already exists | Super Admin, Pools, Playoffs | yes |
| Player | Ranks the teams with the rank list, saves | My Picks | yes, desktop and phone size |
| Player | Is stopped when the tiebreaker is empty | My Picks | yes |
| Player | Moves a team by drag or by the arrows | My Picks | **no** |
| Player | Opens a saved entry again and changes it | My Picks | yes |
| Player | Adds a second entry; deletes an entry | My Picks | **no** |
| Everyone | Cannot see another player's picks before the lock | Leaderboard | yes |
| Commissioner | Marks an entry paid | Leaderboard | yes |
| Commissioner | Locks the pool; every pick is shown | Commissioner | yes |
| Everyone | The pool locks by itself at the lock time | none | **no** (emulator suite only) |
| Super admin | Enters winners, round by round; scores and ranks change | Super Admin, Manage Results | yes |
| Everyone | A tie is broken by the Super Bowl total | Leaderboard | **no**; the results screen has no box for the total, only the score feed sets it |

## March Madness bracket (`BRACKET`)

`tests/e2e/create-pool.spec.ts` creates a bracket pool and stops there. Every
other row is open.

| Who | Flow | Where | Browser test |
|---|---|---|---|
| Commissioner | Create the pool | `/create/bracket` | yes |
| Commissioner | Publish the draft | Pool page | **no** |
| Player | Join, with and without a password | `/join/:poolId` | **no** |
| Player | Start an entry, fill all 63 games, save a draft | Bracket builder | **no** |
| Player | Is stopped when the bracket is not complete | Bracket builder | **no** |
| Player | Submits, opens it again, changes it | Bracket builder | **no** |
| Player | Does the same on a phone | Bracket builder | **no** |
| Everyone | Cannot see another player's bracket before the lock | Pool page | **no** |
| Commissioner | Marks an entry paid | Payments | **no** |
| Commissioner | Locks the pool | Pool page | **no** |
| Everyone | Results arrive; scores, ranks and "points left" change | Standings | **no** |
| Commissioner | Pool completes; winners and prizes are right | Pool page | **no** |
