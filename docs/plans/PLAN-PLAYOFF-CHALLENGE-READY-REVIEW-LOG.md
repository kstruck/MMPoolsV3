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

### Round 3 (head 54115286)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P1 | `firestore.rules` `playoffServerFieldsUnchanged`: `resource.data.type` on a pool with no `type` field is a rules error, so every manager update of such a pool is denied. | PARTLY TRUE, FIXED. Measured in the emulator: an ordinary update (a rename) was NOT denied, because `error \|\| true` is `true` in rules. What was denied is a write to a field named `season`, `teams`, `results`, `entries` or `superBowlTotal` on a no-type pool, which is collateral this function must not have. Both reads are now `.get('type', '')`. Rules test "a pool with no type field: a field named season" fails on the old rule and passes on the new one. |
| 2 | P2 | `autoLockPools` read every unlocked `NFL_PLAYOFFS` pool every minute, old seasons included, for ever. | ACCEPTED. The query now also filters `season == this season` (three equality filters, still no composite index). An old pool needs no lock from this job: the server refuses its picks by `lockDate` and by results. Emulator test: "does not lock or touch a pool of last season". Not done: a `lockDate` range filter. It needs a composite index, and a missing index would stop the whole auto-lock job, squares included. |

Gates after round 3 (run alone): functions emulator 1044 passed; rules 16/16
files; functions unit 2619 passed; functions typecheck and build clean; lint
987 (cap 993); `tsc -b` and `npm run build` clean; root 4489 passed, 2 failed.
The 2 failures are `tests/site-environment-invariants.test.ts`, which fails on
this Windows machine with `sed: cannot rename ... Invalid cross-device link`
and touches no file of this PR; CI is the judge of it.

### Round 4 (head ed315b11)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | `seasonPlayoffPools` read every `NFL_PLAYOFFS` pool and filtered the season in memory, on every 30-minute run. | ACCEPTED. `season` is now an equality filter in the query. Covered by the existing emulator tests "scores this season's pool ... leaves last season's pool as it was" and "copies the saved field onto this season's pools only". |

### Round 5 (head 8d51f66f)

Clean: "No discrete correctness issues were identified in the changes relative
to the supplied merge base." Own read of the diff agrees. Five rounds, six
findings, all closed. PR 1 stops here.

### After the PR opened: Greptile (bot) on PR #828

| # | Severity | Finding | Verdict |
|---|---|---|---|
| G1 | P1 | `playoffPoolUpdate` writes `entries.<id>.totalScore`. An entry deleted between the read and the batch commit is re-created as `{ totalScore }`, and the leaderboard fails on its missing rankings. | ACCEPTED. Each pool is now read and written in one transaction (`propagateResultsToPool`), 10 pools at a time; one pool's failure does not stop the others and is thrown at the end. Emulator test "does not bring back an entry that is deleted while the scores are written"; with the transaction removed it fails with `expected { totalScore: 7 } to be undefined`. Same class, found by sweep: `managePlayoffEntry` `togglePaid` wrote `entries.<id>.paid` after a plain read; it is now a transaction that refuses a missing entry. |
| G2 | P1 security | Picks are readable before lock: entries are a map on the pool document and `allow get: if true`. | TRUE, NOT FIXED IN THIS PR. It was already named in the PR body and the plan (C8). It is not new with this PR. The fix (rankings in a server-only subcollection until picks close) is ACP task #49, a PR of its own. |

### Round 6 (head f22cea01, on the code written for G1)

Clean: "No discrete correctness issues were identified." Six rounds in all.

## PR 2 (client)

Reviewed against the head of PR 1 (`cd86df7b`), so only PR 2's own diff is read.

### Round 1 (head 0d26fb7a)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | `PlayoffDashboard`: a player with no entry still got the ranking form after picks closed, read-only and with no way out. | ACCEPTED. Closed with no entry now shows "Picks are closed"; closed with entries shows the entry list, also when an edit was open at the moment of lock. Pinned in `tests/playoff-client-invariants.test.ts`. |

### Round 2 (head 5f29d5ad)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | The new entries-per-player setting had no upper bound: the builder kept a typed 100 and the create schema accepted it, while the wizard offers 10 at most. | ACCEPTED. The create schema now bounds it 1 to `MAX_ENTRIES_PER_USER_CAP` (10), the same as the NFL pools, and the builder clamps. `maxEntriesTotal` must be 1 or more. Test: "never stores more than the shared cap of 10, and the schema refuses more". |

### Round 3 (head 6d2e220a)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | The lock time picker's minimum was the current minute, which the server refuses as not in the future. | ACCEPTED. The minimum is now ten minutes ahead, on a whole minute. A form left open past that is still refused by the server, and the wizard shows the server's message. No test: it is one `min` attribute on an input; the server check it mirrors is tested ("refuses a lock time that is missing or already past"). |

Found by the gates in the same round: `tests/help-content-bracket.test.ts`
pinned the old text of `maxEntriesTotal` in the schema; it now pins the new one.

### Round 4 (head 04497c5c)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | `PlayoffPayoutCard`: with a bonus and no places it showed "Winner Takes All / Manager Discretion" above the bonus. | ACCEPTED. That line now shows only when the pool sets no payout at all. Test: "says winner takes all only when the pool sets no payout at all". |

### Round 5 (head be9d2bf1)

Clean: "No discrete, actionable correctness regressions were identified."
Own read of the diff agrees. Five rounds, four findings, all closed.

## PR 3 (picks private)

No round has run yet.
