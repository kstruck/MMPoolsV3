# Deploy runbook — Side Hustle AI grading helper (`suggestPropGrades`)

For Kevin, on the Windows box. Plan: `docs/plans/PLAN-PROPS-AI-GRADE-ASSIST.md`.

**What ships:** one new callable (`suggestPropGrades`), a button on the
Side Hustle grading screen, and the Props create wizard now saving the picked
game's `gameId` and `league` on the pool (PLAN open question 2: say no before
merge if you do not want that). **No rules change, no index change, no data
migration, no new secret.** The order is functions, then the `www` rebuild:
the new screen calls the new callable, and the old screen never calls it, so
there is no window in which anything breaks.

## 0. Before you merge

1. #842 (Claude switch) is merged and deployed, and `CLAUDE_API_KEY` is set:
   ```
   npx firebase functions:secrets:access CLAUDE_API_KEY --project gridiron-gamble-uzuqo
   ```
   It should print a key (do not paste it anywhere). If it errors, deploy #842 first.
2. This PR's CI is green, and its qodo and codex verdicts are read
   (CLAUDE.md §2b/§2c). **The codex round for this PR is OWED**: see the review log.

## 1. Merge

Squash-merge the PR. Then on the box:
```
git -C D:\march-melee-pools pull --ff-only origin main
npm --prefix D:\march-melee-pools\functions ci
```

## 2. Deploy the function

```
cd D:\march-melee-pools
npx firebase deploy --only functions --project gridiron-gamble-uzuqo
```
Deploy ALL functions, not just the new one. The shared create schema
(`shared/schemas/props.ts`) now accepts `league`, and `createPool` validates
with it. Until `createPool` is redeployed, a new Props pool keeps its
`gameId` but silently drops `league` (the schema strips unknown keys), and the
helper then reads a college game as NFL. Nothing breaks in either order; the
full deploy just puts both changes live together.

Check that it is there:
```
npx firebase functions:list --project gridiron-gamble-uzuqo
```
Look for `suggestPropGrades` (callable, us-central1).

## 3. Rebuild `www`

Coolify → the `www` app → **Redeploy** (pushing to `main` does not deploy it).

## 4. Check it on one pool

**Props pools created before this deploy have no linked game** (the wizard
did not store one) and will answer "This pool is not linked to a game… Grade
by hand." That is expected. Props add-ons on a linked Squares pool work at once.

First, create a NEW stand-alone Props pool as super admin and pick a game in
the setup step. In the Firestore console, `pools/{id}` should now have
`gameId` (digits) and `league` (`nfl` or `college`).

Then use a test Side Hustle pool (or a props add-on) that has:
- a linked ESPN game that is **final**,
- picks closed,
- the AI Commissioner add-on, OR you signed in as super admin.

1. Open the pool → grading screen. Press **Suggest answers with Claude**.
2. Expect a toast "Claude suggested N of M answers. Nothing is graded until
   you use one." and a dashed box under each question.
3. **Check nothing was graded:** the "Graded" tile has not moved, and no
   question shows a green answer.
4. Press **Use this answer** on one question → the confirm dialog opens →
   press **Cancel**. Still nothing graded.
5. Press it again → **Grade**. That one question is now graded, and the
   leaderboard is re-scored.
6. Pool → Audit log: one `PROP_GRADES_SUGGESTED` line ("Nothing was graded")
   and one `PROP_QUESTION_GRADED` line for step 5.

Expected refusals (each is a toast, nothing is written):
- picks still open → "Lock the pool before you grade."
- game not final → "The game is not final yet."
- no linked game → "This pool is not linked to a game…"
- no add-on and not a super admin → "AI grading help is part of the AI Commissioner add-on."
- Claude failed → "Claude did not answer (REASON)…". The reason is the one
  `claude.ts` names (`NO_API_KEY`, `RATE_LIMITED`, `TIMEOUT`, …).

## 5. Roll back

Nothing to undo in data: the feature writes only audit lines.
- Hide the button: revert the PR and rebuild `www`.
- Remove the function:
  `npx firebase functions:delete suggestPropGrades --project gridiron-gamble-uzuqo`
