# PLAN-SIDE-HUSTLE-READY

Written 2026-12-03 by Claude, at Kevin's direction: "For the Side-Hustle, fix
everything so the pool is ready to go. Originally, it was meant as an add-on to
other pool types, but I want a stand-alone version as well." ACP board tasks
#45 (server, shared, rules: PR 1) and #46 (pool page and wizard: PR 2).

**Classification (mmp-change-control §1): plan-gated.** It changes
authorization (`firestore.rules`: who may read and write a prop card, what a
commissioner may write on the pool), scoring (how a card is checked and scored)
and production data (a repair callable for pools saved without question ids).
It records who paid (`isPaid` on a card), but it does not move money: Stripe
and the billing path are unchanged, and the platform never touches participant
money.

**Sign-off:** Kevin asked for this work to be done overnight without stopping
and said "I will approve anything that needs approval." The plan and the code
are in one pull request; his merge is the sign-off. Nothing here is deployed,
and no production data is written, by the author.

## Implementation status

| Item | Status |
|---|---|
| S1 question ids and points, at create and in the wizard payload | done, PR 1 |
| S1 repair callable for pools saved without ids (`repairPropsPools`) | done, PR 1. Dry run by default. Kevin runs it |
| S2 every card write is a callable; rules refuse client writes | done, PR 1 |
| S3 lock time: required at create, enforced in the card transactions, auto-lock job, grading refused while open | done, PR 1 |
| S4 card privacy before the lock; no email on a card; sign-in required | done, PR 1 |
| S5 tiebreaker result stored by a callable; one shared rank function | done, PR 1 (stored and ranked in `shared/`); shown on the pool page in PR 2 |
| S6 `gradeProp`: super admin, clear, void, option check, chunked and idempotent scoring | done, PR 1 |
| S7 `purchasePropCard`: pool check, answer check, card limit in a transaction | done, PR 1 |
| S8 questions frozen once a card exists | done, PR 1 (rules) |
| S9 one option-count rule | done, PR 1 |
| S10 reminders for props pools | NOT done. Named under "Open" |
| S11 audit type of `updatePropCard`; tiebreaker 0 | done, PR 1 |
| Pool page and wizard items (seed form, tiebreaker entry, payouts, paid view, wizard parity) | PR 2, task #46 |

## Goal

The Side Hustle (props) game is safe to sell as a stand-alone pool
(`type: 'PROPS'`) and still works as an add-on on another pool type
(`props.enabled`).

## What the review found (2026-12-02)

1. **A card could hold one answer.** A card stores `answers[questionId]`. The
   create wizard (`buildPropsPayload`) sent questions with no `id`, so every
   answer was written under the one key `"undefined"`. A pool with two or more
   questions could not take a complete card.
2. **No commissioner could manage a card.** Mark-paid, delete and the player
   editor wrote `propCards` from the browser. The rules allowed that write to a
   super admin only. The buttons failed for every real commissioner.
3. **A player's edit failed the same way.** `dbService.updatePropCard` wrote
   the card document directly; the `updatePropCard` callable had no caller.
4. **Nothing closed a stand-alone pool.** It had no lock time. It stayed open
   until the commissioner pressed Lock.
5. **Every card was readable by any signed-in user before the lock**, with the
   buyer's email address on it.
6. **Grading was open while picks were open**, and showed the answer key.
   A super admin could not grade. A grade could not be taken off, and a
   question could not be voided. The option index was not checked. All card
   scores were written in one batch (the limit is 500 writes).
7. **A purchase checked nothing about the answers**, counted the player's
   cards outside a transaction (two requests together both passed the limit),
   and accepted a pool that has no props game.
8. **Questions could be removed or re-ordered after cards were bought.**
9. **Three option-count rules** (the schema said 2 to 4 and accepted blank
   text; the old wizard and the seed form each had their own).
10. **The tiebreaker was collected and never used.** No place stored the
    actual value. A tiebreaker of 0 could not be saved on an edit.
11. `updatePropCard` wrote its audit row with a squares type.

## Approach

**Pure rules in `shared/propsRules.ts`**, used by the server and (in PR 2) the
client: `propOptionsProblem`, `normalizePropQuestions`, `poolHasProps`,
`propPicksClosed`, `propLockDue`, `validatePropAnswers`, `scorePropCard`,
`rankPropCards`, `repairPropQuestionIds`, `resolvePropMaxCards`.

**S1 ids.** `createPool` gives every question of a `PROPS` pool an id
(`q_` + 12 characters) and whole `points` (default 1), whatever the client
sent; a usable client id is kept. `buildPropsPayload` sends ids and points too.
`repairPropsPools` (SUPER_ADMIN, dry run unless `dryRun: false`, at most 50
pools a run, an `admin_audit` row each run) repairs older pools in one
transaction per pool: ids, points, the card keys it can move, the email fields
on cards, and the card count.

