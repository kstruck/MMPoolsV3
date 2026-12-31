# PLAN-BRACKET-LAUNCH-BUGS: review log

## Plan rounds

### Round 1: codex, on the plan text, 2026-12-30

VERDICT: REVISE, ten findings.

| # | Finding | Response |
|---|---|---|
| 1.1 High | A manager can set an OPEN bracket pool to FINAL. The rule would open every entry, and the server still takes picks at FINAL. | **Accepted.** The BRACKET rule uses LOCKED, LIVE and COMPLETED only, the three at which the server refuses saves. |
| 1.2 High | The AI Commissioner puts other players' picks in its prompt before the lock, and its answers are public. | **Not part of this change.** Older than this work. Reported to Kevin for its own plan. |
| 1.3 High | The auto-lock fallback leaves saves open until the job runs. | **Accepted by removal.** The fallback is out of this plan (§6). |
| 1.4 High | The lock transaction does not check the time and status again. | **Accepted by removal**, as 1.3. |
| 1.5 High | The fallback needs a kill switch and a dry run. | **Accepted by removal**, as 1.3. |
| 1.6 Medium | An owner filter with `orderBy score` needs a new index. | **Accepted.** No `orderBy`; the page sorts. |
| 1.7 Medium | The page must subscribe again at the lock, and must not ask for all entries for a stranger. | **Accepted** (§3, bug 1). |
| 1.8 Medium | The ledger cannot show names for a commissioner, and has no refresh after a payment. | **Accepted** (§3, bug 2). |
| 1.9 Medium | Reports and export read picks; roster rows have none. | **Accepted.** Both wait for the lock. The roster has its own type without `picks`, so the compiler refuses it there. |
| 1.10 Low | The privacy test used an entry with no picks. | **Accepted** (§4). |

### Round 2: codex, on revision 2 (`fab2c266`), 2026-12-30

VERDICT: REVISE, four findings.

| # | Finding | Response |
|---|---|---|
| 2.1 High | Publish before the tournament loads, or after a failed read, leaves a pool with no lock time. | **Accepted.** Publish reads the time from the server at that moment, and stops when the read fails. |
| 2.2 High | The totals use `entryCount`, which a commissioner can write. | **Accepted.** The rules refuse that write on BRACKET pools. An absent counter reads as 0. |
| 2.3 Medium | `publishBracketPool` has a different lock-time policy. | **Not changed.** No screen calls it. Listed in section 6 of the plan. |
| 2.4 Medium | The job locks up to 30 seconds before the time shown. | **Not changed.** It is so today for every pool with a lock time. Reported to Kevin. |

The loop stops here: both High findings are closed in code with tests, and the
code gets its own review rounds.

## Code rounds

### Round 1: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C1.1 P1 | The page copies the tournament's time into the lock box, so publish took it for the commissioner's choice and could save an old time. | **Accepted.** The page remembers what it copied. Only a different time counts as a choice. |
| C1.2 P2 | Money totals showed only the commissioner's own entries until the list arrived. | **Accepted.** The payment parts wait for the list. |
| C1.3 P2 | A submitted draft or another manager's payment does not reach an open list. | **Accepted.** A "Refresh list" button, with a line that says the list does not update by itself. |

### Round 2: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C2.1 P1 | "Use tournament lock" lost to a time saved before. | **Accepted.** `chosenLockAt`, with unit tests. |
| C2.2 P1 | After publish the lock box kept the old time, and Save Settings would write it back. | **Accepted.** The box takes the published time. |
| C2.3 P2 | Bracket health, Who to Root For, What-If and Analytics used the player's own entries as the whole pool. | **Accepted.** They wait for the lock. Compare and Vs. Chalk stay: they are about the player's own brackets. |

### Round 3: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C3.1 P1 | The page stays mounted from one pool to the next, so one pool's lock time could be published on another. | **Accepted.** The page is keyed by pool id. |
| C3.2 P2 | Before the lock every player was first in the standings. | **Accepted.** Standings and awards wait for the lock. |
| C3.3 P2 | With no tournament time any more, publish kept an old saved time. | **Accepted.** Publish always writes `lockAt`; 0 is "no time yet" and shows the warning. |

### Round 4: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C4.1 P1 | Save Settings on a draft wrote the tournament's time as if the commissioner chose it. | **Accepted.** A draft saves only a chosen time. The browser test saves, reloads, moves the tournament's time and publishes. |
| C4.2 P2 | The champion banner could crown every player in a pool that never locked. | **Accepted.** It waits for the lock. |
| C4.3 P2 | An old list could win over the server's entry counter. | **Accepted.** The list is used only when there is no counter. |

### Round 5: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C5.1 P2 | A lock time saved in another tab lost to the time this page filled in by itself. | **Accepted.** The saved time replaces it in the box. |
| C5.2 P2 | The Export menu, and with it the empty master bracket, was gone before the lock. | **Accepted.** The menu is back. Only the standings export waits for the lock. |

### Round 6: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C6.1 P1 | A saved time that changed in another tab was overwritten with the old one. | **Accepted, and the cause removed.** Six findings (C1.1, C2.1, C2.2, C3.1, C4.1, C5.1) came from one fault: the lock box mixed what it shows with what the commissioner chose. The page now stores only the choice (`lockEdit`) and works out the rest. |
| C6.2 P2 | "Mark All Paid" read the list again before every write had finished, when one write failed. | **Accepted.** It waits for all of them. "Delete user" had the same fault. |

### Round 7: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C7.1 P2 | At the lock the browser's cache can hold only the player's own entries, and the page took them for the whole pool. | **Accepted.** The first answer for the whole pool must come from the server. Unit test. |
| C7.2 P2 | A saved lock time could not be cleared. | **Accepted.** Clear means "use the tournament's time", and a draft may save it. |

### Round 8: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C8.1 P2 | A visitor who is not signed in saw the create button, and the server refused them at the end. | **Accepted.** The button says "Sign In to Create Your Bracket" and opens sign-in. Browser test. |
| C8.2 P2 | A lock time saved in another tab during Publish's one read is overwritten. | **Rejected.** The window is one read, and it needs two people to save the same pool at that moment. Every setting on this page is "last save wins", and the page shows the time that was saved. |

### Round 9: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C9.1 P2 | Payment buttons worked on an old list while the new one loaded; that could delete a payment method. | **Accepted.** The buttons are off until the current list is here, also after a failed read. |
| C9.2 P2 | Every tab change read every entry again. | **Accepted.** Only the three tabs that show the list read it. |

### Round 10: codex, on the diff, 2026-12-30

| # | Finding | Response |
|---|---|---|
| C10.1 P2 | Leave the payment tab and come back: the old list counted as current while the new one loaded. | **Accepted.** Closing a request makes its answer old. Unit test. |
| C10.2 P2 | A failed read turned off Cancel in an open delete dialog. | **Accepted.** The dialog is outside the part that is turned off. Unit test. |

This is the cap of 10 rounds. The two fixes above have no codex round.
