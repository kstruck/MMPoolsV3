# Security hardening — record, scorecard and operating steps

Written 2026-12-16 on branch `security/hardening-2026-12`. Merged the same day
as PR #888 (`8bb11da5`). Plan:
[`PLAN-SECURITY-HARDENING.md`](../archive/PLAN-SECURITY-HARDENING.md).

**Deploy state, 2026-12-20 06:10 UTC (the evening of 2026-12-19 in Denver):**

| Part | State | How it is known |
|---|---|---|
| `www` (headers, CSP, site code) | Live | Measured: the live headers equal `nginx.conf` on `main` `99a12707`. See §6 |
| Firestore rules | Live | Kevin found `profileKeys` in the published rules in the Firebase console |
| Functions | Live since 2026-12-18 | Recorded in `HANDOFF.md` (2026-12-18 box): Kevin's deploy ended in `Deploy complete!`, built from `4b56f48a`, which includes #888. Not re-measured in this check |

The work itself changed no production data, credential or cloud setting. Kevin
ran the deploys on 2026-12-18, together with #886, #889, #897 and #900.

Labels used below: **verified** means a test or a command showed it.
**Pending** means only production or a cloud console can show it.

## 1. Summary

A frontend audit scored the site 3 of 6. Two of its three failures were about
things that are public by design (the Firebase web config, and function names).
The third, input validation, was real, and it was wider than the audit said.

The work found and fixed problems the audit did not list. The important ones:

- A member could write server-owned statistics onto their own profile, and
  could point the account email at somebody else's address.
- A bracket pool password was stored and shown as set, and never checked.
- A Survivor player could choose the week of a rebuy, which got past the
  deadline or bought weeks with no strikes.
- One free-pool credit could open several pools when checkouts ran together.
- The public waitlist could send our mail to any address, without a limit.
- Names typed by users reached some emails as HTML.
- A banned account could still call about forty functions.

## 2. Original findings and their status

| # | Audit finding | What the code showed | Status |
|---|---|---|---|
| 1 | Client-side secrets: FAIL | The bundle holds the Firebase web config. It is public by design and grants nothing. No private key, Stripe secret, AI key or service account is in the bundle | No exposure. The bundle is now scanned in CI. **Verified** |
| 2 | XSS protection: PASS | React escapes everything; one raw HTML sink (JSON-LD). Links from `charity.url` were not checked, and emails had unescaped names | Gaps closed. **Verified** |
| 3 | Clickjacking: PASS | `X-Frame-Options: DENY` and `frame-ancestors 'none'` in all four copies; seen live on 2026-12-15 and again on 2026-12-20 | Kept. **Verified** |
| 4 | API exposure: FAIL | Function names are visible, as in every Firebase app. Privileged functions check the role against both the token and the database | Not a hole by itself. The ban gap was real and is closed. **Verified** |
| 5 | Input validation: FAIL | True. Profile writes had a list of six forbidden fields and no checks of type, length or format | Fixed. **Verified** |
| 6 | Security headers: PASS | True for pages. Script and image files had no `nosniff`; `firebase.json` lacked two headers nginx sends | Fixed. **Verified** in the config and on the live site (2026-12-20, §6) |

## 3. What was fixed

### Input validation

1. **Profile** (`users/{uid}`). The rules now use a list of allowed fields.
   Name, phone, picture, social links and payment handles have type, length and
   format checks. Links must be `https` on the right site. Pictures must be on
   Google's image host. The email must be the one the account signed in with.
   Only changed values are checked, so old profiles stay editable.
   International names and phone numbers are accepted.
2. **The form and the rules agree.** One file of cases
   (`tests/fixtures/profile-field-cases.json`) tests both.
3. **Pools.** Create and settings calls check the length and format of every
   text field, and charity and logo links. Direct writes check name, slug,
   contact email, payment instructions, charity link, `id` and waitlist.
4. **Other browser writes.** Messages, AI requests, announcements, share
   clicks, referrals and "I paid" reports accept only their known fields and
   types. The author must be the caller.

### Authorization and abuse

5. The ban check is inside `validated()`, so it covers every signed-in callable
   that has no role gate. Role gates already refused banned accounts.
6. Bracket passwords are checked by the server when a newcomer creates an
   entry, with the existing wrong-guess limit. The page asks for the password.
7. `joinBracketPool` refuses other pool types and counts a person once.
8. Survivor rebuy: the week must be the elimination week or later, at most one
   week ahead of the week in play, and the deadline uses the real NFL week.
