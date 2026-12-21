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

## Round 2: codex (`gpt-5.6-terra`), 2026-12-21, on the round 1 fixes

2 findings: 1 accepted, 1 accepted in part.

1. **P1. A failed read, or a failure after some emails, loses the rest.**
   *Accepted in part.* The new read is a failure that did not exist before, so the
   trigger gets retry and a send-once key for each email (§2). *Rejected:* a new
   outbox collection. `sendEmail` already supports `idempotencyKey`, and that is
   enough to make a retry safe.
2. **P2. PR 1 removes the type that the old reads need until PR 2.** *Accepted:* one
   reader function with its own type (§2).

## Round 3: codex (`gpt-5.6-terra`), 2026-12-21, on the round 2 fixes

1 finding, accepted. It confirmed that the send-once key prevents repeats.

1. **P1. `sendEmail` returns `failed` and does not throw, so nothing would retry.**
   *Accepted:* `notifyWaitlist` tries every person, then throws if any failed (§2).

**Status:** no open finding. No round has reviewed the round 3 fix, which is one
sentence. PR 1 gets its own review of the code. No second reviewer: Greptile is
paused (no credits). Kevin approved the plan on
2026-12-21, with A for D1, D2 and D3.
