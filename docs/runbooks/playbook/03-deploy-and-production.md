# Playbook part 3: deploy and run production

Written 2026-12-31 from the repo at commit d3012270.

This part is for the person who deploys and operates production. It assumes
that you have never seen the project.

How to read it:

- Each fact comes from a file in this repository. Each numbered section ends
  with a "Sources:" line.
- "NOT RECORDED IN THE REPO" means that the repository has no procedure or no
  record for that item. Do not fill the gap with a guess.
- "UNVERIFIED" and "not measured" are kept as the sources write them.
- All commands for you are PowerShell 5.1 commands. Run one block at a time.
  A command that runs in Google Cloud Shell says so.
- Dates are written as year-month-day.
- This file holds no secret value. It names secrets only.

Words used in this part:

| Word | Meaning |
|---|---|
| deploy checkout | The folder `D:\march-melee-pools` on the Windows machine. All Firebase deploys run from it. |
| `www` | The public website, `https://www.marchmeleepools.com`. |
| callable | A Cloud Function that the website calls directly. |
| kill switch | A field in the Firestore document `system/config`. A scheduled job reads it and does nothing unless the field permits the run. |
| dry run | A run that reports what it would change and changes nothing. |
| Coolify | The self-hosted tool that builds and serves `www` from the repo `Dockerfile` and `nginx.conf`. |
| worktree | A second checkout of the repository in another folder, on another branch. |

---

## 1. Production topology

### 1.1 The parts

| Part | What it is | Where it runs | How it deploys |
|---|---|---|---|
| Cloud Functions | About 209 functions (2026-12-25). Region `us-central1`, Node 22. All are 2nd generation, except `onAnnouncementCreated` and `onUserCreated`, which are 1st generation. | Firebase project `gridiron-gamble-uzuqo`. Each 2nd-generation function is its own Cloud Run service. | By hand, with `npx firebase deploy`, from the deploy checkout. |
| Firestore | The database. Location `nam5` (measured 2026-07-21). | Same project. | Rules and indexes deploy by hand, with `npx firebase deploy`. |
| Firebase Auth | User accounts. | Same project. | No deploy. Settings are in the Firebase console. |
| `www` | A static single-page application. A two-stage Docker image: Node 20 builds it, then `nginx:alpine` serves it on port 80 as the unprivileged `nginx` user. | A Coolify host (a VPS), behind Cloudflare. | By hand: a click in the Coolify dashboard. |
| Firebase Hosting | Configured in `firebase.json`. It does NOT serve `www`. | Same project (`firebaseapp.com` and `web.app` addresses). | `npm run deploy:hosting` exists. It does not update `www`. Do not use it for a production release. |
| Cloudflare | The edge in front of `www`. It caches files and blocks non-US traffic with `403` (Kevin, 2026-12-19). | Cloudflare account. | Settings are in the Cloudflare dashboard. The repo records only the settings named in section 9.6. |

### 1.2 How a request moves

- A browser gets the page and its files from Cloudflare, which gets them from
  nginx in the Coolify container.
- Sign-in, Firestore reads and writes, and callables go from the browser
  directly to Google. They do not pass through Cloudflare or nginx.
- So the frontend and the backend fail independently. A dead `www` and a dead
  backend look the same to a user and have different causes.
- For `/pool/` and `/join/` addresses, nginx serves the application to people.
  It sends only social-media crawlers (matched by user agent) to the
  `joinPreview` function for link-preview tags. If that function or DNS fails,
  only crawler previews fail.

### 1.3 What a push to `main` does and does not do

A merge to `main` deploys NOTHING.

- It does not deploy functions.
- It does not deploy Firestore rules or indexes.
- It does not rebuild `www`. The Coolify setting "Deploy on push (webhooks)"
  is dead: the instance has no domain, so the webhook does not arrive
  (`docs/plans/PLAN-AUTO-DEPLOY.md`, read 2026-11-19).
- CI has no deploy workflow. A green `main` says nothing about what runs in
  production.

Result: `origin/main` normally holds merged changes that are not yet deployed.
You must measure the deploy state. Never assume it.

A plan to deploy from GitHub Actions exists (`docs/plans/PLAN-AUTO-DEPLOY.md`,
approved 2026-11-20, "Phase 1a in progress"). That file says that Phase 1a
deploys nothing and changes no setting. Until it ships, every deploy is manual.

### 1.4 Facts about the `www` image that matter in operation

- The Firebase web configuration is passed as build arguments
  (`VITE_FIREBASE_*`) and is built into the bundle. A variable that is set in
  Coolify but is not declared as an `ARG` in `Dockerfile` never reaches the
  build.
- The build runs three separate steps (`npx tsc -b`, `npx vite build`,
  `npm run prerender`), so that a failed build names the step. Reason: on
  2026-08-05 the single build step stopped after 21 seconds with no output.
- `index.html` is never cached. Files with a hash in the name (`.js`, `.css`)
  are cached for one year. Images are cached for seven days.