9. Free credits are checked again inside the checkout transaction.
10. `redeemCoupon` only checks a coupon. It used to use one up at each call.
11. Use limits (`callerQuota.ts`):

| Action | Limit |
|---|---|
| Security text message | 3 a day per account, 3 a day per number, 100 a day in total |
| Pool invitations | 200 addresses a day per sender |
| Waitlist | 10 an hour per network address; 5 emails a day per recipient; 100 names per pool |
| Claim codes | 30 an hour per network address |
| "I paid" email to the host | 3 an hour per player and pool |

12. A pool document can no longer pass off another pool's `id` to the email and
    lock jobs.

### XSS, emails and headers

13. JSON-LD text cannot close its own script element.
14. Typed links go through `shared/safeUrl.ts`, which accepts only web addresses.
15. Every email escapes typed text. Email subjects are always one line.
16. No page of ours has an inline script. Analytics starts from the bundle.
17. CSP: Gemini, Google Fonts and the `*.firebaseapp.com` wildcard are gone;
    `form-action 'self'` is added. A second, report-only policy without
    `script-src 'unsafe-inline'` runs beside it and blocks nothing.
18. `nosniff` on script, style and image files. `Referrer-Policy` and
    `Permissions-Policy` in `firebase.json`.

### Secrets and logs

19. `scripts/scanBundle.mjs` reads the built site in CI. It fails on secrets,
    source maps and an App Check debug token.
20. Every `.env` file is ignored by git except the empty `.env.example` and the
    emulator-only `.env.e2e`.
21. Logs hide most of an email address or phone number. The Stripe webhook no
    longer returns the internal reason for a bad signature.

### App Check

22. Enforcement is a setting, `APP_CHECK_ENFORCE`, and it is empty. See §8.

## 4. Files changed, and why

| Files | Why |
|---|---|
| `firestore.rules` | Allowlists and formats for direct browser writes |
| `shared/profileFields.ts`, `shared/poolFields.ts`, `shared/safeUrl.ts`, `shared/jsonLd.ts` | One copy of each check, for the site and the functions |
| `functions/src/lib/validated.ts`, `lib/appCheckPolicy.ts`, `adminClaims.ts` | Ban check and App Check setting |
| `functions/src/lib/callerQuota.ts`, `waitlist.ts`, `invites.ts`, `userManagement.ts`, `participant.ts`, `confirmPayment.ts`, `referral.ts` | Use limits |
| `functions/src/bracketPools.ts`, `bracketEntries.ts`, `schemas/*`, `BracketPoolDashboard.tsx`, `dbService.ts` | Bracket password |
| `functions/src/nflPools.ts`, `lib/survivorRebuy.ts` | Rebuy week |
| `functions/src/stripe.ts`, `billing.ts` | Credit and coupon |
| `functions/src/lib/poolCreation.ts`, `lib/poolUpdate.ts`, `poolOps.ts` | Pool text checks; waitlist is a protected field |
| `functions/src/emailStyles.ts`, `announcements.ts`, `statsTrigger.ts`, `squares.ts`, `postGameEmail.ts`, `emailUnsubscribeHttp.ts`, `reminders.ts` | Email escaping, log masking |
| `functions/src/autoLock.ts`, `manualReminders.ts`, `poolExceptions.ts` | Stored `id` cannot replace the document id |
| `UserProfile.tsx`, `authService.ts`, `profilePrefill.ts` | Send only values the rules accept; show a clear error |
| `SEO.tsx`, `PoolRoute.tsx`, `StatusCard.tsx`, `SuperAdmin.tsx`, `scripts/prerender.ts` | Safe JSON-LD and links |
| `nginx.conf`, `firebase.json`, `index.html`, `src/analytics.ts`, `functions/src/cspReport.ts` | Headers, CSP and its reports |
| `.env.example`, `.gitignore`, `.dockerignore`, `ci.yml`, `scripts/scanBundle.mjs` | Secret handling |

## 5. Before and after

| Area | Before | After |
|---|---|---|
| Profile write | Six forbidden fields, anything else allowed | 19 allowed fields, each checked |
| Profile save that is refused | Page said "updated successfully" | Page shows the reason |
| Bracket password | Not checked | Checked by the server |
| Banned account | Refused where a handler remembered | Refused in the shared wrapper |
| Public waitlist | No limit | Three limits |
| Inline scripts in our pages | One | None |
| CSP `script-src 'unsafe-inline'` | Allowed | Still allowed; the strict policy is on trial |
| Secrets in the built site | Not checked | Checked at every pull request |

## 6. Tests and results

