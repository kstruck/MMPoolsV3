# Skills refresh for audit finding F26 (2026-12-31)

Audit 2026-12-31 (`docs/runbooks/playbook/AUDIT-2026-12-31.md`, PR #958),
finding F26: the `.claude/skills/mmp-*` skills say things the code no longer
does. This file is the work list for the skills half of that fix.

**Why this is a list and not a diff.** The session that did F26 could change
`README.md` and `tests/`, but its permissions refused every edit under
`.claude/`. So the README is fixed, `tests/skills-drift-invariants.test.ts`
pins the drift, and the skill edits are written out below for a session that
can write `.claude/`. When you apply one, delete its entry from the matching
`KNOWN_*` list in that test, because the test fails when a listed drift is
fixed and the list is left alone. When every list is empty, delete this file.

## 1. The F26 table, checked against the code on 2026-12-31

Every row was checked by reading the code, not taken from the audit's readers.

| # | The skill or README said | The code says | Verified by |
|---|---|---|---|
| 1 | `POOLS_OPEN = false` | `export const POOLS_OPEN = true;` (`src/config/season.ts:6`), flipped for the 2026-08-25 invites | read the file. Seven lines in six skills (the audit counted five skills; `mmp-debugging-playbook:225` and `mmp-config-and-flags:448` are the extra two) |
| 2 | "There is NO automated weekly NFL scoring"; `lockNFLSpreadsJob` is not exported | `functions/src/index.ts:70` exports `lockNFLSpreadsJob` (now in `nflSpreadFreeze.ts`, not `nflSchedule.ts`); `:82` exports `nflAutoScoreJob` (every 5 min ET, switch `nflAutoScore`) | read `index.ts` |
| 3 | The jobs table has 11 jobs | 25 exported scheduled functions; the same 25 are in `SCHEDULED_JOB_EXPECTATIONS` (`functions/src/lib/heartbeat.ts`). 14 were missing | grep of every `onSchedule(` in `functions/src`, intersected with `index.ts` exports |
| 4 | `enforceBillingStatus` 03:00 UTC; `autoClosePools` 08:00 UTC | `billing.ts:86` `'0 23 * * *'` ET; `autoClosePools.ts:32` `"0 4 * * *"` ET | read both |
| 5 | Run `npm --prefix functions install` | `AGENTS.md` §3: `npm --prefix functions ci`, never `install` | seven command lines in three skills (`mmp-product-frontier:264` is one the audit did not list) |
| 6 | A missing Stripe key gives pools away free in production | `resolveStripeMode` (`functions/src/stripe.ts:122-131`): unusable key + deployed = **refuse**; mock only inside the emulator | read the function |
| 7 | The billing config split-brain is open | `billing.ts:91-100` reads `settings/billing_config` and records the `config/` read as the fixed bug; no `config/billing_config` reader is left in `functions/src` | read and grep |
| 8 | A plan file goes at the repo root | `docs/README.md:24`: new `PLAN-*.md` go in `docs/plans/`; the root holds five documents only | read the file |
| 9 | Lint has ~1870 warnings and does not fail | `lint:ratchet` is `eslint . --max-warnings 893`; CI's required `lint` job runs it (`tests/loop-engineering-invariants.test.ts` pins both). `tests/` holds 153 entries (the "23 root test files" claim is long gone) | `package.json`, `ls tests` |
| 10 | README: "SEVEN gates", cap 971, 1872 warnings, `npm install` | Eight gates (`docs/agent/gates.md` §2e), cap 893, `npm ci` | **Fixed in README.md in this change** |

## 2. Edits to make, skill by skill

Each skill's "Provenance and maintenance" section keeps its date line; set it
to the day you apply these.

### `mmp-deploy-and-operate`

- **§3 heading and table (lines 639-655):** replace with the table in §3 of
  this file. Delete the `enforceBillingStatus`/`autoClosePools` "two daily UTC
  jobs" DST bullet: both are pinned to ET now.
- **§4b (lines 678-689):** replace the "NO automated weekly NFL scoring" and
  "`lockNFLSpreadsJob` is written but not exported" bullets with:
  `nflAutoScoreJob` scores every non-terminal pool on a slate in play every 5
  minutes (switch `system/config.nflAutoScore`); `scoreNFLWeek`
  (`nflPools.ts:2507`) is still there as the manual "Score Week" button and
  shares the scoring lease with the job. `lockNFLSpreadsJob` freezes the week's
  lines from ESPN into `nfl_frozen_spreads` on Tuesday 09:00 ET (switch
  `nflSpreadLock`); `nflLockWatchJob` pages when a slate is about to kick off
  with unlocked spreads.
- **§4b `importNFLSchedule` bullet:** it no longer deletes the season in one
  unbounded batch. It deletes only orphaned games in weeks whose fetch returned
  a slate, in chunks of 400 (`nflSchedule.ts:800-810`).
- **Line 689:** `POOLS_OPEN = true` since 2026-08-25. Pick'em / Survivor /
  Margin creation also needs `NFL_SEASON_POOLS_OPEN` (false), Playoff needs
  `PLAYOFF_CREATION_OPEN` (false); a super admin passes both
  (`src/utils/auth.ts`).

### `mmp-config-and-flags`

- **§2 lines 151-156 ("DANGEROUS IMPLICIT SWITCH"):** replace. A missing,
  placeholder or malformed `STRIPE_SECRET_KEY` now makes `createCheckoutSession`
  **refuse** in a deployed function; the free mock runs only when
  `FUNCTIONS_EMULATOR` or `FIRESTORE_EMULATOR_HOST` is set (`stripe.ts:96-131`,
  `PLAN-STRIPE-FAIL-CLOSED.md`). A `mock_` session id can never grant paid
  state in a deployed environment (`assertNotMockSessionInDeployedEnv`).
- **§3.1 line 195:** `src/config/season.ts:6` → `POOLS_OPEN = true`.
- **§3 table:** add the other `system/config` switches from §3 of this file
  (`nflAutoScore`, `nflSpreadLock`, `nflLockWatch`, `nflFinalize`,
  `nflDeepSweep`, `couponSweep`, `monetizationAlerts`, `statsRecompute`,
  `authBackup`, `playoffSync.forceActive`).
- **Line 253:** "before the next 04:00 ET run".
- **§7 (line 324 on) and the description line 3:** the split-brain is fixed;
  `settings/billing_config` is the only billing config doc
  (`billing.ts:91-97`). Keep §7 as a short history note, or delete it.
- **Line 448:** drop `POOLS_OPEN = false` and the split-brain from the
  volatile-facts list.

### `mmp-build-and-env`

- **Lines 55, 78, 198, 208:** `npm --prefix functions install` →
  `npm --prefix functions ci`. Line 78 calls it "discipline rule (b)"; say
  `ci`, and cite `AGENTS.md` §3.
- **Line 36:** "locally `npm install` is fine" is true only for changing
  dependencies on purpose; for setup, `npm ci`.
- **Line 155:** `POOLS_OPEN` is true; e2e still promotes to SUPER_ADMIN
  because of `NFL_SEASON_POOLS_OPEN` and `PLAYOFF_CREATION_OPEN` (see
  `tests/e2e/create-pool.spec.ts`, comment corrected in this change).

### `mmp-diagnostics-and-tooling`

- **Lines 26, 282:** `npm --prefix functions install` → `ci`.
- **Line 56, 60:** `autoClosePools` 04:00 ET; `enforceBillingStatus` 23:00 ET;
  drop "note the split-brain".
- **Line 62:** `scoreNFLWeek` is no longer the only scorer; watch
  `nflAutoScoreJob` logs and its heartbeat.

### `mmp-product-frontier`

- **Line 264:** `npm --prefix functions install` → `ci`.
- **Lines 237, 257:** the billing split-brain (B-3) is fixed.

### `mmp-architecture-contract`

- **Line 12 (description), line 240:** drop "no scheduled NFL scorer"; see the
  §4b text above.
- **Line 92:** `POOLS_OPEN = true`.
- **Line 238, 320:** the billing split-brain row is fixed; delete or mark
  RESOLVED with `billing.ts:91-97`.

### `mmp-debugging-playbook`

- **S11 (line 87):** "daily 04:00 ET sweep".
- **S13 (line 89):** the split-brain cause is gone; rewrite or delete.
- **S17 (line 93):** rewrite: weeks are scored by `nflAutoScoreJob` when
  `nflAutoScore` is armed; spreads are frozen by `lockNFLSpreadsJob` when
  `nflSpreadLock` is armed. Check both switches and both heartbeats first.
- **Line 225:** `POOLS_OPEN` is true; see the build-and-env note.
- **Line 319:** delete the split-brain re-verify row.

### `mmp-validation-and-qa`

- **Line 149:** `lint` is required and runs `npm run lint:ratchet`
  (`--max-warnings 893`): it **fails** above the cap.
- **Line 192:** `POOLS_OPEN` is true; the e2e promotion is still there for the
  two other switches. There are now 8 spec files in `tests/e2e/`, not 2.

### `mmp-pools-domain-reference`

- **Lines 219-222:** same as `mmp-deploy-and-operate` §4b.

### `mmp-change-control` and `mmp-docs-and-writing`

- **`mmp-change-control` lines 35, 279** and **`mmp-docs-and-writing`
  lines 62-66:** `PLAN-*.md` and its `-REVIEW-LOG.md` / `-SWEEPS.md` go in
  `docs/plans/`, not the repo root (`docs/README.md:24`). Audits and deploy
  checklists are filed by purpose under `docs/` too; the root holds five
  documents.

### `mmp-failure-archaeology` and `mmp-nfl-season-campaign`

These are dated history and plan documents. Add one "since then" line rather
than rewrite: `lockNFLSpreadsJob` and `nflAutoScoreJob` are exported, both
behind `system/config` switches (`failure-archaeology:76,474`;
`nfl-season-campaign:44` also has the 08:00 UTC time).

## 3. The scheduled-jobs table for `mmp-deploy-and-operate` §3

Built 2026-12-31 from every `onSchedule(` in `functions/src` and the exports
of `functions/src/index.ts`. "ET" means `timeZone: 'America/New_York'`. A
**switch** is a field of `system/config`: unless the row says otherwise, the job
does nothing unless `<key>.enabled === true`, is a dry run unless
`<key>.dryRun === false`, and stays disabled on a config read error. Whether a
switch is armed in production is live state; read `system/config`.

| Function | Schedule | What it does | Switch (`system/config`) | Source |
|---|---|---|---|---|
| `autoLockPools` | every 1 minutes (UTC) | Locks due SQUARES and BRACKET pools; generates axis digits | none, always live | `autoLock.ts` |
| `syncGameStatus` | every 1 minutes (UTC) | ESPN score pull for active squares pools | none | `scoreUpdates.ts` |
| `syncNFLScoresJob` | `*/5 * * * *` (UTC) | Refreshes `nfl_games` scores for games in the hot window | none | `nflSchedule.ts` |
| `syncWinProbabilityJob` | `*/5 * * * *` (UTC) | ESPN win probability for in-progress NFL games | none | `winProbability.ts` |
| `nflAutoScoreJob` | `*/5 * * * *` ET | Scores every non-terminal NFL pool on a slate in play (provisional mid-week) and drains `nfl_rescore_queue` | `nflAutoScore` (a dry run writes nothing) | `nflAutoScore.ts` |
| `consensusRefreshJob` | `*/10 * * * *` (UTC) | Recomputes pick consensus for active NFL weeks | none | `consensus.ts` |
| `scheduledBracketSync` | every 10 minutes (UTC) | Syncs non-finalized tournaments from ESPN, then rescores bracket entries | none (no-op with no active tournament) | `espnBracket.ts` |
| `runReminders` | every 15 minutes (UTC) | Deadline and lock reminder emails | none | `reminders.ts` |
| `checkPlayoffScores` | every 30 minutes (UTC) | NFL playoff score sync; skips outside Jan 1 – Feb 20 UTC | `playoffSync.forceActive` forces it on off-season (not a kill switch) | `playoffPools.ts` |
| `releaseStaleCouponReservations` | every 30 minutes (UTC) | Releases coupon reservations left by abandoned checkouts | `couponSweep` | `stripe.ts` |
| `syncExpertPicksJob` | `15 * * * *` (UTC) | Refreshes FPI and Vegas expert picks | none | `expertPicks.ts` |
| `scheduledHealthCheck` | every 60 minutes (UTC) | Writes the health snapshot to `health/latest` and alerts | none | `adminHealth.ts` |
| `nflLockWatchJob` | every 60 minutes (UTC) | Pages ops when a slate about to kick off has unlocked spreads | `nflLockWatch` (a dry run writes an audit report, sends no page) | `nflLockWatch.ts` |
| `monetizationAlerts` | every 6 hours (UTC) | Abuse and housekeeping alert sweep | `monetizationAlerts` | `monetizationAlerts.ts` |
| `aggregateRevenueDaily` | `30 0 * * *` ET | `billingCharges` → `admin_stats/revenue` | none | `revenueAggregates.ts` |
| `gradeExpertProfilesJob` | `0 3 * * *` ET | Grades expert profiles for active seasons | none | `expertProfiles.ts` |
| `siteAveragesJob` | `30 3 * * *` ET | Recomputes site-wide weekly averages from profiles | none | `siteAverages.ts` |
| `autoClosePools` | `0 4 * * *` ET | Closes stuck-open finished pools (cap 200 a run, audited as `AUTO_CLOSE_SWEEP`) | `autoClose` (owner said LIVE, past dry run, on 2026-07-06) | `autoClosePools.ts` |
| `nflFinalizeSweepJob` | `30 4 * * *` ET | Finalizes NFL pools whose season is complete (season history, `finalizedAt`) | `nflFinalize` | `nflFinalize.ts` |
| `webhookDurabilitySweep` | `15 5 * * *` ET | Alerts on Stripe webhook events stuck in `failed` over 24 h | none | `webhookDurabilitySweep.ts` |
| `recomputeGlobalStatsDaily` | `45 5 * * *` ET | Recomputes the public `stats/global` figures | `statsRecompute` | `statsTrigger.ts` |
| `nflDeepScoreSweepJob` | `30 11 * * *` ET | Re-reads a wider window of NFL games for late stat corrections (a dry run still detects and reports) | `nflDeepSweep` | `nflSchedule.ts` |
| `enforceBillingStatus` | `0 23 * * *` ET | trial → grace → locked billing transitions and commissioner emails; reads `settings/billing_config` | none | `billing.ts` |
| `lockNFLSpreadsJob` | `0 9 * * 2` ET (Tue) | Fetches the week's lines from ESPN and writes them once into `nfl_frozen_spreads` | `nflSpreadLock` | `nflSpreadFreeze.ts` |
| `authBackupJob` | `15 3 * * 0` ET (Sun) | Exports Firebase Auth users to the backup bucket | `authBackup` (also needs `authBackup.bucket`) | `authBackup.ts` |

Keep the column order and the backticked first cell:
`tests/skills-drift-invariants.test.ts` reads the first cell of every row in
that section, fails when an exported scheduled function is missing from it,
and fails when it lists a job that is not one.

## 4. Not done here

- The F26 prompt also asks for every other `file:line` claim in every skill to
  be checked end to end. That was not done: about 7,000 lines across 21
  skills, and line numbers like `nflSchedule.ts:301` and `nflPools.ts:537` are
  stale throughout. Do it in the same session that applies §2.