- nginx sends each unknown address to `/index.html`. See section 3.6.
- Docs-only commits make the same bundle, because `*.md` files are not in the
  Docker build context (since #553).

Sources: `AGENTS.md` §3; `docs/agent/deploy.md`;
`.claude/skills/mmp-deploy-and-operate/SKILL.md` §2;
`.claude/skills/mmp-change-control/SKILL.md` §5; `HANDOFF.md`;
`docs/runbooks/RUNBOOK-SITE-DOWN.md`; `docs/plans/PLAN-AUTO-DEPLOY.md`;
`docs/plans/PLAN-BACKUPS-PHASE3.md` Step 1; `Dockerfile`; `nginx.conf`;
`package.json`.

---

## 2. The deploy procedures

### 2.1 Before each deploy: step zero and the install

Do these steps before each functions, rules or index deploy. No exception.

**Step 1. Update the deploy checkout.**

Where: any PowerShell prompt.

```powershell
git -C D:\march-melee-pools pull --ff-only origin main
```

You see: `Already up to date.` or a list of updated files that ends without an
error.

If it fails: the checkout has local changes or a commit that `origin` does not
have. Do not use `git reset --hard`, `git clean` or `git stash` there. Other
sessions leave uncommitted work in that folder, and the stash is shared by all
worktrees (measured 2026-08-25: a stash returned a different session's
changes). Put the changes on a scratch branch, or ask the owner of the changes.

Reason for this step: `firebase deploy` builds from LOCAL files, not from
GitHub. The checkout moves only when someone pulls. A stale checkout prints
`Deploy complete!` and ships the old code. This has happened twice. Measured
2026-08-21: the checkout was at `d1f456cc`, `origin/main` was at `c27af552`,
four merges of PLAN-NFL-SPREAD-FREEZE were deployed as a no-op, and the failure
showed as a Super Admin Operations button that gave an error because the
callable did not exist. On 2026-12-18 the checkout was eight commits behind
before the deploy.

**Step 1b. Prove the checkout is exactly `origin/main`, with nothing extra.**

A pull can print `Already up to date.` while the checkout holds a commit that
was never pushed, or a changed file. `firebase deploy` would ship both. Run
the three commands below. Do this before a functions, a rules and an index
deploy alike.

```powershell
git -C D:\march-melee-pools rev-parse --abbrev-ref HEAD
```

You see: `main`. If you see another name, STOP: you are on the wrong branch.

```powershell
git -C D:\march-melee-pools rev-list --count origin/main..HEAD
```

You see: `0`. Any other number is the count of local commits that GitHub does
not have. STOP and ask the owner of those commits. Do not deploy them.

```powershell
git -C D:\march-melee-pools status --porcelain -- functions shared firestore.rules firestore.indexes.json firebase.json
```

You see: no output. A line of output is a changed or new file that would be
deployed. STOP and ask the owner of the change. Never `git reset --hard`,
`git clean` or `git stash` there.

(Added 2026-12-31 after a cross-model review of this playbook. `AGENTS.md` §3
states the pull; it does not yet state this check. Audit finding F19 proposes
a script that does it.)

**Step 2. Go to the deploy checkout.**

```powershell
cd D:\march-melee-pools
```

You see: the prompt shows `D:\march-melee-pools`.

If you run `npx firebase` from a worktree or another folder, it fails with
"could not determine executable to run". `firebase-tools` is a development
dependency of the repo root. There is no global Firebase CLI.

**Step 3. Install the functions dependencies from the lockfile.**

```powershell
npm --prefix functions ci
```

You see: the install completes with no error.

If it fails: read the error. Do not change to `npm --prefix functions install`.

Reason: `install` rewrites `functions/package-lock.json`. That makes the tree
dirty, and `firebase deploy` packages the working tree (2026-07-21). If you
skip the install, the build before the deploy fails with
`TS2307: Cannot find module 'stripe'`.

**Step 4. Make sure that the tree to be packaged is clean.**

```powershell
if (git status --porcelain -- functions shared) { throw "functions/ or shared/ is dirty - deploy packages the WORKING TREE, not the commit." }
```

```powershell
if (Get-ChildItem functions -Recurse -Filter *service-account*.json -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch 'node_modules' }) { throw "A service-account key file is under functions/. git ignores it, a deploy does not. Move it out of the checkout first." }
```

You see: no output. `git status` cannot see a key file, because
`.gitignore` hides it, so this check is separate (audit finding F37).

You see: no output.

If it throws: there are uncommitted changes below `functions/` or `shared/`.
They would go into production. Stop and find the owner of the changes.

**Step 5 (optional). Build, to fail early.**

```powershell
npm --prefix functions run build
```

You see: the command ends with no error. The deploy runs this build again
through its predeploy hook. The build copies the repo-root `shared/` folder
into `functions/src/shared/` and compiles to `functions/lib/`.

### 2.2 (a) Deploy functions, by name

**The rule.** Deploy functions by name until `HANDOFF.md` says that Google
raised the CPU quota. Do not run `npx firebase deploy --only functions`. Do not
run `npm run deploy:backend`: it deploys every function, the rules and the
indexes in one command.

**Why.** Measured 2026-12-25 on the #930 deploy: a full deploy updated 191
functions and failed 18 of 209 with `Quota exceeded for total allowable CPU per
project per region`. Each 2nd-generation function is a Cloud Run service, and a
deploy starts one new instance of each for a health check. The quota for
`us-central1` is 200,000 milli vCPU (200 CPUs). The code sets no CPU value,
only `maxInstances: 10`. Retries in groups of six still failed in part. The
last four functions (`runReminders`, `lockNFLSpreadsJob`, `nflLockWatchJob`,
`reconcilePaymentTruth`) deployed only when each was sent alone. `runReminders`
was the function that #930 changed.

**The quota case.** Kevin asked Google for 400,000 on 2026-12-27. Case
`ecb38a00-cf93-4e63-b715-fd520994f738`. `HANDOFF.md` says "Not approved as far
as this file knows". Status page:
`https://console.cloud.google.com/iam-admin/quotas/qirs?project=gridiron-gamble-uzuqo`.
ACP to-do #603. When a full deploy passes, remove the by-name rule from
`AGENTS.md` §3 and from the skill.

**How to decide which functions to deploy.** The list is each function that
RUNS the changed code. It is not the list of files in the diff.

1. If the change is in one function's own file and nothing else imports that
   code, the list is that function. Example: #930 changed
   `checkPaymentReminders`, which runs only inside `runReminders`.
2. If the change is in `shared/**`, `functions/src/lib/**`, another module
   that more than one function imports, or `functions/package.json`, the
   change reaches many functions. Find each importer:

   ```powershell
   Get-ChildItem functions\src -Recurse -Filter *.ts | Select-String "<changedModuleName>"
   ```

   You see: each file and line that imports the module. Follow each importer
   up to the names that `functions/src/index.ts` exports. Only exports of
   `index.ts` deploy.
3. Get the live names:

   ```powershell
   npx firebase functions:list --project gridiron-gamble-uzuqo
   ```

   You see: a table (name, v1 or v2, trigger, location, memory, runtime).
4. If you cannot make the list with confidence, deploy ALL functions, by name,
   in groups of a few, and check after each group. If some functions stay on
   the old shared code, production has two versions of the same rule.
5. Write the list of deployed functions in the pull request body. A deploy by
   name ships only those functions, so also say which other merged pull
   requests still wait for a deploy.

**The procedure.**

1. Do section 2.1, steps 1 to 4.
2. Where: `D:\march-melee-pools`. Deploy the named functions:

   ```powershell
   npx firebase deploy --only functions:<nameA>,functions:<nameB> --project gridiron-gamble-uzuqo
   ```

   You see: each named function in the update list, then `Deploy complete!`.
3. Read the output for the line `Failed to update function`. Each name below
   it kept its OLD code and keeps running. That is a partial rollout, not an
   outage. Deploy those names again, a few per command. If one fails again,
   send it alone.
4. If a function fails with `Container Healthcheck failed … PORT=8080`, read
   section 2.3.
5. If a function fails with "Unable to set the invoker for the IAM policy",
   the code update succeeded and only the Cloud Run `roles/run.invoker`
   binding failed. The scheduler can then get `403`. Deploy that function
   again by name. If it repeats, check the invoker role in Cloud Run.
6. Verify the deploy. See section 3.

**When the change removes or renames an export.** A deploy by name removes
nothing and gives no deletion prompt. A removed scheduled job keeps running. A
renamed function runs twice, one time under each name.

1. List the removed names:

   ```powershell
   git diff <last-deployed-commit>..HEAD -- functions/src/index.ts
   ```

2. Confirm that each is live:

   ```powershell
   npx firebase functions:list --project gridiron-gamble-uzuqo | Select-String "<name>"
   ```

3. Deploy the new names first and check that they are live.
4. Ask the owner before the delete. It removes a live function and, for a
   scheduled function, its Cloud Scheduler job. Then:

   ```powershell
   npx firebase functions:delete <removedName> --region us-central1 --project gridiron-gamble-uzuqo
   ```

5. Run `functions:list` again. The name must be gone.

**Other facts.**

- Always pass `--project gridiron-gamble-uzuqo`. A worktree has no
  `.firebaserc` default.
- The first deploy of a scheduled function makes its Cloud Scheduler job
  automatically.
- A full-fleet deploy after an export was deleted asks to delete the
  production function. Never confirm without reading the names.
- A new version of a secret reaches a function only when that function is
  deployed again.
- The "Survivor rebuy" class of change deploys into the live NFL scorer's data
  path. Do not deploy such a change during games
  (`docs/security/SECURITY-HARDENING.md` §9).

### 2.3 Health-check failures during a large deploy

Measured 2026-08-13 on a deploy of about 180 functions: a random subset failed
with `Container Healthcheck failed … PORT=8080 … within the allocated timeout`.

The signature of this infrastructure fault:

- The revision log shows `Starting new instance`, then four minutes of
  silence, then `STARTUP TCP probe failed … DEADLINE_EXCEEDED`. A real code
  crash writes an exception or a module error.
- The failed subset changes between tries with the same bundle.

Cloud Run keeps the last good revision in service, so this is not an outage.
The risk is a fleet that is part old and part new.

1. Deploy only the failed functions again, by name.
2. If that fails, wait about 10 minutes before the next try. On 2026-08-13 try
   1 failed 7, an immediate try 2 failed 5 of those 7, and try 3 after a
   10-minute wait passed all 5.
3. Before a third try, read the log:

   ```powershell
   npx firebase functions:log --only <functionName> --project gridiron-gamble-uzuqo
   ```

   If there is application output in the gap, it is not this fault. Stop and
   read the error.
4. Do not change code and do not run `npm audit fix --force` between tries.
   The retry must ship the same bundle.

### 2.4 (b) Deploy Firestore rules

1. Classify the rules change first. See section 2.7. The classification sets
   the position of this deploy relative to functions and `www`.
2. Do section 2.1, steps 1 and 2. (The rules file is `firestore.rules` in the
   deploy checkout. A stale checkout ships old rules.)
3. Confirm that each function the new rules depend on is live, and that no
   name is under `Failed to update function`.
4. Where: `D:\march-melee-pools`.

   ```powershell
   npx firebase deploy --only firestore:rules --project gridiron-gamble-uzuqo
   ```

   You see: `Deploy complete!`.
5. Test in the live site. The #888 check was: register an account, sign in,
   save a profile, change a pool name, post a message.
6. If sign-in or profile saves fail: roll the rules back. See section 4.2.

Reason for "functions before rules": rules that lock a path to functions-only
must not go live before the function exists. The recorded case: tighter
`system_logs` rules made client writes illegal because the `logClientError`
callable was to replace them. Rules first would have dropped the client error
telemetry.

### 2.5 (c) Deploy Firestore indexes

Indexes are a third surface. The functions command and the rules command do
not deploy them.

1. Do section 2.1, steps 1 and 2.
2. Where: `D:\march-melee-pools`.

   ```powershell
   npx firebase deploy --only firestore:indexes --project gridiron-gamble-uzuqo
   ```

3. READ THE PROMPT before you confirm. This command reconciles production
   with `firestore.indexes.json`. An index that is in production and not in
   the file is offered for DELETION. Such an index exists when someone
   clicked the console link in a `FAILED_PRECONDITION` error. If you delete
   an index that a live query needs, that query fails immediately.
4. You see: `Deploy complete!`. If the prompt offers a deletion that you do
   not understand, answer no and add the index to the file first.

The order matters in one case. Firestore builds a new composite index in the
background, and that can take minutes or longer. A query that needs the index
fails with `FAILED_PRECONDITION` until the build ends. So:

- When a release adds a query that needs a NEW index, deploy the index
  FIRST. Wait until the Firebase console (Firestore, Indexes) shows the index
  as `Enabled`. Then deploy the functions or rebuild `www`.
- Remove an index only after the code that used it is no longer live.
- When a release changes no query, the index deploy can go at any point.

The repo records no measured build time for an index, and the console label
was not checked on 2026-12-31. (This paragraph replaced "the order is free"
after a cross-model review of this playbook.)

Reason this step exists: until 2026-08-04 no documented command deployed
indexes. `enforceBillingStatus` had two composite queries with no index. It
threw `9 FAILED_PRECONDITION: The query requires an index` each night and
never moved one expired trial to the grace period.

### 2.6 (d) Rebuild `www` in Coolify

Only the person with Coolify access can do this. In the repo that person is
Kevin.

Dashboard URL (from `HANDOFF.md`, "Environment / deploy facts"):
`http://72.60.68.7:8000/project/ycoooow0g4c08ogso404k8o4/environment/ogs0cg0gg0kcgkgc8sg4c8g4/application/ics4kkww0c8oo0gw4wkg8w4o/deployment`

1. Merge the change to `main`. Coolify builds `main` at the time of the click.
2. Record the bundle name that is live now, for comparison:

   ```powershell
   curl.exe -s https://www.marchmeleepools.com/ | Select-String "index-[A-Za-z0-9_-]*\.js"
   ```

   You see: one line with a name such as `index-DC5gWdwd.js`. Use
   `curl.exe`. Bare `curl` is an alias for `Invoke-WebRequest`.
3. Open the dashboard URL. Open the `www` application.
4. Click `Actions`, then `Redeploy`. This builds the current `main` HEAD, no
   matter which deployment row you looked at.
5. Wait for the deployment row to finish. You see: the row shows the commit
   SHA of the merge and the container health check passes.

   If the build fails: the three build steps are separate layers, so the
   failed layer names the step (`tsc`, `vite build` or prerender). Coolify
   keeps the running container until a new one succeeds, so a failed build
   is not an outage.
6. Verify. See section 3.5.
7. Tell users with open tabs to reload if the change needs it. Open tabs keep
   the old bundle.

Do not set `VITE_RECAPTCHA_SITE_KEY` in the Coolify build environment. See
section 8.6.

Closed item: a July 2026 note said `VITE_FIREBASE_STORAGE_BUCKET` and
`VITE_FIREBASE_AUTH_DOMAIN` held malformed values in Coolify. Kevin checked
both in the Coolify dashboard on 2026-12-31 and reported them fine (his
report in chat; no session saw the values).

### 2.7 (e) The order between functions, `www` and rules

`AGENTS.md` §3 says only "functions before rules". It does not place `www`.
Each pull request sets its own order, in its body. Read the body before you
deploy.

**Functions go first in the cases below, for one reason:** a new callable that
the new site calls must exist before that site ships.

Ask two questions about the `firestore.rules` change, against the bundle that
is live now and the bundle that will be built:

| | New bundle needs a rule that the old rules do not grant: no | New bundle needs a rule that the old rules do not grant: yes |
|---|---|---|
| Rules take away a read that the old bundle makes: no | functions, rules, `www` (the `www` position does not matter) | functions, **rules**, `www`. The rules must be live before the site that needs them. |
| Rules take away a read that the old bundle makes: yes | functions, **`www`**, rules | MIXED: no order works. Split the rules deploy in two. |

The mixed case:

1. Deploy functions.
2. Deploy a compatibility ruleset: it keeps the read that the old site makes
   and adds the read that the new site needs.
3. Rebuild `www`.
4. Deploy the final ruleset, which removes the old read.

Steps 2 and 4 are two rules deploys of two different file states. Plan this
before the branch is made.

Recorded examples:

| Pull request | Order used | Why |
|---|---|---|
| #414 (2026-08-12) | functions, `www`, rules | The rules removed the owner and manager read of `entries`. The live site still subscribed to it. Rules first would have made each commissioner's standings tab blank for the length of the build. |
| #888 (deployed 2026-12-18, with #886, #889, #897, #900) | functions, `www`, wait one hour, rules | The new rules refuse some values that an old open browser tab sends. So the new site must be out first, and one hour lets most open pages get the new version. The first record of this deploy listed rules before `www`. That was wrong: it was written before #888's body was read. |
| #902 (2026-12-18) | `www`, then functions | The pull request body set this order. The live site already served #902's frontend before the functions deploy. This is the opposite of #888. |
| #828 to #835 (planned 2026-12-03) | functions, `www`, rules | The new rules take away a read that the old bundle makes (each Side Hustle card before the lock). The pull request bodies said "functions, then rules, then rebuild"; `HANDOFF.md` records the three-step order as the better one. |

The steps that were run for the 2026-12-18 deploy are a record, not a runbook
to reuse:

1. `git -C D:\march-melee-pools pull --ff-only origin main`
2. `npm --prefix functions ci`
3. Functions deploy. (On 2026-12-18 this was a full `--only functions`
   deploy. Since 2026-12-25 you must deploy by name.)
4. Verify by name.
5. `www` redeploy in Coolify. Sign in and save a profile.
6. Wait one hour.
7. Rules deploy.
8. Register an account, sign in, save a profile, change a pool name, post a
   message.

One more fact: `firebase deploy` ships each functions file on `main`, not one
pull request. On 2026-12-18 a deploy for #900 (email colours) would also have
shipped #886, #888, #889 and #897. Before each deploy, list what is merged and
not yet deployed.

### 2.8 (f) and (g) in one line each

- (f) Step zero is `git -C D:\march-melee-pools pull --ff-only origin main`.
  The incident is in section 2.1, step 1.
- (g) The install is `npm --prefix functions ci`, never `install`. The reason
  is in section 2.1, step 3.

Sources: `AGENTS.md` §3; `docs/agent/deploy.md`;
`.claude/skills/mmp-deploy-and-operate/SKILL.md` §1, §1a, §1c, §2;
`.claude/skills/mmp-change-control/SKILL.md` Rule 2;
`.claude/skills/mmp-debugging-playbook/SKILL.md` rows S24, S25; `HANDOFF.md`
(boxes 2026-12-25, 2026-12-18, 2026-12-03, "Standing warnings", "Environment /
deploy facts"); `docs/security/SECURITY-HARDENING.md` §9;
`docs/plans/PLAN-AUTO-DEPLOY.md`; `Dockerfile`; `package.json`.

---

## 3. How to verify each deploy

`Deploy complete!` is not evidence. It has been wrong twice (section 2.1).

### 3.1 A deploy that added a function: verify by name

Where: `D:\march-melee-pools`.

```powershell
npx firebase functions:list --project gridiron-gamble-uzuqo | Select-String "<newFunctionName>"
```

You see: one row with the name, `v2`, its trigger and `us-central1`.

If you see nothing: the function was not deployed. The usual cause is a stale
checkout. The sign of that failure is an ABSENCE: the new function never
appears in the deploy output. Do section 2.1 again and deploy again.

Limit: `functions:list` proves that a function EXISTS. It has no date column.
It does not prove which code is in service.

### 3.2 A deploy that added no function: the source-upload timestamp

A bug fix, a rename or a change in a `lib/` file adds no export. Then the
by-name check returns the same rows before and after and proves nothing.

Where: `D:\march-melee-pools`.

```powershell
npx firebase functions:list --json --project gridiron-gamble-uzuqo
```

You see: JSON. Each 2nd-generation function has
`source.storageSource.generation`. It is the time, in microseconds, when the
source archive was uploaded. Divide by 1000 for milliseconds since 1970.
Compare it with the merge time.

Recorded use, 2026-08-26: 189 of 190 functions had an upload time after the
#602 merge. The one that did not was
`ext-firestore-send-email-processqueue`, a Firebase extension, which
`deploy --only functions` does not update. The 1st-generation functions have
no source field.

What this proves: a deploy RAN after the merge.

What this does NOT prove: which commit was deployed. A deploy from a stale
checkout gives the same timestamps. The proof also needs the pull in
section 2.1.

### 3.3 The second deploy that reports "Skipped"

Each function carries a content hash in the label
`firebase-functions-hash`. `firebase deploy` compares the hash and skips a
function that did not change.

To be certain which commit is live:

1. Do section 2.1 so that the checkout is at the intended commit.
2. Deploy the same named functions again.
3. You see: each function reports `Skipped (No changes detected)`.

That all-Skipped run is the evidence. It is a no-op deploy. Recorded uses:
2026-07-28, and 2026-11-17 (the deploy from `877d94a4` reported each function
as skipped, so the functions had gone out in an earlier deploy).

### 3.4 Other evidence that the new code is in service

In order of trust, for "which revision is in service":

1. The deployed-SHA claim in `HANDOFF.md`. A test
   (`tests/docs-state-invariants.test.ts`) requires the claim to be tagged
   and to be a real commit on `origin/main`. Caution: the tagged claim is
   `6d92dc61` and `HANDOFF.md` says that it has not been updated since
   2026-08-26. Later boxes record later deploys.
2. The Cloud Run revision list (2nd-generation functions only): GCP console,
   Cloud Run, the service with the function's name in lower case, Revisions.
   The creation time of the serving revision is a fact.
3. The terminal output of the last deploy, if someone still has it.

Also valid: behaviour that only the new code has. Examples: a log line that
only the new code writes, or a changed setting such as memory in
`functions:list`. A new log line alone is not proof: if the deploy failed, the
old revision still writes new log lines.

### 3.5 Verify `www`

**Step 1. The entry bundle name.**

```powershell
curl.exe -s https://www.marchmeleepools.com/ | Select-String "index-[A-Za-z0-9_-]*\.js"
```

You see: a name that is different from the name you recorded before the
rebuild.

If the name is the same: either the rebuild did not finish, or the change did
not touch the entry bundle. The entry-bundle name is ONE file, not a checksum
of the site. The CSS, `index.html`, images, lazy chunks and `nginx.conf` can
change with the same entry name. Docs-only commits give the same bundle. The
Coolify deployment row is the authority for the commit SHA.

**Step 2. Search the bundle for strings from the change (the chunk crawl).**

Rules for the crawl, each from a recorded false result:

- Crawl RECURSIVELY. Start from the `index-*.js` file, read the chunk names
  that it references, fetch those, and continue. On 2026-08-25 a scan of one
  level gave a false "absent".
- Search the `index` file also.
- Use needles that are WHOLE STRING LITERALS in the source. Read the source
  to confirm the literal. On 2026-08-26 a search for `Super Bowl LXI` reported
  "absent" on a correct build: the source builds that text from a template
  literal, so the bundle holds `"Super Bowl "` and `"LXI"` separately. The
  needles that worked were `LXI` and the ISO date string.
- Carry a NEGATIVE CONTROL: a string that the change DELETED. It must be
  absent while the new strings are present. On 2026-08-26 the control was
  `Sep 10`. A crawl that reports only "absent" proves nothing.

The 2026-08-26 crawl fetched 116 chunks.

The repo holds no script for this crawl: NOT RECORDED IN THE REPO. A check of
one known chunk, built from the command in step 1, is:

```powershell
curl.exe -s https://www.marchmeleepools.com/assets/<chunkName>.js | Select-String -SimpleMatch "<needle>"
```

You see: a match when the needle is in that chunk. No output means absent in
that one chunk only.

**Step 3. Look at the page.** Open the changed page in a private window and
read it. For a route, read the heading on the page.

**Step 4. For a header or nginx change,** read the response headers on a
page, on a script file and on a missing file. Cloudflare can serve copies
that it cached before the redeploy, without the new headers, until they
expire or the cache is purged. The purge procedure is NOT RECORDED IN THE
REPO.

### 3.6 Why HTTP 200 proves nothing

`nginx.conf` has `try_files $uri $uri/ /index.html` in `location /`. An
unknown address returns `200` with the application shell. So a build from
before a new page still answers `200` for that page's address.

Read the page text. The recorded examples: `/printable-football-squares/` must
show the heading "Print a blank 100-square football sheet", and
`/football-squares-generator/` must show "Make a custom football squares
grid".

Exceptions since #909 (2026-12-20): paths that start with a dot (not
`/.well-known/`) and `.php` paths return a real `404`. `/config.json` and
`*.js.map` paths still return `200` with the shell.

Also: during the one known total outage, nginx returned `200` and the correct
bundle while the application did not start (section 8.6).

Sources: `HANDOFF.md` (boxes 2026-08-26, 2026-12-14, 2026-12-18, 2026-11-17);
`docs/agent/deploy.md`; `.claude/skills/mmp-deploy-and-operate/SKILL.md` §1,
§1d, §2b; `.claude/skills/mmp-debugging-playbook/SKILL.md` "Proving the fix is
live"; `docs/runbooks/RUNBOOK-SITE-DOWN.md` Step 1;
`docs/security/SECURITY-HARDENING.md` §6; `nginx.conf`.

---

## 4. Rollback for each surface

First decide: roll back or roll forward. Prefer roll-forward
(`git revert <bad-sha>` on `main`, pull request, gates, deploy) when the bad
change can be isolated and the site is not down. Roll back when production is
broken now and a revert would take longer than a redeploy of known-good code.

A rollback undoes CODE. It never undoes DATA. What a bad function wrote to
Firestore stays written.

### 4.1 Functions

Status in the source: "WRITTEN FROM THE DEPLOY MECHANICS, NOT YET EXERCISED IN
A REAL INCIDENT". Treat the first real use as the test.

A functions rollback is a REDEPLOY of an older commit. There is no stored
artifact. What ships is the working tree of `D:\march-melee-pools` at the
moment of the command.

Before you start:

- Rolling functions back does not roll rules or indexes back.
- Secrets bind to the CURRENT version at deploy time, not to the old one.
- The secret NAME comes from the commit you deploy. The AI Commissioner moved
  from Gemini to Claude on 2026-12-06. A commit from before that date binds
  `GEMINI_API_KEY`. Before such a rollback, check that the secret exists:

  ```powershell
  npx firebase functions:secrets:get GEMINI_API_KEY --project gridiron-gamble-uzuqo
  ```

  Also check that the Gemini account has credit (it had none on 2026-12-06).

The procedure:

1. Pick the target commit. Where: any prompt.

   ```powershell
   git -C D:\march-melee-pools fetch origin
   ```

   ```powershell
   git -C D:\march-melee-pools log --oneline -20 origin/main -- functions shared
   ```

   You see: the last 20 commits that touched server code. Pick the newest
   one BEFORE the bad change. An empty list means that the bad change is not
   in `functions/` or `shared/`: use section 4.2 or 4.3.
2. Go to the deploy checkout and check that it is clean.

   ```powershell
   cd D:\march-melee-pools
   ```

   ```powershell
   git status --porcelain
   ```

   You see: no output. If there is output, put the changes on a scratch
   branch, never on `main`, and never with `git stash`:

   ```powershell
   git switch -c "wip/incident-$(Get-Date -Format yyyyMMdd-HHmm)"
   ```

   You see: `Switched to a new branch 'wip/incident-<date>-<time>'`. If you
   see anything else, STOP. Do not run the next two commands: they would put
   the commit on the branch you are on, which can be `main`.

   The quotes and the `$( )` are needed. Without them PowerShell passes the
   name and the date as two arguments, and git fails (measured 2026-12-31).
   The source skill, `mmp-deploy-and-operate` line 307, still has the form
   without quotes (audit finding F36).

   ```powershell
   git add -A
   ```

   ```powershell
   git commit -m "WIP parked before functions rollback"
   ```

   ```powershell
   git switch main
   ```

3. Find what is live now, and write it down as the roll-forward target. Use
   section 3.4. `functions:list` does not tell you. Your local `HEAD` does
   not tell you. If you cannot find it with confidence, say so before you
   touch production.
4. Move the whole tree to the target commit.

   ```powershell
   git switch --detach <target-sha>
   ```

   ```powershell
   git rev-parse --short HEAD
   ```

   You see: the target SHA. Check out the WHOLE tree, not only `functions/`:
   the build copies `shared/`. Never reset `main` for a rollback.
5. Install and check the tree.

   ```powershell
   npm --prefix functions ci
   ```

   ```powershell
   if (git status --porcelain -- functions shared) { throw "functions/ or shared/ is dirty - deploy packages the WORKING TREE, not the commit." }
   ```

   ```powershell
   if (Get-ChildItem functions -Recurse -Filter *service-account*.json -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch 'node_modules' }) { throw "A service-account key file is under functions/. git ignores it, a deploy does not. Move it out of the checkout first." }
   ```

   You see: no output. `git status` cannot see a key file, because
   `.gitignore` hides it, so this check is separate (audit finding F37).

6. Build.

   ```powershell
   npm --prefix functions run build
   ```

   If the build fails: the target commit does not compile. Stop. Pick an
   older target or roll forward. Never patch old code to make it build.
7. Deploy the affected functions by name, a few per command. Repeat each
   name that is under `Failed to update function`.

   ```powershell
   npx firebase deploy --only functions:<fnA>,functions:<fnB> --project gridiron-gamble-uzuqo
   ```

   You see: your functions in the update list and `Deploy complete!`. If
   your function is absent from the output, the tree is wrong: do step 4
   again.
8. If the bad release ADDED a function, a deploy by name leaves it live on
   the bad code. List what the release added:

   ```powershell
   git diff <good-sha>..<bad-sha> -- functions/src/index.ts
   ```

   Remove an added function only with the owner's agreement:

   ```powershell
   npx firebase functions:delete <addedFunctionName> --region us-central1 --project gridiron-gamble-uzuqo
   ```

   Deleting a scheduled function deletes its Cloud Scheduler job. If the
   function touches money or scoring, the delete is a plan-gated decision. If
   the added function must stay, roll it forward with a revert.
9. Verify by behaviour.

   ```powershell
   npx firebase functions:log --only <functionName> --project gridiron-gamble-uzuqo
   ```

   Use the feature that was broken and find its log line.
10. PUT THE CHECKOUT BACK. This step is not optional.

    ```powershell
    git switch main
    ```

    ```powershell
    git pull --ff-only origin main
    ```

    ```powershell
    npm --prefix functions ci
    ```

    ```powershell
    git status --porcelain
    ```

    ```powershell
    git rev-parse --abbrev-ref HEAD
    ```

    ```powershell
    if ((git rev-parse HEAD) -ne (git rev-parse origin/main)) { throw "checkout is NOT at origin/main - a later deploy will ship the wrong tree" }
    ```

    You see: an empty status, `main`, and no throw. A deploy checkout that
    stays detached at an old commit makes the next deploy ship the old code
    over the fix.

A faster path exists and is UNVERIFIED: for a 2nd-generation function, the
Cloud Run console (the service, Revisions, "Manage traffic") can send 100% of
traffic to an earlier revision. The source says "Not tested here, and not the
recommended first move": the next `firebase deploy` overwrites the traffic
split without a warning. It does not exist for the 1st-generation functions
`onAnnouncementCreated` and `onUserCreated`.

### 4.2 Firestore rules

The one recorded procedure (`docs/security/SECURITY-HARDENING.md` §10):

1. Open the Firebase console for project `gridiron-gamble-uzuqo`.
2. Open Firestore, then Rules.
3. Pick the earlier version.
4. Click "Publish".
5. You see: the change takes effect in about one minute.

That file says: roll the rules back first if sign-in or profile saves fail.

A rules rollback has an order problem of its own: a rollback that takes away
a read that the live site makes is an outage. Use the table in section 2.7.

A command-line rules rollback (deploy `firestore.rules` from an earlier
commit) is NOT RECORDED IN THE REPO as a procedure. The repo records no
exercise of a rules rollback.

### 4.3 Firestore indexes

NOT RECORDED IN THE REPO.

### 4.4 `www` in Coolify

Tested live by Kevin on 2026-08-24 (Coolify v4.3.10), as a full round trip.

The trap: `Actions`, `Redeploy` builds the current `main` HEAD. It is
roll-FORWARD only. Measured: with `83b0186` live and the row `7d2e1a4`
selected, Redeploy built `a7790b5`.

1. Open the dashboard URL (section 2.6). Open the `www` application.
2. In the left sidebar click `Operations`, then `Rollback`.
3. You see: a list of kept container images, one for each past deployment,
   tagged by commit SHA.
4. Click "Roll back to this image" on the target commit. It starts the old
   image with no rebuild, in seconds.
5. Verify, in this order:
   a. The Coolify deployment row shows the target commit SHA as running.
   b. The symptom is gone in a hard-refreshed browser.
   c. As supporting evidence only, the entry-bundle name changed:

   ```powershell
   curl.exe -s https://www.marchmeleepools.com/ | Select-String "index-[A-Za-z0-9_-]*\.js"
   ```

   Do not require the name to change. It changes only when the target commit
   changed the entry JS. To call a working rollback ineffective because the
   name did not change is how a responder rolls back a second time, past the
   good image.
6. To roll forward again: the same page, "Roll back to this image" on the
   newest SHA, or `Actions`, `Redeploy`.

Limits:

- The setting "Images to keep" is the rollback window. It was 2 at test time.
  Kevin raised it to 5 on 2026-08-24. Check it on the Rollback page before
  you rely on this procedure.
- If the wanted image is gone: `git revert <bad-sha>` on `main`, then
  `Actions`, `Redeploy`.
- `docs/security/SECURITY-HARDENING.md` §10 names the path as "Coolify,
  Deployments, Rollback". The tested path is `Operations`, `Rollback`.

### 4.5 Data

| Need | What the repo has |
|---|---|
| Undo a bad write from the last 7 days | Point-in-time recovery is ON (measured 2026-08-10, 7-day window, one version per minute). It reads a database that still exists. The steps to read or export an earlier version and put the data back are NOT RECORDED IN THE REPO. |
| Restore Firestore from an export into production | NOT RECORDED IN THE REPO. The plan has only a drill into a scratch database (section 7.5) and warns: never pass `--database="(default)"` to `firestore import`. An import into production merges old documents over current ones and cannot be undone. |
| Restore Auth accounts | A written procedure exists and was never run (section 7.6). |
| Undo the Squares reopen (2026-11-17) | Code: branch `backup/pre-squares-reopen-2026-11-10`. Data: the export `gs://mmpools-firestore-exports/pre-squares-deploy-2026-11-17`. The restore steps are not written. |
| Stop a job that writes bad data | Its kill switch (section 5). This is faster than a rollback. |

Sources: `.claude/skills/mmp-deploy-and-operate/SKILL.md` §1d, §2b;
`docs/runbooks/RUNBOOK-SITE-DOWN.md` Steps 2, 5;
`docs/security/SECURITY-HARDENING.md` §10;
`docs/plans/PLAN-BACKUPS-PHASE3.md`; `HANDOFF.md` (box 2026-11-17).

---

## 5. The scheduled jobs (cron) inventory

Read from `functions/src` at commit d3012270: 25 functions use `onSchedule`,
and `functions/src/index.ts` exports all 25. A schedule with no `timeZone`
runs in UTC. "ET" is `America/New_York`.

The table in `.claude/skills/mmp-deploy-and-operate/SKILL.md` §3 is dated
2026-07-06 and is out of date (11 jobs, old schedules, and
`lockNFLSpreadsJob` listed as not deployed). Use the table below and re-check
it with the commands at the end of this section.

Each kill switch is a map in the Firestore document `system/config`.
"OFF by default" means: the job runs only when `enabled` is exactly `true`,
and a failed read of the document counts as disabled. "Dry run by default"
means: the job writes only a report until `dryRun` is exactly `false`.

| Function | Schedule (from code) | What it does | Kill switch or dry-run flag |
|---|---|---|---|
| `autoLockPools` | every 1 minute, UTC | Locks pools that are due (Squares through `reminders.lock.enabled` and `lockAt`; other pools through `lockAt`). Makes the Squares axis digits. | None. Always live. |
| `syncGameStatus` | every 1 minute, UTC | Reads ESPN scores for active Squares pools. Writes the heartbeat document `system/scoreSync`. | No switch for the job. `system/config.squaresWinners.paused = true` stops quarter winners from being recorded or changed while scores keep syncing. |
| `syncNFLScoresJob` | `*/5 * * * *`, UTC | Refreshes `nfl_games` scores, statuses and kickoff times. Looks at games that kicked off in the last 24 hours. | None. |
| `nflAutoScoreJob` | `*/5 * * * *`, ET | Finds NFL slates in play, scores each non-final pool on them, publishes live standings, and empties `nfl_rescore_queue`. (Its header comment says "Every 10 minutes"; the schedule is 5.) | `nflAutoScore`: OFF by default, dry run by default. A dry run writes nothing. |
| `syncWinProbabilityJob` | `*/5 * * * *`, UTC | Reads ESPN win probability for games. | None. |
| `consensusRefreshJob` | `*/10 * * * *`, UTC | Refreshes pick consensus for weeks in the active window. | None. |
| `scheduledBracketSync` | every 10 minutes, UTC | Syncs each tournament that is not final from ESPN, then scores all bracket entries again. | None. It does nothing when no tournament is active. |
| `runReminders` | every 15 minutes, UTC | Sends deadline, lock and payment reminder emails. | None for the job. Each pool has its own `reminders.*.enabled` fields. |
| `checkPlayoffScores` | every 30 minutes, UTC | NFL playoff score sync. Outside 1 January to 20 February (UTC) it skips. | `playoffSync.forceActive` overrides the date window. No off switch. |
| `releaseStaleCouponReservations` | every 30 minutes, UTC | Releases coupon reservations that are `pending` for more than 24 hours. | `couponSweep`: OFF by default, dry run by default. |
| `scheduledHealthCheck` | every 60 minutes, UTC | Writes a health snapshot to `health/latest` and sends an alert when a check changes state. | `healthAlerts.enabled = false` stops the alerts only. ON by default, also when the read fails. The snapshot is always written. |
| `nflLockWatchJob` | every 60 minutes, UTC | Checks that each game of a slate near kickoff has a locked spread. Pages operations on a mismatch. Reads only. | `nflLockWatch`: OFF by default, dry run by default (a dry run writes a report and sends no page). |
| `syncExpertPicksJob` | `15 * * * *`, UTC | Refreshes expert predictions on `nfl_games` (active window only). | None. |
| `monetizationAlerts` | every 6 hours, UTC | Computes coupon-abuse and housekeeping alerts, writes `monetization_alerts`, emails the Super Admin for abuse alerts. | `monetizationAlerts`: OFF by default, dry run by default. |
| `aggregateRevenueDaily` | `30 0 * * *`, ET | Sums `billingCharges` into `admin_stats/revenue`. | None. |
| `gradeExpertProfilesJob` | `0 3 * * *`, ET | Grades recently active seasons and refreshes expert profiles. | None. |
| `siteAveragesJob` | `30 3 * * *`, ET | Writes site averages to `publicProfiles/_siteAverages`. | None. |
| `autoClosePools` | `0 4 * * *`, ET | Closes finished pools that are stuck open. At most 200 a run. Writes `AUTO_CLOSE_SWEEP` to `admin_audit`. | `autoClose`: OFF by default, dry run by default. The skill records it LIVE past dry run on 2026-07-06. |
| `nflFinalizeSweepJob` | `30 4 * * *`, ET | Finalizes NFL weeks that are already scored (a backstop). | `nflFinalize`: OFF by default, dry run by default. `dryRun: false` alone keeps the run dry: you must also name `liveSeasonTypes` (for example `[1]`). `HANDOFF.md`: do not arm it without dry-run reports. |
| `webhookDurabilitySweep` | `15 5 * * *`, ET | Finds Stripe webhook events that are stuck in `failed` and sends an alert. Reads only. | None, on purpose: it changes no data. |
| `recomputeGlobalStatsDaily` | `45 5 * * *`, ET | Recomputes the global statistics. Its write target is a world-readable money document. | `statsRecompute`: OFF by default, dry run by default. |
| `nflDeepScoreSweepJob` | `30 11 * * *`, ET | Reads a 7-day window of NFL games again to find late stat corrections. | `nflDeepSweep`: OFF by default, dry run by default. A dry run still detects and reports corrections; it stops only the `nfl_games` write. |
| `enforceBillingStatus` | `0 23 * * *`, ET | Moves pools from trial to grace period to locked, and emails the commissioner. | None. A pool with no `billing` field is skipped. |
| `lockNFLSpreadsJob` | `0 9 * * 2` (Tuesday 09:00), ET | Fetches the target week's lines from ESPN at that moment and writes them, all or nothing, to `nfl_frozen_spreads`. The name is kept on purpose. | `nflSpreadLock`: OFF by default, dry run by default. A code comment says the key "is already armed in production". |
| `authBackupJob` | `15 3 * * 0` (Sunday 03:15), ET | Exports all Auth accounts to a Cloud Storage bucket. | `authBackup`: OFF by default, dry run by default, and `bucket` must name the bucket. Armed 2026-11-25 (section 7.3). |

The table has 25 rows, one for each scheduled function at commit d3012270.

Which switches are ON in production today is not in the repo, except where a
row says so. Read the document `system/config` in the Firebase console.

Other switches that are not scheduled jobs:

- `system/config.propGradeSuggest.enabled = false` turns off "Suggest answers
  with AI" for Side Hustle pools.
- `system/config.poolTypeFlags.<TYPE>` opens or closes creation of a pool
  type (Super Admin, Pool Type Availability).

How to turn on a job that changes data (the rule from section 6.1):

1. Set `enabled: true` and leave `dryRun` unset. The job reports to
   `admin_audit` and writes nothing else.
2. Read the reports. The repo's pattern is one week of daily reports.
3. Only then set `dryRun: false`. For `nflFinalize`, also set
   `liveSeasonTypes`.
4. This is the owner's decision, in the Firebase console.

How each job reports health:

- The jobs are wrapped in `withHeartbeat`. Super Admin, Overview, Ops Health
  shows stale and failing jobs. A job is stale after three times its interval.
- A failing job sends an email with the subject
  `[MMP OPS] Scheduled job failing — <job>`.

Re-check this section:

```powershell
Get-ChildItem functions\src -Recurse -Filter *.ts | Select-String 'onSchedule\('
```

```powershell
npx firebase functions:list --project gridiron-gamble-uzuqo
```

Time facts:

- At least five daily jobs were moved from an unpinned UTC schedule to a
  fixed ET time (`autoClosePools`, `enforceBillingStatus`,
  `nflFinalizeSweepJob`, `gradeExpertProfilesJob`, `siteAveragesJob`; their
  code comments say so). The reason in the code: the documented run time of
  `nflFinalizeSweepJob` was wrong because of the unpinned schedule.
- `espnBracket.ts` computes a default tournament `lockAt` with a fixed
  `-04:00` offset. It is correct only from the middle of March to early
  November.

Sources: `functions/src/*.ts` (each `onSchedule` call and its header comment:
`adminHealth.ts`, `authBackup.ts`, `autoClosePools.ts`, `autoLock.ts`,
`billing.ts`, `consensus.ts`, `espnBracket.ts`, `expertPicks.ts`,
`expertProfiles.ts`, `monetizationAlerts.ts`, `nflAutoScore.ts`,
`nflFinalize.ts`, `nflLockWatch.ts`, `nflSchedule.ts`, `nflSpreadFreeze.ts`,
`playoffPools.ts`, `reminders.ts`, `revenueAggregates.ts`, `scoreUpdates.ts`,
`siteAverages.ts`, `statsTrigger.ts`, `stripe.ts`,
`webhookDurabilitySweep.ts`, `winProbability.ts`); `functions/src/index.ts`;
`functions/src/lib/heartbeat.ts`;
`.claude/skills/mmp-deploy-and-operate/SKILL.md` §3;
`.claude/skills/mmp-diagnostics-and-tooling/SKILL.md` §1;
`.claude/skills/mmp-debugging-playbook/SKILL.md` §2b; `HANDOFF.md`.

---

## 6. Production data change control

### 6.1 The four discipline rules

**Rule 1. No change to production data without a kill switch and a dry-run
default.** A job or operation that changes production data has:

1. A kill switch that it reads at run time. Default OFF. A read error means
   disabled.
2. Dry run as the default (`dryRun !== false`). A dry run reports to
   `admin_audit` and changes nothing.
3. A person who reads the dry-run reports before `dryRun: false` is set.
4. A cap for each run (for example 200).

The reference code is `functions/src/autoClosePools.ts`. Reason: production
data has no undo. The audits found a group of `fix*` and `recalculate*`
functions that existed to repair earlier uncontrolled changes. Recorded
near-misses: `simulateGameUpdate` processed any signed-in user's scores as an
administrator (audit of 2026-07-01), and a score swap on a transaction retry
corrupted scores.

**Rule 2. The deploy ritual.** Sections 2.1 to 2.7 of this part. Reasons: a
skipped install gave `TS2307` build failures during a deploy; a
rules-before-functions order would have dropped the client crash telemetry;
the missing index step left `enforceBillingStatus` broken for its whole life.

**Rule 3. Plan, then review log, then sweep, for money, authorization,
production data and scoring.** In this order:

1. A `PLAN-*.md` file (goal, phases, decisions, risks, out of scope). Live
   plans are in `docs/plans/`.
2. An adversarial review, written word for word in
   `PLAN-*-REVIEW-LOG.md`. In practice the reviewer is codex. Up to 10
   rounds; more than 10 needs the owner's agreement and a reason.
3. A sweep in `PLAN-*-SWEEPS.md`: complete lists, made with searches, of each
   instance that the plan says it covers.
4. The owner's sign-off. Then implementation by phase, then a deploy
   checklist with evidence.

Reason: the review found plans whose base was wrong, and the sweep found that
closing the `sim-` rules entry would have broken the full admin Test Suite.

**Rule 4. Worktree isolation.** New parallel work goes in its own
`git worktree` on its own branch. Check first:

```powershell
git worktree list
```

```powershell
git branch --show-current
```

Reason: the "clobber" incident of 2026-07-04. Pull requests #116 and #117
came from branches that were made before the Super Admin work (#111 to #115)
merged. They merged after it and reverted it. CI stayed green both times,
because the tests of the reverted code were reverted with it. During the
repair, a `git add` that stopped on a bad path dropped two files from a commit
(`c8d7fa8`). After each commit, check the files:

```powershell
git show --stat HEAD
```

Nothing in automation enforces rules 3 and 4. They are discipline.

### 6.2 When a `PLAN-*.md` is required

A plan is required when the change touches one of four things (Kevin,
2026-07-22). The old rule was "two or more files"; none of the twelve pull
requests merged on 2026-07-21 followed it.

| Trigger | Examples |
|---|---|
| Money | `functions/src/stripe.ts`, billing configuration, payout records, quotes, coupons |
| Authorization | `firestore.rules`, `functions/src/index.ts` exports, role checks |
| Production data | backfills, migrations, sweeps, `fix*` and `recalculate*` operations |
| Scoring | the scoring engines and the finalize paths |

- "Touches" means a change in BEHAVIOUR, not a change in a file on that path.
  A refactor is ordinary only when tests show that the behaviour did not
  change (#256 is the example).
- A 14-file refactor that touches none of the four needs no plan. A one-line
  `firestore.rules` change that changes who can read or write needs one.
- When a change is near a trigger, say how you classified it. When in doubt,
  make the plan.
- Against the sixteen pull requests of 2026-07-21 and 22, the rule selects
  one: #255.

The money rule that never changes: Stripe handles commissioner hosting fees
only. The platform never touches participant entry fees.

Safety rules and change-control rules win over any writing-style setting
(`AGENTS.md` §4). A procedure that is handed to the owner is always written
in full numbered steps. Open decisions are put in the chat message, with the
question, the recommendation, and what happens on approval.

### 6.3 How backfills and one-off scripts run

1. The intended place for a one-off data action is Super Admin, Operations
   tab. Each action there has an explain-then-confirm dialog and writes an
   `admin_audit` entry on success and on error. Add a new one-off there, not
   as a loose script.
2. A script or panel runs "Dry run" first. Read the report.
3. The owner runs the apply step. The model script,
   `functions/scripts/backfillSquarePrivate.mjs`, is dry-run by default,
   takes `--commit` to apply, and is safe to run twice. (The Side Hustle
   repair panel has "Dry run" then "Apply".)
4. Take a full Firestore export before a deploy or a data change with a large
   effect. Recorded use: 2026-11-17, before the Squares deploy (253,670
   documents, `SUCCESSFUL`).

Deployed operations that are dangerous:

| Callable | Danger |
|---|---|
| `backfillPools` | It has a dry run, and the dry run is the default: the schema sets `dryRun` to `true` when it is not given (`functions/src/schemas/noInputAdmin.ts:36`), and writes commit only when `dryRun` is false (`functions/src/backfill.ts:101`). A live run (`dryRun: false`) is refused unless `system/config.backfillPools.enabled === true`. It works in pages of 25 pools with a cursor; a live run must not continue a dry-run cursor. Rehearse with the dry run first. The older skill text says "No dry run" and is stale. |
| `fixPoolScores` | Global mode sets "Every Score Pays" pools to 0-0 first. An ESPN outage during the run leaves pools at zero. |
| `importNFLSchedule` | It no longer deletes the season first. Checked at this commit (`functions/src/nflSchedule.ts:585-612, 790-807`): it writes the games ESPN returns, then deletes only stored games that are missing from the new slate, only in the weeks that were asked for, and only in weeks whose fetch returned data. A week that returns nothing is left alone. If it cannot read the stored games it stops. So importing one missing week is safe for the other weeks; a game that ESPN cancelled or moved in an imported week is removed. |
| `finalizeTournamentPayouts`, `correctBracketAwards` | They write prize records. One more run on an old pool can send its "Final results" email again (#889). |

Loose scripts in `functions/`:

| Script | Risk |
|---|---|
| `setUserAdmin.cjs` | Sets a role and goes around the audited `setUserRole` callable. For emergencies only. |
| `reinit_big12.js` | Changes a production tournament directly. No confirmation, no audit. |
| `backfillHistoricalStats.cjs` | Wrong project ID in the file (`march-melee-pools`). It does not reach production as written. |
| `inspectPool.cjs` | Reads only. |

The skill's rule: a script that writes production data breaks Rule 1 unless
it has a dry-run default and an explicit commit flag. Only
`backfillSquarePrivate.mjs` qualifies.

What only the owner can do: the `www` deploy, Firebase and Google console
settings, secret rotation, Coolify environment variables, kill-switch changes
on live jobs, and plan sign-off.

Sources: `.claude/skills/mmp-change-control/SKILL.md` §1 to §6; `AGENTS.md`
§4; `.claude/skills/mmp-deploy-and-operate/SKILL.md` §4, §5; `HANDOFF.md`
(boxes 2026-11-17, 2026-12-03, 2026-12-18).

---

## 7. Backups and recovery

### 7.1 What is protected

| Asset | State | Evidence in the repo |
|---|---|---|
| The Coolify host (VPS) | Daily automatic snapshots on separate infrastructure. Four restore points, about 10 days (correction of 2026-07-21). | `PLAN-BACKUPS-PHASE3.md`. The restore steps are NOT RECORDED IN THE REPO. |
| Code, rules, indexes | In git. `www` is rebuilt from `main`. | — |
| Firestore, last 7 days | Point-in-time recovery ON. `versionRetentionPeriod` 7 days. | Measured 2026-08-10. |
| Firestore, older than 7 days, or a deleted database | Depends on scheduled backups (plan Step 5) and an off-region export (plan Step 4). The plan says their state "was NOT measured". Its "Findings" lines for the export bucket and the schedules are empty. | One manual export exists: `gs://mmpools-firestore-exports/pre-squares-deploy-2026-11-17`. |
| Firebase Auth | `authBackupJob` armed 2026-11-25. One live export. Restore never tested. | Section 7.3. |
| Files uploaded by users | Nothing, pending the inventory in plan Step 3. Firebase Storage was never turned on for this project (Kevin's console screenshot, 2026-11-25). | — |

The first line of `PLAN-BACKUPS-PHASE3.md` still says "Status: not started".
The text below it records what is done.

### 7.2 Bucket names in the repo

| Bucket | Use | Source |
|---|---|---|
| `gs://mmpools-firestore-exports` | Holds the export `pre-squares-deploy-2026-11-17`. How and when the bucket was made is not recorded. | `HANDOFF.md`, `PLAN-SQUARES-REOPEN.md` |
| `gs://mmpools-auth-backups` | Auth exports, below `auth/`. Location `US-EAST1`, public access prevention enforced, versioning on, lifecycle rules (365 days live, 30 days non-current). | `PLAN-BACKUPS-PHASE3.md` Step 6 |
| `mmpools-firestore-backups` | The name that the plan PROPOSES for the off-region export bucket (Step 4). The plan does not record that it was made. | `PLAN-BACKUPS-PHASE3.md` Step 4 |

### 7.3 `authBackupJob` and its three open items

- Code: `functions/src/authBackup.ts`. Schedule: Sunday 03:15 ET. A
  `runAuthBackup` callable for a Super Admin is deployed and has no caller in
  the application.
- It writes `auth/auth-backup-<time>-<runid>.json` (the shape that
  `firebase auth:import` reads) and a `.manifest.json` beside it.
- First live export: 2026-11-25 06:44:48Z, 198 accounts, `complete=true`,
  `uploaded=true`, `hashless=0`.
- Before that day it never ran armed (`disabled ... nothing to do` on
  2026-09-06 and 2026-11-22). The audit sweep found it.

Check that it runs:

```powershell
npx firebase functions:log --only authBackupJob --project gridiron-gamble-uzuqo
```

You see: a line that starts `[authBackup] LIVE:` with `complete=true` and
`uploaded=true`.

In Cloud Shell (this runs in Google Cloud Shell, not on your machine):

```
gcloud storage ls --recursive gs://mmpools-auth-backups/auth/
```

The three open items. Do not read "armed" as "recoverable".

1. **No restore drill was run** (plan Step 6d.7).
2. **Whether the password hash parameters were captured is UNVERIFIED** (plan
   Step 6d.0). Without them, a restore brings the accounts back with no
   working password. Each password member must then reset by email. Google
   sign-in is not affected. Capture them: Firebase console, Authentication,
   Users, the three-dot menu, "Password hash parameters". Copy all five
   values to a password manager. Never put them in the repo or in the backup
   bucket.
3. **Both recorded runs were started by hand** (Cloud Scheduler "Force
   run"). The first run by the weekly timer was due on Sunday 2026-11-29,
   03:15 ET. The repo does not record that it ran.

Also open: the functions' run-time identity holds project `roles/editor`.
Measured 2026-11-25: it cannot change the bucket's versioning, lifecycle or
access. Not assessed: its `firebasestorage.buckets.addFirebase` permission.
The recorded fix is a dedicated least-privilege service account, which is a
plan-gated change of its own.

### 7.4 The weekly local backup task

NOT RECORDED IN THE REPO. A search of the repository finds no task name, no
script and no target folder for a local backup. If such a task exists on the
Windows machine, its definition, schedule, target and restore steps must come
from the owner.

### 7.5 Take a manual Firestore export, and the restore drill

These commands run in Google Cloud Shell
(`https://console.cloud.google.com/?project=gridiron-gamble-uzuqo`, the
"Activate Cloud Shell" icon), not on your machine.

Export:

```
gcloud firestore export gs://<bucket>/<folder-name> --project gridiron-gamble-uzuqo
```

You see: a line with `name: projects/gridiron-gamble-uzuqo/databases/(default)/operations/...`.
The export runs in the background.

Confirm that it made files:

```
gcloud storage ls --recursive gs://<bucket>/<folder-name>
```

You see: a `.overall_export_metadata` file and one folder for each
collection. If the list is empty:

```
gcloud firestore operations list --project gridiron-gamble-uzuqo
```

Read the `done` and `error` fields of the newest entry.

The Firestore restore drill (plan Step 7). The repo does not record that it
was run: the "Findings" line is empty.

1. Make a scratch database:

   ```
   gcloud firestore databases create --database=restore-drill --location=us-east1 --type=firestore-native --project gridiron-gamble-uzuqo
   ```

2. Import an export into it:

   ```
   gcloud firestore import gs://<bucket>/<folder-name> --database=restore-drill --project gridiron-gamble-uzuqo
   ```

3. Confirm that data arrived:

   Open
   `https://console.firebase.google.com/project/gridiron-gamble-uzuqo/firestore`.
   At the top of the page, open the database list and choose `restore-drill`.
   Click the `pools` collection.

   You see: pool documents. If it is empty, the export did not hold what you
   assumed. STOP and do not delete the scratch database until you know why.

   ⚠️ The plan (`PLAN-BACKUPS-PHASE3.md` line 1238) gives a command for this
   step, `gcloud firestore documents list`. A cross-model review of this
   playbook reported that the Google Cloud CLI has no such command. That was
   not confirmed on a machine with `gcloud` on 2026-12-31. The console check
   above replaces it. The exact console labels were not checked either: no
   drill has been run (audit findings F23 and F36).
4. Delete the scratch database:

   ```
   gcloud firestore databases delete --database=restore-drill --project gridiron-gamble-uzuqo
   ```

Never pass `--database="(default)"` to `firestore import` or to
`databases delete`. `(default)` is production.

### 7.6 Restore Auth accounts (written, never run)

1. In Cloud Shell, list the exports:

   ```
   gcloud storage ls gs://mmpools-auth-backups/auth/
   ```

   Pick a name without `-PARTIAL`.
2. In Cloud Shell, read its manifest:

   ```
   gcloud storage cat gs://mmpools-auth-backups/auth/auth-backup-<stamp>-<runid>.manifest.json
   ```

   You see: `"complete": true`, `"passwordUsersMissingHash": 0`,
   `"unsupportedMfaFactors": 0`, a `users` count and a `usersObject` name. Write
   down the `users` number and the `usersObject` name.
   If `complete` is not `true`, or `passwordUsersMissingHash` is not 0, do
   not restore from that file. If `unsupportedMfaFactors` is not 0, STOP
   too: those members had a second sign-in factor that the export cannot
   hold, and a restore gives their accounts back without it
   (`functions/src/authBackup.ts`, the incomplete-backup reasons). Choose
   another backup, or get the owner's written decision before you go on.
3. On your machine, in `D:\march-melee-pools`:

   ```powershell
   $AUTH_RESTORE = Join-Path $env:TEMP "auth-restore.json"
   ```

   Download the object whose name is the manifest's `usersObject`, and no
   other, in the browser from
   `https://console.cloud.google.com/storage/browser/mmpools-auth-backups/auth?project=gridiron-gamble-uzuqo`
   and move it to the path that `$AUTH_RESTORE` holds. This file holds each
   member's email and password hash.
4. Confirm the count:

   ```powershell
   (Get-Content $AUTH_RESTORE -Raw | ConvertFrom-Json).users.Count
   ```

   You see: exactly the manifest's `users` number. If it is any other number,
   0 or an error, STOP. A different number means the wrong file or a damaged
   download; an import of it would restore only part of the accounts.
5. Import, with the four hash parameters from the password manager:

   ```powershell
   npx firebase auth:import $AUTH_RESTORE --project gridiron-gamble-uzuqo --hash-algo=SCRYPT --hash-key=<base64_signer_key> --salt-separator=<base64_salt_separator> --rounds=<rounds> --mem-cost=<mem_cost>
   ```

   You see: `Processing N account(s)` and a success count equal to N.

   UNVERIFIED: what `auth:import` does to a uid that already exists. Restore
   into a tenant that is empty or known lost.
6. Verify: export again and compare the count; sign in as a real account
   with its real password (the only proof of the hash parameters); check
   that a restored uid still owns its pools.

   ```powershell
   npx firebase auth:export (Join-Path $env:TEMP "auth-verify.json") --format=json --project gridiron-gamble-uzuqo
   ```

7. Delete the local copies and prove it:

   ```powershell
   Remove-Item $AUTH_RESTORE
   ```

   ```powershell
   Remove-Item (Join-Path $env:TEMP "auth-verify.json")
   ```

   ```powershell
   Test-Path $AUTH_RESTORE
   ```

   You see: `False`.

Not in the export: the hash parameters, the sign-in provider settings, the
email templates and the authorized domains. In a rebuilt project they must be
put back by hand before members can reset a password.

### 7.7 Never drilled

| Procedure | State |
|---|---|
| Auth restore (7.6) | Never run. |
| Firestore restore into a scratch database (7.5) | No result recorded. |
| Firestore recovery from point-in-time recovery | No procedure and no drill recorded. |
| Firestore restore into production | No procedure recorded. |
| VPS snapshot restore | No procedure recorded. |
| Functions rollback (4.1) | Written, not exercised. |
| Rules rollback (4.2) | No exercise recorded. |
| `www` rollback (4.4) | Tested 2026-08-24. |

Sources: `docs/plans/PLAN-BACKUPS-PHASE3.md`; `HANDOFF.md` ("Standing
warnings", box 2026-11-17); `docs/plans/PLAN-SQUARES-REOPEN.md`;
`functions/src/authBackup.ts`.

---

## 8. Monitoring and incident response

### 8.1 What watches production

| Signal | What it is | Where |
|---|---|---|
| Uptime checks | Google Cloud Uptime Checks probe the public site and the `readiness` endpoint. Alerts go through Cloud Monitoring to the operations alert dispatcher (email and SMS). | `docs/runbooks/RUNBOOK-SITE-DOWN.md` Step 0. The setup is in `PLAN-SECURITY-OBSERVABILITY.md` §13, which is now in `docs/archive/`. |
| Operations alerts | `[MMP OPS] <title>` emails and SMS. Recipients are in `system/config.opsAlerts`. Emptying the recipients turns off EVERY operations page. | `functions/src/lib/opsAlertDispatcher.ts` |
| Job heartbeats | Each scheduled job reports. Super Admin, Overview, Ops Health shows stale and failing jobs. | Section 5 |
| Health snapshot | `health/latest`: ESPN, Firestore, email delivery, functions. Hourly, and on "Run Check" in Super Admin, Overview. The "Cloud Functions" check is always OK. | `mmp-diagnostics-and-tooling` §2 |
| Sentry (browser) | Client error tracking. It works only when `VITE_SENTRY_DSN` is set in Coolify; the `Dockerfile` declares it as a build argument. Without it, `src/sentry.ts` does nothing. `VITE_SENTRY_REPLAY_SAMPLE_RATE` is optional. Whether the two are set in Coolify today is not recorded. | `Dockerfile` |
| Sentry (server) | `functions/src/lib/sentryServer.ts` is used for monetization alerts. | `functions/src/webhookDurabilitySweep.ts` |
| CSP reports | Violations go to the `cspReport` function and are stored in `system_logs` documents named `csp-violations-…`. Entries that start with `trial_` come from the report-only policy. | `docs/security/SECURITY-HARDENING.md` §8 D |
| Client errors | The `logClientError` callable writes to `system_logs`. | `mmp-change-control` Rule 2 |

Known Sentry noise: `IndexedDbTransactionError` ("Database deleted by request
of the user"), mostly iOS Safari. It is ignored in `src/sentry.ts`. It is not
a bug.

Weekly check (from `SECURITY-HARDENING.md` §11): `system_logs` for
`csp-violations-…`, and the function logs for `resource-exhausted`.

### 8.2 Read function logs

Where: `D:\march-melee-pools`.

```powershell
npx firebase functions:log --project gridiron-gamble-uzuqo -n 100
```

```powershell
npx firebase functions:log --only <functionName> --lines 2000 --project gridiron-gamble-uzuqo
```

```powershell
npx firebase functions:log --project gridiron-gamble-uzuqo --open
```

- The command has three options only: `--only`, `-n` or `--lines`, `--open`.
  There is no follow option. `--open` opens the Cloud Console log page.
- `--project` is required. With another active project, the log comes back
  empty and looks like a real "no output" result.
- On 2026-12-18, `functions:log` failed in one session (`HANDOFF.md`). The
  cause is not recorded.
- The "window gotcha" of `--lines`: NOT RECORDED IN THE REPO. The repo says
  only "with enough lines to reach the failing run" and uses `--lines 2000`.
- `gcloud` on the operations machine is UNVERIFIED.

### 8.3 An operations alert about a scheduled job

1. Search the code for the alert text:

   ```powershell
   Get-ChildItem functions\src -Recurse -Filter *.ts | Select-String "<alert text>"
   ```

2. Read the job's log (8.2). Search it for `status 4`, `status 5`, `timeout`,
   `memory`.
3. If the job calls ESPN or another outside API, request the exact URL:

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}" "<url>"
   ```

   A provider change shows as a status code. Recorded case: since 2026-09-15
   ESPN returns `400` for each `scoreboard?dates=YYYYMMDD-YYYYMMDD` range.
   Never add a new URL of that form.
4. Decide: the provider changed, our code broke, or the job works as
   designed.

Normal, not a fault: empty log lines from score jobs on a day with no games;
standings that are blank for a few minutes after a change (wait one
`nflAutoScoreJob` cycle); a Survivor pool that is skipped with a "queued
rescore" line.

### 8.4 "The site is down"

Scope: `www` cannot be reached, is blank, shows a spinner that does not end,
or shows something clearly wrong. If the site loads and one feature is
broken, this is the wrong procedure.

Hold two facts: the frontend and the backend fail independently, and
production stays on the last good artifact when a deploy FAILS. If the site is
down, something SUCCEEDED and was wrong.

1. Confirm from a second network (a phone on mobile data). If only you see
   it, it is DNS or a local cache. Hard-refresh and stop.
2. Where: any prompt.

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}`n" https://www.marchmeleepools.com/
   ```

   ```powershell
   curl.exe -s https://www.marchmeleepools.com/ | Select-String "index-[A-Za-z0-9_-]*\.js"
   ```

   | Result | Go to |
   |---|---|
   | `200` and a bundle name, and the browser is blank or shows a spinner | Step 3. Do not skip it. |
   | `200` and a bundle name, and the page renders with wrong layout or assets | Step 3 |
   | `200` and a bundle name, and the page renders with wrong or missing DATA | Step 4 |
   | `200` and no bundle line | Step 3 |
   | `502`, `503`, `504` | Step 3 (the container does not serve) |
   | Connection refused, DNS failure, a Cloudflare error page | Check Cloudflare and the Coolify host first. |

   Compare the bundle name with the last recorded good one. The runbook
   names `index-BRP5Lf-B.js` (2026-08-24) as the baseline; that is out of
   date. The newest name in the repo is `index-DC5gWdwd.js` (2026-12-20). If
   you have no current name, the authority is the Coolify deployment history.
3. Frontend.
   a. Read the Coolify environment for `VITE_RECAPTCHA_SITE_KEY`. If it is
      set, delete it and redeploy (section 8.6).
   b. Otherwise roll `www` back (section 4.4).
   c. If the site is back, stop and write what happened.
4. Backend.

   ```powershell
   curl.exe -s -w "`n%{http_code}`n" https://us-central1-gridiron-gamble-uzuqo.cloudfunctions.net/readiness
   ```

   | Response | Meaning |
   |---|---|
   | `200` and `OK` | The functions run and can read Firestore. The fault is in the client or in one callable. |
   | `503` and `UNAVAILABLE` | The function ran and could not read Firestore in 5 seconds. Check the Google Cloud status page, then the logs. |
   | `405` | You sent a POST. Send a GET. |
   | Timeout, connection error, `404` | The function does not serve. Go to step 5, then section 4.1. |

   `readiness` proves the run time and Firestore access only. It proves
   nothing about one callable.
5. Read the logs (8.2). What to look for:
   - Silence, then `STARTUP TCP probe failed … DEADLINE_EXCEEDED`: section
     2.3.
   - An exception at startup: a code fault. Roll functions back (4.1).
   - `permission-denied` from Firestore: a rules deploy. See 2.7 and 4.2.
   - Nothing, for a function that you call: the client does not reach it.
     Go back to step 2.
6. After the incident: write what happened and mark unknown parts as
   unknown; update `HANDOFF.md` with the serving bundle name and the deploy
   state.

### 8.5 The Cloudflare cached-404 outage of 2026-12-03

- What happened: immediately after a deploy, `www` was a blank page.
  Cloudflare served cached `404` responses for the new hashed bundle files,
  while nginx returned `200` for them.
- Cause in the configuration: an error response left nginx with no
  `Cache-Control` header. Cloudflare then stored the `404` and told browsers
  to keep it for 4 hours (`max-age=14400`).
- Likely source of the `404`s: the rolling update, where a request for a new
  file reached the old container. That was not proven.
- Fix in `nginx.conf`: only a successful response (`200`, `206`, `304`) for
  a script, style or image file gets a cache header. An error gets
  `no-store`. The word `always` on the `add_header` line is required:
  without it nginx drops the header on a `404`. CI tests this
  (`nginx-validate`).
- The fix does not prevent such a `404`. It stops the `404` from being
  cached.
- How the outage was ended (for example a Cloudflare cache purge) is NOT
  RECORDED IN THE REPO.

### 8.6 The App Check outage of 2026-07-30

- What is known: `VITE_RECAPTCHA_SITE_KEY` was set in the Coolify build
  environment and `www` was rebuilt. The site then showed a spinner that did
  not end, from two machines on two networks. Deleting the variable and
  rebuilding restored service.
- What is NOT known: why. The first theory is not proven. `Dockerfile`
  declares no `ARG` for that key, so it has no known path into the bundle.
  Treat the cause as open.
- The rule: DO NOT SET `VITE_RECAPTCHA_SITE_KEY` in Coolify. The warning
  `App Check is NOT active` in the browser console is the correct, safe
  state. A test fails if this warning leaves `HANDOFF.md`.
- In an incident with a blank page after a rebuild: read the Coolify
  environment for the variable. If set, delete it and redeploy. Then look in
  the browser console for a CSP refusal of
  `https://www.google.com/recaptcha/enterprise.js`. If that refusal is
  absent, the App Check theory is wrong for your incident: compare the two
  Coolify deploy logs and the served bundles.

### 8.7 The AI Commissioner fails on each call

- Since 2026-12-06 the provider is Claude (`functions/src/claude.ts`, secret
  `CLAUDE_API_KEY`).
- The failed request records a reason code: the Anthropic `errorCode`, or
  the `type` (`BILLING_ERROR`, `AUTHENTICATION_ERROR`, `RATE_LIMIT_ERROR`,
  `OVERLOADED_ERROR`), or `HTTP_<status>`. `NO_API_KEY` means that the
  secret is not set.
- Read the reason code on the request, then the function log.
- Fix what the code names: billing or the spend limit in the Anthropic
  Console, or the `CLAUDE_API_KEY` secret. The repo does not record which
  reason code a reached spend limit gives.
- After a secret change, deploy each function that binds the secret again.
  Find them:

  ```powershell
  Get-ChildItem functions\src -Recurse -Filter *.ts | Select-String -SimpleMatch "secrets: [claudeApiKey]"
  ```

- Do not apply the old Gemini fixes to the Claude setup.

### 8.8 Stripe: 400 or 503

Probe the Stripe webhook endpoint:

- `400` means healthy (the signature is missing or bad).
- `503` means that the key is not usable in the deployed function.

The exact webhook URL is not written in the files read for this part. The
function is `handleStripeWebhook`.

`.claude/skills/mmp-config-and-flags/SKILL.md` (dated 2026-07-06) says that an
unset or placeholder `STRIPE_SECRET_KEY` starts a MOCK sandbox that grants
pools for free. That is no longer true. Checked at this commit:
`resolveStripeMode` (`functions/src/stripe.ts:124-131`) allows the mock only in
an emulated environment, and in a deployed function
`assertStripePaymentAllowed` refuses the purchase and logs
`[Stripe] REFUSING purchase`. A broken key means nobody can pay.

Sources: `docs/runbooks/RUNBOOK-SITE-DOWN.md`;
`.claude/skills/mmp-debugging-playbook/SKILL.md` rows S7, S7b, S21 to S26 and
§2b; `.claude/skills/mmp-diagnostics-and-tooling/SKILL.md` §1, §2;
`HANDOFF.md` ("Standing warnings", box 2026-12-18); `nginx.conf`;
`Dockerfile`; `README.md` (Stripe section);
`functions/src/lib/opsAlertDispatcher.ts`;
`docs/security/SECURITY-HARDENING.md` §8, §11;
`.claude/skills/mmp-config-and-flags/SKILL.md` §2.

---

## 9. Security posture in production

### 9.1 Content Security Policy (CSP)

- Two policies are sent on each page.
  - `Content-Security-Policy` is ENFORCED. Its `script-src` still has
    `'unsafe-inline'`.
  - `Content-Security-Policy-Report-Only` is the next policy: the same,
    without `script-src 'unsafe-inline'`. It blocks nothing and reports to
    the same collector.
- There are 8 policy copies: in `nginx.conf`, three locations (the server
  block, `/pool|join/`, and `/`) each hold the enforced and the report-only
  policy (6); `firebase.json` holds one of each (2). A change must go into
  all 8. `tests/csp-invariants.test.ts` fails when the copies differ. (#906
  added the Cloudflare Web Analytics hosts "in all 8 policy copies".)
- Reason for the copies: in nginx, a location with its own `add_header`
  does not inherit the server's headers.
- Reports: `report-uri`, `report-to csp-endpoint` and the
  `Reporting-Endpoints` header point at the `cspReport` function. Without
  the `Reporting-Endpoints` header, Chrome discards each violation silently.
- Live check, 2026-12-20 06:10 UTC: the live enforced and report-only
  headers were equal to `nginx.conf` on `main`.

Why the strict policy is not enforced: Cloudflare adds inline scripts to the
pages (Rocket Loader and a script that loads `/cdn-cgi/challenge-platform/`).
The enforced policy allows them. The report-only policy would refuse the
inline one.

The path to promote the strict policy (each step needs the owner):

1. Wait seven days after the `www` deploy.
2. In Firestore, read the `system_logs` documents named `csp-violations-…`.
   Read the entries that start with `trial_`.
3. Entries for `inline` come from Cloudflare. In the Cloudflare dashboard
   turn off "Rocket Loader" (Speed) and "JavaScript Detections" (Security,
   Bots). This can weaken bot detection. Decide it on purpose.
4. Entries for `eval` come from the Zod library. They are harmless.
5. When only `eval` entries remain, make the strict policy the enforced
   policy. The source says: "a change of one word in four places".

`HANDOFF.md` (2026-12-18) says that the seven-day CSP review was not done.

### 9.2 nginx hardening

| Control | State |
|---|---|
| `X-Frame-Options: DENY` and `frame-ancestors 'none'` | On pages. Seen live 2026-12-15 and 2026-12-20. |
| `Strict-Transport-Security: max-age=31536000; includeSubDomains` | On pages, and on script, style and image files since #911 (measured 2026-12-20 08:09 UTC). |
| `X-Content-Type-Options: nosniff` | On pages, files and real `404` responses. |
| `Referrer-Policy`, `Permissions-Policy` | On pages. |
| `X-XSS-Protection: 0` | On purpose. Do not change it to `1; mode=block`. |
| `server_tokens off` | The nginx version is hidden. |
| Dot-file and `.php` paths | Return `404` (#909). The two blocks have no `add_header` on purpose, so that they inherit the server headers. They must stay above each other regex location. |
| Script, style and image files | No CSP, on purpose: they are not pages. |
| Container user | nginx runs as the unprivileged `nginx` user (#853). A production image gives that user no write access to the site files or the configuration. |
| Source maps | None for the main bundle (2026-12-20). |
| Crawler proxy | Uses a variable `proxy_pass` and a resolver, so that a DNS fault cannot stop nginx from starting. |

CI checks: `nginx-validate` runs `nginx -t`; `www-image` builds and tests the
production and staging images; `scripts/scanBundle.mjs` fails on secrets,
source maps and an App Check debug token in the built site.

### 9.3 Firestore rules tests

- Run with `npm --prefix functions run test:rules`. It is one of the eight
  gates in `AGENTS.md` §2e.
- Recorded result, 2026-12-16: 22 files, 505 passed, 0 failed.
- The rules engine stops at 1000 steps for each request. A new pool rule
  check must keep the "full save" test passing.
- Profile writes use a list of 19 allowed fields. A new field that the
  browser writes must go into the rules, into `shared/profileFields.ts` or
  `shared/poolFields.ts`, and into the cases file.
- The `sim-` rules entries stay until a supervised later phase
  (`HANDOFF.md`, "Do NOT re-do").

### 9.4 App Check

- State: NOT enforced. 98 `validated()` callables declare `monitor`, zero
  declare `enforce`, and 26 bare `onCall` sites have no App Check option.
  `APP_CHECK_ENFORCE` is empty.
- It must stay off for now (section 8.6).
- Four blockers before any attempt: register the web app in App Check;
  create a reCAPTCHA Enterprise key (the code uses Enterprise); add the
  reCAPTCHA hosts to the CSP; add the Docker build argument.
- The staged path after that is in `docs/security/SECURITY-HARDENING.md`
  §8 E (stages 0 to 5). To roll a stage back: empty `APP_CHECK_ENFORCE` and
  deploy functions.

### 9.5 Secret handling

- Server secrets are in Google Secret Manager, never in `.env`. Names:
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CLAUDE_API_KEY`,
  `COURIER_AUTH_TOKEN`. (`GEMINI_API_KEY` is the old name; see 4.1.)
- Set or rotate one (it asks for the value; never put the value in a file
  or a chat):

  ```powershell
  npx firebase functions:secrets:set STRIPE_SECRET_KEY --project gridiron-gamble-uzuqo
  ```

  A new secret version does nothing until the functions that bind it are
  deployed again.
- The Firebase web configuration in the bundle is public by design.
- Each `.env` file is ignored by git, except the empty `.env.example` and
  the emulator-only `.env.e2e`.
- Before each commit, a hook runs `python scripts/scan_secrets.py`. CI runs
  `secrets-scan` (gitleaks) and the bundle scan.
- A Gemini key leaked in the public repo history (since 2025-12-13). The
  rotation was closed on 2026-08-24: the leaked value is invalid. No
  credential needs rotation (`SECURITY-HARDENING.md` §8 B).
- Open since 2026-07-06: the Stripe TEST secret rotation (a plaintext test
  key and webhook secret were in `functions/.env`). The skill says PENDING.
- Logs hide most of an email address or a phone number.
- Every three months: review the Google key restrictions, the super admins
  and the secrets in Secret Manager.

### 9.6 Cloudflare settings that the repo records

| Setting | What the repo says |
|---|---|
| Non-US traffic | Blocked with `403` before it reaches nginx (Kevin, 2026-12-19). |
| Rocket Loader | Seen in the live HTML on 2026-12-20. It adds a script to each page. It must be turned off before the strict CSP is enforced. |
| JavaScript Detections | Seen in the live HTML on 2026-12-20 (an inline script that loads `/cdn-cgi/challenge-platform/`). Same as above. |
| Web Analytics | Its beacon loaded on 2026-12-19. Its hosts are in the CSP since #906. |
| Cache | Cloudflare caches files. It keeps old copies after a redeploy until they expire or are purged. See 8.5. |

No other Cloudflare setting is recorded (DNS records, SSL mode, firewall
rules, cache rules, the purge procedure): NOT RECORDED IN THE REPO.

### 9.7 Open items in `docs/security/SECURITY-HARDENING.md`

Manual steps (§8). State by Kevin's report in chat on 2026-12-31:

| Item | What |
|---|---|
| A | **Done.** Restrict the Firebase web key (website and API restrictions) in the Google Cloud console. |
| C | **Done** (policy shows `Serving`). Add a TTL policy on collection `call_quotas`, field `expiresAt`. |
| D | The strict CSP review (9.1). |
| E | App Check (9.4). |

Remaining risks (§7):

- `script-src 'unsafe-inline'` is in the live policy.
- App Check blocks nothing, so a script can call public functions.
- Waitlist names and emails are in the public pool document. (The file says
  that moving them needs a production data migration.)
- Limits by network address can be avoided with many addresses.
- Anonymous square claims have no network limit.
- The total limit of 100 security text messages a day can be used up.
- The server sends a payment receipt each time "paid" is switched on.
- Direct pool writes check fewer fields than the functions do (the 1000-step
  limit).
- A super admin can write almost any pool field, by design.

Other open security items in `HANDOFF.md`:

- `onPoolLocked` counts the global money totals twice on a duplicate event.
  Known, not fixed. `recalculateGlobalStats` corrects it.
- The merge ruleset must keep "Repository admin" in its bypass list, or each
  pull request is blocked. Check:
  `gh api repos/kstruck/MMPoolsV3/rulesets/11714546 --jq '.bypass_actors'`.
- The Coolify dashboard URL in `HANDOFF.md` is a plain `http://` address on
  an IP address and port.

Sources: `docs/security/SECURITY-HARDENING.md`; `nginx.conf`; `Dockerfile`;
`firebase.json`; `tests/csp-invariants.test.ts`; `.github/workflows/ci.yml`;
`HANDOFF.md`; `.claude/skills/mmp-change-control/SKILL.md` §5, §6;
`.claude/skills/mmp-debugging-playbook/SKILL.md` row S7;
`.claude/skills/mmp-config-and-flags/SKILL.md` §2; `README.md`; `AGENTS.md`
§2e.

---

## 10. Billing and cost facts to watch

### 10.1 Stripe is in LIVE mode

- Live since 2026-08-30. Test cards decline, and that is correct.
- Any checkout in production can move real money. The 2026-12-18 live test
  entered no card data and paid nothing; it left one unpaid checkout session,
  which expires by itself.
- The code cannot tell a test key from a live key. Check the deployed value;
  do not assume. The command below prints the secret on your screen. Do not
  paste its output anywhere.

  ```powershell
  npx firebase functions:secrets:access STRIPE_SECRET_KEY --project gridiron-gamble-uzuqo
  ```

- Stripe handles commissioner hosting fees only. The platform never touches
  participant entry fees.
- Squares pricing today: one band, 11 to 9999 players at $0. The earlier
  Squares tiers were deleted by mistake in that edit; their values are in
  the 2026-11-17 export.
- `enforceBillingStatus` moves an expired trial to grace and then locks the
  pool: 14 + 7 = 21 days by the code defaults. The production values of
  `trialDays` and `gracePeriodDays` in `settings/billing_config` are
  UNVERIFIED. A Super Admin can extend a trial (billing panel, +14 days for
  each click).

### 10.2 The Claude API keys: which key is which

| Name | Where it lives | What it pays for | Never |
|---|---|---|---|
| `CLAUDE_API_KEY` | A Firebase secret (Google Secret Manager). Key name `mmp-ai-commissioner` in the Claude Console. | Production: the AI Commissioner, the AI test callables and the Side Hustle grade suggester. Model: Claude Haiku 5.5 (#842). | — |
| `MMP_AGENT_API_KEY` | An environment variable on the developer machine. | The optional review agent before codex (`scripts/agent/pre-review.mjs`) and the loops. Each run adds its cost to `%USERPROFILE%\.mmp-agent\cost-log.tsv`. | Never put it in `ANTHROPIC_API_KEY`. |
| `ANTHROPIC_API_KEY` | Do not set it. | Claude Code reads it. With a key there, each session fails with `Credit balance too low`. | — |

Watch:

- Billing page: `https://platform.claude.com/settings/billing`.
- A review-agent run can be billed to the purchased balance and not to the
  plan credit. Read the billing section of `docs/agent/codex-review.md`
  before the first run, and read the Console "Credit balance" figure before
  and after.
- Not measured: whether the nightly GitHub Actions runs of loop 2 are billed
  to the plan's promotional credit or to the purchased balance. It runs each
  night.
- Not measured: the cost of one "Suggest answers with AI" run. The limits
  bound the count of runs, not the dollars.

### 10.3 AI run limits

- Side Hustle "Suggest answers with AI": 5 runs for each pool, 20 runs for
  each caller each day, 100 runs each day for the site. Off switch:
  `system/config.propGradeSuggest.enabled = false`.
- AI Commissioner run limits are not in the files read for this part.
- Pull request #856 (cost controls Phase 1; it changes each paid AI call and
  each SMS send) is open and parked until after the Super Bowl. It is not
  ready to merge.

### 10.4 Other use limits that protect the bill

| Action | Limit |
|---|---|
| Security text message | 3 a day for each account, 3 a day for each number, 100 a day in total |
| Pool invitations | 200 addresses a day for each sender |
| Waitlist | 10 an hour for each network address; 5 emails a day for each recipient; 100 names for each pool |
| Claim codes | 30 an hour for each network address |
| "I paid" email to the host | 3 an hour for each player and pool |

The counters are in `call_quotas`. Without the TTL policy (9.7, item C) the
counter documents stay for ever.

### 10.5 Google quota and Google cost

- Cloud Run CPU quota in `us-central1`: 200,000 milli vCPU. Request for
  400,000 open since 2026-12-27 (section 2.2). Until it is approved, deploy
  by name.
- Each function has `maxInstances: 10` and no CPU value.
- 37 of the 208 functions listed on 2026-12-25 look like one-off, simulator,
  test or setup tools. Their callers are not checked and some are in use.
  Their removal waits until after the Super Bowl (Kevin, 2026-12-26). It
  helps, and it does not replace the quota: about 180 functions at once can
  still be more than 200 CPUs while the old revisions serve.
- Point-in-time recovery has no free tier. The plan gives $0.00020 for each
  GiB-hour in `us-central1` and tells you to check the real stored size in
  the Firestore console, Usage tab.
- `checkPlayoffScores` skips outside the playoff window to save about 17,500
  ESPN requests a year.
- Greptile (the second code reviewer) has few credits on a free account. A
  re-review costs one credit. This is a review cost, not a production cost.

Sources: `README.md` (Stripe section); `HANDOFF.md` (boxes 2026-12-25,
2026-12-21, 2026-12-18, 2026-12-13, 2026-12-08, 2026-11-17); `AGENTS.md`
§2b, §2c; `docs/agent/codex-review.md`; `docs/agent/deploy.md`;
`docs/security/SECURITY-HARDENING.md` §3, §8;
`.claude/skills/mmp-config-and-flags/SKILL.md` §2;
`.claude/skills/mmp-debugging-playbook/SKILL.md` row S25;
`docs/plans/PLAN-BACKUPS-PHASE3.md` Step 2; `functions/src/playoffPools.ts`.
