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

### Round 2 (head 59817465)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P1 | `checkPlayoffScores`: when the results document is saved and a later pool batch fails, the next run finds nothing new in the feed and never brings the missed pools in line. | ACCEPTED. `propagatePlayoffResults` is now its own step and runs on every in-window run that has any stored result. A pool already in line gets no write (`playoffPoolUpdate` now compares results round by round, so key order cannot force one). Emulator test: "brings a pool that was left behind in line, and writes nothing when all are in line". Unit test: "treats the same winners in another key order...". |
| 2 | P1 | `submitPlayoffPicks` checked only the pool's own copy of the results. The season's document is written first, so a pick sent before the pool is updated is a pick made after a result is known. | ACCEPTED. `picksClosedInTransaction` reads `system/playoff_results` in the same transaction, for submit, edit and owner delete. Emulator tests: "closes picks and owner deletes as soon as the season has a result, before the pool has it", and "last season's results document does not close this season's picks". |

Self-review, same round: a field saved in parts (teams added as they clinch)
opened picks on a part field. `submitPlayoffPicks` now refuses until the pool
has all 14 teams (`PLAYOFF_FIELD_SIZE`). Emulator test: "refuses picks while
the field is only part saved".
