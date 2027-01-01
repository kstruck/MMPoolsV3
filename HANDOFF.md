# HANDOFF — Session entry point

> ## 🟢 2026-12-25 — **#930 IS DEPLOYED: THE SQUARES PAYMENT REMINDER WAITS FOR THE POOL'S GRACE PERIOD.** 🛑 **A FULL FUNCTIONS DEPLOY NOW HITS GOOGLE'S CPU LIMIT — DEPLOY BY NAME UNTIL THE QUOTA REQUEST IS APPROVED.**
>
> **#930** (commit `90b55122`, merged 2026-12-25T19:59:50Z).
> `reminders.payment.graceMinutes` was stored and shown in the wizard but never
> read, so a payment reminder went out on the first 15-minute run after a
> claim. Measured on pool `yRAHrupRzCGK9B5FQMnM`: six squares claimed at 16:13
> and 16:15 UTC, "6 Unpaid Squares" queued to the host and "Pending Payment" to
> the player at 16:21; the host marked them paid by 16:59, and the email read
> as a false alarm. Fix: `unpaidSquaresPastGrace` in
> `functions/src/reminders.ts`; the clock is `claimedAt`. Auto-release is not
> changed. Kevin's ruling, 2026-12-25: "Merge and deploy now", although
> reminders code was to stay untouched during the playoffs.
>
> **The deploy, measured by the session that ran it** (functions only, built
> from `90b55122`; no rules deploy, no `www` redeploy):
>
> - Try 1, `npx firebase deploy --only functions`: 191 functions updated, 18
>   failed with `Quota exceeded for total allowable CPU per project per region`.
>   `runReminders` was one of the 18.
> - Three more tries, in smaller and smaller groups, updated the other 18. The
>   last four (`runReminders`, `lockNFLSpreadsJob`, `nflLockWatchJob`,
>   `reconcilePaymentTruth`) each ended with `Deploy complete!` only when
>   deployed one at a time.
> - A function that failed kept its old code and kept running. Nothing was down.
> - After: `functions:list` shows `runReminders` (v2, scheduled). Its new
>   revision started at 20:37:47 UTC. The 20:51:01 UTC pass logged `Found 11
>   pools to check (types:4 payment:6 lock:7)` and `Completed reminder check`,
>   with no error line.
> - **Not verified:** the grace period on a real new claim in production. The
>   next claim on a pool with payment reminders on must draw no email for
>   `graceMinutes`.
>
> 🛑 **Why the full deploy failed, and the rule until it is fixed.** Each 2nd-gen
> function is its own Cloud Run service, and a deploy starts one new instance
> of each for its health check. The project has about 209 functions and sets no
> CPU value (only `maxInstances: 10`). The quota `Total CPU allocation, in
> milli vCPU, per project per region` for `us-central1` is 200,000 — 200 CPUs
> (the figure is from Google's confirmation, pasted by Kevin). That one
> instance is 1 vCPU is the Firebase default as the session knew it, not a
> value it read from the console.
>
> - **Until the quota is raised, deploy by name:**
>   `npx firebase deploy --only functions:<name>,functions:<name> --project gridiron-gamble-uzuqo`.
>   Name the changed functions in each PR body. A deploy by name ships only
>   those functions, so say which other merged PRs still wait for a deploy.
>   🛑 The list is every function that RUNS the changed code: a change to
>   `shared/**` or a `lib/` module needs every function that imports it
>   (AGENTS.md §3). #930 needed one, because only `runReminders` runs it.
> - **If a wider deploy is needed and it fails,** deploy the functions it lists
>   under `Failed to update function` again by name, a few at a time. A partial
>   failure leaves the old code running; it is not an outage.
> - **The quota request is in** (pasted by Kevin, 2026-12-27): case
>   `ecb38a00-cf93-4e63-b715-fd520994f738`, from 200,000 to 400,000. **Approved,
>   by Kevin's report in chat on 2026-12-31** (no session saw the console
>   page). **No full `--only functions` deploy has been tried since**, so the
>   deploy-by-name rule in `AGENTS.md` §3 stays until one full deploy passes.
>   Status page:
>   `https://console.cloud.google.com/iam-admin/quotas/qirs?project=gridiron-gamble-uzuqo`.
>   ACP to-do #603 (Kevin). When Google answers, change this box.
> - **After the Super Bowl (Kevin, 2026-12-26):** remove the one-off functions
>   that nothing calls. 37 of the 208 listed on 2026-12-25 look like one-off,
>   simulator, test or setup tools (`sim*`, `backfill*`, `import*`, `fix*`,
>   `migrate*`, `repair*`, `test*`). **Their callers are not checked, and some
>   are in use.** That clean-up deletes live functions, so it waits.
>
> **Greptile reviews again** (Kevin, 2026-12-25; few credits). The rule is
> AGENTS.md §2b: close every finding of a report that is on the PR, and never
> hold a small PR for one.