**S2 cards.** `updatePropCard` (the player's own card, before the lock) and the
new `managePropCard` (`setPaid`, `delete`, `rename`; owner, manager or a
confirmed super admin). `dbService.updatePropCard` and `deletePropCard` call
them. The rules: `allow write: if false` on `propCards`.

**S3 lock.** A stand-alone pool reuses the root `lockDate` (millis), the field
the type already declared and the Playoff Challenge uses. It is required and
must be in the future at create. Picks are closed when `isLocked` is true, or
at the lock time. An add-on has no lock time: it closes when its host pool
locks. Purchase and edit check this inside their transaction. `autoLockPools`
locks due pools. `gradeProp` and `setPropTiebreakerResult` refuse while picks
are open. In the rules a commissioner may move `lockDate` only while it is in
the future, to a time in the future.

**S4 privacy.** The `propCards` read rule: the card's player, the pool's owner
or manager, a super admin, and every signed-in user once picks are closed.
A purchase needs a signed-in user. A card stores no email.

**S5 tiebreaker.** `setPropTiebreakerResult` stores `propTiebreakerActual` on
the pool (a finite number; 0 is a real value; null clears it).
`rankPropCards`: score, then closest to the actual value when it is known;
cards still level share a rank.

**S6 grading.** One transaction changes the question (grade, clear, void).
Then every card is scored again in chunks of 200, each chunk in a transaction
that reads the pool again. A full recompute each time, so a second run or a
run after a failure ends in the same state.

**S7 purchase.** One transaction: pool has props, picks open, billing, free
plan cap, answers complete and in range, the player's card count under
`props.maxCards`, then the card and the pool's counts.

**S8 questions.** The server keeps `propCardCount` on the pool. While it is
above zero the rules refuse a client write that changes `props.questions`.
The write path for questions is a client write to the pool document
(`PropsManager`, `WizardStepSideHustle`), so the guard is in the rules.

**S9 options.** `propOptionsProblem`: 2 to 10 answers, each with text, no two
the same. `shared/schemas/props.ts` uses it.

## Key decisions

| # | Decision | Why |
|---|---|---|
| D1 | Reuse `lockDate` | The type already had it, the Playoff Challenge uses it, and the auto-lock job reads it |
| D2 | No guest cards | A guest cannot be shown their own card under the read rule, can pass the card limit with a second address, and the guest path put an email on a readable document |
| D3 | Questions are frozen for the client once one card exists, text included | The rules cannot compare two lists item by item. A typo fix after the first card needs a callable (not built) or a super admin |
| D4 | `entryCount` still goes up with each card on an add-on pool | The free-plan cap on cards reads it, and nothing else writes it on a squares pool |
| D5 | The card count and the tiebreaker result are top-level pool fields | The client saves `props` as a whole object from the copy it has; a server field inside it would be overwritten by a stale tab |
| D6 | 2 to 10 answers | Kevin: "some questions will have more than" two. Ten is the bound; one more than fits is a product decision |
| D7 | Delete lowers `entryCount` and `propCardCount`, never below zero | Before, a delete was a client write and the count only went up |

## Risks

- **A browser bundle from before this change.** Its direct card writes were
  already refused. Its whole-collection card listener is now refused for a
  player before the lock; the old bundle then shows no cards until `www` is
  rebuilt. Deploy functions, then rules, then rebuild `www` at once.
- **Pools with cards and no `propCardCount`.** The question freeze does not
  apply to them until the first new purchase or the repair run.
- **Cards bought on a pool without question ids** hold one answer under one
  key. The repair moves it when the pool has exactly one such question;
  otherwise it reports the card as unmatched and does not change it.
- **The create wizard must send a lock time.** PR 1 adds the field to the
  current wizard so creation keeps working.

## Client edits in PR 1 (only what the new server contract needs)

- `dbService`: `updatePropCard` and `deletePropCard` call the callables; new
  `setPropQuestionState` and `setPropTiebreakerResult`; the two card listeners
  fall back to the player's own cards when the whole-collection read is
  refused (a player before the lock).
- `CreatePropsPool.tsx`: a lock time field (the server now requires one), with
  its own help topic `props.lockDate`. `buildPropsPayload.ts`: ids, points and
  the lock time.
- `src/utils/testing/simulators/propsSimulator.ts` (a super admin test tool):
  sends a lock time, locks the pool, and grades through `gradeProp`. It wrote
  question grades and card scores from the browser; the rules refuse the card
  writes now.
- `tests/e2e/create-pool.spec.ts`: the PROPS case fills the lock time.

## Measured while building

- `shared/schemas/props.ts`: a `.refine` on an optional field does not run when
  the key is absent (zod 4 skips an optional key that is not in the input). The
  lock time is made required by a check on the whole object instead. The
  Playoff Challenge schema uses the field-level form: a payload with NO
  `lockDate` key passes that schema, and `createPool` is what refuses it
  ("Lock date and time must be in the future."). The wizard sends `''`, which
  the schema does refuse. Not changed here; it is the other plan's file.

## Out of scope (PR 2, task #46)

Seed form with more than two answers, the "Seed NCAA Props" button, tiebreaker
entry and display, payouts step and winners, "Free" display, the stand-alone
players and paid view, old `PropsWizard` fixes, wizard parity, void and clear
buttons.

## Open

- **Reminders (S10).** `reminders.ts` dispatches nothing for a props pool. A
  lock reminder to unpaid cards needs a new check, an email, and a read of
  `users/{uid}` for each address. Not a small change; not done.
- **Question text cannot be corrected after the first card** (D3).
- **The old `PropsWizard.tsx` create path** sends no lock time and would be
  refused. No route renders it in create mode (`grep -n PropsWizard src/App.tsx`
  is empty); the pool page uses it in update mode only. PR 2.
- **Before the lock a player sees only their own cards**, so the "how the pool
  answered" numbers on the pool page count only those. PR 2 hides them until
  the lock.
- **The pool page's own score sums** (`PropCardForm`, `PropLeaderboard`,
  `PropGradingDashboard`) do not read `points` or `void`. The stored
  `card.score` is right; PR 2 moves the page to `scorePropCard` and
  `rankPropCards`.

## Deploy order

1. Merge. `git -C D:\march-melee-pools pull --ff-only origin main`.
2. `npm --prefix functions ci`, then deploy functions, then rules.
3. Rebuild `www` in Coolify.
4. Run `repairPropsPools` as a dry run. Read the report. Apply if it is right.
