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

Reviewer: `codex exec review --base 05acb3ec -m gpt-6.2-sol` (the head of
PR #833, so only this PR's diff is read). The model changed on 2026-12-03:
Kevin logged codex in with an API key that day, and `gpt-6.2-sol` is the model
the API allows.

### Round 1 (head bfad8bc7)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | With the read of the player's own picks slow or failed, the Edit button was on, the form started from the default order, and a save replaced the saved picks. | ACCEPTED. The Edit button is off until the entry has its picks. A failed read is reported apart from an empty one (`onError`), and the page says "Your picks did not load. Reload the page to edit this entry." Test: "an entry cannot be edited until its picks are loaded, and a failed read is not \"no picks\"". Commit `d4f0e3c7`. |

### Round 2 (head d4f0e3c7)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P1 | An open entry on the pool document is small (no rankings), so a pool could take more entries than its revealed document can hold (1 MiB). The reveal would then fail every time, and the lock and the scores with it. | ACCEPTED. `submitPlayoffPicks` refuses entry 501 on every plan (`PLAYOFF_MAX_ENTRIES_TOTAL`), and the stored player name is bounded (`PLAYOFF_NAME_MAX`). Tests: "refuses entry 501, with no pool limit set" (emulator) and "a full pool with the longest names stays under the document limit when revealed" (unit). Commit `61cc841e`. |
| 2 | P2 | The ranking form filled its draft again whenever `ownEntry` changed identity, so a snapshot (a save in another tab) could put the saved values back over a draft. | ACCEPTED. The form fills the draft one time per edit (entry, field of teams, player). The same re-run existed before this PR on every pool snapshot; it is closed with it. Test: "the form does not put saved values back over a draft on a new snapshot". Commit `61cc841e`. |

### Round 3 (head 61cc841e)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | After a save, the callable can return before either listener has the new data. The Edit button was still on with the picks of the save before; with the round 2 draft guard, a name-only edit could then save the old picks back. | ACCEPTED. A save writes ONE time to the entry (`submittedAt`) and to its picks document (`updatedAt`) and returns it. The page gives an entry its picks only when the two times agree and are not older than the page's own last save. Tests: "the entry and its picks are not in step" (four cases) and the emulator checks of `savedAt`. Commit `1c705670`. |
| 2 | P2 | At 500 entries the page still offered the ranking form, and the server then refused the save. | ACCEPTED. `entriesLeftForPlayer` counts against the same limit. Test: "counts against the server limit of 500 entries, whatever the pool says". Commit `1c705670`. |

### Round 4 (head 1c705670)

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P1 | Deploy order: once the functions are deployed, an entry has no rankings on the pool document, and the `www` bundle from before this PR reads `existingEntry.rankings[...]` and would crash on Edit. | REJECTED, with a deploy rule. No player can be on that path: Playoff Challenge creation is closed (`PLAYOFF_CREATION_OPEN = false`; only a super admin can create), the season's field is not saved yet, and last season's pools are closed, so they take no edit. The switch (draft #832) is merged only after the functions, the rules and the `www` rebuild of this chain. The rule is in the PR body and in HANDOFF: rebuild `www` right after the functions and rules, and do not merge #832 before that. A staged rollout (reader first, writer later) would be two more deploys for a state no player can reach. |
| 2 | P2 | The auto-lock write now carries every ranking, and a Firestore trigger event holds both snapshots; an event over the Eventarc limit (512 KB) would not reach `onPoolLocked`. | REJECTED as a regression, and NAMED as a limit. Before this PR the rankings were on the pool document from the first pick, so BOTH snapshots of every update carried them: the lock event was larger then, not smaller (the "before" snapshot is now the small one). With names of ordinary length a full pool of 500 is about 225 KB revealed. What is lost if an event is dropped: the stats and the lock email of `onPoolLocked`. Picks, the lock and the scores do not depend on it: the lock transaction reveals, and `autoLockPools` repairs. Not measured: the real event limit for this trigger. |

**Stopped at round 4.** Four rounds, seven findings: five accepted and fixed,
two rejected with the reasons above. No round came back with nothing. The
code did not change after round 4, so a fifth round would read the same diff.
Own read of the diff agrees with the verdicts. The two rejected findings are
named in the PR body.

## P12b, type the Super Bowl total by hand (2026-12-30)

### Plan round 1 (`gpt-6.3-astra`): REVISE

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | HIGH | A failed first read opens the form empty. A save then overwrites the stored winners and removes the total. | ACCEPTED. The form is not shown after a failed read (rule 7). The fault is older than this plan. |
| 2 | MEDIUM | Empty the box, then remove the Super Bowl winner: the box is off and still blocks the save. | ACCEPTED. The total is checked and sent only while a winner is picked. |
| 3 | LOW | The sweep left out `poolOps.ts`, which removes a client-sent total at creation. | ACCEPTED. Row added; no code change. |

### Code round 1

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | The server stores the results before it copies them to the pools, so a save that fails can still have stored the total. The screen compared a retry with the old total and could leave the wrong one in place. | ACCEPTED. First fix (always send the total after a failed save) was replaced in round 2. |

### Code round 2

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | With the round 1 fix, a retry of a save that never touched the total could put the loaded total back over a newer one from the feed. | ACCEPTED. The retry logic is removed. A failed save replaces the form with a message; opening it again reads what is stored. |
| 2 | P2 | After a good save the form stayed usable for 1.5 seconds with the old total as its baseline. | ACCEPTED. It closes at once, with a toast. |

### Code round 3

| # | Severity | Finding | Verdict |
|---|---|---|---|
| 1 | P2 | `getDoc` can answer from the browser's cache while offline, so opening the form again could show old results. | ACCEPTED. `getDocFromServer`: no server, no form. |
