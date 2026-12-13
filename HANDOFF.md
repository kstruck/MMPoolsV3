# HANDOFF — Session entry point

> ## 🟢 2026-12-13 — **THE MELEE KIT REDESIGN IS LIVE ON `www`. FRONTEND ONLY.**
>
> Kevin approved a full visual redesign ("Melee Kit") and merged and deployed
> it on 2026-12-13. ACP board tasks #88–#92, #115, #118.
>
> | PR | What | State |
> |---|---|---|
> | #860 | The redesign across every page: tokens, fonts, Captain logo, new homepage, signed-in screens | merged `8f8cb99e`, `www` redeployed |
> | #861 | Theme switch on the header bar on every page; the homepage follows light and dark | merged `01d9ff88`, `www` redeployed |
> | cleanup PR (branch `claude/melee-kit-cleanup`) | Deletes 8 old-logo files, replaces the indigo default swatch, adds this box | **NOT merged, NOT deployed** when this was written |
>
> **Deploy evidence.** After #860: the live page served
> `assets/index-Iz8rP99N.js`; the live bundle named `captain.svg` and no
> `mmp-logo-mark`; `og-image.png`, `email-logo.png`, `brand/captain.svg` and
> `favicon.svg` on `www` were byte-identical to `main` (SHA-256). After #861:
> Kevin reported in chat that the redeploy was complete and that the theme
> switch shows and the pages render. Nobody re-measured `www` after #861.
> No functions deploy and no rules deploy was needed for either PR:
> nothing under `functions/` and no `firestore.rules` line changed.
>
> **What it is.**
> - **Palette:** cream `#faf5e9`, ink `#191915`, orange `#ff510e`. A label on
>   orange is INK, never white. Headings Anton, body DM Sans.
> - **How it is wired:** `tailwind.config.js` remaps the old names, so
>   `navy-*` is the ink scale, `gold-*` and `indigo-*` are the orange accent,
>   and `slate-*` is a warm charcoal scale. Surfaces use CSS variables from
>   `src/index.css`: `bg-page`, `bg-surface`, `bg-card`, `bg-cream`,
>   `border-line`, `text-muted`, `text-faint`, `text-[color:var(--text)]`.
> - **Logo:** the Captain mark, `public/brand/captain.svg`, named once as
>   `LOGO_MARK_SRC` in `src/components/Logo.tsx`. Kevin's first message said
>   "Shield"; the design kit then replaced Shield with Captain as final.
> - **Share card and email logo:** `public/og-image.png` (1200x630) and
>   `public/email-logo.png` (589x150) are drawn by
>   `scripts/generate-brand-images.mjs`. Same paths as before, so email
>   templates needed no change.
> - **Homepage:** rebuilt to the kit's reference, with the shared site
>   `Header`. A Free Squares band shows under the hero only when
>   `SQUARES_FREE_PROMO` is on, squares creation is open and the live price
>   is $0.
>
> **Three traps this redesign found. Each one cost a fix.**
> - **An opacity on a CSS-variable colour makes NO class.** `border-line/50`
>   and `bg-card/95` compile to nothing in Tailwind 3, so the border falls
>   back to light grey and glares in dark mode. Write `border-line`.
> - **An ink fill disappears in dark mode.** `bg-navy-900` on a charcoal card
>   cannot be seen. A selected chip or ink button needs
>   `dark:bg-[#f6f0e2] dark:text-[#191915]`.
> - **Do not pin one page to one theme.** #860 pinned `/` to cream in both
>   themes (`.mk-paper`). Kevin reported it on the live site the same day;
>   #861 removed it. The hero art is drawn on cream and uses `multiply` in
>   light mode; over charcoal `multiply` turns it black, so dark mode shows it
>   unblended (`.dark .mk-hero-art` in `src/index.css`).
>
> **Review.** #860: 5 codex rounds on `gpt-5.6-terra`, one finding (fixed),
> rounds 4 and 5 clean; CI 10 of 10 checks passed. #861: 1 codex round, clean;
> CI 10 of 10 passed. **No second reviewer saw either PR.** `Greptile
> Security` returned `neutral` ("used all free review credits this billing
> period") and `Greptile Review` never appeared. Kevin chose to merge without
> it and used `--admin`, because branch protection asks for a review.
>
> **STILL OPEN.**
> - **Email templates still use indigo `#4f46e5`** for buttons, headings and
>   quote bars: `functions/src/emailStyles.ts`, `announcements.ts`,
>   `invites.ts`, `nflPickConfirmation.ts`, `playoffPools.ts`,
>   `userManagement.ts`, `shared/emailPromo.ts`, and
>   `src/services/emailService.ts`. Tests pin the hex. Changing it needs a
>   functions deploy, so it was left for its own PR.
> - **`public/mmp-logo-full.png` (1.3 MB, the old crest) is kept ON PURPOSE.**
>   The Thanksgiving reminder email, already sent
>   (`thanksgiving-squares-final-reminder.html`), loads it from
>   `https://www.marchmeleepools.com/mmp-logo-full.png`. Deleting it breaks the
>   picture in inboxes. A test in `tests/imagePerfBudget.test.ts` holds it.
> - **Not checked by anyone:** widths other than 375 and 1366; 200% zoom;
>   reduced motion; a contrast audit; the signed-in header by eye after #861
>   (tests and the 12 Playwright flows cover it).
> - **Screens seen only with empty emulator pools:** the bracket builder,
>   live-scoring states, and anything that needs real game data.
> - **`/payment-success` and the `/dev/*` routes render no header**, so they
>   have no theme switch. They follow the saved theme.
> - **Captain or Shield** is Kevin's call. To swap: replace
>   `public/brand/captain.svg` and the `captain-*.png` icons, then run
>   `node scripts/generate-brand-images.mjs`.
> - **Two tests fail on the Windows box only:**
>   `tests/site-environment-invariants.test.ts` (2 cases) stops with `sed:
>   cannot rename ... Invalid cross-device link`. The same tests passed on
>   Linux in CI for #860 and #861. Not compared against `main` on Windows.
> - **Other old PNGs stay in `public/`** (`hero-ui.png`, `nfl-pools-hero.png`,
>   `feature-*.png`, the `*_badge_dark.png` files). They are not logos; the
>   delete decision for those is still Kevin's.
> - **A browser console error on every page, not from this work:** the site's
>   Content Security Policy blocks Cloudflare's
>   `static.cloudflareinsights.com/beacon.min.js`. Either allow it in the
>   policy or turn Web Analytics off in Cloudflare.
>
> **Gotchas for the next session on this box.**
> - `npx playwright test` needs the emulators up FIRST, or global setup dies
>   with "Functions emulator never became ready":
>   `npx firebase emulators:start --only auth,functions,firestore --project
>   demo-mmp`.
> - Do not run `codex exec review` while Playwright runs. The Vite dev server
>   died with `EBUSY` on a watched file when both ran together.
> - Another session's emulator can hold port 8080. Check who owns a process
>   before stopping it.

> ## 🟡 2026-12-09 — **COST CONTROLS PHASE 1 IS REBUILT FOR CLAUDE. IT OWES A FUNCTIONS DEPLOY, A RULES DEPLOY AND TWO TTL POLICIES.**
>
> Phase 1 of `docs/plans/PLAN-COST-CONTROLS.md` writes one usage event for
> every paid-provider call: each Claude call (tokens, model, cost, pool,
> caller) and each Courier SMS. ACP board task #86. It was built in #518 and
> re-cut in #820; neither merged. #820 tracked `functions/src/gemini.ts`, and
> #842 deleted that file on 2026-12-06. Kevin, 2026-12-09: "1, rebuild now".
>
> **What is new against #820:** the instrumentation is in `claude.ts`; the
> price catalog holds Claude Haiku 5.5 (both rate cards, read from the public
> price page on 2026-12-09); `suggestPropGrades` is covered (feature
> `ai.propGrade`), which #820 did not know about; a refusal and a cut-off
> answer are each one billed event.
>
> 🛑 **OWED ONCE IT MERGES, in this order.** Nothing is measured until the
> first two are done.
>
> 1. Functions deploy. Every AI function and every SMS sender changes.
> 2. Rules deploy. `provider_usage_events` and `provider_usage_daily` become
>    readable by SUPER_ADMIN. With no rule they are closed to every client,
>    so the order is safe either way.
> 3. **Two TTL policies, and `firebase deploy` creates neither.**
>    `lib/usageEvents.ts` stamps `expiresAt` on both collections (decision
>    D3: 90 days on raw events, 24 months on daily aggregates). TTL is
>    GCP-level configuration: until each policy exists its field does nothing
>    and that collection grows without limit. `npm run deploy:ttl` is the two
>    `gcloud` calls. Kevin's PC has no `gcloud`, so the path for him is the
>    Google Cloud console (not the Firebase console): Firestore, then
>    "Time-to-live (TTL)", then "Create policy", once for collection group
>    `provider_usage_events` and once for `provider_usage_daily`, timestamp
>    field `expiresAt` both times. The menu names are from memory of that
>    console, NOT checked on 2026-12-09.
>
> ⚠️ **Nothing in the repo can verify step 3.** A check needs the Firestore
> Admin API, which is another API surface from the firebase-admin client.
> Deferred to Phase 2 / the Phase 6 dashboard, on scope.
>
> ⚠️ **The AI bill is Anthropic's now, not GCP's.** The $100 GCP budget in the
> plan no longer covers AI spend. A spend limit on the Console account that
> owns `CLAUDE_API_KEY` is the provider-side cap, and it is Kevin's to set.
>
> ⚠️ **CARRIED OVER UNVERIFIED since August:** whether Phase 0.5's
> `ai_requests.createdAt` index override was ever deployed. The tell is a
> `9 FAILED_PRECONDITION` on `adminHealth`'s AI-volume count. Unknown, not
> owed and not done.

> ## 🟢 2026-12-08 — **AI GRADING HELP FOR SIDE HUSTLE IS LIVE. THE AI COMMISSIONER ASKS CLAUDE.**
>
> Kevin merged #842 and #847 and deployed both on 2026-12-08. ACP board task
> #71.
>
> | PR | What | State |
> |---|---|---|
> | #842 | The AI Commissioner asks Claude Haiku 5.5; the Gemini code is gone | merged `be471fa6`, deployed |
> | #847 | Side Hustle: Claude suggests a grade per question, the commissioner accepts each one | merged `58282add`, deployed |
> | #850 | Removes the unused `@google/generative-ai` package from `functions/`; a test keeps Gemini SDKs out | merged `ce71b506`, **NOT deployed** (no runtime change; it ships with the next functions deploy) |
>
> #845 is the same work as #847. GitHub closed it when #842 merged and its
> base branch was deleted; #847 is the same commits on `main`.
>
> **Deployed, as Kevin reported in chat** (he pasted the end of the output;
> the command handed to him named these eight)**:** `npx firebase deploy` of
> `onAIRequest`, `onWinnerUpdate`, `onWeeklyRecapCreated`,
> `generateTestScenario`, `validateTestResults`, `generateTestReport`,
> `suggestPropGrades` and `gradeProp` ended in `Deploy complete!`;
> `functions:list` shows `suggestPropGrades` (v2, callable, us-central1);
> the Coolify `www` redeploy is done and the "AI grading help" box shows on
> the Grading tab. No rules or index deploy was needed: `firestore.rules` is
> not changed.
>
> **What it is:** on a Side Hustle pool's Grading tab the commissioner picks
> the finished game and presses "Suggest answers with AI". The callable
> `suggestPropGrades` reads the ESPN game summary and asks Claude; each
> suggestion has an Accept button. Nothing is graded without a click.
> `gradeProp` takes an optional `expect: { fingerprint, gameId, linked }`; a
> call without it behaves as before. Plan, review log and sweep:
> `docs/plans/PLAN-PROPS-AI-GRADE-SUGGEST*.md`.
>
> **Limits:** 5 runs per pool, 20 runs per caller per day, 100 runs per day
> site-wide. **Off switch:** set `system/config.propGradeSuggest.enabled` to
> `false` in Firestore.
>
> **Secret:** `CLAUDE_API_KEY` (Firebase secret, set by Kevin; key name
> `mmp-ai-commissioner` in the Claude Console). It is NOT `MMP_AGENT_API_KEY`
> (the review agent) and never `ANTHROPIC_API_KEY`.
>
> **Review:** plan, 5 codex rounds. Code, 10 codex rounds on the PR (19
> findings, all fixed with tests, no clean round), then an 11th round on
> 2026-12-08 over the two commits the PR named as not re-reviewed: **clean, no
> findings**. That round was past the 10-round cap, at Kevin's request. codex
> could not run tests in its sandbox (`EPERM` on spawn); CI on #847 was green.
>
> **NOT YET MEASURED:**
> - **No real run is confirmed.** Nobody has reported a press of "Suggest
>   answers with AI" on a locked pool with a final game. The first press is the
>   first real Claude call and the first real ESPN summary read for this
>   feature.
> - **Cost per run.** The limits bound the count of runs, not the dollars.
>   Read `https://platform.claude.com/settings/billing` after the first run.
> - Plan risks R1 and R6–R9, and the carried rules finding in plan §7, stay
>   open as written there.
>
> **Three parallel PRs from ACP board agents are CLOSED, unmerged (Kevin,
> 2026-12-09; state measured with `gh pr view`).** Do not reopen them:
> - #841 (ACP #65): a Gemini model-picker fix. `gemini.ts` is gone on `main`;
>   the "say why a request failed" part is on `main` from #842.
> - #843 (ACP #70): a copy of #842. Its one part that `main` did not have, the
>   unused Google package, went in as #850.
> - #848 (ACP #71): a second build of AI grading help. `main` has #847.
>
> **A choice #848 raised that is NOT made:** #848 had the create wizard save
> the picked game (`gameId`, `league`) on a stand-alone Props pool. That
> reverses Kevin's 2026-12-04 choice, so it was not done. On `main` the
> commissioner picks the game on the Grading tab.

> ## 🟡 2026-12-03 — **PLAYOFF CHALLENGE AND SIDE HUSTLE: SEVEN PRs ARE OPEN. NOTHING IS MERGED OR DEPLOYED.**
>
> Kevin asked for both pool types to be made ready to sell (Side Hustle as an
> add-on AND as a stand-alone pool). All of the work is in open PRs. Plans,
> sweeps and review logs: `docs/plans/PLAN-PLAYOFF-CHALLENGE-READY*.md` and
> `docs/plans/PLAN-SIDE-HUSTLE-READY*.md`. ACP board tasks #43, #44, #45, #46,
> #49.
>
> | Order | PR | What |
> |---|---|---|
> | 1 | #834 | Test only: `squaresMoney.emulator.test.ts` used a fixed kickoff date, so from 2026-12-03 seven of its tests fail on every branch and CI's `emulator-tests` is red everywhere until this is on `main` |
> | 2 | #828 | Playoff Challenge, server: season boundary, lock time, server-owned entries and results |
> | 3 | #829 | Playoff Challenge, client: page, wizard, copy. Adds `PLAYOFF_CREATION_OPEN` (`false`) |
> | 4 | #831 | Side Hustle, server: private cards before lock, question ids, lock time, new callables, repair |
> | 5 | #833 | Side Hustle, client: seed form (2 to 10 answers), tiebreaker, payouts, Players panel, repair panel |
> | 6 | #835 | Playoff Challenge: picks are private until they close (`pools/{id}/playoffPicks/{entryId}`, revealed at lock) |
> | last | #832 (draft) | One line: `PLAYOFF_CREATION_OPEN = true`. Opens Playoff Challenge creation to commissioners |
>
> #828 to #835 are a STACK: each is based on the one above it. Merge in the
> order of the table, squash, `--admin`. After each merge the next PR's base
> becomes `main`; if GitHub says it is BEHIND, `gh pr update-branch <N>`.
>
> **After the merges, in this order:** `git -C D:\march-melee-pools pull
> --ff-only origin main`; `npm --prefix functions ci`; deploy functions;
> rebuild `www` in Coolify; THEN deploy rules. The rebuild goes BETWEEN the
> two (`mmp-deploy-and-operate` §1a): the new rules take away a read the old
> bundle makes (every Side Hustle card before the lock), so rules before the
> rebuild would show players on the old bundle no cards. The PR bodies say
> "functions, then rules, then rebuild at once"; this order is the better
> one. The cost of it: until the rules land, the new bundle cannot read a
> player's own playoff picks, and no player has an open playoff pool yet.
> No index change. New
> callables to verify by name: `managePropCard`, `setPropTiebreakerResult`,
> `repairPropsPool`, `repairPropsPools`.
>
> **Then, in Super Admin:** (1) save the Playoff Challenge Configuration once
> with all 14 teams, so `config/playoffs` gets this season; (2) run the Side
> Hustle repair panel, "Dry run" first, then "Apply" (until then an older
> Side Hustle pool with cards has no question freeze).
>
> **DO NOT merge #832 before** the deploy, the `www` rebuild, the saved
> configuration and one test pool that Kevin has looked at. Creation is closed
> until then; a super admin can still create a pool to test.
>
> **Not verified by anyone yet:** nothing was checked in a browser (the
> worktree has no Firebase web config), and live production state was not read
> (`system/config.poolTypeFlags.NFL_PLAYOFFS`, `config/playoffs`, the deployed
> rules).
>
> **Behaviour changes Kevin has not seen in the app yet:** a guest can no
> longer buy a Side Hustle card (sign-in required); before the lock a player
> sees only their own cards and their own playoff picks; a commissioner sees no
> playoff picks before the lock; a commissioner's Lock on a Playoff Challenge
> pool is final (picks are shown to everyone and it cannot be unlocked); a
> Playoff Challenge pool holds 500 entries at most; Side Hustle questions are
> frozen for the commissioner after the first card.
>
> **Open, named in the PR bodies:** no game link field in the Side Hustle
> create wizard; reminders are not sent for a PROPS pool; the Side Hustle Lock
> button reloads the page; deleting a pool does not delete its `playoffPicks`
> or `propCards` documents; `tests/e2e` has no playoff picks flow.
>
> **codex:** from 2026-12-03 the Windows box is logged in with an API key and
> reviews run on `-m gpt-6.2-sol` (CLAUDE.md §2c). Rounds are API-billed.
> **qodo is cancelled** (Kevin, 2026-12-02): §2b and the qodo parts of §2c in
> CLAUDE.md are stale and still owe a docs PR.

> ## 🟡 2026-11-24 — **LOOP 2 (STALE-PR PRUNER) IS BUILT AND APPROVED. IT IS NOT RUNNING YET.**
>
> `scripts/agent/run-loop.mjs` runs it through the Claude Agent SDK on a
> nightly GitHub Actions timer (`.github/workflows/loop-pr-pruner.yml`), paid by
> the Claude plan's API credit. The charter is `docs/plans/PLAN-LOOPS.md`.
>
> **It does nothing until Kevin does two things:** add the repository secret
> `MMP_AGENT_API_KEY`, and set the repository variable `MMP_LOOP_PR_PRUNER` to
> `on`. Before the first scheduled run: one manual dry run, with a read of the
> Console billing page before and after. That a run inside GitHub Actions
> spends the promotional credit is **not yet measured**.
>
> Rows of GitHub Actions runs, scheduled and manual, are comments on
> kstruck/MMPoolsV3#806, not lines in `LOOP-LOG.tsv`. The older box below that says "loops 2–5 stay parked" is
> superseded for loop 2 only; loops 3–5 are still parked. Loop 1 is ACTIVE and
> has logged no run.
>
> **2026-11-25:** loop 2 is switched on. Each part of that was read from
> GitHub on that day, not assumed: the secret `MMP_AGENT_API_KEY` exists (Kevin's
> `gh secret list` output, pasted in chat); the variable `MMP_LOOP_PR_PRUNER`
> is `on` (`gh variable list`, set 05:05 UTC); one manual dry run finished
> `success` with a `CLEAN` row (run `45550884517`, row on #806). **No scheduled
> run had happened when this was written**, so "it runs every night" is still
> unproven. Re-measure with
> `gh run list --workflow loop-pr-pruner.yml --repo kstruck/MMPoolsV3 --event schedule --limit 3`.
> Loop 1 can now run through the runner, by hand, on the Windows box:
> `node scripts/agent/run-loop.mjs audit-sweep --mode offline` reads the last 30
> days of `admin_audit` read-only and needs no API key. **It has not been run
> against production**: the session that built it had no credential.

> ## 🟢 2026-11-17 — **SQUARES IS REOPENED AND DEPLOYED. EVERY OPEN ITEM IS RULED.**
>
> Target: Thanksgiving, 2026-11-26. Plan, review log and sweeps:
> `docs/plans/PLAN-SQUARES-REOPEN*.md`, `PLAN-SQUARES-SERVER-FIELDS*.md`,
> `PLAN-SQUARES-PRICING.md`.
>
> | PR | What |
> |---|---|
> | #764 | Dependencies: cleared the `security-audit` gate |
> | #765 | The reopen — claim path, money and lock, wizard, reopen (#758–#761, closed unmerged; their content is here) plus server-owned numbers, lock, game link and prize terms (K1, K4, K11). **Squash-merged** (`1dbbd787`) |
> | #762 | K7 — one auto-lock (`2abeead5`) |
> | #763 | Pricing research (K10), docs only (`877d94a4`) |
>
> **Deployed 2026-11-17 by Kevin**, from `877d94a4`, in the plan's order:
> full export first (`gs://mmpools-firestore-exports/pre-squares-deploy-2026-11-17`,
> 253,670 documents, `SUCCESSFUL`), then functions, `www`, rules. The
> functions deploy reported every function "Skipped (No changes detected)" —
> the deployed source already matched `877d94a4`, so they had gone out in an
> earlier deploy (inferred from the skip; when is not recorded). Smoke tests,
> Kevin: "Everything looks good" — a running NFL pool's pages; a squares pool
> created ("seems to be working"). `system/config`, as Kevin read it in the
> Firebase console during the deploy (not queried from here):
> `poolTypeFlags.SQUARES = true`; `squaresWinners` absent (not paused).
>
> **Pricing:** squares tiers are one band, 11–9999 at $0 (free for
> Thanksgiving, K10). The previous squares tiers were deleted in that edit by
> mistake; their values are in the 2026-11-17 export.
>
> **Ruled 2026-11-17** (plan §2, "Ruled 2026-11-17"): S1–S4 kept; K2 squares
> exempt from the free-plan cap (this PR removes the false banner); K5, K6,
> K8, K9 approved as small PRs **after Thanksgiving** (each is in a file the
> running NFL pools share); K12 left. **After Thanksgiving, approved:**
> pricing option B (`PLAN-SQUARES-PRICING.md` §5 item 2) — a plan first, then
> a 10-buyer limit on free squares pools (replacing the K2 exemption) and a
> $9.99 / 3-for-$19.99 price. **Until then** a squares pool launched for 11+
> players is on a trial (`computeLaunchMode`, `functions/src/poolOps.ts`), and
> a bare $0 price cannot activate it (`createCheckoutSession` refuses "No
> valid free-activation reason", `functions/src/stripe.ts`). The nightly
> `enforceBillingStatus` moves an expired trial to grace — emailing the
> commissioner to "complete payment" — and then locks it: 14 + 7 = **21 days
> by the code defaults** (`shared/schemas/billingConfig.ts`); production's
> `settings/billing_config` `trialDays` / `gracePeriodDays` were not read —
> **UNVERIFIED**. Workaround: Super-Admin → billing → Extend Trial
> (`SuperAdminBillingPanel.tsx`, +14 days a click).
> **Fixed by `PLAN-SQUARES-ZERO-PRICE-FREE` once its PR's functions are
> deployed:** a squares pool priced at $0 then launches free at any size, and
> one already created as a $0 trial can be activated free from the pricing
> page (unless its owner already has an active free pool).
>
> **To stop it, fastest first.**
> 1. Winner records look wrong on a live game: set
>    `system/config.squaresWinners.paused = true`. Scores keep syncing; no
>    quarter winner is recorded or changed (D18).
> 2. Stop new squares pools: Super-Admin → Pool Type Availability → SQUARES off.
> 3. Code: the anchor from before all of this is the branch
>    `backup/pre-squares-reopen-2026-11-10`; data, the export above.

> ## 🟢 2026-10-10 — **PLAN-SPLIT-POT-SETTLEMENT IS SHIPPED — ALL THREE PARTS, PLUS THE FOLLOW-UP PRs THROUGH #727. EVERYTHING BELOW IS MERGED.**
>
> When this box was written `origin/main` was at #727. Plan, review log and sweeps:
> `docs/plans/PLAN-SPLIT-POT-SETTLEMENT*.md`.
>
> | PR | What |
> |---|---|
> | #715 | Part A — Survivor split-pot settlement (`settlePool`) + the NFL lifecycle rules authorization fix |
> | #716 | Part C — commissioner setting for Pick Distribution visibility |
> | #717 | Cleared the critical `proxy-addr` + `busboy` / `grpc-js` / `basic-ftp` advisories; dated audit allow-list (`scripts/auditGate.mjs`, `.github/audit-allowlist.json`) |
> | #720 | Settlement email is once-only (`sendEmail` `idempotencyKey`) |
> | #721 | Part B — W-L and Max columns on the Pick'em Current Picks grid |
> | #722 | qodo's post-merge findings on #717 / #720 / #721 |
> | #723 | A finished pool offers no pick reminders (server `POOL_OVER` guard on `sendManualReminder`); "Pool Over" card on the commissioner Overview; banner spacing |
> | #724 | "Pool Over" card wording — promises results only when `finalizedAt` is set; cancelled-pool message |
> | #725 | Docs — the qodo watcher rule in `CLAUDE.md` §2b, lint baseline 1855, this box |
> | #726 | `runReminders`: a finished playoff or bracket pool gets no "it locks soon" notice. Dispatch is one pure function, `reminderChecksFor` |
> | #727 | Pool Home on a finished pool hides the week matchup card and both picks CTAs (`NFLUserBentoDashboard.tsx`) |
>
> **Deploy state.** Kevin reported functions and the frontend deployed after
> #724, then `runReminders` deployed for #726 and the frontend rebuilt in
> Coolify for #727 (chat, 2026-10-10). Measured the same day:
> `npx firebase functions:list` lists `settlePool`, `sendManualReminder` and
> `runReminders`; that listing cannot show WHICH build of a function is
> running, so the #723 and #726 server changes rest on Kevin's report. The
> frontend is measured: the prod bundle name changed across the #727 rebuild
> (`index-DHcywpQo.js` before, `index-Dcqd9W64.js` after) and the page shows
> the change.
>
> **Seen on prod by Kevin, 2026-10-10.** Pool `EJSGHCqc8Q8uv8godJKF` is settled
> ("Brittany Wall won the pool after week 4, $275"). Commissioner → Overview
> shows the "Pool Over" card and no Nudge Email buttons; Members & Payments
> "Remind all unpicked" is disabled; the settled banner spacing is right. After
> #727, Pool Home on that pool shows the banner, no matchup card and no picks
> button, with the survivor card, standings and feed still there (screenshot).
> Kevin also reported the settlement-email check complete. No session has read
> the prod `mail` collection — the auto-mode classifier refused the read. Not
> reported either way: that a LIVE pool still shows the matchup card after
> #727, and that a finished bracket or playoff pool actually stays quiet.
>
> ⚠️ **Three PRs handed over together do not merge together.** #727's first
> merge was refused because its branch fell behind `main` the moment #725 and
> #726 merged, and the Coolify rebuild that followed shipped a bundle without
> it. It was then brought up to date and merged (`980efc94`, 2026-10-11
> 00:33Z, 27 minutes after #726), and the rebuild after THAT is the one the
> deploy-state paragraph above measures. When several PRs are ready at once, re-check `gh pr view <N> --json state`
> for each one after the merges, before any deploy step; fix a refused one
> with `gh pr update-branch <N>` and wait for CI again.
>
> **Open.**
> 1. **The audit allow-list expires 2026-11-09**, and after that date
>    `security-audit` fails on every PR. Entries: `braces` (GHSA-vfj7-8cjw-p6xm,
>    root) and `node-forge` (GHSA-86w9-cpqp-85rv, `functions/`). Re-measured
>    2026-10-10: `npm view braces version` is 3.0.3 and `npm view node-forge
>    version` is 1.4.0, so there is still nothing to upgrade to. Near the date:
>    if a patched release exists, upgrade and delete the entry; if not, renew —
>    the gate rejects a date more than 45 days out, so renewing early buys
>    little.
> 2. **RULED 2026-11-19 (Kevin): squares reminders on a finished pool — leave
>    both checks unchanged.** #726 gated the playoff and bracket checks and
>    deliberately left the two squares checks alone, because each also writes
>    to the pool: `checkLockReminders` AUTO-LOCKS the grid and draws its
>    digits, and `checkPaymentReminders` AUTO-RELEASES unpaid squares.
>    Withholding either on a finished pool would change what is written to a
>    production pool, which takes a `PLAN-*.md` (qodo #1 on #726). Kevin, asked
>    again on 2026-11-19: *"Go with your recommendation on #728 — leave both
>    squares reminder checks unchanged."* The 2026-10-10 reason for the
>    recommendation ("`SQUARES_CREATION_OPEN` is false") no longer holds —
>    squares reopened 2026-11-17 — so the reason on record is now:
>    - `checkLockReminders` acts only `if (!pool.isLocked)`
>      (`functions/src/reminders.ts`). A grid that played out is locked, so on
>      a settled or finalized pool it writes nothing. Its draw is the single
>      `executeAutoLock` path since plan K7.
>    - ⚠️ **One exception, OPEN (codex round 2 on #728, verified in code):
>      a squares pool CANCELED before its lock time.** `cancelPool`
>      (`functions/src/poolExceptions.ts`) writes only `status: "CANCELED"`,
>      `cancelledAt`, `cancelReason` — `isLocked` stays false. `poolIsOver`
>      counts it as over, but `reminderChecksFor` still queues `SQUARES_LOCK`
>      for squares, and `executeAutoLock` (`functions/src/autoLock.ts`) checks
>      `isLocked`, not `status`. So once `lockAt` passes, a cancelled grid is
>      locked and its digits are drawn (with a `DIGITS_GENERATED` audit
>      event). The every-minute `autoLockPools` job in the same file has the
>      same gap, and acts EARLIER: its squares query is
>      `reminders.lock.enabled == true` and `isLocked == false`, with no
>      `status` filter, and it locks a grid once `lockAt - now <=
>      SQUARES_LOCK_LEAD_MS` (30 s, `functions/src/shared/squaresDefaults.ts`)
>      — so the window opens 30 seconds BEFORE `lockAt`, not at it. Not
>      observed on prod; found by reading. Kevin's ruling above
>      was made before this was known. Fixing it changes a production write,
>      so it takes a `PLAN-*.md` — natural home: the plan K6 / K9(a)
>      `reminders.ts` PR after Thanksgiving. Until then, to cancel an unlocked
>      squares pool cleanly, first turn its auto-lock off
>      (`reminders.lock.enabled`) — both lock paths query on it — and do it
>      more than a minute before `lockAt` (the job runs once a minute, with
>      the 30-second lead above).
>    - `checkPaymentReminders`' auto-release is already scheduled for change:
>      plan K6 (`docs/plans/PLAN-SQUARES-REOPEN.md`, approved 2026-11-17) puts
>      it in one `reminders.ts` PR with K9(a) after Thanksgiving, under its own
>      plan. Any finished-pool rule for it belongs in that PR, not a separate
>      one.
>
>    Nothing to do now for settled or finalized pools. The cancelled-pool case
>    above stays open until the K6 / K9(a) plan takes it or Kevin rules it out.
>
> **Known limits.** The Members & Payments roster reminder buttons
> (`NFLManagerView.tsx`) have no render test — the server guard and the
> typecheck cover them. The mail extension's behaviour on a deleted-and-recreated
> `mail` doc (the `delivery.state: 'ERROR'` retry path in `sendEmail`) is
> reasoned, not measured. Rebuy dues are excluded from the recorded pot
> (pre-existing); the settlement records `rebuyDuesExcluded`.
>
> **Deploy from `D:\march-melee-pools` ONLY.** On 2026-10-09 a deploy ran from a
> worktree prompt (`...\worktrees\pick-distribution-visibility`), reported
> `Deploy complete!`, and shipped a branch without #720. Check the prompt and
> `git -C D:\march-melee-pools log --oneline -1` first. `npm --prefix functions
> ci` is an install, not a deploy.

> ## 🟢 2026-09-19 — **LOOP ENGINEERING: CHARTER TRACKED, LINT RATCHET MACHINE-ENFORCED, LOOP 1 ACTIVATED, VERIFIER AGENT ADDED. PR OPEN, NOT MERGED. NO DEPLOY — nothing here ships to Firebase.**
>
> Branch `claude/loop-engineering-review-78dz0d`. From a review of the five
> `mmp-loop-*` skills against a loop-engineering writeup Kevin brought in.
> Kevin: "Go with all recommendations."
>
> **The measured findings, since several contradict what was written down.**
> 1. **The lint baseline in CLAUDE.md §2e was wrong.** It said 1881 warnings;
>    `npm run lint` on `37ac1aa` reports **1855, 0 errors**. §2e's remedy was a
>    manual procedure (detach to `origin/main`, re-run, compare) that nobody ran,
>    which is why it drifted 26 unobserved.
> 2. **`PLAN-LOOPS.md` was never in git.** All five loop skills cite it for build
>    order and activation state; `git log --all` had never seen it. Five loops'
>    approval state lived on one Windows checkout, unreadable to every worktree,
>    subagent and cloud session.
> 3. **No loop had ever run.** `AUDIT-SWEEP-LOG.md`, `E2E-SWEEP-LOG.md` and
>    `PRUNE-LOG.md` are each promised by a skill; none of the three existed.
> 4. **`gh` does not exist in the cloud container**, and the two loops that
>    touch GitHub were written against it. The other three need a host the
>    container also lacks (prod credentials, a JDK). Scheduling was never the
>    blocker — portability was.
> 5. **qodo skips draft PRs**, and cloud sessions are instructed to open drafts.
>    Those two rules cancel: §2b's "qodo is clean" was unsatisfiable for any
>    cloud-opened PR.
> 6. **CI never ran `npm --prefix functions run build`** although §2e lists it,
>    so the emit `firebase deploy` performs was gated by nothing but a deploy.
>
> **What changed.** `docs/plans/PLAN-LOOPS.md` is the tracked charter (ledger of
> all five loops: verifier, runtime host, activation state). `LOOP-LOG.tsv`
> replaces the three never-created logs with one append-only TSV whose verdict
> vocabulary includes `INCONCLUSIVE`, so a loop that could not check has
> somewhere honest to land. `npm run lint:ratchet` pins `--max-warnings 1855`
> and CI's required `lint` job runs it. CI gained the functions deploy build.
> `.claude/agents/verifier.md` is a checker with **no Edit/Write tools** — it
> does hold `Bash`, and a shell writes through `sed -i`/`tee`/`>`, so that half
> of the boundary is an instruction its prompt spells out by name, not a
> sandbox. (It said "no write tools at all" until 2026-11-18; codex and qodo
> each flagged the overclaim.) `tests/loop-engineering-invariants.test.ts`
> (**61 test cases**, measured 2026-11-18) holds all of it together.
>
> **Every invariant was mutation-tested** — broken on purpose, confirmed to
> fail, restored. That pass found three guards that did NOT bite: the lint-job
> check accepted `npm run lint:ratchet || true`; the activation check never
> compared a skill against the charter ledger; and the maker/checker check
> passed when `tools:` was DELETED from the agent, which is the permissive case
> (no list means it inherits Edit and Write), while catching the weaker attack
> of adding `Edit` to the list. All three are fixed and re-tested. Two more had
> been caught during authoring. Five holes in one file whose entire subject is
> guards that do not guard — the rate is the point, not the fixes.
>
> The five skills landed in `a1152db9` on **2026-07-16** and had not run once
> in the two months since (an earlier draft of this entry said `e5bca52`/#621,
> read off a shallow clone's truncated log; `--diff-filter=A` on a full clone
> is the reliable form).
>
> **Loop 1 (`mmp-loop-audit-sweep`) is ACTIVE**; loops 2–5 stay parked, and
> auto-merge on loop 4 remains a separate approval. Loop 1 runs on the Windows
> box only — it needs prod Firestore credentials. Watch it two weeks before
> considering loop 2.
>
> **Nothing in this PR touches money, authorization, production data or scoring**
> (`mmp-change-control` §1 → no plan gate), and nothing here is deployable code.

> ## 🟡 2026-09-11 — **NAME SYNC FOLLOW-UP (#690's three deferred qodo findings): PLAYOFF ENTRY MAPS + PROP CARDS NOW FOLLOW THE PROFILE NAME; ONE AUTH-CREATE TRIGGER. PR OPEN, NOT MERGED, NOT DEPLOYED. DEPLOY WILL PROMPT TO DELETE `createParticipantProfile`.**
>
> Branch `claude/name-sync-followup-690`. #690 merged 2026-09-11 with three
> findings accepted and deferred; this is them.
>
> **What changed.**
> 1. `propagateUserName` (functions/src/lib/displayName.ts) reaches two more
>    copies of the name: **prop-bet cards** (`pools/{*}/propCards/*.userName`,
>    collection-group on `userId`, new `propCards.userId` fieldOverride in
>    `firestore.indexes.json`) and the **NFL-playoff `entries` MAP on the pool
>    document** (`pools` query on `participantIds array-contains uid`, then one
>    transaction per pool that re-reads the pool and updates
>    `entries.<id>.userName` by `FieldPath` — so a deleted entry is never
>    recreated and a dotted entry id is never mis-parsed). `entryName` is never
>    touched. `PropagateResult` gains `propCards` / `playoffEntries`; the
>    trigger log line shows both.
> 2. **`createParticipantProfile` is GONE.** Two gen-1 Auth-create triggers
>    used to write `users/{uid}` with two schemas. `userSync.ts onUserCreated`
>    is the one creator now: `createUserProfileIfMissing`, a transaction that
>    creates on the userSync schema (plus `provider`, which the client reads
>    for the change-password panel / verify-email banner) and, when the doc
>    exists, refreshes `email` / `searchEmail` / `searchName` / `lastLogin`
>    and never `name`.
> 3. Tests in the same PR: emulator `userNameSync.emulator.test.ts` P2 (now on
>    the userSync creator, schema asserted), P7 (playoff map: only this uid's
>    entries, `entryName` kept, deleted entry not resurrected, Pick'em pool
>    skipped, supersession), P8 (prop cards: several per uid, guest card and
>    other people's cards untouched, idempotent); unit `displayName.test.ts`
>    (`stalePlayoffEntryIds`), `userSyncName.test.ts` (`newUserProfileFields`);
>    `maxInstancesInvariants.test.ts` now asserts participant.ts has NO v1
>    import instead of expecting a cap there.
>
> 4. From the qodo cycle on the PR (rounds 2–3): `purchasePropCard` now
>    stamps the PROFILE name on a signed-in buyer's card
>    (`resolvePropCardIdentity`, profile-first via `resolveSubjectName`;
>    guests unchanged); `onUserCreated` runs with `failurePolicy: true` and
>    RETHROWS, so a transient failure in the now-sole profile creator is
>    retried by the platform (the create-if-absent transaction makes a retry
>    safe, and its exists-path FILLS missing index fields only — a replayed
>    event never puts the sign-up email back over an admin edit); the server
>    creator writes `createdAt: Date.now()` (numeric, per the client contract
>    — a Firestore Timestamp there rendered as an invalid date on the Members
>    tab).
>
> **Deploy notes — READ BEFORE `firebase deploy`.** Step zero, always
> (CLAUDE.md §3): `git -C D:\march-melee-pools pull --ff-only origin main`,
> then `npm --prefix functions ci`. Then, functions BEFORE rules:
> `npx firebase deploy --only functions,firestore:indexes`.
> ⚠️ **This deploy REMOVES a function.** The CLI will stop and ask
> `The following functions are found in your project but do not exist in your
> local source code: createParticipantProfile(us-central1) ... Would you like
> to proceed with deletion?` — answer **`y`** (or pass `--force` to skip the
> prompt). Deleting it is the point: with it gone, `onUserCreated` (userSync)
> is the only server-side profile creator. If you answer `n`, the deploy
> continues but the OLD trigger keeps running alongside the new code and keeps
> writing its old schema — the split-brain this PR removes. Verify after:
> `npx firebase functions:list | Select-String "createParticipantProfile"`
> must print NOTHING, and `Select-String "onUserCreated"` must still print the
> userSync one. The `propCards.userId` collection-group index ships in the same
> command (`firestore:indexes` target); until it is built the trigger FAILS on
> the prop-card query and is RETRIED by the platform (`retry: true`), same as
> #690's two indexes — a name change in that window is not lost. The emulator
> needs no index, so a green suite does not prove it shipped.
>
> **Known, not fixed here (scoring code, named for a follow-up):**
> `scorePlayoffPools` (functions/src/playoffPools.ts ~L135) writes each
> rescored entry back WHOLE (`entries.<id> = { ...entry, totalScore }`) from
> its own pre-write read, so a name propagated between that read and its batch
> commit is put back to the old value until the next name edit. Narrow window,
> self-healing on the next edit; the fix is a `entries.<id>.totalScore` dotted
> write, which touches scoring and takes its own PR.
>
> Names already fixed BEFORE this deploys do not back-propagate to playoff
> maps / prop cards: the trigger fires on a CHANGE — after the deploy, edit the
> name to something else, save, set it back, save again.

> ## 🟡 2026-09-11 — **NFL PICK REMINDERS: ROSTER-BASED TARGETS + T-24h TIER — PR [#689](https://github.com/kstruck/MMPoolsV3/pull/689) OPEN. NOT MERGED, NOT DEPLOYED — the live job is still the entries-only one.**
>
> - Review: 5 codex rounds (r2–r4 each found a cancelled-game / lock-mode
>   divergence from the server's `weekLockDecision`, fixed in turn; r5 clean),
>   qodo reported + re-reviewed twice — 11 items, 4 fixed, 2 deferred, 5
>   rejected with reasoning on the PR. Merge needs `--admin` (sole author).
>
> - **Why (measured, not inferred).** 2026 regular-season Week 1 (first kickoff
>   Wed 2026-09-09 8:20 PM ET, lock 8:15 PM) produced **zero** `NFL_NONPICK_*`
>   notification docs and zero reminder mail for all four live NFL pools
>   (`ubHD4bgszL05oURYubrn` Donkeys 2026, 22 entries; `EJSGHCqc8Q8uv8godJKF`;
>   `QwnpqM95ovc3nZuNhVjC`; `RXCaFRqa1buTau8uYoda` CANCELED). `runReminders`
>   ran clean every 15 min through both windows — 28 passes Sep 8 12:04–18:49Z
>   (T-36h band), 16 passes Sep 9 20:04Z–00:49Z (T-4h band), each logging
>   `Found 8 pools`, no errors (Cloud Functions logs via `functions:log`). The
>   50 `NFL_NONPICK_*` docs that exist are all preseason. Cause: an NFL entry
>   document is created by the member's FIRST `submitNFLPicks`; `joinNFLPool`
>   writes participantIds + Member Record, no entry. `checkNFLNonPickerReminders`
>   iterated `entries` only, so "joined, never picked" — the person the reminder
>   is for — did not exist to it. Donkeys had 5 members (`rev=1`, joined Sep
>   2–4, first submit Sep 8–9) who were due a T-36h email and 2 (`TEMdI1xd`,
>   `ZR5yc8a6`) due a T-4h email under the OLD tiers; survivor pool
>   participantIds 10 vs entries 8 shows the same gap. `sendManualReminder` was
>   fixed for this in #338 (`lib/reminderTargets.ts`); the automated job never was.
> - **What ships:** `functions/src/lib/nflNonPickers.ts` (pure `nflReminderTier`
>   24H/4H windows + `nflNonPickerUids` roster rule reusing
>   `resolveReminderTargets`; MANAGER-with-no-entry skipped as hosting-only);
>   `checkNFLNonPickerReminders` reads `members` + `entries`; T-36h tier
>   REPLACED by T-24h (18–24h before the week's first game locks) per Kevin's
>   "1 day before"; email says "Week N's first game locks" on per-game pools.
>   Tests: `nflNonPickers.test.ts`, `reminderNonPickerRoster.test.ts`
>   (in-memory Firestore double, asserts notification + mail docs).
> - **Deploy once merged (CLAUDE.md §3):** `git pull` → `npm --prefix functions ci`
>   → `npx firebase deploy --only functions:runReminders`. Nothing to arm — the
>   job is live and has no kill switch. First real proof: Week 2 first kickoff
>   Thu 2026-09-17 8:15 PM ET → T-24h window opens **Wed 2026-09-16 8:15 PM ET**;
>   expect `notifications/NFL_NONPICK_24H:{poolId}:{uid}:2` docs for every
>   roster member without complete Week 2 picks.
> - **Correction to the 2026-09-08 box below:** "zero uploads after 2026-09-01"
>   is stale. The Cloud Functions audit log shows `UpdateFunction` on
>   `runReminders` by kstruck@gmail.com via FirebaseCLI/15.29.0 at
>   **2026-09-09T14:24:37Z** (revision `runreminders-00186-miw`, hash
>   `cd5231b1…`), i.e. a functions deploy happened Wed Sep 9 10:24 AM ET. What
>   that deploy contained is NOT measured here (origin/main at that moment was
>   `3fda50d7`, #677); re-check #654's deploy state with the timestamp method
>   before relying on either claim.
> - Tooling notes from this session: the census service account
>   (`C:\keys\mmp-census.json`) can read Firestore but NOT Cloud Logging
>   (`Permission denied for all log views`); `npx firebase functions:log
>   --lines N` returns a different, arbitrary time window per N (400 → last
>   4h, 600 → Sep 9–10, 1000 → Sep 8–9, 1500 → Sep 7–9), so loop over several
>   N and union the files to cover a range; there is no `--since` flag.

> ## 🟡 2026-09-10 — **"NEW USER" IN STANDINGS: ROOT CAUSE CLOSED, PROFILE NAME NOW PROPAGATES TO EVERY POOL. PR OPEN, NOT MERGED, NOT DEPLOYED. DEPLOY OWED (FUNCTIONS + FIRESTORE INDEXES).**
>
> Kevin found members named **"New User"** on an NFL Pick'em standings page and
> in its Payment Ledger, and after fixing their names on the super-admin
> Members tab the pool pages did not change. Both were real, finished email
> signups. Branch `claude/new-user-pool-deletion-d030bf`.
>
> **Root cause (three defects, all pre-existing):**
> 1. `createParticipantProfile` (functions/src/participant.ts) did an
>    unconditional `set()` with `name: displayName || "New User"`. It fires on
>    the Auth create event, BEFORE the client calls `updateProfile`, so
>    `displayName` is empty for every email signup; whenever it landed last it
>    overwrote the typed name (and the client's referral fields). The pool
>    join then copied "New User" into the Member Record and every entry.
> 2. Nothing refreshed those copies. `/profile` and the Members tab write
>    `users/{uid}.name` only; pick submissions stamped the LOGIN TOKEN's name
>    first (`nflPools.ts`), so a fixed profile lost to the stale token on the
>    next pick.
> 3. Every sign-in wrote Auth's `displayName` back over the profile
>    (`authService.ts` `syncUserToFirestore`), so a fixed name reverted at the
>    next login.
>
> **What shipped on the branch:** `users/{uid}.name` is the ONE source of
> truth. `shared/displayName.ts` (placeholder list + `pickPreferredName`, both
> sides); `functions/src/lib/displayName.ts` (`resolveSubjectName` profile-first,
> `propagateUserName` across `pools/*/members` + `pools/*/entries`,
> `stampSearchName`); new trigger **`onUserNameChanged`** on `users/{uid}`
> (`functions/src/userNameSync.ts`, exported); `createParticipantProfileIfMissing`
> (transaction, never overwrites); `syncAllUsers` keeps a real stored name;
> client sign-in keeps the stored name and merges the new-user write;
> `firestore.indexes.json` gains collection-group field overrides on
> `members.uid` and `entries.ownerUid` for the two propagation queries.
> Tests: functions unit ×2 files, emulator `userNameSync.emulator.test.ts`,
> root `displayNameShared.test.ts`. Codex: round 1 found 3 (all absorbed),
> see the PR body for the final round count.
>
> **Deploy notes.** Step zero, always (CLAUDE.md §3):
> `git -C D:\march-melee-pools pull --ff-only origin main` — if it does not
> fast-forward, STOP and resolve before deploying; a deploy from a stale
> checkout reports `Deploy complete!` and ships the old code. Then
> `npm --prefix functions ci`, then — functions BEFORE rules, per §3 —
> `npx firebase deploy --only functions,firestore:indexes`, and only after
> that finishes `npx firebase deploy --only firestore:rules` (this PR changes
> no rules; the order still holds for anything pending from another PR). The
> trigger is a NEW export — verify with
> `npx firebase functions:list | Select-String "onUserNameChanged"`. The
> index overrides ship in the same deploy (`firestore:indexes` target); until
> the collection-group indexes are built the trigger FAILS and is RETRIED by
> the platform (`retry: true`; a name change in that window is not lost). The
> emulator needs no index, so a green suite does not prove it shipped.
>
> **Not in scope, still true:** there is NO "remove member" callable for NFL
> pools — the helpers in `lib/memberRecord.ts` have zero production callers
> (measured at `97227933`:
> `grep -rn "voidMemberRecord\|reconcileMembership" functions/src --include=*.ts | grep -v test`
> returns only their definitions in `lib/memberRecord.ts` and two comment
> mentions in `manualReminders.ts` / `setPaidStatus.ts`; #580 says the same); the
> Payment Ledger's Delete is `deleteNFLEntry` and refuses once a week has
> scored, for super admins too — by design (Kevin 2026-08-25). Names already
> fixed BEFORE this deploys do not back-propagate: the trigger fires on a
> CHANGE, so after the deploy edit the name to something else, save, then
> set it back and save again — each save pushes into every pool copy.

> ## 🟡 2026-09-10 — **PR #687 OPEN: confidence pools may lock per game (PLAN-CONFIDENCE-PER-GAME-LOCK). NOT MERGED, NOT DEPLOYED, BACKFILL NOT RUN, DONKEYS NOT FLIPPED.**
>
> - Kevin's ruling 2026-09-10 (six decisions in the plan header): a confidence
>   Pick'em pool may lock PER GAME; a started game's pick AND weight are
>   immutable by every path; a missed game forfeits the highest weight still
>   open; Week 1 of "Donkeys 2026" (`ubHD4bgszL05oURYubrn`, 22 entries, $550
>   weekly pot, host Jim Lenz — aware) is to be REOPENED once live.
> - What ships: `shared/nflLockMode.ts` is the one rule, imported by submit,
>   reveal and proxyPick; `settings.lockRuleVersion: 2` stamp (server-written,
>   creators stamp new pools, backfill stamps legacy); `backfillConfidenceLockMode`
>   op + Operations-panel cards; kickoff ceiling + status-aware lock in
>   confidence pools; `CONFIDENCE_LOCKED`, `TIEBREAK_LOCKED`,
>   `PROXY_CONFIDENCE_UNSUPPORTED`, `CONFIDENCE_MODE_LOCKED_AFTER_SUBMISSIONS`,
>   `SETTINGS_CHANGED`. Review: 10 codex rounds (the cap), qodo pending at open.
> - **Deploy order once merged (CLAUDE.md §3):** `git pull` → `npm --prefix
>   functions ci` → `npx firebase deploy --only functions` (verify
>   `functions:list | Select-String backfillConfidenceLockMode`) → SuperAdmin →
>   Operations → **Backfill Confidence Lock Mode** dry run, read
>   `plannedWrites` (Donkeys WILL appear, with its stored lock mode), then live,
>   then live again → 0 → Coolify www redeploy (needle `CONFIDENCE_LOCKED` in
>   the crawled chunks) → Donkeys: Manager → Settings → Lock Mode → Per-Game →
>   confirm the mid-week dialog → Save.
> - **Standing rule from this change:** never `git checkout --detach` in a
>   worktree while a `codex exec review` is running there — it reviewed an
>   empty diff (round 4 had to be re-run).
> - Pre-existing, filed as a task chip: `goldenArc.emulator.test.ts` fails its
>   first `beforeAll` when `autoScore`/`fixtureMatrix` precede it (reproduced on
>   origin/main `59deb790`).

> ## 🟢 2026-09-08 — **HANDOFF.md CUT FROM 4,206 LINES TO A HANDOFF. HISTORY MOVED TO `docs/archive/`, VERBATIM. NO CODE, NO DEPLOY, NO PROD DATA TOUCHED.**
>
> - Everything older than the 2026-08-26 box — the 2026-08-25 launch-day box
>   back through the 2026-07-17 Phase-2 notes and the July "Next-effort menu" —
>   now lives in
>   [docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md](docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md)
>   with its TEXT unchanged and exactly 11 markdown link destinations
>   rewritten (`../../` prefix, so they resolve from `docs/archive/`); nothing
>   was reworded. Reproducible: the moved range and the archived body hash the
>   same at the move commit —
>   `git show fdea3c8e:HANDOFF.md | sed -n '271,4184p' | md5sum` and
>   `git show 406ee3ee:docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md | tail -n +18 | md5sum`
>   both print `3a541bd212e9d202844dad6eab34e7c5`; the link rewrite is the
>   whole of `git diff 406ee3ee ffa28a1c -- docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md`
>   (11 links + the header sentence that says so); a Box index was added to
>   the archive header afterwards. `tests/docs-state-invariants.test.ts` scans
>   `docs/` two levels deep, so every guard that held on those boxes here still
>   holds on them there.
> - Why: this file is read at the start of every session, and ~3,900 lines of
>   stacked stop-point boxes spent context before any work began. The
>   permanent App Check warning that used to live in the 2026-07-30 box is
>   restated in **Standing warnings** below so it is never archived.
> - **The 2026-09-01 box below is stale on one point.** The trust-boundary
>   remediation it calls "UNCOMMITTED" merged the same day as
>   [#654](https://github.com/kstruck/MMPoolsV3/pull/654). #654 has TWO deploy
>   halves and this PR verifies NEITHER; the tagged live SHA in the 2026-08-26
>   box is unchanged and has not been re-checked since it was written.
>   1. **Functions — MEASURED 2026-09-09, NOT DEPLOYED, DEPLOY OWED.** #654
>      changed 20+ existing callables and added NO new export, so
>      `functions:list` by name proves nothing (the 2026-08-26 box says why).
>      The timestamp method does answer the cheaper question: `npx firebase
>      functions:list --json --project gridiron-gamble-uzuqo`, read every
>      `source.storageSource.generation` (microseconds; ÷1000 for epoch ms) —
>      195 functions, 192 with a timestamp, latest upload
>      **2026-08-31T01:34:30Z**, **zero** uploads after 2026-09-01. #654 merged
>      2026-09-01, so nothing from it is in production. The deploy that ships
>      it is CLAUDE.md §3's ritual from `D:\march-melee-pools` at `origin/main`
>      (`npm --prefix functions ci`, then `npx firebase deploy --only functions
>      --project gridiron-gamble-uzuqo`); the same run is the certification —
>      re-run it afterwards and every function must print
>      `Skipped (No changes detected)`. Kevin action (a session's deploy was
>      refused by the permission classifier on 2026-09-09).
>   2. **Frontend — MEASURED 2026-09-09, PRESENT, nothing owed.** #654 also
>      changed `src/components/admin/OperationsPanel.tsx` (the paged runner for
>      `backfillPools` / `fixParticipantIds`). Coolify's deployment history shows
>      a Success build at `fdea3c8e` (#674, ten hours before this check), which
>      is after #654, and the live bundle agrees: needle `oversizedPools` (absent
>      from `src/` before #654, present after; a property name, so it survives
>      minification) is in `assets/SuperAdmin-DRh4aHr0.js`, found by crawling
>      all 113 JS chunks reachable from `index-D7S5x1zU.js`. ⚠️ A one-level
>      check of `index-*.js` alone reported ABSENT — the panel is code-split
>      into the SuperAdmin chunk — which is the same false-ABSENT the 2026-08-26
>      box warned about. Crawl recursively; never conclude from the index chunk.
> - Merged to `main` 2026-09-01 → 2026-09-08, besides #654: #655 and #661
>   (lockfile-only advisories), #656 (this file: ruleset restore command),
>   #653 (docs cleanup), #666 (draft plan), #664 (lint required check),
>   #665 (archive guard in CI), #667 (tailwindcss-animate, `src/` only),
>   #674 (sitemap dates). Only #654 touches `functions/src/` — measured, not
>   asserted: `git log fdea3c8e --since=2026-08-31 --format=%h -- functions/src`
>   prints exactly one commit, `4404a45e` (#654); the same command on
>   `functions/` adds only `96acd181` (#655, lockfile). Re-run it from a
>   fetched checkout if `main` has moved since `fdea3c8e`.

> ## 🟡 2026-09-01 — **API TRUST-BOUNDARY REMEDIATION IS CODE-COMPLETE AND UNCOMMITTED IN THE MAIN CHECKOUT. NOT COMMITTED, NOT DEPLOYED, NO PROD DATA TOUCHED.**
>
> The codex API audit's four remaining failures are fixed on the working tree
> (47 files, +768/−202) under the full Rule-3 gate:
> [PLAN-API-TRUST-BOUNDARY-REMEDIATION.md](docs/plans/PLAN-API-TRUST-BOUNDARY-REMEDIATION.md)
> (+ -REVIEW-LOG: plan APPROVED codex round 8 of 10, 23 findings, 1 reasoned
> rejection; implementation diff clean at codex round 2; + -SWEEPS: complete
> grep-derived instance lists).
>
> **What changed, one line each:**
> 1. **Safe errors** — new `lib/safeError.ts`; 13 sites no longer send a caught
>    `error.message` to clients (incl. Stripe checkout, getPoolQuote,
>    simulateGameUpdate — which also now passes expected HttpsErrors through
>    instead of re-wrapping them as `internal`). Source invariant in
>    `__tests__/apiTrustBoundary.test.ts`.
> 2. **Input validation** — named schemas kill the null-payload crash class
>    (simulateGameUpdate, createBracketPool, aiTesting ×3,
>    refreshExpertProfiles); `rawCallableExceptions.test.ts` enforces the
>    26-entry reviewed raw-`onCall` allowlist.
> 3. **Authorization** — every remaining claim-only/doc-only SUPER_ADMIN
>    decision now resolves claim+`users/{uid}.role`: simHarness (11),
>    simLegacy (3), setPaidStatus, bracketEntries, payoutRecords ×2,
>    squares ×3, coCommissioners, nflEntryDelete/Rename, submitNFLPicks +
>    rebuy contexts, both sim-mint gates, 8 helper call sites
>    (invites/manualReminders/poolParams/updatePoolSettings/poolExceptions ×4
>    incl. closePool), and the two privileged HTTP endpoints
>    (`inspectPoolState`, `testSmsHttp` via new `confirmedSuperAdminHttp`).
> 4. **Bounded reads** — backfillPools + fixParticipantIds are paged
>    (25/run, 10k inner cap, 5k write budget, mode-bound cursors,
>    OperationsPanel auto-continues); **backfillPools live runs now require
>    `system/config.backfillPools.enabled === true`** (dry runs unaffected);
>    siteAverages pages with abort-on-cap; getPoolPicks gets a 2k-entry +
>    8MB-UTF-8 loud-overflow ceiling (reveal privacy boundary untouched).
>
> **Gate evidence (all run 2026-09-01):** root 3076/3076 · functions
> 2195/2195 (134 files) · emulator 607 passed / 2 expected fail / 10 skipped /
> 0 failed (9 fixture files updated to seed `users/{uid}` docs — claim+doc now
> applies to sim tooling) · rules 13/13 files · both typechecks + both builds
> exit 0 · lint 1871 (baseline 1872 — delta ≤ 0).
>
> ✅ **KEVIN RULED Q1–Q3 (2026-09-01), all as recommended:** Q1 kill-switch
> KEPT (live backfillPools runs need `system/config.backfillPools.enabled =
> true` — flip in the Firebase console when a live run is wanted), Q2
> fixPoolScores global-default deferred to its own future plan (tracked in
> TOMORROW-TASKS.md), Q3 reveal/repair ceilings APPROVED. No code change
> needed — the implementation already matches all three.
>
> 🛑 **DELIBERATELY NOT DONE:** no commit, no PR, no deploy, no rules change,
> no backfill run. Deploy, when authorized, is functions-only + a Coolify
> rebuild (OperationsPanel changed).

> ## 🟡 2026-08-27 (later) — **TWO PRs OPEN AND GREEN: #611 (tiebreaker) AND #612 (a duplicate money event). NEITHER MERGED. ONE PLAN NEEDS KEVIN'S SIGN-OFF (#613).**
>
> **#609 MERGED** as `a85c6fbf`, and the **functions deploy landed** —
> `getPoolDues` is live, verified by name:
> `npx firebase functions:list --project gridiron-gamble-uzuqo | Select-String "getPoolDues"`
> returns one row. The Phase 2 deploy is no longer owed.
>
> ### [#611](https://github.com/kstruck/MMPoolsV3/pull/611) — the Monday-less tiebreaker (Kevin ruled A & D)
>
> A legacy `MNF_COMBINED` pool (absent `settings.weeklyTiebreaker`) on a week
> with no Monday game rendered **no tiebreaker input** while the rules page
> promised the closest prediction wins. Seen in prod on a preseason slate:
> 16/16 picks saved, no input. 4 codex rounds, 4 findings, all fixed; round 4
> clean. CI 9/9.
>
> 🛑 **IT DOES NOT RESTORE THE WEEK IN THE SCREENSHOT.** That week froze `[]` on
> its first submission and the freeze is kept ON PURPOSE — adding a target under
> members who already submitted is the harm it exists to prevent. The fix applies
> from the next unfrozen week. Option C (clearing a frozen empty target) is **not
> signed** and not built.
>
> **Deploy: functions + a Coolify rebuild** (`src/` changed). No rules deploy.
>
> ### [#612](https://github.com/kstruck/MMPoolsV3/pull/612) — codex round 11 on `6f15ec54` was NOT clean
>
> Kevin authorised the over-cap round; it found a **P1**. #609's `staleFullyPaid`
> repair fell through into the promotion transaction, which always appends a
> `MARKED_PAID` — so repairing a stale FLAG appended a **second money event for
> one payment** into the participant-readable ledger, and overwrote the dues
> row's original method/note. Now writes the summary only, reported as
> `staleSummariesRepaired`. 3 rounds, round 3 clean. CI 9/9.
>
> **#609's PR body flags `6f15ec54` as un-reviewed — that flag can now be
> replaced with #612.**
>
> ⚠️ **GATE-LIST GAP, MEASURED.** #612 round 2 found a **red `npm --prefix
> functions run typecheck`** that every gate in the standing five-gate list was
> green on. `npx tsc -b` at the root does **not** typecheck `functions/`. Add
> `npm --prefix functions run typecheck` and `npm --prefix functions run build`
> to the list. #611 was re-checked against both and is clean.
>
> ### [#613](https://github.com/kstruck/MMPoolsV3/pull/613) — PLAN only, BLOCKED ON KEVIN
>
> The partial-payment under-count (finding #1 carried out of #609). Kevin ruled
> **Option A** (mirror a `paidEntryCount`). **D2–D5 are open and no code is
> written until they are signed** — Rule 3 step 5.
>
> ### ✅ `nflDeepSweep` IS NOW VERIFIED — `{enabled: TRUE, dryRun: TRUE}`
>
> Read from the Firebase console by Kevin, 2026-08-27. **Half-armed, and that is
> the designed stage 1.** `nflSchedule.ts:1387-1389` is explicit: dry-run still
> DETECTS and REPORTS corrections and only suppresses the `nfl_games` write, "so
> the alarm can be observed for a week before the writes are armed."
>
> So `nflDeepScoreSweepJob` **is running** daily (`30 11 * * *`) and **is
> finding** anything it finds — but a FINAL or a scoring correction arriving >24h
> after kickoff is still **never applied**. Stage 2 is `dryRun: false`, and the
> gate for it is reading the job's own log line first:
>
> ```
> npx firebase functions:log --only nflDeepScoreSweepJob --project gridiron-gamble-uzuqo
> ```
>
> The line to look for is `Nd sweep: N slate(s), N correction(s), N game(s)
> written.` **`correction(s)` is the number that decides.** Zero for several days
> ⇒ arming writes is low-risk. Non-zero ⇒ read WHICH games before arming, because
> those writes will rescore finished weeks.
>
> ⚠️ This session could NOT read it directly: the machine has a `firebase` CLI
> login but no Application Default Credentials, so a Firestore read fails with
> `Could not load the default credentials`. Console or `functions:log` only.

> ## 🟡 2026-08-27 (latest) — **PHASE 2 IS CODE-COMPLETE. T3–T7 SHIPPED AS #603–#609. #609 IS OPEN AND GREEN, NOT MERGED.**
>
> **Merged overnight:** #603, #604 (T3), #605 (T5a), #606 (T5b), #607 (T6), #608.
> **Open:** [#609](https://github.com/kstruck/MMPoolsV3/pull/609) — **P2-T7**, the
> last ticket. All 9 CI checks green. Needs Kevin: merge, then a functions deploy.
>
> 🛑 **A FUNCTIONS DEPLOY IS OWED once #609 merges** — `reconcilePaymentTruth`,
> `getPoolDues`, `lib/poolDues`. `getPoolDues` is a NEW callable, so for once the
> verify-by-name check DOES work:
>
> ```
> npx firebase functions:list | Select-String "getPoolDues"
> ```
>
> **No Coolify rebuild for #609** (no `src/` change). One IS still owed for #607
> and #608, which changed the ledger UI.
>
> 🔴 **#609 CARRIES ONE OPEN FINDING AND ONE OPEN DECISION. Both are in the PR
> body; neither blocks the merge.**
>
> 1. **The partial-payment under-count.** Three aggregate money surfaces
>    (`shared/memberRecord.ts:487`, `src/utils/poolRoster.ts:387,432`) treat a
>    partially paid member as having paid nothing, because they read the
>    all-or-nothing summary and Phase 2 made partial payment representable for the
>    first time. It reaches the **world-readable** `stats/global.prizePot`.
>    Direction is an UNDER-count. Every fix changes a money figure or adds a field
>    to a participant-readable document, so it is a Rule 3 plan decision — three
>    options in `PLAN-MULTI-ENTRY-DUES-SWEEPS.md` §7, pinned by a test so it
>    cannot be lost.
> 2. **Commit `6f15ec54` is past the 10-round codex cap and un-reviewed.** Round
>    10 came back clean; self-review then found the round-8 fix was inert in
>    production. The repair is tested and mutation-caught but has had no codex
>    round. CLAUDE.md §2c needs Kevin's sign-off for round 11.
>
> **`firestore.rules` is untouched across all of Phase 2** (D11), verified by
> `git log e6882d21..origin/main -- firestore.rules` being empty. **No rules
> deploy at any point in Phase 2.**


> ## 🟢 2026-08-26 (latest) — **PER-ENTRY DUES PHASE 2 T1+T2 ARE MERGED AND DEPLOYED. #599–#602 IN. FUNCTIONS DEPLOY VERIFIED BY SOURCE TIMESTAMP, NOT BY `Deploy complete!`.**
>
> **Functions are deployed from <!-- deploy-state:current --> `main` @ `6d92dc61`.**
> ⚠️ Updated 2026-08-26 evening — Kevin deployed after #602 merged. The previous
> tagged claim, `e6882d21`, is now `<!-- deploy-state:ignore -->`.
>
> 🛑 **THIS DEPLOY ADDED NO NEW CALLABLE, SO THE USUAL VERIFY-BY-NAME DOES NOT
> WORK — AND THAT IS A TRAP WORTH WRITING DOWN.** CLAUDE.md §3 says an absent
> function is the tell. #601 and #602 changed `setPaidStatus`, `lib/multiEntry.ts`
> and `shared/`, and added `lib/poolDues.ts` — a lib, not an export. `git diff
> origin/main~2 origin/main -- functions/src/index.ts` shows **no export change at
> all**, so `functions:list | Select-String` would return the same rows before and
> after and prove nothing.
>
> ✅ **WHAT DOES PROVE IT: the source-upload timestamp.**
>
> ```
> npx firebase functions:list --json
> ```
>
> Every v2 function carries `source.storageSource.generation` — a MICROSECOND
> timestamp of when its source zip was uploaded. Divide by 1000 for epoch ms.
> Compare it against the merge time and the question is settled:
>
> | Function | Source uploaded | vs #602 merge (13:42:45Z) |
> |---|---|---|
> | `setPaidStatus` | 2026-08-26T13:52:01Z | **AFTER** |
> | `submitNFLPicks` | 2026-08-26T13:51:45Z | **AFTER** |
> | `proxyPick` | 2026-08-26T13:52:39Z | **AFTER** |
> | `renameNFLEntry` | 2026-08-26T13:51:50Z | **AFTER** |
>
> **189 of 190 functions re-uploaded after the merge.** The one that did not is
> `ext-firestore-send-email-processqueue` — a Firebase EXTENSION, updated by the
> extension and not by `deploy --only functions`, so its December 2025 source is
> correct and expected. Three more report no source field at all
> (`createParticipantProfile`, `onAnnouncementCreated`, `onUserCreated`): they are
> `gcfv1`, and the v1 API does not expose `storageSource`.
>
> 🛑 **WHAT THIS PROVES, AND WHAT IT DOES NOT — STATED BECAUSE THE GAP IS THE
> WHOLE FAILURE MODE.** The timestamps prove a deploy RAN, after the merge, and
> re-uploaded essentially the whole fleet. **They do NOT bind that zip to
> `6d92dc61`.** A deploy run from a STALE CHECKOUT produces exactly the same
> timestamps — and that is precisely the failure CLAUDE.md §3 exists for, the one
> that has silently shipped nothing twice. So the tagged SHA above rests on the
> timestamps **plus** Kevin having pulled before deploying, not on the timestamps
> alone. (Found by cross-model review of this very box, which had claimed more
> than the evidence carried.)
>
> ✅ **THE UPGRADE, WHEN CERTAINTY IS WANTED — and this repo already has the
> standard for it.** Every function carries a CONTENT hash:
>
> ```
> labels."firebase-functions-hash"   e.g. setPaidStatus = 5ae3837134853ad9…
> ```
>
> `firebase deploy` compares that hash and skips what has not changed. So a
> SECOND deploy from a checkout at the intended commit, reporting every function
> `Skipped (No changes detected)`, is the certification — **the all-Skipped run is
> the evidence, not the absence of an error.** That is the same bar the
> 2026-07-28 box below records. It is a Kevin action (a no-op deploy), cheap, and
> the only thing that closes the gap above.
>
> **Use the timestamp method whenever a deploy adds no new export** — a rename, a
> bug fix or a refactor is exactly the shape that cannot be verified by name — but
> record it for what it is: evidence a deploy happened, not proof of which commit
> it carried.
>
> **RULES ARE *NOT* AT THIS COMMIT** and that is deliberate and unchanged:
> `firestore.rules` has not changed since #579, whose rules deploy Kevin ran on
> 2026-08-25. Do not read "functions are at `6d92dc61`" as "everything is".
>
> ✅ **FRONTEND: BOTH MERGES ARE LIVE.** Kevin's Coolify rebuild at ~03:20Z on
> 2026-08-26 carried #597 AND #598. Verified by a recursive chunk crawl —
> **116 chunks fetched**, seeded from `index` and searching `index` itself:
>
> | String | Verdict | Chunk | From |
> |---|---|---|---|
> | `renameNFLEntry` | PRESENT | `index-DR2gWNnz.js`, `PoolRoute-TGFaQu44.js` | #597 |
> | `Rename this entry` | PRESENT | `PoolRoute-TGFaQu44.js` | #597 |
> | `LXI` | PRESENT | `index-DR2gWNnz.js` | #598 |
> | `2027-02-14T16:30:00-07:00` | PRESENT | `index-DR2gWNnz.js` | #598 |
> | `America/Denver` | PRESENT | `index-DR2gWNnz.js` | #598 |
> | `Sep 10` | **ABSENT** *(negative control — #598 deleted it)* | — | pre-#598 |
>
> 🛑 **A NEEDLE THAT IS A TEMPLATE LITERAL CAN NEVER BE FOUND, AND THIS SESSION
> PRODUCED THAT FALSE ABSENT BEFORE CATCHING IT.** The first crawl searched for
> `Super Bowl LXI` and reported **ABSENT** on a build that was in fact correct.
> The string does not exist in the source: `season.ts` defines
> ``SUPER_BOWL_TITLE = `Super Bowl ${SUPER_BOWL_NUMERAL}` `` and the minifier does
> not fold it, so the bundle holds `"Super Bowl "` and `"LXI"` as separate
> operands. **Pick needles that are whole string literals in the source** — here
> `LXI` and the ISO date — and read the source to confirm the literal exists
> before trusting either verdict.
>
> 🛑 **AND CARRY A NEGATIVE CONTROL.** `Sep 10` is the string #598 DELETED. Its
> absence, alongside the new strings' presence, distinguishes "the new build
> shipped" from "my crawl finds nothing anywhere" — which is the failure mode the
> template-literal miss had already demonstrated is easy to hit. A crawl that
> reports only ABSENTs has not proven a stale deploy; it has proven nothing.
>
> ⚠️ **The 2026-08-25 crawl guidance below still stands and was followed**: crawl
> RECURSIVELY, seed from `index`, and search `index` itself. A one-level scan
> produced a false ABSENT on 2026-08-25.

---

## Standing warnings — never archive these

- **App Check took production down on 2026-07-30. DO NOT SET
  `VITE_RECAPTCHA_SITE_KEY` in the Coolify build environment.** Its absence
  makes `src/firebase.ts` skip App Check, and every prod bundle logs
  `⚠️ SECURITY: App Check is NOT active` — that warning is the correct, safe
  state. Leave it. Setting the variable and rebuilding hung the site on a
  spinner from two machines on two networks; the rollback was deleting the
  variable and rebuilding again. Full account, including the still-unresolved
  bundle-hash timeline, is in the archived 2026-07-30 box
  (`docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md`).
  `tests/docs-state-invariants.test.ts` fails if this warning leaves this file.
- **Any review requirement on `main` MUST keep "Repository admin" in the
  ruleset's bypass list, or every PR in the repo deadlocks.** Every PR is
  authored by the `kstruck` account, GitHub never lets an author approve their
  own PR, and every session's tooling authenticates as that same account — so
  a required review with no bypass actor is unsatisfiable. It deadlocked the
  repo on 2026-08-25 (#585) and again on 2026-09-01 (#655), when
  `bypass_actors` was found empty with no known editor. Verify any time:
  `gh api repos/kstruck/MMPoolsV3/rulesets/11714546 --jq '.bypass_actors'`
  (an empty array = the deadlock is back). Restore with ONE command that
  re-reads the ruleset, sets the bypass list, and PUTs the whole object back
  so no other setting is dropped (bash; the read half was exercised on
  2026-09-08, the PUT was not because the bypass was present that day):

  ```bash
  gh api repos/kstruck/MMPoolsV3/rulesets/11714546 \
    --jq '.bypass_actors=[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"always"}] | {name,target,enforcement,bypass_actors,conditions,rules}' \
    | gh api -X PUT repos/kstruck/MMPoolsV3/rulesets/11714546 --input -
  ```

  Then re-run the verify command; it must print the one-element array.
  ⚠️ `docs/archive/NEXT-SESSION-AUDIT-FIXES.md` (archived by the 2026-09-09
  cleanup, still readable) lists "remove the Repository admin bypass actor" as
  an optional task; doing that recreates the deadlock. Do not.
  The full 2026-08-25 and 2026-09-01 accounts are in the archived history.
- **Never `git reset --hard` or `git clean` in `D:\march-melee-pools`.** That
  is the main checkout and other sessions leave uncommitted work in it. The
  2026-08-25 box warned of 351 uncommitted changes there (an archive pass);
  that pass shipped as #653 and is gone, but the rule outlives it — measured
  2026-09-08: `git -C D:\march-melee-pools status --short` shows 4 entries
  (a modified `src/components/LandingPage.tsx`, an untracked
  `src/components/prototype/`, a dev-UI script and a review doc), none of
  them yours to discard. Set work aside with a WIP commit or a tagged stash,
  never a reset. `.gitattributes` renormalise steps
  (`git rm --cached -r . && git reset --hard`) are Kevin's, in a clean tree.
- **Firebase Auth is backed up since 2026-11-25, and the backup has NEVER
  BEEN RESTORED.** `authBackupJob` (#575) is armed and wrote its first live
  export that day — measured in `npx firebase functions:log --only
  authBackupJob`: `[authBackup] LIVE: 198 account(s) ... complete=true,
  uploaded=true, hashless=0` at `06:44:48Z`, two objects in
  `gs://mmpools-auth-backups/auth/`. Until that day it had never run armed
  (`disabled ... nothing to do` on 2026-09-06 and again on 2026-11-22); the
  audit sweep found it, as "no `AUTH_BACKUP` row ever".

  Three things are still open, so do not read "armed" as "recoverable":
  **(1)** no restore drill has been run (`PLAN-BACKUPS-PHASE3.md` Step 6d.7);
  **(2)** whether the password hash parameters were captured is UNVERIFIED
  (Step 6d.0) — without them a restore brings the accounts back with no working
  password, so every password member must reset by e-mail (Google sign-in is
  not affected); **(3)** both runs were started by hand with Cloud Scheduler's Force run,
  and the first run by the weekly timer is Sunday 2026-11-29, 03:15 ET. The
  full record, with the source of each fact, is at the top of Step 6 in
  `PLAN-BACKUPS-PHASE3.md`.

  One item that #813 left as "not measured" is now measured (2026-11-25,
  `gcloud iam roles describe roles/editor`, 11 lines): the functions' runtime
  identity holds project `roles/editor`, and that role has **no**
  `storage.buckets.update` and **no** `storage.buckets.setIamPolicy`, so it
  cannot change the backup bucket's versioning, lifecycle or access. It does
  have `storage.buckets.delete`; Cloud Storage refuses to delete a bucket that
  holds objects and the role has no `storage.objects.*` permission, so that is
  not usable while an export is in the bucket. That refusal is documented
  behaviour, **not tested, and not to be tested on the real bucket.**
  **Still not assessed:** the role also holds
  `firebasestorage.buckets.addFirebase`, which links a bucket to Firebase
  Storage, where Security Rules and not only IAM decide access. Whether that
  works on this bucket, and what it would expose, is unmeasured
  (`PLAN-BACKUPS-PHASE3.md` Step 6a, step 7). **One fact that bounds it
  (Kevin's Firebase console screenshot, 2026-11-25): Firebase Storage was never
  turned on for this project, and no bucket is linked to it.** So no Security
  Rules path to the backup bucket exists today; one would exist only if
  something used `addFirebase` to link it. The fix for all of it is a
  dedicated least-privilege runtime service account, which is its own
  plan-gated change.
- **`claimMySquares` — fixed in code by #758 (PLAN-SQUARES-REOPEN PR-A,
  2026-11-10); live once that PR is merged and functions are deployed.**
  `guestDeviceKey` was a bearer token written onto each square inside the
  publicly readable `pools/{poolId}` document, and the claim check was one
  equality test, so anyone who opened a share link could claim an unclaimed
  guest square. The pool document now carries only a hash of the key and
  every claim path compares hashes. Two deliberate differences from the
  repair `SECURITY-CLAIM-SQUARES.md` recommended, both argued in the plan
  (§2 D3, D4): no pepper, and no backfill — every key minted before the fix
  is treated as compromised and ignored, which needs no production write.
  Until #758 is deployed, the old code is what runs, on squares pools that
  are all finished games.
- **Known product limit, still open: confidence-mode proxy picks are refused
  on the client.** `src/components/NFLPoolDashboard/NFLManagerView.tsx` (the
  comment above the proxy form, ~line 1115) refuses a CONFIDENCE pool on
  purpose: `proxyPick` writes `picks` and never `confidence`, and a confidence
  pool scores a correct pick at `confidence[gameId] ?? 0`, so a proxied pick
  would look right in the grid and be worth nothing. Closing it needs a
  confidence control in the proxy form AND a callable change — a functions
  deploy, not a UI tweak. Recorded in the archived 2026-08-25 box and
  MORNING-2026-08-25 §5; still true in the code today. Re-check with three
  greps: `grep -n "CONFIDENCE pool is still refused"
  src/components/NFLPoolDashboard/NFLManagerView.tsx` → `1115` (the client
  gate); `grep -n confidence functions/src/schemas/poolExceptions.ts` → no
  output (the proxyPick payload has no confidence field); `grep -n
  "confidence?.\[gameId\] ?? 0" functions/src/nflScoringEngine.ts` → `175`
  (why an unset value scores zero). The limit is closed only when the second
  grep starts matching AND the form has a control for it.
- **`onPoolLocked` double-counts global money totals on a duplicate delivery —
  known, unfixed.** `functions/src/statsTrigger.ts` (~186–219) increments
  `stats/global.totalPrizes` / `.totalDonated` with `FieldValue.increment` on
  the `!before.isLocked && after.isLocked` edge and checks nothing else; Cloud
  Functions triggers are at-least-once, so a redelivered event increments
  twice, silently. Self-correcting only when someone runs
  `recalculateGlobalStats` (absolute overwrite). On record since the 2026-07-18
  backfill audit (archived); options there: a `statsFoldedAt` marker on the
  pool, or periodic `recalculateGlobalStats` as the reconciler. Not urgent;
  do not read a money-total mismatch as corruption before checking this.

## History

Boxes from 2026-07-17 through 2026-08-25 — stop points, deploy-state boxes,
the SWEEP-LATER worklist, the Phase-2 observability notes and the July
"Next-effort menu" — are in
[docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md](docs/archive/HANDOFF-HISTORY-2026-07-17-to-2026-08-25.md),
moved verbatim on 2026-09-08. **Nothing there is current state.** Open a
box there only to recover the reasoning behind something a live doc cites.
Its header carries a **Box index** — every archived box by date and label —
so a citation such as "HANDOFF's STOP POINT box" in `PICKUP-PRESEASON-PILOT.md`
(dated sections) or "the 2026-08-12 DEPLOY STATE box" resolves by searching the
date there, not by reading 3,900 lines.

## Key documents

| Doc | What |
|---|---|
| `HANDOFF.md` | THIS FILE — session entry point |
| `PLAN-NFL-SIM-HARNESS.md` + `-REVIEW-LOG.md` | Locked harness plan + Codex trail |
| `docs/archive/TAKEOVER-NFL-SIM-HARNESS.md` | Overnight-build narrative + deploy runbook (historical) |
| `PLAN-SECURITY-OBSERVABILITY.md` + `-SWEEPS.md` + `-REVIEW-LOG.md` | Security/observability plan — Phase 1 + Phase 2 both shipped+deployed (PR #171, #173); Phase 3 not started |
| `docs/archive/PROMPT-GRILL-PLAYER-PROFILES.md` | Consumed — profiles shipped via PR #153 |
| `CONTEXT.md` | Glossary (Sim Run, Test Pool, Scenario, Golden Scenario, Scenario Oracle, …) |
| `docs/adr/0006-*.md` | Real-path fidelity via extracted internals |

## Environment / deploy facts (unchanged)

- Coolify dashboard for the `www` app (deployment history, manual rebuild,
  rollback): `http://72.60.68.7:8000/project/ycoooow0g4c08ogso404k8o4/environment/ogs0cg0gg0kcgkgc8sg4c8g4/application/ics4kkww0c8oo0gw4wkg8w4o/deployment`
  — this is the URL other runbooks mean by "the dashboard URL in HANDOFF's box".
- Deploy: `npm --prefix functions ci` first (NOT `install` — it rewrites the lockfile and dirties the tree the deploy packages), then `npx firebase deploy --only functions:… --project gridiron-gamble-uzuqo`. Functions before rules. Frontend = Coolify — **manual trigger only**, pushing to `main` does NOT auto-deploy it (corrects a stale claim that lived here; matches CLAUDE.md + the mmp-deploy-and-operate skill).
- Emulator tests need Java on PATH: `JAVA_HOME=/c/Program Files/Eclipse Adoptium/jdk-21.0.11.10-hotspot`; run `npm --prefix functions run test:emulator`. Unit: `npm --prefix functions test` (410 tests; emulator suite 39).
- **PR review = TWO reviewers.** `codex exec review --base origin/main` before opening the PR, judgement up to 10 rounds, past 10 ask Kevin with a reason (CLAUDE.md §2c — it was 5, raised 2026-07-27). **AND qodo on the PR itself — Kevin, 2026-07-31: *"Qodo is now active and must be used."*** (§2b; it was off from 2026-07-25 only while the trial had lapsed, and an overnight prompt on 2026-07-30 repeated that stale line). Stop when both are clean and your own read of the diff agrees. qodo costs nothing per run and codex is billed per call, so the round budget is spent on codex. Validate every finding before fixing; a rejection needs written reasoning **on the PR**.
- Untracked strays at root: `PLAN-SECURITY-OBSERVABILITY*.md` (copies of branch-committed files). Harmless; don't commit blindly. **`PLAN-LOOPS.md` is no longer on this list** — it is tracked at `docs/plans/PLAN-LOOPS.md` as of 2026-09-19. If a copy still sits at the root of `D:\march-melee-pools`, diff it against the tracked one and DELETE it: two copies of a loop activation ledger is the bug that file was written to fix.

## Do NOT re-do

Plans are locked + adversarially reviewed (Codex ×4 for the harness; ×5 for profiles/security). Don't re-grill. Don't author Phase-4 edge fixtures without Kevin verifying expectations. Don't arm `nflFinalize.dryRun:false` without dry-run reports. The `sim-` rules backdoors stay until Phase 5 (supervised).
