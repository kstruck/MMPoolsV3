# Playbook part 2: running the site as Super Admin

Written 2026-12-31 from the repo at commit d3012270.

How to read this part:

- Every fact comes from a file in the repo. Each numbered section ends with a "Sources:" line.
- "NOT RECORDED IN THE REPO" means the sources do not give the step. Do not guess it.
- Several source files are point-in-time snapshots (July 2026). Where a snapshot disagrees with the code at this commit, this part follows the code and says so.
- Commands are for PowerShell 5.1 on the Windows box. One command per block.
- Live site: `https://www.marchmeleepools.com`. Super Admin area: `https://www.marchmeleepools.com/super-admin`.
- Firebase project: `gridiron-gamble-uzuqo`. Firestore console: `https://console.firebase.google.com/project/gridiron-gamble-uzuqo/firestore/data`.
- The app is Firestore plus Firebase Cloud Functions. The frontend (`www`) is nginx on Coolify behind Cloudflare. A push to `main` does not deploy the frontend.

---

## 1. The Super Admin role

### 1.1 The five roles

The roles, highest first: `SUPER_ADMIN`, `MODERATOR`, `COMMISSIONER`, `MEMBER`, `BANNED`.

| Role | What it can do |
|---|---|
| `SUPER_ADMIN` | Everything on the site. Reaches `/super-admin`. |
| `MODERATOR` | The server allows two callables only: `searchUsersByEmail` and `sendUserEmail`. There is no moderator screen: `/super-admin` opens for `SUPER_ADMIN` only. |
| `COMMISSIONER` | Creates pools and manages their own pools. Old code name: `POOL_MANAGER`. |
| `MEMBER` | The default role at registration. Joins pools and submits picks. Old code name: `PARTICIPANT`. |
| `BANNED` | Blocked from pools in the UI and in the callables (`assertNotBannedLive` reads the live `users/{uid}.role`). |

