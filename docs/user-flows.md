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

`tests/e2e/bracket-pool.spec.ts` plays one pool from the wizard to the last
game. The commissioner in that test is a super admin. A second pool in the
same file has an ordinary member as its commissioner.

| Who | Flow | Where | Browser test |
|---|---|---|---|
| Commissioner | Create the pool | `/create/bracket` | yes |
| Commissioner | Set the entry limit and a password, then publish the draft | Settings tab | yes |
| Player | Join, with the wrong and the right password | Pool page | yes |
| Player | Start an entry, fill all 63 games, save a draft | Bracket builder | yes |
| Player | Is stopped when a pick or the tiebreaker is missing | Bracket builder | yes |
| Player | Submits | Bracket builder | yes |
| Player | Opens it again and changes it | Pool page | yes |
| Player | Fills and submits on a phone | Bracket builder | yes |
| Everyone | Cannot see another player's bracket before the lock; the commissioner cannot either | Pool page | yes |
| Commissioner | Marks an entry paid | Payment Ledger tab | yes, also for a commissioner who is not a super admin |
| Commissioner | Locks the pool; a late change is refused | Settings tab | yes |
| Everyone | Results arrive; scores, ranks and "most possible" change | Standings | yes |
| Everyone | The tiebreaker picks the champion | Standings | yes |
| Super admin | Prizes go to paid brackets only | No screen has a button for this | the function only |
| Commissioner | The pool closes when the season ends | Pool page | **no** |

The same file has two tests for known bugs. Each one says what should happen
and is marked as "expected to fail". When a bug is fixed, its test reports
"expected to fail, but passed": delete its `test.fail()` line in that PR.
