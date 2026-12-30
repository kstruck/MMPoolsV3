# PLAN-BRACKET-PAID-PAYOUTS: review log

Sweeps: `PLAN-BRACKET-PAID-PAYOUTS-SWEEPS.md`.

## Review rounds

### Round 1: codex (`gpt-5.6-terra`), on the plan text, 2026-12-15

VERDICT: REVISE. It found nothing wrong in how the three D1 options are described.

| # | Finding | Response |
|---|---|---|
| 1.1 High | The plan only tells operators not to run the finalizer twice. On a pool with an old unpaid winner it would add a second winner. | **Accepted.** The finalizer skips any pool that already has `amountWon` or `isWinner` (§4), with an emulator test. Finding 2 replaces the guard. |
| 1.2 High | An unfinished tournament is still paid out. | **Accepted as a defect, kept in finding 2.** A simple refusal on `isFinalized` would block every real tournament: no writer in the application sets it to true (`git grep -n isFinalized -- functions/src src`; `espnBracket.ts` says the same). Finding 2 must decide "finished" from the championship game. |
| 1.3 Medium | With places 1 and 3 and no place 2, closing the gaps can leave the place 3 prize unreached. | **Partly rejected.** In the example only two entries paid, so there is no third paid finisher and the prize belongs in the remainder. It did show that today's code ignores the named place, so §4 now says so, and two tests were added. |
| 1.4 Medium | `splitPrizes` checks places only, so places plus bonuses above 100% passes. | **Accepted.** The stored settings are checked with `payoutsSchema` first. Tests added. |
| 1.5 Medium | "The pool pages already print it this way" is false: they count every entry. | **Accepted.** D2 now says only the charity and rounding rules are shared, and points to §6. |

Kevin chose option A on 2026-12-16, so §4 stands as written.

### Round 2: codex (`gpt-5.6-terra`), on the signed plan, 2026-12-16

VERDICT: REVISE, two findings.

| # | Finding | Response |
|---|---|---|
| 2.1 High | A fee with cents gives a pot with cents; skip such pools. | **Rejected, with a test.** Prizes stay whole dollars, and cents in the remainder are what `splitPrizes` defines it for ("whole-dollar rounding"). Skipping would leave a valid $10.50 pool with no winners. |
| 2.2 Medium | A stored rank of 0, a fraction or NaN could be turned into place 1 by the re-ranking. | **Accepted.** Ranks are checked before re-ranking. Tests for missing, 0, negative, fraction and NaN. |

### Code round 1: codex (`gpt-5.6-terra`), `--base origin/main`, 2026-12-16

One finding.

| # | Finding | Response |
|---|---|---|
| C1.1 P1 | A pool with more than 500 winners exceeds Firestore's 500-write batch limit; split the writes. | **Rejected.** The current limits page (<https://firebase.google.com/docs/firestore/quotas>, "Writes and transactions", read 2026-12-16) lists a request size of 18 MiB and a time limit, and no limit on the number of writes. Its only 500 is field transformations on one document; these updates use none. Splitting would also bring back the half-awarded pool that the `ALREADY_AWARDED` guard could not recover from. A test commits 501 awards, but the emulator is not proof of the production limit; the limits page is the evidence. |

### Code round 2: codex (`gpt-5.6-terra`), `--base origin/main`, 2026-12-16

One finding, the same as C1.1, with no new evidence. **Rejected again**, now on
Google's own words. Firestore release notes, 2023-03-29
(<https://cloud.google.com/firestore/docs/release-notes>): Firestore "no longer
limits the number of writes that can be passed to a `Commit` operation". The
source is now cited beside the code. Comments elsewhere in `functions/src` still
name the old limit; their chunking is harmless and is not changed here.

### Code round 3: codex (`gpt-5.6-terra`), `--base origin/main`, 2026-12-16

Clean, no findings. It could not run the tests itself (`esbuild` `EPERM` in its
sandbox). After this round only the arithmetic in the 501-award test changed: it
used 100 places of 1%, and each place drops its cents first, so the right award
was $9 and not the $10 the test expected. It now uses one place of 100%.
