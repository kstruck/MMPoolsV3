# PLAN: an operator path for bracket prize awards

> **STATUS: DRAFT 2026-12-31. WAITING FOR KEVIN. Nothing is built.**
> Finding F30 of `docs/runbooks/playbook/AUDIT-2026-12-31.md` (PR #958).
> Target: usable before Selection Sunday 2027.
> Companions owed before the build starts (`mmp-change-control` Rule 3):
> `PLAN-BRACKET-AWARD-OPERATOR-PATH-REVIEW-LOG.md`,
> `PLAN-BRACKET-AWARD-OPERATOR-PATH-SWEEPS.md`.

**Classification (`mmp-change-control` §1): PLAN-GATED, money, scoring and
production data.** The callables already decide winners and write prize
amounts. This plan adds the way a person runs them, a dry run for the one that
has none, and an audit row. Shipping it writes no production data. Pressing the
buttons does.

## 1. What is wrong (read on `origin/main` @ `390c5ba4`)

1. **No way to run them.** `finalizeTournamentPayouts` and
   `correctBracketAwards` (`functions/src/bracketScoring.ts:585` and `:660`)
   are deployed (HANDOFF, 2026-12-18) and exported
   (`functions/src/index.ts:63`). No screen, schedule or script calls either
   one. `git grep` finds them only in docs, schemas and tests. The steps to run
   them are written nowhere (`02-super-admin-operations.md:345`, `:491`).
2. **`finalizeTournamentPayouts` has no dry run.** It writes `amountWon` and
   `isWinner` to entries, writes `users/{uid}/seasonHistory/{poolId}`, and
   queues the "Final results" email, all in the first call. Kevin cannot see
   what it will do before it does it.
3. **It writes no audit row.** `correctBracketAwards` writes
   `BRACKET_AWARDS_CORRECTED` to the pool audit log in the same transaction.
   The finalizer only writes Cloud Logging lines.
4. **The "Final results" email can go out again (#889).** The email is sent
   once per person per pool by its mail document id,
   `mail/bracket-recap:{poolId}:{uid}` (`bracketScoring.ts:570`,
   `reminders.ts:96`). A pool whose email was queued before #889 has no such
   document, so one more run emails everyone in it again
   (`PLAN-BRACKET-AWARD-CORRECTIONS.md` §4.3, accepted then because nothing
   called the finalizer). A run on a 2026 tournament that finished in April
   would also send a "Final results" email for last season's pools for the
   first time, eight months late.
5. **It acts on every pool of the tournament at once.** It reads every
   `BRACKET` pool with that `tournamentId`, including test pools, and has no
   way to pick one.

What already works and is not changed: the money rule (`planBracketPayouts`,
paid entries only), the finished-tournament test, the out-of-date standings
refusal, first-awards-only, the ledger-conflict stop, and the
preview-then-apply contract of `correctBracketAwards`.

## 2. Decisions for Kevin

| # | Question | Recommendation |
|---|---|---|
| **D1** | Who may run each one? | **A. Super Admin only, both.** As today (`role: "SUPER_ADMIN"` on both). A commissioner sees the result, not the button. |
| **D2** | Where does the operator run them? | **A. One "Bracket prizes" card in Super Admin → Operations**, beside "Score Bracket Entries". No schedule. No script. |
| **D3** | What does the Super Admin see before a write? | **A. A dry run that is the default.** Finalize: per pool, the pot, every award (entry, owner, place, amount), pools it would skip and why, and how many "Final results" emails it would queue. Correct: the preview the callable already returns. A write is a second, separate click on that report. |
| **D4** | How is the #889 email risk handled? | **A. The run never emails a pool unless Kevin ticks it, and the dry run counts who would get one.** The email box starts unticked. The dry run reports, per pool, how many recipients have no `mail/bracket-recap:` document yet, so a pool that would be emailed again is visible before the write. |
| **D5** | One pool, or the whole tournament? | **A. Add an optional `poolId` to finalize.** With it, one pool; without it, every pool of the tournament, as today. The card asks for one pool by default. |

Other options:

- **D1 B:** let the commissioner run "Correct awards" for their own pool. It
  rewrites money for one pool with no platform check. Not now.
- **D2 B:** a checked-in `scripts/finalizeBracketAwards.mjs` with the admin
  SDK. It needs a service-account key on Kevin's machine and PowerShell steps
  each March; a card needs neither. **D2 C:** a schedule that finalizes when a
  tournament finishes. It pays money with no person looking, and a late
  result correction would then need the correction tool every time.
- **D3 B:** no dry run, only a confirm box. That is the guardrail on every
  other Operations card, and it shows nothing about what will be written.
- **D4 B:** always email, as today. Safe for a pool finalized after #889 and
  wrong for the older ones. **D4 C:** never email from the finalizer; the
  commissioner tells people. Loses the only end-of-season email the app has.
- **D5 B:** whole tournament only. A single test pool or a single bad pool can
  then only be done together with every real pool.

**If Kevin answers "approve as recommended":** D1 A, D2 A, D3 A, D4 A, D5 A.
I then write the review log and the sweep list, run the review rounds, and
build §3 as one PR.

## 3. The change (if approved as recommended)

### 3.1 `finalizeTournamentPayouts` (functions)

Schema (`functions/src/schemas/bracketScoring.ts`):

```ts
z.strictObject({
  tournamentId,
  poolId: z.string().trim().min(1).max(200).optional(),   // D5
  dryRun: z.boolean().default(true),                      // D3: omitted means dry
  sendRecapEmails: z.boolean().default(false),            // D4: omitted means no email
})
```

- `dryRun` defaults to **true**. An old client that sends only
  `{ tournamentId }` gets a report and writes nothing. This changes today's
  behaviour on purpose: today the same call writes.
- In a dry run each pool runs `evaluateBracketAwards` inside a read-only
  transaction and returns, per pool: `pot`, `remainder`, `changes`
  (entry id, entry name, owner uid, from, to), the refusal or skip reason,
  `recapRecipients` (people who would be emailed if the box were ticked) and
  `recapAlreadyQueued` (of those, how many already have a
  `mail/bracket-recap:{poolId}:{uid}` document). Nothing is written: no
  entries, no season history, no mail.
- The same report comes back from a live run, with what was written.
- `poolId` given: the pool must be a `BRACKET` pool of that tournament, or
  `not-found`. Only that pool is evaluated.
- `sendRecapEmails: false`: the live run saves awards and season history and
  queues no email. It can be run again later with the box ticked; the mail
  document id keeps that to one email per person.
- Live run: one pool audit event per pool that changed, in the same
  transaction as the writes, type `BRACKET_AWARDS_FINALIZED`, with the pot,
  the changes (split at 500 per event as `correctBracketAwards` does) and
  whether email was asked for. Pools that were skipped get no event; the
  report names them.
- Unchanged: first awards only, `NEEDS_CORRECTION`, `LEDGER_CONFLICT`,
  `TOURNAMENT_NOT_FINISHED`, `STANDINGS_OUT_OF_DATE`, the money rule.

### 3.2 `correctBracketAwards` (functions)

No change to its contract. It already previews without a `previewId`, applies
only that exact preview with a reason, writes `BRACKET_AWARDS_CORRECTED`, and
emails nobody (D3 of `PLAN-BRACKET-AWARD-CORRECTIONS`). The card only adds the
entry names and owners beside the ids it returns, read client-side.

### 3.3 The "Bracket prizes" card (frontend)

A separate card in `src/components/admin/OperationsPanel.tsx`, built like
`PoolPasswordMigrationCard` (it takes parameters and its report must be read
in full, so the generic one-click `ACTIONS` entry does not fit).

- Inputs: tournament (picked from `tournaments`), pool (picked from that
  tournament's bracket pools, or "all pools of this tournament"), and the
  "Send the Final results email" box, unticked.
- **Step 1, "Preview awards"** calls finalize with `dryRun: true` and shows
  the whole report as a table per pool, plus the raw JSON. The money columns
  are whole dollars, as the callable returns them.
- A pool whose `recapAlreadyQueued` is lower than `recapRecipients` while the
  email box is ticked shows, in words: "N people in this pool have no record
  of a Final results email. Saving with email on sends them one now." A pool
  of a tournament that finished more than 30 days ago gets the same warning
  with the date.
- **Step 2, "Save these awards"** is enabled only after a preview with the
  same inputs, opens `ConfirmActionModal`, and calls finalize with
  `dryRun: false`. The result replaces the preview.
- A pool reported `NEEDS_CORRECTION` gets a "Correct this pool" button. It
  calls `correctBracketAwards({ poolId })`, shows old and new winners per
  entry, asks for a reason (5 to 500 characters), and applies with the
  returned `previewId`. `PREVIEW_STALE` is shown as "The result changed
  since the preview. Preview again."
- `STANDINGS_OUT_OF_DATE` is shown as "Run Score Bracket Entries first."
- Every run writes one `admin_audit` row through `dbService.logAdminAction`,
  as the other cards do.

### 3.4 Docs

- `02-super-admin-operations.md` §4 (`:345`, `:491`, `:856`): replace "NOT
  RECORDED IN THE REPO" with the numbered steps on the card.
- `03-deploy-and-production.md:1214`, `mmp-deploy-and-operate` §6 line 676,
  `mmp-pools-domain-reference` §1.6: the dry-run default and the email box.
- `src/help/content/super-admin.ts`: one Help entry for the card.

### 3.5 Tests

- Schema: `dryRun` and `sendRecapEmails` defaults, `poolId` optional
  (`bracketScoringSchema.test.ts`).
- Emulator (`bracketAwards.emulator.test.ts`): a dry run writes no entry, no
  season history, no mail and no audit event, and reports the same `changes`
  a live run then writes; `sendRecapEmails: false` queues no mail;
  `poolId` touches one pool only; a pool of another tournament is
  `not-found`; a live run writes one `BRACKET_AWARDS_FINALIZED` event per
  changed pool; `recapAlreadyQueued` counts existing mail documents.
- Frontend (vitest): Save is disabled until a matching preview exists and
  after any input changes; the email box starts unticked; the correction
  flow sends the returned `previewId` and the reason.

## 4. What this does not do

- No schedule. Awards stay a person's decision.
- No payment. `amountWon` is what the pool owes; real payment stays in the
  Payout Records ledger, by hand.
- No change to who wins or how much (`planBracketPayouts`).
- No "corrected results" email.

## 5. Rollout

1. Merge, then deploy by name (AGENTS.md §3):
   `functions:finalizeTournamentPayouts`, then `www` in Coolify.
2. Before the 2027 tournament: Kevin previews the finished 2026 tournament
   once, email box unticked, and reads the report. If any 2026 pool would get
   awards, Kevin decides then whether to save them; nothing is saved by
   deploying.
3. After the 2027 final: Score Bracket Entries, then Preview, then Save, with
   the email box ticked.

## 6. Open risks

- **Not checked:** whether production holds saved bracket awards or
  `mail/bracket-recap:` documents today. The first preview answers both
  without writing.
- `dryRun` defaulting to true changes the meaning of a bare
  `{ tournamentId }` call. Nothing calls it today, so nothing breaks; a
  hand-written call from the console would now preview instead of write.
- The finalizer reads every `BRACKET` pool and filters by `tournamentId` in
  memory. Fine at today's pool count; an indexed `where` on `tournamentId` is
  a separate, later change.
