# REVIEW LOG — PLAN-PROPS-AI-GRADE-ASSIST

## Status: codex round OWED (no codex round has run)

**The codex round is OWED.** This branch was built by an unattended queued
session whose sandbox allowed only `ls, cat, pwd, head, tail, wc, find, mkdir,
cp, mv, touch`, read-only git, `npm`, `npx` and `node`. `codex` is not on that
list, so every invocation was refused before it ran. That is a sandbox limit
on this one session; it is NOT a codex outage and NOT a missing key. The next
session with codex must run, in this order:

```
git fetch origin
codex login status            # API key -> -m gpt-6.2-sol (CLAUDE.md §2c)
codex exec review --base origin/main -m gpt-6.2-sol
```

Run it once on this plan (Rule 3 step 2) and once on the code (§2c), or once on
the whole PR diff, which holds both. Log each round below in the same format.
**Do not report the plan gate or §2c as satisfied until a codex round is clean.**

## Round 0 — independent Claude reviewer (NOT a round)

A separate Claude subagent was given the diff and the context files (not the
author's conclusions) and asked for correctness bugs, with the
no-grade-without-a-click invariant as the main target. Same model family as
the author, so it shares the author's blind spots (CLAUDE.md §2c): it removes
cheap findings and does not count toward the stopping rule.

Its no-grade-without-a-click check passed: the handler has no write to the
pool or its cards, "Use this answer" goes through the same confirm and
`gradeProp` call as a hand grade, and every check runs before ESPN or Claude is
called. It confirmed the JSON schema uses only keywords structured outputs accept.

| # | Finding | Severity | Verdict | Response |
|---|---|---|---|---|
| 1 | Stand-alone PROPS pools never store `gameId` (wizard keeps it in form state; `buildPropsPayload.test.ts:125` pinned its absence), so the helper is dead for them | High | ACCEPTED, verified in `CreatePropsPool.tsx` and the invariant test | Wizard now sends the picked game's `gameId` + `league`; schema accepts `league`; tests updated. Open question 2 for Kevin, since it reverses a 2026-12-04 choice |
| 2 | League defaults to `nfl` when missing; the PROPS schema had no `league` | Medium | ACCEPTED | Fixed by #1: `league` is sent and stored with every picked game |
| 3 | Suggestions are keyed by question id; an option edit after asking could leave an in-range index pointing at a different option | Low | REJECTED, with reason | Questions freeze for the client once a card exists (`propsServerFieldsUnchanged`), and grading needs picks closed, so on any pool where a grade matters the options cannot change. The button re-checks the index against current options and the confirm dialog shows the current option text |
| 4 | `athletesPerCategory: 12` cuts long defensive lists | Low | ACCEPTED | Raised to 30 |
| 5 | No rate limit or cooldown | Low | ACCEPTED AS RISK | Only the commissioner, after lock, on a pool with the add-on; one Haiku call per press. Recorded in PLAN §4 |
| 6 | `header.status` does not exist on ESPN summaries | Info | NO CHANGE | The code already falls back to `competitions[0].status` |

## Resolution

- Plan gate (Rule 3): PLAN, SWEEPS, this log exist. **Codex review: OWED.**
- Round 0 (not a round): 4 accepted and fixed, 1 rejected with reason, 1 needed no change.
- Kevin sign-off on open questions 1–3 (entitlement, picked game stored, older pools): pending.
