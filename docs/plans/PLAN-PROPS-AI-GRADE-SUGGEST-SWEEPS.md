# PLAN-PROPS-AI-GRADE-SUGGEST — sweeps

Deterministic greps, run 2026-12-07 on `feat/props-ai-grade-suggest`
(stacked on #842 head `25e5a21c`). Each command is the source of truth:
re-run it before relying on its table.

**GS1 — every server site that reads or writes `correctOption`**

```
git grep -n "correctOption" -- functions/src shared ':!**/__tests__/**'
```

| Site | Classification |
|---|---|
| `functions/src/propBets.ts:298` (`gradeProp`, grade) | **the only assignment.** Gains the optional `expect` guard before it. |
| `functions/src/propBets.ts:302`, `:304` (`gradeProp`, void / clear) | deletes. Unchanged. |
| `functions/src/schemas/propBets.ts` (`correctOptionIndex`) | input bound. Unchanged; `expect` is added beside it. |
| `shared/propsRules.ts:171`, `:185` and the copy in `functions/src/shared/` | readers (`propQuestionGraded`, `scorePropCard`). Unchanged. |
| `functions/src/types.ts:126` | type. Unchanged. |

The new file `propGradeSuggest.ts` must add **no** row to this table. The
invariant test in §3 of the plan pins that.

**GS2 — every caller of `gradeProp`**

```
git grep -n "gradeProp\b" -- src functions/src tests ':!functions/src/shared/**'
```

| Site | Classification |
|---|---|
| `src/services/dbService.ts:602` (`gradeProp`) | **changed**: optional fourth argument `expect`, sent only when given. |
| `src/services/dbService.ts:609` (`setPropQuestionState`) | unchanged: never sends `expect`. |
| `src/components/Props/PropGradingDashboard.tsx:65` (`handleGrade`) | unchanged: the manual grade and regrade, no `expect`. A new Accept handler is added beside it and is the only sender of `expect`. |
| `src/utils/testing/simulators/propsSimulator.ts:131` | unchanged: three arguments. |
| `functions/src/__tests__/emulator/sideHustle.emulator.test.ts` | existing tests must pass unedited; new `expect` tests are added. |
| `functions/src/__tests__/propBetsSchema.test.ts` | existing cases unchanged; `expect` cases added. |

**GS3 — every place that lists the props callables or the grade audit type**

```
git grep -n "setPropTiebreakerResult" -- . ':!docs/**' ':!HANDOFF.md'
git grep -n "PROP_QUESTION_GRADED" -- src functions/src
```

| Site | Action |
|---|---|
| `functions/src/propBets.ts:317` (`gradeProp`'s audit event) | unchanged. `PROP_QUESTION_GRADED` stays the record of a grade; the new `PROP_GRADES_SUGGESTED` is a different event and records no answer. |
| `functions/src/index.ts:14` | add the export of `suggestPropGrades` (from the new file). |
| `functions/src/types.ts:300`, `src/types/index.ts:703` | add `PROP_GRADES_SUGGESTED` to both audit-type unions. |
| `src/components/AuditLog.tsx:25`, `:122` | add the new type to the `SCORES` filter group and give it an icon. |
| `tests/props-client-invariants.test.ts` | add the invariant from the plan. |

**GS4 — can a client reach `prop_grade_usage`?**

```
git grep -n "prop_grade\|match /{document=\*\*}\|match /{path=\*\*}" -- firestore.rules
```

No match: no rule names the collection, and the rules file has no top-level
catch-all (`firestore.rules` has 59 `match` blocks, each for a named path).
Firestore denies what no rule allows, so the collection is server-only. The
plan adds a rules test that pins this, so a later catch-all cannot open it
unnoticed.

**GS5 — who can clear a pool's lock, or change `props.questions`, from a client**

Read off `firestore.rules:650–692` (the pool update rule). A manager may
change `props.questions` while the pool has no cards; the super-admin branch
skips `propsServerFieldsUnchanged()`. Both are pre-existing and are carried in
the plan (§7 and R7), not changed.

**GS6 — who writes `gameId` on a props pool** (added during the build; see the plan's §0)

```
git grep -n "set('gameId'\|gameId:" -- src/components/wizard/create src/components/PropsWizard
git grep -n "gameId" -- functions/src/propBets.ts functions/src/propGradeSuggest.ts
```

| Site | Classification |
|---|---|
| `src/components/wizard/create/buildPropsPayload.ts:72` (`gameId: v.gameId \|\| undefined`) | sends a game id **only if the form has one**. The props wizard never sets it (`CreatePropsPool.tsx` keeps `pickedGame` as form state), so a wizard-made props pool stores none. Unchanged. |
| `src/components/wizard/create/CreatePropsPool.tsx` | no `set('gameId'`. Pinned by `tests/props-client-invariants.test.ts`. Unchanged. |
| `functions/src/propGradeSuggest.ts` | **reads** `pool.gameId` only to refuse a different game on a pool that stores one. Never writes it. |
| `functions/src/propBets.ts` | no use of `gameId`. The fingerprint guard does not depend on it. |
