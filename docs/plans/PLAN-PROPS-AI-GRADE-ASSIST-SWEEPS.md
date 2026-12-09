# SWEEPS — PLAN-PROPS-AI-GRADE-ASSIST

Grep-built complete lists for what the plan claims. Run from the repo root on
this branch (2026-12-09). Re-run them before merge if `main` has moved.

## S1. Every server write of a question's grade

Claim: grades (`correctOption`, `void`) reach `pools/{id}.props.questions`
only through `gradeProp`; the new callable adds no write.

`Grep "props\.questions['\"]|['\"]props\.questions" functions/src` (tests excluded):

| File:line | Writer | Grades? |
|---|---|---|
| `functions/src/propBets.ts:309` | `gradeProp` (`t.update(poolRef, { 'props.questions': … })`) | YES, the one grade writer |
| `functions/src/propBets.ts:556` | `repairPropsPools` (question-id repair) | No: assigns missing ids only |

`functions/src/propGradeAssist.ts`: no hit. Also pinned by
`propGradeAssist.test.ts` "the callable source writes no grade" (no
`.set/.update/.delete/.create(`, no `runTransaction`/`batch(`, no
`gradeProp`/`recomputePropScores`/`correctOption` in the non-comment source).

## S2. Every client call that writes a grade

`Grep "dbService\.gradeProp|suggestPropGrades" src`:

| File:line | Call | Human action first? |
|---|---|---|
| `src/components/Props/PropGradingDashboard.tsx:71` | `handleGrade` → `dbService.gradeProp` | YES: option button or "Use this answer", then `toast.confirm` |
| `src/utils/testing/simulators/propsSimulator.ts:131` | super-admin Test Suite simulator | Super-admin test tool on `sim-` pools; unchanged |
| `src/components/Props/PropGradingDashboard.tsx:99` | `dbService.suggestPropGrades` | Reads only; result kept in component state |

## S3. Every caller of `generateAIResponse`

`Grep "generateAIResponse\(" functions/src` (tests excluded): 
`aiCommissioner.ts:103, 380, 467, 596`; `aiTesting.ts:155, 241, 310`;
`propGradeAssist.ts:144` (new). The new one is in a callable that declares
`secrets: [claudeApiKey]` and `timeoutSeconds: 120`, the same as the triggers
(`aiCommissioner.ts:22-24`).

## S4. Entitlement checks on Claude paths

`aiCommissioner.ts:41, 165, 445` check `billing.featuresUnlocked.aiCommissioner`.
`propGradeAssist.ts` checks the same field (super-admin bypass, as `aiTesting`
is super-admin only). No Claude path without one of the two.

## S6. Every place a Props pool's game id is set or read

`Grep "gameId" src/components/wizard/create/{CreatePropsPool,buildPropsPayload}.ts* shared/schemas/props.ts`
and `functions/src/poolOps.ts` (PROPS branch, 464-489):

| Where | What |
|---|---|
| `CreatePropsPool.tsx` `pick` | `pickedGame = { id, kickoff, league }` (form state) |
| `buildPropsPayload.ts` | sends `gameId` / `league` only from `pickedGame` |
| `shared/schemas/props.ts` | `gameId` (existing), `league` (new, enum) |
| `poolOps.ts` createPool PROPS branch | no game handling: stores as sent; the Squares link lookup (`:524`) runs only for Squares |
| `src/components/Props/propsBoard.ts:86` | `propPoolHasGame` already treats `gameId` as "has a game" (scoreboard panel) |
| `functions/src/propGradeAssist.ts` | reads `gameId` (digits only) and `league` |

Server-side `gameId` queries (`Grep "where\('gameId'"`): none, so a Props pool
with a game id does not enter any score-sync job.

## S5. Audit event type unions

`PROP_GRADES_SUGGESTED` added to both copies: `functions/src/types.ts` and
`src/types/index.ts` (next to `PROP_QUESTION_GRADED`).
