# PLAN-BRACKET-LAUNCH-BUGS: review log

## Plan rounds

### Round 1: codex, on the plan text, 2026-12-30

VERDICT: REVISE, ten findings.

| # | Finding | Response |
|---|---|---|
| 1.1 High | A manager can set an OPEN bracket pool to FINAL. The rule would open every entry, and the server still takes picks at FINAL. | **Accepted.** The BRACKET rule uses LOCKED, LIVE and COMPLETED only, the three at which the server refuses saves. |
| 1.2 High | The AI Commissioner puts other players' picks in its prompt before the lock, and its answers are public. | **Not part of this change.** Older than this work. Reported to Kevin for its own plan. |
| 1.3 High | The auto-lock fallback leaves saves open until the job runs. | **Accepted by removal.** The fallback is out of this plan (§6). |
| 1.4 High | The lock transaction does not check the time and status again. | **Accepted by removal**, as 1.3. |
| 1.5 High | The fallback needs a kill switch and a dry run. | **Accepted by removal**, as 1.3. |
| 1.6 Medium | An owner filter with `orderBy score` needs a new index. | **Accepted.** No `orderBy`; the page sorts. |
| 1.7 Medium | The page must subscribe again at the lock, and must not ask for all entries for a stranger. | **Accepted** (§3, bug 1). |
| 1.8 Medium | The ledger cannot show names for a commissioner, and has no refresh after a payment. | **Accepted** (§3, bug 2). |
| 1.9 Medium | Reports and export read picks; roster rows have none. | **Accepted.** Both wait for the lock. The roster has its own type without `picks`, so the compiler refuses it there. |
| 1.10 Low | The privacy test used an entry with no picks. | **Accepted** (§4). |
