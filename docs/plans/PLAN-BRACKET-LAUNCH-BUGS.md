# PLAN: a normal bracket pool works from publish to lock

> **STATUS: IN REVIEW, 2026-12-30.** Kevin, 2026-12-30: "Start bugs 1 to 4. I
> write the short plan for bugs 1 and 2 first, then fix all four". Merge and
> deploy stay with Kevin.
> Companions: `PLAN-BRACKET-LAUNCH-BUGS-REVIEW-LOG.md`,
> `PLAN-BRACKET-LAUNCH-BUGS-SWEEPS.md`.

**Classification (`mmp-change-control` §1): PLAN-GATED, authorization.** It
changes who can read a bracket entry. It writes no production data.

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
already allows that. The query has no `orderBy`, so it needs no new index; the
page sorts. The Participant Hub count has the same fault and gets the same query.

The page asks for ALL entries only when the rules allow it: a super admin at any
time, or a member, owner or manager after the lock. It subscribes again when the
pool locks, so an open page changes without a reload.

Totals (pot, number of entries) use `pool.entryCount` before the lock, because
the page no longer holds every entry. A commissioner could write that counter
from a browser, so the rules now refuse it on BRACKET pools. "Poolwide Picks", the Reports tab and its
export show a message until the lock, because one player's picks are not the
pool's picks.

### Bug 2: payment list
- **Before the lock:** a new callable `getBracketRoster({ poolId })`. It allows
  `ownerId`, `managerUid`, or a confirmed SUPER_ADMIN, on BRACKET pools only. It
  reads with a field mask, so picks and the tiebreaker never leave the database.
  It returns: entry id, owner uid, entry name, status, paid status, payment
  method, score and the two dates. The page asks again after each payment, each
  delete, each change of `entryCount`, and when a payment tab opens. Owner names
  come from `publicProfiles`, as on the rest of the page: a commissioner may not
  read `users`.
- **After the lock:** the entries rule lets the pool's `ownerId` and
  `managerUid` read entries of a BRACKET pool whose `status` is LOCKED, LIVE or
  COMPLETED. NFL pools do not change.
- **One hole closed.** The rule also opens entries when `isLocked == true`. A
  commissioner can write that field on an OPEN pool from a browser, read every
  bracket, and set it back. `status: FINAL` has the same fault: the server still
  takes picks at FINAL. For BRACKET pools the rule will use the three statuses
  above and nothing else, for players too. They are the three at which
  `bracketEntries.ts` refuses every save. No code sets a BRACKET pool to FINAL. A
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
- With no time from the commissioner, Publish reads the tournament from the server
  at that moment. If the read fails, publish fails: "not read" is not "no time".
- A pool published before the bracket is announced has no tournament time to
  copy. Publish still works, and the commissioner sees a warning with a link to
  the lock time until one is set.
- The wizard's fixed season 2026 becomes the next tournament's year. This is bug
  5 in the test file, but bug 4 needs it: a new pool on the 2026 tournament has a
  lock time in the past and could not be published.

## 4. Tests
- Browser: the five `test.fail()` marks for these bugs come off. The commissioner
  test uses a full saved bracket. It checks the player's name, that the bracket
  does not open before the lock, that Mark Paid changes the list without a
  reload, and that the bracket opens after the lock.
- Emulator: `getBracketRoster` for owner, manager, super admin, player, stranger
  and an NFL pool, on an entry that HAS picks and a tiebreaker. The test compares
  the exact list of keys in the reply.
- Rules: BRACKET entries before and after the lock, for owner, manager, player
  and stranger, as single reads and as the two list queries that the page makes;
  `isLocked: true` on an OPEN pool, and status FINAL, open nothing.
- Unit: limit, publish time, season year.

## 5. Deploy order
1. Functions: `getBracketRoster`.
2. Rules.
3. The site (`www`, Coolify).

Between 1 and 3 the old page keeps today's behaviour: it shows less, never more.
Undo: redeploy the previous rules and site. No data is migrated.

## 6. Not in this plan
- Other players' bracket names before the lock. They see totals only.
- "Email Incomplete Entries" needs every user's email address, which a
  commissioner may not read. It fails for them today and still will.
- **A lock time for pools published early, without the commissioner.** The first
  draft let the auto-lock job use the tournament's time when the pool has none.
  The review showed that this needs a server deadline check in every save, a new
  check inside the lock transaction, and a dry-run switch. It gets its own plan.
- The AI Commissioner reads other players' picks (review finding 1.2). Older
  than this work, and it needs its own plan.
- **`publishBracketPool`**, an older callable that also publishes. No screen calls
  it (`grep -rn publishBracketPool src` finds nothing). Retire it separately.
- **The 30-second early lock.** The auto-lock job locks a BRACKET pool up to 30
  seconds before its time. That is so today for every pool with a lock time.
- Bugs 5 and 6 of the test file (impossible brackets, "Favorites"), and the
  prize button.
