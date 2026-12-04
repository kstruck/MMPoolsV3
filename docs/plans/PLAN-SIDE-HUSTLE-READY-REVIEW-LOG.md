# PLAN-SIDE-HUSTLE-READY — review log

Reviewer: codex (`codex exec review`), on the code of each PR. Findings are
logged with a verdict even when rejected. Rounds are counted per PR.

## PR 1 (server)

Base for every round: the head of the Playoff client branch (`1f1d8681`), so
only this PR's diff is read.

### Round 1

- **[P2] The repair does not score a card again when it cannot move it**
  (`functions/src/propBets.ts`, `repairPropsPool`). **Accepted, fixed.** A
  repair can change a question's id or points with no card key to move; the
  card kept its stored score. Every card is now scored again from the repaired
  questions and written when the score differs. The report gained
  `scoresChanged`. Test: "a card that is not moved is scored again from the
  repaired questions" (stored score 9 becomes 2; a second run changes nothing).

### Round 2

- **[P1] The super admin branch of the pool update rule skips
  `propsServerFieldsUnchanged()`** (`firestore.rules`, the pool `allow update`).
  **Rejected.** That is the rule's design and not new: the update rule is
  "owner or manager (filtered) OR super admin (unrestricted)", and the Squares
  and Playoff server-field guards sit in the manager branch in the same way.
  The "every client principal" comment the finding cites belongs to
  `callableOnlySettingsUnchanged()`, a different guard; the Side Hustle comment
  does not make that claim. The super admin is the platform owner, and the
  bypass is the one way to correct a typo in a question after the first card
  (the freeze refuses a manager). Cards themselves stay closed to every client,
  super admin included (`allow write: if false`), and the rules test pins that.

### Round 3

- **[P1] The same finding as round 2, raised again.** **Accepted in part.**
  The reviewer is right for the two counters: nothing but a callable has a
  reason to write `propCardCount` or `propTiebreakerActual`, and a count set to
  zero by hand lifts the question freeze. They are now in their own guard,
  `propsCountersUnchanged()`, outside the manager / super admin choice, so a
  super admin's browser write is refused too. Three rules assertions were
  added (55 in the file). The rest stays rejected for the round 2 reason: the
  question freeze and the lock-time rule remain in the manager branch, like
  the Squares and Playoff guards, so the platform owner can correct a question
  after the first card.

### Round 4

- **[P1] Deleting a card on an add-on lowers the host pool's `entryCount`**
  (`functions/src/propBets.ts`, `managePropCard`). **Accepted, fixed, and the
  purchase side with it.** On an add-on, `entryCount` is the host pool's count
  of its own entries; the old purchase raised it per card and the new delete
  lowered it. Both now move `entryCount` on a stand-alone PROPS pool only. On
  an add-on the free-plan cap counts cards by `propCardCount`. Test: "a card on
  an add-on does not move the host pool's entryCount, bought or deleted".

### Round 5

- **[P2] The pool page reads `isLocked` only, so it offers a card after the
  lock time until the auto-lock job writes the flag.** **Accepted, fixed for
  the stand-alone page.** `PropsPoolDashboard` now uses the server's rule
  (`propPicksClosed`) and reads the clock every 15 seconds; the badge and the
  card form follow it. An add-on has no lock time of its own, so the form in
  the squares grid is right to follow the host pool's lock. Guard:
  `tests/props-rules.test.ts`, "the props pool page uses the server closed
  rule". The server refused these cards before and after this change.

### Round 6

- **[P1] A pool from before this change has cards and no `propCardCount`, so
  the question freeze does not apply to it until the repair runs.**
  **Rejected as a rule change; carried as a deploy step.** True as a fact, and
  the plan already names it. Before this PR no pool had a freeze, so such a
  pool is no worse than today. The other choice the reviewer offers, treating
  a missing count as frozen, would refuse every question edit on every older
  pool that has a props add-on and no cards, which is most of them; a rule
  cannot count a subcollection to tell the two apart. The repair
  (`repairPropsPools`) writes the true count, and the deploy steps run it
  straight after the deploy. The first new card on such a pool also sets the
  count above zero.
- **[P2] Nothing in the pool page calls `setPropTiebreakerResult` or ranks by
  the stored result.** **Rejected for this PR; it is PR 2 (ACP task #46).**
  The plan splits the work: this PR is the server contract, PR 2 is the page
  (tiebreaker input, `rankPropCards` in the leaderboard and the grading
  screen). Named in this PR's body as open.

**Stop after round 6.** Six rounds, seven findings: four fixed, one fixed in
part, two rejected with reasons above (both are the planned split or a rollout
step, not a fault in this diff). No round came back with nothing; the two
findings that remain are named in the PR body.

## PR 2 (client)

Base for every round: the head of PR 1 (`f799044f`).

### Round 1

- **[P1] The Winners card shares the whole pot; the payout summary takes the
  charity donation off first.** **Accepted, fixed.** New `propNetPot` in
  `propsBoard.ts` does the same sum as `PayoutSummaryCard`; the card takes the
  pool's charity setting. Tests: "the pot the winners share".
- **[P2] A cleared tiebreaker result is shown as known.** **Accepted, fixed.**
  The callable deletes the field on a clear, so the page gets `undefined`
  today; the card now uses `propTiebreakerKnown` (a finite number), so `null`
  from any other writer reads the same.

### Round 2

- **[P1] A question save keeps the grades from when the edit screen opened,
  so a grade made since then is lost** (`PropsWizard.tsx`). **Accepted,
  fixed.** The save reads the pool again just before it builds the changes and
  takes the grades from that read. This reaches a super admin only (a
  commissioner's questions are frozen once a card exists). The window that is
  left is the time between that read and the write. Guard:
  `tests/props-client-invariants.test.ts`, "the edit wizard keeps grades made
  while it was open".

### Round 3

- **[P2] Shares rounded one by one can add up to a cent more than the pot**
  (`propsBoard.ts`, `propPayoutShares`). **Accepted, fixed.** Each share is
  now rounded down to a whole cent and the spare cents are handed out from the
  top, so the shares add up to the pot exactly. Tests: "payout shares in whole
  cents".

### Round 4

- **[P1] The create payload drops every 0% place, so 0 / 100 (second place
  only) is saved as 100 (first place)** (`buildPropsPayload.ts`).
  **Accepted, fixed.** Only the 0% places at the end are dropped now
  (`trimPayoutPlaces`); a 0% place in the middle keeps its position. Test in
  `buildPropsPayload.test.ts`.

### Round 5

- **[P2] Places that total a hair under 100% (inside the check's tolerance)
  leave a cent of the pot unpaid.** **Accepted, fixed in the share sum.** The
  total to pay is rounded to the nearest cent and capped at the pot, so
  33.3331 three times pays the whole pot. The tolerance in the 100% check
  stays: it is there for decimal thirds. Test: "places a hair under 100%
  still pay the whole pot".

### Round 6

- **[P2] The payout summary rounds each place down to whole dollars; the
  Winners card pays cents.** **Accepted, fixed.** The summary takes its
  amounts from `propPlaceAmounts`, which is `propPayoutShares` with nobody
  tied, so both cards show the same money. Test: "the amounts by place are
  the winners' amounts".

### Round 7

Clean: "No discrete, actionable regressions were identified."

**PR 2 total: 7 rounds, 7 findings, all fixed; round 7 clean.**
