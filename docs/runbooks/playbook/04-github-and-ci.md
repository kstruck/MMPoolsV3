# Playbook part 4: GitHub, the merge process and every automated check

Written 2026-12-31 from the repo at commit `d3012270`.

Every figure in this part was read from GitHub on 2026-12-31 with the `gh`
command, or from a file in this repo. Each section names its source. A figure
with no source here is an error: fix it or delete it.

This part tells you three things:

1. What happens between "I opened a pull request" and "it is on `main`".
2. What each automated check does, and why it exists.
3. How to set all of it up again on a new repository.

The reviews that people and AI models do (codex, Greptile) are in part 5. The
steps to deploy after a merge are in part 3. A merge deploys **nothing**.

---

## 1. The repository

| Fact | Value | Source |
|---|---|---|
| Repository | `kstruck/MMPoolsV3` | `gh api repos/kstruck/MMPoolsV3` |
| Owner type | A personal account, not an organization | same |
| Visibility | **Public** | same |
| Default branch | `main` | same |
| Merge methods allowed | merge, squash, rebase (the team uses squash only) | same |
| Auto-merge | **Off** (`allow_auto_merge: false`) | same |
| Delete branch on merge | **Off** (the merge command passes `--delete-branch`) | same |
| "Update branch" button | On | same |
| Classic branch protection | None. `main` is protected by a **ruleset** only | `gh api .../branches/main/protection` answers 404 |
| Default token permission for workflows | read | `gh api .../actions/permissions/workflow` |
| Actions that may run | all; pinning to a commit is not required | `gh api .../actions/permissions` |

**Why the repository is public.** GitHub Actions minutes, secret scanning, push
protection and CodeQL are free for a public repository. Pull request #635 (a
draft, last changed 2026-11-25) holds a runbook to make the repository private.
Its body records the measured cost: about 24,000 to 26,000 Actions minutes a
month against 3,000 included minutes on the Pro plan, and the loss of free
secret scanning and CodeQL. That pull request is not merged. Read it before you
change the visibility.

**What "public" means for this playbook.** Every file in the repo, this one
included, can be read by anyone. Never put a secret, a token or a password in
any file. The checks in section 4 exist to catch that mistake.

---

## 2. The ruleset on `main`

One ruleset protects `main`. Its name is `Required Checks` and its id is
`11714546`.

Read it at any time (bash or PowerShell):

```
gh api repos/kstruck/MMPoolsV3/rulesets/11714546
```

What it holds, as read on 2026-12-31:

| Rule | Setting | What it does |
|---|---|---|
| `deletion` | on | Nobody can delete `main`. |
| `non_fast_forward` | on | Nobody can force-push to `main`. |
| `required_status_checks` | six checks, strict | A pull request cannot merge until six named checks pass. "Strict" means the branch must also contain the newest `main`. |
| `pull_request` | 1 approval, stale approvals dismissed on push, all review threads resolved | A pull request needs one approving review and no open review thread. |
| Bypass list | `Repository admin` role, mode `always` | An administrator can merge without meeting the rules. |

The six required checks:

| Check name | Workflow file | Typical time (measured on #953 and #956) |
|---|---|---|
| `build-and-test` | `.github/workflows/ci.yml` | 2 min 31 s to 2 min 35 s |
| `emulator-tests` | `.github/workflows/ci.yml` | 4 min 17 s to 5 min 48 s |
| `nginx-validate` | `.github/workflows/ci.yml` | 10 s |
| `lint` | `.github/workflows/ci.yml` | 1 min 28 s to 1 min 38 s |
| `secrets-scan` | `.github/workflows/security-scan.yml` | 9 s to 15 s |
| `security-audit` | `.github/workflows/security-scan.yml` | 50 s to 1 min 27 s |

Checks that run but are **not** required:

| Check name | Where it comes from | Typical time | Why it is not required |
|---|---|---|---|
| `e2e-playwright` | `ci.yml` | **15 min 54 s** on #953 | Kevin's decision D4 of 2026-08-24: run it for a week, then make it required. The flip has not been done. |
| `www-image` | `ci.yml` | 2 min 11 s to 3 min 17 s | Added later (ACP #79). Nobody added it to the ruleset. |
| `changes` | `ci.yml` | 5 s | A helper. It tells the `e2e-shard` jobs and `e2e-playwright` whether the pull request is docs only. |
| `Analyze (actions)` and `CodeQL` | GitHub code scanning, default setup | 36 s | Advisory. |
| `Greptile Review` and `Greptile Security` | The Greptile GitHub App | 1 to 4 min | A paid outside reviewer with few credits. See part 5. |

### 2.1 Why the admin bypass must stay (while a review is required)

Every pull request is opened by the `kstruck` account. GitHub never lets an
author approve their own pull request. Every tool also signs in as `kstruck`.
So nobody can ever give the one approval the ruleset asks for. Without the
bypass, no pull request can merge. This deadlocked the repository on 2026-08-25
(#585) and again on 2026-09-01 (#655).

Check the bypass list:

```
gh api repos/kstruck/MMPoolsV3/rulesets/11714546 --jq '.bypass_actors'
```

It must print one element with `"actor_id":5` and `"actor_type":"RepositoryRole"`.
An empty list means the deadlock is back. The command that restores it is in
`HANDOFF.md`, section "Standing warnings".

### 2.2 The side effect you must know

The merge command the team uses is:

```
gh pr merge <N> --squash --delete-branch --admin
```

`--admin` uses the bypass. The bypass skips the approval rule. **It also skips
the six required checks and the "branch is up to date" rule.** GitHub will
merge a pull request with a red or unfinished check when `--admin` is given.
`HANDOFF.md` records one such merge: #869 was merged before its checks
finished.

So today the required checks are a rule that the person who merges must follow
by reading `gh pr checks <N>` first. GitHub does not enforce it for that
person. The audit report (`AUDIT-2026-12-31.md`, finding F1) proposes the fix.

### 2.3 How to create this ruleset on a new repository

1. Open `https://github.com/<owner>/<repo>/settings/rules`.
2. Click **New ruleset**, then **New branch ruleset**.
3. Name: `Required Checks`. Enforcement status: **Active**.
4. Bypass list: click **Add bypass**, choose **Repository admin**, mode
   **Always**. Do not skip this step (section 2.1).
5. Target branches: click **Add target**, choose **Include default branch**.
6. Tick **Restrict deletions**.
7. Tick **Block force pushes**.
8. Tick **Require a pull request before merging**. Set required approvals to
   `1`. Tick **Dismiss stale pull request approvals when new commits are
   pushed**. Tick **Require conversation resolution before merging**.
9. Tick **Require status checks to pass**. Tick **Require branches to be up to
   date before merging**. Add the six check names from the table above, typed
   exactly. A check name appears in the search box only after it has run once
   on the repository, so push the workflow files first.
10. Click **Create**.
11. Check: `gh api repos/<owner>/<repo>/rulesets` lists one ruleset with
    `"enforcement":"active"`.

If a check name is wrong, every pull request waits for a check that never
reports. Fix the name in the ruleset.

---

## 3. From branch to `main`, step by step

This is the full path of one change. Part 5 holds the detail of steps 2 to 4.

1. **Branch.** In your own worktree: `git fetch origin`, then
   `git checkout -b <new-name> origin/main`. Never `-B`.
2. **Build the change and its test in the same pull request.**
3. **Run the eight local gates** (`AGENTS.md` §2e). Part 5 lists them.
4. **Run codex on your own diff** (`AGENTS.md` §2c) and close each finding.
5. **Commit.** The Husky pre-commit hook runs `python scripts/scan_secrets.py`.
   It stops a commit that holds something shaped like a secret. It prints a
   warning (it does not stop the commit) when more than 10 files are staged.
6. **Push.** GitHub push protection refuses a push that holds a known secret
   format.
7. **Open the pull request.** `gh pr create`. Two workflows start: `CI` (seven
   jobs) and `Security Scan` (two jobs). CodeQL starts. Greptile starts if the
   pull request is not a draft and credits remain.
8. **Wait for the checks.** `gh pr checks <N> --watch`. The six required checks
   finish in about 6 minutes. `e2e-playwright` finishes in about 16 minutes.
9. **Close every review finding** and resolve every review thread. The ruleset
   refuses a merge with an open thread (unless `--admin` is used).
10. **If `main` moved,** update the branch: `gh pr update-branch <N>`. Every
    check runs again. This is the "strict" rule from section 2.
11. **Merge.** Kevin runs `gh pr merge <N> --squash --delete-branch --admin`.
12. **`main` runs CI again** on the merge commit (11 to 16 minutes, measured
    over the last ten pushes to `main`).
13. **Deploy.** Nothing deploys by itself. Part 3 has the steps.

**Where the 15 to 20 minutes go.** Steps 8 and 10. One full run is 10 to 16
minutes of wall time, and almost all of it is the one Playwright job: 897
seconds of its 954 seconds is the test step itself, which runs 23 tests in one
worker (`playwright.config.ts`: `workers: 1`, `fullyParallel: false`). When
`main` moves, step 10 repeats the whole wait. The audit report has the fixes.

---

## 4. Every automated check: what it does and why

### 4.1 Workflow `CI` (`.github/workflows/ci.yml`)

Starts on every pull request and on every push to `main`. The token is read
only (`permissions: contents: read`).

#### Job `build-and-test` (required)

Node 20. Checks out the full history (`fetch-depth: 0`).

| Step | Command | What it proves | Why it exists |
|---|---|---|---|
| Install | `npm ci` at the root, then in `functions/` | The lockfiles install cleanly | |
| Build | `npm run build:static` | The frontend typechecks (`tsc -b`), builds (`vite build`) and every route prerenders | A broken build cannot reach Coolify |
| Bundle scan | `node scripts/scanBundle.mjs` | The built site holds no secret, no source map and no App Check debug token | The build output is what visitors download |
| Typecheck functions | `npm run typecheck` in `functions/` | Cloud Functions code typechecks | The root `tsc -b` does not include `functions/`, so it can never see an error there (`AGENTS.md` §2e) |
| Build functions | `npm run build` in `functions/` | The deploy config (`tsconfig.json`) emits | A `rootDir` error showed only at `firebase deploy` before this step (#612) |
| Test | `npm test` | The root vitest suite passes: scoring engines, billing, onboarding, and the invariant tests that pin docs and config | |
| Test functions | `npm test` in `functions/` | The functions unit suite passes: billing, coupons, referrals | These tests ran nowhere before this step |

The full history is needed because `tests/docs-state-invariants.test.ts` checks
every deploy-state commit that the operator docs name against real commits.

#### Job `emulator-tests` (required)

Node 22 (the runtime `functions/package.json` declares) and Java 21 (the
Firestore emulator is a Java program).

| Step | Command | What it proves |
|---|---|---|
| Emulator tests | `npm run test:emulator` in `functions/` | The functions code is correct against a real Firestore emulator. It includes the NFL fixture matrix (`fixtureMatrix.emulator.test.ts`). The test itself fails if fewer than 40 fixtures load, so a broken file pattern cannot pass as green. |
| Rules tests | `npm run test:rules` in `functions/` | `firestore.rules` allows and refuses what it should. The runner fails if it finds fewer than 8 test files. |

Why the rules tests are here: until 2026-08-15 they ran by hand only, so no
pull request ever tested an authorization rule.

#### Job `nginx-validate` (required)

Runs the stock `nginx:alpine` image with the repo's `nginx.conf`.

- `nginx -t`: the config has no syntax error. An error would stop the
  production container from starting.
- A missing asset answers 404 with `no-store`; a real asset stays cacheable.
  Reason: the outage of 2026-12-03, when Cloudflare cached 404 answers for new
  bundle files.
- Every answer carries `X-Content-Type-Options`, `X-Frame-Options` and
  `Strict-Transport-Security`, exactly once each.
- Dot-file paths and `.php` paths answer 404 and never serve a file; the app's
  own routes and `/.well-known/api-catalog` answer 200 (#909).

#### Job `www-image` (not required)

Builds the real production image from `Dockerfile` twice (once for the
production project id, once for a staging id) and runs
`tests/docker/www-image.sh`. It proves the image starts as the non-root nginx
user, and that only a staging image may write its own config. `nginx-validate`
cannot see those failures because it runs the stock image as root.

#### Job `lint` (required)

`npm run lint:ratchet`, which is `eslint . --max-warnings 893`. It fails on any
lint error and on warning number 894. Plain `npm run lint` exits 0 at any
warning count, so it gates nothing. The cap moves down only, by an edit to
`package.json`, `AGENTS.md` §2e and `docs/agent/gates.md` in one pull request.
`tests/loop-engineering-invariants.test.ts` fails if those numbers disagree.

#### Job `changes` (helper)

Runs `scripts/docsOnly.mjs`. It prints `docs_only=true` only when every changed
file ends in `.md`. Any doubt gives `false`.

#### Jobs `e2e-shard` (four of them) and `e2e-playwright` (not required)

Since 2026-12-31 the browser suite runs as four jobs side by side
(`e2e-shard (1)` to `e2e-shard (4)`), each on its own runner with its own
emulators. Before that it was one job of about 16 minutes.

Each shard: Node 22, Java 21. Skipped when `changes` says the pull request is
docs only. Runs `npx playwright test --shard=N/4`: the real app in Chromium
against the Firebase emulators (auth, functions, firestore).
`playwright.config.ts` starts the emulators and the Vite server itself, and
still runs one worker. Playwright splits by spec FILE, so the tests of one
file stay together and in order. On failure a shard uploads its own traces
(`test-results/`) for 7 days. The time limit is 30 minutes for each shard.
One red shard does not cancel the others (`fail-fast: false`).

`e2e-playwright` is a small job after the shards. It passes only when all
four shards passed. It keeps the old check name, so the later flip to
"required" still adds one name to the ruleset and not four.

Nothing uses `continue-on-error`. A red run stays red, so the result is
honest. It does not block a merge only because the ruleset does not list it.

#### Cancelled runs

Both workflows have a `concurrency` block (2026-12-31). A new push to a pull
request cancels the run of the older push to the same pull request, which
then shows as `cancelled`. That is normal: read the newest run. A push to
`main` is never cancelled.

### 4.2 Workflow `Security Scan` (`.github/workflows/security-scan.yml`)

Starts on every pull request to `main` and every push to `main`.

#### Job `secrets-scan` (required)

Runs gitleaks over the full history of the pull request. The action is pinned
to a commit (`ff98106e…`, v2.3.9), because a tag can be moved to new code
(Aikido finding, 2026-12-08). It fails when a commit holds a credential.

#### Job `security-audit` (required)

Node 22, then `npm install -g npm@11`. npm 10 asks a registry address that was
retired, which answers `400` and turned this check red on every branch
(measured 2026-07-26).

It then runs `scripts/auditGate.mjs` in **three** folders: the root,
`functions/` and `scripts/agent/`. Each has its own lockfile. A root-only audit
once missed a vulnerable `brace-expansion` in `functions/` (#236, fixed by
#240 and #249).

The gate fails on an advisory of severity high or above. It retries three
times on a registry error only, then fails. It never passes when it could not
run.

`.github/audit-allowlist.json` holds dated exceptions. An entry needs a reason
and an expiry date at most 45 days away. An expired entry fails the gate again
if the advisory is still present.

The last steps set up Python and run
`skills/skill-security-scanner/scripts/scanner.py`. That script prints a JSON
report and always exits 0, so it cannot fail the job.

### 4.3 Workflow `Loop - stale PR pruner` (`.github/workflows/loop-pr-pruner.yml`)

Not a merge check. It runs each day at 09:17 UTC, and by hand. It warns on and
closes stale pull requests through the Claude Agent SDK
(`scripts/agent/run-loop.mjs pr-pruner`). It writes one comment per run on
issue #806.

It holds an API key in a public repository. Three rules keep the key safe, and
`tests/agent-loop-runner.test.ts` fails if one is relaxed:

1. The only triggers are `schedule` and `workflow_dispatch`. Never add
   `pull_request`, `pull_request_target`, `issues` or `issue_comment`.
2. The model has no shell and no file tool.
3. The model never receives a title, a body or a comment text.

The switch: repository variable `MMP_LOOP_PR_PRUNER`. A scheduled run happens
only while its value is `on` (it is `on` today). The secret is
`MMP_AGENT_API_KEY` (the only Actions secret in the repository).

### 4.4 GitHub's own security features

| Feature | State on 2026-12-31 | What it does |
|---|---|---|
| Secret scanning | enabled | Finds known secret formats in the repository |
| Push protection | enabled | Refuses a push that holds a known secret format |
| Non-provider patterns | disabled | Would also find generic secrets (private keys, connection strings) |
| Validity checks | disabled | Would say whether a found secret still works |
| Dependabot security updates | enabled | Opens a pull request for a vulnerable dependency |
| Dependabot version updates | `.github/dependabot.yml`: weekly, Monday, three npm folders | Opens grouped minor-and-patch pull requests |
| Dependabot alerts open | 14 (12 medium, 2 low) | |
| CodeQL default setup | configured, **language `actions` only**, weekly | Scans the workflow files. It does not scan the TypeScript or Python code |
| Code scanning alerts open | 3 | `actions/missing-workflow-permissions` (`security-scan.yml`), `py/clear-text-logging-sensitive-data` (`scripts/scan_secrets.py`), `js/insufficient-password-hash` (`functions/src/bracketPools.ts`) |
| Secret scanning alerts open | 0 | |

`dependabot.yml` has one entry per `package.json` because `directory` is not
recursive. `tests/dependabot-scope.test.ts` fails if a `package.json` has no
entry. It has no entry for the `github-actions` ecosystem, so the action
versions in the workflows are never updated by Dependabot.

### 4.5 Outside apps on the repository

| App | What it does | Detail |
|---|---|---|
| Greptile | AI review of each non-draft pull request; two checks | part 5 |
| Aikido | Security scanner; its findings led to #851, #853 and the gitleaks pin | part 5 |

### 4.6 The local hook

`.husky/pre-commit` runs on every `git commit`:

1. `python scripts/scan_secrets.py` stops the commit on a secret-shaped string.
2. A count of staged files prints a warning above 10 files.

`npm ci` installs the hook (`"prepare": "husky"` in `package.json`). Python must
be on `PATH`, or the commit fails.

---

## 5. Set all of this up on a new repository

Do the steps in this order. Each one names what you see when it works.

1. **Create the repository** and push the code. The three workflow files and
   `dependabot.yml` come with it.
   - Works when: `https://github.com/<owner>/<repo>/actions` lists `CI` and
     `Security Scan`.
2. **Open one test pull request** so every check runs once.
   - Works when: `gh pr checks <N>` lists the nine jobs of section 4.
   - If `security-audit` fails with `400 Invalid package tree`: the npm 11
     step is missing from the workflow.
3. **Create the ruleset** (section 2.3).
4. **Turn on the security features.** Open
   `https://github.com/<owner>/<repo>/settings/security_analysis`. Enable:
   Dependency graph, Dependabot alerts, Dependabot security updates, Secret
   scanning, Push protection. Under Code scanning click **Set up**, then
   **Default**.
   - Works when: `gh api repos/<owner>/<repo> --jq '.security_and_analysis'`
     shows `enabled` for each one.
5. **Set the workflow token to read only.** Open
   `https://github.com/<owner>/<repo>/settings/actions`. Under "Workflow
   permissions" choose **Read repository contents and packages permissions**.
   Leave "Allow GitHub Actions to create and approve pull requests" unticked.
6. **Add the one Actions secret,** only if you want the stale-PR loop: open
   `https://github.com/<owner>/<repo>/settings/secrets/actions`, click **New
   repository secret**, name `MMP_AGENT_API_KEY`. Then on the **Variables**
   tab add `MMP_LOOP_PR_PRUNER` with the value `on`. Create issue number for
   the loop log and set `LOOP_LOG_ISSUE` in `loop-pr-pruner.yml` to it.
7. **Install the outside apps** you want: Greptile
   (`https://app.greptile.com`) and Aikido. Part 5 has what each needs.
8. **Sign in the `gh` command** on the developer machine: `gh auth login`.
   - Works when: `gh auth status` names your account.
9. **Install the hook:** `npm ci` at the repo root.
   - Works when: `git config core.hooksPath` prints `.husky/_`.

---

## 6. Commands you will use every day

All work in PowerShell 5.1 and in bash.

See the checks of a pull request:

```
gh pr checks <N>
```

Wait until they finish:

```
gh pr checks <N> --watch
```

Bring a pull request up to date with `main`:

```
gh pr update-branch <N>
```

Merge (Kevin):

```
gh pr merge <N> --squash --delete-branch --admin
```

See why a job failed:

```
gh run view <run-id> --log-failed
```

Run a job again after a registry or network error:

```
gh run rerun <run-id> --failed
```

Sources for this part: `.github/workflows/ci.yml`,
`.github/workflows/security-scan.yml`, `.github/workflows/loop-pr-pruner.yml`,
`.github/dependabot.yml`, `.github/audit-allowlist.json`, `.husky/pre-commit`,
`scripts/auditGate.mjs`, `scripts/docsOnly.mjs`, `playwright.config.ts`,
`package.json`, `AGENTS.md` §2b to §2e, `HANDOFF.md` "Standing warnings", and
the `gh` commands named in each section, run on 2026-12-31.
