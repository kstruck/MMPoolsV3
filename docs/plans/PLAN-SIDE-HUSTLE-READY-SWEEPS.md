# PLAN-SIDE-HUSTLE-READY — sweeps

Built with grep on 2026-12-03, on the PR 1 branch. Each list is complete for
its pattern. Re-run the command to re-verify.

## Sweep 1 — every writer of `propCards`

`grep -rn "propCards" functions/src src firestore.rules` (tests, comments and the `shared/` mirror left out)

| Site | What it writes | After PR 1 |
|---|---|---|
| `functions/src/propBets.ts` `purchasePropCard` | a new card | in a transaction with the pool; keeps `entryCount` and `propCardCount` |
| `functions/src/propBets.ts` `updatePropCard` | a player's own answers, tiebreaker, name, score | in a transaction; refused when picks are closed |
| `functions/src/propBets.ts` `managePropCard` (new) | `isPaid`, `userName`, delete | in a transaction; commissioner or confirmed super admin |
| `functions/src/propBets.ts` `recomputePropScores` (from `gradeProp`) | `score` | chunks of 200, each in a transaction; a missing card is skipped |
| `functions/src/propBets.ts` `repairPropsPool` (new) | `answers` re-keyed, `email` / `userEmail` removed | one transaction per pool; nothing when it is a dry run |
| `functions/src/lib/displayName.ts` `propagateUserName` | `userName` on the cards of one uid | unchanged (Admin SDK; follows a profile name change) |
| `src/services/dbService.ts` `updatePropCard` | was `updateDoc` on the card | now calls `updatePropCard` / `managePropCard` |
| `src/services/dbService.ts` `deletePropCard` | was `deleteDoc` on the card | now calls `managePropCard` |
| `firestore.rules` `match /propCards/{cardId}` | was `allow write: if isSuperAdmin()` | `allow write: if false` |

No other client code writes the collection (`grep -rn "propCards" src` shows
reads only, and the two `dbService` writers above). The super-admin test
simulators (`src/utils/testing`) read cards and call `purchasePropCard` /
`gradeProp`; they do not write cards.

## Sweep 2 — every reader of `propCards`

| Site | Read | After PR 1 |
|---|---|---|
| `dbService.subscribeToPropCards` (`Grid.tsx`, `PropCardForm.tsx`, `PropsPoolDashboard.tsx`) | whole collection | whole collection; when refused (a player before the lock), the player's own cards |
| `dbService.subscribeToAllPropCards` (`AdminPanel.tsx`, `PoolStatistics.tsx`, `PropGradingDashboard.tsx`, `PropLeaderboard.tsx`) | whole collection | the same fallback |
| `dbService.subscribeToUserPropCards` | `where('userId', '==', uid)` | allowed by the rule for the caller's own uid. No caller in `src` |
| `dbService.subscribeToPropCard` | one document by id | allowed for the card's player, the commissioner, a super admin, and all after the lock. No caller in `src` |
| `dbService.getPropCards` (`simpleTestRunner.ts`) | whole collection | super admin tool; allowed |
| `propsSimulator.ts` | whole collection | super admin tool; allowed |
| `functions/src/statsTrigger.ts` `propsPot` | count of cards | unchanged (Admin SDK) |
| `functions/src/aiCommissioner.ts` | all cards of a PROPS pool | unchanged (Admin SDK) |
| `functions/src/migrations/backfillMemberRecords.ts` | `pool.propCards` (an array on the pool document, not this collection) | unchanged |

What a player sees before the lock changes: their own cards only. `PropStats`
("how the pool answered") is fed from the same list, so before the lock it now
shows the player's own cards. PR 2 hides it until the lock.

## Sweep 3 — every reader or writer of `pool.props` and of the lock

`grep -rln "pool\.props\|gameState\.props\|\.props?\." src functions/src`

| Site | Reads / writes | Note |
|---|---|---|
| `functions/src/poolOps.ts` `createPool` | writes `props.questions` (ids, points), `props.maxCards`, `props.enabled`, `lockDate`, `propCardCount` for `PROPS` | the server's copy at create |
| `functions/src/propBets.ts` | reads `props.questions`, `props.maxCards`, `props.enabled`; writes `props.questions` (grade), `propCardCount`, `entryCount`, `propTiebreakerActual` | callables |
| `functions/src/autoLock.ts` | reads `type`, `isLocked`, `lockDate`; writes `isLocked` | new PROPS query: two equality filters |
| `functions/src/poolParams.ts` `lockPool` | writes `isLocked` | unchanged |
| `functions/src/statsTrigger.ts` | reads `props.cost` | unchanged |
| `functions/src/aiCommissioner.ts` | reads `props` | unchanged |
| `src/components/Props/PropsManager.tsx` | WRITES `props.questions` with `dbService.updatePool` (a client write to the pool) | refused by the rules once `propCardCount > 0` |
| `src/components/admin/WizardStepSideHustle.tsx` | WRITES `props` (enabled, cost, maxCards, payouts, questions) through the manage wizard's save | the same rule; a save with the same questions passes |
| `src/components/PropsWizard/PropsWizard.tsx` | builds `props` for the old create path | PR 2 |
| `src/components/wizard/create/buildPropsPayload.ts`, `CreatePropsPool.tsx` | builds `props` and `lockDate` for `createPool` | ids, points and the lock time added |
| `AdminPanel.tsx`, `Grid.tsx`, `ManagerDashboard.tsx`, `PayoutSummaryCard.tsx`, `PoolStatistics.tsx`, `StatusCard.tsx`, `PropGradingDashboard.tsx`, `PropLeaderboard.tsx`, `PropsPoolDashboard.tsx`, `WizardStepSummary.tsx`, `utils/browseCard.ts` | read `props` | unchanged |
| `src/help/content/*.ts` | help text keys | unchanged |

No client code writes `lockDate` on a PROPS pool after create, `propCardCount`
or `propTiebreakerActual` (`grep -rn "propCardCount\|propTiebreakerActual" src`:
types only).

## Sweep 4 — every place a question id or an option index is used

`grep -rn "q\.id\|questionId\|correctOption\|answers\[" src/components/Props functions/src/propBets.ts shared/propsRules.ts`

| Site | Use | Note |
|---|---|---|
| `shared/propsRules.ts` `validatePropAnswers` | every question id is a key; the index is in range | the one check for purchase and edit |
| `shared/propsRules.ts` `scorePropCard` | `answers[id] === correctOption`, not void | the one score rule on the server |
| `functions/src/propBets.ts` `gradeProp` | finds the question by id; checks the index against its options | |
| `functions/src/propBets.ts` `repairPropsPool` | moves the old key `"undefined"` to the new id when one question had none | |
| `functions/src/poolOps.ts` `createPool` | gives ids | |
| `src/components/Props/PropCardForm.tsx:186, 319, 349, 455` | `handleSelect(q.id, optIdx)`; own score display | client copy of the score rule: `points` and `void` not read. PR 2 uses `scorePropCard` |
| `src/components/Props/PropGradingDashboard.tsx:43, 92` | `gradeProp(q.id, optIdx)`; own leaderboard sum | PR 2 uses `rankPropCards` |
| `src/components/Props/PropLeaderboard.tsx:46, 143` | own score sum | PR 2 |
| `src/components/Props/PropStats.tsx:37, 54` | `card.answers[q.id]` | read only |
| `src/components/Props/PropsManager.tsx:89, 135, 145` | `crypto.randomUUID()` for a new question; delete and edit by id | ids were already made here; the create wizard was the path with none |