Run on 2026-12-16 on Windows, with the branch merged up to `origin/main`
`bf2a7942`.

| Check | Result |
|---|---|
| Firestore rules tests | 22 files, 505 passed, 0 failed |
| Functions unit tests | 160 files, 2780 passed |
| Functions emulator tests | 50 files passed, 1 skipped; 1146 passed, 1 expected fail, 10 skipped |
| Site tests (`npm test`) | 5066 passed, 3 failed, 5 skipped. See below |
| Browser tests (Playwright, emulators) | 12 passed, 0 failed |
| Site build with type check | Pass |
| Functions type check and build | Pass |
| Lint | 0 errors, 974 warnings (limit 993) |
| Dependency audit, three trees | Pass |
| Bundle scan | Pass, 164 files. It read a local build without the production environment values |
| Strict CSP, enforced on a local build, 9 pages | Pages render. The only refusal is Zod's `eval` test |
| codex review | Three rounds; the last is clean |

The three site failures are not from this work:

- Two cases in `tests/site-environment-invariants.test.ts` fail on this Windows
  machine only: `sed: cannot rename … Invalid cross-device link`. The test and
  its script are unchanged on this branch.
- One case in `tests/squares-header.test.ts` passed the 5 second limit while
  the machine was busy. It passes when run alone.

**New tests**

| File | Covers |
|---|---|
| `functions/scripts/userProfileFields.rules.test.mjs` | Profile allowlist, formats, protected fields, old profiles |
| `functions/scripts/clientWritePayloads.rules.test.mjs` | Pools, messages, AI requests, announcements, other browser writes |
| `functions/src/__tests__/securityHardening.test.ts` | App Check setting, rebuy week, email escaping, log masking |
| `functions/src/__tests__/emulator/securityHardening.emulator.test.ts` | Ban check, bracket password, credits, coupon, limits, allowed and denied |
| `tests/profile-fields.test.ts`, `tests/pool-fields.test.ts` | Form and pool validation, links |
| `tests/safe-rendering.test.tsx` | JSON-LD and link output |
| `tests/bundle-scan.test.ts` | The secret scan finds each kind of secret |
| `tests/csp-invariants.test.ts` (extended) | Every header in every copy |

**Existing tests changed.** The coupon test in `tests/onboarding-flow.test.ts`
now expects that a check uses nothing up; that is a deliberate change. Its
bracket pools got the `type` that real ones have. Two rules tests now send the
same data as the real site. No check was made weaker.

Not run locally: `nginx -t` and the container tests (Docker was not running on
the machine). CI ran both on PR #888: `nginx-validate` and `www-image` passed.

### Live header check, 2026-12-20 06:10 UTC

Read from `https://www.marchmeleepools.com` with plain HTTP requests, after the
`www` redeploy. Live bundle: `/assets/index-DC5gWdwd.js`. `main` was at
`99a12707`, which includes #906 (the Cloudflare Web Analytics hosts in the CSP).

| Check | Result |
|---|---|
| `Content-Security-Policy` on `/` | Equal to `nginx.conf` on `main`, directive for directive |
| `Content-Security-Policy-Report-Only` on `/` | Present, equal to `main`. `script-src` has no `'unsafe-inline'` |
| `X-Frame-Options: DENY`, `frame-ancestors 'none'` | Present on pages |
| `Strict-Transport-Security: max-age=31536000; includeSubDomains` | Present on pages |
| `X-Content-Type-Options: nosniff` on pages | Present |
| `nosniff` on `/assets/index-*.js` and `/assets/index-*.css` | Present. Missing on 2026-12-15 |
| `nosniff` on real 404 responses (`/favicon.ico`, a missing asset) | Present. Missing on 2026-12-15 |
| `Referrer-Policy`, `Permissions-Policy` | Present on pages |
| `Reporting-Endpoints` and `report-uri` | Point at `cspReport` |
| `*.firebaseapp.com` wildcard, Gemini host, Google Fonts hosts | Not in the live policy |
| Source map for the main bundle | None. The `.map` address returns the app page (`text/html`), not a map |

Two findings from the same read:

- **Cloudflare still changes the page.** The live HTML holds Rocket Loader
  (`/cdn-cgi/scripts/.../rocket-loader.min.js`) and one inline script that loads
  `/cdn-cgi/challenge-platform/...`. The enforced policy allows them. The
  report-only policy would refuse the inline one, so it must stay report-only
  until those two Cloudflare features are off (§8 D).
