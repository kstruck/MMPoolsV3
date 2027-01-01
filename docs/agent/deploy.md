# Deploy facts — why the rule in AGENTS.md §3 reads as it does

Moved here **verbatim** from `CLAUDE.md` §3 on 2026-12-10 (lines 580-617 of `CLAUDE.md` at commit `0ac388d1`).
The rule itself is in [AGENTS.md](../../AGENTS.md) §3, which every session loads. This file is the record
behind it: the measurements, the incidents and the rejected alternatives. Read it when a rule in
`AGENTS.md` is unclear, contested, or about to be changed. Where the two disagree, `AGENTS.md` wins,
and the disagreement is a defect to fix here.

A citation such as "`CLAUDE.md` §3" in a test, script, skill or older document means `AGENTS.md` §3
for the rule and this file for the detail.

---

## 3. Deploy facts (do not re-derive)

- 🛑 **`git pull` IN `D:\march-melee-pools` BEFORE EVERY DEPLOY. THIS IS STEP
  ZERO AND IT HAS SILENTLY SHIPPED NOTHING TWICE.**

  ```
  git -C D:\march-melee-pools pull --ff-only origin main
  ```

  `firebase deploy` builds from LOCAL files, not GitHub. Every worktree shares
  one `main` ref and it advances ONLY by a manual pull in the main checkout, so
  after a PR merges on `origin` the checkout you deploy from is stale. The
  deploy then reports `Deploy complete!` and ships the OLD code — it looks
  successful and did nothing. **Measured 2026-08-21:** the checkout sat at
  `d1f456cc` while `origin/main` was `c27af552`, four merges of
  PLAN-NFL-SPREAD-FREEZE went out as a no-op, and the failure surfaced as an
  Operations button erroring because the callable did not exist.

  **The tell is an ABSENCE**, which is why it is easy to miss: a newly added
  function simply never appears in the deploy output. Verify by name afterwards,
  and in PowerShell it is `Select-String`, not `grep`:

  ```
  npx firebase functions:list | Select-String "<newCallableName>"
  ```

  **The checkout check after the pull (2026-12-31, audit findings F36 and F37).**
  The pull proves only that `main` is not behind. Three more things ship the
  wrong code, or a secret, with a green `Deploy complete!`:

  - the checkout is on another branch, or `main` holds a commit that is not on
    `origin/main`;
  - a deployable file is changed on disk and not committed;
  - a service-account key file sits under `functions/`.

  The last one is why the check exists. `.gitignore` keeps
  `*service-account*.json` out of git, and that says nothing about a deploy.
  Read in `firebase-tools` 15.33.0: `lib/deploy/functions/prepareFunctionsUpload.js:77-80`
  builds the upload from `config.ignore` plus two log patterns and calls
  `fsAsync.readdirRecursive({ path, ignoreStrings })` with no `supportGitIgnore`;
  `lib/fsAsync.js:71-86` reads a `.gitignore` only when that option is set. So
  the `ignore` list in `firebase.json` is the only thing that keeps a file out
  of the source archive Google stores. Three scripts still look for a key at
  `functions/service-account.json` (`functions/setUserAdmin.cjs`,
  `functions/backfillBracketParticipants.cjs`, `functions/inspectPool.cjs`),
  so a key can be there.

  Two guards, on purpose. `firebase.json` now lists `*service-account*.json`
  in `functions.ignore`; the patterns are matched with `matchBase`, so that
  one entry covers any depth. That is a NAME rule: a key saved as
  `credentials.json` passes it, and `git status` does not show a file that git
  ignores. So the second guard is a CONTENT rule.
  `scripts/checkFunctionsUpload.mjs` walks `functions/` with the same
  `firebase-tools` function and the same ignore list the deploy uses, reads
  every file that would be uploaded, and exits 1 on a PEM private-key block or
  a `"private_key":` field. `tests/functions-deploy-ignore.test.ts` runs the
  real file walk for both guards, a key under another name included.

  It runs as the LAST `predeploy` hook in `firebase.json`, not as a command
  typed before the deploy, and the order matters. The first hook is the build,
  and the build copies the repo-root `shared/` into `functions/src/shared/`
  (`functions/scripts/copy-shared.mjs`). A file that git ignores in `shared/`
  is not in `git status` and is not in `functions/` until that copy, so only a
  scan after the build sees the real upload set. A hook that exits non-zero
  stops the deploy before the upload. The hook does not run for the emulators.

  Limits: the script knows only those two markers; a file over 64 MB is not
  read, and an unread file fails the check and does not pass it; the ignore
  list is copied from the CLI (`CLI_EXTRA_IGNORES`), and a test reads the
  installed CLI and fails when the two disagree, so a `firebase-tools` upgrade
  that changes the upload rule turns the test red. Moving the three scripts to a key outside the checkout
  is not done: `setUserAdmin.cjs` grants the Super Admin role, so that change
  takes the plan gate.

  This was already written down in the `deploy-commands` auto-memory BODY and
  was violated anyway, because bodies do not get read. It lives here now.

