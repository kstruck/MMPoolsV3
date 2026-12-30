# PLAN-PROPS-AI-GRADE-SUGGEST — review log

Reviewer: codex (`gpt-6.2-sol`, API-key login), adversarial prompt against the
plan and the code it names. Author: Claude. One paid round per entry.

## Round 1 — 2026-12-07, plan at `c965a368` — NOT READY, 10 findings

Reviewer's summary: no path where Claude's response alone calls `gradeProp`,
but the grade written was not tied to the answer the commissioner read, and a
per-pool cap is not a spend cap.

| # | Sev | Finding | Verdict | What changed |
|---|---|---|---|---|
| 1 | P1 | Accept sends only an id and an index; `gradeProp` overwrites an intervening grade or void and does not check the option still means what was read (`propBets.ts:286–298`). | **Accepted.** Verified: the transaction checks only range. | §2.2: optional `expect.optionText` guard on `gradeProp`; refuses when the question is already graded or void, or the option text differs. Absent `expect`, behaviour is unchanged. |
| 2 | P1 | Five runs per pool is not a project cap; App Check is monitor-only (`validated.ts:94–102`). | **Accepted.** | §2.1 step C: per-pool, per-caller-per-day and project-per-day caps in one transaction; kill switch `system/config.propGradeSuggest.enabled`. Tests for concurrency across pools. |
| 3 | P2 | Role and pick closure can go stale during the provider call; the helper also admits `managerUid`. | **Accepted.** | §1.3 states the real role matrix; §2.1 step F re-reads the pool and repeats the checks before returning; changed questions are dropped. |
| 4 | P2 | `gradeProp` is not the only way to persist a grade: the manager rule protects `props.questions` only once cards exist and the super-admin branch skips it (`firestore.rules:650–692`). | **Accepted as true; fix rejected for this plan.** It is a pre-existing rules gap, not made worse here, and closing it changes authorization for question authoring — its own plan. | Wording corrected to "the only **server** code"; carried as a named, unfixed finding in §7. |
| 5 | P2 | `lookupSquaresGame` needs a league and drops plays, box score and `completed`; league fallback was undefined. | **Accepted.** Verified at `squaresFeedGame.ts:51–110`. | §1.5 corrected; §2.1 step B: a new raw adapter with distinct outcomes, an id check and explicit finality. |
| 6 | P2 | Refunding a reserved run is easy to get wrong and leaves feed reads unmetered. | **Accepted, by removing the refund.** | Feed read moved before the reservation; no run is charged for a feed outcome; a run is never refunded; a 20 s per-pool attempt throttle bounds feed reads. Reservation ids were not needed once there is no refund. |
| 7 | P2 | "Stop on first failure" in a batch can under-report: `gradeProp` commits before it rescores. | **Accepted, by removing the batch** (see 8). The underlying save-then-rescore gap is pre-existing. | No bulk accept; §5 R6 names the pre-existing gap as open. |
| 8 | P2 | The model's own "high confidence" is not evidence for bulk grading. | **Accepted.** | D3 recommendation flipped: no "accept all" in this version. |
| 9 | P3 | The facts cap was not a request cap, and cutting serialized JSON can break a record. | **Accepted.** | `buildSuggestRequest`: one budget on the whole serialized request, whole records dropped in a fixed order, `omitted` counts, questions never dropped; test at the pool maximum. |
| 10 | P3 | An invariant on where `correctOption` is assigned does not test the human-click boundary. | **Accepted.** | Client test: zero `gradeProp` calls after suggestions arrive, rerender and remount; exactly one after Accept. Emulator write allowlist. Rules test for the usage collection. |

Per-actor budget (part of finding 2): accepted at 20 runs per caller per day.

## Round 2 — 2026-12-07, plan at `2351a7cf` — 5 findings, all in the round-1 fixes

