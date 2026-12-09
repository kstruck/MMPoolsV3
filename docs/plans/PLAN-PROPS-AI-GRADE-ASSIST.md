# PLAN — Side Hustle AI grading helper (Claude proposes, the commissioner grades)

**Status:** built on this branch, NOT merged, NOT deployed. Waiting for Kevin.
**Decision:** Kevin, 2026-12-07: "go with 2" (option 2 = AI proposes, human accepts).
**Depends on:** #842 (the AI Commissioner provider is Claude, `CLAUDE_API_KEY`,
`claude-haiku-5-5`). This branch is cut from `main` at `be471fa6`, which has #842 in it.
**Class:** plan-gated (Rule 3, **scoring**). It touches no money, authz model,
rules, or production data, but what it proposes BECOMES a score once accepted.

Companion files: `PLAN-PROPS-AI-GRADE-ASSIST-REVIEW-LOG.md`,
`PLAN-PROPS-AI-GRADE-ASSIST-SWEEPS.md`, `docs/runbooks/props-ai-grade-assist-deploy.md`.

## 1. Goal

Side Hustle (props) questions are graded only by hand today: the commissioner
opens the grading screen and clicks the right option for every question
(`gradeProp`). Cut that work by having Claude read the final game facts and
propose an answer for each question, **without removing the human check**.

**The invariant:** no grade is written without a commissioner action. Claude's
output is a proposal shown on one screen; a grade is written only by
`gradeProp`, and only after the commissioner presses "Use this answer" (or an
option by hand) and confirms the dialog.

## 2. Design

### Server: `suggestPropGrades` (new callable, `functions/src/propGradeAssist.ts`)

Input `{ poolId }` (zod `strictObject`). In order:

1. Read the pool (one plain read, no transaction: nothing is written).
2. Caller must be the pool's owner/manager or a confirmed super admin
   (`isPropsCommissioner`, the same check `gradeProp` uses; now exported).
3. Pool must have props (`poolHasProps`).
4. Picks must be closed (`propPicksClosed`), the same rule `gradeProp` holds.
5. The pool must have the **AI Commissioner add-on**
   (`billing.featuresUnlocked.aiCommissioner === true`), the entitlement the
   other Claude triggers check. A confirmed super admin may bypass it to test.
6. The pool must be linked to an ESPN game (`gameId`, digits only). League is
   `pool.league` (`college`/`ncaa` → college football, else NFL).
7. Fetch ESPN `summary?event=<gameId>` from `ESPN_SITE_API` (10 s timeout,
   one try). Build the facts (`buildPropGameFacts`): teams, final score, score
   by period, scoring plays, team box-score stats, player stat lines. Every
   list is capped (`FACT_LIMITS`). **Refuses unless ESPN says the game is final.**
8. Ask Claude (`generateAIResponse`, structured output `SUGGESTION_SCHEMA`):
   for each question `{questionId, optionIndex (-1 = cannot tell),
   confidence high|medium|low, reason}`. Only the facts and the questions are
   sent; **no card, no player name from the pool, no email**.
9. Check the answer (`sanitizeSuggestions`): unknown question ids, duplicates,
   non-integer or out-of-range indexes are dropped or turned into "could not
   tell"; output is exactly one entry per question in pool order.
