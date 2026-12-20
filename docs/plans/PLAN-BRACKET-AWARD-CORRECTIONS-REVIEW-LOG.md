# PLAN-BRACKET-AWARD-CORRECTIONS: review log

### Round 1: codex (`gpt-5.6-terra`), on the draft plan, 2026-12-16

VERDICT: REVISE, five findings.

| # | Finding | Response |
|---|---|---|
| 1.1 P1 | Marking emails as sent before sending can lose them. | **Accepted.** The marker is gone. `sendEmail` already has `idempotencyKey`; a failed email is tried again. |
| 1.2 P1 | The marker field could be written by a pool manager. | **Accepted.** Same fix: no new pool field, so no rules change. |
| 1.3 P1 | A ledger conflict cannot be cleared from any screen. | **Accepted in part.** No screen can create such a record on a bracket pool either. The plan now names the callable, and the follow-up screen must include the step. |
| 1.4 P1 | No size limit for the transaction. | **Accepted in part.** Firestore removed the 500-write limit on 2023-03-29 (see the finding 1 review log). The real limit is 1 MiB per document, so the audit is split over events of at most 500 changes. No cap on pool size: a commit that is too big saves nothing. |
| 1.5 P3 | Sweep S4 was wrong: the simulator writes `isFinalized: true`. | **Accepted.** S4 and §1 corrected. |

### Round 2: codex (`gpt-5.6-terra`), on the draft plan, 2026-12-16

VERDICT: REVISE, three findings.

| # | Finding | Response |
|---|---|---|
| 2.1 P1 | A finished final does not prove that every earlier game is finished. | **Accepted.** Every game from round 1 up must be `FINAL` with a winner. Test added. |
| 2.2 P1 | A pool too large for one commit can never be corrected. | **Rejected.** Only changed winners are written, not every entry. At an estimated 1 KB for each change, the 18 MiB limit is above 10,000 changed winners in one pool. A resumable protocol for that is needless, and the failure saves nothing. |
| 2.3 P2 | `recordPoolPayouts` refuses a pool that is not settled, so a conflict might not be clearable. | **Accepted in part.** The same gate applied when the record was made, so such a pool was settled. The test now clears the conflict through the real callable. No second way to write the ledger is added. |

Kevin approved option A for D1 to D4 on 2026-12-16.

### Round 3: codex (`gpt-5.6-terra`), on the signed plan, 2026-12-16

VERDICT: REVISE, two findings.

| # | Finding | Response |
|---|---|---|
| 3.1 P1 | An unrelated `ADJUSTMENT` could cancel out an old prize in the ledger comparison and hide it. | **Accepted.** Only `PLACE` records are compared. Any live adjustment that is not 0 blocks the pool until a person replaces it. |
| 3.2 P2 | It was not said that a conflict comes before `unchanged`. | **Accepted.** Stated, with a test. |

### Code round 1: codex (`gpt-5.6-terra`), `--base origin/main`, 2026-12-16

One finding.

| # | Finding | Response |
|---|---|---|
| C1.1 P1 | More than 500 writes in one transaction fail. | **Rejected**, as for finding 1. The Firestore release note of 2023-03-29 removes the limit for a `Commit` operation and for a transaction. The source is cited beside the code. |

### Code round 2: codex (`gpt-5.6-terra`), `--base origin/main`, 2026-12-16

Clean, no findings. It could not run the tests itself. Nothing in the code
changed after this round.