| # | Sev | Finding | Verdict | What changed |
|---|---|---|---|---|
| 1 | P1 | The `expect.optionText` guard passes when only the question's wording changed. | **Accepted.** | `expect.fingerprint`: SHA-256 over the game id, the whole question text and every option in order, computed on the server and compared inside the `gradeProp` transaction. |
| 2 | P2 | Truncated model input was compared with stored text, so a long unchanged question could vanish or fail on Accept. | **Accepted.** | Question text is never cut. A question over the length limits is not sent and can never be accepted; checks use the untruncated snapshot. |
| 3 | P2 | A 120 000-character request limit cannot hold at the pool maximum. | **Accepted.** | The facts get their own 60 000 budget; the whole request has an explicit oversized refusal at 400 000, before any run is charged, tested with the real serializer. |
| 4 | P2 | Caps did not bound feed traffic across pools. | **Accepted.** | Attempt limits per pool (20 s), per caller per day (60) and in all per day (500), taken before any fetch; an attempt charges no run. |
| 5 | P2 | The final gate checked that `gameId` is valid, not that it is the same; the kill switch was not reread. | **Accepted.** | Step F compares the exact fetched id; the switch is read again before the reservation and before the return; in-flight tests for relink, switch-off and role removal. |

## Round 3 — 2026-12-07, plan at `b2f74fe6` — 3 findings

| # | Sev | Finding | Verdict | What changed |
|---|---|---|---|---|
| 1 | P2 | Picks can be reopened after a suggestion was returned (`isLocked` can be cleared by a manager), so the answer key leaks. | **Rejected.** The premise is true and pre-existing, but there is no key to leak: D4 allows a suggestion only after the game is final, when the real answers are public, and `gradeProp` already writes each grade into the publicly readable pool document. Making pick closure irreversible is an authorization change to pool editing with its own blast radius. | §5 R7 records it as open, not fixed. |
| 2 | P2 | The config, pool and role reads happen before the attempt gate, so an exhausted caller can still cause those reads. | **Rejected.** Every callable in this repo reads the pool before its own gate (`gradeProp` included); a counter transaction placed first would cost a write on every call, more than the reads it saves. The feed and the provider — the costs this feature adds — are bounded. | None. |
| 3 | P2 | Facts with the latest plays dropped can support a wrong in-range answer ("who scored last?"). | **Accepted.** | Facts are never shortened. Over 150 000 serialized characters the call refuses before any run is charged. The record-dropping order and `omitted` counts are removed. |

## Round 4 — 2026-12-07, plan at `4b52487c` — 2 findings

