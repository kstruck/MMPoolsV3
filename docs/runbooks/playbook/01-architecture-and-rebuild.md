# Playbook part 1: architecture and rebuild from scratch

Written 2026-12-31 from the repo at commit d3012270.

How to read this file:

- Every fact comes from a file in this repo. Each section ends with a "Sources:" line.
- "NOT RECORDED IN THE REPO" means the repo does not hold the step or the value. Do not guess it. Ask the present owner, or read it from the live console.
- Several skills under `.claude/skills/` are dated 2026-07-06 and are stale in places. Where a skill and the code disagree, this file follows the code and says so.
- This file never contains a secret value. It gives names only.

---

## 1. What the product is

### 1.1 The product

March Melee Pools (also branded "Gridiron Gamble" for NFL) is a web platform for sports pools. A commissioner creates a pool. Members join the pool and make picks. The platform locks entries, reads scores from ESPN, computes standings and winners, and sends emails.

The public site is `https://www.marchmeleepools.com`. The GitHub repository is `kstruck/MMPoolsV3`. The Firebase project is `gridiron-gamble-uzuqo`.

### 1.2 Pool types

There are seven pool types. The `type` field on a pool document holds one of these values.

| `type` value | What it is | Notes |
|---|---|---|
| `SQUARES` | 100-square football grid | Axis numbers come from a server-side CSPRNG at lock. Options: "4 Sets" (new numbers each quarter), reverse winners, charity off the top, Every-Score-Pays. |
| `BRACKET` | College basketball bracket | NCAA (6 rounds), Big 12 (5 rounds), Big East (4 rounds). Scoring systems: Classic, ESPN, Fibonacci, Custom. Optional upset bonus. |
| `NFL_PICKEM` | Weekly NFL pick'em | Straight up or against the spread. Optional confidence points. Per-game lock or weekly lock. |
| `NFL_SURVIVOR` | NFL survivor | Strikes, mulligans, rebuys, auto-survive, split-pot settlement. |
| `NFL_MARGIN` | NFL margin pool | One team each week. Score is the margin. A missed week scores -14. Five-level tiebreaker cascade. |
| `NFL_PLAYOFFS` | NFL playoff "Rank 'Em" | Rank the 14 playoff teams. Round multipliers x1, x2, x4, x8. |
| `PROPS` | Prop bet sheet | Commissioner grades props. Optional AI grading help that proposes answers and never writes a grade. |

Rule from the bracket engine: never hardcode 6 rounds. Derive `maxRound` from the tournament games. A hardcoded 6 breaks the conference tournaments silently.

Creation gates today, as compile-time constants in `src/config/season.ts`:

| Constant | Value at d3012270 |
|---|---|
| `POOLS_OPEN` | `true` |
| `SQUARES_CREATION_OPEN` | `true` |
| `PLAYOFF_CREATION_OPEN` | `false` |
| `SQUARES_FREE_PROMO` | `true` |
| `NFL_SEASON_POOLS_OPEN` | `false` |

These constants are client-side only. The server gate is `assertPoolCreationAllowed`, which reads `system/config` (see 5.5).

### 1.3 Roles

Every user has exactly one role. The Firebase Auth custom claim `role` is the authority. The field `users/{uid}.role` is a mirror for display and a fallback during the token refresh window.

| Role | What it can do |
|---|---|
| `SUPER_ADMIN` | Site-wide control. No restrictions. |
| `MODERATOR` | Read all users and monetization. Trigger password resets. Send one-off emails. Cannot change billing, roles or pool state. |
| `COMMISSIONER` | Create and manage their own pools. Legacy code value: `POOL_MANAGER`. |
| `MEMBER` | Default on registration. Enter pools and submit picks. Legacy code value: `PARTICIPANT`. |
| `BANNED` | Blocked at the UI and at the server. |

A Co-Commissioner is not a role. It is a per-pool grant on the three NFL season types. The uid sits in the server-owned array `pools/{id}.coManagers` (maximum 3). Only the `setPoolCoCommissioner` callable writes it.

Reason for "claim first": Firestore rules can read the token cheaply. The user document is visible to the client, and its write rules could regress. Nothing security-critical may trust the document alone.

### 1.4 The money model

This rule is load-bearing. Do not propose anything else.

- **Stripe handles commissioner hosting fees only.** A commissioner pays the platform to host a premium pool, or buys a Bundle (a Credit Bundle or an Unlimited Pass). Stripe has been in live mode since 2026-08-30. Test cards decline, and that is correct.
- **Entry fees never touch the platform.** Members pay their commissioner peer-to-peer (Venmo, Zelle, CashApp, PayPal, Google Pay). The platform records the amount and the Paid Status. It moves no money.
- Every prize figure on every screen is an estimate that the commissioner settles. A prize becomes a record only when the commissioner records a Payout Record.
- A pool launches **free** when its expected players are at or below the free-player threshold with no paid add-on. Otherwise it launches on a **trial** that must be paid before the trial ends. One exception: a Squares pool with a configured price of $0 and no paid add-on launches free at any size.
- The free plan holds 10 participants (`FREE_PLAN_PARTICIPANT_CAP` in `shared/freePlanCap.ts`).
- `handleStripeWebhook` is the only writer of paid billing state.
- `enforceBillingStatus` runs each night and moves a pool from trial to grace to locked.

Sources: `CONTEXT.md`, `README.md`, `.claude/skills/mmp-pools-domain-reference/SKILL.md`, `.claude/skills/mmp-product-frontier/SKILL.md`, `.claude/skills/mmp-architecture-contract/SKILL.md`, `docs/bracket-pool-architecture.md`, `docs/NFL_POOLS_README.md`, `src/config/season.ts`, `shared/freePlanCap.ts`.

---

## 2. The stack and the data flow

### 2.1 Overview

```
Browser (React 19 + Vite + TypeScript, src/)
   |  reads: live Firestore subscriptions (Firebase web SDK)
   |  writes that matter: httpsCallable -> Cloud Functions
   |  sign-in: Firebase Auth (email + password, Google)
   v
Firestore  <-->  Cloud Functions, 2nd gen, Node 22, us-central1 (functions/src/)
   rules deny almost all client writes        |
   functions use the Admin SDK and bypass     +--> ESPN scoreboard API (no key)
   the rules                                  +--> Stripe (hosting fees only)
                                              +--> Claude API (AI Commissioner, prop grading help)
                                              +--> Firestore `mail` collection -> Trigger Email extension
                                              +--> Courier (SMS)
                                              +--> Cloud Storage (Auth backup export)

Static site `www`: Docker image (node build stage -> nginx:alpine), run by Coolify, behind Cloudflare.
```

The frontend and the backend fail independently. `www` is nginx in a Docker container on Coolify, behind Cloudflare. Auth, Firestore and callables go from the browser directly to Google. They never cross Cloudflare or nginx.

### 2.2 Frontend

- React 19, TypeScript, Vite 7, Tailwind CSS 3, React Router 8, Zod 4, Recharts, `@sentry/react`.
- `src/firebase.ts` builds the Firebase app from six `VITE_FIREBASE_*` values that Vite inlines at build time.
- Reads are live Firestore subscriptions. Writes that matter are callables. A client `setDoc` or `updateDoc` on a sensitive field is a bug.
- Firestore uses a persistent multi-tab local cache in production. Reason recorded in the code: users make picks on phones in stadiums and bars, where the network is bad. In emulator mode it uses the default in-memory cache, because the persistent cache serves stale reads against the emulator.
- `vite.config.ts` sets the dev server to port 5173 with `strictPort: true`. It defines the `@shared` alias to the repo-root `shared/` folder. It splits two vendor chunks (`vendor-react`, `vendor-firebase`). A `vendor-charts` chunk was removed on purpose after the 2026-08-23 performance audit, because it shipped 132 KB gzip of charts to the landing page.
- `npm run build` runs `tsc -b && vite build`. `npm run prerender` runs `tsx scripts/prerender.ts` and writes per-route HTML for SEO and social crawlers. `npm run build:static` runs both.
- The server clock, not the device clock, drives lock and countdown displays. The client reads it from the unauthenticated `getServerTime` callable. Reason: device clock drift caused wrong countdowns near deadlines.

### 2.3 Firebase Auth

- The code uses two sign-in methods: email with password, and Google (`GoogleAuthProvider`, with popup and redirect).
- The v1 Auth trigger `onUserCreated` (`functions/src/userSync.ts`) creates the `users/{uid}` document. It is the one server-side profile creator.
- A user cannot create their own document with a role other than `MEMBER` or `PARTICIPANT`. A user cannot write `role`, `referralCredits`, `freePoolsAvailable`, `poolCredits`, `activeBundleType` or `bundleExpiresAt` on their own document.
- `setUserRole` is the single role-change callable. It writes the claim, then the document, and revokes refresh tokens on a downward change.
- `syncMyClaims` is a self-only callable. It copies the role in the rules-protected user document into the caller's token.
- **App Check is not active and is enforced nowhere.** `src/firebase.ts` starts App Check only when `VITE_RECAPTCHA_SITE_KEY` is set. That variable must stay unset (see 5.1).

### 2.4 Firestore

- Rules file: `firestore.rules`. Index file: `firestore.indexes.json` (composite indexes and a `fieldOverrides` block).
- The rules use one role check: `isSuperAdmin()`, which tests `request.auth.token.role == 'SUPER_ADMIN'`. All other rules are ownership or membership checks.
- Clients never write `axisNumbers`, `squares`, `participants`, `billing`, `ownerId`, `managerUid`, `createdAt` or `createdBy` on a pool.
- `admin_audit` is append-only and written by functions only. The activity log `users/{uid}/activity` is written by functions only.
- `pools/{poolId}` allows `get` by anyone, for guest links. Private data lives in subcollections.
- Point-in-Time Recovery is enabled with a 7-day window (measured 2026-08-10).
- The database location is not pinned anywhere in the repo. Read it from the live database.

### 2.5 Cloud Functions

