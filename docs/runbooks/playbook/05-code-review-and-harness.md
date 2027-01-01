# Playbook part 5: code review, gates and the coding harness

Written 2026-12-31 from the repo at commit d3012270.

This part tells a new owner, or a new AI coding agent, how development work is done in this repo. It covers the work cadence, the local gates, the test suites, each code review, the plan gate, the agent loops, and the setup of the coding harness (Claude Code and Codex).

How to read it:

- A rule is followed by its reason. The reason names the incident, the date or the pull request (PR) that the repo records.
- "NOT RECORDED" means that no file read for this part documents the step. Do not guess it. Measure it or ask the previous owner.
- "Not measured" and "UNVERIFIED" are copied from the sources. They mean what they say.
- Shell: commands for a person are for PowerShell 5.1 on Windows, one command per block. Where the repo gives a command only for bash (Git Bash on Windows, or a Linux container), the text says "bash".
- The GitHub repository is `kstruck/MMPoolsV3`. The main checkout on the Windows box is `D:\march-melee-pools`. The Firebase project is `gridiron-gamble-uzuqo`.
- A citation of "`CLAUDE.md` §N" anywhere in the repo means §N of `AGENTS.md`.

---

## 1. The development cadence

### 1.1 The order of work for one change

1. Make a task on the ACP board (1.6).
2. Make a worktree and a new branch from `origin/main` (1.3, 1.4).
3. Install fresh dependencies in the worktree (2.1).
4. Classify the change (1.2). If it is plan-gated, write the plan first (section 7).
5. Write the change and its test in the same PR (1.7).
6. Commit. Then run `git show --stat HEAD` and make sure that each file you meant to commit is there (1.5).
7. Run the eight gates and the three-tree audit gate (section 2). Record the real numbers.
8. Optional: run the Claude pre-review (section 5).
9. Run the codex review. Close each finding. Repeat until a round is clean and your own read of the diff agrees (section 4).
10. Open the PR. Write the review record in the PR body (4.9).
11. Close each finding of a Greptile report that is on the PR. Wait for the report only when the change touches money, authorization, production data or scoring (section 6).
12. Report to the owner. The owner merges. Only then start the next PR.

### 1.2 Classify the change first

The gate depends on what the change can break, not on the number of files (`mmp-change-control` §1).

| Class | What it is | Gate |
|---|---|---|
| Ordinary change | Touches none of the four triggers. Any number of files. | Own branch from `origin/main`, the eight gates, the codex review, a PR through CI. No plan document. |
| Plan-gated change | Changes behaviour in money, authorization, production data or scoring. | Plan, review log and sweep first (section 7). Then the ordinary gate. |
| Production-data mutation | Code or an action that writes, migrates, backfills or deletes production Firestore data outside a user's own normal flow. | A kill-switch that is off by default, dry-run by default, a person reads the dry-run reports before the switch is set. It is also plan-gated. |
| Deploy | Anything that reaches production. | The deploy procedure in `AGENTS.md` §3 (another part of this playbook). |

There is no lighter class for a one-file fix. Reason: an earlier "Trivial fix" row gave a weaker gate for the same change, and the weaker reading always won.

"Touches" means behaviour, not the file path. A refactor inside a money path is ordinary only if tests prove the behaviour did not change. PR #256 is the example: it moved logic out of `autoClosePools.ts`, changed no behaviour, and proved it with tests. If you cannot prove it, classify the change as plan-gated.

Reason for the four triggers: Kevin's ruling of 2026-07-22. The old rule was "any change of 2 or more files needs a plan". None of the twelve PRs merged on 2026-07-21 had a plan, and none of the four opened that night had one. Against those sixteen PRs the new rule selects one PR, #255 (the BANNED-owner authorization fix).

### 1.3 One PR at a time

Rule (`AGENTS.md` §2d, Kevin, 2026-07-21): build one PR, run each gate, run the codex review, close the findings, report to Kevin. Only then start the next PR.

Reason: about ten PRs were made in one night. On 2026-07-21 one session made 12 defects of its own. Seven were facts stated from memory that one command would have checked. Each of the 12 was found by an external reviewer and none by self-review. Throughput was not the limit. Correctness was.

### 1.4 One worktree for each task

Rule (`mmp-change-control` Rule 4): new parallel work goes in its own `git worktree` on its own branch. Do not add commits to a branch that another session can touch.

Reason: the clobber incident. PR #116 (`feat/ui-revamp`) and PR #117 (`feat/wizard-unification`) were cut before the super-admin overhaul (PRs #111 to #115, merged 2026-07-03) and merged after it. Each took its own old side of the conflicts and silently removed merged work. CI stayed green, because the tests of the removed code were removed with it.

Procedure (PowerShell):

1. Be in any folder. Run:

   ```powershell
   git -C D:\march-melee-pools worktree list
   ```

   You see the main checkout and each worktree with its branch. If another session can be active on the main checkout, ask the owner before you work there.

2. Fetch, then make the worktree with a new branch that starts at `origin/main`:

   ```powershell
   git -C D:\march-melee-pools fetch origin
   ```

   ```powershell
   git -C D:\march-melee-pools worktree add D:\mmp-<topic> -b feat/<topic> origin/main
   ```

   You see `Preparing worktree (new branch 'feat/<topic>')`. The last word, `origin/main`, is needed: without it the branch starts at whatever the main checkout has checked out, which can be old or can hold another session's commits. The skill `mmp-build-and-env` §6 gives the form without it. The branch now exists, so skip the `git checkout -b` step in 1.5; that step is for a worktree that some other tool made. If git says the branch exists, choose a new branch name. Do not use `-B`.
   Note: Claude Code makes its own worktrees under `D:\march-melee-pools\.claude\worktrees\<name>`. The command that makes them is NOT RECORDED in the repo.

3. Do not use one worktree for a series of unrelated branches. Reason: `git checkout` changes line endings only in files it rewrites. On 2026-08-28 a reused worktree kept CRLF in `functions/src/stripe.ts` (1871 carriage returns) and three tests in `tests/addon-purchase.test.ts` failed there while the same commit was green elsewhere.

4. When the work is merged, remove the worktree:

   ```powershell
   git -C D:\march-melee-pools worktree remove D:\mmp-<topic>
   ```

   Git refuses if the worktree has changes that are not committed. Commit or discard them first.

A long-lived branch must merge the latest `main` into itself before its PR opens. Then run the clobber-guard tests again and read the merge diff for deleted files that you did not delete.

### 1.5 Branch rules

Procedure (PowerShell, in the worktree):

1. Fetch first, always:

   ```powershell
   git fetch origin
   ```

   No output, or a list of updated refs, is correct. If it fails, fix the network or the login before you continue.

2. Make sure the tree is clean:

   ```powershell
   git status --short
   ```

   You must see no output. If you see files, commit them or move them away. Reason: `-b` carries changes that are not committed onto the new branch. That is how unrelated edits get into a PR.

3. Make the branch:

   ```powershell
   git checkout -b <NEW-branch-name> origin/main
   ```

   You see `Switched to a new branch`. If git says the branch exists, use a new name.

Rules and reasons:

- Use `-b`, never `-B`. `-B` resets an existing branch to `origin/main` and silently discards each commit on it. A clean `git status` does not protect you, because it reports only changes that are not committed. Recovery is `git reflog`, if you notice.
- Do not branch on a branch that has commits. To move a branch onto a newer `origin/main`, rebase it: `git rebase origin/main`.
- Name `origin/main`, never `main`. All worktrees share one local `main` ref, and it moves only when someone runs `git pull` in the main checkout. Measured 2026-07-21: local `main` was `e84dfa3` while `origin/main` was two merges ahead at `a28030d`.
- Check the scope of the PR with a three-dot diff:

  ```powershell
  git diff --stat origin/main...HEAD
  ```

  You see only the files your branch changed. A two-dot diff compares the two tips, so each commit that `origin/main` gained shows as a reverse change. Reason: on 2026-07-22 a two-dot diff on a security PR showed a 125-line `package-lock.json` "reversal". The session concluded that the PR would revert the `fast-uri` fix from #254 and rebuilt the branch. Codex disproved it. No commit on the branch touched the file.
- A scary reading of a command's output is a hypothesis, not a finding. Confirm it before you act:

  ```powershell
  git log origin/main..HEAD -- <path>
  ```

- After each commit, run `git show --stat HEAD`. Reason: commit `c8d7fa8` (2026-07-04). A `git add` stopped on a bad pathspec and silently dropped `adminClaims.ts` and `index.ts` from the commit. `git status` was clean. A clobber-guard test found it.
- Do not use `git commit --no-verify`. The pre-commit hook is the secret scanner (9.1).
- The pre-commit hook prints a warning when a commit stages more than 10 files. It does not stop the commit.

### 1.6 Each piece of work is a task on the ACP board

The ACP is the owner's task board: the "VersistAI Agent Control Plane" MCP connector. The rule is in the owner's global Claude Code instructions (`C:\Users\kevin\.claude\CLAUDE.md`, Kevin, 2026-12-13). The repo does not hold the rule. `HANDOFF.md` only cites board task numbers.

Procedure (agent tool calls, at the START of the work):

1. Call `whoami`. You get your own agent slug and the project numbers. If the ACP tools are not in the session, or the connector fails, say so in chat in those words. Do not skip the task silently.
2. Call `create_task` with `agent` = your own slug, the `project`, a `task_type` (`code` for a pull request) and an `idempotency_key`.
3. Call `claim_next_task` with that task number.
4. When the work is done, call `complete_task` with the evidence that the task type asks for. For `code` it is the PR link.

A task that only the owner can do goes to agent `kevin`. `log_activity` does not replace a task.

How to connect the ACP connector to a new account or machine: NOT RECORDED.

### 1.7 A feature ships with its test

Rule: each feature or update ships with its test in the same PR. This is a standing directive in the owner's machine memory index. The repo records it in two narrower forms:

- `docs/user-flows.md`: when a change touches a row, run that browser test. When a change adds a flow, add the row and the test in the same PR.
- `mmp-validation-and-qa` §9 says where each kind of test goes (section 3 of this part).

### 1.8 Who merges

The agent does not merge. The ruleset on `main` has a review rule that the only author cannot satisfy, so each merge is the owner's admin bypass. The command that the machine memory records for the owner is:

```powershell
gh pr merge <N> --squash --delete-branch --admin
```

When two or more PRs merge in a row, the later ones fall behind `main`. Fix that with:

```powershell
gh pr update-branch <N>
```

The ruleset and the required checks are described in another part of this playbook.

Sources: `AGENTS.md` §2c, §2d, §4; `.claude/skills/mmp-change-control/SKILL.md` §1 to §5; `docs/agent/codex-review.md`; `.claude/skills/mmp-build-and-env/SKILL.md` §5, §6; `.husky/pre-commit`; `docs/user-flows.md`; `HANDOFF.md`; `C:\Users\kevin\.claude\CLAUDE.md`; `C:\Users\kevin\.claude\projects\D--march-melee-pools\memory\MEMORY.md` (index lines only).

---

## 2. The local gates

### 2.1 Prerequisites

| Need | Detail | Reason or source |
|---|---|---|
| Node.js | 20 or 22. `functions/package.json` pins Node 22. CI uses Node 20 for `build-and-test` and `lint`, and Node 22 for `emulator-tests`, `e2e-playwright` and `security-audit`. | `mmp-build-and-env`, `.github/workflows/` |
| npm 11 | Needed for a local audit run that matches CI. | npm 10 audits against an endpoint that the registry retired. It answers `400 Invalid package tree`. Measured 2026-07-26. |
| Java | Needed for the emulator suite, the rules suite and Playwright. The skill says JRE 11 or later. CI uses Java 21. `HANDOFF.md` records the path `C:\Program Files\Eclipse Adoptium\jdk-21.0.11.10-hotspot` on the Windows box. | The Firestore and Auth emulators are JVM processes. |
| Python | Must be on PATH as `python`. | The pre-commit hook runs `python scripts/scan_secrets.py`. |
| `gh` | GitHub CLI, logged in. | PR, check and review commands. Install and login steps: NOT RECORDED. |
| `codex` | The OpenAI Codex CLI, on PATH. | Section 4. |

Set up a new worktree (PowerShell, in the worktree root). Run no gate until steps 1 and 2 have finished.

1. Install the root dependencies:

   ```powershell
   npm ci
   ```

   You see `added N packages`. Use `ci`, not `install`: `install` rewrites the lockfile. Do not run `npm i <package>` in a worktree. The machine memory records an `ENOTEMPTY` failure for it. Edit `package.json`, run `npm install --package-lock-only`, then run `npm ci`.