10. Write ONE audit line (`PROP_GRADES_SUGGESTED`, counts only, "Nothing was
    graded") and return `{ suggestions, gameStatus }`.

It writes **nothing** to the pool document or `propCards`. `secrets:
[claudeApiKey]`, `timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS` (120): the
provider call's own 50 s deadline plus the ESPN read fit inside it.

### Create wizard: a stand-alone Props pool now stores its picked game

Found in review (round 0, finding 1): the stand-alone Props wizard kept the
picked game in form state only and sent no `gameId` (pinned by
`tests/props-client-invariants.test.ts`, "sends no game id: a props pool is
graded by hand, not from the score feed"). Without a game id the helper can
work only for props ADD-ONS on linked Squares pools. So:

- `CreatePropsPool.pick` stores `league` in `pickedGame`;
- `buildPropsPayload` sends `gameId: pickedGame.id` and `league` (`nfl` |
  `college`) when a game was picked; a typed matchup sends neither;
- `propsCreateInputSchema` accepts `league: 'nfl' | 'college'` (it already
  accepted `gameId`; `createPool` stores both as sent for a PROPS pool);
- the invariant test is reworded: the id travels only through `pickedGame`.

**This reverses the reasoning of the 2026-12-04 wizard change** ("no game id is
stored on the pool"). Grading is still by hand, which was that comment's
premise; the id is now needed for the helper to read the box score. It is open
question 2. **Pools created before this ships have no game id** and get "This
pool is not linked to a game… Grade by hand." No backfill in this PR.

### Client: `PropGradingDashboard`

- A "Suggest answers with Claude" button above the questions, off while picks
  are open.
- Proposals live in component state only (not saved anywhere). Under each
  question: "Claude suggests: X (confidence)" + the reason + **"Use this
  answer"**, or "Claude could not tell from the box score." with no button.
- "Use this answer" calls the existing `handleGrade(q.id, index)`: the same
  confirm dialog and the same `gradeProp` call as a hand grade. Cancel = no write.
- There is deliberately **no "accept all"**. Kevin's wording was "accepts or
  changes each one".
- The index is re-checked against the question's current options before the
  button is offered.

## 3. Key decisions and tradeoffs

| Decision | Why | Cost |
|---|---|---|
| Synchronous callable, no request document | Nothing to store; no new collection, no rule change, nothing to clean up | A reload loses the proposals (ask again; one Haiku call) |
| Return proposals, never write them | The invariant holds by construction: the callable has no write path to grades, and a test pins it | none |
| Gate on the AI Commissioner add-on | It is the paid Claude feature; keeps the bill tied to pools that paid for AI | Pools without the add-on do not see it work (see open question 1) |
| ESPN box score only, refuse until final | A proposal mid-game is a guess; facts outside the feed are not "verified" | Questions about things not in the box score (anthem length, coin toss, Gatorade colour) come back "could not tell" |
| No tiebreaker suggestion | Keeps the first version to option questions; the tiebreaker is one typed number | The commissioner still types it |
| Haiku 5.5, fixed (from #842) | The model choice is #842's; a different model is its own review | none |

## 4. Risks

- **Wrong proposal accepted without reading.** Mitigated by: confidence and
  reason shown, a confirm dialog per question, no accept-all, and a grade can
  be cleared or changed (every card re-scored) as today.
- **ESPN shape drift.** Extraction is defensive (missing fields read as empty);
  the worst case is thin facts and more "could not tell".
- **Prompt injection via question text.** The question text is written by the
  same commissioner who reads the output, and the output can only be an index
  into that question's own options. No other effect is possible.
- **Cost abuse.** Callable is commissioner-only, after lock, add-on-gated,
  one Haiku call per press.

## 5. Open questions for Kevin

1. **Entitlement.** Built as: needs the AI Commissioner add-on (super admin
   bypass). The other choice is "every Props pool". One line in
   `runSuggestPropGrades` either way.
2. **Storing the picked game on a stand-alone Props pool** (see "Create
   wizard" above). Reverses the 2026-12-04 "no game id on the pool" choice.
   Without it the helper works only on Squares add-ons. If you say no: revert
   the four wizard/schema/test edits; the helper still works for add-ons.
3. **Older Props pools** have no game id. Want a super-admin "link game" for
   them later? Not built.

## 6. Out of scope

Tiebreaker value suggestion; auto-grading of any kind; saving proposals;
non-ESPN fact sources; non-football leagues; a Playoff Challenge or bracket
equivalent.

## 7. Phases and evidence

1. Pure helper + tests (`functions/src/lib/propGradeAssist.ts`). Done.
2. Callable + export + schema + audit type. Done.
3. Grading screen + DOM test. Done.
4. Gates, sweep, review log. See the companion files and the PR body.
5. Deploy: `docs/runbooks/props-ai-grade-assist-deploy.md` (Kevin).
