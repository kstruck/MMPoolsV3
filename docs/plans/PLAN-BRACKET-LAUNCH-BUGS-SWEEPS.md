# PLAN-BRACKET-LAUNCH-BUGS: sweeps

Run on `main` @ `b94741c6`, 2026-12-30.

## S1. Every client read of a bracket pool's entries
`grep -rnE "getBracketEntries|subscribeToBracketEntries" src`

| Site | Who | Action |
|---|---|---|
| `BracketPoolDashboard.tsx` | everybody | own entries before the lock, all after |
| `ParticipantDashboard.tsx` (Hub count) | player | own entries |
| `SuperAdmin.tsx` | super admin | none, allowed at all times |
| `utils/testing/*` | super admin test tools | none |

## S2. Every use of `entries` on the bracket page
| Use | Before the lock |
|---|---|
| pot, payouts, entry count | `pool.entryCount` |
| My Brackets, Pick History, Who to Root For, What-If, Compare, Vs Chalk, Analytics | own entries |
| Standings, All Entries | own entries, with a note |
| Poolwide Picks, Reports, Export | message until the lock |
| Payment Ledger, Entry Status, Accounting and its CSV, Settings summary, All Entries for a commissioner | roster, no picks |
| "name is taken" check | own entries, plus the roster for a commissioner |

## S3. Every place that decides a commissioner may open a bracket
`grep -n "isManager" BracketPoolDashboard.tsx`: `shouldShowBrackets`,
`handleViewEntry`, the viewer body, the print view. All four move to "super
admin, or own bracket, or locked".

## S4. Every writer that locks a BRACKET pool
`grep -rnE "isLocked: *true|status: *'LOCKED'" functions/src src`

| Writer | Sets `status`? |
|---|---|
| `autoLock.ts` `executeAutoLock` | yes, LOCKED |
| `poolParams.ts` `lockPool` | yes, LOCKED |
| `lib/lifecycle.ts` `adminCloseUpdate` | yes, COMPLETED |
| `BracketPoolDashboard.tsx` "Lock Pool Now" | yes, LOCKED |
| `SuperAdmin.tsx:835` | no, but it is the score simulator for games with quarters; it reads `pool.scores`, which a BRACKET pool does not have |

So no BRACKET pool that is really locked depends on `isLocked` alone.

`status: 'FINAL'` on a BRACKET pool: no writer (`grep -rnE "status: *['\"]FINAL" functions/src src`).