2. Install the functions dependencies:

   ```powershell
   npm --prefix functions ci
   ```

   You see `added N packages`. If you skip this step, the functions build fails with `TS2307` (cannot find module `stripe`).

3. Only when you will run the pre-review or a loop:

   ```powershell
   npm --prefix scripts/agent ci
   ```

4. Check the npm version:

   ```powershell
   npm --version
   ```

   You must see `11.` at the start. If you see `10.`, run `npm install -g npm@11` before you trust a local audit result.

5. Before an emulator, rules or Playwright run, give Node the Java path. Do it in PowerShell, not in Git Bash:

   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.11.10-hotspot"
   $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
   ```

   Reason: in Git Bash the PATH entries have the `/c/...` form, Node cannot find `java`, and the emulator fails silently. If the folder does not exist, install a JDK and use its folder.

### 2.2 The eight commands

Run all eight before you open a PR. Report the real numbers (for example the `Tests  N passed (N)` line), not "all green". The numbers in older documents are stale; count them yourself.

`AGENTS.md` §2e gives the list for bash. In PowerShell 5.1 you cannot use `&&`, so command 5 is two commands.

| # | Command | What it checks |
|---|---|---|
| 1 | `npx vitest run` | The root suite. |
| 2 | `npm --prefix functions test` | The functions unit suite (mocked). |
| 3 | `npm --prefix functions run test:emulator` | The functions suite against the Firestore emulator. |
| 4 | `npm --prefix functions run test:rules` | The Firestore rules tests. |
| 5 | `npx tsc -b` then `npm run build` | The frontend typecheck and the frontend build. |
| 6 | `npm --prefix functions run typecheck` | The functions typecheck (`tsconfig.test.json`). |
| 7 | `npm --prefix functions run build` | The functions build (`tsconfig.json`), the same emit that `firebase deploy` does. |
| 8 | `npm run lint:ratchet` | ESLint with `--max-warnings 893`. |

Gate 1: the root suite.

1. Be in the worktree root. Run:

   ```powershell
   npx vitest run
   ```

2. Pass: `Test Files  N passed (N)` and `Tests  N passed (N)`, exit code 0.
3. If N test FILES fail with `Cannot find module '../shared/schemas/quote'` and no assertion fails, the test harness is not ready. It is not a regression. Several root tests import `functions/src` code, which reads the generated, git-ignored folder `functions/src/shared/`. Run this once, then run the suite again:

   ```powershell
   node functions/scripts/copy-shared.mjs
   ```

   The `npm test` script at the root does both steps (`node functions/scripts/copy-shared.mjs && vitest run`). Measured 2026-08-28: 7 files failed with 2845 assertions passed; after `copy-shared`, 157 files and 2969 tests passed.
4. If you see `'vitest' is not recognized`, run `npm ci`.
5. What it holds: section 3.1. It includes the invariant tests that pin documents and configuration.

Gate 2: the functions unit suite.

1. Run:

   ```powershell
   npm --prefix functions test
   ```

2. Pass: a `[copy-shared]` line, then `Tests  N passed (N)`.
3. If it fails with `TS2307`, run `npm --prefix functions ci`.

Gate 3: the emulator suite.

1. Set `JAVA_HOME` (2.1 step 5). Run:

   ```powershell
   npm --prefix functions run test:emulator
   ```

2. Pass: the Firestore emulator starts, vitest prints its `passed` summary, and `emulators:exec` ends with exit code 0.
3. If the emulator does not start or stops silently, Java is missing or you are in Git Bash. Use PowerShell and set `JAVA_HOME`.
4. The script uses the project id `demo-mmp`. A `demo-` id cannot reach a real project.

Gate 4: the rules suite.

1. Run:

   ```powershell
   npm --prefix functions run test:rules
   ```

2. Pass: exit code 0. The runner `functions/scripts/run-rules-tests.mjs` starts one emulator, runs each `*.rules.test.mjs` file in its own Node process and wipes the emulator between files.
3. The runner fails when it finds fewer than `MIN_FILES` files (23 at this commit). Reason: a broken glob must fail the job. It must not report zero files as green.
4. Reason this gate exists: before 2026-08-15 the rules tests were run only by hand, and the `participantIds` guard from #432 ran on no PR.

Gate 5: the frontend typecheck and build.

1. Run:

   ```powershell
   npx tsc -b
   ```

   Pass: no output, exit code 0.

2. Run:

   ```powershell
   npm run build
   ```

   Pass: Vite prints the built files and `built in`. Exit code 0.

3. `npx tsc -b` does NOT typecheck `functions/`. The root `tsconfig` does not include that folder.

Gates 6 and 7: the functions typecheck and build.

1. Run:

   ```powershell
   npm --prefix functions run typecheck
   ```

   Pass: the `[copy-shared]` line, then no error.

2. Run:

   ```powershell
   npm --prefix functions run build
   ```

   Pass: no error. The output goes to `functions/lib`.

3. Reason these two are on the list: PR #612 (2026-08-27) added a fifth literal to a four-literal union in `functions/src/migrations/reconcilePaymentTruth.ts`. Each of the five gates then in use was green, `npx tsc -b` included. `npm --prefix functions run typecheck` failed with `error TS2345`. That error blocks the functions build and therefore the deploy. A codex round found it, not the gates.
4. CI ran only `typecheck` until 2026-09-19. The functions build ran in no automated gate. CI now runs both (`Build functions (deploy config)` in `.github/workflows/ci.yml`).

Gate 8: the lint ratchet. See 2.4.

### 2.3 The audit gate, in three trees

What `scripts/auditGate.mjs` does, step by step:

1. It reads `.github/audit-allowlist.json`. The path is relative to the script, so it reads the same file from each tree.
2. It runs `npm audit --json` once in the current folder. `npm audit` reads the lockfile of that folder.
3. If the output is not JSON, it prints `audit endpoint returned an error: npm audit did not produce JSON` and exits 1.
4. If the report has an `error` field, it prints the error and `audit endpoint returned an error`, and exits 1.
5. It collects each advisory of severity `high` or `critical`. One advisory is one pair of GHSA id and package name. Reason for the pair: the same GHSA can be reported against two packages, and a waiver for the first must not pass the second (qodo, #717).
6. It compares each advisory with the allow-list. An advisory fails when: it is not on the list; its entry has no `reason` or no valid `expires` date; the entry has expired; or the `expires` date is more than 45 days after today (`MAX_EXCEPTION_DAYS = 45`).
7. It prints one line for each result: `ALLOWED until <date>: ...`, `note: allow-list entry ... is not reported in this tree ...`, or `FAIL: ...`.
8. If one or more advisories fail, it prints the count and exits 1. If none fails, it prints `npm audit gate passed (no high/critical advisory outside the allow-list).` and exits 0.

It does not retry. The three-attempt retry is in `.github/workflows/security-scan.yml`. The workflow retries only when the output has the text `audit endpoint returned an error`. Reason: a real advisory must not be retried into a pass.

Reason the script exists: `npm audit --audit-level=high` cannot ignore an advisory. On 2026-10-09 two advisories had no patched release (braces <=3.0.3, node-forge <=1.4.0), so the required `security-audit` check was red on each PR with nothing to upgrade. Kevin chose a dated allow-list, not a bypass.

Reason for the 45-day rule: a date such as 2099 would make an exception permanent (codex P1 on the PR that added the gate). An expired entry fails the gate again, so nobody can forget an exception.

The allow-list file: `.github/audit-allowlist.json`. Each entry has `ghsa`, `package`, `reason` and `expires`. Add an entry only when no patched release exists. At this commit the file has one entry (picomatch, `GHSA-fc5q-39xc-vjpf`) with `expires` 2026-12-17. That date is before the date of this playbook. Measured 2026-12-31: the required `security-audit` check passes on #953 and #956, and an expired entry fails the gate while its advisory is still reported, so no tree reports that advisory now. The entry is dead (audit finding F16).

Run it the way CI does (bash; use Git Bash on Windows). Be in the worktree root.

1. Root tree:

   ```bash
   node scripts/auditGate.mjs
   ```

2. `functions/` tree:

   ```bash
   (cd functions     && node ../scripts/auditGate.mjs)
   ```

3. `scripts/agent/` tree:

   ```bash
   (cd scripts/agent && node ../auditGate.mjs)
   ```

4. Pass: each of the three commands ends with `npm audit gate passed`. A `note:` line for an allow-list entry is printed once for each tree, so three copies mean three trees ran.
5. If a run prints `audit endpoint returned an error`, the registry failed. Wait 20 seconds and run it again, up to three times. CI does the same. If it prints `FAIL:`, it is a real advisory. Do not retry.

Use subshells, not a bare `cd`. Reason: when the lines are pasted in sequence, a bare `cd functions` leaves you in `functions/`, the next `cd scripts/agent` fails, and the third tree is skipped while the transcript looks like three runs. Codex found this in the commit that added the block.

Rules and reasons:

- Run all three trees. Measured on #821 (2026-12-03): a fix checked only from the root took CI from 11 blocking advisories to 1. The one left was a critical `cross-spawn` in `scripts/agent/package-lock.json`, a tree the author did not know.
- The lockfile is the evidence, not `npm ls`. `npm ls` reads `node_modules`, which can be absent or stale. Both wrong answers on #821 came from an installed tree. To read a version from the lockfile (bash):

  ```bash
  python3 -c "import json;d=json.load(open('package-lock.json'));print(sorted({v.get('version') for k,v in d['packages'].items() if k.endswith('node_modules/<pkg>')}))"
  ```

- `npm audit fix` can make it worse. On #821 it moved `tar` from 7.5.22 to 7.5.24 and the count went from 11 to 16. Take each floor from the advisory's own affected range. Raise an `overrides` entry in the manifest of the tree that reports it: `package.json`, `functions/package.json` or `scripts/agent/package.json`. All three have an `overrides` section.
- When CI's `security-audit` fails, first look for a lockfile change on `main` (machine memory): `git log <base>..origin/main -- *lock.json`. A rebase can fix it. A local `npm audit` can lag CI; use `--cache <empty-dir>`.

### 2.4 The lint ratchet

- `npm run lint:ratchet` is `eslint . --max-warnings 893`. It exits 1 only ABOVE 893 warnings. CI's required `lint` job runs the same script.
- `npm run lint` is `eslint .`. It exits 0 at any number of warnings. It checks errors only.
- The baseline is 893 warnings and 0 errors, measured when the cap was last lowered (2026-12-26). The cap equals the measured count, so there is no headroom.
- The cap moves down only.

History of the cap: 1855, then 993 (2026-11-30), 971 (2026-12-20), 924 (2026-12-25), 893 (2026-12-26).

Reason the ratchet is a machine: it replaced a manual procedure (commit, detach to `origin/main`, run again, compare). Nobody ran it. The proof is that the document said 1881 while the measured count on `37ac1aa` was 1855.

Run it:

1. Be in the worktree root. Run:

   ```powershell
   npm run lint:ratchet
   ```

2. Pass: exit code 0. ESLint prints the warnings and no `ESLint found too many warnings` line.
3. Fail: `ESLint found too many warnings (maximum: 893)`. Your change added a warning. Remove it. Do not raise the cap.

Lower the cap:

1. Fix warnings. Count what is left with `npm run lint`.
2. Edit `--max-warnings` in the `lint:ratchet` script in `package.json`.
3. Edit the same number in `AGENTS.md` §2e and in `docs/agent/gates.md`. `mmp-change-control` §5 and the comment in `.github/workflows/ci.yml` also name the number.
4. Run `npx vitest run tests/loop-engineering-invariants.test.ts`. It fails if the numbers disagree.
5. Say in the PR body that the cap went down, and by how many.

On the Windows box a Claude Code hook also lints each edited file (9.2). It reports only. It is not a gate.

Sources: `AGENTS.md` §2e; `docs/agent/gates.md`; `scripts/auditGate.mjs`; `.github/audit-allowlist.json`; `.github/workflows/security-scan.yml`; `.github/workflows/ci.yml`; `package.json`; `functions/package.json`; `functions/scripts/run-rules-tests.mjs`; `.claude/skills/mmp-build-and-env/SKILL.md`; `.claude/skills/mmp-validation-and-qa/SKILL.md`; `HANDOFF.md`; `tests/loop-engineering-invariants.test.ts`; `tests/audit-gate.test.ts`.

---

## 3. The test suites

The framework is Vitest for unit and emulator tests and Playwright for browser tests. Coverage is not configured: do not state a coverage percentage. There are no snapshot tests.

File counts in this section were counted by listing files at commit d3012270. Test counts were not measured for this part: no test was run. The skill `mmp-validation-and-qa` gives counts from 2026-07-06 (216 root, 96 functions) and says itself that they are stale.

### 3.1 The root suite

- Command: `npx vitest run`, or `npm test` (which runs `copy-shared` first).
- Configuration: the `test` block in `vite.config.ts`. It excludes `**/node_modules/**`, `functions/**`, `**/.claude/**`, `shared/**` and `tests/e2e/**`.
- Reason for `**/node_modules/**`: on 2026-11-23 vitest collected 32 vendor test files from `scripts/agent/node_modules` and the root suite went red.
- Where the tests are: `tests/*.test.ts` and `tests/*.test.tsx` (148 files), and tests beside the code under `src/` (122 files).
- Root tests can import Cloud Functions modules. `vite.config.ts` maps `firebase-admin`, `firebase-functions` and `stripe` to hand-written mocks in `tests/mocks/`.
- `tests/fixtures/` holds shared test data (`profile-field-cases.json`).
- Component tests render with `renderToStaticMarkup` and check the string (model: `src/__tests__/billingGate.test.tsx`).

To add a root test: put `<topic>.test.ts` in `tests/`. Vitest collects it automatically. For an invariant test, name it `<topic>-invariants.test.ts`. Do not put a Playwright spec where vitest can see it.

### 3.2 The functions unit suite

- Command: `npm --prefix functions test` (`node scripts/copy-shared.mjs && vitest run`).
- Configuration: `functions/vitest.config.ts`. It includes `src/**/*.test.ts` and excludes `**/*.emulator.test.ts`.
- 163 test files under `functions/src/` at this commit.
- Firestore and Admin calls are hand-made test doubles. No emulator is needed.
- `copy-shared.mjs` copies the root `shared/` folder into `functions/src/shared/` (git-ignored).

To add one: put `<module>.test.ts` in `functions/src/__tests__/`. Model: `functions/src/__tests__/billing.test.ts`.

### 3.3 The emulator suite and the fixture matrix

- Command: `npm --prefix functions run test:emulator`. It runs `firebase emulators:exec --only firestore --project demo-mmp` around `vitest run --config vitest.emulator.config.ts`.
- Configuration: `functions/vitest.emulator.config.ts`. It includes `src/**/*.emulator.test.ts`, runs `src/__tests__/emulator/setup.ts` first, runs files one at a time, and uses a 20-second test timeout.
- 60 emulator test files in `functions/src/__tests__/emulator/` at this commit.
- Needs Java.

Two files are matrices:

- `fixtureMatrix.emulator.test.ts`: each `nfl-*.json` scenario in `src/utils/testing/scenarios` runs end to end against the emulator through the wrapped callables (real `scoreNFLWeek`, real join, submit, rebuy, finalize and payout paths, real `createNFLPool`). Each fixture's own `assertions` array is then evaluated with the same evaluator that the browser Test Suite uses. Expected values are verified by hand and are never copied from engine output.
- `settingsMatrix.emulator.test.ts`: each cell runs a deterministic generated season through the real scorer with one settings combination and compares the engine with the scenario oracle for each entry. Tie games, exact-spread pushes, missed-pick weeks and similar cases are not in it on purpose; they need expectations verified by a person.

To add an emulator test: put `<module>.emulator.test.ts` in `functions/src/__tests__/emulator/`. The suffix `.emulator.test.ts` is what sends it to the emulator configuration. To add a matrix case: add an `nfl-*.json` scenario. Do not write an edge fixture until the owner has verified the expected values (`HANDOFF.md`, "Do NOT re-do").

### 3.4 The rules tests

- Command: `npm --prefix functions run test:rules`.
- Files: `functions/scripts/*.rules.test.mjs`, 23 at this commit. They are plain Node scripts with asserts, not vitest files.
- Runner: `functions/scripts/run-rules-tests.mjs`.

To add one:

1. Write `functions/scripts/<topic>.rules.test.mjs`. Model: `squarePrivate.rules.test.mjs`.
2. Raise `MIN_FILES` in `functions/scripts/run-rules-tests.mjs` by one.
3. Run `npm --prefix functions run test:rules`. Pass: exit code 0.

### 3.5 Playwright browser tests

- Command: `npx playwright test`.
- Configuration: `playwright.config.ts`. Test folder `tests/e2e`, one Chromium worker, no retries, 120 seconds for each test, base URL `http://localhost:5199`, traces kept on failure.
- 8 spec files: `admin-claims`, `bracket-pool`, `create-pool`, `pick-fill-link`, `playoff-pool`, `squares-paid-color`, `squares-pool`, `squares-print`. Helpers: `helpers.ts`, `squaresGrid.ts`, `global-setup.ts`.

The emulator prerequisite: Playwright starts two servers itself.

1. `npm --prefix functions run build && npx firebase emulators:start --only auth,functions,firestore --project demo-mmp`. It waits for port 8080. The Auth emulator is included because the `onUserCreated` trigger must write `users/{uid}`.
2. `npm run dev:e2e` (`vite --mode e2e --port 5199 --strictPort`). It never reuses a server that is already running.

`global-setup.ts` then polls the `getServerTime` callable until the Functions emulator answers (60 seconds locally, 180 seconds in CI). Reason: port 8080 can accept connections while the functions are still loading. Measured 2026-08-24: a cold first start passed 60 seconds and failed with `getServerTime responded 404`.

Run it:

1. Run `npm ci` and `npm --prefix functions ci` in the worktree.
2. Set `JAVA_HOME` in PowerShell (2.1 step 5).
3. Install the browser once. This command is from `.github/workflows/ci.yml`:

   ```powershell
   npx playwright install chromium
   ```

4. Run:

   ```powershell
   npx playwright test
   ```

5. Pass: the list reporter ends with `N passed`. Tests marked "expected to fail" are reported as such; that is correct.
6. If it fails at start-up, look for a process that holds port 8080 or 5199, and check Java.

Rules written into the tests:

- Port 5199 is used only by these tests. Reason: a stray `npm run dev` on 5173 from another checkout was reused silently.
- Passwords need an upper-case letter and a character that is not a letter or digit (`TestPass123!`). A plain password fails registration silently, and the failure shows later as a timeout.
- Do not wait for `networkidle`. Firestore keeps a listen channel open, so it never comes.
- Use `npx firebase`, not bare `firebase`.

`docs/user-flows.md` is the map of browser tests. It has one row for each thing a person does in a pool, and says which test does it. `bracket-pool.spec.ts` has seven tests for known bugs, each marked "expected to fail". When a bug is fixed, the test reports "expected to fail, but passed": delete its `test.fail()` line in that PR.

To add a browser test: write `tests/e2e/<flow>.spec.ts` (`.spec`, not `.test`). Use `registerFreshUser` from `helpers.ts` with a unique email. Add the row to `docs/user-flows.md` in the same PR.

In CI, `e2e-playwright` runs but is not a required check (Kevin, decision D4, 2026-08-24). It is skipped on a PR that changes only `.md` files (Kevin, 2026-12-19). The workflow comment says to add it to the required checks after about a week of green runs with no flakes. Whether that week has passed is NOT RECORDED.

### 3.6 Invariant tests that pin documents and configuration

These run in the root suite, so the required CI job `build-and-test` enforces them. They read source files and documents as text. If one fails after your change, do not weaken the assertion. Find what your change removed.

| Test file | What it pins |
|---|---|
| `tests/loop-engineering-invariants.test.ts` | The lint ratchet number in `package.json`, `AGENTS.md` §2e and `docs/agent/gates.md`. CI runs the ratchet and the functions build. `docs/plans/PLAN-LOOPS.md` exists and its ledger covers the loop skills. The header and row shape of `LOOP-LOG.tsv`. `CLAUDE.md` is exactly `@AGENTS.md`. `AGENTS.md` keeps headings 1, 2, 2b, 2c, 2d, 2e, 3, 4, 5. Each `docs/agent/` file that `AGENTS.md` links exists. The `verifier` agent has no write tools. |
| `tests/docs-state-invariants.test.ts` | Statements of deploy state in the operator documents (`HANDOFF.md`, `docs/runbooks/PICKUP-PRESEASON-PILOT.md`) must agree. Reason: "which SHA is deployed" was wrong three times. |
| `tests/help-glossary-invariants.test.ts` | Each glossary heading in `CONTEXT.md` has a mirror in `src/help/glossary`, and each mirror names a heading that exists. |
| `tests/archive-refs-invariants.test.ts` | Runs `scripts/verifyArchiveRefs.mjs`: no broken link to an archived document, no reference to a deleted one, each deletion recorded in `docs/archive/deleted-docs.txt`. It needs `origin/main`. |
| `tests/admin-surface-invariants.test.ts` | The clobber guard: the eight Super-Admin tabs, `OperationsPanel`, the restored exports in `functions/src/index.ts`, the kill-switch shape of `autoClosePools`. |
| `tests/audit-gate.test.ts` | The decision logic of `scripts/auditGate.mjs`. |
| `tests/pre-commit-file-count.test.ts` | The more-than-10-files warning in `.husky/pre-commit`, by running the real hook in a throwaway repository. |
| `tests/docs-only-e2e-skip.test.ts` | `scripts/docsOnly.mjs`, which decides that a PR changes only `.md` files. |
| `tests/dependabot-scope.test.ts` | Each `package.json` in the repo is watched in `.github/dependabot.yml`. |
| `tests/agent-pre-review.test.ts`, `tests/agent-loop-runner.test.ts`, `tests/agent-audit-sweep.test.ts` | The pure code of `scripts/agent/` (section 5 and 8). The loop-runner test fails if a trigger is added to the pruner workflow or a permission is widened. The audit-sweep test fails if a write method name appears in `audit-reader.mjs`. |
| `tests/dockerfile-*.test.ts`, `tests/nginx-scanner-paths.test.ts`, `tests/csp-invariants.test.ts`, `tests/deploy-bundle-invariants.test.ts`, `tests/firestore-index-coverage.test.ts`, `tests/feature-flags-parity.test.ts`, `tests/roles-parity.test.ts` | Build, container, security-header, index and flag configuration. The file names say what each one reads. Their content was not read for this part. |

### 3.7 tests/docker

`tests/docker/www-image.sh` (bash) runs the two built `www` images and proves that they work as non-root containers. It follows the Aikido scan of 2026-12-08 (ACP #79). CI's `www-image` job builds both images and runs it. To run it on a machine with Docker (bash):

```bash
docker build --build-arg VITE_FIREBASE_PROJECT_ID=gridiron-gamble-uzuqo -t mmp-www:p .
docker build --build-arg VITE_FIREBASE_PROJECT_ID=mmp-staging-check     -t mmp-www:s .
bash tests/docker/www-image.sh mmp-www:p mmp-www:s mmp-staging-check
```

Pass and fail output of the script: not read for this part.

### 3.8 What the suites do not prove

- A passing suite is not evidence for a surface that has no test. The skill lists, as of 2026-07-06: squares payout functions, e-mail and reminders, Stripe webhooks, most UI components, and the behaviour of the Super-Admin dashboard. That list is old; later PRs added tests (for example #930 added reminder tests). Measure before you rely on it.
- A UI claim needs a screenshot or a page snapshot. A production-data claim needs dry-run output.
- The in-app Test Suite tab in Super-Admin creates real pools in production Firestore and does not clean up. Running it is a production-data decision.

Sources: `.claude/skills/mmp-validation-and-qa/SKILL.md`; `vite.config.ts`; `functions/vitest.config.ts`; `functions/vitest.emulator.config.ts`; `functions/package.json`; `functions/scripts/run-rules-tests.mjs`; `functions/src/__tests__/emulator/fixtureMatrix.emulator.test.ts`; `functions/src/__tests__/emulator/settingsMatrix.emulator.test.ts`; `playwright.config.ts`; `tests/e2e/global-setup.ts`; `tests/e2e/helpers.ts`; `docs/user-flows.md`; `.github/workflows/ci.yml`; the test files named in 3.6 (header comments); `tests/docker/www-image.sh`; `HANDOFF.md`.

---

## 4. Codex cross-model review

### 4.1 The rule and its reason

Run `codex` (the OpenAI Codex CLI) on your own diff before you open any PR (`AGENTS.md` §2c).

Reason: a second model does not have the blind spots of the first. Self-review fails to find the defect you just made. Measured history:

- 2026-07-21: one session made 12 defects of its own. Seven were facts stated from memory. Four were the same class of bug that the session had just fixed in other code. Each one was found by an external reviewer, none by self-review.
- The first codex review under this rule was on `tests/docs-state-invariants.test.ts`. It found that the guard matched only one of the three wordings that the documents use.
- 2026-07-21 run: #245 took 4 rounds and 11 findings, #248 took 9 rounds, #250 took 4 rounds and 15 findings. Round 1 finds defects in the code. Rounds 2 and later find defects in the fixes. Three times codex found a test that looked like a guard and did not guard.
- Of those 30 findings, 3 were rejected. Two would have made a monitor report a healthy job as unhealthy for ever. One asked for a mechanism that does not exist.
- 2026-08-27, #612: a codex round found the functions type error that five green gates missed (2.2).
- 2026-07-30, #322: codex round 3 was clean, and self-review then found a reachable error path with text that blamed the wrong subsystem. So a clean round is not the whole review.

### 4.2 Install and login

How to install the Codex CLI: NOT RECORDED. The repo records only that `codex` is on PATH, with `codex-cli 0.154.0` on the Windows box (2026-12-13) and `codex-cli 0.163.0` in the cloud container (2026-11-18).

Windows box:

1. In any folder, run:

   ```powershell
   codex login status
   ```

   You must see `Logged in using ChatGPT`.

2. If you see `Not logged in`: the command to log in with a ChatGPT account is NOT RECORDED. The login is stored in `~/.codex`.
3. Do not run `codex logout` on the default login to try an API key. Reason: whether the Codex desktop app shares that login was not measured, and the owner uses that app. To try a key, use a second folder for this shell only (bash):

   ```bash
   export CODEX_HOME="C:/Users/kevin/.codex-api"
   codex login status
   ```

   Unset `CODEX_HOME` to go back.

Cloud container (Claude Code on the web), bash:

1. Codex starts logged out there. Each call fails with `401 Unauthorized: Missing bearer or basic authentication` until you log in. The environment has `OPENAI_API_KEY`. Run:

   ```bash
   printenv OPENAI_API_KEY | codex login --with-api-key
   ```

   The `--api-key` flag is no longer supported.

2. Do not record the round as OWED because codex starts logged out. Reason: until 2026-11-18 the document said that codex could not run in the cloud. A cloud session skipped a mandatory reviewer because of it. On #699 three rounds then ran in the cloud, and rounds 1 and 2 each found a real defect.

### 4.3 Which model on which machine

The model follows the login. Run `codex login status` first.

| Machine | Login | Model | State |
|---|---|---|---|
| Windows box | ChatGPT | no `-m` | The rule since 2026-12-31: `AGENTS.md` §2c names no model. The run prints the model it used (`gpt-6.3-astra` that day). Rounds run on the ChatGPT plan and are not API-billed. |
| Windows box | ChatGPT | `-m gpt-5.6-terra` | Worked 2026-12-13. Refused since 2026-12-28. |
| Windows box | ChatGPT | `-m gpt-6.2-sol` | Refused (first error below). |
| Windows box | API key from the owner's OpenAI organization | any | Refused (second error below). |
| Cloud container | API key from `OPENAI_API_KEY` | not recorded | Not measured since the model rule changed. |

The two refusal errors:

1. ChatGPT login with `-m gpt-6.2-sol`:
   `400 The 'gpt-6.2-sol' model is not supported when using Codex with a ChatGPT account`
2. API-key login with a key from the owner's OpenAI organization. The key is accepted and then each call fails:
   `400 This organization cannot be used for Codex usage because it is enrolled in the monthly API Credits benefit with ChatGPT subscriptions` (code `codex_byok_restricted_by_api_credit_promo`).
   The organization gets a monthly API credit from the ChatGPT subscription. OpenAI does not allow Codex on a key from an organization that has it. Kevin keeps the credit (2026-12-13). Do not propose to cancel it.

In the cloud container the key can belong to the same organization. If the review is refused with `codex_byok_restricted_by_api_credit_promo`, it is a real outage of the API-key route. Write the round up as OWED with that error code.

A later measurement that the repo does not hold: the owner's machine memory index has a line dated 2026-12-28. It says that the ChatGPT login now refuses `-m gpt-5.6-terra`, and that a run with no `-m` (the configured default, `gpt-6.3-astra`) works. So probe before each paid round (4.4), and use the model that answers.

Measured again on the Windows box on 2026-12-31 (`codex-cli 0.177.4`, "Logged in using ChatGPT"): the probe with `-m gpt-5.6-terra` answers `The 'gpt-5.6-terra' model is not supported when using Codex with a ChatGPT account.` The same probe with no `-m` answers `OK`. `AGENTS.md` §2c and `docs/agent/codex-review.md` were corrected the same day (audit finding F6): they name no model, and the commands below have no `-m`.

### 4.4 The probe

Before a paid round, prove that the model answers (bash; `</dev/null` is required):

```bash
codex exec --skip-git-repo-check -m <model> "Reply with exactly: OK" </dev/null
```

Pass: the reply is `OK`. If you get one of the two errors in 4.3, that model cannot run on this login. Try the run with no `-m`. If no model answers, the round is OWED (4.8).

### 4.5 Run a review round

1. Be in the worktree root. Commit your work first. `--base` reviews HEAD only.
2. Fetch:

   ```powershell
   git fetch origin
   ```

3. Check the scope:

   ```powershell
   git diff --stat origin/main...HEAD
   ```

   You see only your files.

4. Run the round (bash). On the Windows box, as the repo records it:

   ```bash
   codex exec review --base origin/main </dev/null
   ```

   Pass no `-m`. Write the model the run prints (its `model:` line) in the PR body.
   For work that is not committed yet, use `codex exec review --uncommitted`. It reports nothing after the work is committed.
   For a stacked branch, give the parent branch's head SHA as the base, not `origin/<parent>` (machine memory).

5. From PowerShell, the form that the repo records as working on #874 is:

   ```powershell
   cmd /c "codex exec review --base origin/main < NUL > out.txt 2>&1"
   ```

   Then read `out.txt`.

6. Wait. Do not move HEAD while it runs. Do not run `git checkout --detach` or change branch in that worktree. Reason: the review then sees an empty diff and the paid round must be run again (standing rule from #687, 2026-09-10).
7. Read the final verdict. Exit code 0 is not a review. Two failures look like a pass:
   - Each command of the run fails with `CreateProcessAsUserW failed: 5 (Access is denied.)`. The run ends with "the requested diff could not be inspected" and still exits 0. Count the `git diff` commands that succeeded. Retry once.
   - Codex's sandbox could not start esbuild, so it could not run Vitest. A clean codex round is a read of the diff plus `tsc` and eslint. It is not proof that the tests pass.
8. Use a new codex session for each round (machine memory).

Rules and reasons:

- `--base origin/main`, never `--base main`. Local `main` is stale in a worktree, and the review then reports on code that the PR did not touch.
- `</dev/null` on each `codex exec`. A `codex exec` in the background waits on stdin and hangs without it (machine memory).

### 4.6 Rounds and the cap

- Expect several rounds. Use judgement up to 10 rounds for each artifact. Past 10, ask Kevin first and say why (Kevin, 2026-07-27).
- Reason for 10: the cap was 5. A 5-round stop left two P1 findings open on #311, and closing them took six more rounds.
- Code written to close a finding has never been reviewed. It needs its own round.
- Rounds are paid. Do not use them on trivial diffs.
- The cap is 10, flat. An exception once allowed 5 more rounds when a qodo finding forced them (Kevin, 2026-08-18, after #472 merged three lines without review). Qodo is cancelled, so nothing can trigger it. The text is kept in `docs/agent/codex-review.md` as history only.
- A failed invocation is not a round.

### 4.7 Absorb or reject each finding

1. For each finding, check the claim against the code. Codex is not automatically right.
2. If it is right, fix it. The fix is new code, so it needs its own round.
3. If it is wrong, reject it and write the reason and the evidence. A rejection is a correct outcome.
4. Do not leave a finding without a written decision.

### 4.8 The stopping rule and the OWED wording

Stop when all of these are true:

1. A codex round came back clean.
2. Your own read of the diff agrees. A clean round 1 is not the review.
3. Each finding of a Greptile report that is on the PR is closed (section 6). For a change that touches money, authorization, production data or scoring, Greptile's first report has arrived, or its completed pause signal.

The stopping rule is evidence, not the round counter.

If you stop with findings open, write them in the PR body as named, unresolved findings. Say plainly that the PR carries them. Let Kevin decide. Do not report a PR as done while you hold findings.

An unavailable reviewer is not a clean reviewer. If the login really fails or the review cannot complete:

1. Run the other gates.
2. Review the diff yourself.
3. Write in the PR body, in these words, that **the codex round is OWED**, and name what failed (the command and the error).
4. Do not report §2c as satisfied.

Use the OWED wording only for that case.

### 4.9 What to write in the PR body

| Item | Words |
|---|---|
| The gates | The real numbers of each gate. |
| Codex | The model, the number of rounds, each finding with "fixed" or "rejected" and the reason. |
| Codex not run | "the codex round is OWED", and what failed. |
| Findings left open | Each one by name, as an unresolved finding. |
| Second reviewer | What Greptile reported and how each finding was closed, or "No second reviewer: Greptile did not report.", or "No second reviewer: Greptile is paused (no credits)." |
| Classification | Say it when the change is close to a trigger (1.2). |
| Functions deploy | Which functions the change touches (deploy by name; `AGENTS.md` §3). |
| Scoring engine | Say that the change deploys into a live scorer (machine memory). |
| Lint cap | Say it when the cap was lowered. |

A PR template file is not in the repo.

Sources: `AGENTS.md` §2b, §2c; `docs/agent/codex-review.md`; `HANDOFF.md`; `C:\Users\kevin\.claude\projects\D--march-melee-pools\memory\MEMORY.md` (index lines "Tool gotchas").

---

## 5. The optional Claude pre-review and the scripts in `scripts/agent/`

### 5.1 What the pre-review is

`node scripts/agent/pre-review.mjs` runs a read-only Claude Agent SDK reviewer on `origin/main...HEAD`. Added 2026-11-23.

- It is optional.
- It runs BEFORE codex, to remove the cheap findings before a paid round.
- It is NOT a round. It does not replace codex or the second reviewer. Reason: this reviewer is the same model family as the author, so it has the same blind spots.
- It reviews committed work only (HEAD).
- Whether it reduces codex rounds is not measured.

Why the folder exists: the Claude plan includes a monthly API credit. It covers the Claude API and the Claude Agent SDK. It does not cover Claude Code. It expires each billing cycle. These scripts are how the repo spends it. `scripts/agent/` has its own `package.json` so that the SDK's native binary does not enter the frontend build.

### 5.2 Set it up

1. Create an API key in the Console organization that is linked to the Claude plan (platform.claude.com, API keys).
2. Store it in the user environment variable `MMP_AGENT_API_KEY`. The exact command to set a user environment variable is NOT RECORDED.
3. Do NOT put it in `ANTHROPIC_API_KEY`. Reason: Claude Code reads that name. A key that holds only the plan's credit then makes each Claude Code session on the machine fail with `Credit balance too low`.
4. In the worktree root, once for each worktree:

   ```powershell
   npm --prefix scripts/agent ci
   ```

5. Read the billing warning (5.4) before the first run.
6. Prove the key with the probe:

   ```powershell
   node scripts/agent/probe.mjs
   ```

   Pass: `PROBE OK. model=... apiKeySource=ANTHROPIC_API_KEY reply="OK"` and an estimated cost. Then open `https://platform.claude.com/settings/billing` and make sure that "Promotional credits" went down by about that cost.
   Fail: `PROBE FAILED` or `PROBE REFUSED` with the reason. Exit code 2.

### 5.3 Run it

1. Commit your work. Fetch:

   ```powershell
   git fetch origin
   ```

2. Run:

   ```powershell
   node scripts/agent/pre-review.mjs
   ```

   Options: `--base <ref-or-sha>` (for a stacked branch give the parent's head SHA), `--model <id>` (default `claude-fable-5-2`), `--max-budget-usd <n>` (default 5), `--max-turns <n>` (default 80).

3. Read the exit code:

   | Exit | Meaning |
   |---|---|
   | 0 | CLEAN |
   | 1 | FINDINGS |
   | 2 | INCONCLUSIVE: the review did not complete or could not start (no key, credit exhausted, budget or turn limit). It is never "clean". |

4. Read each `NOTE: NOT REVIEWED` line. The verdict does not cover those parts (a large lockfile diff, binary files).
5. Each run adds one row to `%USERPROFILE%\.mmp-agent\cost-log.tsv` (or the path in `MMP_AGENT_COST_LOG`).

How it protects the machine:

- The reviewer holds only `Read`, `Grep` and `Glob`. It loads no user, project or local settings.
- It reads a throwaway detached worktree of HEAD that holds tracked files only (`worktree.mjs`). Reason: the diff is untrusted text. In the developer's checkout one injected line could make it read an ignored `.env` or a service-account key (codex round 2 on the PR that added it).
- If the subprocess did not authenticate with the injected key, the run stops before the first model call.

### 5.4 The billing warning

"Paid by the credit" is a statement about billing. Only the Console billing page can confirm it.

- The first real run cost $1.06 of real money. It was started from inside a Claude Code session, the reviewer inherited that session's `CLAUDE_CODE_*` variables, and it was billed as Claude Code. The script's own check passed.
- Measured with three calls of the same size on one key: plain API call, credit paid; Agent SDK with no `CLAUDE*` variable inherited, credit paid; Agent SDK with the session variables inherited, purchased balance paid.
- `buildChildEnv` now drops each inherited `CLAUDE*` and `ANTHROPIC_*` variable. Which single variable causes the wrong billing is not known.
- Nothing in the script can refuse a wrongly billed run. Only an empty purchased balance does. Auto-reload OFF stops the card being charged for more; it does not protect credits already bought. On 2026-11-23 the purchased balance was $14.77, all of it exposed.

Procedure for each run:

1. Open `https://platform.claude.com/settings/billing`. Note the "Credit balance" figure and the "Promotional credits" figure.
2. Run the script.
3. Open the page again. "Promotional credits" must be lower. "Credit balance" must not have moved.
4. If a run ends in `Credit balance is too low` while credit is left, it is this failure again. Read the billing page before you run anything else.

### 5.5 Each script in `scripts/agent/`

| File | What it does |
|---|---|
| `pre-review.mjs` | The pre-review (5.1 to 5.3). |
| `probe.mjs` | One small Agent SDK call (default model `claude-haiku-5-5`, one turn, no tools). It proves that the subprocess authenticated with the injected key and that a model call completed. It does NOT prove which balance paid. |
| `run-loop.mjs` | The loop runner (section 8). It runs `pr-pruner` or `audit-sweep` through the Agent SDK. The default mode is a dry run. Exit 0 = CLEAN, 1 = FINDING, 2 = anything else. It always prints exactly one log row. |
| `post-loop-row.mjs` | Plain code, no model. It posts one loop-log row as a comment on the loop-log issue (#806). It runs in its own workflow job with a token for issue comments only. When the loop job left no row, it posts an `ERROR` row. Exit 2 on failure. |
| `lib.mjs` | Pure helpers with no SDK import: the key name, the exit codes, the environment filter, the review options and prompt, the verdict parser, the cost log. The root test suite imports it, so it must not import the SDK. |
| `run.mjs` | The one place that loads the Agent SDK and runs a query. It aborts before the first model call when the key source is wrong. |
| `worktree.mjs` | Makes and removes the throwaway worktree for the reviewer. |
| `loop-lib.mjs` | Pure helpers for the runner: the row format, the pruner rules (14 days stale, the `keep` label, trusted warning authors), the pruner's four tool handlers, the loop profiles and the list of loops the runner refuses. |
| `pruner-tools.mjs` | Wraps the pruner handlers as four in-process tools: `list_open_prs`, `inspect_pr`, `warn_pr`, `close_pr`. |
| `audit-lib.mjs` | The audit sweep's checks, catalogue of action names and row builder. Window 30 days; it refuses to read more than 20,000 rows. |
| `audit-reader.mjs` | The only code in the folder that touches Firestore. Four fixed reads, no write. A test fails if a write method name appears in it. |
| `audit-tools.mjs` | Wraps the audit checks as four tools that take no input: `read_audit_window`, `check_row_shape`, `check_action_coverage`, `check_targets`. |
| `package.json`, `package-lock.json` | The third dependency tree: `@anthropic-ai/claude-agent-sdk` 0.3.358 and `zod` 4.6.7, with an `overrides` entry for `cross-spawn`. The audit gate and Dependabot both cover it. |

### 5.6 The `verifier` agent

File: `.claude/agents/verifier.md`. It is a Claude Code subagent, the checker half of maker and checker.

- Tools: `Read`, `Grep`, `Glob`, `Bash`. It has no `Edit` and no `Write`.
- `Bash` can still write. The ban on `sed -i`, `tee`, redirection into a repo file, `git checkout --`, `git apply` and `patch` is an instruction in the prompt, not a sandbox. A verdict from a run that wrote to the tree is void.
- What it checks, in order: did the diff move the grader (tests, workflows, `package.json`, `eslint.config.js`, `firestore.rules`); does each guard really guard; is the test evidence real (it runs the gate again); is the change correct; does the change follow the rules.
- Output: `VERDICT: PASS | FAIL | INCONCLUSIVE`, `GRADER TOUCHED`, `FINDINGS`, `EVIDENCE`.
- Use it when a change is ready for review and you want a judgement from something that did not write the code. It is the same model family as the author, so it does not replace codex.
- `tests/loop-engineering-invariants.test.ts` fails if the agent gets a write tool or if the shell ban loses a command.

Sources: `scripts/agent/pre-review.mjs`; `scripts/agent/probe.mjs`; `scripts/agent/run-loop.mjs`; `scripts/agent/post-loop-row.mjs`; `scripts/agent/lib.mjs`; `scripts/agent/run.mjs`; `scripts/agent/worktree.mjs`; `scripts/agent/loop-lib.mjs`; `scripts/agent/pruner-tools.mjs`; `scripts/agent/audit-lib.mjs`; `scripts/agent/audit-reader.mjs`; `scripts/agent/audit-tools.mjs`; `scripts/agent/package.json`; `.claude/agents/verifier.md`; `docs/agent/codex-review.md`; `AGENTS.md` §2c; `tests/loop-engineering-invariants.test.ts`.

---

## 6. The second reviewer

### 6.1 State on 2026-12-31

- Qodo is cancelled (Kevin, 2026-12-02). It can never report again.
- Greptile reviews again since 2026-12-25. The credits on the free account renewed for one month. The credits are few, and Kevin wants them kept for larger work.

### 6.2 Greptile: setup

How Greptile was connected to the GitHub repository (the app install, the account, the settings): NOT RECORDED. No Greptile configuration file is in the repo. The repo records only its behaviour.

### 6.3 Greptile: behaviour

- It reviews each PR that is not a draft, automatically. No way to keep it off a small PR is known.
- It skips drafts. A PR opened as a draft gets no review until it is marked ready.
- It reports as two checks: `Greptile Security` and `Greptile Review`. Measured: both `success` on #930 (2026-12-25), #936, #938 and #941 (2026-12-27).
- On #930 the security report came within a few minutes of the PR opening, and the review finding a few minutes later.
- It is a good reviewer. On #820 and #821 it found an attribution hole that three codex rounds missed (`testSmsHttp` passed an empty context), a latency defect (the usage recorder awaited `batch.commit()` with no bound), and a wrong claim in a PR description. On #930 it found that the new tests did not call `checkPaymentReminders`; six tests went in as `d32ac7d3`.
- A push can dismiss its approval. That is an accepted cost. Do not hold a push that the PR needs to keep an approval. Say once whose approval went. Dismissal is not consistent (on #820 a push left the approval in place), so check.

### 6.4 The rules

1. When a Greptile report is on the PR, it is part of the gate. Absorb or reject each finding with written evidence, reply in its thread, and resolve the thread.
2. Do not hold a small PR for it. Do not toggle draft to get a second review. Do not list it as pending. Do not tell Kevin to hold a merge for it.
3. A change that touches money, authorization, production data or scoring is not a small PR. It waits for Greptile's first report: both checks completed on the current head. The only other way out is the completed pause signal (6.5). Reason: codex found that the report is absent for the first minutes after a PR is marked ready, so "did not report" was a way to merge a high-risk change before the reviewer ran. Waiting for a first report uses no extra credit.
4. A re-review uses a credit. Trigger one only on a change that touches one of the four, or when Kevin asks.
5. Write one line in the PR body (4.9). Do not report a second review as done when none ran.

### 6.5 The pause signal

The credits can run out. Then the pause is back at once, with no word from Kevin.

- The signal is a check that has COMPLETED: `Greptile Security` finished as `neutral` or `skipping`.
- Then do not wait for it. Write "No second reviewer: Greptile is paused (no credits)." The merge gate is then CI green, a clean codex round and your own read.
- A check that is absent or `pending` is NOT the signal. `Greptile Review` is absent on a draft and for the first minutes after a PR is marked ready.

Reason: Greptile was paused from 2026-12-03 to 2026-12-25. On 2026-12-16 the body of #888 and the chat both told Kevin to wait for a report. Kevin: "Greptile is paused - no credits, I have told you this multiple times. I merged 888."

### 6.6 Check the check runs, not the badge

On 2026-12-03 `Greptile Security` returned `neutral` with "Your organization has run out of review credits", `Greptile Review` did not appear, and an `APPROVED` review was still on the PR.

1. In the worktree, run:

   ```powershell
   gh pr checks <N>
   ```

2. Pass: `Greptile Security` is `pass` (success, not neutral) and `Greptile Review` is present and `pass`.
3. If `Greptile Security` shows `neutral` or `skipping`, the pause applies (6.5).
4. Judge how fresh a review is by its `submitted_at`, never by the SHA printed beside it. GitHub moves a review's `commit_id` to the current head.

### 6.7 Read all three comment surfaces

A report is not absent until each surface is empty: issue comments, inline PR comments and the reviews endpoint. Filter on `updated_at`. Page until a page comes back empty. Reason: qodo spread one report over the three surfaces and edited its comment in place, so `created_at` did not move.

Bash:

```bash
for s in issues/<N>/comments pulls/<N>/comments pulls/<N>/reviews; do
  p=1; while :; do
    out=$(gh api "repos/kstruck/MMPoolsV3/$s?per_page=100&page=$p")
    [ "$(jq length <<<"$out")" -eq 0 ] && break
    jq -r '.[] | "\(.user.login)\t\(.updated_at // .submitted_at)"' <<<"$out"
    p=$((p+1))
  done
done
```

Pass: one line for each comment or review, with the author and the time. Do not use `--paginate` in Claude Code on the web: it can stop silently after the first page.

### 6.8 Force a re-review

Only for a change that touches one of the four triggers, or when Kevin asks.

1. Move `SINCE` forward FIRST (bash). If you do not, an old review reads as a fresh one:

   ```bash
   SINCE=$(date -u -d '1 second ago' +%Y-%m-%dT%H:%M:%SZ)
   ```

2. Toggle draft. On the Windows box:

   ```powershell
   gh pr ready <N> --undo
   ```

   ```powershell
   gh pr ready <N>
   ```

   In Claude Code on the web (`gh` porcelain and GraphQL are refused there; these routes are a `ccr/` shim, not GitHub REST endpoints; verified on #820 and #821):

   ```bash
   gh api repos/kstruck/MMPoolsV3/pulls/<N>/ccr/convert_to_draft -X POST
   gh api repos/kstruck/MMPoolsV3/pulls/<N>/ccr/ready_for_review  -X POST
   ```

3. Wait for both checks to complete. Then read the three surfaces (6.7) and keep only items newer than `SINCE`.

### 6.9 Qodo: the cancelled history

- Dormant 2026-07-25 to 2026-07-30. Dormant 2026-08-19 to 2026-09-01. Restored 2026-09-01. Cancelled 2026-12-02. Kevin: "Qodo subscription cancelled. No longer active. I am testing greptile (https://www.greptile.com/) as a replacement."
- Do not wait for qodo. Do not arm a watcher. Do not load the skill `mmp-qodo-cycle`.
- Reason for the strong wording: the documents said "LIVE" for a day after the cancellation. On 2026-12-02 a session marked #820 ready so qodo could review it, waited, used the one re-review trigger, and then had to report that qodo did not post. A gate with no reviewer behind it cannot be satisfied.
- The qodo procedure was deleted on 2026-12-03 from the rule file and on 2026-12-09 from the skill. `git log -p -- CLAUDE.md` and `git log -p -- .claude/skills/mmp-qodo-cycle/SKILL.md` have the old text.
- Calibration, for whoever evaluates the next reviewer: qodo's defect findings were 17 of 17 valid. Its style findings were 7 of 7 rejected as wrong for a camelCase TypeScript codebase. Its summary came up to 16.5 minutes before its findings (#432), so quiet was not a verdict.
- The skill folder `mmp-qodo-cycle` is kept as history only.

### 6.10 Aikido

What the repo and the machine record:

- An "Aikido first-scan" of 2026-12-08 produced findings. PRs #851 and #853 fixed them: dependencies, an SSRF in `joinPreview`, the gitleaks action pinned to a commit, and the `www` container made to run as the non-root nginx user (ACP #79).
- Marks of those fixes: the pin comment in `.github/workflows/security-scan.yml`; `Dockerfile`; `functions/src/joinPreview.ts` and `functions/src/expertPicks.ts` with their tests; `tests/dockerfile-non-root.test.ts`; `tests/docker/www-image.sh`.
- Aikido also raised findings on PRs: on #830 (against the `mmp-qodo-cycle` skill) and on #789 (`mmp-docs-and-writing`). `HANDOFF.md` names an "Aikido fix `381f97cb`" on the open PR #856.
- The machine's Claude Code settings enable the plugin `aikido@claude-plugins-official`.
- No Aikido workflow or configuration file is in the repo. How Aikido is connected to GitHub, which scans it runs, and whether its result is a required check: NOT RECORDED.
- No rule in `AGENTS.md` names Aikido as a gate.

### 6.11 CodeQL

- Archived documents from 2026-07 and 2026-08 list `CodeQL` and `Analyze (actions)` among the checks that passed on PRs (for example `docs/archive/MORNING-2026-08-05.md`).
- No CodeQL workflow file is in `.github/workflows/` (the folder holds `ci.yml`, `loop-pr-pruner.yml` and `security-scan.yml`).
- CodeQL is not one of the six required contexts that `mmp-change-control` §5 lists.
- Where CodeQL is configured, and whether it still runs: not recorded in a repo file. Measured from GitHub on 2026-12-31 (part 4, section 4.4): it is GitHub's "default setup", it runs on every pull request, and it scans the language `actions` only.

Sources: `AGENTS.md` §2b; `docs/agent/second-reviewer.md`; `.claude/skills/mmp-qodo-cycle/SKILL.md`; `.claude/skills/mmp-change-control/SKILL.md` §1, §5; `HANDOFF.md`; `.github/workflows/security-scan.yml`; `Dockerfile` (comment at line 105); `tests/docker/www-image.sh`; `tests/dockerfile-non-root.test.ts`; `docs/archive/MORNING-2026-08-05.md`; `C:\Users\kevin\.claude\settings.json`.

---

## 7. The plan gate

### 7.1 When it is required

A plan is required when a change touches money, authorization, production data or scoring (1.2). It is not required otherwise. `mmp-change-control` §1 has the trigger list and is the authority. Say the classification when a change is close to a trigger. When in doubt, take the gate.

| Trigger | Examples from the skill |
|---|---|
| Money | `functions/src/stripe.ts`, billing configuration, `payoutRecords.ts`, the payment ledger, quote and coupon engines |
| Authorization | `firestore.rules`, the exports of `functions/src/index.ts`, `lib/systemGuards.ts`, `lib/assertRole.ts`, `adminClaims.ts` |
| Production data | Backfills, migrations, sweeps, `fix*` and `recalculate*` operations |
| Scoring | The scoring engines and finalization paths |

Money invariant: Stripe is for commissioner hosting fees only. The platform does not touch participant entry fees. No change may propose that it does.

### 7.2 The order: plan, review log, sweep, sign-off

1. Write `PLAN-<SCOPE>.md`. Sections: implementation status, goal, phased approach (each phase can ship alone), key decisions and trade-offs, risks and open questions, out of scope.
2. Run an adversarial review of the plan with codex. Write each round verbatim in `PLAN-<SCOPE>-REVIEW-LOG.md`: the verdict, the numbered findings with severity and file:line evidence, then the author's response with accept or reject for each finding. Use judgement up to 10 rounds; past 10 ask Kevin. End the log with an honest resolution status.
3. Do the sweep. Write `PLAN-<SCOPE>-SWEEPS.md`: complete instance lists built with deterministic greps, for each thing the plan claims to cover.
4. Get Kevin's sign-off. Each open question is a "DECISION NEEDED" item. Put each one in the chat reply: the question, the recommendation, and what happens on "approve as recommended" (`AGENTS.md` §4, Kevin, 2026-08-22). Do not only point at the plan.
5. Build phase by phase, one commit for each plan item. Update the plan's implementation status with the commit SHAs.
6. Write a deploy checklist with evidence.

Reasons the repo records:

- The review loop found a plan whose main premise was stale (the wizard plan aimed at a client-write hole that no longer existed), and a restore plan whose baseline was wrong.
- The sweep found that closing the `sim-` rules backdoor would have broken the whole admin Test Suite. Review rounds had not found it.
- Review of single findings converges slowly. Complete instance lists are faster.

### 7.3 Where plans live

- Open plans and their two companion files: `docs/plans/`. New plans go there (`docs/README.md`).
- When a plan is shipped, closed or replaced, move it and its companions to `docs/archive/`:

  ```powershell
  git mv docs/plans/PLAN-X.md docs/archive/
  ```

  Then run:

  ```powershell
  node scripts/verifyArchiveRefs.mjs
  ```

  Pass: no failure listed. If it names links, repoint them.
- Nothing in `docs/archive/` is a source of current state.
- Worked example: `PLAN-SUPERADMIN-CONTROL.md`, its review log and its sweeps, in `docs/archive/`.
- Templates: `mmp-docs-and-writing` §2.

Two skills still say that a plan goes at the repo root (`mmp-change-control` jargon table and Rule 3; `mmp-docs-and-writing` decision table). `docs/README.md` is the newer rule (layout since 2026-09-09) and a root-level `.md` file is treated there as a stray. Use `docs/plans/`.

Nothing in CI enforces the plan gate. It is discipline.

Sources: `AGENTS.md` §4; `.claude/skills/mmp-change-control/SKILL.md` §1, §2 Rule 3, §4, §5; `docs/README.md`; `.claude/skills/mmp-docs-and-writing/SKILL.md` §1, §2; listing of `docs/plans/`.

---

## 8. The agent loops

### 8.1 The rule

A loop is worth running only if something other than the agent that did the work decides whether the work was good. Each loop names a verifier: a command or condition that passes or fails with no judgement.

"Activated" means that the skill can be invoked without asking and can be put on a schedule. It does not remove any other rule. A loop that changes code still goes through `mmp-change-control`, the eight gates and the reviews.

The charter is `docs/plans/PLAN-LOOPS.md`. It is a reconstruction from the five skills, made because the original file was on one Windows checkout only and not in git.

### 8.2 The ledger

| # | Loop | Skill | Changes things? | Verifier | Where it runs | State |
|---|---|---|---|---|---|---|
| 1 | Audit-trail sweep | `mmp-loop-audit-sweep` | No, read-only | Two verdicts. Integrity (each admin action left an audit row) cannot be evaluated today and reports `INCONCLUSIVE`. Self-consistency (rows well formed, no action type silent) reports `CLEAN` or `FINDING` with counts. | Windows box, by hand, through the runner. | ACTIVE since 2026-09-19 |
| 2 | Stale PR pruner | `mmp-loop-pr-pruner` | Comments on and closes PRs (reversible) | After a close, read the PR again and confirm `state == CLOSED`. | GitHub Actions, each night, through the runner. By hand from a checkout with `gh`. | ACTIVE since 2026-11-24 |
| 3 | Nightly e2e sweep | `mmp-loop-e2e-nightly` | No | Playwright pass rate of 95% or more. | Windows box (Java and emulators). | Parked |
| 4 | Dependabot babysitter | `mmp-loop-babysit-deps` | Can merge code | Build exit code and test exit code, both 0. | Cloud, plus a build host. | Parked. Auto-merge is a second, separate approval and is OFF. |
| 5 | Ticket and phase execution | `mmp-loop-next-ticket` | Yes, writes code | The tests and build for what changed. | Invoked in a session, not scheduled. | Parked. The proceed-gate is its approval. |

Build order is risk order: read-only first, code-merging last.

Open decision for loop 1 (Kevin's, not taken): keep it ACTIVE under the narrower self-consistency claim, or park it until an independent record of admin actions exists. That change is plan-gated.

Note on evidence: `LOOP-LOG.tsv` on this commit holds its header and no rows. Loop 1 was ACTIVE for two months and logged no run. Loop 2 was activated before the two-week watch of loop 1 that the charter had asked for; Kevin was told that before he approved.

### 8.3 The runner

`node scripts/agent/run-loop.mjs <loop>` runs loop 1 or loop 2 through the Claude Agent SDK. It refuses loops 3, 4 and 5 and prints the reason.

- The model holds no shell and no file tool. Reason: the repository is public. A PR title or comment is text that a stranger controls. A model with `gh` in a shell also has the API key in that shell.
- The model gets fixed tools and sees numbers, dates and booleans. It does not see a title or a comment.
- The tools enforce the rules at write time. `warn_pr` and `close_pr` read the PR again and refuse what the rules do not allow. A refusal is logged as a `FINDING`.
- The log row is built from what the tools recorded, not from the model's summary.
- The default is a dry run. `--mode live` must be typed.
- Each profile: model `claude-haiku-5-5`, budget $0.50. Turn limit 60 for the pruner and 20 for the audit sweep.

### 8.4 Loop 2: the switches

- The workflow is `.github/workflows/loop-pr-pruner.yml`. It runs at 09:17 UTC each day and on manual dispatch.
- Switch 1: the repository variable `MMP_LOOP_PR_PRUNER`. A scheduled run happens only while it is exactly `on` (GitHub, Settings, Secrets and variables, Actions, Variables). Delete it or change it to stop the loop. A manual run ignores the switch.
- Switch 2: the repository secret `MMP_AGENT_API_KEY`. Without it the run ends `BLOCKED`.
- A scheduled run is live. A manual run defaults to dry-run.
- Both were set on 2026-11-25 after one manual dry run (run `45550884517`). Repository settings are not in the repo, so measure them:

  ```powershell
  gh variable list --repo kstruck/MMPoolsV3
  ```

  ```powershell
  gh secret list --repo kstruck/MMPoolsV3
  ```

  You see `MMP_LOOP_PR_PRUNER` with value `on`, and `MMP_AGENT_API_KEY` in the secret list.
- Rules in code: a PR is stale after more than 14 days with no activity. The label `keep` exempts it. The first live effect is a warning comment. A close happens only on a later run when nothing touched the PR since the warning. A warning counts only when a trusted author wrote it (`github-actions`, `github-actions[bot]`, `kstruck`).
- Do not add a `pull_request`, `pull_request_target`, `issues` or `issue_comment` trigger to this workflow. Reason: those let a stranger start a job that holds the key. A test fails if a trigger is added or a permission is widened.

Run it by hand (PowerShell, worktree root):

1. `npm --prefix scripts/agent ci`
2. Prove the tools register, with no model call:

   ```powershell
   node scripts/agent/run-loop.mjs pr-pruner --mode check
   ```

   Pass: `WIRING OK: exactly the four loop tools, and no built-in tool. No model call was made.`

3. Dry run:

   ```powershell
   node scripts/agent/run-loop.mjs pr-pruner
   ```

   Pass: one tab-separated row on stdout and `LOOP pr-pruner CLEAN.` Exit 0. A `FINDING` exits 1. `BLOCKED` means the key is not set.

### 8.5 Loop 1: run it

It reads production Firestore, read-only. It runs by hand on the Windows box only. It has no workflow and must not get one without a decision: a workflow would need a production credential in a GitHub secret on a public repository.

1. `npm --prefix functions ci`
2. `npm --prefix scripts/agent ci`
3. Set `GOOGLE_APPLICATION_CREDENTIALS` to a service-account key file kept OUTSIDE the repo. Where that key file is kept: NOT RECORDED. A viewer-only service account (`roles/datastore.viewer`) is the safer setup and is not required.
4. Cheapest look, no model call:

   ```powershell
   node scripts/agent/run-loop.mjs audit-sweep --mode offline
   ```

   Pass: one row printed. Nothing is posted.

5. Dry run with the model: `node scripts/agent/run-loop.mjs audit-sweep`. The row is printed only.
6. Live run: `node scripts/agent/run-loop.mjs audit-sweep --mode live`. The row is posted to issue #806.
7. `BLOCKED` means no key or no credential. Nothing was read. Fix the cause and run it again.

Nothing personal is shown to the model, printed or posted. The model sees counts, action names from the runner's catalogue and document ids.

### 8.6 The log

Two places hold loop rows:

- `LOOP-LOG.tsv` at the repo root: rows of runs made from a checkout with no runner. Header: `date`, `loop`, `commit`, `verdict`, `metric`, `idea`, `lesson`. Tabs, no quoting, append only. A test enforces the shape.
- Issue `kstruck/MMPoolsV3#806`: rows of runs made in GitHub Actions (scheduled and manual) and of live runs made by hand through the runner. Read them with:

  ```powershell
  gh issue view 806 --repo kstruck/MMPoolsV3 --comments
  ```

Rules:

- One row for each invocation, also when the run found nothing (`CLEAN` with `0 PRs`). Reason: a run with no row cannot be told from a loop that did not run.
- Verdicts: `CLEAN`, `FINDING`, `INCONCLUSIVE`, `BLOCKED`, `ERROR`. A loop that cannot check must not log `CLEAN`.
- For `LOOP-LOG.tsv`: append in the primary checkout, before any teardown, then commit and push. Reason: a row appended in a throwaway worktree is lost with the worktree.
- Why Actions cannot push the row to `main`: ruleset `11714546` needs an approving review and required checks, and its only bypass actor is the admin role (measured 2026-11-24). Measure again before you rely on it:

  ```powershell
  gh api repos/kstruck/MMPoolsV3/rulesets/11714546 -q "{enforcement, bypass: .bypass_actors, rules: [.rules[].type]}"
  ```

### 8.7 Cost notes

- The runner is paid from the Claude plan's monthly API credit, through `MMP_AGENT_API_KEY`.
- Not yet measured: that a run inside GitHub Actions is billed to the promotional credit and not to the purchased balance. The same code path is proven on the Windows box. The first Actions run needs a billing-page read before and after. Whether that read was done is NOT RECORDED.
- Each run by hand adds a row to `%USERPROFILE%\.mmp-agent\cost-log.tsv`.
- `--mode offline` (loop 1) and `--mode check` make no model call and cost nothing.

Sources: `docs/plans/PLAN-LOOPS.md`; `.claude/skills/mmp-loop-audit-sweep/SKILL.md`; `.claude/skills/mmp-loop-pr-pruner/SKILL.md`; `.claude/skills/mmp-loop-e2e-nightly/SKILL.md`; `.claude/skills/mmp-loop-babysit-deps/SKILL.md`; `.claude/skills/mmp-loop-next-ticket/SKILL.md`; `LOOP-LOG.tsv`; `.github/workflows/loop-pr-pruner.yml`; `scripts/agent/run-loop.mjs`; `scripts/agent/loop-lib.mjs`; `scripts/agent/audit-lib.mjs`; `scripts/agent/audit-reader.mjs`; `tests/loop-engineering-invariants.test.ts`.

---

## 9. Coding-harness setup from scratch

### 9.1 In the repo

Entry files:

- `AGENTS.md` is the one entry file for each agent. It holds routing and the hard rules. Codex and other tools read it by name.
- `CLAUDE.md` holds one line, `@AGENTS.md`, so Claude Code loads `AGENTS.md`.
- The reasoning behind each rule is in `docs/agent/` (`second-reviewer.md` for §2b, `codex-review.md` for §2c, `gates.md` for §2e, `deploy.md` for §3). Where the two disagree, `AGENTS.md` wins and the detail file has a defect to fix.
- The rules stay in `AGENTS.md` on purpose. Reason: a rule kept in a file that is not loaded each session has been skipped before.
- `AGENTS.md` §5 turns off two rules of the owner's global instructions for this repo: the graphify-first navigation rule (no knowledge graph was built for this repo) and the separate `ARCHITECTURE.md` file (the skill `mmp-architecture-contract` does that job).
- `AGENTS.md` §4 sets precedence: safety and change-control rules beat each persona and each formatting preference. Numbered procedures handed to the owner are always written in full.

`.claude/skills/`: tracked in git, so each worktree and subagent has them. Load the matching skill before you debug, deploy or plan. `ls .claude/skills/` is the only list. Each skill has a "When NOT to use this skill" table and commands to verify its own facts again. Trust the commands over the prose: a skill is a snapshot of one date.

| Skill | One line |
|---|---|
| `mmp-architecture-contract` | Architecture decisions, system invariants and known weak points; read before you change the shape of the system. |
| `mmp-build-and-env` | Set up, rebuild or repair the development environment on Windows. |
| `mmp-change-control` | Which gate a change needs; the four discipline rules; the clobber incident. |
| `mmp-config-and-flags` | Find, read, change or add configuration: env vars, feature flags, kill-switches, billing configuration. |
| `mmp-debugging-playbook` | Debug a failure: crash, permission error, callable error, build failure, wrong scores. |
| `mmp-deploy-and-operate` | Deploy functions and rules, trigger the `www` deploy, scheduled jobs, seasonal operations. |
| `mmp-diagnostics-and-tooling` | Measure the live state: function logs, health snapshot, operations scripts. |
| `mmp-docs-and-writing` | Write or update a project document; templates and house style. |
| `mmp-failure-archaeology` | The record of past bugs and incidents; check whether a problem was solved before. |
| `mmp-loop-audit-sweep` | Loop 1: the audit-trail sweep (read-only). |
| `mmp-loop-babysit-deps` | Loop 4: build and test Dependabot PRs (parked). |
| `mmp-loop-e2e-nightly` | Loop 3: run the Playwright suite and report the pass rate (parked). |
| `mmp-loop-next-ticket` | Loop 5: one phase of one ticket, then stop at the proceed-gate (parked). |
| `mmp-loop-pr-pruner` | Loop 2: warn on and close stale PRs. |
| `mmp-nfl-season-campaign` | The campaign to make NFL pools ready for their first live season. |
| `mmp-pool-admin` | Member and commissioner support requests on a live pool. |
| `mmp-pools-domain-reference` | Scoring, ranking, tie, lock and payout rules for each pool format. |
| `mmp-product-frontier` | What to work on next; open problems; research method. |
| `mmp-qodo-cycle` | CANCELLED 2026-12-02. History only. Do not load it. |
| `mmp-superadmin-surface` | The Super-Admin dashboard: the eight-tab contract, the Operations tab, admin callables. |
| `mmp-validation-and-qa` | How to test and what counts as evidence. |
| `pr-ci-check` | Check the GitHub Actions status of a PR and report pass or fail. Report only. |

`.claude/agents/`: one file, `verifier.md` (5.6).

`.claude/launch.json`: three dev-server configurations for the Claude Code preview. `dev` runs `npm run dev` on port 5173. `dev-verify` runs it on port 5174 with `--strictPort`. `dev-e2e-verify` runs it in mode `e2e` on port 5175 with `--strictPort`. The skill `mmp-build-and-env` still says that the file has one configuration and that the preview starts in the main checkout, not in the worktree (as of 2026-07-04). That statement is not re-measured.

`.claude/settings.local.json`: local to one checkout and not tracked (it is excluded in `.git/info/exclude`). It has one key, `permissions`, with two lists: `allow` (13 entries: saved Bash and PowerShell command patterns such as `gh pr *` and `git clone *`) and `deny` (1289 entries: names of tools and MCP tools that this checkout refuses). It holds no secret value. A new owner does not need to copy it; Claude Code writes it as permissions are granted. A tracked `.claude/settings.json` is not in the repo.

`.husky/pre-commit` and `scripts/scan_secrets.py`:

- Husky installs the git hooks when `npm ci` runs at the root (the `prepare` script is `husky`).
- The hook has one blocking step: `python scripts/scan_secrets.py`. Husky runs the hook under `sh -e`, so a non-zero exit stops the commit.
- The scanner reads each staged file, except files that end in `lock.json` and the scanner itself. It looks for five patterns: an AWS access key, the name of the AWS secret-key setting (the exact text is in `scripts/scan_secrets.py`; writing it here would stop this file's own commit), a private key header, a generic `api_key` assignment with a quoted value of 20 or more characters, and a Firebase key pattern.
- Pass: `Secret scan passed.` Fail: `FAILED: Potential secrets found in <file>: <pattern names>` and `Commit rejected.` Remove the secret. Do not use `--no-verify`.
- Then the hook prints a warning when more than 10 paths are staged. It does not stop the commit.
- There is no pre-push hook.
- If the commit fails with a Python error, `python` is not on PATH. Install Python.

`.agent/` (top level): one folder, `.agent/skills/front-end-skill/`, with `SKILL.md` and `AGENTS.md`. The skill is named `nano-banana`; it generates placeholder images and its text mentions the `antigravity` tool. No file read for this part says that the workflow uses it.

`skills/` (top level): one folder, `skills/skill-security-scanner/`, with `SKILL.md`, `requirements.txt` and `scripts/scanner.py`. The CI job `security-audit` runs it: `python skills/skill-security-scanner/scripts/scanner.py --path .`

Set up the repo side (PowerShell):

1. Clone the repository. The clone command and the access needed: NOT RECORDED here; the repository is `kstruck/MMPoolsV3`.
2. In the checkout root:

   ```powershell
   npm ci
   ```

   You see `added N packages`. Husky is now installed.

3. Run:

   ```powershell
   npm --prefix functions ci
   ```

4. Check Python:

   ```powershell
   python --version
   ```

   You see a version. If not, install Python and put it on PATH.

5. Check that the entry files are in place:

   ```powershell
   Get-Content CLAUDE.md
   ```

   You see exactly `@AGENTS.md`.

6. Check that the root holds only the five documents (bash):

   ```bash
   git ls-files '*.md' | grep -v /
   ```

   You see `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, `HANDOFF.md`, `README.md`. A sixth line is a stray; file it under `docs/`.

7. Read `HANDOFF.md` first, then `CONTEXT.md` for terms (`AGENTS.md` §1).

### 9.2 On the machine

All of this is in the owner's user folder, not in the repo. A new owner must rebuild it. Files were read at `C:\Users\kevin\.claude\`.

`C:\Users\kevin\.claude\settings.json`, the keys that matter:

| Key | Value |
|---|---|
| `permissions.defaultMode` | `auto` |
| `model` | `sonnet` |
| `effortLevel` | `high` |
| `outputStyle` | `ELI5` |
| `env` | One variable, `CLAUDE_CODE_PLUGIN_DIRS` (a folder path; no secret). |
| `hooks` | Five events (table below). |
| `statusLine` | Runs `caveman-statusline.ps1` with `pwsh`. |
| `skillOverrides` | A long list of skill names set to `off`. |
| `enabledPlugins`, `extraKnownMarketplaces`, `pluginConfigs` | Plugins and where they come from. |
| Others | `autoUpdatesChannel: latest`, `tui: fullscreen`, `theme: dark`, `skipDangerousModePermissionPrompt: true`, `skipWorkflowUsageWarning: true`, `switchModelsOnFlag: true`, `agentPushNotifEnabled: true`. |

The file defines no MCP server. It holds no secret value.

The hooks:

| Event | Matcher | Script | What it does |
|---|---|---|---|
| `PostToolUse` | `Edit\|Write` | `hooks\lint-changed.mjs` | Runs ESLint on the one edited file (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`) with a cache, in the nearest folder that has a `package.json` with eslint. It always exits 0 and prints nothing when the file is clean. It replaces a whole-project lint (about 20 seconds) with a single-file lint. It reports; it does not block. |
| `PreToolUse` and `PostToolUse` | `Bash\|PowerShell` | `hooks\no-repeat-tests.mjs` | Stops Claude from running a test, lint or typecheck command again when it already passed and no file changed since. "No change" means each file that git can see, `node_modules` and `.env` files are the same. It does not block the first run in a session, a run after a failure, a subagent's first run, builds, browser tests, audits, or a command it cannot read with confidence. To run once more on purpose, put `RERUN_OK=1` in the command. To turn it off, create the file `C:\Users\kevin\.claude\hooks\no-repeat-tests.off`. Its state is in `hooks\.no-repeat-tests\`. A self-test is in `no-repeat-tests.test.mjs`. |
| `SessionStart` | none | `hooks\context-mode-cache-heal.mjs` | Repairs the plugin cache path of the `context-mode` plugin after an automatic update. |
| `SessionStart` | none | `deja.exe hook-context` (from the global npm package `@vshulcz/deja-vu`) | Not read for this part. The command name says that it adds context at session start. |
| `UserPromptSubmit` | none | `C:\Users\kevin\.claude\skills\skill-router\route.mjs` | Scores the prompt against a curated skill index. It adds either an instruction to invoke one skill or a list of recommended skills. It adds nothing when no skill matches. |
| `Stop` | all | `hooks\no-doc-pointers.mjs` | Blocks the end of a turn when the final message tells the owner to go and read a `.md` file for steps he must do. It does not block a citation such as "recorded in HANDOFF.md", a link beside inlined steps, or a first-person report. It never blocks twice in a row. Reason: the rule "deliver it in chat" was in three places and was broken on 2026-08-16, 08-19, 08-20 and 08-25. A self-test is in `no-doc-pointers.test.mjs`. To remove it, delete the `Stop` block from the settings file. |

Other files in the hooks folder: `caveman-statusline.ps1` (the status line; it shows the mode of the `caveman` plugin for this window) and `package.json` (sets `"type": "commonjs"`).

Plugins that the settings enable, by name: `caveman@caveman`, `context-mode@context-mode`, `last30days@last30days-skill`, `understand-anything@understand-anything`, `codex@openai-codex`, `next-steps@claude-community`, `quota-meter@claude-mods`, `agent-shell-watch@agent-shell-watch`, `context-lens@claude-mods`, `token-weather-usage@augiefra-mods`, `agent-flow@claude-agent-flow`, `time@claude-mods-diegorv`, `gh-ci-status@claude-mods-diegorv`, `activity-log@claude-mods-diegorv`, `mission-control@claude-code-mods`, `blast-radius@claude-code-mods`, `skins@hellosverre-mods`, `pr-pulse@pr-pulse`, `wavy-usage@wavy-usage`, `meanwhile@meanwhile`, `savvy-progress@claude-kit`, `cc-plugin-you-should-know@builtin`, `reflect-mod@claude-reflect-marketplace`, `hostinger@claude-plugins-official`, `tokeneconomizer@tokeneconomizer`, `paper-desktop@paper`, `claude-bughunter@elementalsouls`, `aikido@claude-plugins-official`.

Plugins listed and set to off: `banana-claude`, `cybersecurity-skills`, `frontend-design`, `improve`, `ponytail`, `watch`.

Which of these the development workflow needs: the files record a need only for the review tools. `codex@openai-codex` and `aikido@claude-plugins-official` relate to sections 4 and 6. The others are the owner's general tools. Note that `skillOverrides` sets the skills `codex` and `codex-review` to `off`; the repo's rule uses the `codex` command line directly.

MCP connectors: the settings file defines none. The ACP board ("VersistAI Agent Control Plane") is an MCP connector that the global instructions name; where it is configured is NOT RECORDED in the files read for this part.

The owner's global instructions, `C:\Users\kevin\.claude\CLAUDE.md`, hold rules for all projects: verify before "done", limit repeat testing, give the owner full numbered steps in chat, each piece of work is an ACP task, commands for the owner are for PowerShell 5.1, and the build workflow (plan before code, commit after each major change).

The memory directory: `C:\Users\kevin\.claude\projects\D--march-melee-pools\memory\`.

- `MEMORY.md` is the index. Claude Code loads it in each session of this project. Each line points at one topic file in the same folder (one `.md` file for each fact).
- `archive\` holds files for facts that shipped or died.
- Protocol (from the index, swept 2026-12-02):
  - Kinds: constraint, preference, lesson, reference, status. A status file names the event that ends it, and is removed then.
  - One fact has one home. Procedures go in an `mmp-*` skill. Live state goes in the repo's `HANDOFF.md`. A rule that keeps being broken goes in `AGENTS.md` or in a hook. Memory holds pointers, not copies.
  - Capture at once on: a second correction on a topic; a recurring grant; a security or production-risk finding; a closed decision; a fact derived for the third time.
  - Decay: reading a body means you must fix it or date it again. When something ships, move the lasting lesson up, then delete the status file and its index line (the body goes to `archive\`).
  - Ladder: transcript, then body, then index line, then `AGENTS.md`, skill or hook. A rule that is broken again moves up one step.
  - Index lines: the verdict first, one line, about 200 characters. Sweep about each 10 sessions. Keep the index under 8 KB.
  - Sections of the index: Protocol, Open loops, Standing directives, Repo layout, Tool gotchas, Production facts, the owner, Archive.
- Precedence: `HANDOFF.md` wins over memory on live state (`AGENTS.md` §1). When you change `HANDOFF.md`, also update the matching memory line and each skill that states the fact (`mmp-change-control` Rule 2, sync step).

Set up the machine side:

1. Install Node.js 22 and make sure `npm --version` shows 11. If it shows 10, run `npm install -g npm@11`.
2. Install Git, Python (on PATH as `python`) and a JDK. Set `JAVA_HOME` when you run emulators.
3. Install the GitHub CLI and log in. Steps: NOT RECORDED.
4. Install Claude Code and sign in. Steps: NOT RECORDED.
5. Open Claude Code in the checkout. It loads `CLAUDE.md`, which loads `AGENTS.md`. Check: ask the agent to quote the heading of §2e. It must be the eight-command gate list.
6. To have the same hooks, copy the folder `C:\Users\kevin\.claude\hooks\` and the `hooks` block of `settings.json` to the new machine, and change each path. The hook commands use `C:/Program Files/nodejs/node.exe`. An install procedure for the hooks is NOT RECORDED.
7. To have the skill router, copy `C:\Users\kevin\.claude\skills\skill-router\`. Its setup is NOT RECORDED.
8. Install each plugin you want from its marketplace (the `extraKnownMarketplaces` block names each source). The exact install commands are NOT RECORDED.
9. Connect the ACP connector. Steps: NOT RECORDED.
10. Create the memory folder for the project, or copy the old one. Claude Code names it from the project path. Start `MEMORY.md` with the protocol above.
11. Set `MMP_AGENT_API_KEY` if you will use the pre-review or run a loop by hand (5.2).
12. On the Windows box a weekly local backup task exists (`Backup-MarchMeleePools`, machine memory). It is described in another part.

### 9.3 Codex side

- Codex reads `AGENTS.md` by name. No other instruction file for Codex is in the repo.
- The repo holds no Codex configuration file. It records these facts only: the login is in `~/.codex`; a second login can live in a folder named by `CODEX_HOME`; the versions measured (4.2); the model rule and the two refusal errors (4.3).
- The machine memory index says that the Codex configuration has a default model (`gpt-6.3-astra`, 2026-12-28). The configuration file itself was not read for this part.
- The `.agent/skills/front-end-skill/AGENTS.md` file belongs to that skill, not to the repo entry point.

Set up Codex:

1. Install the Codex CLI so that `codex` is on PATH. Steps: NOT RECORDED.
2. Log in with a ChatGPT account. The command: NOT RECORDED. Check with `codex login status`; you must see `Logged in using ChatGPT`.
3. Run the probe (4.4) with the model the repo names. If it is refused, run the probe with no `-m`.
4. Run one review on a small committed diff (4.5) and read the verdict.
5. Do not log out the default login to test an API key (4.2).

Sources: `AGENTS.md`; `CLAUDE.md`; `docs/README.md`; listing of `.claude/skills/` and the description of each `SKILL.md`; `.claude/agents/verifier.md`; `.claude/launch.json`; `.claude/settings.local.json` (structure only); `.husky/pre-commit`; `scripts/scan_secrets.py`; `package.json`; `.agent/skills/front-end-skill/SKILL.md`; `skills/skill-security-scanner/SKILL.md`; `.github/workflows/security-scan.yml`; `.claude/skills/mmp-build-and-env/SKILL.md`; `.claude/skills/mmp-change-control/SKILL.md` §5; `C:\Users\kevin\.claude\settings.json`; `C:\Users\kevin\.claude\hooks\lint-changed.mjs`; `C:\Users\kevin\.claude\hooks\no-repeat-tests.mjs`; `C:\Users\kevin\.claude\hooks\no-doc-pointers.mjs`; `C:\Users\kevin\.claude\hooks\context-mode-cache-heal.mjs`; `C:\Users\kevin\.claude\hooks\caveman-statusline.ps1`; `C:\Users\kevin\.claude\skills\skill-router\route.mjs` (header); `C:\Users\kevin\.claude\CLAUDE.md`; `C:\Users\kevin\.claude\projects\D--march-melee-pools\memory\MEMORY.md`; `docs/agent/codex-review.md`.

---

## 10. Documents an agent must keep current, and the tests that pin them

| Document | What it is | When to change it | What pins it |
|---|---|---|---|
| `HANDOFF.md` | The live state: current effort, what shipped, what is pending, environment facts. Read it first. It wins over memory. | After each deploy, PR merge or plan completion. Then update the matching memory line and each skill that states the changed fact. | `tests/docs-state-invariants.test.ts` (deploy-state statements must agree with `docs/runbooks/PICKUP-PRESEASON-PILOT.md`). |
| `CONTEXT.md` | The domain glossary: roles, money model, lifecycle terms. It wins when a term is unclear. | When a term or a contract changes. | `tests/help-glossary-invariants.test.ts` reads its headings. Do not add a `CONTEXT.md` file in a subfolder: the name is taken. |
| `AGENTS.md` | The entry file and the hard rules. | Change the rule here first. Then bring its `docs/agent/` file in line in the same PR. | `tests/loop-engineering-invariants.test.ts`: headings 1, 2, 2b, 2c, 2d, 2e, 3, 4, 5 must exist; each linked `docs/agent/` file must exist; the lint number must match. |
| `CLAUDE.md` | One line, `@AGENTS.md`. | Never. | The same test: the file must be exactly `@AGENTS.md`. |
| `docs/agent/*.md` | The reasons behind the rules. | In the same PR as the rule. | Linked-file check above; `gates.md` holds the lint number. |
| `docs/README.md` | Where each document lives and where a new one goes. | When a folder or a filing rule changes. | No test reads it directly. Its rules are enforced by `scripts/verifyArchiveRefs.mjs` through `tests/archive-refs-invariants.test.ts`. |
| `docs/plans/PLAN-LOOPS.md` | The loop charter and activation ledger. | When a loop is activated, parked or changed. | `tests/loop-engineering-invariants.test.ts`. |
| `LOOP-LOG.tsv` | Loop rows from checkout runs. | One row for each such run. Append only. | The same test (header and row shape). |
| `docs/user-flows.md` | The map of browser tests. | When a flow is added or a known bug is fixed. | No test pins it. |
| `package.json` `lint:ratchet` | The lint cap. | Only downward. | The same test, against `AGENTS.md` and `gates.md`. |
| `.github/audit-allowlist.json` | Dated audit exceptions. | Add only when no patched release exists; remove when no tree reports the advisory. | `scripts/auditGate.mjs` itself (an expired or too-distant date fails the gate). |
| `.claude/skills/*/SKILL.md` | Procedures. Each is a snapshot of one date. | When a fact in it is proved false. | `tests/loop-engineering-invariants.test.ts` covers the loop skills only. The repo records a test for the status-marker roster of `mmp-docs-and-writing` (#789); its file was not read for this part. |

Rules for these documents:

- The section numbers of `AGENTS.md` are cited by tests, scripts, CI comments, skills and about 70 documents. Do not renumber them.
- A markdown link to an archived document must use the real relative path. A deletion must be added to `docs/archive/deleted-docs.txt`.
- Before you archive a dated box of `HANDOFF.md`, search it for rule words (DO NOT, MUST, owed, a URL) and restate each hit in a live section (machine memory, standing directive).
- A statement that "X does not exist" needs two checks: `git log --all -S <symbol>` and `gh pr list --search <symbol>`. When documents disagree on deploy state, measure production (machine memory, standing directive).
- Dates in the repo are Eastern Time (#259). A commit from a late evening session can carry the day before in local time. That is expected.

Sources: `AGENTS.md` §1, §6; `docs/README.md`; `tests/loop-engineering-invariants.test.ts`; `tests/docs-state-invariants.test.ts` (header); `tests/help-glossary-invariants.test.ts` (header); `tests/archive-refs-invariants.test.ts` (header); `.claude/skills/mmp-change-control/SKILL.md` Rule 2; `docs/agent/second-reviewer.md`; `HANDOFF.md`; `C:\Users\kevin\.claude\projects\D--march-melee-pools\memory\MEMORY.md` (index lines "Standing directives").