A Co-Commissioner is not a role. It is a per-pool grant on the three NFL season pool types only (Pick'em, Survivor, Margin). The pool owner names up to three with the `setPoolCoCommissioner` callable. A Co-Commissioner cannot cancel, close or delete the pool, touch billing, or name other Co-Commissioners.

### 1.2 How a Super Admin differs from a commissioner and a player

- A player (`MEMBER`) sees pools they joined ("My Entries") and their own picks.
- A commissioner manages pools they own or manage ("Manage My Pools", the Commissioner Hub). The pool owner is `pools/{id}.ownerId`. An optional manager is `managerUid`.
- A Super Admin can do every commissioner action on every pool, plus the platform actions in section 2. The Firestore rules give `isSuperAdmin()` the pool update and delete paths, and callables such as `scoreNFLWeek` accept "owner, manager or SUPER_ADMIN".
- A Super Admin is treated as a member on a pool page and never sees a Join button. Since PR #686 an accepted pick from a host or a confirmed Super Admin is also a join.

### 1.3 Where the role is stored, and the three checks

The role is stored in two places:

1. The Firebase Auth custom claim `role`. This is the authority for Firestore rules.
2. The Firestore field `users/{uid}.role`. This is the mirror. Admin screens and some server checks read it.

Three checks read them. Know which check fails:

| Layer | Check | Reads | File |
|---|---|---|---|
| Screen | `isSuperAdmin(user)` decides if `/super-admin` and `/tournament-sim` render | The user document role, through `normalizeRole` | `src/utils/auth.ts:16`, `src/App.tsx:476-490` |
| Firestore rules | `isSuperAdmin()` | The custom claim only: `request.auth.token.get('role', '') == 'SUPER_ADMIN'` | `firestore.rules:93-95` |
| Callables | `assertCallerRole(request, 'SUPER_ADMIN')` requires claim AND document to agree | Both | `functions/src/lib/assertRole.ts`, exported from `functions/src/adminClaims.ts:18` |

The screen check is user experience only. It is not security.

When the document says `SUPER_ADMIN` and the claim does not, the person reaches the dashboard and every claim-gated read fails with "Missing or insufficient permissions" (`admin_audit`, `admin_stats`, `billingCharges`, `health`). The dashboard repairs this by itself: `useEnsureAdminClaims` calls the self-only callable `syncMyClaims`, which copies the document role into the claim, then refreshes the token. The dashboard shows "Syncing admin session…" until that finishes.

### 1.4 Grant or remove a role (the normal path)

Reason for this path: it is the only one that is audited. `setUserRole` sets the claim first, mirrors the document second, revokes the target's refresh tokens on a demotion, and writes a `ROLE_CHANGED` row to `admin_audit`.

1. Go to `https://www.marchmeleepools.com/super-admin`. Sign in as a Super Admin. You see eight group buttons: Overview, Pools, Members, Operations, Test Suite, Monetization, Themes, System.
   - If you are sent to the home page, your `users/{uid}.role` is not `SUPER_ADMIN`. Use 1.5.
2. Click **Members**. The **Users** sub-tab opens. You see "Registered Users" and the user table.
3. Find the person. Type an email or a name in the search box. The server search is `searchUsersByEmail`.
   - If the person is missing, click the **Force Sync** header button and confirm "Force sync all users?". This runs `syncAllUsers` (Auth accounts into the `users` collection).
4. In the person's row, open the role selector (its label is "Change role for <email>"). Choose the new role.
5. Confirm in the dialog. The screen calls `setUserRole`.
   - When it works: the row's role badge changes.
   - If it fails with a permission error: sign out and sign in again, then repeat. Your own claim was stale.
6. Check the record. Click **System**, sub-tab **System Status**. The Admin Audit Log at the top shows a `ROLE_CHANGED` row.
7. Tell the person to sign out and sign in again. A promoted person holds an old token until it refreshes.

### 1.5 Create the first Super Admin, or recover when no Super Admin can sign in (break-glass)

`functions/setUserAdmin.cjs` sets the claim and mirrors the document. It does not go through `setUserRole`, so it writes no `admin_audit` row. The repo calls it a dangerous role-escalation script for break-glass use only. Use 1.4 whenever a Super Admin can sign in.

1. On the Windows box, open PowerShell in `D:\march-melee-pools`.
2. Find a service-account key. Keys live outside the repo in `C:\keys\`.

   ```
   dir C:\keys
   ```

   You see one or more `.json` files. If the folder is empty, stop: where to get a new key is NOT RECORDED IN THE REPO.
3. Point the admin SDK at the key (use the file name you saw).

   ```
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\keys\<key>.json"
   ```

4. Get the person's Firebase Auth UID. Open `https://console.firebase.google.com/project/gridiron-gamble-uzuqo/authentication/users` and copy the "User UID" of the account. One email can have more than one Auth record (Google plus email/password). Pick the one the person signs in with.
5. Run the script. The role argument defaults to `SUPER_ADMIN`.

   ```
   node functions/setUserAdmin.cjs <USER_UID> SUPER_ADMIN
   ```

   When it works: the script prints that it initialized Firebase Admin and set the role. If it prints a credentials error, repeat step 3 with the correct path. Do not copy a key into the repo.
6. The person signs out and signs in, then opens `/super-admin`.
7. Write down what you did and why. Nothing else records it.

Note: the script's own usage text names the old role words (`PARTICIPANT`, `POOL_MANAGER`).

### 1.6 Legacy roles

Some accounts still store `POOL_MANAGER` or `PARTICIPANT`. On **Members > Users**, the header button with the tooltip "Migrate legacy roles (POOL_MANAGER/PARTICIPANT) to canonical (dry-run first)" runs `backfillUserRoles` as a dry run, then asks before the live run. The callable defaults to a dry run and handles 400 accounts per run. It writes `ROLE_BACKFILL` rows to `admin_audit`.

Sources: `CONTEXT.md`; `.claude/skills/mmp-superadmin-surface/SKILL.md`; `.claude/skills/mmp-config-and-flags/SKILL.md`; `.claude/skills/mmp-pool-admin/SKILL.md`; `.claude/skills/mmp-deploy-and-operate/SKILL.md`; `firestore.rules`; `functions/src/adminClaims.ts`; `functions/setUserAdmin.cjs`; `src/utils/auth.ts`; `src/App.tsx`; `src/components/SuperAdmin.tsx`; `src/components/admin/MembersTab.tsx`.

---

## 2. Screen-by-screen tour of the Super Admin area

The dashboard is `src/components/SuperAdmin.tsx`. It has two levels: eight groups, sixteen sub-tabs. The tabs have no address of their own. `/super-admin` always opens on Overview.

Contract (from `CONTEXT.md`): every admin capability lives in exactly one tab. One-off data actions live in Operations. Simulation lives in Test Suite. A test (`tests/admin-surface-invariants.test.ts`) guards this, because PRs #116 and #117 once silently reverted the whole admin overhaul.

A crash in one panel shows "This panel hit an error" for that panel only.

| Group | Sub-tabs |
|---|---|
| Overview | Dashboard, Stats |
| Pools | All Pools, Tournament, Playoffs, Global Props, NFL Schedule |
| Members | Users, Referrals, Loyalty Tiers |
| Operations | Operations |
| Test Suite | Test Suite |
| Monetization | Monetization (seven inner tabs) |
| Themes | Themes |
| System | System Status, Settings |

### 2.1 Overview > Dashboard

Three cards. Nothing here changes pool data.

- **Platform Ledger**: prize volume, platform revenue and charity funds. Reads `stats/global` and `admin_stats/revenue`.
- **API Status Center**: the last health check (open alerts, failed webhooks, stale jobs). It reads `health/latest`. The scheduled job `scheduledHealthCheck` writes that document every 60 minutes. The manual check calls `getAdminHealthSnapshot`.
- **Production Watchdog**: counts of real activity over the last day (new users, pools created, charges, client errors).

Use it first each day. If a figure is unavailable the card must say "unavailable"; a plausible substitute is a defect.

### 2.2 Overview > Stats

Growth charts computed in the browser from the pools and users already loaded. Read-only.

### 2.3 Pools > All Pools

Every pool, grouped by sport. Search by name, id or owner. Filters: status (all, open, locked, live, final, closed), price, charity only.

Row actions:

| Control | What it does | Backend |
|---|---|---|
| Pool name | Opens the pool detail window (see below) | none |
| **Manage** | Opens the commissioner manage page `/admin/<poolId>` | none |
| **Features** | Expands switches for the premium features of this pool only (AI Commissioner, What-If simulator, custom branding). Each click asks for a confirm. Turning one ON gives the pool a paid feature with no payment recorded; AI Commissioner starts real Claude spend. Turning one OFF refunds nothing. | Callable `adminSetPoolFeature` |
| **Sim** (Squares rows only) | Runs a score simulation on that pool. It writes to the pool document (`dbService.updatePool`). Use it on test pools only. | client write |
| **Fix** (Squares rows only) | Re-runs scoring for that one pool | Callable `fixPoolScores` with the pool id |
| **Lock** (hidden on NFL season pools and on pools already locked) | Confirm "LOCK <name>?". Stops further entries. On a Squares pool the lock also draws the axis numbers if the grid has none. | Callable `lockPool` |
| **Close Pool** (bracket pools not yet COMPLETED) | Confirm "Close <name>?". Marks the pool COMPLETED and removes it from members' "Live" section. Not easily undone. The server writes its own `admin_audit` row. | Callable `closePool` |
| Trash icon | Confirm "Super Delete Pool?". Permanently deletes the pool document. See the warning below. | Client delete of `pools/{id}` (rules allow owner, manager, Super Admin); then `logAdminAction` writes `DELETE_POOL` |

Why Lock is hidden on NFL season pools: `lockPool` sets `isLocked`, and no NFL path reads it. NFL joins and picks gate on per-game and per-week locks.

Why Sim and Fix show on Squares rows only: on an NFL or Props row Sim crashed and Fix ran the wrong scorer.

Pool detail window (click a pool name). It shows created date, owner, live statistics and entries. For bracket pools the admin can also save pool settings, toggle an entry's paid status (`updateBracketEntryPayment`), delete an entry (`deleteBracketEntry` callable, atomic) and save entry overrides. Its action list:

| Heading | Button effect |
|---|---|
| Synchronize Scores & Sync | Runs `fixPoolScores` for this pool |
| Force Re-Open Pool | Bracket pools only. Sets `status: OPEN`, `lockedAt: null`. Participants can edit and re-submit. You must lock it again by hand. |
| Close Pool Settings | Same as **Close Pool** above |
| Manage Live Site Panel | Opens `/admin/<poolId>` |
| Destroy Pool and Contents | Same as the trash icon |

Warning on delete (HANDOFF, open item): deleting a pool does not delete its `playoffPicks` or `propCards` documents. Deleting a production pool is a production-data change: list the pools first, then delete from the reviewed list.

### 2.4 Pools > Tournament (Tournament Manager)

Component: `src/components/admin/TournamentManager.tsx`. One NCAA or conference tournament at a time.

- Shows imported teams, scheduled and final games, last sync from ESPN, and the lock date ("Entries lock at this time").
- **Lock Date & Time**: sets when entries lock.
- **Import Data from ESPN**: calls `importTournamentFromESPN`. Expect about 67 games and 69 teams for a 68-team field.
- **Re-initialize Skeleton**: confirm "Reset the tournament?". Calls the init function (`adminInitTournament` for the NCAA tournament). It replaces the data that is there.
- A play-in sync control calls `syncPlayInPicks`.

The Big 12 and Big East skeletons are not here. They are Operations cards (2.9). The full annual procedure is in 3.4.

### 2.5 Pools > Playoffs (Playoff Challenge Configuration)

The global NFL playoff field that every Playoff Challenge pool reads: teams, seeds, eliminated status. At most 14 teams, in AFC and NFC columns.

| Button | Effect | Backend |
|---|---|---|
| Add team / trash on a team / edit fields | Changes the form only. Nothing is stored. | none |
| Reset Default Teams | Fills the form with a fixed 2024-25 field. Nothing is stored until you save. | none |
| **Save Global Config** | Stores the teams with the season (`playoffSeasonFor(now)`). | Client write to `config/playoffs`. The trigger `onPlayoffConfigUpdate` then copies the field onto every playoff pool of the same season. Treat it as a production-data change. |
| **Force Sync** | Confirm "Force Sync global config to all Playoff Pools?". Use it when elimination status is out of sync. | Callable `syncPlayoffPools` |
| **Manage Results / Score** | Opens the results manager. Enter the winners round by round. For the Super Bowl, type "Super Bowl total points" (a whole number; an empty box does not remove a saved total). Scores and ranks change in every playoff pool. | Callable `updateGlobalPlayoffResults` |

The scheduled job `checkPlayoffScores` runs every 30 minutes. It skips outside the window Jan 1 to Feb 20 UTC unless `system/config.playoffSync.forceActive` is set.

### 2.6 Pools > Global Props

- **Manage Global Categories**: add or remove a prop category. Client write to `system/config.propCategories`.
- **Repair old Side Hustle pools** (`PropsRepairPanel`): optional pool id, a dry run, then **Apply** with the confirm "Apply the repair?". Apply writes question ids, card answers, scores and card counts. Callable `repairPropsPools`. Reason: an older Side Hustle pool with cards has no question freeze until it is repaired. Run the dry run first.
- **Seed Library**: add, edit or delete seed questions (collection `prop_questions`). Adding a seed to a pool copies it, so editing a seed never changes an existing pool. Delete logs `DELETE_PROP_SEED`.

### 2.7 Pools > NFL Schedule

Two tools.

**NFL Schedule Bulk Importer.** Fields: Season Year, Season Type (Preseason, Regular Season, Postseason), Weeks Filter. Button **Bulk Import ESPN NFL Schedule** calls `importNFLSchedule`. Success text: "Successfully imported N NFL games for the <season> season!".

Note: the deploy skill (2026-07-06) warns that the import deletes the whole season before it re-imports. That is stale. It no longer deletes the season first. Checked at this commit (`functions/src/nflSchedule.ts:585-612, 790-807`): it writes the games ESPN returns, then deletes only stored games that are missing from the new slate, only in the weeks that were asked for, and only in weeks whose fetch returned data. A week that returns nothing is left alone. If it cannot read the stored games it stops. So importing one missing week is safe for the other weeks; a game that ESPN cancelled or moved in an imported week is removed.

**NFL Spread Manager** (`SuperAdminNFLSpreads`). Pick season, type and week, then fetch the games.

| Control | Effect | Backend |
|---|---|---|
| Line inputs + Save | Saves the working line of rows you changed. Message: "Saved N working line(s). They are NOT locked". | Client write of `spread.value` only on `nfl_games/{id}` |
| **Freeze this week now** (shown when the week has no frozen line and nothing is unsaved) | Asks for a reason of at least 10 characters. Runs the real freeze ahead of the Tuesday 09:00 ET cutoff. Audited. | Callable `runNFLSpreadFreeze` with `dryRun: false, force: true` |
| Override on a frozen game | Asks for the new line and a reason (10+ characters). The week is re-scored against the new number. | Callable `overrideLockedSpread` |
| Override on "Missing from a frozen week" | Gives a frozen line to a game that was added after the slate froze. | Callable `overrideLockedSpread` |

Rules of the freeze:

- A slate freezes once. Frozen lines live in `nfl_frozen_spreads`. No client can write or delete that collection. After the freeze, a line changes only through the audited override.
- The freeze reads the database, not the screen. Save working lines before you freeze.
- If the screen says "DRY RUN — nothing was written", then `system/config.nflSpreadLock.dryRun` is still true. `force` does not override it.
- The freeze takes the working line for any game the ESPN feed has no line for.

### 2.8 Members

**Users.** Table of every account with filters (role, sign-in method) and sort.

| Control | Effect | Backend |
|---|---|---|
| Role selector | Change a role (1.4) | `setUserRole` |
| Send Password Reset | Emails a reset link | `sendAdminPasswordReset` (Super Admin only in code) |
| Send a one-off email | Subject and body to one user. Logged to their activity and to `admin_audit`. | `sendUserEmail` |
| Edit User | Edit name and email | Client write through `dbService.updateUser` |
| Delete | Confirm "COMPLETELY DELETE user <name>?". Deletes the Auth user and the document. Cannot be undone. Logs `DELETE_USER_ACCOUNT`. | `deleteUserAccount` |
| Force Sync | Auth accounts into `users` | `syncAllUsers` |
| Migrate legacy roles | See 1.6 | `backfillUserRoles` |
| Recalculate Stats | Confirm "Recalculate GLOBAL PRIZE STATS?". Same job as the Operations card, without the typed `RUN`. | `recalculateGlobalStats` |
| Export Emails | Downloads `mmp_emails_<date>.csv` with every user email and every Squares guest email. No confirm and no audit row. | Client read |

**Referrals.** Read-only: top referrers, referral chain, totals.

**Loyalty Tiers.** Tier definitions save to `system/config.loyaltyTiers`. The "promo campaign creator" beside them is a mock: Execute shows a confirmation and sends nothing.

### 2.9 Operations

Component: `src/components/admin/OperationsPanel.tsx`. Every card shows what it does and its blast radius, then asks for a confirm. A destructive card needs the word `RUN` typed. Each run writes an `admin_audit` row (`OP_<ID>`) on success and on error. The Run Log at the bottom shows the first 400 characters of each result. A result with `ok: false` is a failure even without an error.

Run the dry-run card before the live card every time.

| Card | Callable | Writes | Notes |
|---|---|---|---|
| Recalculate Global Stats | `recalculateGlobalStats` | Overwrites `stats/global` | Absolute overwrite. Also the fix for the `onPoolLocked` double count (section 7). |
| Sync All Users | `syncAllUsers` | `users` | Safe to repeat |
| Backfill Pools (dry run) / Backfill Pools | `backfillPools` | Base fields, managed-pool indexes, `users/{uid}.historicalStats` | A live run needs `system/config.backfillPools.enabled = true`. Re-running double-counts historical stats. |
| Sync Playoff Pools | `syncPlayoffPools` | Every playoff pool | Same as Force Sync in 2.5 |
| Backfill Member Roster — active only (dry run / live) | `backfillMemberRecords` | `pools/{id}/members` | Idempotent |
| Backfill Member Roster incl. finished (dry run / live) | `backfillMemberRecords` with `includeFinished` | Same, finished pools included | Run before Recalculate Global Stats |
| Reconcile Payment Truth (dry run / live) | `reconcilePaymentTruth` | Member paid status, payments ledger, entry display | NFL season pools only. Run after the roster backfill and before Recalculate Global Stats. |
| Backfill Profile Data (dry run / live) | `backfillProfileData` | Weekly results, fee stamps, standings, profiles | 25 pools per run; resume cursor in the result |
| Backfill Published Weeks (dry run / live) | `backfillPublishedWeeks` | `publishedWeeks.{week}` on NFL pools | Idempotent |
| Backfill Confidence Lock Mode (dry run / live) | `backfillConfidenceLockMode` | `settings.lockRuleVersion`, `settings.lockMode` | HANDOFF: whether this was ever run live is not known |
| Freeze Next Week (dry run) | `runNFLSpreadFreeze` `{dryRun: true}` | nothing | The rehearsal for the Tuesday freeze |
| Freeze Next Week (LIVE) | `runNFLSpreadFreeze` `{dryRun: false}` | `nfl_frozen_spreads` for one slate | Refused before Tuesday 09:00 ET. It is the retry for a Tuesday pass that refused. Irreversible through the app. |
| Migrate Legacy Locks (dry run / live) | `backfillFrozenSpreads` | `nfl_frozen_spreads` | Needs `system/config.nflFrozenSpreadBackfill.enabled = true` |
| Audit Participant IDs (dry run) / Fix Participant IDs | `fixParticipantIds` | Participant indexes | |
| Audit legacy coManagers (dry run) / Clear legacy coManagers | `clearLegacyCoManagers` | Deletes `coManagers` fields | One `admin_audit` row |
| Sweep Stranded Sim Runs (dry run / live) | `sweepSimRuns` | Deletes sim-run data only (max 10 runs) | Every target is checked by `simRunId` |
| Fix Pool Scores (global) | `fixPoolScores` with no id | All live and final Squares pools | It resets Every-Score-Pays pools to 0-0 before it rebuilds them. An ESPN outage mid-run leaves pools zeroed. Run it on one pool first (2.3). |
| Score Bracket Entries (global) | `scoreBracketEntries` | Entry scores in all active bracket tournaments | Idempotent |
| Re-init Big 12 Tournament / Re-init Big East Tournament | `initializeBig12TournamentHttp` / `initializeBigEastTournamentHttp` | Overwrites that tournament document | |
| Pool Password Migration (own card) | `migratePoolPasswords` | Moves password fields off `pools/{id}` | Two server switches: `system/config.poolPasswordMigration.enabled` and `.dryRun`. A refusal by the kill switch is the expected first result. The live deletions have no rollback. |

When a paged run stops with `resumeFrom`, click Run again in the same mode. It continues from that point.

### 2.10 Test Suite

- **Pre-defined test scenarios** (`SimpleTestingDashboard`). Warning: a scenario run creates real pools in production through the real `createPool` callable and does not clean up. "Run All (15)" creates 15 pools per click. Their names start with `AI Test -`, `Bracket Test -`, `Playoff Test -`, `Props Test -`, or `E2E Full Tournament Test`.
- **Open Simulation Dashboard**: drives a Squares pool through a full lifecycle.
- **Open Tournament Simulator**: goes to `/tournament-sim`. It runs a whole NCAA bracket pool on 2025 data with a pool slug `sim-<timestamp>`.

The 2026-07-07 run of "Run All (15)" gave 2 pass, 8 fail, 5 error. The known bugs are parked in `TEST-SUITE-BACKLOG.md`. A red result here is not proof that production is broken.

### 2.11 Monetization (billing panel)

Component: `src/components/admin/SuperAdminBillingPanel.tsx`. Money here is the commissioner's hosting fee only. Entry fees and prizes move between players and never touch the platform.

Seven inner tabs:

| Tab | What you set | Backend |
|---|---|---|
| **Base Tiers** | "Free Limit (Players)" (pools at or under it are free), "Grace Period (Days)", and the price tiers per pool format. Button **Save Global Parameters**. | Callable `adminSaveBillingConfig('billing', …)` writes `settings/billing_config` |
| **Feature Matrix** | Which features are included or cost an add-on: AI Dispute Commissioner (Claude), What-If Standings Simulator (bracket), Custom Cover & Branding | Same save |
| **Coupon Codes** | Create a coupon (code, percentage or flat, max uses, per-user limit, expiry, pool types). Toggle active. Delete. Each coupon shows a usage audit log. | Callable `adminManageCoupon` (`create`, `toggle`, `delete`) |
| **Packages** | Bundles. Product kind is "Credit Bundle (N pool credits, never expire)" or "Unlimited Pass (unlimited pools for a term)". Fields: name, description, price, pool type, max players, pool credits (max 100) or term in days (at least 1). Delete asks "Delete Custom Bundle?". | Saved inside the billing config (`adminSaveBillingConfig`) |
| **Referral Policy** | Reward type (free pool tokens or discount credit), thresholds. The Manager Referral Ledger lets you set a manager's referral credits and free pools. | `adminSaveBillingConfig('referral', …)` writes `settings/referral_config`; credits through `adminAdjustUserCredits` |
| **Pool Overrides** | Search a pool. Per pool: **Override** (edit the billing status and tier, then Save), **+14d Trial** (shown for trial, grace period or locked; confirm "Extend Trial?"), **Reset Grace** (shown for grace period or locked; confirm "Reset Grace Period?") | Callable `adminUpdatePoolBilling` with `override`, `extendTrial`, `resetGrace` |
| **Accounting** | The monetization dashboard: accounting view from the Billing Charge ledger, alert center, bundle liability (with a read-only "Revoked history"), coupon usage, coupon templates, per-user money profile | Mostly read-only |

Facts to hold:

- `settings/billing_config` and `settings/referral_config` are server-only in the rules. The only writer is `adminSaveBillingConfig`. It writes an `admin_audit` row.
- If the billing config document is missing, the panel writes the defaults when it loads.
- **+14d Trial** sets `billing.status` to `trial` and adds 14 days to the trial end.
- A Pool Credit never expires. An Unlimited Pass expires at the end of its term, covers hosting only, and a pool it activated stays active after the pass ends.
- Squares pricing today: one band, 11 to 9999 players at $0, through 2027-01-31. The earlier Squares tiers were deleted by mistake on 2026-11-17; their values are in the export `gs://mmpools-firestore-exports/pre-squares-deploy-2026-11-17`.
- A Super Admin may revoke a credit or a pass early (`CONTEXT.md`). The screen control for that is NOT RECORDED IN THE REPO.

### 2.12 Themes

Create, edit, activate, set default, delete pool themes (collection `themes`, Super Admin write). Delete logs `DELETE_THEME`. Note: the Pool Theme picker for commissioners was removed by #859 because it changed nothing.

### 2.13 System > System Status

Read-only. The Admin Audit Log (`admin_audit`: who ran what, and the result), three pool counts, and the system log viewer (`system_logs`) with a refresh button.

### 2.14 System > Settings

All of these write `system/config` from the browser and take effect at once, with no deploy.

| Control | Field | Effect |
|---|---|---|
| Enable Bracket Pools | `enableBracketPools` | A legacy dead flag. `poolTypeFlags` replaced it. It does not open or close bracket creation. |
| Maintenance Mode | `maintenanceMode` | Asks for a confirm. Blocks pool creation, and the callables that are wired to it. See section 4. |
| Score Ticker Speed | `tickerDurationSec` | 15 to 180 seconds, default 60 |
| Auto-Close Sweep | `autoClose.enabled`, `autoClose.dryRun` | Toggle, plus "Dry-run — click to arm live" (confirm "Arm live auto-close?") |
| **Pool Type Availability** | `poolTypeFlags.<TYPE>` | One switch per type: SQUARES, BRACKET, NFL_PLAYOFFS, PROPS, NFL_PICKEM, NFL_SURVIVOR, NFL_MARGIN. Off hides the card on `/create-pool` and makes the create callable refuse. |

### 2.15 Things a Super Admin does that have no screen

| Task | How |
|---|---|
| Most kill switches and dry-run flags (section 4) | Edit `system/config` in the Firebase console |
| Award bracket prizes (`finalizeTournamentPayouts`) and correct a saved bracket winner (`correctBracketAwards`) | No screen calls either one. Invocation steps are NOT RECORDED IN THE REPO. |
| Add a member with a pick after the lock | Script only (5.2) |
| Promote the first Super Admin | Script (1.5) |
| Send a campaign email to a list | listmonk plus AWS SES (5.10) |
| Deploy functions, rules, or the frontend | PowerShell and the Coolify dashboard (see the deploy part of this playbook and `AGENTS.md` §3) |
| Pause a scheduled job that has no kill switch | Cloud Scheduler console, or delete the function |

Sources: `src/components/SuperAdmin.tsx`; `src/components/admin/OperationsPanel.tsx`; `src/components/admin/SuperAdminBillingPanel.tsx`; `src/components/admin/SuperAdminNFLSpreads.tsx`; `src/components/admin/TournamentManager.tsx`; `src/components/admin/MembersTab.tsx`; `src/components/admin/PropsRepairPanel.tsx`; `src/components/SuperAdminBentoDashboard.tsx`; `src/components/PlayoffPool/PlayoffResultsManager.tsx`; `src/help/content/super-admin.ts`; `src/services/dbService.ts`; `src/services/settingsService.ts`; `functions/src/adminBillingOps.ts`; `functions/src/playoffPools.ts`; `firestore.rules`; `.claude/skills/mmp-superadmin-surface/SKILL.md`; `.claude/skills/mmp-deploy-and-operate/SKILL.md`; `.claude/skills/mmp-diagnostics-and-tooling/SKILL.md`; `.claude/skills/mmp-pools-domain-reference/SKILL.md`; `CONTEXT.md`; `HANDOFF.md`.

---

## 3. Recurring calendar of Super Admin duties

### 3.0 How a build-time switch is changed

Five switches in `src/config/season.ts` are build-time constants. A change needs a code change, a merged pull request, and a manual `www` rebuild in Coolify. The rollback is another commit and another rebuild.

1. Change the constant in a pull request and merge it (the GitHub process is in another part of this playbook).
2. Open the Coolify dashboard for the `www` app: `http://72.60.68.7:8000/project/ycoooow0g4c08ogso404k8o4/environment/ogs0cg0gg0kcgkgc8sg4c8g4/application/ics4kkww0c8oo0gw4wkg8w4o/deployment`.
3. Start a manual rebuild. Wait until the deployment finishes.
4. Verify. Open `https://www.marchmeleepools.com`, view the page source, and read the `assets/index-*.js` file name. It must differ from the name before the rebuild. Open tabs keep the old bundle until they reload.
   - HTTP 200 proves nothing: nginx sends every unknown path to `/index.html`.
   - If the name did not change, the rebuild did not include your merge. Check the deployment log in Coolify.

Never set `VITE_RECAPTCHA_SITE_KEY` in the Coolify build environment (section 7).

### 3.1 NFL regular season: weekly routine

What runs by itself (code at this commit):

| Job | Schedule | Does |
|---|---|---|
| `syncNFLScoresJob` | every 5 minutes | Refreshes `nfl_games` scores and schedule moves from ESPN |
| `nflAutoScoreJob` | every 5 minutes, America/New_York | Scores every non-terminal NFL pool on the slates in play and publishes live standings. Gated by `system/config.nflAutoScore`. |
| `lockNFLSpreadsJob` | Tuesday 09:00 America/New_York | Freezes the due week's lines into `nfl_frozen_spreads`. Gated by `system/config.nflSpreadLock`. |
| `nflFinalizeSweepJob` | daily 04:30 America/New_York | Finalizes pools that are scored but not finalized. Gated by `system/config.nflFinalize`. |
| `nflDeepScoreSweepJob` | daily 11:30 America/New_York | Finds late ESPN stat corrections. Gated by `system/config.nflDeepSweep`. |
| `nflLockWatchJob` | every 60 minutes | Warns about a blockable pool with no frozen line. Gated by `system/config.nflLockWatch`; kept in dry run by Kevin's decision. |
| `runReminders` | every 15 minutes | Non-picker emails 24 hours and 4 hours before the week's first lock; payment and lock reminders |

The current production values of those gates are not in the live `HANDOFF.md`. The last record (archived, 2026-08-09) says `nflAutoScore` was `{enabled:true, dryRun:false}` and is marked UNVERIFIED. Read `system/config` in the Firebase console before you rely on any of them.

Spread lines matter only for a Pick'em pool in ATS mode. Survivor, Margin and straight Pick'em do not show or use a line.

Weekly steps:

1. **Monday or early Tuesday (before 09:00 ET).** Go to **Pools > NFL Schedule**, NFL Spread Manager. Choose this season, Regular Season, and the coming week. Fetch the games.
   - You see one row per game with a working line.
   - If the list is empty, the week was never imported. Import that one week with the Bulk Importer (2.7). The 5-minute sync cannot create a week that has no documents.
2. Fill a working line for any game with none. Click Save. You see "Saved N working line(s). They are NOT locked".
3. Go to **Operations**. Run **Freeze Next Week (dry run)**. Read the Run Log: it lists the slate, every planned value, and any game with no line.
   - If a game has no line, go back to step 2.
4. **Tuesday after 09:00 ET.** Open the Spread Manager again for that week. You see "N/N frozen".
   - If it shows 0 frozen, run **Operations > Freeze Next Week (LIVE)** (type `RUN`). This is the retry for a Tuesday pass that refused.
   - If the result says DRY RUN, `system/config.nflSpreadLock.dryRun` is true. Change it in the Firebase console (section 4), then run the card again.
5. **Tuesday morning.** Check last week's scoring. Open two or three live NFL pools and read the standings. `nflAutoScoreJob` writes `pools/{id}/standings/current` about every 5 minutes.
   - Blank standings right after a change are normal. Wait one cycle.
   - If a pool was not scored, see 5.4.
6. Open **System > System Status**. Read the Admin Audit Log for error rows and for `NFL_FINALIZE_SWEEP` reports.
7. Open **Overview > Dashboard**. Read the API Status Center for stale jobs.
8. If an email arrives with the subject "[MMP OPS] Scheduled job failing — <job>", read that job's log:

   ```
   npx firebase functions:log --only <job> --lines 2000 --project gridiron-gamble-uzuqo
   ```

   Search the output for `status 4`, `status 5`, `timeout`, `memory`. If the job calls ESPN, test the exact URL before you read code. A provider change shows as a status code. (ESPN has returned HTTP 400 for every date-range scoreboard URL since 2026-09-15; the server falls back to week URLs.)

Never force-score a partial week on a real pool. The "Score Week" guard refuses while a game is not final, except for a Super Admin. A Super Admin score mid-week applies Survivor strikes and Margin -14 penalties while picks are still open.

### 3.2 NFL season start (each August and September)

1. Set the season values in `src/config/season.ts` (3.6) and rebuild `www` (3.0).
2. Import the regular season: **Pools > NFL Schedule**, season year, Regular Season, all weeks, **Bulk Import ESPN NFL Schedule**. The skill records about 272 games across 18 weeks. Import before any line is frozen and before any real pool has picks.
3. Confirm the scheduled jobs exist:

   ```
   npx firebase functions:list --project gridiron-gamble-uzuqo
   ```

   The list must include `syncNFLScoresJob`, `nflAutoScoreJob`, `lockNFLSpreadsJob`, `nflFinalizeSweepJob`, `runReminders`.
4. Read `system/config` in the Firebase console and record the value of `nflAutoScore`, `nflSpreadLock`, `nflFinalize`, `nflDeepSweep`, `nflLockWatch` (section 4).
5. For every live NFL pool check: `season` is the right year as a string, there is no leftover `seasonType: 1` (a preseason value makes the pool read preseason games), and the Survivor settings are right.
6. Run a new scheduled job in dry run for at least one full week before you arm it.

The preseason (`seasonType` 1) is the supported four-week test season. The 2026 preseason pilot record is `docs/runbooks/PICKUP-PRESEASON-PILOT.md`; its dated sections are history, not current state.

### 3.3 NFL playoffs (January)

The Playoffs tab shows last year's 14 teams until you replace them. Until the field for this season is saved, playoff pools take no picks.

1. When the regular season ends, go to **Pools > Playoffs**.
2. Replace the teams: 7 AFC and 7 NFC, with seeds. Use the add and trash controls. Do not use "Reset Default Teams": it fills a fixed 2024-25 field.
3. Click **Save Global Config**. You see "Playoff configuration saved!".
   - If you see "Failed to save playoff config.", your claim may be stale. Sign out, sign in, and repeat.
4. Click **Force Sync** and confirm. You see the success message from `syncPlayoffPools`.
5. Open one playoff pool as a player. The pick list must show this season's 14 teams.
   - If it shows "Picks open when the playoff field is set", the pool is for a different season or the sync did not reach it. Repeat step 4.
6. After each round, open **Manage Results / Score** and enter the winners. Check a pool's leaderboard.
7. Creation: `PLAYOFF_CREATION_OPEN` in `src/config/season.ts` is `true` since PR #832, so every member can create a playoff pool. It needs the server half deployed and `system/config.poolTypeFlags.NFL_PLAYOFFS` not `false`. A pool made before the configuration for this season is saved takes no picks until it is. After you save, press "Force Sync". The website closes creation for members at the first Wild Card kickoff. The server refuses a new pool only once the season has a result. To close creation sooner, set the switch to `false` and rebuild `www`; a Super Admin can still create one. Once the playoffs start, the server refuses a new pool for the season whatever the switch says.

Facts about a Playoff Challenge pool: picks are private until the lock; a commissioner's Lock is final (picks are shown to everyone and it cannot be unlocked); a pool holds 500 entries at most.

### 3.4 Super Bowl

- Date in the repo: Super Bowl LXI, Sunday 2027-02-14 (`SUPER_BOWL_MS`, `src/config/season.ts`). The date is Kevin's. The time of day in the constant is a placeholder that nothing reads.
- After the game: open **Pools > Playoffs > Manage Results / Score**, pick the Super Bowl winner, type the "Super Bowl total points", and save. The total breaks ties by the closest guess.
- Squares pools on the game score from the linked game by themselves (`syncGameStatus`, every minute). If winner records look wrong during the game, use the pause in section 4.
- Several pieces of work are parked "until after the Super Bowl" (PR #856 cost controls, the removal of one-off functions). `HANDOFF.md` gives 2027-02-09 as the date to raise #856 again, which is before the game date in the code. Ask the owner which date is meant.

### 3.5 March Madness: annual bracket setup

The data path is: ESPN API, then the callable `importTournamentFromESPN`, then Firestore, then the frontend. ESPN is the single source of truth. Do not type bracket data by hand.

About one week before Selection Sunday:

1. Open this address in a browser and read the JSON:
   `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?groups=100&limit=200`
   Confirm four fields still exist: `competition.notes[0].headline` (region and round), `competitor.curatedRank.current` (the seed), `competitor.team.displayName` (the team id), `competitor.records[0].summary` (win-loss).
   - If a field moved, `fetchAndMapESPNGameData` in `functions/src/espnBracket.ts` must be updated and deployed first.
2. Hold the four rules. Each one was a real 2026 bug.
   - The seed comes only from `curatedRank.current`.
   - The region comes from `notes[0].headline`, and the code must test `midwest` before `west`. The wrong order labelled every Midwest game as West.
   - The static `NCAA_2026_BRACKET` map is a deprecated fallback. Never use it for seeds or regions.
   - A team id is the full ESPN display name, for example "Duke Blue Devils".

After the field is announced:

3. Go to **Pools > Tournament**. (The runbook calls this "Game Ops → Tournament Manager"; in the app it is Pools, then Tournament.)
4. Select the current year's men's NCAA tournament in the list. Do not select a conference tournament.
5. Click **Import Data from ESPN**. Wait for the success message. Expect about 67 games and 69 teams.
6. Read the function log:

   ```
   npx firebase functions:log --only importTournamentFromESPN --project gridiron-gamble-uzuqo
   ```

   You see lines such as `R1 mapped: East-1-1 = <1 seed>(1) vs <16 seed>(16)`. If Midwest teams appear in `West-1-x` slots, the region rule is broken. Stop and fix the code.
7. Check the bracket in the app: each region has its own 1 seed at the top; seed numbers show beside every round-1 team; win-loss records show; all four regions fit with no horizontal scroll; a phone shows region tabs.
   - If seeds are missing and the log lines are right, the fault is in the frontend `TeamDataContext` providers. If the log lines are wrong, the fault is in the import.
8. Set the lock date and time on the Tournament tab. Warning: the default tournament `lockAt` in `espnBracket.ts` uses a fixed `-04:00` offset, which is correct only from mid-March to early November.
9. Open bracket creation. Go to **System > Settings > Pool Type Availability** and turn **BRACKET** on. (The legacy "Enable Bracket Pools" switch does nothing.) Check the `system/config.poolTypeFlags.BRACKET` value in the Firebase console if in doubt.
10. Conference tournaments: **Operations > Re-init Big 12 Tournament** and **Re-init Big East Tournament**. The team counts and rounds change every year and are fixed in `functions/src/conferenceTournaments.ts`.

During the tournament: `scheduledBracketSync` runs every 10 minutes (ESPN sync, then a rescore of every bracket entry). The manual rescore is **Operations > Score Bracket Entries (global)**.

After the last game: prizes go to paid brackets only. `finalizeTournamentPayouts` has no screen. Its invocation steps are NOT RECORDED IN THE REPO. One more run on an old pool can send its "Final results" email once more (warning in #889).

A browser test (`tests/e2e/bracket-pool.spec.ts`) plays one pool from the wizard to the last game. `docs/user-flows.md` lists the known bracket bugs for an ordinary commissioner: reopening a submitted entry, and marking an entry paid.

### 3.6 Squares promo end (2027-01-31)

The homepage says "Squares special · free through Jan 31". Nothing in code ends it. On or after 2027-02-01, do both of these in one sitting, or the homepage promises a price that is gone:

1. Go to **Monetization > Base Tiers**. Set the Squares price tiers. Click **Save Global Parameters**. (Approved direction: pricing option B in `docs/plans/PLAN-SQUARES-PRICING.md`: a 10-buyer limit on free Squares pools and a $9.99 / 3-for-$19.99 price, after a plan.)
2. Set `SQUARES_FREE_PROMO = false` in `src/config/season.ts`, merge, and rebuild `www` (3.0).
3. Verify: the homepage hero shows the "Create an NFL Pool" button and no Free Squares band.

### 3.7 Season rollover values in `src/config/season.ts`

| Constant | Value at this commit | Change it when |
|---|---|---|
| `POOLS_OPEN` | `true` | Pool creation as a whole opens or closes. Client-only gate: no server code reads it. |
| `SQUARES_CREATION_OPEN` | `true` | Squares must be closed in code (also put `SQUARES` back in `HARD_CLOSED_POOL_TYPES`, both copies, and deploy functions) |
| `PLAYOFF_CREATION_OPEN` | `true` (since PR #832) | Playoff Challenge creation closes to commissioners (3.3) |
| `SQUARES_FREE_PROMO` | `true` | The promo ends (3.6) |
| `NFL_SEASON_POOLS_OPEN` | `false` | Next NFL season: set `true` AND move the Pick'em, Survivor and Margin cards back out of "Offseason". UI gate only. |
| `NFL_KICKOFF_MS` | 2026-09-09 18:20 MDT | Each season: the new kickoff instant |
| `SUPER_BOWL_MS` | 2027-02-14 | Each season: the new date |
| `SUPER_BOWL_NUMERAL` | `LXI` | Each season. The numeral and the date are a pair: change both. |
| `SEASON_TIMEZONE` | `America/Denver` | Do not change. Labels are formatted in this zone for every viewer. |

Also at rollover: `system/config.currentSeason` (default 2026), the NFL schedule import (3.2), and the playoff field (3.3).

### 3.8 Daily and weekly background jobs to know

| Job | Schedule | Does | Switch |
|---|---|---|---|
| `autoLockPools` | every minute | Locks due Squares and bracket pools; draws axis numbers | none |
| `syncGameStatus` | every minute | Squares score sync from ESPN | none (winner records: `squaresWinners.paused`) |
| `scheduledBracketSync` | every 10 minutes | Bracket sync and rescore | none |
| `checkPlayoffScores` | every 30 minutes | Playoff score sync, in its Jan 1 to Feb 20 UTC window | `playoffSync.forceActive` |
| `scheduledHealthCheck` | every 60 minutes | Health snapshot | paging: `healthAlerts` |
| `enforceBillingStatus` | daily 23:00 America/New_York | Trial to grace to locked, and commissioner emails | none |
| `autoClosePools` | daily 04:00 America/New_York (`functions/src/autoClosePools.ts:32`; 09:00 UTC in winter, 08:00 UTC in summer) | Closes stuck-open finished pools (max 200 a run) | `autoClose` |
| `aggregateRevenueDaily` | every 24 hours | `billingCharges` into `admin_stats/revenue` | none |
| `monetizationAlerts` | every 6 hours | Coupon-abuse alerts | `monetizationAlerts` |
| `authBackupJob` | Sunday 03:15 America/New_York | Exports Firebase Auth accounts to `gs://mmpools-auth-backups/auth/` | `authBackup` |

Sources: `src/config/season.ts`; `docs/annual-bracket-setup-runbook.md`; `docs/nfl-spreads-runbook.md`; `docs/runbooks/PICKUP-PRESEASON-PILOT.md`; `docs/user-flows.md`; `HANDOFF.md`; `.claude/skills/mmp-nfl-season-campaign/SKILL.md`; `.claude/skills/mmp-deploy-and-operate/SKILL.md`; `.claude/skills/mmp-debugging-playbook/SKILL.md`; `functions/src/nflAutoScore.ts`; `functions/src/nflSpreadFreeze.ts`; `functions/src/nflFinalize.ts`; `functions/src/nflSchedule.ts`; `functions/src/nflLockWatch.ts`; `functions/src/billing.ts`; `functions/src/authBackup.ts`; `functions/src/monetizationAlerts.ts`; `functions/src/playoffPools.ts`; `src/components/SuperAdmin.tsx`; `src/components/admin/SuperAdminNFLSpreads.tsx`; `src/components/admin/OperationsPanel.tsx`; `docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md`.

---

## 4. Kill switches and feature flags

### 4.1 The three kinds

| Kind | Lives in | Takes effect |
|---|---|---|
| Runtime flag | Firestore document `system/config` | At once. No deploy. This is why every kill switch lives here. |
| Build-time constant | `src/config/season.ts` | After a merged change and a manual `www` rebuild (3.0) |
| Implicit switch | A Secret Manager secret being present | Next function deploy |

`system/config` is world-readable and Super Admin-writable. The house pattern for a job that changes production data: it does nothing unless `<job>.enabled === true`, and it only reports until `<job>.dryRun === false`. A config read error counts as OFF. The reason is discipline Rule 1 in `mmp-change-control`: no production-data job ships without a kill switch that defaults OFF and a dry run that defaults ON.

### 4.2 How to flip a flag that has a screen

1. Go to `/super-admin`, **System**, **Settings**.
2. Click the switch (table in 2.14). Confirm if asked.
3. You see the switch change. The write goes to `system/config` at once.
   - If nothing changes, your claim is stale: sign out and in.

### 4.3 How to flip a flag that has no screen

1. Open `https://console.firebase.google.com/project/gridiron-gamble-uzuqo/firestore/data`.
2. Click the collection **system**, then the document **config**.
3. Find the map field (for example `nflSpreadLock`). Click the edit icon on the inner field (for example `dryRun`). Change the value. Click **Update**.
4. You see the new value in the document.
   - If the map field does not exist, stop. For a job gate, an absent config means the job stays disabled, which is the safe state. Do not create it without knowing the full shape. Exception: `squaresWinners.paused` (below) may be added as an emergency stop.
5. For a scheduled job, read its next log to confirm (command in 3.1 step 8).

### 4.4 Runtime flags in `system/config`

| Field | Default and fail-safe | What it turns off or on | Screen |
|---|---|---|---|
| `maintenanceMode` | `false` | ON blocks pool creation (`assertPoolCreationAllowed`) and `joinNFLPool` (`assertNotMaintenance`). The skill records that other join and submit callables were not gated as of 2026-07-06; the screen text says it stops all writes. | Settings |
| `poolTypeFlags.<TYPE>` | Missing means ON (fail-open) | `false` makes the create callable for that type refuse, and hides its card. Types: SQUARES, BRACKET, NFL_PLAYOFFS, PROPS, NFL_PICKEM, NFL_SURVIVOR, NFL_MARGIN. | Settings > Pool Type Availability |
| `autoClose.enabled` / `.dryRun` | Runs only when `enabled === true`; dry unless `dryRun === false`. Repo default `{enabled:false, dryRun:true}`. Owner record 2026-07-06: live in production. | The daily close sweep. Emergency stop: `enabled: false`, effective before the next 04:00 America/New_York run. | Settings |
| `squaresWinners.paused` | Absent means not paused | `true` stops every Squares winner record from being written or changed, on every path. Scores keep syncing. Held pools are marked and recorded when it clears. | none (console) |
| `propGradeSuggest.enabled` | ON unless explicitly `false`; a read error is OFF | `false` turns off "Suggest answers with AI" for Side Hustle. Limits when on: 5 runs per pool, 20 per caller per day, 100 per day site-wide. | none (console) |
| `nflAutoScore.enabled` / `.dryRun` | OFF by default; dry unless `dryRun === false`; a dry run writes nothing | The NFL auto-scorer | none (console) |
| `nflSpreadLock.enabled` / `.dryRun` | Same pattern | The Tuesday freeze and the manual freeze. `force` does not override `dryRun`. | none (console) |
| `nflFinalize.enabled` / `.dryRun` / `.liveSeasonTypes` | `dryRun: false` alone KEEPS IT DRY and logs a refusal. Arming also needs `liveSeasonTypes`, an array of season types (for example `[1]` for preseason only). | The finalize sweep. Rule from "Do NOT re-do": do not arm it without reading the dry-run reports (`NFL_FINALIZE_SWEEP` rows in the Admin Audit Log). | none (console) |
| `nflDeepSweep.enabled` / `.dryRun` | OFF by default. In dry run it still detects and reports; it only holds back the `nfl_games` write. Optional `lookbackDays`, default 7. | The daily deep score sweep | none (console) |
| `nflLockWatch.enabled` / `.dryRun` | OFF by default, dry by default | The hourly lock watch. Left in dry run by Kevin's decision; revisit when the first ATS Pick'em pool exists. | none (console) |
| `backfillPools.enabled` | OFF | Live runs of the Backfill Pools card. Dry runs are always allowed. | none (console) |
| `nflFrozenSpreadBackfill.enabled` | OFF | The Migrate Legacy Locks cards | none (console) |
| `poolPasswordMigration.enabled` / `.dryRun` | OFF, dry | The Pool Password Migration card | none (console) |
| `authBackup.enabled` / `.dryRun` | Runs only when `enabled === true`; dry unless `dryRun === false`. Armed since 2026-11-25. | The weekly Auth backup | none (console) |
| `couponSweep.enabled` | OFF | The stale coupon-reservation sweep | none (console) |
| `monetizationAlerts.enabled` / `.dryRun` | OFF, dry | Coupon-abuse alerts | none (console) |
| `healthAlerts` | A read error keeps paging ON (fail-open) | Health-check paging | none (console) |
| `opsAlerts.emailRecipients` / `.smsRecipients` | Empty lists; a read error stays silent | Who gets "[MMP OPS]" alerts | none (console) |
| `costControls.sms.enabled` | OFF unless explicitly `true` | Member SMS sends | none (console) |
| `playoffSync.forceActive` | not set | Lets `checkPlayoffScores` run outside Jan 1 to Feb 20 UTC | none (console) |
| `enableBracketPools` | `false` | Nothing. Legacy dead flag. | Settings |
| `tickerDurationSec` | 60 | Live-score ticker speed | Settings |
| `currentSeason`, `propCategories`, `loyaltyTiers` | content, not gates | | various |

### 4.5 Build-time constants

See the table in 3.7 (`POOLS_OPEN`, `SQUARES_CREATION_OPEN`, `PLAYOFF_CREATION_OPEN`, `SQUARES_FREE_PROMO`, `NFL_SEASON_POOLS_OPEN`). Each needs a `www` rebuild. A Super Admin passes `POOLS_OPEN`, `PLAYOFF_CREATION_OPEN` and `NFL_SEASON_POOLS_OPEN` while they are closed. `SQUARES_CREATION_OPEN = false` exempts nobody, Super Admins included: the owner is the one player a broken claim path lets through.

`POOLS_OPEN` is client-only. The server-side closure of a pool type is `poolTypeFlags.<TYPE>: false`.

### 4.6 Implicit and other switches

- **Stripe key not usable.** The mock checkout runs only in the emulator. In a deployed function, when the secret `STRIPE_SECRET_KEY` is unset, a placeholder or otherwise not usable, `resolveStripeMode` returns `refuse` and `assertStripePaymentAllowed` rejects every paid purchase (`functions/src/stripe.ts:124-131, 223-241`). It logs `[Stripe] REFUSING purchase: STRIPE_SECRET_KEY is <verdict> in a deployed environment.` and tries to raise an ops alert. So the symptom of a broken secret binding is that nobody can pay, not that pools are free. The older skill text (`mmp-config-and-flags`, 2026-07-06) says the opposite and is stale (audit finding F26).
- **App Check.** Enforced nowhere. Leave it. See section 7.
- **Jobs with no switch.** `autoLockPools`, `syncGameStatus`, `syncNFLScoresJob`, `scheduledBracketSync`, `runReminders`, `enforceBillingStatus`, `aggregateRevenueDaily` run unconditionally. To pause one: the Cloud Scheduler console, or delete the function. There is no per-pool pause switch for `autoLockPools`. Clearing `isLocked` does not pause it: the job selects pools that are NOT locked. What decides the lock differs by pool type (`functions/src/autoLock.ts:84-180`):
  - **Squares:** the job takes pools with `reminders.lock.enabled == true` and `isLocked == false`, and reads the time from `reminders.lock.lockAt` (not the root `lockAt`). To keep one Squares pool from auto-locking, move `reminders.lock.lockAt` later, or set `reminders.lock.enabled` to `false` (that also turns off its lock reminders).
  - **Bracket:** the job takes pools with `status` DRAFT or OPEN and reads the root `lockAt`. Move the root `lockAt` later.
  - **Playoff Challenge (`NFL_PLAYOFFS`) and Side Hustle (`PROPS`):** the job reads the root `lockDate`. Move `lockDate` later. The server also enforces `lockDate` by itself whatever `isLocked` says, so there is no way to hold these open past `lockDate` without changing it.
  - None of these edits has a Super Admin screen; each is a Firestore console edit with no audit row, and none was tested for this playbook. Use the pool's own settings screen to change the lock time when it has one.
- **Per-pool reminders.** `pool.reminders.lock.enabled === false` opts a pool out of non-picker reminders.

### 4.7 Emergency stops, fastest first

Squares:

1. Winner records look wrong on a live game: set `system/config.squaresWinners.paused = true` (4.3). Scores keep syncing. No quarter winner is recorded or changed.
2. Stop new Squares pools: **System > Settings > Pool Type Availability**, SQUARES off.
3. Code anchor from before the reopen: branch `backup/pre-squares-reopen-2026-11-10`. Data: the export `gs://mmpools-firestore-exports/pre-squares-deploy-2026-11-17`.

Whole site: **System > Settings > Maintenance Mode**. Site-down procedure: `docs/runbooks/RUNBOOK-SITE-DOWN.md` (not read for this part).

Sources: `.claude/skills/mmp-config-and-flags/SKILL.md`; `.claude/skills/mmp-deploy-and-operate/SKILL.md`; `HANDOFF.md`; `src/config/season.ts`; `src/services/settingsService.ts`; `src/components/SuperAdmin.tsx`; `functions/src/lib/squaresPause.ts`; `functions/src/propGradeSuggest.ts`; `functions/src/nflAutoScore.ts`; `functions/src/nflSpreadFreeze.ts`; `functions/src/nflFinalize.ts`; `functions/src/nflSchedule.ts`; `functions/src/nflLockWatch.ts`; `functions/src/backfill.ts`; `functions/src/authBackup.ts`; `functions/src/stripe.ts`; `functions/src/monetizationAlerts.ts`; `functions/src/adminHealth.ts`; `functions/src/lib/opsAlertDispatcher.ts`; `functions/src/lib/costControls.ts`; `functions/src/playoffPools.ts`; `docs/nfl-spreads-runbook.md`; `docs/runbooks/PICKUP-PRESEASON-PILOT.md`; `docs/backlog/TOMORROW-TASKS.md`.

---

## 5. Common support cases

Rules for every case (from `mmp-pool-admin`):

- Diagnose read-only first. Report the cause before you change anything.
- Prefer a screen or an existing callable over a script.
- A production data write by script must: read a kill switch first (default OFF), run dry by default, cap the documents per run, write only with `--apply`, write an audit event, and print a verify read. The `--apply` flag does not replace the kill switch.
- Never put member emails or names in a pull request or a doc. Write "the member".
- If the cause is a code bug, fix the data for the affected users and open a pull request for the code. Both.

Which data drives which page:

| Page | Reads |
|---|---|
| My Entries / Manage My Pools | `pools.participantIds`, `users/{uid}/participations/{poolId}` |
| Pool members list | `pools/{id}/members/{uid}` (the Member Record) |
| Entries and picks | `pools/{id}/entries/*` |
| NFL standings | `pools/{id}/standings/current`, written by `nflAutoScoreJob` about every 5 minutes |
| Names | `users/{uid}.name`, copied to member and entry documents by `onUserNameChanged` (PR #690) |
| Audit | `pools/{id}/audit`, `admin_audit` |

Read-only tools in the repo: `functions/scripts/censusMembership.mjs`, `scripts/checkPoolGame.mjs`, `scripts/inspectPool.js`, `functions/inspectPool.cjs`, `.claude/skills/mmp-diagnostics-and-tooling/scripts/firestore-census.mjs`.

To run an admin-SDK script from PowerShell in `D:\march-melee-pools`:

```
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\keys\<key>.json"
```

```
node functions/scripts/censusMembership.mjs
```

Expected output of the census: no rows. With no flag it reads NFL Pick'em, Survivor and Margin pools only. Add `--all-types` for any other pool type.

### 5.1 A player cannot join, or paid but is not in the pool

1. Go to **Members > Users**. Search the player's email. Note how many accounts match.
   - More than one Auth record for one email is common (Google plus email/password). Find which uid has a Member Record.
   - If the role shows BANNED, that is the cause. A ban blocks every pool callable.
2. Go to **Pools > All Pools**. Search the pool. Read its status badge.
   - CLOSED, FINAL or CANCELED: no one can join. After a settlement, cancellation, admin close or finalization, every NFL play path refuses with `POOL_OVER`.
3. Check the switches: **System > Settings**. Maintenance Mode ON blocks `joinNFLPool`.
4. In the Firestore console, open `pools/<poolId>`. Read `participantIds` and the `members` and `entries` subcollections for the player's uid.
5. Usual cause: the player paid the commissioner (entry fees are person to person) and never joined. If the pool is still open, send the join link. The player joins. You see them on the members list.
6. Password-protected pool: the player must type the pool password. The commissioner sets it on the pool settings.
7. If the player has a Member Record and the pool is missing from My Entries, run the census (above). A uid with a Member Record that is missing from `participantIds` is drift. The repair is a dry-run-first script: add the uid to `participantIds` with `arrayUnion`, write `users/{uid}/participations/{poolId}`, write an audit event, then re-run the census and expect no rows.
8. If the week is already locked, go to 5.2.

### 5.2 Add a member after the lock

There is no add-member callable and no screen. `proxyPick` refuses with `WEEK_LOCKED` once Survivor hard-locks at the first kickoff. A member with no pick takes an auto-strike.

The tested path is a dry-run-first script, rebuilt from `functions/src/nflPools.ts` and `functions/src/poolExceptions.ts`, not from memory. Requirements recorded in the repo:

1. Get the decision in writing from the owner or the commissioner for this specific member. A late Survivor or Margin pick is made while some results are known. Put the decision in the audit event.
2. Refuse the repair if scoring has touched the week. Read the pool's `publishedWeeks` and `scoredWeeks` for the week, `scoredThroughWeek`, and the member's entry ledger (`strikeWeeks`, `exemptWeeks`, `weeklyScores`, `weeklyResults`). If any is set, stop: it needs a reviewed reset-and-replay change.
3. The script calls the built `joinNFLPoolInternal` (it writes `participantIds`, the participation document, the Member Record and the join audit event), then writes the entry and the pick with `pickedWeeks` and `hasPlayableEntry` in one transaction.
4. Use the live lock rules: `isGameLockedForGame` and `weekLockDecision` from `functions/src/lib/effectiveLock.ts`. They include the lock buffer (5 minutes by default) and a commissioner's deadline override. Refuse every game that `isGameLockedForGame` reports locked.
5. Write the `PROXY_PICK_SUBMITTED` audit event in the same transaction as the pick: pass the transaction to `writeAuditEvent` as its second argument, with no `dedupeKey`.
6. `ensureHardLockFreezeForPoolDoc` writes `hardLockByWeek`. Run it only under `--apply`, after the kill-switch check, before the pick transaction.
7. The repair is two commits: the join, then the pick. Run every pick check before the join and again inside the pick transaction. Print which commit landed. Exit non-zero if only the join landed. If only the join landed, the member is joined with no pick: write the pick before the kickoff with a second run or with `proxyPick`.
8. Run the dry run. Read its output. Then run with `--apply`. Read the verify block.

The exact script file is NOT RECORDED IN THE REPO; it must be rebuilt each time until a reviewed server operation exists.

### 5.3 Fix a wrong pick (proxy pick)

A commissioner, a Co-Commissioner or a Super Admin can enter a pick for a member with the `proxyPick` callable. It needs a reason and writes a `PROXY_PICK_SUBMITTED` audit event.

1. Go to **Pools > All Pools**, find the pool, and open it. Open the pool's manager view (`src/components/NFLPoolDashboard/NFLManagerView.tsx`).
2. Use the proxy pick form: choose the member, the week and the pick, and type the reason. The exact control labels are NOT RECORDED IN THE REPO files read for this part.
3. When it works, the pick shows in the pick grid, and the pool audit log has the event.
4. If it refuses:
   - `WEEK_LOCKED` or `GAME_LOCKED`: the pick window is closed. The commissioner can extend a week deadline with `extendWeekDeadline` only for a week whose results are not published. Otherwise see 5.2.
   - `POOL_OVER`: the pool is settled, cancelled, closed or finalized.

Known limit, still open: a confidence-mode pool refuses a proxy pick on the client, on purpose. `proxyPick` writes `picks` and never `confidence`, and a confidence pool scores a correct pick at `confidence[gameId] ?? 0`. A proxied pick would look right in the grid and be worth nothing. Closing the limit needs a confidence control in the form and a callable change with a functions deploy. Until then there is no supported way to proxy a confidence pick.

Other pool types: a bracket entry can be reopened for everyone with **Force Re-Open Pool** (2.3), then locked again by hand. A Playoff Challenge pool cannot be unlocked after the commissioner's Lock.

### 5.4 Wrong score or wrong rank

First find the pool type, then read the matching rules in section 6.

NFL Pick'em, Survivor, Margin:

1. Wait one cycle. `nflAutoScoreJob` runs about every 5 minutes. Blank standings right after a change are normal.
2. Check the game result. **Pools > NFL Schedule**, Spread Manager, fetch the week. Every game must show a final score. A game stuck in progress means ESPN's status is stuck; wait for `syncNFLScoresJob`, then read its log.
3. If every game is final and the pool is still wrong, the commissioner or you can run "Score Week N" in the pool's manager view (callable `scoreNFLWeek`, payload `{poolId, week}`). A second run is safe.
   - Never run it while a game of the week is still in play. For a Super Admin the guard does not refuse.
4. A job log line "queued rescore … needs the reset-and-replay path" on a Survivor pool means the pool is skipped on purpose until it is rescored. That is a reviewed change, not a button.
5. If the wrong number is the frozen line of an ATS Pick'em game, use the audited override (2.7). The week is re-scored against the new number.

Squares:

1. Open the pool. Check that it has a linked game (`gameId`). The sync reaches only pools with a linked game and skips a pool on Manual Score Override.
2. For one pool: **Pools > All Pools**, the row's **Fix** button. Read the warning on Every-Score-Pays pools (2.9) before a global run.
3. Hand-entered scores record no winner by themselves. The commissioner's manage page shows what recording would add, change and remove; "Record winners" (`recomputeSquaresWinners`) does it.
4. A pool created before 2026-11-10 keeps its winner records exactly as written under the earlier rules.

Bracket:

1. Run **Operations > Score Bracket Entries (global)**. Scoring is recompute-from-source and always converges.
2. If the client and the server disagree, the server (`scoreBracketEntries`) is the source of truth. Bracket scoring code exists in three copies and the client copies resolve seeds differently.
3. First Four games (round 0) never award points. That is by design.

Playoff Challenge: check the results in **Pools > Playoffs > Manage Results / Score**, then **Force Sync**. Read the pool's own `settings.scoring.roundMultipliers`; three different defaults exist in code.

Props / Side Hustle: re-grading a question with `gradeProp` rescored every card and is safe. For an older pool, run the repair panel (2.6), dry run first.

A global money total that looks wrong (prize volume, charity): check the known `onPoolLocked` double count (section 7) before you call it corruption. **Operations > Recalculate Global Stats** overwrites it with the true figure.

### 5.5 Tiebreaker dispute

1. Read the pool's settings. The tiebreak rule is per pool type and, for brackets, per pool setting.
2. Apply the rule from section 6 by hand to the two entries. Use the stored values on the entries (`tieBreakerPrediction`, `weeklyTiebreakers[week]`, the Margin fields, the playoff `tiebreaker`).
3. Known differences between older documents and the code. Quote the code:
   - Margin level 5 is a fixed compare of the two owner ids. It is not a coin flip.
   - A two-game Monday uses the first final Monday game only, not the combined total.
   - A bracket "closest under" rule falls back to "closest absolute" when both entries went over.
4. If the code is wrong, that is a scoring change: it needs a plan (`mmp-change-control`). Do not edit entry documents by hand.

### 5.6 Refund or billing question

Facts first:

- Stripe is in LIVE mode. Any production checkout moves real money. A test card is declined, correctly.
- Stripe handles the commissioner's hosting fee only. The platform never touches a participant's entry fee or a prize. For an entry-fee dispute, the answer is: that money moved between the member and the commissioner.
- The server price comes from `settings/billing_config`. The invoice and checkout totals match since #902.

Steps:

1. Go to **Monetization > Pool Overrides**. Search the pool. Read its billing status and tier.
2. Go to **Monetization > Accounting**. Find the charge in the Billing Charge ledger and the user's money profile.
3. To give the commissioner what they paid for without a new payment: **Pool Overrides > Override** for that pool, or **Pools > All Pools > Features** for one feature, or grant free pool credits in **Referral Policy > Manager Referral Ledger** (`adminAdjustUserCredits`). Each is audited. A Features change records no payment and refunds nothing.
4. A refund itself is made in Stripe, not in the app. The webhook handles `charge.refunded` and `charge.dispute.created` and writes a linked negative adjustment row to the ledger. The steps in the Stripe dashboard are NOT RECORDED IN THE REPO.
5. After a refund, check **Accounting** for the negative row.

If checkout "succeeds" without charging, the Stripe secret binding is broken (4.6). Treat it as urgent.

### 5.7 A pool stuck in trial or grace

How it works: a pool that is not free launches on a trial. `enforceBillingStatus` (daily 23:00 ET) moves an expired trial to the grace period, emails the commissioner to complete payment, and then locks the pool. By the code defaults that is 14 + 7 = 21 days (`shared/schemas/billingConfig.ts`). Production's `trialDays` and `gracePeriodDays` were not read: UNVERIFIED.

1. Go to **Monetization > Pool Overrides**. Search the pool. Read the status: Active, Grace Period, or Locked.
2. To give more time: click **+14d Trial** and confirm "Extend Trial?". The status reads trial and the end date moves 14 days.
3. To move a locked pool back to grace: click **Reset Grace** and confirm.
4. To set the status directly: click **Override**, edit, then **Save**.
5. Verify: reload the tab and read the pool's status. Open the pool as the commissioner; the payment banner must match.
   - If the buttons fail with a permission error, your claim and document disagree. Sign out and in.
6. A Squares pool priced at $0 with no paid add-on launches free at any size (since #786). One created earlier as a $0 trial can be activated free from the pricing page, unless its owner already has an active free pool.
7. A live Unlimited Pass activates a pool (#897). This was not exercised in production.

### 5.8 Delete a test pool

Test pools come from the Test Suite (names in 2.10), from the Tournament Simulator (slug `sim-<timestamp>`), and from manual tests (for example `ZZ TEST 902 - DELETE ME`).

1. Go to **Pools > All Pools**. Search by the name marker.
2. Make a list of the pools you will delete. Check each owner and created date. Deleting production pools is a production-data change: delete only from the reviewed list.
3. For stranded simulation runs, use **Operations > Sweep Stranded Sim Runs (dry run)**, read the list, then run the live card.
4. For each other pool, click the trash icon and confirm "Super Delete Pool?".
5. Verify: open the pool's address. You see `POOL NOT FOUND`.
6. Known leftovers: a deleted pool's `playoffPicks` and `propCards` documents are not deleted.

### 5.9 A commissioner lost access

1. Go to **Members > Users**. Search the commissioner's email.
2. If two accounts match, the commissioner is probably signed in to the other one (Google against email/password). Tell them which sign-in method owns the pool. Find the owner uid in `pools/<poolId>.ownerId`.
3. If they forgot the password, click **Send Password Reset** on their row.
4. If the role shows BANNED or MEMBER and should not, change it (1.4).
5. If the pool is CANCELED, COMPLETED or CLOSED, that is why manage actions refuse. A bracket pool can be reopened with **Force Re-Open Pool**.
6. For an NFL pool, the owner can name up to three Co-Commissioners (`setPoolCoCommissioner`); each must hold a Member Record.
7. Moving a pool to a different owner account: no callable or screen for an ownership transfer was found in `functions/src`. The procedure is NOT RECORDED IN THE REPO.

### 5.10 Unsubscribe and email complaints

Three kinds of email leave the system:

| Kind | Sent by | How a person stops it |
|---|---|---|
| Pool reminders, pick confirmations, announcements, billing notices | Cloud Functions through the `mail` collection and the Trigger Email extension | The email preferences page (`manageEmailPrefs`, an HTTP function; links are signed with the HMAC key in `config/internal`). A commissioner can turn a pool's reminders off (`pool.reminders.lock.enabled = false`). |
| One-off admin email | `sendUserEmail` from Members > Users | Do not send again |
| Campaign email to a list | listmonk plus AWS SES, outside the app | The `{{ UnsubscribeURL }}` link in the footer (a listmonk page) |

Steps for a complaint:

1. Ask which email it was (subject and date). Decide the kind from the table.
2. For a campaign email, check the person in listmonk. Every campaign must carry `{{ UnsubscribeURL }}` in the footer; send a test and click Unsubscribe before every send (the runbook `docs/runbooks/listmonk-email.md`). The old sender.net tags (`{{unsubscribe_link}}`) break listmonk.
3. For a function email, the person uses the unsubscribe link in that email. How to set a person's preference by hand is NOT RECORDED IN THE REPO.
4. A false payment reminder on a Squares pool: fixed by #930 (2026-12-25). The reminder now waits `reminders.payment.graceMinutes` after the claim. Not yet verified on a real new claim.
5. One code fact: when the email-preferences read fails, `runReminders` logs "Unsubscribe infra unavailable — sending without opt-out check" and still sends (`functions/src/reminders.ts:77`).

Email addresses for a list come from **Members > Users > Export Emails**. That export has no confirm and no audit row.

### 5.11 Other requests

| Request | Answer |
|---|---|
| A cancelled pool still shows | Read the pool: `status: CANCELED`, `cancelledAt` and a `POOL_CANCELED` audit row mean `cancelPool` worked. Then it is the frontend (`getPoolTabStatus`, fixed by #688). An open tab keeps the old bundle. |
| Member shows as "New User" or an old name | Check `users/{uid}.name` against `members/{uid}.userName`. Since #690 a profile save propagates. For an old member: change the name, wait until the member document shows it, then change it back. The member does this, or the owner does with the member's yes. |
| Delete entry is greyed out | By design. `deleteNFLEntry` refuses after any week is scored, on a paid entry, or with no picks. `adminDeleteEntry` covers bracket pools only. Removing a scored NFL entry is a plan-gated change. |
| Logo does not show | A Google Drive `/view` link is a web page, not an image. Give the commissioner a direct image address: `https://lh3.googleusercontent.com/d/<fileId>=w800`. |
| AI Commissioner fails for everyone | Read the reason code on the request. The provider is Claude (secret `CLAUDE_API_KEY`). `BILLING_ERROR`, `AUTHENTICATION_ERROR`, `RATE_LIMIT_ERROR`, `OVERLOADED_ERROR`, or `NO_API_KEY` (the secret is unset). |

Report format to the owner: what the member sees and the cause in one sentence; the documents and fields read (no personal data); the data fix (dry-run output, the exact command, the verify step); the code fix if any; what to tell the member.

Sources: `.claude/skills/mmp-pool-admin/SKILL.md`; `.claude/skills/mmp-debugging-playbook/SKILL.md`; `.claude/skills/mmp-pools-domain-reference/SKILL.md`; `.claude/skills/mmp-diagnostics-and-tooling/SKILL.md`; `.claude/skills/mmp-config-and-flags/SKILL.md`; `HANDOFF.md`; `CONTEXT.md`; `docs/runbooks/listmonk-email.md`; `src/components/admin/SuperAdminBillingPanel.tsx`; `src/components/SuperAdmin.tsx`; `functions/src/adminBillingOps.ts`; `functions/src/billing.ts`; `functions/src/stripe.ts`; `functions/src/poolExceptions.ts`; `functions/src/nflPools.ts`; `functions/src/emailPrefsPage.ts`; `functions/src/reminders.ts`; `functions/src/coCommissioners.ts`.

---

## 6. Scoring and rules reference, in brief

The domain skill (`mmp-pools-domain-reference`) was written 2026-07-06 and its Squares section was rewritten 2026-11-10. Line numbers in it have moved. When a rule matters, read the source file named here.

### 6.1 Bracket (NCAA and conference)

- Math: `functions/src/bracketScoring.ts` (server, the truth) and `src/components/BracketPoolDashboard/bracketScoring.ts` (client mirror; the two must match). Payout rule: `functions/src/lib/bracketPayouts.ts`. Tie splits: `shared/prizeSplit.ts`.
- **Score.** For each pick whose game is FINAL and whose winner equals the pick, add the round's points.

  | System | R1 | R2 | R3 | R4 | R5 | R6 |
  |---|---|---|---|---|---|---|
  | CLASSIC and ESPN (identical) | 10 | 20 | 40 | 80 | 160 | 320 |
  | FIBONACCI | 10 | 20 | 30 | 50 | 80 | 130 |
  | CUSTOM | `settings.customScoring[]` | | | | | |

  The pool-edit dropdown labels ("1-2-4-8-16-32", "2-3-5-8-13-21") are display text. Do not change the engine to match them.
- **Upset bonus** (`settings.upsetBonus`): when the pick is correct and the winner's seed number is higher than the loser's, bonus = (winner seed − loser seed) × multiplier. There is no minimum gap.
- **Max possible score**: the current score plus the points of every pending pick whose team is still alive. It is an upper bound. It is never below the score.
- **Ranking and ties**: score, then max score, then the championship tiebreaker once the final is FINAL. Default is closest absolute to the real combined total. With `settings.tieBreakers.closestUnder`, an at-or-under guess beats any over; if both went over, closest absolute applies. Entries still tied share a rank.
- **Lock**: the pool's `lockAt`. `autoLockPools` locks a due bracket pool.
- **Payout** (`finalizeTournamentPayouts`, Super Admin, no screen): only PAID entries fund the pot and only PAID entries win. Pot = paid entries × entry fee, less charity. Whole dollars. Tied paid entries share the places they cover. It refuses an unfinished tournament. A saved winner is replaced only through `correctBracketAwards` (preview, then apply with a reason).
- First Four games are round 0 and never award points.

### 6.2 NFL Pick'em

- Math: `functions/src/nflScoringEngine.ts` (`scorePickemEntry`, `validateConfidenceValues`). Orchestration: `functions/src/nflPools.ts`. Lock helpers: `functions/src/lib/effectiveLock.ts`.
- **Standard**: a correct pick is +1. A tie game is incorrect. A cancelled game is 0.
- **Confidence**: a correct pick adds its confidence value. With N games in the week the values must be unique whole numbers from 17 − N to 16, and every game must have one. On a cancelled game the points are lost.
- **Lock**: each game locks at kickoff minus the lock buffer (5 minutes by default). In weekly-lock mode the whole week locks at the first game's lock. A commissioner can extend a week with `extendWeekDeadline`. Since the per-game confidence work, a confidence pool's Lock Mode setting is honoured once the pool is stamped `lockRuleVersion = 2`.
- **Weekly tiebreaker**: the Monday total-points guess, `weeklyTiebreakers[week]`.
- **Reveal**: a pick shows to other members at the instant the picker's own deadline passed (`getPoolPicks`, server-side).
- **Prizes**: Weekly Prize and Season Prize are published by the scorer as whole-dollar estimates, with ties splitting the covered places. The commissioner turns each into a Payout Record. Every entry counts toward an NFL pot (not only paid ones). Season ties in Pick'em break on most correct picks.

### 6.3 NFL Survivor

- Math: `functions/src/nflScoringEngine.ts` (`evaluateSurvivorWeek`, `updateSurvivorStatus`, `checkAutoSurviveExemption`).
- **Strike**: the picked team loses or ties. In pick-losers mode: the picked team wins or ties. No pick: an auto-strike when the week is scored. A cancelled or missing game: survive.
- **Elimination**: `strikesUsed >= maxStrikes + 1`. `maxStrikes: 0` is sudden death.
- A team may be picked once per season. Auto-survive: when every team playing this week is already used, the entry survives with no pick.
- **Rebuy** (`executeSurvivorRebuy`): only an eliminated entry, only up to `rebuyDeadlineWeek`, only while `rebuysUsed < maxRebuys`. Strikes reset to 0; used teams stay used. A rebuy due is recorded; the money is person to person.
- **Lock**: Survivor hard-locks the whole week at the first kickoff.
- **Settlement (split pot)**: the `settlePool` callable (owner, manager or Super Admin; never a Co-Commissioner), only with the winners equal to the exact ALIVE set. The recorded pot is entry fees only.

### 6.4 NFL Margin

- Math: `functions/src/nflScoringEngine.ts` (`scoreMarginWeek`, `sortMarginLeaderboard`); the −14 penalty is applied in `functions/src/nflPools.ts`.
- **Score**: the signed margin of victory of the one picked team, overtime included. A cancelled game is 0. No pick is −14.
- One team per week; each team once per season.
- **Tiebreak cascade**, in order: season total (higher), negative burden (lower), positive weeks (higher), best week (higher), then a fixed compare of owner ids.

### 6.5 Playoff Challenge (`NFL_PLAYOFFS`)

- Math: `functions/src/playoffPools.ts`.
- A player ranks each playoff team with a whole number. **Score** = for every round, for every team that won in that round, the team's rank × the round multiplier.
- Multipliers come from `pool.settings.scoring.roundMultipliers`. Three defaults exist: the server fallback 10/12/15/20, the create wizard 1/2/3/4 (what new pools get), and the dashboard display fallback 1/2/4/8. Read the pool document.
- **Tiebreaker**: the Super Bowl total-points guess; the closest guess wins.
- **Lock**: picks are private until the lock. The commissioner's Lock is final.
- Known limit: playoff entries have been stored as a map on the pool document; the skill records a 1 MB document risk near 500 entries, and HANDOFF records a 500-entry cap.

### 6.6 Squares

- Math: `shared/squaresPayouts.ts` (pure; the server records winners with it and the page displays with it). Write plan: `shared/squaresWinnerPlan.ts`. Claims: `shared/squaresClaim.ts`. Score sync: `functions/src/scoreUpdates.ts`. Lock and number draw: `functions/src/poolParams.ts` (`lockPool`) and `functions/src/autoLock.ts`.
- **Grid**: 100 squares. **Axis numbers** are drawn on the server, at lock time, once (Fisher-Yates over `crypto.randomInt`), with a `DIGITS_GENERATED` audit event and a SHA-256 hash. Reopening a grid before kickoff (`unlockSquaresPool`) discards them.
- **Winner**: the home score's last digit on the home axis gives the column; the away score's last digit on the away axis gives the row.
- **Periods**: `q1`, `half`, `q3`, `final`, with percentages that total 100.
- **Pot**: sold squares × cost per square, less the charity share. Percentages apply after charity.
- **Reverse winners**: the winning square and the digit-swapped square each take half; one square holding both takes all.
- **Unsold**: with rollover on, the prize moves to the next period; an unsold final goes to the last winner or to a one-time server draw. With rollover off it is recorded `Unsold`.
- **Every Score Pays** needs a linked game and cannot be rebuilt from quarter-end scores.
- Winner records follow the scores: every score pass writes only the differences. "Paid" on a winner record means the prize was handed over; it is not the same as a square being paid for.
- A pool created before 2026-11-10 keeps its records as written.
- **Game link**: once a grid has played a game, linking a different game is refused.

### 6.7 Props / Side Hustle

- Math: `functions/src/propBets.ts` (`gradeProp`). AI suggestions: `functions/src/propGradeSuggest.ts`.
- A player buys a card and answers multiple-choice questions. **Score** = the sum of `question.points` (1 if unset) for each matching answer. Grading one question rescored every card; re-grading is safe.
- "Suggest answers with AI" reads the ESPN game summary and asks Claude. Nothing is graded without the commissioner's click on Accept.
- Rules since the 2026-12 work: sign-in is required to buy a card; before the lock a player sees only their own cards; questions are frozen for the commissioner after the first card. Reminders are not sent for a PROPS pool.

### 6.8 Money, across all types

Entry fees and prizes move person to person. The platform records amounts, Paid Status (set only by a commissioner or a Super Admin, on the Member Record) and Payout Records. It never holds the money. "Revenue" on a commissioner surface is wrong wording; the words are Dues Collected and Dues Expected.

Sources: `.claude/skills/mmp-pools-domain-reference/SKILL.md`; `CONTEXT.md`; `HANDOFF.md`; `.claude/skills/mmp-debugging-playbook/SKILL.md`.

---

## 7. Known open limits and standing warnings

### 7.1 Standing warnings (HANDOFF: "never archive these")

1. **Do not set `VITE_RECAPTCHA_SITE_KEY` in the Coolify build environment.** Setting it on 2026-07-30 was followed by production showing a permanent spinner from two machines on two networks. The rollback was deleting the variable and rebuilding. The cause is not known. Every production bundle logs "App Check is NOT active"; that warning is the correct, safe state. App Check is enforced nowhere.
2. **Any review requirement on `main` must keep "Repository admin" in the ruleset's bypass list.** Every pull request is authored by one account, and GitHub does not let an author approve their own pull request. An empty bypass list deadlocked the repo on 2026-08-25 (#585) and 2026-09-01 (#655). Verify (this command is bash syntax as recorded):

   ```
   gh api repos/kstruck/MMPoolsV3/rulesets/11714546 --jq '.bypass_actors'
   ```

   An empty array means the deadlock is back. The restore command is in `HANDOFF.md`, "Standing warnings".
3. **Never run `git reset --hard` or `git clean` in `D:\march-melee-pools`.** That is the main checkout, and other sessions leave uncommitted work in it.
4. **The Firebase Auth backup has never been restored.** `authBackupJob` has been armed since 2026-11-25. No restore drill has been run. Whether the password hash parameters were captured is UNVERIFIED; without them a restore brings accounts back with no working password. Do not read "armed" as "recoverable".
5. **`claimMySquares`**: fixed in code by #758; the pool document now carries only a hash of a guest's key. Every key minted before the fix is ignored.
6. **Confidence-mode proxy picks are refused on the client** (5.3). Still open.
7. **`onPoolLocked` double-counts global money totals on a duplicate trigger delivery.** Known, unfixed. It corrects only when someone runs Recalculate Global Stats.

### 7.2 Deploy facts a Super Admin must hold

1. Step zero before every deploy:

   ```
   git -C D:\march-melee-pools pull --ff-only origin main
   ```

   `firebase deploy` builds from local files. A stale checkout reports `Deploy complete!` and ships the old code. This has silently shipped nothing twice.
2. Run `npm --prefix functions ci` first (`ci`, not `install`).
3. Deploy functions by name until Google raises the CPU quota. A full `--only functions` deploy starts about 209 services at once and failed 18 of 209 on 2026-12-25. The quota request (200,000 to 400,000) was filed 2026-12-27 and is not approved as far as `HANDOFF.md` knows.

   ```
   npx firebase deploy --only functions:<name>,functions:<name> --project gridiron-gamble-uzuqo
   ```

   "The functions the change touches" means every function that runs the changed code. A function that fails keeps its old code and keeps running.
4. Functions before rules. A pull request's own body sets the place of the `www` rebuild; the order differs per change.
5. Verify a new function by name:

   ```
   npx firebase functions:list | Select-String "<newCallableName>"
   ```

6. The frontend deploys only by a manual trigger in Coolify.

### 7.3 Open limits in the admin area

- Most kill switches have no screen (4.4). They need the Firebase console.
- The settings switches write `system/config` straight from the browser.
- **Export Emails** has no confirm and no audit row.
- **Recalculate Stats** exists on both Members and Operations; the Members copy has no typed `RUN`.
- The Loyalty "promo campaign creator" is a mock.
- The Playoffs "Reset Default Teams" button fills a 2024-25 field.
- "Enable Bracket Pools" is a dead switch.
- Bracket prize award and award correction have no screen.
- There is no add-member-after-lock operation and no ownership transfer.
- Deleting a pool leaves `playoffPicks` and `propCards` documents.
- Test Suite scenario runs create real pools in production and do not clean up.
- `backfillPools` double-counts historical stats on a re-run.
- Global `fixPoolScores` can leave Every-Score-Pays pools zeroed if ESPN fails mid-run.
- The NFL schedule import removes only games that ESPN no longer returns, in the weeks you import (section 3.2). The older "deletes the season" warning is stale.
- Recorded as weak guards on legacy callables (2026-07-06, not re-measured): `updateTournamentData` and the two conference re-init callables checked the document role only; `syncAllUsers` checked sign-in only.
- Stripe TEST secret rotation was recorded as pending on 2026-07-06 (commented lines in `functions/.env`). Current state NOT RECORDED IN THE REPO files read for this part.

### 7.4 Parked work and dates to remember

| Item | State |
|---|---|
| PR #856, cost controls phase 1 | OPEN and parked until after the Super Bowl. Not ready to merge: 10 codex rounds, none clean. It changes every paid AI call and every SMS send. |
| Removal of one-off functions | After the Super Bowl. 37 of 208 functions look one-off; their callers are not checked and some are in use. |
| Squares promo | Ends 2027-01-31 by hand (3.6) |
| Playoff field | Replace last year's 14 teams when the regular season ends (3.3) |
| Bracket creation | Check `poolTypeFlags.BRACKET` before March (3.5) |
| Email colours | #900 is deployed (2026-12-18). No rendered email was viewed, so its colours are unconfirmed in an email. |
| Two 2026-09-10 follow-ups | Not known to be owed or done: an indexes deploy, and the Backfill Confidence Lock Mode operation with one pool set to Per-Game |
| #888 optional console steps | Done (Kevin's report in chat on 2026-12-31): web key restriction, `call_quotas` TTL. Open: the seven-day CSP review (not before 2027-01-04) |
| AI grading help | No real production run is confirmed; cost per run is not measured |

### 7.5 Do NOT re-do (HANDOFF)

- The plans are locked and adversarially reviewed. Do not re-grill them.
- Do not author Phase-4 edge fixtures without the owner verifying the expectations.
- Do not arm `nflFinalize.dryRun: false` without dry-run reports.
- The `sim-` rules backdoors stay until Phase 5 (supervised). Note: the admin skill records that the `sim-` pool-create branch was deleted from `firestore.rules` on 2026-07-12; the two statements disagree. Read `firestore.rules` before you act on either.
- Three pull requests are closed unmerged and must not be reopened: #841, #843, #848.

Sources: `HANDOFF.md`; `AGENTS.md`; `.claude/skills/mmp-superadmin-surface/SKILL.md`; `.claude/skills/mmp-config-and-flags/SKILL.md`; `.claude/skills/mmp-deploy-and-operate/SKILL.md`; `.claude/skills/mmp-diagnostics-and-tooling/SKILL.md`; `src/components/SuperAdmin.tsx`; `src/components/admin/MembersTab.tsx`; `src/help/content/super-admin.ts`.
