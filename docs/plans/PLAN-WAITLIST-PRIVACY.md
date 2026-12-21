# PLAN: move waitlist names and emails off the public pool document

> **STATUS: DRAFT, NOT APPROVED. Nothing is built.** Written 2026-12-21 against
> `origin/main` @ `58ad2cf2`.
>
> Kevin: *"Plan only, no code: moving waitlist names and emails off the public
> pool document. This touches production data, so write a PLAN file and ask me
> before anything else."*
>
> **Classification (`mmp-change-control` §1): PLAN-GATED.** It touches
> production data (a migration) and authorization (`firestore.rules`).
> It touches no money and no scoring.
>
> Companions: `PLAN-WAITLIST-PRIVACY-SWEEPS.md`, `PLAN-WAITLIST-PRIVACY-REVIEW-LOG.md`.

## 1. The problem

A full Squares grid offers a waitlist. `joinWaitlist` stores each person's name,
email, join time and user id in the `waitlist` array on `pools/{poolId}`.

`firestore.rules` has `allow get: if true` on that document, because a guest must
be able to open a pool link. Rules cannot hide one field of a document. So anyone
who has a pool id can read every name and email on its waitlist, without an
account. The page does not show them, but the data reaches every visitor's browser.

Player contact details had the same fault (audit finding H1). They were moved to
`pools/{poolId}/squarePrivate`. This plan does the same for the waitlist.

**Not known:** how many production pools have a waitlist, and how many people are
on them. Production was not read for this plan. The dry run in §5 measures it.

## 2. The design

**One document for each person: `pools/{poolId}/waitlist/{entryId}`.**

- Fields: `name`, `email`, `timestamp`, `userId`. The same as today.
- `entryId` is a SHA-256 hash of the lower-case email. One email can be on the
  list only once, whoever writes it.
- **Read:** the pool's `ownerId`, its `managerUid`, or a super admin. The same
  three as `squarePrivate`.
- **Create and update:** the server only.
- **Delete:** the same three. The commissioner's "remove" and "Clear List"
  buttons delete documents directly.

Why one document for each person, and not one document with a list:

- "Remove" deletes exactly one person. Today the page writes back its whole copy
  of the list, so a person who joined after the page last updated can be lost.
- No new callable is needed.
- The pool `update` rule does not change. That rule is close to the limit of 1000
  expressions for each request.

A join stops writing to the pool document, so it also stops running the pool
triggers.

### What changes, file by file

| File | Change |
|---|---|
| `functions/src/waitlist.ts` `joinWaitlist` | In one transaction: read the pool, read the subcollection, refuse a duplicate or a full list, create the entry. Limits and the confirmation email stay as they are |
| `functions/src/waitlist.ts` `onSquareReleased` | When squares were released, read the subcollection and mail it. It must read only after it finds a released square: it runs on every pool write |
| `functions/src/waitlist.ts` new `onPoolDeleted` | Delete the entries when a pool is deleted. See D3 |
| `functions/src/reminders.ts` `notifyWaitlist` | Takes the entries as an argument. Remove the empty `if` block at line 543 |
| `firestore.rules` | One new `match /waitlist/{entryId}` block. **The existing `waitlist` clause in the pool rule stays** (§4) |
| `src/components/AdminPanel.tsx` | Subscribe to the subcollection, as it does for `squarePrivate`. The buttons delete documents |
| `src/components/routes/PoolRoute.tsx` | Remove the browser's own duplicate check. The server makes that check already |
| `src/components/Grid.tsx` | Remove the "N people are already on the waitlist" line. See D1 |
| `src/services/dbService.ts` | Add subscribe and delete. Remove `addToWaitlist`: nothing calls it, and the rules refuse it |
| `src/types/index.ts`, `functions/src/types.ts` | Remove `waitlist` from the pool type, so that new code cannot use it by mistake |
| `functions/scripts/backfillWaitlistPrivate.mjs` | New migration script (§5) |
| `docs/security/SECURITY-HARDENING.md` | Remove the row from "Remaining risks" when the migration is verified |

### For a short time the server reads both places

Between the functions deploy and the migration, some people are in the old array
and some are in the new subcollection. In that time `joinWaitlist` checks both for
duplicates and for the limit of 100, and `onSquareReleased` mails both, once for
each email. Nobody misses an email. A later clean-up PR removes the old reads.

## 3. Decisions for Kevin

**D1. The line "N people are already on the waitlist" on the public page.**
The number would need a new public field on the pool document. A settings page that
saves an old copy of that field would then have its whole save refused.
- **A (recommended): remove the line.** Commissioners still see the number.
- B: keep it, with a public counter that the server keeps, and accept that work.

**D2. Waitlists of finished pools.**
- **A (recommended): move every entry.** Nothing is lost.
- B: delete the entries of finished pools. Less personal data is kept, but the
  delete cannot be undone after the 7-day recovery window.