- Functions + rules: `npx firebase deploy --only <targets>`, project
  `gridiron-gamble-uzuqo`; never the bare command (see the quota line below).
  Run `npm --prefix functions ci` first — **`ci`, not `install`**, which
  rewrites the lockfile and dirties the tree `firebase deploy` packages.
  Deploy functions BEFORE rules.
- 🛑 **Deploy functions BY NAME until Google raises the CPU quota (measured
  2026-12-25).** A full `--only functions` deploy starts about 209 services at
  once and fails part-way with `Quota exceeded for total allowable CPU per
  project per region`: 18 of 209 failed on #930. Name the functions the change
  touches, and say in the PR body which they are:

  ```
  npx firebase deploy --only functions:<name>,functions:<name> --project gridiron-gamble-uzuqo
  ```

  🛑 **"The functions the change touches" means every function that RUNS the
  changed code, not the files in the diff.** A change to `shared/**`,
  `functions/src/lib/**`, another module that several functions import, or
  `functions/package.json` reaches many functions. If you cannot list the
  ones that import it, deploy ALL of them, by name, in groups of a few, and
  check after each group. Leaving some on the old revision gives production
  two versions of the same rule.

  A function that fails keeps its old code and keeps running: deploy the
  listed ones again by name, a few at a time. HANDOFF.md says whether the
  quota request is approved; remove this line when a full deploy passes.
- Frontend (`www`): manual trigger in the Coolify dashboard — pushing to
  `main` does **not** auto-deploy the frontend.
- This is a Firestore + Firebase Functions app (no Supabase, no Postgres, no
  Vercel, no Next.js). Ignore any global tooling that assumes otherwise.

### The CPU quota and the deploy by name (2026-12-25)

Measured on the #930 deploy. `npx firebase deploy --only functions` updated 191
functions and failed 18 with `Quota exceeded for total allowable CPU per
project per region`. Each 2nd-gen function is its own Cloud Run service, and a
deploy starts one new instance of each for its health check. The quota for
`us-central1` is 200,000 milli vCPU, which is 200 CPUs, against about 209
functions; the code sets no CPU value, only `maxInstances: 10`.

- Retries in groups of six still failed in part. Each of the last four
  functions deployed only when it was sent alone.
- A failed function keeps its old revision. It is a partial rollout, not an
  outage — but the function the PR is about can be one of the failed ones
  (`runReminders` was), so read the `Failed to update function` list before
  saying a deploy is done.
- **A deploy by name is only as good as its list** (codex, on the change that
  wrote this section). The predeploy hook copies `shared/` into
  `functions/src/shared/`, and many functions import one `lib/` module, so a
  change there needs a new revision of every function that imports it. #930
  was the easy case: `checkPaymentReminders` runs only inside `runReminders`.
  To list the importers, search `functions/src` for the changed module's
  import and follow it up to the exports in `functions/src/index.ts`; the live
  names come from `npx firebase functions:list`. When the list cannot be made
  with confidence, deploy every function, in named groups.
- Kevin asked Google for 400,000 on 2026-12-27. HANDOFF.md carries the status.
- Removing the one-off functions that nothing calls waits for the Super Bowl
  (Kevin, 2026-12-26). It helps, but about 180 at once can still be over 200
  CPUs with the old revisions serving, so it does not replace the quota.