- Package: `functions/`. Runtime: Node 22 (`functions/package.json` `engines`). Library: `firebase-functions` v7, using the v2 API.
- Two functions still use the v1 API: `onUserCreated` and `onAnnouncementCreated`.
- Every export goes through `functions/src/index.ts`. A function that is not exported there does not exist in production.
- The first import in `index.ts` is `./lib/globalOptions`, which calls `setGlobalOptions({ maxInstances: 10 })`. Reason: the 2026-08-23 cloud audit found no instance ceiling anywhere. It must stay the first import, because `setGlobalOptions` only affects functions defined after it runs.
- Region: all functions run in `us-central1`. The hostnames in `nginx.conf` and `firebase.json` depend on that.
- About 209 functions are deployed (measured 2026-12-25). Each 2nd-gen function is its own Cloud Run service.
- A full functions deploy fails part-way on the Cloud Run CPU quota (`Quota exceeded for total allowable CPU per project per region`, measured 2026-12-25, 18 of 209 failed). Deploy functions by name until the quota request is approved. The quota request (200,000 to 400,000 milli-vCPU) was not approved as far as `HANDOFF.md` knows.
- Sensitive callables use the shared `validated()` wrapper: a zod schema, a role check and an App Check mode. All declare `monitor`. None declares `enforce`.
- Scheduled jobs that mutate production data ship with a kill-switch that defaults OFF and a dry-run that defaults ON. `autoClosePools` is the reference pattern.

### 2.6 The `shared/` folder and how it reaches functions

`shared/` at the repo root holds the contracts that the client and the functions both use: the pool-type enum, zod schemas, payout rules, the free-plan cap and others.

There are two consumers.

1. **Client.** Vite alias `'@shared'` in `vite.config.ts`, and `"@shared/*"` in `tsconfig.app.json`.
2. **Functions.** `functions/scripts/copy-shared.mjs` deletes `functions/src/shared/`, then copies `shared/` into it. It skips `__tests__`, `dist`, `node_modules`, `tsconfig.json`, `package.json` and `.gitignore`. Every functions script runs it first: `build`, `typecheck`, `test`, `test:emulator`. The root `npm test` runs it too.

Reason for the copy: `tsc` in `functions/` has `rootDir=src`, and `firebase deploy` bundles only the `functions/` folder. Functions cannot import across the package root.

Rules:

- `functions/src/shared/` is generated and gitignored. Never edit it. Edit `shared/` at the repo root.
- `firebase.json` has a `predeploy` hook for functions: `npm --prefix functions run build`. So every deploy copies `shared/` again.
- A bare `tsc` in `functions/` does not run the copy. It fails with `TS2307: Cannot find module './shared/poolTypes'` on a fresh clone, or uses a stale copy.
- On a fresh clone the root test suite fails several files with `Cannot find module '../shared/...'` until the copy runs once. The sign is failed files with zero failed assertions.
- The client and the functions deploy independently. A deployed function carries the `shared/` code from its own deploy date.

### 2.7 The `www` image: Docker, nginx, Coolify, Cloudflare

**Dockerfile, build stage (`node:20-alpine`).**

1. `npm ci --legacy-peer-deps`. Reason: `npm ci` installs from the lockfile, which is the tree CI validated. `npm install` can produce a tree that nothing tested.
2. `COPY . .`. `.dockerignore` keeps out `node_modules`, `.env`, `.env.*`, `*.md`, `docs`, `functions`, `tests`, `.claude`, `.github` and others.
3. Eight build arguments are declared and copied to `ENV`: six `VITE_FIREBASE_*`, `VITE_SENTRY_DSN`, `VITE_SENTRY_REPLAY_SAMPLE_RATE`.
4. Three separate `RUN` steps: `npx tsc -b`, `npx vite build`, `npm run prerender`. Reason: on 2026-08-05 the single `npm run build:static` step died after 21 seconds with no output, and the log could not say which process died. `tests/dockerfile-build-parity.test.ts` fails if these three steps drift from `build:static`.

**Dockerfile, serve stage (`nginx:alpine`).**

1. Copies `dist/` to `/usr/share/nginx/html` and `nginx.conf` to `/etc/nginx/conf.d/default.conf`.
2. Copies `scripts/docker/40-mmp-environment.sh` to `/docker-entrypoint.d/`. The stock entrypoint runs it before nginx starts.
3. Writes `VITE_FIREBASE_PROJECT_ID` to `/etc/nginx/mmp-build-project`, so the start script can refuse a bundle built for one project that runs as another.
4. Runs as the unprivileged `nginx` user (uid 101), with the pid file at `/tmp/nginx.pid`. Reason: Aikido scan, 2026-12-08. Port 80 is kept.
5. A production image gets no other write access. An image built for any project except `gridiron-gamble-uzuqo` is a staging image, and gets write access to the nginx config, `mmp-env` and the site files.

**The start script, `40-mmp-environment.sh`.** It reads `MMP_SITE_ENV` (default `production`) and `MMP_FIREBASE_PROJECT_ID` (default the production id). With nothing set it changes nothing. In staging mode it rewrites the production project id in the nginx config, adds an `X-Robots-Tag: noindex, nofollow` header, writes a deny-all `robots.txt` and removes `sitemap.xml`. It stops the container when the build project and the runtime settings disagree.

**nginx.conf.**

- SPA fallback: `try_files $uri $uri/ /index.html`. `index.html` is `no-store`.
- `.js` and `.css` are content-hashed and cached for one year. Images are cached for seven days.
- Only a successful static file may be cached. An error response is `no-store`. Reason: the 2026-12-03 outage. After a deploy, Cloudflare served cached 404 responses for the new bundles for up to four hours.
- Security headers on every page: CSP, `X-Frame-Options: DENY`, HSTS, `nosniff`, Referrer-Policy, Permissions-Policy, `X-XSS-Protection: 0`. A second header, `Content-Security-Policy-Report-Only`, carries the next policy (the same policy without `script-src 'unsafe-inline'`).
- CSP violation reports go to the `cspReport` Cloud Function.
- The CSP exists in several byte-identical copies in `nginx.conf` and `firebase.json`. `tests/csp-invariants.test.ts` checks them.
- Paths that start with a dot (except `/.well-known/`) and `.php` paths return 404. Reason: measured 2026-12-19, scanner paths such as `/.env` answered 200 with the app shell.
- Social preview: for `/pool/` and `/join/`, only social crawler user agents are sent to the `joinPreview` Cloud Function, by a 418 internal redirect. People get the SPA. The proxy uses a variable `proxy_pass` and Docker's DNS resolver, so an upstream failure cannot stop nginx at start. Do not "fix" the 418.

**Coolify.**

- Coolify is a self-hosted platform on an Ubuntu VPS. It builds the image from the repo `Dockerfile` on the server.
- The dashboard URL of the `www` app is in `HANDOFF.md`, section "Environment / deploy facts". It is an HTTP address on port 8000 of the host.
- The frontend deploys by a **manual** click in the Coolify dashboard. A push to `main` does not deploy it. The setting "Deploy on push (webhooks)" is on, but it cannot fire: the Coolify instance has no domain and GitHub has no webhook for the repo (read 2026-11-19).
- `Actions -> Redeploy` builds the current `main` HEAD. It is roll-forward only.
- Rollback is at: app page -> Operations -> Rollback -> "Roll back to this image". "Images to keep" was raised from 2 to 5 on 2026-08-24.
- The VPS has daily automatic snapshots (recorded 2026-07-21).

**Cloudflare.** It sits in front of `www`. The repo records these facts:

