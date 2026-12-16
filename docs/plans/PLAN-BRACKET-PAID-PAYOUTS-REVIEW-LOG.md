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

Round 2 runs after Kevin answers D1, because options B and C change §4.