| # | Sev | Finding | Verdict | What changed |
|---|---|---|---|---|
| 1 | P2 | `dbService.gradeProp` takes three arguments and sends no `expect` (`dbService.ts:602`); the plan called it with four. | **Accepted.** | §2.3 says the service gains the optional argument; a test asserts the real callable payload. |
| 2 | P2 | Grade then clear leaves the fingerprint unchanged, so a stale Accept passes. | **Rejected as a design change; recorded as R8.** True as stated. It needs two commissioners within the same second or an offline tab, the result is a grade a commissioner chose on an unchanged question, and it can be cleared. The fix asked for — a per-question revision written on every grade, void and clear — adds a stored field that every question writer (`normalizePropQuestions`, the question editor's merge) would have to preserve, which is a larger scoring-data change than the risk it closes. | The client drop is now permanent for the run; §5 R8. |

## Round 5 — 2026-12-07, plan at `3b41b480` — 3 findings, no P1

| # | Sev | Finding | Verdict | What changed |
|---|---|---|---|---|
| 1 | P2 | The feed limit counted requests, not bytes; the size check ran after the body was read and parsed. | **Accepted.** | The adapter streams the body under an 8 MB limit and keeps the time limit armed through the read. |
| 2 | P2 | The facts hold scoring plays only, while a test said the builder never removes a play; a "first play" prop could be answered from the first scoring play. | **Accepted.** | `coverage` states what the facts hold and do not hold, in the facts and in the prompt; the test wording now matches the contract. The residue is R1. |
| 3 | P2 | Sweep GS3 left out `propBets.ts:317`, which its own grep returns. | **Accepted.** | Row added. |

**Stopped after round 5.** No P1 since round 2; round 5's three findings are
closed above and were not sent for a sixth paid round. Author's own read of
the plan agrees with the reviewer's direction: the remaining open items are
R6, R7, R8 and the carried rules finding, all named in the plan.

## Author correction — 2026-12-07, during the build, after Kevin's sign-off

Not a reviewer finding. While wiring the screen the author found that the
plan's §1.4 ("a props pool may store `gameId`") is false for every pool the
create wizard makes: the wizard keeps the picked game as form state and
`tests/props-client-invariants.test.ts` pins that no game id is sent. Five
review rounds did not catch it, and neither did the author's own sweep — the
sweep listed who writes a grade and who calls `gradeProp`, and never asked
"who writes `gameId` on a props pool". Sweep GS6 now asks it.

Fix: the commissioner picks the game on the Grading tab; the callable takes
`{ poolId, gameId }`; the fingerprint covers the question only; a team-name
check warns on a wrong pick. Plan §0 carries the detail. This design change
was **not** sent for a sixth plan round; it is covered by the code review
rounds on the PR, which read the plan and the code together.

## Code review — 2026-12-07, codex `gpt-6.2-sol`, base `25e5a21c` (#842 head) — 10 rounds, 19 findings, 19 accepted

Ten paid rounds is the cap for one artifact. **No round came back clean.**
Each round's findings were fixed with a test in the next commit; the fix for
round 10, and the commit after it, have not been read by codex.

**Round 11 — 2026-12-08, after the merge, at Kevin's request (past the cap):**
codex read those two commits alone (`da2093b1` and `a9f6fa58` on the rebased
branch, base `da2093b1~1`). **Clean: no findings.** Its words: the save lock is
checked when a confirmed action tries to save, and the refusals after the
charge still return the runs left. It could not run tests in its sandbox
(`EPERM` on spawn).

| Round | Head | Sev | Finding | What changed |
|---|---|---|---|---|
| 1 | `42538db2` | P2 | Old suggestions stayed on screen after a game change or a failed run. | A new run, a failed run and a game change clear the last answer. |
| 1 | | P2 | A suggestion was bound to the client's copy of the question, which can be stale. | The server returns the `text` and `options` it read; the screen draws a row only when they equal the question on screen. |
| 2 | `a099629e` | P2 | A pool re-linked to another game still took an Accept from the old game. | `expect.gameId`; `gradeProp` refuses when the stored game differs. |
| 3 | `267216f1` | P2 | A link that was removed left old suggestions acceptable. | `expect.linked`; the stored link must be what it was at the read (same game, or still none). |
| 3 | | P3 | A late Accept removed a newer run's row for the same question. | Accept removes its own row only. |
| 4 | `e3462231` | P2 | A link removed or added during the model call returned accept-ready rows. | The callable compares the stored link at the start and at the recheck, and refuses on a change. |
| 4 | | P3 | The runs-left count was lost on a game change. | The count is kept apart from the answer. |
| 5 | `d37e725d` | P2 | The team check matched substrings ("mia" in "miami (oh)"). | Whole words only. |
| 5 | | P3 | A moved link left the old game's score line on screen. | The panel gets no result when the link moved. |
| 6 | `522d7fcb` | P1 | An answer for one pool could show on another pool if the screen stayed mounted. | One screen per pool id (`key`). |
| 6 | | P2 | A pool with no run left still read the feed and spent an attempt. | The run counts are checked before the feed read. |
| 7 | `18fdc2d4` | P2 | One busy slot for the screen: a second save freed the first question's buttons. | One save at a time. |
| 7 | | P2 | An unread error body from the feed was not released. | The reader aborts every request it leaves. |
| 8 | `07947661` | P2 | A link changed and put back revived the old score line. | A moved link clears the answer for good. |
| 8 | | P2 | A charged run that failed left the old runs-left count on screen. | Charged refusals carry `runsLeft`; the screen applies it. |
| 9 | `0c7b558d` | P2 | Refusals at the recheck (after the charge) had no `runsLeft`. | They carry it. |
| 9 | | P2 | Nothing said which day the read game was played (two teams can meet twice). | The picked game keeps its day; the "Read" line says the day played. |
| 10 | `049a3f8c` | P2 | The save lock was read from an old render after a confirm box. | The lock is a ref; a blocked save says so. **Not re-reviewed.** |

Also not re-reviewed: `89b45448`. The round 9 fix rebuilt an `HttpsError` from
a caught error's message, which `apiTrustBoundary.test.ts` forbids; the
functions unit gate caught it. The recheck now passes `runsLeft` into each
refusal it builds.

The pattern in rounds 2–5 and 8 is one class: the suggestion is tied to a
game, and each round found one more way the pool's game link can move. The
guard is now "the stored link is exactly what it was at the read", on the
server at the recheck, on the server at Accept, and on the screen at each
draw.