- **Script files, style files and 404 responses send `nosniff` but not HSTS,
  `X-Frame-Options` or the CSP.** In nginx a location with its own `add_header`
  does not inherit the server's. The exposure is small: a browser learns HSTS
  from the page, and these responses are not documents a frame attack can use.
  Fixed by PR #911 and live: measured 2026-12-20 08:09 UTC, after the `www`
  redeploy, on a script, a style file, an image and five missing files. They
  still get no CSP, on purpose: they are not pages. Cloudflare keeps serving
  copies it cached before the redeploy, without the new headers, until they
  expire or the cache is purged.

## 7. Remaining risks

| Risk | Why it is still there |
|---|---|
| `script-src 'unsafe-inline'` is still in the live policy | Cloudflare adds inline scripts to our pages. See §8 |
| App Check does not block anything | Four blockers, see §8. Until then a script can call public functions |
| Waitlist names and emails are in the public pool document | Moving them needs a production data migration, which needs your approval |
| Limits per network address can be avoided | A caller can use many addresses. The limits per account, recipient and pool do not depend on it |
| Anonymous square claims have no network limit | Many real players share one address at a party. The per-player limit applies |
| The total limit of 100 security texts a day can be used up | It protects the bill. The alert email does not depend on it |
| Pool credits pay only for pools already priced at $0 | Found during testing; a product question, not changed |
| Emails the browser tried to send (fixed 2026-12-20) | The browser wrote to `mail`, which the rules refuse, so the contact, square-claim and welcome emails never went out. The server sends all of them now, and no browser code writes to `mail`. `sendContactMessage` also keeps each message in `contact_messages` |
| The server sends a payment receipt each time "paid" is switched on | Existing behaviour; a commissioner can repeat it |
| Direct pool writes check fewer fields than the functions do | The rules engine stops at 1000 steps per request, and the rule was already near that |
| A Playoff Challenge save that changes every text field at once is refused | Same limit of 1000 steps. `main` refuses it too |
| A super admin can write almost any pool field | By design |

## 8. Manual steps in Firebase, Google Cloud and Cloudflare

State on 2026-12-31, by Kevin's report in chat on 2026-12-31 (he read the consoles; no session
changed them):

- **A is done.** The web key has the four website restrictions and the five
  API restrictions below.
- **C is done.** The TTL policy on `call_quotas`, field `expiresAt`, shows
  status `Serving` (screenshot in chat).
- **D is open.** Do not start before 2027-01-04.
- **E is open on purpose.** Do not enforce App Check.

The steps stay below as the record, and for a new project.

**A. Restrict the Firebase web key** (defence in depth).

1. Open <https://console.cloud.google.com/apis/credentials?project=gridiron-gamble-uzuqo>.
2. Click the key that the website uses ("Browser key").
3. Under "Application restrictions" choose "Websites". Add
   `https://www.marchmeleepools.com/*`, `https://marchmeleepools.com/*`,
   `https://gridiron-gamble-uzuqo.firebaseapp.com/*` and
   `https://gridiron-gamble-uzuqo.web.app/*`.
4. Under "API restrictions" choose "Restrict key". Keep Identity Toolkit API,
   Token Service API, Cloud Firestore API, Firebase Installations API and
   Firebase App Check API.
5. Click "Save" and wait five minutes.
6. Sign in on the website in a private window, with email and with Google. If
   either fails, set both restrictions back to "None" and save.

**B. No credential needs rotation.** The Gemini key that leaked in 2025 was
already replaced (closed 2026-08-24). No other secret was found.

**C. Optional clean-up of use counters.** In the Firestore console, add a TTL
policy on collection `call_quotas`, field `expiresAt`. Without it the small
counter documents stay for ever.

**D. The strict CSP.** After the website deploy:

1. Wait seven days.
2. In Firestore, open `system_logs` and read the documents named
   `csp-violations-…`. Entries that start with `trial_` come from the strict
   policy.
3. Entries for `inline` come from Cloudflare. In the Cloudflare dashboard turn
   off "Rocket Loader" (Speed) and "JavaScript Detections" (Security, Bots).
   This can weaken bot detection, so decide it on purpose.
4. Entries for `eval` come from the Zod library. It tests for `eval`, is
   refused, and continues. They are harmless, and the live policy gives them
   today.
5. When only `eval` entries remain, ask for the strict policy to become the
   enforced one. It is a change of one word in four places.

**E. App Check: do not enforce yet.** Today 0 functions enforce it. Setting it
early took the site down on 2026-07-30. Order of work:

