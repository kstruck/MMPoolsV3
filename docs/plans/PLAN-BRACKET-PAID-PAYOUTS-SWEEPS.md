# PLAN-BRACKET-PAID-PAYOUTS: sweeps

Run 2026-12-15 on `b462efce`. Re-run a command before you rely on its table.

**S1: every caller of the finalizer**

```
git grep -n "finalizeTournamentPayouts" -- src functions/src
```

| Site | Classification |
|---|---|
| `functions/src/bracketScoring.ts` | the callable: **changes** |
| `functions/src/index.ts` | export, no change |
| `functions/src/schemas/bracketScoring.ts` and its unit test | input shape, no change |
| `poolPot.emulator.test.ts` | the pinned defect: **becomes a normal test** |
| `src/` | no match: no screen calls it |

**S2: every reader and writer of the recorded award**

```
git grep -nE "amountWon|isWinner" -- src functions/src shared
```

| Site | Classification |
|---|---|
| `functions/src/bracketScoring.ts` | the only writer: **changes** |
| `functions/src/types.ts`, `src/types/index.ts` | type fields, no change |
| `functions/src/backfill.ts` | a local variable from `rank === 1`; not this field |
| `BracketBuilder/*`, `Grid.tsx`, `SuperAdmin.tsx` | game, square and theme props with the same name; not this field |

**S3: every place that sizes a bracket pot**

```
git grep -nE "entries\.length \* pool\.settings|paidStatus === 'PAID'|potBreakdown\(" -- src functions/src
```

| Site | Basis |
|---|---|
| `bracketScoring.ts` finalizer | paid entries, charity not taken off: **changes (D2)** |
| `statsTrigger.ts` `calculatePoolPot` | paid entries (also accepts a `paid: true` field), charity taken off |
| `PayoutsPanel.tsx` | every entry, charity taken off |
| `BracketPoolDashboard.tsx` pot tile and commissioner totals | every entry; the place prizes do not take charity off |
| `BracketPoolDashboard/PaymentLedger.tsx` | collected = paid; expected = every entry |

The command prints more lines than this table. The rest are not bracket pots:
paid badges and toggles (`BracketPoolDashboard.tsx`, `StandingsTable.tsx`,
`SuperAdmin.tsx`), paid counts and dues (`ManagerDashboard.tsx`,
`ParticipantDashboard.tsx`, `poolRoster.ts`), NFL screens, NFL dues code and
migrations.

**S4: every writer of a bracket entry's paid flag**

```
git grep -nE "paidStatus:|\bpaid: " -- functions/src/bracketEntries.ts functions/src/bracketOps.ts
```

`bracketEntries.ts` writes `UNPAID` on create. `bracketOps.ts` writes `PAID` or
`UNPAID`. Neither writes `paid: true`, so the finalizer reads `paidStatus` only.
