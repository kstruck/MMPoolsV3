# PLAN-PLAYOFF-KICKOFF-CUTOFF: review log

The source of this plan is codex's P1 on PR #832, 2026-12-31: the kickoff cutoff
runs only in the browser.

## Round 1: codex, 2026-12-31, on the draft (`88230bd1`)

8 findings: 5 accepted, 2 accepted in part, 1 rejected. Each was checked in the code.

1. **P1. A creation can pass the check and be written after the kickoff.**
   *Rejected.* The check and `createdAt` use the same `now`, so rule B closes such
   a pool at the kickoff. Nobody can pick in it. §2 now says so.
2. **P1. A pick can be stamped after the kickoff.** *Accepted:* a second check on
   `savedAt` before the write (§2, §6).
3. **P1. A pool with no season escapes both rules.** *Accepted in part:* the count
   in §5 now looks for them. *Rejected:* refusing their picks. The lock job and the
   scoring never read those pools, so a pick in one wins nothing.
4. **P2. `createdAt` cannot prove that a super admin made the pool.** *Accepted in
   part.* It fails only if the rule, or a corrected date, goes live late. §5 says
   what to do then. *Rejected:* a new stored flag. It needs its own rules change
   and rules deploy.
5. **P2. The browser tests do not have the super admin role in the token.**
   *Accepted,* and the second test is named (§6).
6. **P2. A rollback cannot undo a reveal.** *Accepted* (§5, §7).
7. **P3. A commissioner can still delete after the lock.** *Accepted* (§2, §6).
8. **P3. Five functions on the deploy list do not run the changed rule.**
   *Accepted:* the list has 9 names now (§5, S3).

## Round 2: codex, 2026-12-31, on the round 1 fixes (`1535847f`)

3 findings, 3 accepted. It did not dispute a round 1 rejection.

1. **P1. After a late deploy, late picks still count.** *Accepted:* §5 lists late
   entries and edits, before any score is saved, for Kevin to decide.
2. **P2. A later kickoff does not move the lock times already stored.** *Accepted* (§7).
3. **P2. The count misses pools with no lock time, which would now lock.**
   *Accepted* (§5, step 1).

## Status: STOPPED, no finding open

Findings fell from 8 to 3, and the last three are about the work order, not the
design. No round has read the round 2 fixes. The code PR gets its own review.
