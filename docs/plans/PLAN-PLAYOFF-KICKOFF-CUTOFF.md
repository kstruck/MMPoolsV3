# PLAN: the server closes the Playoff Challenge at the first kickoff

> **STATUS: APPROVED by Kevin 2026-12-31, D1 = A and D2 = A. Built, NOT deployed.**
> Kevin approves the merge and the deploy. Both must be done before Sat 2027-01-16 4:30 PM ET.
> Live count 2026-12-31 (read only): 2 playoff pools, both unlocked, both with a lock
> time no later than the kickoff. The rule changes neither.
> Written 2026-12-31 against `origin/main` @ `2aefd9de`.
>
> Kevin, 2026-12-31: *"Write the plan. I write the plan as a separate PR; no code
> or deploy until you approve it."*
>
> **Classification (`mmp-change-control` §1): PLAN-GATED.** It decides who may
> create a pool and until when a pick counts (authorization and scoring). It
> touches no money, no stored data and no `firestore.rules`.
>
> Companions: `PLAN-PLAYOFF-KICKOFF-CUTOFF-SWEEPS.md`, `PLAN-PLAYOFF-KICKOFF-CUTOFF-REVIEW-LOG.md`.

## 1. The problem

The first Wild Card game starts Sat 2027-01-16 at 4:30 PM ET. Nobody should make
a pool, or rank teams, after that: they would be watching the teams they rank.

The website enforces this: PR #957 caps the lock time, and PR #832 (open) stops
members from creating after the kickoff. The server does not. A person who calls
the server without the website has three ways around it:

| # | Way around | Where |
|---|---|---|
| 1 | Create a pool during the first game. The server refuses only once a result is stored. | `functions/src/poolOps.ts:426-442` |
| 2 | Create a pool early, with a lock time after the kickoff. The server asks only that it is in the future. | `functions/src/poolOps.ts:428-431` |
| 3 | Create a normal pool, then move its lock time later with a direct database write. The rules let a manager move it to any future time until it passes. | `firestore.rules:612-615` |

Way 3 was not in the codex finding on #832. A rule on creation alone leaves it open.

In all three, `submitPlayoffPicks` takes picks until the pool's own lock time or
the first stored result (`shared/playoffRules.ts:164-174`).

**Not known:** if any production pool has a lock time after the kickoff.
Production was not read for this plan. Step 1 of §5 measures it.

## 2. The design

**One date, in `shared/`, used by the website and the server.** A new file
`shared/playoffKickoff.ts` holds the first kickoff of each season:
`{ '2026': <2027-01-16T16:30-05:00> }`. `src/config/playoffSchedule.ts` keeps its
list of games, and a test fails if its first game and this date differ.

**Rule A: creation** (`createPool`, type `NFL_PLAYOFFS`).

- At or after the kickoff: refused, with the reason. A confirmed super admin may
  still create. The existing refusal at the first result stays, for everyone.
- Before the kickoff: a lock time later than the kickoff is refused, for everyone.
- The role is `claimRole`, which `createPool` already has from
  `confirmedAdminClaim`. An unconfirmed claim counts as a member.
- The check and the pool's `createdAt` use the same `now` (`poolOps.ts:384,407`).
  A creation that passes just before the kickoff and is written just after it is
  an early pool to rule B, so it takes no picks.

**Rule B: picks.** A new pure function `playoffLockAt(pool)` in
`shared/playoffRules.ts` returns the time the pool really locks:

- the pool's `lockDate` or the season's kickoff, whichever is earlier;
- the kickoff, when the pool has no readable `lockDate`;
- the pool's own `lockDate`, when the pool was created at or after the kickoff
  (only a super admin can do that), or when the season has no kickoff on file.

`playoffPicksClosed` uses it in place of `pool.lockDate`. That one function
already decides picks, edits, a member's deletes, the reveal and both pick pages,
so way 3 closes in every place at once. A commissioner can still delete any entry
at any time, as today (`playoffPools.ts:451-456`). `createdAt` is safe to trust: the server writes
it, and the rules refuse a manager's change (`firestore.rules:167`).

The places that read `lockDate` themselves move to `playoffLockAt`, so that they
say and do the same: the lock job, the lock reminder, the AI's lock facts and the
pool page (sweep S1).

**The last moment.** `submitPlayoffPicks` checks the time, then waits for one
database read, then stamps `savedAt`. A pick can pass the check just before the
kickoff and be stamped after it. The same transaction checks `savedAt` again
before it writes (codex r1). A member's delete gets the same second check.

**No stored data changes.** A pool with a late `lockDate` keeps it on file. The
server closes it at the kickoff anyway.

## 3. What was rejected

- **Only rule A.** It leaves way 3 open.
- **A cap in `firestore.rules`.** It needs the date typed into the rules every
  year, and a rules deploy. Rule B makes the stored value harmless instead.
