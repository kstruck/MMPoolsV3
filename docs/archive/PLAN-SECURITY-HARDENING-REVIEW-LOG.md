# PLAN-SECURITY-HARDENING — review log

Reviewer: codex (`gpt-5.6-terra`, `codex exec review --base origin/main`).

| Round | Finding | Answer |
|---|---|---|
| 1 | P2. The pool rule checked contact fields as one group, so an old odd phone number blocked a change of the email beside it | Accepted. Each field is judged by its own change. Tests added for older pools |
| 2 | P2. The waitlist charged the recipient's daily limit before it checked the pool. Five calls with a made-up pool id could lock somebody's address out of every waitlist for a day | Accepted. The limit is charged after a join that happened; over the limit only the email is skipped. Emulator test added |
| 3 | No finding | Clean |

## Own review

- The fix for round 1 took a full pool save past the rules engine's limit of
  1000 expressions, and the engine then refuses the save. A test caught it. The
  rule was reduced to the fields that other people depend on. Measured spare
  room for a one-field save by a commissioner: 120 clauses, the same as `main`.
- A full save of a Playoff Challenge pool with every text field changed at once
  is refused by the limit. `main` refuses it too, so this is not new.

**Status: CLOSED.** Round 3 is clean and the author's own read agrees. The
later merges of `main` did not change the hardening code. No second reviewer
reported on PR #888: Greptile is paused (no credits). The PR merged on 2026-12-16.
