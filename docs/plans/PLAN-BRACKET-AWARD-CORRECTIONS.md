# PLAN: correct bracket winners that are already saved

> **STATUS: SIGNED 2026-12-16. Kevin approved option A for D1, D2, D3 and D4
> ("Approve all four"). Not merged, not deployed.**
> Finding 2 of the 2026-12-15 code audit. Tracker:
> `docs/backlog/AUDIT-REMEDIATION-2026-12-15.md`.
> Companions: `PLAN-BRACKET-AWARD-CORRECTIONS-SWEEPS.md`,
> `PLAN-BRACKET-AWARD-CORRECTIONS-REVIEW-LOG.md`.

**Classification (`mmp-change-control` §1): PLAN-GATED, money, scoring and
production data.** It changes when a saved winner may be replaced. Shipping it
writes no production data. Running the correction does, one pool at a time.

## 1. What is wrong (read on `origin/main` @ `bf2a7942`)

1. **A saved winner cannot be corrected.** Since PR 886,
   `finalizeTournamentPayouts` skips any pool that has an award
   (`ALREADY_AWARDED`). That stops two winners for one prize, but a wrong winner
   stays. The answer can change after the first run: a game result is corrected,
   or the commissioner marks an entry paid or unpaid later (`bracketOps.ts`).
2. **An unfinished tournament only logs a warning.** Prizes can be saved on
   half-time standings. `tournament.isFinalized` cannot be the test, because
   only test and simulator code sets it to true.
3. **The saved rank can be old.** The finalizer trusts the stored `rank`. If a
   result was corrected and scoring has not run since, the wrong entry wins.
4. **Every run emails everybody again.** The "Final results" email goes to every
   owner on each run, also for a pool that was skipped.
5. **Awards are read outside a transaction.** An entry marked paid between the
   read and the write is missed.

**Exposure.** The same as finding 1: no screen or schedule calls the finalizer,
and nothing reads `amountWon` or `isWinner` from a bracket entry. Whether
production holds saved bracket awards was not checked.

## 2. What already exists

- **Payout Records** (`payoutRecords.ts`) are the record of what was really paid.
  They are never edited: a correction adds a new record that replaces the old
  one. They work for any pool type through the callable, but only the NFL pool
  page has buttons for them. The finalizer never reads them.
- **The pool audit log** (`writeAuditEvent`) is server-written, cannot be edited
  by a client, and can be written inside a transaction.

## 3. Decisions

| # | Question | Recommendation |
|---|---|---|
| **D1** | How is a saved winner corrected? | **A. Preview, then confirm.** The tool shows old and new winners and writes nothing. A super admin then confirms that exact preview, with a reason. |
| **D2** | What if the prize is already in the payout ledger, and the new result disagrees? | **A. Stop.** Nothing in that pool changes. The tool lists the conflict. The ledger is corrected first, by a person. |
| **D3** | Who gets an email after a correction? | **A. Nobody, automatically.** The commissioner tells the people. |
| **D4** | May prizes be saved before the tournament ends? | **A. No, never.** |

Other options:

- **D1 B:** running the finalizer again replaces winners at once. Fast, but one
  wrong result rewrites money history with no person looking. **D1 C:** report
  the difference and never fix it.
- **D2 B:** change the saved winner and only warn. The pool then says one person
  won and the ledger says another was paid.
- **D3 B:** send a "corrected results" email to everyone in the pool.
  **D3 C:** email only the people whose prize changed.
- **D4 B:** allow it with a typed override. The case for it is a cancelled
  tournament; with A, the commissioner settles that by hand.

## 4. What changes (all options A)

### 4.1 One pure comparison

`reconcileBracketAwards(intended, entries, ledger)` in
`functions/src/lib/bracketPayouts.ts`. No reads, no writes. It returns:

- `changes`: each entry whose saved award differs, with the old and new amount.
  An entry that no longer wins gets both award fields removed;
- `conflicts`: each person whose ledger total disagrees with the new result.

`planBracketPayouts` loses its `ALREADY_AWARDED` check, because this function
replaces it. Its result `none` means "nobody wins", so old awards show as
removals. Its result `skipped` still means "do not touch this pool".

**Ledger rule (D2).** Payout Records are per person, and some carry no entry id,
so the comparison is per person: the live `PLACE` amounts against the total of
that person's intended awards. A live `ADJUSTMENT` that is not 0 is always a
conflict, because nothing says what it was for. `BONUS` is ignored. A person
with neither is not a conflict. A conflict comes before every other result. When the ledger
is corrected to the new amounts (including to 0), the conflict is gone and the
correction can run.

**How a ledger conflict is cleared.** `recordPoolPayouts` with `supersedes`. No
screen does this for a bracket pool today, and no screen can create such a
record there either, so a conflict can only come from a direct call. The screen
in §4.5 must include this step. Until then a conflict stays blocked on purpose.

### 4.2 Checks before any award is saved

