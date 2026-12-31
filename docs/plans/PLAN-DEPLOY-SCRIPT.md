# PLAN-DEPLOY-SCRIPT — one command for a functions deploy

**Status:** WRITTEN 2026-12-31; implemented in the same PR. Kevin chose
option A of audit finding F22 in chat on 2026-12-31 ("ship the deploy script
(F19) now"). The codex review round on this plan is **OWED** (see
`PLAN-DEPLOY-SCRIPT-REVIEW-LOG.md`). Nothing has been deployed with the script.

**Source:** `docs/runbooks/playbook/AUDIT-2026-12-31.md` finding F19.

**Blast radius:** production deploy tooling. It changes no function, rule,
index or data. It can only start deploys that an operator could already start
by hand, and only after the operator types `YES`. It takes the plan gate
because it decides WHICH production functions get new code.

## 1. Problem

A functions deploy today is five hand steps in `D:\march-melee-pools` (see
`AGENTS.md` §3). Two of them have failed in production:

1. **Stale checkout.** Skipping the pull "has silently shipped nothing twice"
   (`docs/agent/deploy.md`, 2026-08-21: four merges went out as a no-op).
2. **Hand-made function list.** Deploy-by-name is required while the CPU quota
   holds (18 of 209 failed on a full deploy, #930). A missed function keeps the
   old revision, so production runs two versions of one rule.

## 2. Goal

`scripts/deploy-functions.ps1`, started with one command, that:

1. refuses a dirty checkout, or one that is not exactly `origin/main`;
2. runs `npm --prefix functions ci`;
3. computes the functions that run changed code since the last deployed
   commit, using `scripts/functionsForDiff.mjs`;
4. prints the names and the exact `firebase deploy` commands, groups of 5;
5. deploys only after the operator types `YES`; dry run is the default;
6. retries the names of a failed group one at a time, once;
7. proves each name with `npx firebase functions:list`;
8. never deploys rules, indexes, hosting or `www`.

## 3. Design

### 3.1 `scripts/functionsForDiff.mjs` (Node, no dependencies)

Input: a base commit (`--base <sha>`) or `--all`; optional `--root <repo>`
and `--json`. The changed files come from
`git diff --name-only --no-renames <base> HEAD` (a rename lists the old and
the new path).

1. **Function list.** Parse `functions/src/index.ts` after stripping comments:
   every `export { a, b as c } from "./mod"`. The deployed name is the
   exported name (`c`, not `b`).
2. **Import graph.** For each module, follow relative specifiers from static
   `import … from`, `export … from`, side-effect `import "x"`, dynamic
   `import("x")` (also in type positions) and `require("x")`. Type-only
   imports count: over-deploying is safe, under-deploying is the failure
   being removed. Package specifiers are ignored (a package change is caught
   by rule 3).
   `functions/src/shared/**` is the generated copy of the root `shared/**`
   (`functions/scripts/copy-shared.mjs`), so a resolved
   `functions/src/shared/X` is read and reported as `shared/X`.
3. **"All" triggers** — any change to:
   `functions/package.json`, `functions/package-lock.json`,
   `functions/tsconfig.json`, `functions/scripts/copy-shared.mjs`,
   `functions/src/index.ts`, or any file reached from a side-effect import of
   `index.ts` (today `./lib/globalOptions`, which sets options for every
   function), or `--all`.
4. **Per-function.** A changed file under `functions/src/**` or `shared/**`
   (tests and `__tests__` excluded) selects every function whose module's
   transitive closure contains it.
5. **Reported, not deployed:** changed deployable-looking files no function
   reaches ("unreached"), so the operator sees them.

Output: one name per line, or with `--json`
`{ all, reasons, names, changed, unreached }`. Exit 2 on bad input.

### 3.2 `scripts/deploy-functions.ps1` (PowerShell 5.1, no `&&`)

Parameters: `-Repo` (default `D:\march-melee-pools`), `-Base`, `-All`,
`-Live`, `-GroupSize` (default 5). Without `-Live` it is a dry run: it
checks the checkout, prints the list and the commands, and stops before
installing or deploying.

- Base: `-Base`, else the commit recorded after the last fully successful run
  in `<git dir>\mmp-last-functions-deploy` (inside `.git`, so the tree stays
  clean). With neither, it stops and asks for `-Base <sha>` or `-All`. The
  base must be an ancestor of `HEAD`.
- Project `gridiron-gamble-uzuqo` is fixed in the script, not a parameter.
- Every name must match `^[A-Za-z][A-Za-z0-9_]*$` before it is put in a
  command.
- A group fails when the exit code is not 0 or the output contains
  `Failed to update function` / `Failed to create function`. Each name of a
  failed group is then deployed alone, once.
- The marker is written only when every name deployed and every name shows in
  `functions:list`.

## 4. Decisions and trade-offs

| # | Decision | Why |
|---|---|---|
| K1 | Module-level, not export-level, granularity | A module's exports share its imports; over-deploying a sibling is safe and cheap |
| K2 | Type-only imports count | Simpler and conservative; costs a few extra deploys |
| K3 | `index.ts` change means all | It carries `initializeApp` and the global-options import; parsing which line changed is not worth the risk |
| K4 | The script stops on a stale checkout instead of pulling | The audit prompt says stop; the operator sees what will be pulled |
| K5 | Dry run skips `npm ci` | A dry run should be fast and change nothing; `ci` runs first on `-Live` |
| K6 | Last-deploy marker in the git dir | Keeps `git status` clean; a missing marker forces an explicit base |

## 5. Risks

- **The graph misses an import form.** Mitigation: the sweep (S1) lists every
  form used in `functions/src` today; a unit test covers each.
- **A first run has no marker.** The operator must give `-Base` (the commit of
  the last known deploy) or `-All`.
- **`functions:list` proves existence, not revision.** Same proof as today's
  manual rule; a revision check is out of scope.
- **Untested on Windows.** The agent box has no PowerShell. Kevin's first run
  must be a dry run.

## 6. Out of scope

Rules and indexes deploys, `www`, the auto-deploy plan
(`PLAN-AUTO-DEPLOY.md`, resumes after the Super Bowl per F22), deleting
functions that were removed from `index.ts` (firebase prompts for that).

## 7. Verification

- Unit tests for the helper against a fixture tree built in a temp dir
  (`tests/functions-for-diff.test.ts`).
- A static test of the PowerShell script: no `&&`, dry run by default, no
  `firestore`/`hosting` target, fixed project.
- A run of the helper on the real repo against a recent commit.
