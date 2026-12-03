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