- Cloudflare blocks non-US traffic with 403 (Kevin, 2026-12-19).
- Cloudflare Web Analytics is on. Its beacon host is allowed in the CSP (PR #906).
- Cloudflare adds inline scripts to the page: Rocket Loader and JavaScript Detections. That is why `script-src 'unsafe-inline'` is still in the live policy.
- All other Cloudflare settings: NOT RECORDED IN THE REPO.

**Firebase Hosting.** `firebase.json` still has a `hosting` block and `package.json` still has `deploy:hosting`. Firebase Hosting does **not** serve production `www`. Its rewrites and headers do not apply to the Coolify site.

### 2.8 Stripe

- Code: `functions/src/stripe.ts`. Exports: `createCheckoutSession`, `handleStripeWebhook`, `releaseStaleCouponReservations`.
- Secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.
- `handleStripeWebhook` is an `onRequest` HTTP function. It handles these events: `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed`.
- The server computes the price from `settings/billing_config`. The client price is never trusted.
- Ledger rows are written in the same transaction as the pool change. A ledger failure fails the webhook, and Stripe retries.
- The mock checkout runs only in an emulated environment. In a deployed function an unusable key refuses the payment, and a `mock_` session id can never produce a grant. (The skills `mmp-architecture-contract` and `mmp-config-and-flags` still describe the older behaviour. The code is the authority.)
- Health probe of the webhook endpoint: `400` means healthy (missing or bad signature). `503` means the key is not usable in the deployed function.
- The code cannot tell a test key from a live key. Any `sk_` or `rk_` key is accepted.
- Return URLs are checked against an allowlist of origins in `stripe.ts`.

### 2.9 Sentry

- Client: `src/sentry.ts`. It loads only when `VITE_SENTRY_DSN` is set at build time. The CSP allows `https://*.ingest.us.sentry.io`. Session replay is off unless `VITE_SENTRY_REPLAY_SAMPLE_RATE` is set.
- Server: `functions/src/lib/sentryServer.ts`. It mirrors `monetization_alerts` into Sentry. It does nothing until `SENTRY_DSN` is set for functions. The code comment says that no functions secret is wired for it yet.

### 2.10 The Claude API

- Code: `functions/src/claude.ts`. SDK: `@anthropic-ai/sdk`.
- Secret: `CLAUDE_API_KEY`. The key is named `mmp-ai-commissioner` in the Claude Console.
- Reason for the name: Claude Code reads `ANTHROPIC_API_KEY` from the environment on the developer machine. A key under that name there changes how the developer's own sessions are billed.
- Model: one fixed model id, `claude-haiku-5-5`. A newer model is a code change with its own review.
- The provider was Gemini until 2026-12-06. That day the Gemini prepaid account ran dry, and model discovery had picked a text-to-speech model.
- One try, no SDK retry. 45 seconds for the try, 50 seconds for the whole call. The three commissioner triggers have a 120-second timeout.
- Users: the AI Commissioner triggers (`onWinnerUpdate`, `onAIRequest`, `onWeeklyRecapCreated`) and `suggestPropGrades`.
- Limits of prop grading help: 5 runs per pool, 20 runs per caller per day, 100 runs per day site-wide.
- The Claude Console spend limit and billing settings of the account: NOT RECORDED IN THE REPO.

### 2.11 ESPN data

- No API key. Host: `site.api.espn.com`. Team logos: `a.espncdn.com`.
- NFL: every read goes through one resolver in `functions/src/nflSchedule.ts`. `resolveScoreboardUrls` returns ordered candidates: first `scoreboard?dates=<start>-<end>` from ESPN's own calendar, then `scoreboard?week=N&season=YYYY&seasontype=T`. Reason for the order: the week form ignores `season` (measured 2026-09-15).
- Bracket: `functions/src/espnBracket.ts`. The seed comes only from `curatedRank.current`. Region parsing checks `midwest` before `west`. Team ids are full ESPN display names.
- Jobs: `syncNFLScoresJob`, `nflDeepScoreSweepJob`, `syncGameStatus` (squares), `scheduledBracketSync`, `checkPlayoffScores`, `syncWinProbabilityJob`.

### 2.12 Email

There are two separate email systems.

1. **Transactional email: the Firebase "Trigger Email from Firestore" extension.** Functions write a document to the Firestore `mail` collection. The extension sends it. Its deployed function is `ext-firestore-send-email-processqueue`. A functions deploy does not update it. All app email must go through `sendEmail` in `functions/src/reminders.ts`, because the unsubscribe and category checks are there. Rules block client creates on `mail`. The extension's SMTP provider and sender settings: NOT RECORDED IN THE REPO.
2. **Marketing campaigns: listmonk with AWS SES.** It replaced sender.net in November 2026. It is not connected to the app code. `docs/runbooks/listmonk-email.md` gives the tags that work (`{{ UnsubscribeURL }}`, `{{ TrackView }}`, `{{ TrackLink "..." }}`), the `Blank` template and the send steps. Where listmonk is hosted and how SES is set up: NOT RECORDED IN THE REPO.

The unsubscribe link is signed with an HMAC key that the code generates once and stores in the Firestore document `config/internal`. Unsubscribe checks fail open: broken opt-out infrastructure must never silently stop a deadline email.

### 2.13 SMS

Courier, with the secret `COURIER_AUTH_TOKEN`. Code: `functions/src/notifications/smsService.ts` and `functions/src/lib/opsAlertDispatcher.ts`. With no token the send returns `skipped`, which is a configuration state and not a failure. Member SMS is sent only when `system/config.costControls.sms.enabled` is `true`.

`README.md` also names EmailJS and Twilio. Neither is a dependency in `package.json` or `functions/package.json`.

### 2.14 Analytics

- **GA4.** `src/analytics.ts` holds the measurement id as a constant (`GA_ID`). It loads the Google tag only in a production build, only on the origins `https://www.marchmeleepools.com` and `https://marchmeleepools.com`, never under the emulator and never under a webdriver. It never sends a checkout `session_id` or a `fill` parameter in a page URL.
- **Cloudflare Web Analytics.** Cloudflare injects the beacon. The repo holds only the CSP entries for it.

Sources: `.claude/skills/mmp-architecture-contract/SKILL.md`, `.claude/skills/mmp-build-and-env/SKILL.md`, `.claude/skills/mmp-deploy-and-operate/SKILL.md`, `Dockerfile`, `.dockerignore`, `nginx.conf`, `scripts/docker/40-mmp-environment.sh`, `firebase.json`, `vite.config.ts`, `package.json`, `functions/package.json`, `functions/src/index.ts`, `functions/src/lib/globalOptions.ts`, `functions/scripts/copy-shared.mjs`, `functions/src/stripe.ts`, `functions/src/claude.ts`, `functions/src/lib/sentryServer.ts`, `src/sentry.ts`, `src/firebase.ts`, `src/analytics.ts`, `functions/src/adminClaims.ts`, `functions/src/userSync.ts`, `functions/src/notifications/smsService.ts`, `functions/src/emailPrefs.ts`, `docs/bracket-pool-architecture.md`, `docs/NFL_POOLS_README.md`, `docs/runbooks/listmonk-email.md`, `docs/runbooks/RUNBOOK-SITE-DOWN.md`, `docs/plans/PLAN-AUTO-DEPLOY.md`, `docs/plans/PLAN-BACKUPS-PHASE3.md`, `docs/security/SECURITY-HARDENING.md`, `HANDOFF.md`, `README.md`, `AGENTS.md`.

---

## 3. Repo map

### 3.1 Top-level folders

| Path | What it holds |
|---|---|
| `src/` | The React frontend: components, services, hooks, utils, `firebase.ts`, `sentry.ts`, `analytics.ts`, `config/season.ts`. |
| `functions/` | The Cloud Functions package. `functions/src/` is the code. `functions/scripts/` holds `copy-shared.mjs`, the Firestore rules tests (`*.rules.test.mjs`), and migration and census scripts. The package root holds break-glass scripts such as `setUserAdmin.cjs`. |
| `shared/` | Contracts used by the client and by functions (see 2.6). A standalone package with its own `tsconfig.json` and `package.json`. |
| `tests/` | The root vitest suite (153 entries at d3012270). `tests/e2e/` holds the Playwright specs. `tests/mocks/` holds the mocks that `vite.config.ts` aliases over `firebase-admin`, `firebase-functions` and `stripe`. |
| `scripts/` | Build and operations scripts: `prerender.ts`, `auditGate.mjs`, `scan_secrets.py`, `scanBundle.mjs`, `docsOnly.mjs`, `verifyArchiveRefs.mjs`, diagnostics. |
| `scripts/agent/` | Agent SDK scripts that spend the Claude plan's monthly API credit (`pre-review.mjs`, `run-loop.mjs` and others). Its own npm package. |
| `scripts/docker/` | `40-mmp-environment.sh`, the container start script. |
| `public/` | Static files copied into the site: images, fonts, `robots.txt`, `sitemap.xml`, static guide pages, `api/`, `.well-known/`. |
| `docs/` | All project documents, filed by purpose: `plans/`, `runbooks/`, `backlog/`, `decisions/`, `adr/`, `agent/`, `security/`, `archive/`, `seo-release/`, and loose evergreen references. `docs/README.md` is the index. Nothing in `docs/archive/` is current state. |
| `.claude/` | Claude Code project files. `.claude/skills/` holds the project skills (22 folders at d3012270). `ls .claude/skills/` is the only list. |
| `.agent/skills/` | One older agent skill, `front-end-skill`. |
| `skills/` | One skill, `skill-security-scanner`. |
| `.github/` | `workflows/ci.yml`, `workflows/security-scan.yml`, `workflows/loop-pr-pruner.yml`, `dependabot.yml`, `audit-allowlist.json`. |
| `.husky/` | The pre-commit hook. It runs `python scripts/scan_secrets.py` and warns when a commit stages more than 10 files. |
| `.vscode/` | Editor settings. |

### 3.2 Top-level files

| File | Purpose |
|---|---|
| `AGENTS.md` | The one entry file for every agent: routing and the hard rules. Its section numbers are load-bearing. Never renumber them. |
| `CLAUDE.md` | One line: `@AGENTS.md`. |
| `HANDOFF.md` | The live state: what shipped, what is pending, standing warnings, environment facts. |
| `CONTEXT.md` | The domain glossary. `tests/help-glossary-invariants.test.ts` parses its headings. |
| `README.md` | The product description and setup notes. Some numbers in it are stale: it gives the lint cap as 971 and a test baseline dated 2026-08-31. `AGENTS.md` §2e is the authority. |
| `Dockerfile`, `.dockerignore`, `nginx.conf` | The `www` image. |
| `firebase.json` | Functions source and predeploy hook, Firestore rules and indexes paths, the unused Hosting block, emulator ports. |
| `firestore.rules`, `firestore.indexes.json` | Security rules and composite indexes. |
| `package.json`, `package-lock.json`, `.npmrc` | The root npm tree. `.npmrc` sets `legacy-peer-deps=true` to match the Docker build. |
| `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `tailwind.config.js`, `postcss.config.js`, `playwright.config.ts` | Tool configuration. |
| `.env.example`, `.env.e2e` | The env template, and the committed emulator-only env file. |
| `.gitattributes` | Forces LF line endings (`* text=auto eol=lf`). |
| `LOOP-LOG.tsv` | The log of the automated loops. |
| `PLAN-WIZARD-BUYFLOW-FIXES*.md`, `thanksgiving-squares-final-reminder.html` | A plan and a campaign email that sit at the root. |

There is no `.firebaserc`. No default Firebase project is set. Every Firebase command must pass `--project`.

### 3.3 The three npm trees

| Tree | Manifest | Node | Why it is separate |
|---|---|---|---|
| Root | `package.json` | `>=20` | The frontend, the root test suite, `firebase-tools`, Playwright, ESLint. The Docker build installs this tree only. |
| Functions | `functions/package.json` | `22` | Cloud Functions deploy this folder as its own package. Its dependencies (`stripe`, `@anthropic-ai/sdk`, `@sentry/node`, `firebase-functions`) must not enter the frontend bundle. Root `npm ci` does not install it. |
| Agent scripts | `scripts/agent/package.json` | `>=20` | Holds `@anthropic-ai/claude-agent-sdk`. It is isolated so that the SDK's native binary never enters the frontend build. |

Consequences:

- Install all three. A missing `functions/node_modules` gives `TS2307: Cannot find module 'stripe'` on every functions build and on every deploy.
- The audit gate runs in all three trees. A root-only run looks clean while CI is red.
- The root tree has `firebase-admin` `^13.6.1` and the functions tree has `^12.7.0`. This skew is known. The root copy feeds the operations scripts, and the root tests alias it to a mock.
- The root `tsconfig` does not include `functions/`. `npx tsc -b` can never see a type error in functions code.
- `vite.config.ts` excludes `**/node_modules/**` from vitest. Reason: measured 2026-11-23, vitest collected 32 vendor test files from `scripts/agent/node_modules`.

Sources: repository listing at d3012270, `docs/README.md`, `AGENTS.md`, `package.json`, `functions/package.json`, `scripts/agent/package.json`, `.npmrc`, `.husky/pre-commit`, `.dockerignore`, `.gitignore`, `vite.config.ts`, `.claude/skills/mmp-build-and-env/SKILL.md`.

---

## 4. Accounts and outside services

A new owner needs every account in this table. The table lists only what the repo shows.

| Account or service | Used for | What the repo records |
|---|---|---|
| GitHub | Source, pull requests, CI (GitHub Actions), Dependabot, the ruleset on `main` | Repository `kstruck/MMPoolsV3`. Ruleset id `11714546`. The ruleset must keep "Repository admin" in its bypass list, or every pull request deadlocks. |
| Firebase and Google Cloud | Auth, Firestore, Cloud Functions, Secret Manager, Cloud Scheduler, Cloud Run, Cloud Storage, Cloud Monitoring uptime checks | Project `gridiron-gamble-uzuqo`, region `us-central1`. The runtime identity of the functions holds project `roles/editor` (measured 2026-11-25). Firebase Storage was never turned on. |
| Coolify host (an Ubuntu VPS) | Builds and runs the `www` nginx container | The dashboard URL is in `HANDOFF.md`. The VPS provider: NOT RECORDED IN THE REPO. |
| Cloudflare | Proxy in front of `www`, non-US block, Web Analytics | See 2.7. The account and the DNS records: NOT RECORDED IN THE REPO. |
| Domain registrar | The domains `marchmeleepools.com` and `marchmelee.com` (both are production hosts in `functions/src/lib/siteConfig.ts`) | The registrar: NOT RECORDED IN THE REPO. |
| Stripe | Commissioner hosting fees | Live mode since 2026-08-30. Two secrets. One webhook endpoint (`handleStripeWebhook`). |
| Sentry | Client error tracking. Server alert mirror, not wired | DSN passed as a build argument. Ingest host `*.ingest.us.sentry.io`. |
| Claude Console (Anthropic) | (a) `CLAUDE_API_KEY` for the AI Commissioner. (b) `MMP_AGENT_API_KEY` for the review agent scripts in `scripts/agent/` | Two separate keys. Neither may be named `ANTHROPIC_API_KEY`. |
| OpenAI / ChatGPT | The `codex` CLI, for the required cross-model review before every pull request | On the Windows box the login is the ChatGPT login. See playbook part 4 and `docs/agent/codex-review.md`. |
| Greptile | Second reviewer on pull requests | Free account. Credits renewed 2026-12-25 for one month. Few credits. |
| Aikido | Security scanning | First scan findings were fixed in PRs #851 and #853. The account setup: NOT RECORDED IN THE REPO. |
| qodo | Former second reviewer | CANCELLED 2026-12-02. Do not recreate it. |
| Courier | SMS | Secret `COURIER_AUTH_TOKEN`. |
| Email provider behind the Trigger Email extension | Transactional email | NOT RECORDED IN THE REPO. |
| listmonk and AWS SES | Marketing campaigns | `docs/runbooks/listmonk-email.md`. Hosting: NOT RECORDED IN THE REPO. |
| Google Analytics (GA4) | Site measurement | The measurement id is a constant in `src/analytics.ts`. |
| ESPN | Scores and schedules | No account. No key. |
| Support inbox | `support@marchmeleepools.com` (`functions/src/lib/siteConfig.ts`) | The mail host: NOT RECORDED IN THE REPO. |

Sources: `HANDOFF.md`, `AGENTS.md`, `README.md`, `functions/src/lib/siteConfig.ts`, `functions/src/claude.ts`, `scripts/agent/lib.mjs`, `src/analytics.ts`, `docs/runbooks/listmonk-email.md`, `docs/runbooks/RUNBOOK-SITE-DOWN.md`, `docs/plans/PLAN-BACKUPS-PHASE3.md`, `docs/security/SECURITY-HARDENING.md`, `.github/workflows/`.

---

## 5. Configuration: every variable, build argument, secret and config document

Never write a secret value into a file, a commit, a chat or a log. To inspect an env file, hide the values first:

```powershell
Get-Content .env | ForEach-Object { $_ -replace '=.*', '=<redacted>' }
```

### 5.0 The five configuration planes

| Plane | Where it lives | How it changes | When it takes effect |
|---|---|---|---|
| 1. Client build-time env | `.env.local` or `.env` on a developer machine. Coolify build arguments for production. | Edit the file, or the Coolify dashboard | The next build only. Values are baked into the JavaScript. |
| 2. Functions secrets | Google Secret Manager | `npx firebase functions:secrets:set NAME --project <id>` | After the functions that bind the secret are redeployed. A new secret version is inert until then. |
| 3. Firestore config documents | `system/config`, `settings/*`, `config/*` | Super Admin screens, callables, the console | At once. No deploy. All kill-switches are here for that reason. |
| 4. Client compile-time constants | `src/config/season.ts`, `src/seoConfig.ts`, `src/analytics.ts` | Code change, then a frontend redeploy | The next build. |
| 5. Firestore indexes | `firestore.indexes.json` | `npx firebase deploy --only firestore:indexes --project <id>` | Minutes after the deploy. |

### 5.1 Client build-time variables (`import.meta.env`)

A `VITE_*` value is public by design. Vite puts it into the JavaScript that every visitor downloads. Never give a secret a `VITE_` name.

A build argument is the only way a `VITE_*` value reaches the production bundle. `.dockerignore` excludes `.env` and `.env.*`. A Coolify variable with no matching `ARG` line in the `Dockerfile` is invisible to the build.

| Name | Read by | Dockerfile `ARG` | When it is absent |
|---|---|---|---|
| `VITE_FIREBASE_API_KEY` | `src/firebase.ts` | yes | The Firebase app starts with an undefined value and fails later in a confusing way. Never invent a value. |
| `VITE_FIREBASE_AUTH_DOMAIN` | `src/firebase.ts` | yes | Same. |
| `VITE_FIREBASE_PROJECT_ID` | `src/firebase.ts`. Also written to `/etc/nginx/mmp-build-project` in the image. | yes (declared in both stages) | Same. In the image, an empty record is treated as production, with a warning at container start. |
| `VITE_FIREBASE_STORAGE_BUCKET` | `src/firebase.ts` | yes | Same. Firebase Storage is not in use. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `src/firebase.ts` | yes | Same. |
| `VITE_FIREBASE_APP_ID` | `src/firebase.ts` | yes | Same. |
| `VITE_SENTRY_DSN` | `src/sentry.ts` | yes | Client error tracking is off. The build does not fail. A DSN is a public ingest address. |
| `VITE_SENTRY_REPLAY_SAMPLE_RATE` | `src/sentry.ts` | yes | Session replay stays at the production default of 0. |
| `VITE_SENTRY_ORG_URL` | `src/components/SuperAdminBentoDashboard.tsx` | **no** | The Sentry deep-link in the Super Admin dashboard is hidden. With no `ARG`, a Coolify value cannot reach the bundle. |
| `VITE_USE_FIREBASE_EMULATOR` | `src/firebase.ts`, `src/analytics.ts` | no | Normal mode. Set to `true` only in the committed `.env.e2e`. Never set it in `.env` or in production. |
| `VITE_RECAPTCHA_SITE_KEY` | `src/firebase.ts` | **no** | App Check is skipped, and a production bundle logs `⚠️ SECURITY: App Check is NOT active`. **That warning is the correct, safe state.** |

**Standing warning. Never set `VITE_RECAPTCHA_SITE_KEY` in the Coolify build environment.** App Check took production down on 2026-07-30. Someone set the variable and rebuilt. The site hung on a spinner, seen from two machines on two networks. The rollback was to delete the variable and rebuild. The cause is an open question: the `Dockerfile` declares no `ARG` for this key, so it has no known path into the build. Do not add that `ARG`. Four blockers must all be fixed before App Check can be tried again: register the web app in App Check, create a reCAPTCHA Enterprise key, add the reCAPTCHA hosts to the CSP, add the Docker build argument. `tests/docs-state-invariants.test.ts` fails if this warning leaves `HANDOFF.md`.

`VITE_API_KEY` is gone. It was a Gemini key. Do not bring it back in `.env`, in the `Dockerfile` or in Coolify.

Vite built-ins also in use: `import.meta.env.DEV`, `.PROD`, `.MODE`.

Local files:

- `.env.example` is the template. Copy it to `.env.local` and fill it in. (`.gitignore` ignores `.env`, `.env.*` and `*.local`.)
- `.env.e2e` is committed. It holds placeholders and `VITE_FIREBASE_PROJECT_ID=demo-mmp`. `vite --mode e2e` loads it.

### 5.2 Container runtime variables (set on the Coolify container)

| Name | Read by | When it is absent |
|---|---|---|
| `MMP_SITE_ENV` | `scripts/docker/40-mmp-environment.sh` | `production`. Any value except `production` or `staging` stops the container. |
| `MMP_FIREBASE_PROJECT_ID` | Same script | The production project id. It is required, and must differ from production's, when `MMP_SITE_ENV=staging`. |

Production sets neither. `MMP_NGINX_CONF`, `MMP_HTML_ROOT`, `MMP_ENV_DIR` and `MMP_BUILD_PROJECT_FILE` exist for the test only.

### 5.3 Functions secrets (Secret Manager, `defineSecret`)

| Secret name | Defined in | Used by | When it is absent |
|---|---|---|---|
| `STRIPE_SECRET_KEY` | `functions/src/stripe.ts` | `createCheckoutSession`, `handleStripeWebhook` | In a deployed function, payment is refused and the webhook probe returns 503. A mock checkout is possible only in an emulated environment. |
| `STRIPE_WEBHOOK_SECRET` | `functions/src/stripe.ts` | `handleStripeWebhook` signature check | Webhook events cannot be verified. |
| `CLAUDE_API_KEY` | `functions/src/claude.ts` | The AI Commissioner triggers, `suggestPropGrades` | NOT RECORDED IN THE REPO for the deploy step. At run time an AI request ends in a written `ERROR`. |
| `COURIER_AUTH_TOKEN` | `functions/src/notifications/smsService.ts`, `functions/src/lib/opsAlertDispatcher.ts` | Member SMS, operations alert SMS | The SMS send returns `skipped`. |

`GEMINI_API_KEY` is an old secret. A commit from before 2026-12-06 binds it. Do not delete it while a rollback to before that date is still wanted.

Set or rotate a secret (give the value at the prompt, never on the command line):

```powershell
npx firebase functions:secrets:set STRIPE_SECRET_KEY --project gridiron-gamble-uzuqo
```

Then redeploy the functions that bind it. v2 `defineSecret` binds the secret version at deploy time.

### 5.4 Functions environment variables (`process.env`)

| Name | Read by | Where it is set | When it is absent |
|---|---|---|---|
| `GCLOUD_PROJECT` | `functions/src/lib/siteConfig.ts`, `emailPrefs.ts`, `lib/correlationId.ts`, `lib/sentryServer.ts` | Set by the platform and by the CLI during deploy | The production project id is used. An invalid id throws. |
| `GOOGLE_CLOUD_PROJECT` | `functions/src/lib/correlationId.ts` | Platform | Falls back. |
| `FUNCTIONS_EMULATOR` | `functions/src/lib/siteConfig.ts` | The emulator | Treated as a real deployment. |
| `MMP_SITE_ORIGIN` | `functions/src/lib/siteConfig.ts` | `functions/.env.<projectId>` (Firebase loads that file at deploy). Production sets nothing. | The production origin. **A real project that is not production must set its own origin, or the module throws at load and the deploy fails.** Production's project must not set a different origin. |
| `BUYFLOW_ALLOWED_ORIGINS` | `functions/src/stripe.ts` | NOT RECORDED IN THE REPO | Only the built-in allowlist is used. |
| `SENTRY_DSN` | `functions/src/lib/sentryServer.ts` | Not wired, per the code comment | The server Sentry mirror does nothing. The Firestore document stays the source of truth. |

No `functions/.env*` file is tracked. `.gitignore` ignores `.env` and `.env.*` everywhere.

### 5.5 Firestore config documents

**`system/config`** is the one runtime flag document. It is readable by everyone and writable by a Super Admin. `settingsService.update()` creates it from defaults on the first save. `onSystemConfigWritten` logs every write to the audit trail (`SYSTEM_CONFIG_CHANGED`). When the document is absent, the client uses the defaults in `src/services/settingsService.ts`.

| Field | Read by | When it is absent |
|---|---|---|
| `maintenanceMode` | `functions/src/lib/systemGuards.ts` | `false`. When ON it blocks pool creation, and the callables where it is wired. A read error fails open. |
| `poolTypeFlags.<TYPE>` | `systemGuards.ts` (`assertPoolCreationAllowed`), client `useFeatureFlags` | Missing means enabled (fail open). `false` refuses creation of that type. `tests/feature-flags-parity.test.ts` locks client and server together. |
| `autoClose.enabled`, `.dryRun` | `functions/src/autoClosePools.ts` | The job does nothing unless `enabled === true`. It is a dry run unless `dryRun === false`. A read error means disabled. |
| `authBackup.enabled`, `.dryRun`, `.bucket` | `functions/src/authBackup.ts` | Off unless `enabled === true`. Dry run unless `dryRun === false`. No valid bucket name means nothing is written. |
| `nflSpreadLock.enabled` | `functions/src/nflSpreadFreeze.ts`, `nflSchedule.ts` | The spread freeze does nothing unless `true`. |
| `nflAutoScore` | `functions/src/nflAutoScore.ts`, `nflPools.ts` | The live scorer ships OFF. |
| `nflLockWatch.enabled`, `.dryRun` | `functions/src/nflLockWatch.ts` | Off unless `true`. Dry run unless `false`. |
| `nflDeepSweep.enabled`, `.dryRun` | `functions/src/nflSchedule.ts` | Off unless `true`. Dry run unless `false`. |
| `nflFinalize.enabled`, `.dryRun`, `.liveSeasonTypes` | `functions/src/nflFinalize.ts` | Off unless `true`. **`dryRun: false` alone keeps it dry.** A live run also needs a non-empty `liveSeasonTypes`. |
| `nflFrozenSpreadBackfill.enabled` | `functions/src/migrations/backfillFrozenSpreads.ts` | The callable is refused unless `true`. |
| `monetizationAlerts.enabled`, `.dryRun` | `functions/src/monetizationAlerts.ts` | Off unless `true`. Dry run unless `false`. |
| `couponSweep` | `functions/src/stripe.ts` (`releaseStaleCouponReservations`) | `index.ts` records "dry-run + kill-switch". Read the code before arming it. |
| `backfillPools.enabled` | `functions/src/backfill.ts` | Live runs are refused unless `true`. Dry runs are always allowed. |
| `poolPasswordMigration.enabled` | `functions/src/migrations/migratePoolPasswords.ts` | Skipped unless `true`. |
| `propGradeSuggest.enabled` | `functions/src/propGradeSuggest.ts` | **On** unless `false`. A read error is OFF. |
| `healthAlerts.enabled` | `functions/src/adminHealth.ts` | **On** unless `false`. When off, the snapshot is still saved and paging stops. |
| `costControls.sms.enabled` | `functions/src/lib/costControls.ts` | Member SMS is off unless explicitly `true`. A read error fails closed. Cached for 60 seconds. |
| `opsAlerts` | `functions/src/lib/opsAlertDispatcher.ts` | Read the code for the fields. |
| `squaresWinners.paused` | `functions/src/lib/squaresPause.ts` | Running. `true` is the emergency stop for squares winner records. |
| `currentSeason`, `propCategories`, `loyaltyTiers`, `tickerDurationSec` | Client | Defaults in `settingsService.ts` (`currentSeason: 2026`). |
| `enableBracketPools` | Nothing | Legacy dead flag. Do not wire new logic to it. |

The production values of these fields are runtime data. They are not in the repo. Read them in Super Admin, or in the Firestore console. One recorded production fact: `authBackup` is armed with bucket `mmpools-auth-backups` (inferred from the job log, 2026-11-25, not read from the document).

**Other config documents.**

| Document | Purpose | Writer | When it is absent |
|---|---|---|---|
| `settings/billing_config` | Prices, tiers, packages, coupons rules, `gracePeriodDays`, `trialDays`. The single billing authority (ADR-0001). | Only the `adminSaveBillingConfig` callable (Super Admin Billing panel). Rules make it server-only. | The quote engine throws: "settings/billing_config is missing or malformed — re-save it from the Super-Admin Billing panel." `enforceBillingStatus` logs a warning and uses defaults. |
| `settings/referral_config` | Referral rewards | `adminSaveBillingConfig` | Defaults in `functions/src/referral.ts`. |
| `config/playoffs` | Global NFL playoff config (the 14 teams) | Super Admin -> Pools -> Playoffs. A write fires `onPlayoffConfigUpdate`, which syncs every playoff pool. Treat an edit as a production data change. | NOT RECORDED IN THE REPO files read for this section. |
| `config/internal` | The unsubscribe HMAC key | Generated once by `functions/src/emailPrefs.ts`. Server-only. | Generated on first use. |
| `system/playoff_results` | Global playoff results | `updateGlobalPlayoffResults`, `checkPlayoffScores` | — |
| `system/heartbeats`, `system/scoreSync`, `health/latest` | Job heartbeats and health snapshots (state, not settings) | Functions | — |
| `stats/global`, `admin_stats/revenue` | Aggregates (state, not settings) | Functions | Recompute with `recalculateGlobalStats` and `recomputeRevenue`. |

Note: `mmp-config-and-flags` §7 and `mmp-architecture-contract` §6 still describe a "billing config split-brain" (`config/billing_config`). The code at d3012270 reads `settings/billing_config` in `functions/src/billing.ts`, and its comment records the old read as a fixed bug.

### 5.6 Developer machine and agent variables

| Name | Read by | Notes |
|---|---|---|
| `JAVA_HOME` | `playwright.config.ts` | It prepends `<JAVA_HOME>\bin` to `PATH` for the emulator process. |
| `CI` | `playwright.config.ts`, `tests/e2e/global-setup.ts` | Set by GitHub Actions. |
| `MMP_AGENT_API_KEY` | `scripts/agent/lib.mjs` | The Claude key for the optional pre-review and the loops. Never put it in `ANTHROPIC_API_KEY`. |
| `OPENAI_API_KEY` | The `codex login --with-api-key` command in `AGENTS.md` §2c | Cloud container only. |
| `GOOGLE_APPLICATION_CREDENTIALS`, `GCLOUD_PROJECT`, `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `MIGRATION_ABORT` | Operations scripts under `scripts/` | Read each script before you run it. |
| `functions/service-account.json` | `functions/setUserAdmin.cjs`, `inspectPool.cjs`, `backfillBracketParticipants.cjs` | A service account key file. `.gitignore` ignores `*service-account*.json`. Never commit it. |

### 5.7 Constants that work as configuration

These are literals in code. A new site or a new project must change them (see 7.2).

- `src/config/season.ts`: the creation gates in 1.2, `SEASON_TIMEZONE`, `NFL_KICKOFF_MS`, `SUPER_BOWL_MS`, `SUPER_BOWL_NUMERAL`.
- `src/seoConfig.ts`: `SITE_URL`.
- `src/analytics.ts`: `GA_ID` and the two allowed origins.
- `functions/src/lib/siteConfig.ts`: `PRODUCTION_SITE_ORIGIN`, `PRODUCTION_PROJECT_ID`, `SUPPORT_EMAIL`, `PRODUCTION_HOSTS`.
- `functions/src/claude.ts`: `CLAUDE_MODEL`.

Sources: `.env.example`, `.env.e2e`, `Dockerfile`, `.dockerignore`, `.gitignore`, `scripts/docker/40-mmp-environment.sh`, `src/firebase.ts`, `src/sentry.ts`, `src/analytics.ts`, `src/components/SuperAdminBentoDashboard.tsx`, `src/services/settingsService.ts`, `src/types/index.ts`, `src/config/season.ts`, `functions/src/stripe.ts`, `functions/src/claude.ts`, `functions/src/lib/siteConfig.ts`, `functions/src/lib/sentryServer.ts`, `functions/src/lib/costControls.ts`, `functions/src/lib/systemGuards.ts`, `functions/src/lib/opsAlertDispatcher.ts`, `functions/src/authBackup.ts`, `functions/src/autoClosePools.ts`, `functions/src/backfill.ts`, `functions/src/billing.ts`, `functions/src/monetizationAlerts.ts`, `functions/src/nflFinalize.ts`, `functions/src/nflLockWatch.ts`, `functions/src/nflSchedule.ts`, `functions/src/nflSpreadFreeze.ts`, `functions/src/propGradeSuggest.ts`, `functions/src/adminHealth.ts`, `functions/src/emailPrefs.ts`, `functions/src/migrations/`, `functions/src/index.ts`, `scripts/agent/lib.mjs`, `playwright.config.ts`, `.claude/skills/mmp-config-and-flags/SKILL.md`, `.claude/skills/mmp-deploy-and-operate/SKILL.md`, `HANDOFF.md` ("Standing warnings"), `docs/security/SECURITY-HARDENING.md`, `AGENTS.md`.

---

## 6. Local developer setup on Windows, from zero

All commands are for PowerShell 5.1. Run one command at a time.

### 6.1 Tools and versions

| Tool | Version the repo records | Needed for |
|---|---|---|
| Git | Not pinned | Everything. |
| Node.js | Root `engines`: `>=20`. Functions `engines`: `22`. CI uses 20 for build and lint and 22 for emulator and e2e jobs. The Docker build uses `node:20-alpine`. Use 22 to match the functions runtime. | Everything. |
| npm | 11. CI runs `npm install -g npm@11` before the audit. npm 10 audits against a retired endpoint. | Installs and the audit gate. |
| Java | Temurin 21 (CI). `HANDOFF.md` records `jdk-21.0.11.10-hotspot` in `C:\Program Files\Eclipse Adoptium\` on the present machine. | The Firestore and Auth emulators only: emulator tests, rules tests, Playwright. |
| Python | Version not recorded. `python` must be on `PATH`. | Commits. The pre-commit hook runs `python scripts/scan_secrets.py`. |
| firebase-tools | `^15.28.1`, a root devDependency. Do not install it globally. Always run `npx firebase`. | Emulators and deploys. |
| GitHub CLI (`gh`) | Not pinned. Install steps: NOT RECORDED IN THE REPO. | Pull requests and the ruleset checks. |
| codex CLI | Not pinned. Install steps: NOT RECORDED IN THE REPO. | The required cross-model review (`AGENTS.md` §2c). |
| Playwright Chromium | The version of `@playwright/test` in `package.json`. | End-to-end tests. |

### 6.2 Steps

**Step 1. Check the tools.**

- Where: any PowerShell window.
- Commands:

```powershell
node --version
```

```powershell
npm --version
```

```powershell
python --version
```

```powershell
java -version
```

- When it works: Node prints `v22.x` (or `v20.x`). npm prints `11.x`. Python prints a version. Java prints version 21.
- When it does not: install the missing tool. If npm prints `10.x`, run `npm install -g npm@11`. If only `py` or `python3` works, make `python` resolve; the commit hook needs that exact name.

**Step 2. Clone the repository.**

- Where: any PowerShell window.
- Command:

```powershell
git clone https://github.com/kstruck/MMPoolsV3.git D:\march-melee-pools
```

- When it works: git prints `Cloning into 'D:\march-melee-pools'...` and ends without an error.
- When it does not: check your GitHub access to `kstruck/MMPoolsV3`.

**Step 3. Go to the repo root.**

```powershell
cd D:\march-melee-pools
```

**Step 4. Install the root tree.**

- Where: `D:\march-melee-pools`.
- Command:

```powershell
npm ci
```

- When it works: npm prints `added <N> packages`. The `prepare` script runs `husky`, which installs the git hooks.
- When it does not: read the first error. `.npmrc` already sets `legacy-peer-deps=true`. Do not use `npm install` in its place: it can rewrite the lockfile.

**Step 5. Install the functions tree.** Do not skip this step.

- Where: `D:\march-melee-pools`.
- Command:

```powershell
npm --prefix functions ci
```

- When it works: npm prints `added <N> packages`.
- When it does not: read the first error. If you skip this step, every functions build and every deploy fails with `error TS2307: Cannot find module 'stripe'`.

**Step 6. Install the agent scripts tree.**

- Where: `D:\march-melee-pools`.
- Command:

```powershell
npm --prefix scripts/agent ci
```

- When it works: npm prints `added <N> packages`.
- When it does not: the main gates still run. Only the optional pre-review, the loops and the third audit tree need this install.

**Step 7. Copy `shared/` into functions once.**

- Where: `D:\march-melee-pools`.
- Command:

```powershell
node functions/scripts/copy-shared.mjs
```

- When it works: it prints `[copy-shared] <...>\shared -> <...>\functions\src\shared`.
- When it does not: check that you are at the repo root.

**Step 8. Create the local env file.**

- Where: `D:\march-melee-pools`.
- Command:

```powershell
Copy-Item .env.example .env.local
```

- Then open `.env.local` in an editor and fill in the six `VITE_FIREBASE_*` values. Get them from the Firebase console: project `gridiron-gamble-uzuqo` -> Project settings -> Your apps -> the web app config. Or get them from the present owner.
- Leave `VITE_RECAPTCHA_SITE_KEY` empty. Leave `VITE_USE_FIREBASE_EMULATOR` empty.
- When it works: `git status --short` shows nothing for `.env.local` (it is ignored).
- When it does not: never invent a value. With wrong values the app starts against garbage and fails later.

**Step 9. Start the dev server.**

- Where: `D:\march-melee-pools`.
- Command:

```powershell
npm run dev
```

- When it works: Vite prints a local address, and the app opens at `http://localhost:5173`.
- When it does not: `Port 5173 is already in use` means a stale Vite process, perhaps from another checkout. Find it and stop it:

```powershell
Get-NetTCPConnection -LocalPort 5173 | Select-Object OwningProcess
```

```powershell
Stop-Process -Id <the process id from the line above>
```

Never reuse another checkout's server. That once made a whole e2e suite test the wrong code.

**Step 10. Run the gates once, to prove that the environment matches CI.** `AGENTS.md` §2e is the authority for this list. Playbook part 4 explains each gate.

- Where: `D:\march-melee-pools`. Run each command by itself.

```powershell
npx vitest run
```

```powershell
npm --prefix functions test
```

```powershell
npx tsc -b
```

```powershell
npm run build
```

```powershell
npm --prefix functions run typecheck
```

```powershell
npm --prefix functions run build
```

```powershell
npm run lint:ratchet
```

- When it works: each command ends with exit code 0. Check with `$LASTEXITCODE` after each one.
- When it does not: N failed test files with 0 failed assertions means that step 7 did not run. A failure of `tests/addon-purchase.test.ts` in a reused worktree means CRLF line endings; see `mmp-build-and-env` §7.

**Step 11. Set Java for the emulators.**

- Where: the PowerShell window that will run the emulators. Use PowerShell, not Git Bash: under Git Bash, node cannot find `java` and the emulator fails silently.
- Command (use your own JDK folder):

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.11.10-hotspot"
```

- Then put that JDK first on `PATH` for this window. The emulator scripts in `functions/package.json` start `java` by name; they do not read `JAVA_HOME` (only `playwright.config.ts` does):

```powershell
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
```

- When it works: `java -version` (the bare name) prints version 21.
- When it does not: `java` is not found, or it prints an older version. Install Temurin 21, set `JAVA_HOME` to its folder, and run the `PATH` line again.

**Step 12. Run the emulator suite and the rules suite.**

- Where: `D:\march-melee-pools`, in the window from step 11.

```powershell
npm --prefix functions run test:emulator
```

```powershell
npm --prefix functions run test:rules
```

- When it works: each ends with exit code 0. Both use the fake project `demo-mmp`. They never touch the real project.
- When it does not: `Could not start emulator hub, port taken` means that another run holds port 4400 or 8080. That is a collision, not a red gate. Wait and run again. Do not run the two suites at the same time.

Emulator ports (`firebase.json`): Auth 9099, Functions 5001, Firestore 8080, Hub 4400, Emulator UI 4000.

**Step 13. Install the Playwright browser.**

- Where: `D:\march-melee-pools`.
- Command:

```powershell
npx playwright install chromium
```

- When it works: Playwright downloads Chromium, or reports that it is already installed.
- When it does not: read the error. CI uses `npx playwright install --with-deps chromium` on Linux.

**Step 14. Run the end-to-end tests.**

- Where: `D:\march-melee-pools`, in the window from step 11.
- Command:

```powershell
npx playwright test
```

- When it works: Playwright starts two servers by itself: the emulators (Auth, Functions, Firestore, project `demo-mmp`) and `vite --mode e2e` on port 5199. Then it runs the specs with one worker and prints a pass list.
- When it does not: a generic `internal` callable error at the start means that the functions emulator was still loading; run again. Registration that silently does nothing means a weak password: the Auth emulator enforces a password policy. Never wait on `networkidle`: Firestore keeps a channel open.

**Step 15. Optional: a browsable local stack with no production contact.**

- Window 1, at `D:\march-melee-pools`, with `JAVA_HOME` set:

```powershell
npm --prefix functions run build
```

```powershell
npx firebase emulators:start --only auth,functions,firestore --project demo-mmp
```

- Window 2, at `D:\march-melee-pools`:

```powershell
npm run dev:e2e
```

- When it works: the app is at `http://localhost:5199` and the Emulator UI is at `http://localhost:4000`.

**Step 16. Sign in the command-line tools.** The repo does not record these steps: NOT RECORDED IN THE REPO. The commands that the repo uses assume that `npx firebase` is signed in to an account with access to the project, that `gh` is signed in to GitHub, and that `codex login status` reports a login.

### 6.3 Rules for a working checkout

- New parallel work goes in its own git worktree. One worktree per branch.
- Never `git reset --hard` or `git clean` in `D:\march-melee-pools`. It is the main checkout, and other sessions leave uncommitted work in it.
- Never use `git stash` across worktrees. The stash stack is shared by every worktree.
- Never commit with `--no-verify`. The hook is the secret scanner.
- In a worktree, install the dependencies (`npm ci`, `npm --prefix functions ci`) before any gate. A worktree does not inherit `.env.local`; copy it.
- `npx firebase` works from the main checkout. From a directory with no root `node_modules` it fails with "could not determine executable to run".

Sources: `.claude/skills/mmp-build-and-env/SKILL.md`, `README.md`, `AGENTS.md`, `HANDOFF.md`, `package.json`, `functions/package.json`, `scripts/agent/package.json`, `.npmrc`, `.env.example`, `.husky/pre-commit`, `.gitignore`, `firebase.json`, `playwright.config.ts`, `.github/workflows/ci.yml`, `.github/workflows/security-scan.yml`, `functions/scripts/copy-shared.mjs`.

---

## 7. Rebuild from scratch

### 7.1 Two ways to rebuild

| Case | What you do |
|---|---|
| A. You take over the existing project `gridiron-gamble-uzuqo` and the existing domain | Get owner access to every account in section 4. Then use sections 5 and 6. No code changes. |
| B. You build a new system on new accounts, with a new Firebase project id and perhaps a new domain | Do every step in 7.3. First do 7.2: the production identity is written into the code as literals. |

### 7.2 Case B only: the production identity is hardcoded

**NOT RECORDED IN THE REPO: a procedure to change the production project id or the production domain.** The repo supports one production project and, since PLAN-AUTO-DEPLOY Phase 1a, a staging project beside it. It does not support a second production.

What happens if you deploy the unchanged code to a new project:

- **Functions.** `functions/src/lib/siteConfig.ts` throws at module load when the project is not `gridiron-gamble-uzuqo` and `MMP_SITE_ORIGIN` is unset or points at a production host. The deploy fails. With `MMP_SITE_ORIGIN` set in `functions/.env.<projectId>` to your own origin, the deploy works.
- **The `www` image.** An image built for another project id is a staging image. The container refuses to start unless `MMP_SITE_ENV=staging` and `MMP_FIREBASE_PROJECT_ID=<your id>` are set. In staging mode the site sends `noindex`, serves a deny-all `robots.txt` and has no `sitemap.xml`.
- **Analytics.** GA4 loads only on the two `marchmeleepools.com` origins.

So a real second production needs code changes. These files hold the literals (found by search at d3012270):

| Literal | Files |
|---|---|
| Project id `gridiron-gamble-uzuqo` | `functions/src/lib/siteConfig.ts`, `scripts/docker/40-mmp-environment.sh`, `Dockerfile`, `nginx.conf` (10 places: CSP, report endpoint, the `joinPreview` proxy host), `firebase.json` (3 places), `package.json` (`deploy:backend`), `functions/setUserAdmin.cjs`, `functions/reinit_big12.js`, `public/.well-known/api-catalog`, `public/api/docs.html`, `public/api/openapi.json`, `public/auth.md`, several scripts under `scripts/` and `functions/scripts/`, `.github/workflows/ci.yml` |
| Site origin `marchmeleepools.com` | `functions/src/lib/siteConfig.ts`, `functions/src/stripe.ts`, `functions/src/cspReport.ts`, `src/seoConfig.ts`, `src/analytics.ts`, `src/components/SEO.tsx`, `ContactPage.tsx`, `PrivacyPage.tsx`, `TermsPage.tsx`, `HowItWorksPage.tsx`. The files under `public/` were not searched for this literal: search them too. |
| GA4 measurement id | `src/analytics.ts` |
| Support email | `functions/src/lib/siteConfig.ts` |

Tests pin these literals: `functions/src/__tests__/siteConfig.test.ts`, `tests/site-environment-invariants.test.ts`, `tests/csp-invariants.test.ts`. They fail when a literal changes in one place only. Treat the change as a plan-gated change (`mmp-change-control`): it touches authorization and production.

### 7.3 Steps

Run every command from the main checkout root, after section 6. `<PROJECT_ID>` is your Firebase project id. Each console step that the repo does not record is marked.

**Step 1. Create the Firebase project.**

- Where: the Firebase console.
- NOT RECORDED IN THE REPO: the creation steps, the billing plan, and the Firestore location. What the repo does record: functions are 2nd gen in `us-central1`; the database location of the existing project is not pinned in the repo and must be read from the live database:

```powershell
npx firebase firestore:databases:get "(default)" --project gridiron-gamble-uzuqo --json
```

- When it works: the JSON holds `locationId`.
- Register a web app in the project. Record its six config values for step 9. NOT RECORDED IN THE REPO: the console clicks.

**Step 2. Enable the Auth providers.**

- Where: Firebase console -> Authentication -> Sign-in method.
- Enable **Email/Password** and **Google**. The code uses these two (`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `GoogleAuthProvider`).
- NOT RECORDED IN THE REPO: the authorized domains list, the email templates and the password policy of the live project. The CSP allows `https://<PROJECT_ID>.firebaseapp.com` and `https://accounts.google.com` as frame sources for sign-in.
- Capture the password hash parameters of the project now and record where you keep them. Without them a restored Auth export has no working passwords (`PLAN-BACKUPS-PHASE3.md` Step 6d.0).

**Step 3. Create the Firestore database.**

- Where: Firebase console -> Firestore.
- NOT RECORDED IN THE REPO: the mode and location clicks.
- Then enable Point-in-Time Recovery. `PLAN-BACKUPS-PHASE3.md` Step 2 gives the console path and the gcloud command.

**Step 4. Deploy the Firestore rules and indexes.**

```powershell
npx firebase deploy --only firestore:rules --project <PROJECT_ID>
```

```powershell
npx firebase deploy --only firestore:indexes --project <PROJECT_ID>
```

- When it works: each ends with `Deploy complete!`. Indexes take minutes to build.
- When it does not: read the error. An index deploy reconciles against the file and can delete indexes in the project it targets. Always pass `--project`.
- Note: on the live system the order is functions before rules. On an empty project there is no live client, so rules first is safe.

**Step 5. Set the secrets.**

```powershell
npx firebase functions:secrets:set STRIPE_SECRET_KEY --project <PROJECT_ID>
```

```powershell
npx firebase functions:secrets:set STRIPE_WEBHOOK_SECRET --project <PROJECT_ID>
```

```powershell
npx firebase functions:secrets:set CLAUDE_API_KEY --project <PROJECT_ID>
```

```powershell
npx firebase functions:secrets:set COURIER_AUTH_TOKEN --project <PROJECT_ID>
```

- Type or paste each value at the prompt. Never put a value on the command line or in a file.
- `STRIPE_WEBHOOK_SECRET` comes from step 11. Set a first value now and replace it after step 11, then redeploy `handleStripeWebhook`.
- When it works: the CLI reports a new secret version.
- When it does not: the Secret Manager API may need to be enabled. NOT RECORDED IN THE REPO.

**Step 6. Set the functions site origin (Case B only).**

- Create the file `functions/.env.<PROJECT_ID>` with one line: `MMP_SITE_ORIGIN=https://<your site host>`. Use a bare https origin, with no path.
- This file is ignored by git. It holds no secret.
- When it works: step 7 does not throw `Project <id> is not production: set MMP_SITE_ORIGIN ...`.

**Step 7. Deploy the functions.**

```powershell
npm --prefix functions ci
```

```powershell
npm --prefix functions run build
```

- Then deploy **by name, a few functions per command**. A full `--only functions` deploy starts about 209 services at once and fails on the CPU quota of a project (200,000 milli-vCPU in `us-central1` on the existing project).

```powershell
npx firebase deploy --only functions:<nameA>,functions:<nameB>,functions:<nameC> --project <PROJECT_ID>
```

- The list of names is every export in `functions/src/index.ts`.
- When it works: the CLI names each function and ends with `Deploy complete!`. A scheduled function gets its Cloud Scheduler job on its first deploy.
- When it does not: a name under `Failed to update function` was not deployed; send it again. `Container Healthcheck failed` with four minutes of silence in the log is an infrastructure flake: wait about 10 minutes and retry the failed names only (`mmp-deploy-and-operate` §1c).
- Verify:

```powershell
npx firebase functions:list --project <PROJECT_ID>
```

- NOT RECORDED IN THE REPO: the Google Cloud APIs to enable on a new project, and the IAM bindings (the repo records one past fault: a missing `roles/run.invoker` binding made a scheduled job look armed and never fire).

**Step 8. Install the email extension.**

- Install the Firebase extension "Trigger Email from Firestore". Point it at the collection `mail`.
- NOT RECORDED IN THE REPO: the extension version, the SMTP provider, the SMTP connection settings, the default FROM address and the region. Read them from the live project's Extensions page.
- When it works: a function named `ext-firestore-send-email-processqueue` is in `functions:list`, and a document added to `mail` is sent.

**Step 9. Build and host the `www` image in Coolify.**

1. In Coolify, add a new resource of type "Git Repository".
2. Choose the repository and the `main` branch.
3. Build pack: **Dockerfile**.
4. Add the build arguments: the six `VITE_FIREBASE_*` values, and optionally `VITE_SENTRY_DSN` and `VITE_SENTRY_REPLAY_SAMPLE_RATE`. **Do not add `VITE_RECAPTCHA_SITE_KEY`.** Check each value for a trailing space or a pasted duplicate: a July 2026 note recorded a malformed `VITE_FIREBASE_STORAGE_BUCKET` and a doubled `VITE_FIREBASE_AUTH_DOMAIN` in the live Coolify environment. Kevin checked both on 2026-12-31 and reported them fine.
5. Case B only: set the runtime variables `MMP_SITE_ENV=staging` and `MMP_FIREBASE_PROJECT_ID=<PROJECT_ID>`, unless you changed the literals in 7.2.
6. Map the container's port 80 to the domain.
7. On the Rollback page, set "Images to keep" to 5.
8. Click "Deploy".

- When it works: the deployment shows the commit SHA of `main`, and this command prints a bundle name:

```powershell
curl.exe -s https://<your site host>/ | Select-String "index-[A-Za-z0-9_-]*\.js"
```

- When it does not: the container log line `40-mmp-environment: ...` names a project mismatch. A build failure names its layer: `tsc -b`, `vite build` or `prerender`.
- NOT RECORDED IN THE REPO: how to install Coolify on a VPS, the VPS size, the Coolify version in use today other than "v4.3.10" on 2026-08-24, the TLS setup between Cloudflare and the host, and the VPS snapshot setup.

**Step 10. Put Cloudflare in front.**

- NOT RECORDED IN THE REPO: the DNS records, the proxy mode, the TLS mode, the cache rules and the firewall rule.
- What the repo records about the live setup: non-US traffic is blocked with 403; Web Analytics is on; Rocket Loader and JavaScript Detections add inline scripts.
- The origin already sends `no-store` on error responses and on `index.html`, so Cloudflare must not cache them.
- After every `www` deploy, check that the new hashed bundle answers 200 through Cloudflare (the 2026-12-03 outage).

**Step 11. Create the Stripe webhook.**

- Where: the Stripe dashboard.
- Endpoint: the HTTP function `handleStripeWebhook`. The repo shows function hosts of the form `https://us-central1-<PROJECT_ID>.cloudfunctions.net/<functionName>` (see `nginx.conf`). Read the exact URL from the Firebase console or from `functions:list`.
- Events that the code handles: `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed`.
- Put the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET` (step 5), then redeploy `handleStripeWebhook`.
- When it works: a request with no signature gets `400`. `503` means the Stripe key is not usable in the deployed function.
- NOT RECORDED IN THE REPO: the dashboard clicks, the API version and the Stripe account settings. The code does not use Stripe products or price ids from the dashboard for pool prices: the server computes the price from `settings/billing_config`.

**Step 12. Create the first Super Admin.**

The app has no self-service path to Super Admin. `setUserRole` needs a caller who is already a Super Admin. The break-glass script is the recorded path.

1. Open the site and register an account. `onUserCreated` creates `users/{uid}` with the default role.
2. Find the account's UID in Firebase console -> Authentication.
3. Create a service account key for the project and save it as `functions/service-account.json`. It is ignored by git. 🛑 It is NOT ignored by a deploy: the `functions.ignore` list in `firebase.json` does not name it, so a `firebase deploy` of functions that runs while the file is there can upload this long-lived private key inside the functions source. So: run NO deploy between this step and step 7, do steps 4 to 7 in one sitting, and check afterwards that the file is gone (`Test-Path functions\service-account.json` must print `False`). The script reads the key only from that path. Audit finding F27 asks for the script to take a key from outside the checkout and for the ignore list to name the file. NOT RECORDED IN THE REPO: which role the key needs. Without this file the script falls back to Application Default Credentials with the project id `gridiron-gamble-uzuqo` hardcoded, which is wrong for a new project.
4. Run:

```powershell
node functions/setUserAdmin.cjs <UID> SUPER_ADMIN
```

5. When it works: the script prints `SUCCESS: User <UID> is now a SUPER_ADMIN!`.
6. Sign out and sign in again in the browser. The token must refresh before the claim takes effect.
7. Delete `functions/service-account.json` when you are done.
8. When it does not: `Error setting user role:` with a not-found message means a wrong UID or a wrong project.

Warnings:

- This script bypasses the audited `setUserRole` callable and writes no `admin_audit` entry. It is break-glass only. For every later role change use Super Admin -> Members.
- The script accepts only `SUPER_ADMIN`, `POOL_MANAGER` and `PARTICIPANT`. The last two are legacy role names.
- A second path exists in code and is not recorded as exercised: write `role: "SUPER_ADMIN"` on `users/{uid}` in the Firestore console, then let the client run `syncMyClaims`, which mints the claim from the document.

**Step 13. Create the config documents.**

1. Sign in as the Super Admin. Open Super Admin -> System and save once. `settingsService.update()` creates `system/config` from the defaults.
2. Open Super Admin -> Monetization (Billing panel) and save the billing config. That writes `settings/billing_config` through `adminSaveBillingConfig`. Until this is done, a paid quote fails with "settings/billing_config is missing or malformed".
3. Set `poolTypeFlags` for the pool types you want open.
4. Leave every kill-switch in 5.5 off. Arm a job only after you have read its dry-run output.
5. For NFL playoffs, save the playoff teams in Super Admin -> Pools -> Playoffs.

- NOT RECORDED IN THE REPO: an export of the live `settings/billing_config` (prices, tiers, coupons). Read it from the live project.

**Step 14. Seed the season data.**

- NFL schedule: the `importNFLSchedule` callable (Super Admin). It no longer deletes the season first. Checked at this commit (`functions/src/nflSchedule.ts:585-612, 790-807`): it writes the games ESPN returns, then deletes only stored games that are missing from the new slate, only in the weeks that were asked for, and only in weeks whose fetch returned data. A week that returns nothing is left alone. If it cannot read the stored games it stops. So importing one missing week is safe for the other weeks; a game that ESPN cancelled or moved in an imported week is removed.
- NCAA bracket: `docs/annual-bracket-setup-runbook.md`.
- Conference tournaments: `initializeBigEastTournamentHttp`, `initializeBig12TournamentHttp`.

**Step 15. TTL policies.**

- No TTL policy is required for the system to work at d3012270.
- Optional: in the Firestore console, add a TTL policy on collection `call_quotas`, field `expiresAt`. Without it the small counter documents stay for ever. On the live project this is done (Kevin's report in chat on 2026-12-31: the policy shows `Serving`). The page is in the Google Cloud console (Firestore > Time-to-live (TTL)), not the Firebase console.
- Only after PR #856 merges (it is open and deferred): add two TTL policies, on collection groups `provider_usage_events` and `provider_usage_daily`, field `expiresAt`.
- NOT RECORDED IN THE REPO: a list of the TTL policies that exist on the live database.

**Step 16. Backups.**

| Layer | State on the existing project | How to recreate |
|---|---|---|
| Firestore Point-in-Time Recovery | Enabled, 7 days (measured 2026-08-10) | `PLAN-BACKUPS-PHASE3.md` Step 2 |
| Off-region Firestore export bucket | The plan names `mmpools-firestore-backups`. One manual export is recorded at `gs://mmpools-firestore-exports/pre-squares-deploy-2026-11-17`. The plan's "Findings" lines for this step are blank. | `PLAN-BACKUPS-PHASE3.md` Step 4 |
| Scheduled native Firestore backups (daily 7 days, weekly 14 weeks) | The plan's "Findings" line is blank: not recorded as done | `PLAN-BACKUPS-PHASE3.md` Step 5 |
| Firebase Auth export | Armed 2026-11-25. Bucket `gs://mmpools-auth-backups`, region `US-EAST1`. Weekly job `authBackupJob`, Sunday 03:15 ET. **The restore has never been tested.** Whether the password hash parameters were captured is UNVERIFIED. | `PLAN-BACKUPS-PHASE3.md` Steps 6a and 6b, then set `system/config.authBackup` to `enabled: true`, `dryRun: false`, `bucket: "<bucket name>"` in two stages |
| VPS snapshots | Daily, on separate infrastructure (recorded 2026-07-21) | NOT RECORDED IN THE REPO |
| Code | Git | — |

A bucket name is global in Google Cloud. A new project needs new bucket names.

**Step 17. Monitoring.**

- Google Cloud Uptime Checks probe the public site and the `readiness` function. Alerts go through Cloud Monitoring to the operations alert dispatcher (email and SMS). The plan is `PLAN-SECURITY-OBSERVABILITY.md` §13.
- NOT RECORDED IN THE REPO in the files read for this section: the exact uptime check and alert policy settings.

**Step 18. GitHub, review tools and the coding harness.** See playbook part 4 (`docs/runbooks/playbook/04-github-and-ci.md`).

### 7.4 After the rebuild: the checks that prove it

1. `curl.exe -s https://<your site host>/` returns 200 and names an `index-*.js` bundle.
2. The browser renders the landing page from two networks.
3. Register, sign in with email and with Google.
4. As Super Admin, create one pool of each open type.
5. `npx firebase functions:list --project <PROJECT_ID>` shows every export of `functions/src/index.ts` and the extension function.
6. A reminder or a welcome email arrives (the extension works).
7. The Stripe webhook probe returns 400.

Sources: `functions/src/lib/siteConfig.ts`, `scripts/docker/40-mmp-environment.sh`, `Dockerfile`, `nginx.conf`, `firebase.json`, `package.json`, `functions/setUserAdmin.cjs`, `functions/src/adminClaims.ts`, `functions/src/userSync.ts`, `functions/src/stripe.ts`, `functions/src/index.ts`, `functions/src/lib/callerQuota.ts`, `functions/src/lib/quoteEngine.ts`, `functions/src/authBackup.ts`, `src/services/settingsService.ts`, `src/analytics.ts`, `README.md` ("Deployment Guide", "The backend is a SEPARATE deploy"), `AGENTS.md` §3, `HANDOFF.md`, `.claude/skills/mmp-deploy-and-operate/SKILL.md`, `.claude/skills/mmp-config-and-flags/SKILL.md`, `docs/plans/PLAN-BACKUPS-PHASE3.md`, `docs/plans/PLAN-AUTO-DEPLOY.md`, `docs/security/SECURITY-HARDENING.md`, `docs/runbooks/RUNBOOK-SITE-DOWN.md`, `docs/annual-bracket-setup-runbook.md` (cited, not read in full).
