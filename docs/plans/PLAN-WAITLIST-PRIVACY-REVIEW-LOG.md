# PLAN-WAITLIST-PRIVACY: review log

## Round 1: codex (`gpt-5.6-terra`), 2026-12-21, on the draft

4 findings, 4 accepted.

1. **P1. An old super admin tab can put the names back after the migration.** The
   update rule exempts super admins from the "remove only" clause. The draft relied
   on closing tabs. *Accepted:* PR 1 moves the clause outside that exception (§4).
2. **P2. One transaction cannot hold a list of any length.** *Accepted:* the script
   skips and reports a pool with more than 400 entries (§5). New lists stop at 100.
3. **P2. The new delete trigger was not in the export list.** *Accepted:* added
   `functions/src/index.ts`, paging and retry (§2).
4. **P3. "Sends no email" does not show that the triggers have no other effect.**
   *Accepted:* each trigger is tested for writes too (§5, S2).