- **The date in `config/playoffs`.** Kevin could then change it without a deploy,
  but it adds a read to every pick and a new admin field. Worth a look next year.
- **Refuse when the season has no date on file.** A forgotten yearly update would
  then close the format. Without a date, today's rules apply.

## 4. Decisions for Kevin

**DECISION NEEDED, D1: how much.**
A = creation and picks (rules A and B). B = creation only; way 3 stays open.
Recommended: **A**.

**DECISION NEEDED, D2: may a super admin still create after the kickoff?**
A = yes, until the first result, as on the website in #832. The browser test
needs it after Jan 16. Picks in such a pool stay open until its own lock time or
the first result.
B = nobody. Recommended: **A**.

## 5. Order of work

1. **Measure (read only).** List this season's playoff pools that are unlocked
   and have a lock time after the kickoff, or none, or one that cannot be read
   (today those never lock by themselves). Report the count to Kevin. If it is
   not zero, tell those commissioners before the deploy: their picks close earlier.
   List unlocked playoff pools with a missing or odd `season` too. Neither the
   lock job nor the scoring reads them (`playoffPools.ts:61-66`), so a pick in one
   wins nothing. Kevin decides about each one; the code does not handle them.
2. **One PR** with the code and the tests in §6. All gates, codex, Greptile.
   Kevin approves the merge, because it touches scoring and permissions.
3. **Deploy by name**, in small groups, when no NFL game is live. These run the
   changed code (sweep S3):
   - `createPool`, `submitPlayoffPicks`, `managePlayoffEntry`
   - `autoLockPools`, `onPoolLocked`, `runReminders`
   - `updateGlobalPlayoffResults`, `checkPlayoffScores`
   - `onAIRequest`

   🛑 Production has a live scorer. The PR body must say that this deploys into it.
4. **Redeploy `www`** in Coolify (Kevin), so the pages show the same lock time.
   It can be the same redeploy as #832.

**Deadline: live before Sat 2027-01-16 4:30 PM ET.** Target: before #832 merges,
about Jan 10. #832 does not depend on it and can go first.

**If it goes live after the kickoff:** a lock does not remove a late pick, and the
scoring counts it. Before any score is saved:

1. List every entry of this season with `submittedAt` at or after the kickoff.
   That covers new picks and edits. An edit replaced the older ranking, and the
   older one is not kept.
2. Give Kevin the list. Kevin decides about each entry.
3. List the pools created between the kickoff and the deploy. Rule B reads them as
   super admin pools. Lock each one that a member made.

**Rollback:** deploy the same functions from the commit before. That works only
until the kickoff. ⚠️ From the kickoff the lock job puts every player's picks on
the public pool page, and that cannot be taken back. So a wrong date cannot be
repaired after it has passed. **Before the deploy, and again when the NFL names
the first game, check the date against the published schedule.**

## 6. Tests

- **Unit, `playoffLockAt`:** earlier lock kept; later lock capped; missing and
  unreadable lock; pool created after the kickoff; season with no date; a
  Firestore Timestamp in `lockDate` and in `createdAt`; the exact kickoff moment.
- **Emulator, `createPool`:** a member before, at and after the kickoff; a super
  admin after it; an unconfirmed super admin claim; a late lock time; a stored result.
- **Emulator, picks:** a pool whose `lockDate` was moved past the kickoff refuses
  a new ranking, an edit and a member's delete at the kickoff, still lets the
  commissioner delete, and is locked and revealed by the lock job. A pick whose
  `savedAt` lands on the kickoff is refused.
- **Parity:** the website's first game equals the server's date.
- ⚠️ **The clock.** `playoffChallenge.emulator.test.ts` creates pools with a lock
  48 hours from now (line 75). Under rule A those tests would start to fail on
  Jan 14. The tests must replace the kickoff date, not depend on today's date.
- **Two browser tests create a playoff pool:** `playoff-pool.spec.ts` and
  `create-pool.spec.ts:109`. After the kickoff both must create as a super admin.
  The helper sets only the role on the user document
  (`tests/e2e/helpers.ts:77-106`); rule A also needs the role in the sign-in
  token. Both must call `syncMyClaims` and refresh the token first, as
  `src/hooks/useEnsureAdminClaims.ts` does (codex r1).

## 7. Risks

- **The NFL moves the first game.** Later: picks close too early, and for good.
  Earlier: they close too late. Both need a functions deploy and a `www` redeploy
  BEFORE the earlier of the two times. Check the kickoff time when the NFL names
  the first game. ⚠️ A later date does not move pools that already stored the old
  kickoff as their own lock time. List them before the old time and ask each
  commissioner to move the lock. Do not touch a lock that was set earlier on purpose.
- **Next season.** Add the 2027 date with the 2027 schedule. Without it the server
  falls back to today's rules, and the parity test fails as soon as the website's
  schedule names a season the server does not have.

## 8. Out of scope

- The coupon box that empties on Back in the create wizard (noted in #832).
- The same kind of cap for other pool types.