**D3. When someone deletes a pool.**
Today the waitlist goes with the pool document. Firestore does not delete
subcollections, so after this change the names would stay unless we delete them.
`squarePrivate` has this fault now: player emails and phone numbers stay after the
pool is gone.
- **A (recommended): the new trigger deletes both** `waitlist` and `squarePrivate`
  when a pool is deleted from now on.
- B: it deletes only `waitlist`. The `squarePrivate` fault becomes its own task.

Either way, details left by pools deleted in the past are not touched.

## 4. Order of work

Each step needs Kevin's approval. The order matters.

1. **PR 1:** all code, rules, tests and the script. No production change.
2. **Deploy functions.** New joins go to the private place from now on.
3. **Deploy rules.** The commissioner can read and delete the private entries.
4. **Redeploy `www`.** Until step 6, the commissioner page shows only the people
   who joined after step 2. All others still get their emails.
5. **Dry run** of the migration. Kevin sees the counts.
6. **Export, then migrate** (§5), on the same day as step 4.
7. **Verify** (§6).
8. **PR 2:** remove the reads of the old array. Deploy functions.

Functions go before rules, as the deploy rule requires. If `www` went before the
rules, the commissioner's list would be refused and look empty.

**Browser tabs that still run the old page** cannot put names back after the
migration. The existing rule lets a manager only remove entries from the old
array, and an array that is gone has nothing to keep. That is why the clause stays.
A super admin's tab is not covered: the update rule lets a super admin write
almost any field. So close or reload super admin tabs before step 6.

## 5. The migration

`functions/scripts/backfillWaitlistPrivate.mjs`, on the pattern of
`backfillSquarePrivate.mjs`.

- **Dry run is the default.** Only `--commit` writes.
- It prints pool ids and counts. **It never prints a name or an email.**
- For each pool that has the `waitlist` field, one transaction reads the pool and
  its private entries, creates what is missing, and removes the old field. A pool
  is changed completely or not at all, and a join at the same moment is not lost.
- If a person is in both places, the earlier join time is kept.
- It moves every entry, also in a list of more than 100. The limit only stops new
  joins.
- An entry without a usable email: the script skips that whole pool and reports
  its id. It drops nothing without a decision.
- It does not change `updatedAt`.
- A second run finds nothing to do.

**Triggers.** Each migrated pool gets one write, so the `pools/{poolId}` triggers
run once for it. PR 1 must show with an emulator test that a write which only
removes `waitlist` sends no email. The sweeps file lists the triggers.

**Before `--commit`:** a full Firestore export, as for the Squares reopening.
Kevin runs the export and the script. The agent does not write production data.

## 6. How we prove it worked

1. A second dry run reports 0 pools.
2. A read of a migrated pool **without a login** shows no `waitlist` field, and a
   read of its `waitlist` subcollection is refused.
3. The moved, merged and skipped counts add up to the dry run's total.
4. On a test pool: join, see the entry as commissioner, release a square, get the
   email, remove the entry.
5. Production keeps 7 days of old versions. **Not checked:** whether a caller
   without a login can ask Firestore's REST API for an old version with
   `readTime`. Test this right after step 6 of §4. If it works, the old lists stay
   readable that way until 7 days have passed.

**Tests in PR 1:** a rules test (guest, other user, player, owner, manager, super
admin; "Clear List" with 100 entries in one batch); emulator tests for join,
duplicate in either place, full list across both places, release mail without
repeats, and pool deletion; a test of the migration planner; and an invariant test
that fails if code writes `waitlist` to a pool document again.

## 7. Undo

- **Before the migration:** deploy the previous functions, rules and `www`. People
  who joined after step 2 are only in the subcollection, so run the script with
  `--reverse` too.
- **After the migration:** the old code reads the array, so `--reverse` must copy
  the entries back, or no waitlist email goes out. This makes the emails public
  again. A fix to the new code is better than an undo.
- **Lost data:** restore from the export, or from the 7-day recovery window.

## 8. Risks

| Risk | Answer |
|---|---|
| Names were already copied by someone | This plan cannot undo that. We have not looked for signs of it |
| Backups and exports hold the old lists | They are not public. They expire or are deleted by their own rules |
| `joinWaitlist` tells a caller that an email is already on the list | It does so today. The limit is 10 calls an hour for each network address. Not changed |
| "Clear List" deletes up to 100 documents and each delete looks up the pool | The rules test runs that exact batch |
| The new delete trigger removes contact details of a pool deleted by mistake | Restore them with the pool, from the export or the recovery window |

## 9. Not in this plan

- Other personal data on the pool document, such as `contactEmail`.
- A time limit for keeping waitlist entries.
- `squarePrivate` details left by pools that were deleted in the past.
- App Check enforcement.
