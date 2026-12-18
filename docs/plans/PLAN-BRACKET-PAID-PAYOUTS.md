# PLAN: only paid bracket entries can be awarded prize money

> **STATUS: SIGNED 2026-12-16. Kevin chose option A for D1 ("Only paid entries
> win"), and D2 was stated as part of option A. Merged 2026-12-16 as PR 886.
> Not deployed.**
> Finding 1 of the 2026-12-15 code audit. Tracker:
> `docs/backlog/AUDIT-REMEDIATION-2026-12-15.md`.
> Companions: `PLAN-BRACKET-PAID-PAYOUTS-SWEEPS.md`,
> `PLAN-BRACKET-PAID-PAYOUTS-REVIEW-LOG.md`.

**Classification (`mmp-change-control` §1): PLAN-GATED, money and scoring.** It
changes which bracket entry is recorded as winning prize money, and how much.
No authorization change. No production data is written by shipping it.

## 1. What is wrong (verified on `origin/main` @ `b462efce`)

`finalizeTournamentPayouts` (`functions/src/bracketScoring.ts`) uses two
different groups of entries for one prize:

- the pot is `PAID entries x entryFee`;
- the awards go to every ranked entry, `PAID` or not.

So an unpaid entry in first place is recorded as winning money that the paid
entries put in. `poolPot.emulator.test.ts` pinned this as `it.fails()`. Run alone, that test
failed on a missing admin profile and never reached the payout code, so it
proved nothing then. The replacement sets the profile, and fails on the old code
with $20 recorded for the unpaid entry.

**Exposure, measured.** The callable is SUPER_ADMIN only. Nothing in `src/`
calls it and no schedule calls it. Nothing reads `amountWon` or `isWinner` off a
bracket entry (sweep S2). The platform moves no entry-fee money. So the wrong
figure is stored but no screen shows it today. Whether production holds any
such figure was not checked: that needs a production read.

## 2. No ruling covers this case

| Place | Who is in the pot |
|---|---|
| This finalizer, and `calculatePoolPot` for BRACKET | paid entries only |
| Bracket pool pages (pot tile, rules panel) | every entry |
| NFL season pools (`PLAN-WEEKLY-PRIZES` D8, `PLAN-PAYMENT-LEDGER` K6, signed 2026-08-15) | every entry, paid or not |

The NFL ruling was made for NFL pools. No document says whether an unpaid
bracket entry may win. So D1 went to Kevin.

## 3. Decisions

| # | Decision | Recommendation |
|---|---|---|
| **D1** | Can an unpaid bracket entry win prize money? | **No (option A).** Standings do not change. Prizes go down the standings to paid entries only. |
| **D2** | How is the prize pool worked out? | **Use the shared, signed prize maths**: `potBreakdown` (`shared/prizePot.ts`) and `splitPrizes` (`shared/prizeSplit.ts`). Charity comes off first, and prizes are whole dollars. Only these rounding and charity rules are shared with the rules panel on the pool page; the page counts every entry, so its pot can be larger (§6). Dollars nobody can be given are logged as a remainder, never added to first place. |

Options for D1:

- **A. Paid only.** Paid entries fund the pot and only paid entries win.
- **B. Same as NFL.** Every entry counts in the pot and every entry can win.
  The recorded prizes can then be more than the commissioner collected.
- **C. Paid pot, prize held back.** An unpaid winner's prize goes to nobody and
  the commissioner decides. Paid entries below do not move up.

D2 changes a figure even when everyone has paid: today charity is not taken off
and a split can contain part of a cent.

## 4. What changes (option A)

One pure function, `planBracketPayouts(settings, entries)`, in
`functions/src/lib/bracketPayouts.ts`. It does no reads and no writes.

1. Keep the entries whose `paidStatus` is `PAID`.
2. Give them places among themselves: 1 + the number of paid entries with a
   strictly better stored `rank`. Equal ranks stay tied. Gaps left by unpaid
   entries close.
3. Pot = `potBreakdown(settings, paidCount).net`.
4. Awards = `splitPrizes({ places, pot, ranked })`. A prize goes to the paid
   entry that finished in the place the prize names. Today the code ignores the
   named place and hands prizes out in list order. If the list names places 1
   and 3, the third paid entry wins the second prize; with only two paid
   entries that prize stays in the remainder.
5. It returns awards, pot and remainder, or a named reason for no award.

The callable calls it and writes the positive awards, in one batch per pool, so
a failure cannot leave a pool with only some of its awards.

**A pool is skipped, with a logged reason and a count in the response, when:**
- a paid entry has no valid rank, meaning a whole number from 1 up (scoring is incomplete, so any award could be wrong);
- the stored payout settings fail `payoutsSchema` (repeated places, or places
  plus bonuses above 100%), or `splitPrizes` refuses the pot or the ranks;
- any entry in the pool already has `amountWon` or `isWinner`. Writing new
  awards over old ones would leave two winners. This guard stays until finding 2
  replaces it with a safe correction.

One bad pool does not stop the others.

**Does not change:** `rank`, `score`, season history, recap emails, and who is
champion. An unpaid entry can still be champion of the standings.

## 5. Tests

- Emulator: a pool that already has an old unpaid winner is skipped and left as it was.
- Emulator: the `it.fails()` case becomes a normal `it()`, and also asserts that
  the first paid entry gets the $20.
- Unit, on the pure function:
  - an unpaid entry between two paid ones;
  - a tie between a paid and an unpaid entry;
  - a tie between paid entries across two prize places, and across the last one;
  - nobody paid; fewer paid entries than prize places;
  - a paid entry with no rank, 0, a fraction or NaN, so the pool is skipped;
  - an entry fee with cents;
  - charity on; whole-dollar remainder; charity above 100%;
  - places 1 and 3 with no place 2, with two and with three paid entries;
  - places plus bonuses above 100%, so the pool is skipped;
  - the awards plus the remainder equal the pot in every case.

## 6. Out of scope, recorded in the tracker

- Correcting a pool that already has awards is finding 2, the next PR. Until it
  ships, such a pool is skipped (§4).
- Refusing an unfinished tournament is also finding 2. Today it only logs a
  warning, and this plan does not change that.
- The bracket pages print a pot from every entry. Under option A that can be
  more than the prizes recorded. That is a separate frontend PR.
- Configured bonus prizes are never awarded by this finalizer. They stay in the remainder.
- A second run sends the recap emails again.

## 7. Deploy

Functions only. No rules, no index, no frontend, no data change.
Rollback: deploy the previous version of the function.
