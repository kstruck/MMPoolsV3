# PLAN: a normal bracket pool works from publish to lock

> **STATUS: IN REVIEW, 2026-12-30.** Kevin, 2026-12-30: "Start bugs 1 to 4. I
> write the short plan for bugs 1 and 2 first, then fix all four". Merge and
> deploy stay with Kevin.
> Companions: `PLAN-BRACKET-LAUNCH-BUGS-REVIEW-LOG.md`,
> `PLAN-BRACKET-LAUNCH-BUGS-SWEEPS.md`.

**Classification (`mmp-change-control` §1): PLAN-GATED, authorization.** It
changes who can read a bracket entry. Part 4 also lets the auto-lock job lock
pools that it skips today, which writes production pools.

## 1. What is wrong (each has a browser test on `main` @ `b94741c6`)

1. A player cannot see their own bracket before the lock. The page asks for ALL
   entries. The rules refuse the whole query, and the page shows none.
2. A commissioner who is not a super admin sees an empty Payment Ledger. The
   entries rule stopped listing the pool owner in #414. That was for NFL picks,
   but the rule is shared by all pool types. After the lock the owner still sees
   none, unless they also have a bracket.
3. The standard limit is `-1` (no limit). The page reads it as "none left", so
   no player gets the button that starts a bracket.
4. Publish does not copy the tournament lock time. The pool keeps `lockAt: 0`,
   and the auto-lock job skips 0.

## 2. The ruling that this plan keeps

Kevin, 2026-08-12: "Pool commissioners should not see picks until pool lock.
Only superadmin should have the ability to see all picks at all times."

So the fix for bug 2 is NOT to put the owner back in the entries rule. A
commissioner needs names and payments, not picks.

## 3. The fix

### Bug 1: own bracket
Before the lock the page asks only for entries with `ownerUid == me`. The rule
already allows that. The Participant Hub count has the same fault and gets the
same query. After the lock, and for a super admin, the page asks for all.

Totals (pot, number of entries) use `pool.entryCount` before the lock, because
the page no longer holds every entry. "Poolwide Picks" shows a message until the
lock, because one player's picks are not the pool's picks.

### Bug 2: payment list
- **Before the lock:** a new callable `getBracketRoster({ poolId })`. It allows
  `ownerId`, `managerUid`, or a confirmed SUPER_ADMIN, on BRACKET pools only. It
  reads with a field mask, so picks and the tiebreaker never leave the database.
  It returns: entry id, owner uid, entry name, status, paid status, payment
  method, score and the two dates.
- **After the lock:** the entries rule lets the pool's `ownerId` and
  `managerUid` read entries of a BRACKET pool whose `status` is LOCKED, LIVE,
  FINAL or COMPLETED. NFL pools do not change.
- **One hole closed.** The rule also opens entries when `isLocked == true`. A
  commissioner can write that field on an OPEN pool from a browser, read every
  bracket, and set it back. For BRACKET pools the rule will use `status` only. A
  manager cannot move a LOCKED pool back to OPEN (`poolIsEditable`), so a
  commissioner who peeks this way has really locked the pool.
- The page stops treating a commissioner as somebody who may open brackets
  before the lock.

### Bug 3: entry limit
The page uses the server's rule: a limit counts only when it is above 0.

### Bug 4: lock time
- Publish saves `status: OPEN` and `lockAt` together. The time is the one the
  commissioner set, otherwise the tournament's. If that time has passed, publish
  is refused with a clear message, because the pool would lock within a minute.
- A pool published before the bracket is announced has no tournament time to
  copy. The auto-lock job will use the tournament's `lockAt` for an OPEN pool
  whose own `lockAt` is 0. It only does this in the 24 hours after that time, so
  the first run after the deploy does not lock old test pools.
- The wizard's fixed season 2026 becomes the next tournament's year. This is bug
  5 in the test file, but bug 4 needs it: a new pool on the 2026 tournament has a
  lock time in the past and could not be published.

## 4. Tests
- Browser: the five `test.fail()` marks for these bugs come off. The commissioner
  test also checks that no pick text or bracket opens before the lock, and that
  Mark Paid works.
- Emulator: `getBracketRoster` (owner, manager, super admin, player, stranger,
  NFL pool; the reply has no `picks` key) and the auto-lock fallback.
- Rules: BRACKET entries before and after the lock, for owner, manager, player
  and stranger; `isLocked: true` on an OPEN pool opens nothing.
- Unit: limit, publish time, season year.

## 5. Deploy order
1. Functions: `getBracketRoster`, `autoLockPools`.
2. Rules.
3. The site (`www`, Coolify).

Between 1 and 3 the old page keeps today's behaviour: it shows less, never more.
Undo: redeploy the previous rules and site. No data is migrated.

## 6. Not in this plan
- Other players' bracket names before the lock. They see totals only.
- "Email Incomplete Entries" needs every user's email address, which a
  commissioner may not read. It fails for them today and still will.
- Bugs 5 and 6 of the test file (impossible brackets, "Favorites"), and the
  prize button.
