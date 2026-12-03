# PLAN-PLAYOFF-CHALLENGE-READY — review log

Reviewer: codex (`codex exec review`), on the code of each PR. Findings are
logged with a verdict even when rejected. Rounds are counted per PR.

## PR 1 (server)

### Round 1 (2026-12-02, base `origin/main` 105fd807, head aa0fc5ce)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P1 | `poolOps.ts` `createPool`: a pool made after the first result opens with `results: {}`, so it takes picks on games already played and misses the stored scores. | ACCEPTED. `createPool` now reads `system/playoff_results` and refuses (`failed-precondition`) when this season has any result. Emulator test: "refuses a new pool once this season has a result; last season's results do not count". |

Not a codex finding, found by the gates in the same round: two source-pinning
tests (`tests/free-cap-notice.test.ts`, `tests/help-content-bracket.test.ts`)
named strings that moved; both now point at the new source. Lint went to 994
(cap 993); `any` and unused directives were removed from the new code, total
now 987.