> ## 🟢 2026-12-18 — **FUNCTIONS, `www` AND RULES ARE DEPLOYED FOR #886, #888, #889, #897 AND #900. 🟢 THE #902 FUNCTIONS DEPLOY IS DONE TOO (KEVIN, LATER THE SAME DAY) AND A LIVE CHECKOUT TEST PASSED.**
>
> `firebase deploy` ships every functions file on `main`, not one pull request.
> On 2026-12-18 a session handed Kevin functions-deploy steps for #900 (email
> colours only) and stopped them when it saw what else would go out with it.
> Kevin's ruling: deploy #888, #889, #897 and #900 together. #886 went with
> them, because nobody could show it was already live. ACP to-do #196.
>
> **What shipped in that deploy** (functions built from `4b56f48a`):
>
> | PR | What | Commit | Blast radius |
> |---|---|---|---|
> | #886 | Only paid bracket entries can be awarded prize money | `bf2a7942` | scoring, money |
> | #888 | Server-side write validation, abuse paths closed, strict CSP trial | `8bb11da5` | authorization; **changes `firestore.rules`** |
> | #889 | A saved bracket winner is corrected only through a confirmed preview | `3c1f2364` | scoring, money; adds callable `correctBracketAwards` |
> | #897 | A live Unlimited Pass activates a pool | `07fa457e` | billing |
> | #900 | Email HTML uses the Melee Kit colours | `4856596f` | none (inline colour strings) |
>
> **The order that was used FOR THIS DEPLOY: functions, then `www`, wait one
> hour, then rules.** 🛑 **It is not a general order. #902, recorded below,
> needed the opposite: `www` BEFORE functions.** Each PR's own body sets its
> order. This one is #888's order
> (`docs/security/SECURITY-HARDENING.md` §9): the new rules refuse some values
> that an old open browser tab sends, so the new site must be out first.
> ⚠️ **The first version of this box listed rules before `www`. That was
> wrong** — written before #888's body was read. AGENTS.md §3 says only
> "functions before rules"; it does not place `www`, so a PR's own order wins.
> The steps below are the record of what was run, not a runbook to reuse.
>
> 1. `git -C D:\march-melee-pools pull --ff-only origin main`
> 2. `npm --prefix functions ci`
> 3. `npx firebase deploy --only functions --project gridiron-gamble-uzuqo`
> 4. Verify by name: `npx firebase functions:list | Select-String "correctBracketAwards"`
> 5. `www` redeploy in Coolify; sign in and save a profile.
> 6. Wait one hour.
> 7. `npx firebase deploy --only firestore:rules --project gridiron-gamble-uzuqo`
> 8. Register an account, sign in, save a profile, change a pool name, post a message.
>
> **Evidence.**
> - Before the deploy, `npx firebase functions:list --project gridiron-gamble-uzuqo`
>   did not list `correctBracketAwards`, and the deploy checkout
>   `D:\march-melee-pools` was at `f3e815fd`, eight commits behind.
> - Kevin's pasted output after step 3: `Deploy complete!`, then
>   `correctBracketAwards ... v2 ... callable ... us-central1`. The checkout was
>   at `4b56f48a`. Re-measured later the same day: the function is still listed.
> - **Reported by Kevin, not measured by a session:** the `www` redeploy, a
>   profile save that worked after it, the rules deploy, and that the live
>   checks in step 8 pass.
>
> **What was NOT checked.**
> - No rendered email was viewed, so the #900 colours are unconfirmed in an
>   inbox. Emails already sent load `email-logo.png` from the site and are
>   not affected.
> - #897 was not exercised: no account with a live Unlimited Pass was tested.
> - `finalizeTournamentPayouts` and `correctBracketAwards` were not called, on
>   purpose. They write prize records, and #889 warns that one more run on an
>   old pool can send its "Final results" email once more. No screen or
>   schedule calls either one.
> - #888's optional console steps: the web key restriction and the
>   `call_quotas` TTL are **done** (Kevin's report in chat on 2026-12-31; the TTL policy
>   shows `Serving`). The seven-day CSP review is still open. App Check
>   enforcement stays off.
>
> **🟢 The functions deploy for #902 is done** (`8b210bca`, "the invoice
> shows the amount checkout charges"; **billing**). It merged at 17:19 UTC,
> after the functions deploy above, and changes `functions/src/stripe.ts`,
> `poolOps.ts`, `entitlements.ts` and `lib/checkoutAmount.ts`. Its order was
> `www` first, then functions.
>
> - **Measured before the deploy:** the live site already served #902's
>   frontend (three chunks contain `expectedTotal`: `BillingInvoiceCard`,
>   `quote`, `launchFields`), and `origin/main` had no functions, shared or
>   rules commit after #902, so the deploy shipped #902 only.
> - **Pasted by Kevin:** the deploy checkout at `4adcfcc3` and a clean
>   `npm --prefix functions ci`.
> - **Reported by Kevin, not seen by a session:** the functions deploy itself.
>   No `Deploy complete!` line was pasted.
> - **Measured after:** `functions:list --json` shows `createCheckoutSession`
>   and `redeemPoolCredit` `ACTIVE`, `nodejs22`. The list carries no deploy
>   time or code version, and `functions:log` failed, so the list alone does
>   not prove which code runs.
> - **Live test, 2026-12-18, passed** (ACP #251). Signed in by Kevin in the
>   app's Browser pane. A session created an unpaid Pick'em pool
>   `ZZ TEST 902 - DELETE ME` (30 players, 14-day trial). Wizard quote `$59`;
>   invoice `Base Hosting fee $59.00`, total `$59.00`; the live Stripe page
>   showed `Standard Hosting $59.00`. No "price is out of date" refusal. No
>   card data was entered and nothing was paid. The pool was then deleted in
>   Super Admin and its URL shows `POOL NOT FOUND`.
> - ⚠️ **What that test does not prove.** A matching total with no refusal is
>   also what the old server code would give, so it shows the flow works, not
>   which version answered. Not tested: a real payment, a coupon, the AI
>   Commissioner add-on, the Redeem rows, and the stale-tab refusal (the one
>   path only the new code has).
> - Left behind: one unpaid Stripe checkout session, which expires by itself.
>   Seen and not looked into: the test pool showed "List pool publicly" as
>   on, and the session did not tick that box.
>
> #899 (GA4 measurement, `c8039f39`) touches no functions file.
>
> **Shipped after that, `www` only (nginx). No functions or rules deploy.**
>
> | PR | What | Commit | Live check, measured by a session after Kevin's `www` redeploy |
> |---|---|---|---|
> | #906 | CSP allows the Cloudflare Web Analytics beacon: `https://static.cloudflareinsights.com` in `script-src`, `https://cloudflareinsights.com` in `connect-src`, in all 8 policy copies | `424163fd` | 2026-12-19 about 01:30 UTC, homepage, signed out: both hosts in the enforced and the report-only header; `beacon.min.js` loaded `200`; `POST /cdn-cgi/rum` answered `204`; no console error. Kevin later reported the Cloudflare view "looks like it is working"; no session saw that dashboard. |
> | #909 | nginx answers `404` for dot-file paths (not `/.well-known/`) and `.php` paths | `637dd42c` | 2026-12-20, one US connection, signed out: `/.env`, `/.env.local`, `/.git/config`, `/wp-login.php`, `/xmlrpc.php`, `/index.php/x` answer `404` with a 548-byte nginx page and with CSP, HSTS and `nosniff`; `/`, `/pricing`, `/pool/abc`, `/sitemap.xml` and `/.well-known/api-catalog` still load. |
>
> Notes on those two, so nobody re-derives them:
> - Before #909 those paths answered `200` with the app shell. No secret was
>   ever served. `/config.json` and `*.js.map` paths still answer `200` with
>   the shell; they were out of scope. `/.well-known` with no trailing slash
>   is `404` now.
> - #909 only affects requests that reach nginx. Kevin's Cloudflare blocks
>   non-US traffic with `403` first (Kevin, 2026-12-19).
> - Still in the console after #906, at info level: four report-only notices
>   for inline scripts that Cloudflare adds (Rocket Loader, JavaScript
>   Detections). Nothing is blocked. This is the open item in
>   `docs/security/SECURITY-HARDENING.md` §8.
>
> **Also shipped 2026-12-18, frontend only.**
>
> | PR | What | Commit | Live check |
> |---|---|---|---|
> | #898 | Super Admin Pools: the `CLOSED` badge is readable in the light theme | `3abdb8bf` | `www` redeployed by Kevin; the badge was not viewed live by a session and Kevin did not report on it |
> | #904 | Profile page: the save result shows beside the Save button | `aed49469` | Kevin, on the live site: the profile saved and the message showed at the bottom |
>
> Greptile reviewed none of these; it is paused with no credits.

> ## 🟢 2026-12-14 — **CATCH-UP: EVERYTHING MERGED 2026-12-09 → 2026-12-14 IS LISTED HERE. FUNCTIONS, RULES AND `www` ARE DEPLOYED BY KEVIN'S REPORT, EXCEPT #851, #853 AND #876: NO DEPLOY OF THOSE THREE IS CONFIRMED HERE.**
>
> The next box down (2026-12-13) also records #857, #859, #864, #869, #870 and
> #875. Merge state is read from `git log origin/main` on 2026-12-14. Deploy
> state is **Kevin's report in chat, 2026-12-14**: "merged and deployed" for
> the rules fix and for the three AI fixes, and "the frontend is deployed too"
> for `www`. Nothing was measured against production from the session that
> wrote this, which cannot reach Firebase or `www`.
>
> | PR | What | Ships as | Deploy state |
> |---|---|---|---|
> | #844 | `firestore.rules`: a user cannot set entitlement fields on their own `users/{uid}` at create (payment bypass) | rules | **deployed — Kevin's report** |
> | #863, #871, #873 | AI Commissioner: knows when a pool locks; gets the current week's games and real lock times; keeps the current NFL week until its last game is FINAL | functions (#863 also `src/`) | functions **deployed — Kevin's report**; `www` too |
> | #858 | A pool save never hands `undefined` to `updateDoc()` | `www` | merged 2026-12-10, before the #860 and #861 redeploys the box below records; inferred live from that, not measured |
> | #859 | Removes the Pool Theme picker, which changed nothing | `www` | **deployed — Kevin's report** |
> | #862, #865, #867, #869 | Football Squares pilot route, the Squares guide, shared navigation and footer on both Squares pages, the printable squares sheet | `www` | **deployed — Kevin's report** |
> | #864, #866, #872 | Melee Kit cleanup (the "cleanup PR" the 2026-12-13 box below calls not merged — it merged as #864), the full homepage footer, honest footer link targets | `www` | **deployed — Kevin's report** |
> | #874 | Squares create wizard counts the charity share in the payout total | `www` | **deployed — Kevin's report** |
> | #851, #853 | Aikido first-scan findings (dependencies, `joinPreview` SSRF, gitleaks pin); the `www` container runs as the non-root nginx user | functions and the `www` image | not recorded |
> | #876 | P03: a preview page for the custom football squares generator (`/football-squares-generator/preview/`) | `www` | **not confirmed** — it merged 2026-12-14T05:55Z, after Kevin's deploy report |
> | #830, #789, #854 | qodo is cancelled and Greptile is the trial second reviewer (§2b); the docs skill's status-marker roster and its test; the dead qodo procedure removed from `mmp-qodo-cycle`. All three merged 2026-12-10 UTC | docs, skills and tests | nothing to deploy |
> | #749, #870, #875, #857 | The `mmp-pool-admin` skill; private P03–P26 reviews; codex on the Windows box runs `gpt-5.6-terra`; the `AGENTS.md` restructure (box below) | docs only | nothing to deploy |
>
> **To re-measure `www` instead of relying on the report:** the live site
> serves `/printable-football-squares/` (added by #869) only after a Coolify
> rebuild that includes #869. That route proves nothing about #876, which
> merged later, or about #879, which published the generator at
> `/football-squares-generator/` after this table ends. Check that second
> address for those two.
>
> ⚠️ **HTTP 200 proves nothing at either address.** `nginx.conf` sends an
> unknown path to `/index.html` (`try_files $uri $uri/ /index.html`), so a
> build from before these pages still answers 200 with the app shell. Read the
> page instead: `/printable-football-squares/` must show the heading "Print a
> blank 100-square football sheet", and `/football-squares-generator/` must
> show "Make a custom football squares grid".
>
> **No second reviewer saw any pull request in this table.** Greptile was
> paused with no credits at the time; it reviews again since 2026-12-25
> (`AGENTS.md` §2b).

> ## 🟢 2026-12-13 — **FIVE OPEN PRs MERGED, `www` REDEPLOYED. #856 IS PARKED UNTIL AFTER THE SUPER BOWL. NO FUNCTIONS OR RULES DEPLOY.**
>
> Six pull requests were open and behind `main`. Kevin merged five of them on
> the evening of 2026-12-13 (GitHub stamps the merges 2026-12-14 UTC), each
> with `--squash --admin`, in the order below. ACP board: one activity-log
> entry for the session, and to-do #132 for #856.
>
> | Order | PR | What | Commit on `main` |
> |---|---|---|---|
> | 1 | #859 | Removes the Pool Theme picker, which changed nothing | `74d8537a` |
> | 2 | #869 | Publishes `/printable-football-squares/`, with a sitemap entry | `45fa281f` |
> | 3 | #870 | Private P03–P26 SEO review files under `docs/seo-release/` | `a2106592` |
> | 4 | #875 | codex on the Windows box runs `gpt-5.6-terra` on the ChatGPT login | `3b94db37` |
> | 5 | #857 | `AGENTS.md` is the entry file; `CLAUDE.md` is one line; reasoning in `docs/agent/` | `5a6f0f23` |
>
> **Why that order.** #859, #869 and #870 share no file with any other PR.
> #875 and #857 both changed `CLAUDE.md`: #875 edited the codex text that #857
> moves out. #875 went first because it is small. #857 then took a merge of
> `main`, and the #875 text was moved word for word into
> `docs/agent/codex-review.md`, with `AGENTS.md` §2c updated to match.
>
> **Evidence.**
> - `main` at `5a6f0f23`: 9 of 9 checks `success`, `e2e-playwright` included.
>   All five merge commits are ancestors of `origin/main`.
> - **`www` was redeployed by Kevin in Coolify after the fifth merge.** Measured
>   after it: `/printable-football-squares/` returned 200, the old
>   `/printable-football-squares/preview/` returned 200, the live `sitemap.xml`
>   listed the page, and the live page served `assets/index-CodkSzh1.js` (it
>   was `index-Iz8rP99N.js` in the box below).
> - **No functions deploy and no rules deploy was needed or done.** None of the
>   five PRs changes a file under `functions/` or a line of `firestore.rules`.
>
> **What was NOT checked.**
> - **No second reviewer saw any of the five.** `Greptile Security` returned
>   `neutral` (out of credits) and `Greptile Review` never appeared. Every
>   merge used `--admin`, because branch protection asks for a review.
> - **No codex round ran on the `AGENTS.md` §2c lines written while resolving
>   #857.** They are a short copy of the #875 text.
> - **#869 was merged before its checks finished** on the updated branch.
>   `main` was read green afterwards, at `5a6f0f23`.
> - Nobody looked at the admin screens on `www` to confirm the Pool Theme
>   picker is gone. The new bundle name is the only evidence #859 is live.
>
> **STILL OPEN.**
> - 🟡 **#856 (cost controls Phase 1, rebuilt for Claude) is OPEN and PARKED
>   until after the Super Bowl** (Kevin, 2026-12-09, confirmed 2026-12-13).
>   Raise it again from 2027-02-09. State when parked: head `68f99f75`, 0
>   commits behind `main`, no conflicts, 10 checks pass. **It is not ready to
>   merge:** codex ran 10 rounds and none was clean (the cap in `AGENTS.md` §2c
>   is 10); two fixes have no codex round (the round 10 fix in
>   `functions/src/lib/usageEvents.ts` and the Aikido fix `381f97cb` in
>   `functions/src/aiCommissioner.ts`); no second reviewer saw it. Those rounds
>   ran on `gpt-6.2-sol`, which this box can no longer reach; a new round runs
>   with no `-m` (`AGENTS.md` §2c) and needs Kevin's OK to pass the cap. Before a merge: update
>   the branch and re-check the Claude Haiku prices in
>   `functions/src/lib/priceCatalog.ts`. After a merge, in this order:
>   functions deploy, rules deploy, then two TTL policies (collection groups
>   `provider_usage_events` and `provider_usage_daily`, field `expiresAt`). It
>   changes every paid AI call and every SMS send.
> - **The Melee Kit cleanup PR named in the box below is #864, and it is
>   merged** (`9f991b0c`). That box was written before the merge.
>
> **Cleanup done.** Remote and local branch `fix/hide-theme-picker` (#859)
> deleted. Worktree `pool-update-undefined` removed; it had no uncommitted file
> and no unpushed commit. Its empty folder may still be on the Windows box: a
> program held it open.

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

> ## 📌 2026-12-21 — **TWO OLDER BOXES ARCHIVED. THEIR OPEN ITEMS ARE CARRIED HERE.**
>
> The 2026-12-10 box (agent docs restructured) and the 2026-11-24 box (loop 2,
> the stale-PR pruner) moved verbatim to
> [docs/archive/HANDOFF-HISTORY-2026-11-24-and-2026-12-10.md](docs/archive/HANDOFF-HISTORY-2026-11-24-and-2026-12-10.md).
> What they still held that no later box records:
>
> - **The 2026-08-26 box stays at the bottom, out of date order. The
>   "(latest)" in its heading is not current; later boxes record later
>   deploys.** It carries the one tagged deploy claim that
>   `tests/docs-state-invariants.test.ts` requires this file to hold and to
>   agree with `docs/runbooks/PICKUP-PRESEASON-PILOT.md`; that tagged SHA has
>   not been updated since 2026-08-26.
> - **Two follow-ups from 2026-09-10 have no later record; neither is known to
>   be owed or done:** (1) `npx firebase deploy --only functions,firestore:indexes`
>   from the "New User" box — the 2026-11-17 deploy names functions, `www` and
>   rules, not indexes; (2) the **Backfill Confidence Lock Mode** operation and
>   setting "Donkeys 2026" to Per-Game, from the #687 box.
> - **Not confirmed:** whether anything outside this repo (the global
>   `~/.claude/CLAUDE.md` on the Windows box, auto-memory, scheduled prompts)
>   quotes `CLAUDE.md` text or `HANDOFF.md` line numbers. Kevin is to check on
>   that box.
> - **Loop 2 (stale-PR pruner) runs on schedule.** Measured 2026-12-21: the
>   scheduled runs of `loop-pr-pruner.yml` on 2026-12-18, 12-19 and 12-20 all
>   ended `success`. Its rows are comments on kstruck/MMPoolsV3#806. As of
>   2026-11-24, loops 3–5 were parked and loop 1 had not been run against
>   production; no later box records either changing. Loop 1 runs on the
>   Windows box, read-only, no API key:
>   `node scripts/agent/run-loop.mjs audit-sweep --mode offline`.
> - **Still not measured: whether loop 2's nightly GitHub Actions runs are
>   billed to the Claude plan's promotional credit or to the purchased
>   balance** (`docs/plans/PLAN-LOOPS.md`, "Not yet measured"). It now runs
>   every night, so read the Console billing page across one run.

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
> or `propCards` documents; ~~`tests/e2e` has no playoff picks flow.~~ (Closed
> 2026-12-30 by `tests/e2e/playoff-pool.spec.ts`; `docs/user-flows.md` has the
> flows that are still open.)
>
> **codex:** from 2026-12-03 the Windows box is logged in with an API key and
> reviews run on `-m gpt-6.2-sol` (CLAUDE.md §2c). Rounds are API-billed.
> **SUPERSEDED 2026-12-13:** the box is on the ChatGPT login and reviews run on
> `-m gpt-5.6-terra`; `gpt-6.2-sol` cannot run there (`docs/agent/codex-review.md`
> has both error messages). Rounds are not API-billed.
> **SUPERSEDED AGAIN 2026-12-31:** the ChatGPT login refuses `-m gpt-5.6-terra`
> too. Pass no `-m`; `AGENTS.md` §2c names no model any more.
> **qodo is cancelled** (Kevin, 2026-12-02): §2b and the qodo parts of §2c in
> CLAUDE.md are stale and still owe a docs PR.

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

Boxes from 2026-08-27 through 2026-10-10 are in
[docs/archive/HANDOFF-HISTORY-2026-08-27-to-2026-10-10.md](docs/archive/HANDOFF-HISTORY-2026-08-27-to-2026-10-10.md),
moved verbatim on 2026-12-10, with the same kind of Box index. **Nothing there
is current state either.**

The 2026-12-10 box (agent docs restructured) and the 2026-11-24 box (loop 2)
are in
[docs/archive/HANDOFF-HISTORY-2026-11-24-and-2026-12-10.md](docs/archive/HANDOFF-HISTORY-2026-11-24-and-2026-12-10.md),
moved verbatim on 2026-12-21. Their open items are carried in the 2026-12-21
📌 box above. **Nothing there is current state either.**

## Key documents

`AGENTS.md` is the entry file and routes to everything else. `docs/README.md`
says where each kind of document lives. This section used to carry its own
table; it named plans at paths they left on 2026-09-09, so it was removed
rather than kept as a second catalog.

## Environment / deploy facts (unchanged)

- Coolify dashboard for the `www` app (deployment history, manual rebuild,
  rollback): `http://72.60.68.7:8000/project/ycoooow0g4c08ogso404k8o4/environment/ogs0cg0gg0kcgkgc8sg4c8g4/application/ics4kkww0c8oo0gw4wkg8w4o/deployment`
  — this is the URL other runbooks mean by "the dashboard URL in HANDOFF's box".
- Deploy: `npm --prefix functions ci` first (NOT `install` — it rewrites the lockfile and dirties the tree the deploy packages), then `npx firebase deploy --only functions:… --project gridiron-gamble-uzuqo`. Functions before rules. Frontend = Coolify — **manual trigger only**, pushing to `main` does NOT auto-deploy it (corrects a stale claim that lived here; matches CLAUDE.md + the mmp-deploy-and-operate skill).
- Emulator tests need Java on PATH: `JAVA_HOME=/c/Program Files/Eclipse Adoptium/jdk-21.0.11.10-hotspot`; run `npm --prefix functions run test:emulator`. Unit: `npm --prefix functions test` (410 tests; emulator suite 39).
- **PR review = two reviewers: codex before the PR opens, and the second reviewer `AGENTS.md` §2b names (Greptile, which reviews again since 2026-12-25 with few credits: never hold a small PR for it; qodo was cancelled 2026-12-02).** The commands, the round cap and the stopping rule are in `AGENTS.md` §2b and §2c and are not restated here.
- Untracked strays at root: `PLAN-SECURITY-OBSERVABILITY*.md` (copies of branch-committed files). Harmless; don't commit blindly. **`PLAN-LOOPS.md` is no longer on this list** — it is tracked at `docs/plans/PLAN-LOOPS.md` as of 2026-09-19. If a copy still sits at the root of `D:\march-melee-pools`, diff it against the tracked one and DELETE it: two copies of a loop activation ledger is the bug that file was written to fix.

## Do NOT re-do

Plans are locked + adversarially reviewed (Codex ×4 for the harness; ×5 for profiles/security). Don't re-grill. Don't author Phase-4 edge fixtures without Kevin verifying expectations. Don't arm `nflFinalize.dryRun:false` without dry-run reports. The `sim-` rules backdoors stay until Phase 5 (supervised).