Both callables share them:

- **Finished:** exactly one game in the highest round, and every game from round 1
  up is `FINAL` with a winner. Otherwise refuse with `TOURNAMENT_NOT_FINISHED`.
  First Four games (round 0) are not checked.
- **Standings are current:** the ranking code in `scoreTournamentEntries` moves,
  unchanged, into a pure `rankBracketEntries`. If a stored score or rank differs
  from a fresh calculation, the pool is refused with `STANDINGS_OUT_OF_DATE`.
  The admin runs "Score Bracket Entries" and tries again.

### 4.3 `finalizeTournamentPayouts`: first awards only

Per pool, in one transaction that reads the tournament, pool, entries and ledger:

| Found | Result |
|---|---|
| no saved awards, no conflict | save the awards |
| saved awards equal the intended ones, no conflict | write nothing, report `unchanged` |
| saved awards differ | write nothing, report `NEEDS_CORRECTION` |
| the ledger disagrees | write nothing, report `LEDGER_CONFLICT` |

The "Final results" email is sent once per person per pool, with the
`idempotencyKey` that `sendEmail` already supports
(`bracket-recap:{poolId}:{uid}`). A second run sends nothing twice, and an email
that failed is tried again. No new pool field is needed. Email and season history
run only for a pool that was awarded, was `unchanged`, or has nobody to award. A
pool finalized by the old code has no key, so one more run could email it once
more; nothing in the app calls the finalizer, so this is accepted.

### 4.4 New callable `correctBracketAwards` (SUPER_ADMIN, one pool per call)

- `{ poolId }` is the **preview**. It writes nothing. It returns the pot, the
  changes, the conflicts and a `previewId`, which is a hash of those facts.
- `{ poolId, previewId, reason }` **applies** it. In one transaction it reads
  everything again and works out the result again. If the hash differs, it
  refuses with `PREVIEW_STALE`. If there is a conflict, it refuses with
  `LEDGER_CONFLICT`. Otherwise it writes the changes and one audit event with
  the old and new amount of every changed entry, the reason and the actor. All
  of it is saved, or none of it. A large change is split over several audit
  events of at most 500 entries each, in the same transaction, because one
  document holds at most 1 MiB. If Firestore refuses the size of the whole
  commit, nothing is saved and the error is returned.
- Running the same confirm twice is safe: the second one is `PREVIEW_STALE`.
- After a correction, season history for that pool is written again, because the
  champion may have changed. It keeps its original `completedAt`. No email (D3).

Rule 1 of `mmp-change-control`: the preview is the default and the limit is one
pool per call. There is no separate kill switch, because no schedule runs it.

### 4.5 No button in this change

Neither callable has a screen today. A Super Admin button with the preview table
is its own pull request after this one, and it includes clearing a ledger
conflict. It is needed before the 2027 bracket
pools finish. Until then this code can be deployed but not used from the site.

## 5. Tests

Unit (`bracketPayouts.test.ts`):

- no difference; changed leader; changed amount; removed winner; nobody wins now;
  an old award with cents; `isWinner` with no amount;
- ledger: agrees; disagrees; an adjustment that hides an old prize; corrected to 0; replaced records ignored; `BONUS`
  ignored; a record with no entry id; a person with two entries.

Unit (`rankBracketEntries`): the existing scoring tests pass unchanged, plus a
fixture that compares the moved code with the standings the old code wrote.

Emulator:

- second run with no change writes nothing and sends no second email;
- an email that failed on the first run is sent on the second;
- more than 500 changes are saved together, with every change in the audit log;
- the audit's case: A holds $20, B is now first. The finalizer reports it and
  writes nothing. Preview writes nothing. Confirm leaves only B with $20;
- zero pot and empty places clear the old award after confirm;
- an entry marked paid between preview and confirm gives `PREVIEW_STALE`;
- a ledger conflict blocks, also when the saved awards are already right, and clears after the ledger is corrected through the
  real `recordPoolPayouts` callable;
- unfinished final, a final with no winner, and a finished final with an
  unfinished earlier game, are refused;
- old standings are refused, with no email;
- the audit event holds the old and new amounts; a failed write saves nothing;
- a normal user and a commissioner are refused.

## 6. Not in this change

- The bracket page pot that counts every entry, and bonus prizes that are shown
  but not awarded (tracker, new defects).
- Any correction of production data. After the deploy, a preview per finished
  pool shows whether one is needed. Kevin decides on each.

**Considered and rejected:** making the ledger the only store of bracket awards,
as NFL pools do with `seasonPlaces`. It is the better long-term shape, but it
needs new bracket screens and a move of old data. That is more than this fix.

## 7. Deploy

Functions only: `finalizeTournamentPayouts`, `correctBracketAwards`,
and every function that imports `bracketScoring.ts`. No rules, no indexes.
To undo: deploy the previous version. Corrections already confirmed stay, and
each one's old amounts are in the pool audit log.
