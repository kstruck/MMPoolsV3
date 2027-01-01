# March Melee Pools — session entry point

This is the one entry file for every agent. `CLAUDE.md` holds only the line
`@AGENTS.md`, so Claude Code loads this file; Codex and other tools read it by
name. **A citation of "`CLAUDE.md` §N" anywhere in the repo means §N of this
file. The section numbers are load-bearing — never renumber them.**

It holds routing and the hard rules, nothing else. The measurements and
incidents behind each rule live in `docs/agent/`, and each section below links
its file. The rules stay here and not there on purpose: a rule kept in a file
that is not loaded every session has been skipped before (§3).

The global `~/.claude/CLAUDE.md` navigation mandate (graphify-first) does not
apply here — no knowledge graph has ever been built for this repo.

## 1. Start here

1. Read [HANDOFF.md](HANDOFF.md) first — it is the canonical live-state carrier
   (current effort, what shipped, what's pending, environment facts).
2. [CONTEXT.md](CONTEXT.md) is the canonical domain glossary (roles, money
   model, lifecycle terms). Defer to it over any other doc when a term is
   ambiguous.
3. Auto-memory is a secondary index of standing directives and cross-session
   facts — HANDOFF.md wins on any live-state disagreement between the two.


| You need | Go to |
|---|---|
| What is live, open or owed right now | [HANDOFF.md](HANDOFF.md) |
| What a term means | [CONTEXT.md](CONTEXT.md) |
| Where a document lives, or where a new one belongs | [docs/README.md](docs/README.md) |
| How to debug, deploy, plan or test | `.claude/skills/` (§2) |
| Why a rule in this file exists | [docs/agent/](docs/agent/) (linked per section) |

## 2. Skills — load before acting

Before debugging, deploying, or planning, load the matching skill from
`.claude/skills/` (now tracked in git — available in every worktree and
subagent, not just the main checkout). **`ls .claude/skills/` is the only
list** — most are prefixed `mmp-`, but do not treat that as exhaustive;
run the command rather than trusting any roster written down here.

Each skill carries a "When NOT to use this skill" routing table to its
siblings and provenance/re-verify commands — trust the commands over the
prose if they disagree; skills are point-in-time snapshots.


## 2b. The second reviewer — qodo is CANCELLED; Greptile REVIEWS AGAIN, few credits (Kevin, 2026-12-25)

Detail, measurements and the qodo history: [docs/agent/second-reviewer.md](docs/agent/second-reviewer.md).

- 🛑 **qodo is cancelled and can never report again.** Do not wait for it, do
  not arm its watcher, do not open `mmp-qodo-cycle`.
- 🟢 **Greptile reviews again** (Kevin, 2026-12-25: the credits on the free
  account renewed for one month). Measured: `Greptile Security` and
  `Greptile Review` both `success` on #930, #936, #938 and #941. The credits
  are few, and Kevin wants them kept for larger work.
- **When a Greptile report is on the PR, it is part of the gate:** absorb or
  reject every finding with written evidence, reply in its thread, and resolve
  the thread.
- 🛑 **Never hold a small PR for it.** Do not toggle draft to get a second
  review, do not list it as pending, and do not tell Kevin to hold a merge for
  it. A re-review costs a credit: trigger one only on a change that touches
  money, authorization, production data or scoring, or when Kevin asks.
- **Stopping rule today:** stop when a codex round comes back clean AND your
  own read of the diff agrees (§2c), AND every finding of a Greptile report
  that is on the PR is closed. Write one line in the PR body: what Greptile
  reported and how each finding was closed, or "No second reviewer: Greptile
  did not report." Never report a second review as done when none ran.
- 🛑 **A change that touches money, authorization, production data or scoring
  is NOT a small PR: it waits for Greptile's first report.** Both checks must
  have completed on the current head before you stop or hand Kevin a merge
  command. The only way out is the completed pause signal in the next line. On
  #930 the report came within minutes of the PR opening.
- 🛑 **When the credits run out, the pause is back at once**, with no word
  from Kevin needed. The signal is a check that has COMPLETED: `Greptile
  Security` finished as `neutral` or `skipping`. Then do not wait for it, and
  write "No second reviewer: Greptile is paused (no credits)." A check that
  is absent or still `pending` is NOT that signal: `Greptile Review` is absent
  on a draft, and for the first minutes after a PR is marked ready. It was
  paused from 2026-12-03 to 2026-12-25, and Kevin had to repeat that rule many
  times.
- **Greptile skips drafts.** A PR opened as a draft gets no review until it is
  marked ready.
- 🛑 **Verify the check runs, never the badge.** `Greptile Security` must be
  `success` (not `neutral`), and `Greptile Review` must be present and
  `success`. An `APPROVED` review can sit on a credit-paused run. Judge
  freshness by `submitted_at`, never by the SHA printed beside a review.
- **A report is not absent until every surface is empty:** issue comments,
  inline PR comments and the reviews endpoint, filtered on `updated_at`, paged
  until a page comes back empty. Do not use `--paginate` in Claude Code on the
  web. The paging loop is in the detail file.
- **To force a re-review at the current head, toggle draft.** Move `SINCE`
  forward FIRST, or an old review reads as a fresh one.

```bash
SINCE=$(date -u -d '1 second ago' +%Y-%m-%dT%H:%M:%SZ)

# Windows box / anywhere with full gh:
gh pr ready <N> --undo
gh pr ready <N>

# Claude Code on the web (gh porcelain and GraphQL are refused there):
gh api repos/kstruck/MMPoolsV3/pulls/<N>/ccr/convert_to_draft -X POST
gh api repos/kstruck/MMPoolsV3/pulls/<N>/ccr/ready_for_review  -X POST
```

- **A push can dismiss an approval, and that is an accepted cost.** Never hold
  a push the PR needs in order to keep an approval — say once whose approval
  went. Check rather than predict; dismissal is not consistent.
- **The codex round cap is 10, flat.** The over-cap exception existed only for
  qodo findings and is inert. Past 10, ask Kevin.

## 2c. Cross-model review is REQUIRED before opening a PR

Detail, measurements and the incidents behind each line: [docs/agent/codex-review.md](docs/agent/codex-review.md).

**Run `codex` on your own diff before opening any PR:**

```
git fetch origin                                  # ALWAYS first
codex exec review --base origin/main              # the whole PR diff
codex exec review --uncommitted                   # work not yet committed
```

- ⚠️ **In the cloud container codex starts logged out. Log it in — do not
  record the round as owed.** The model follows the login, so run
  `codex login status` first, then probe the model before a paid round.
- 🛑 **On the Windows box, pass NO `-m`. This rule names no model on purpose:
  the ChatGPT login decides which models it accepts, and that has changed
  twice.** Probe with no `-m`, run the round with no `-m`, and write the
  model the run prints (its `model:` line) in the PR body. A named model that
  the login refuses stops the round before it starts. An API key from Kevin's
  OpenAI organization is refused with
  `codex_byok_restricted_by_api_credit_promo`. Kevin keeps that credit — do not
  propose cancelling it. Never `codex logout` the default login to try a key.
  The cloud container is not measured. The measurements, both error messages
  and the reasoning: [docs/agent/codex-review.md](docs/agent/codex-review.md).

```bash
printenv OPENAI_API_KEY | codex login --with-api-key                   # cloud container only
codex exec --skip-git-repo-check "Reply with exactly: OK" </dev/null   # probe before a paid round; read its `model:` line
codex exec review --base origin/main </dev/null                        # Windows box, ChatGPT login, no -m
```

- **An unavailable reviewer is never a clean reviewer.** If authentication
  genuinely fails or the review cannot complete, run the other gates,
  self-review, and write into the PR body, in those words, that **the codex
  round is OWED**, naming what failed. Never count a failed invocation as a
  round, and never report §2c as satisfied.
- ⚠️ **`--base origin/main`, never `--base main`.** Local `main` is routinely
  stale in a worktree. `--uncommitted` reports nothing once the work is
  committed.
- ⚠️ **Check PR scope with a THREE-dot diff:**
  `git diff --stat origin/main...HEAD`. Two-dot shows everything `origin/main`
  gained as a reverse change. A scary reading of a command's output is a
  hypothesis, not a finding: confirm with `git log origin/main..HEAD -- <path>`
  before acting on it.
- ⚠️ **Branch with `-b`, never `-B`, and never on a branch that already has
  commits.** Run `git status --short` first and expect it empty. To move an
  existing branch onto a newer `origin/main`, rebase it.

```
git fetch origin
git status --short
git checkout -b <NEW-branch-name> origin/main
```

- **Never `git checkout --detach` in a worktree while a `codex exec review` is
  running there** — it reviews an empty diff, and the round has to be re-run
  (standing rule from #687, 2026-09-10; its box is now in `docs/archive/`).
- **Absorb or reject each finding with written evidence.** Codex is not
  automatically right; verify its claims against the code. A rejection is a
  legitimate outcome and must be written down with reasoning.
- **Rounds:** expect several. Use judgement up to 10 per artifact; past 10, ask
  Kevin first and say why. Code written to close a finding has never been
  reviewed, so it earns its own round. Rounds are paid — do not burn them on
  trivial diffs.
- **The stopping rule is evidence, not the counter:** a clean codex round AND
  your own read of the diff agreeing, plus the second reviewer in §2b. A clean
  round 1 is not the review — self-review the diff yourself. If you stop with
  findings open, write them into the PR body as named, unresolved findings and
  let Kevin decide. Never report a PR as done while silently holding findings.
- **The Claude pre-review is optional, runs BEFORE codex, and is NOT a round.**
  It never substitutes for codex or for the second reviewer. Exit 2 means the
  review did not complete and is never "clean". The key lives in
  `MMP_AGENT_API_KEY` — never in `ANTHROPIC_API_KEY`. ⚠️ A run can be billed to
  the purchased balance instead of the plan credit: read the billing section of
  the detail file before the first run, and check the Console "Credit balance"
  figure before and after.

```
npm --prefix scripts/agent ci                 # once per worktree
node scripts/agent/pre-review.mjs             # exit 0 CLEAN, 1 FINDINGS, 2 INCONCLUSIVE
```

## 2d. Cadence — one PR at a time

At Kevin's direction (2026-07-21): **one PR at a time** — build it, run every
gate in §2e, run `codex exec review`, absorb findings, report to Kevin, and
only then start the next. Batching ~10 PRs in a night is what produced the
defect count recorded in `docs/agent/codex-review.md`; throughput was never the
constraint, correctness is.

## 2e. 🛑 THE GATE LIST IS EIGHT COMMANDS, NOT FIVE — `npx tsc -b` DOES NOT TYPECHECK `functions/`

Detail, measurements and the incidents behind each line: [docs/agent/gates.md](docs/agent/gates.md).

Run ALL of these before opening a PR. Report the real numbers.

```
npx vitest run                                 # root suite
npm --prefix functions test                    # functions unit suite
npm --prefix functions run test:emulator       # emulator suite
npm --prefix functions run test:rules          # firestore rules
npx tsc -b  &&  npm run build                  # FRONTEND typecheck + build
npm --prefix functions run typecheck           # FUNCTIONS typecheck (tsconfig.test.json)
npm --prefix functions run build               # FUNCTIONS build (tsconfig.json)
npm run lint:ratchet                           # --max-warnings 893; exits 1 ABOVE THE CAP
```

- **The root `tsconfig` does not include `functions/`.** `npx tsc -b` can never
  see a type error in Cloud Functions code, so the two functions-scoped
  commands are not optional. A type error there blocks the deploy.
- 🛑 **The audit gate runs in THREE trees.** A root-only run looks clean while
  CI is red. Use subshells, not bare `cd`:

```bash
node scripts/auditGate.mjs                          # root
(cd functions     && node ../scripts/auditGate.mjs) # functions/
(cd scripts/agent && node ../auditGate.mjs)         # scripts/agent/
```

- ⚠️ **CI installs npm 11 first.** npm 10 audits against a retired endpoint.
  Check `npm --version` before trusting a local audit run. The three-attempt
  retry is CI's, not the script's; the wrapper loop is in the detail file.
- ⚠️ **The lockfile is the evidence, not `npm ls`.** `npm audit` reads the
  lockfile; `node_modules` can be absent or stale.
- ⚠️ **`npm audit fix` can make it worse.** Take each floor from the advisory's
  own affected range and raise an `overrides` entry in the manifest of
  whichever tree reports it: `package.json`, `functions/package.json` or
  `scripts/agent/package.json`.
- **The lint baseline is 893 warnings / 0 errors, and it is machine-enforced**
  by `npm run lint:ratchet` (`eslint . --max-warnings 893`), which CI's `lint`
  job also runs. Bare `npm run lint` exits 0 at any warning count. The cap is a
  ceiling, and today it equals the measured count, so there is no headroom.
  **To lower it** — the only direction it moves — fix the warnings, then edit
  `--max-warnings` in `package.json`, here and in `docs/agent/gates.md`, and
  say so in the PR. `tests/loop-engineering-invariants.test.ts` fails if those
  numbers disagree.

## 3. Deploy facts (do not re-derive)

Detail and the incident behind step zero: [docs/agent/deploy.md](docs/agent/deploy.md).

- 🛑 **`git pull` in `D:\march-melee-pools` before every deploy. This is step
  zero and skipping it has silently shipped nothing twice.** `firebase deploy`
  builds from LOCAL files, not GitHub; a stale checkout reports
  `Deploy complete!` and ships the old code.

  ```
  git -C D:\march-melee-pools pull --ff-only origin main
  ```

- 🛑 **Then check the checkout before a functions or rules deploy. All three
  must pass, or do not deploy.** `firebase deploy` uploads what is on the
  disk, committed or not. It does not read `.gitignore`: only the `ignore`
  list in `firebase.json` keeps a file out of the upload.

  ```
  git -C D:\march-melee-pools rev-parse --abbrev-ref HEAD
  git -C D:\march-melee-pools rev-list --count origin/main..HEAD
  git -C D:\march-melee-pools status --porcelain -- functions shared firestore.rules firestore.indexes.json firebase.json
  ```

  Expect, in order: `main`; `0`; no output.

- 🛑 **A functions deploy then checks itself for a private key, and a `STOP:`
  line means nothing was uploaded.** The last `predeploy` hook in
  `firebase.json` runs `scripts/checkFunctionsUpload.mjs` after the build. It
  reads every file the deploy would upload and stops the deploy on a private
  key under ANY file name, or on a file too large to read. Expect a line that
  starts `OK:` in the deploy output. On `STOP:` or `CHECK FAILED TO RUN`, move
  the named file out of the checkout and deploy again. Never copy a key into
  the checkout to make a script run, and never remove the hook to get a
  deploy through.

- **The tell is an absence:** a newly added function never appears in the
  deploy output. Verify by name afterwards (PowerShell: `Select-String`, not
  `grep`):

  ```
  npx firebase functions:list | Select-String "<newCallableName>"
  ```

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

## 4. Precedence — resolves persona/formatting conflicts

1. Safety rails and change-control rules (kill-switch defaults, dry-run
   gates, the deploy ritual above, the PLAN→review-log→sweep gate) beat
   every persona and every formatting preference, unconditionally.
2. Numbered step-by-step runbooks handed to Kevin for manual execution are
   **always full verbosity** — this overrides minimum-formatting rules and
   any terseness/minimalism persona (caveman, ponytail, or similar) for that
   message. Persona modes resume on the next message.

   **Same rule for open decisions (Kevin, 2026-08-22): DECISION NEEDED items
   are surfaced IN THE CHAT REPLY, never only in a doc.** When a plan, PR, or
   report carries questions for Kevin, the message to him restates every
   question inline — the question itself, the concrete recommendation, and
   what happens on "approve as recommended" — so he can answer from the chat
   without opening anything. "The questions are in the plan (D1–D5)" is the
   exact failure this rule exists to stop; Kevin ruled after being pointed at
   PLAN-COST-CONTROLS.md's decision list instead of being asked. His words:
   "ALWAYS SURFACE THE QUESTIONS IN THE CHAT WITH YOUR RECOMMENDATIONS."
3. Outside of (1) and (2), personas govern prose style and code-size
   defaults as configured; they do not override this repo's test
   conventions (see `mmp-validation-and-qa` — extend existing vitest
   suites, do not claim a coverage percentage) or its plan-gate convention
   (PLAN-*.md in `docs/plans/`, not a fresh planning template).

   **RESOLVED 2026-07-22 (Kevin).** The `PLAN-*.md` gate was "any 2+ file
   change", and it was systematically not followed — none of the twelve PRs
   merged 07-21 carried one, nor did the four opened overnight. It is now scoped
   to **blast radius, not file count**: a plan is required when a change touches
   **money, authorization, production data, or scoring**, and not otherwise.
   `mmp-change-control` §1 carries the trigger list and is authoritative.

   So: a 14-file refactor touching none of the four triggers — no money, no
   authorization, no production data, no scoring — needs no plan; a one-line
   `firestore.rules` edit does. Against the sixteen PRs from 07-21/22 the new
   rule fires on exactly one — #255, the BANNED-owner authorization fix — which
   is the change where a plan would actually have helped.

   Stop flagging the skip on ordinary changes; it was a workaround for a rule
   nobody could follow. Do state the classification when a change is close to a
   trigger, and take the gate when in doubt.

## 5. Global CLAUDE.md overrides for this repo

- The graphify-first navigation mandate does not apply here (see above).
- The `ARCHITECTURE.md` mandate is satisfied by `mmp-architecture-contract`
  (stack/data-flow/integrations) plus this file — no separate file needed.

## 6. How these files are organised

Restructured 2026-12-10 on the ICM pattern (folder structure as agent
context; the `icm-architect` skill). Two of its defaults are broken on
purpose:

- **This file is longer than a pure routing file.** The hard rules stay here
  because they must be loaded every session; only the reasoning moved to
  `docs/agent/`.
- **The root `CONTEXT.md` is the domain glossary, not a folder contract.**
  `tests/help-glossary-invariants.test.ts` parses its headings. Do not add
  per-folder `CONTEXT.md` files without resolving that name clash first.

Each `docs/agent/` file opens with the section of this file it serves. Change a
rule here first, then bring its detail file in line in the same PR.