| Stage | Do | Go on when |
|---|---|---|
| 0 | Fix the blockers: register the web app in App Check; create a reCAPTCHA **Enterprise** key (the code uses Enterprise); add the reCAPTCHA hosts to the CSP; add the Docker build argument | Staging loads with the key set |
| 1 | Set `VITE_RECAPTCHA_SITE_KEY` for `www` and redeploy. Nothing is enforced | The page loads and people sign in |
| 2 | Watch for 14 days: App Check metrics in the Firebase console, and `[appcheck-monitor]` lines in the function logs | Verified requests are above 99% for real users |
| 3 | `APP_CHECK_ENFORCE=admin` in `functions/.env.gridiron-gamble-uzuqo`, deploy functions | The admin pages work for 7 days |
| 4 | Add `createCheckoutSession` and `sendPoolInvites` by name | No support reports for 7 days |
| 5 | Add others by name, a few at a time. Firestore enforcement in the console comes last | |

Roll back a stage: empty `APP_CHECK_ENFORCE` and deploy functions. Webhooks,
scheduled jobs and triggers never pass this check, so they cannot break.
`logClientError` and other exempt endpoints cannot be enforced by mistake.

## 9. Deployment order

The order matters. The new rules refuse some values that the old website sends.

1. Merge the pull request when CI is green.
2. `git -C D:\march-melee-pools pull --ff-only origin main`
3. `npm --prefix functions ci`
4. Deploy functions:
   `npx firebase deploy --only functions --project gridiron-gamble-uzuqo`
5. Redeploy `www` in Coolify. Sign in and save a profile.
6. Wait one hour, so that most open pages have the new version.
7. Deploy rules:
   `npx firebase deploy --only firestore:rules --project gridiron-gamble-uzuqo`
8. Check again: register a new account, sign in, save a profile, change a pool
   name, post a message.

No index, secret or data migration is needed. The Survivor rebuy change deploys
into the LIVE NFL scorer's data path; do not deploy it during games.

## 10. Rollback

| Part | How |
|---|---|
| Rules | Firebase console, Firestore, Rules, pick the earlier version, "Publish". Takes effect in about one minute |
| Functions | Check out the earlier commit, `npm --prefix functions ci`, deploy functions |
| `www` | Coolify, Deployments, "Rollback" to the earlier image |
| Everything | Revert the merge commit and repeat §9 |

Roll back rules first if sign-in or profile saves fail. Old functions and an old
website work with the new data; `call_quotas` is then not used.

## 11. Ongoing checks

| When | What |
|---|---|
| Every pull request | CI: rules tests, CSP tests, bundle scan, gitleaks, dependency audit |
| A new field written by the browser | Add it to the rules, to `shared/profileFields.ts` or `shared/poolFields.ts`, and to the cases file |
| A new pool rule check | The "full save" test must still pass (1000-step limit) |
| A new callable | Use `validated()` with a strict schema |
| Weekly | `system_logs` for `csp-violations-…`, and function logs for `resource-exhausted` |
| Every three months | Review Google key restrictions, super admins and secrets in Secret Manager |

## 12. Scorecard

| Security control | Before | After | Evidence |
|---|---|---|---|
| Client-side secrets | FAIL | FAIL on the literal check, PASS in effect | The public Firebase config is still in the bundle, as Firebase requires. `node scripts/scanBundle.mjs`: no private credential |
| XSS protection | PASS | PASS | `tests/safe-rendering.test.tsx`, `tests/pool-fields.test.ts`, `securityHardening.test.ts` |
| Clickjacking | PASS | PASS | `tests/csp-invariants.test.ts`; live headers read 2026-12-15 and 2026-12-20 |
| API exposure | FAIL | FAIL on the literal check, PASS in effect | Names are still visible. Access is refused: `validated.test.ts`, `rawCallableExceptions.test.ts`, `securityHardening.emulator.test.ts` |
| Input validation | FAIL | PASS | `userProfileFields.rules.test.mjs`, `clientWritePayloads.rules.test.mjs`, `tests/profile-fields.test.ts` |
| Security headers | PASS | PASS, **verified live** 2026-12-20 | `tests/csp-invariants.test.ts`; live header check in §6 |

**Literal checklist: 3 of 6 before, 4 of 6 after.** Two checks can never pass
for a Firebase web app: they ask that the public config and the function names
are not visible.

**Effective security: 6 of 6, in the code and in production.** The functions,
the website and the rules are all deployed (see the deploy state at the top).
The 2026-12-20 check measured the website headers itself; the functions and
rules states come from the deploy record and from Kevin. App Check and the
strict CSP are extra layers that are prepared and not active; neither is
counted as a pass.
