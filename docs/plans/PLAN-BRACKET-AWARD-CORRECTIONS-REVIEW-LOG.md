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
