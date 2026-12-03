# March Melee Pools — session entry point

This file exists because the global `~/.claude/CLAUDE.md` navigation mandate
(graphify-first) does not apply here — no knowledge graph has ever been built
for this repo. Use this file instead.

## 1. Start here

1. Read [HANDOFF.md](HANDOFF.md) first — it is the canonical live-state carrier
   (current effort, what shipped, what's pending, environment facts).
2. [CONTEXT.md](CONTEXT.md) is the canonical domain glossary (roles, money
   model, lifecycle terms). Defer to it over any other doc when a term is
   ambiguous.
3. Auto-memory is a secondary index of standing directives and cross-session
   facts — HANDOFF.md wins on any live-state disagreement between the two.

## 2. Skills — load before acting

Before debugging, deploying, or planning, load the matching skill from
`.claude/skills/` (now tracked in git — available in every worktree and
subagent, not just the main checkout). **`ls .claude/skills/` is the only
list** — most are prefixed `mmp-`, but do not treat that as exhaustive;
run the command rather than trusting any roster written down here.

Each skill carries a "When NOT to use this skill" routing table to its
siblings and provenance/re-verify commands — trust the commands over the
prose if they disagree; skills are point-in-time snapshots.

## 2b. The second reviewer — qodo is CANCELLED; Greptile is on trial (Kevin, 2026-12-02)

<!-- Dates in this repo are ET (#259). Commits from a late-evening session stamp
     the PREVIOUS day in local MT (-0600) — e.g. 07-24 22:24 MT is 07-25 00:24 ET.
     A git date one day behind a doc date is expected, not a defect. -->

🛑 **qodo IS CANCELLED. THE SUBSCRIPTION IS GONE — IT CAN NEVER REPORT AGAIN.**
Kevin, 2026-12-02: *"Qodo subscription cancelled. No longer active. I am testing
greptile (https://www.greptile.com/) as a replacement."*

**Do not wait for qodo. Do not arm its watcher. Do not open `mmp-qodo-cycle`.**
This is not a pause like 2026-07-25 or 2026-08-19; there is no restore coming.

⚠️ **THIS SECTION SAID "LIVE" FOR A DAY AFTER THE CANCELLATION, AND IT COST A
PR.** On 2026-12-02 a session read the stale text, marked #820 ready so qodo
could review it, waited out the 1–17 minute window, spent the one permitted
draft-toggle re-review trigger, and then had to report that qodo never posted —
because it could not. A mandatory gate that no longer has a reviewer behind it
is unsatisfiable, and a PR parked at it waits forever. That is the whole reason
this section is rewritten rather than annotated.

### The stopping rule is TWO conditions plus a named second reviewer

Stop when **a codex round comes back clean AND your own read of the diff agrees**
(§2c), and when the second reviewer currently on trial has **reported and had
every finding absorbed or rejected with written evidence**. Greptile fills that
seat today. If no second reviewer is working, say so in the PR body in those
words and let Kevin decide — never report the gate as satisfied.

### Greptile — on trial, and these are its measured limits

Greptile reviews automatically on a non-draft PR; it **skips drafts**, so a PR
opened as a draft gets no review until it is marked ready. Measured over #820
and #821, 2026-12-02/03:

- **It is a good reviewer.** It found a real attribution hole codex's three
  rounds and a hand enumeration both missed (`testSmsHttp` passing an empty
  context, so every `sms.test` event landed with no user), and a real latency
  defect (the usage recorder awaiting `batch.commit()` unbounded while twelve
  call sites awaited it). It also corrected a *wrong claim in a PR description*
  about which packages were production-reachable — it read the lockfiles while
  the claim had been made from an installed `node_modules`.
- **It escalates well.** It raised one finding across three heads, and the third
  raise — arguing from the PR's own history that the class of step does get
  missed — was the one that should have changed the author's mind, and did.
- 🛑 **BUT IT HANDS OUT AN APPROVAL BADGE WHILE ITS OWN REVIEW IS PAUSED.** On
  2026-12-03 its credits ran out. `Greptile Security` returned **`neutral`**
  with *"Your organization has run out of review credits"* — started and
  completed inside one second — `Greptile Review` **did not appear as a check at
  all**, and an `APPROVED` review still sat on the PR. **Verify the check runs,
  never the badge:** `Greptile Security` must be `success` (not `neutral`), and
  `Greptile Review` must be present and `success`. A review stamped before your
  trigger is stale, and GitHub re-points a review's `commit_id` to the current
  head, so **judge freshness by `submitted_at`, never by the SHA printed beside
  it**.
- **To force a re-review** at the current head, toggle draft (this is also the
  old qodo trick, and it still works):

```bash
SINCE=$(date -u -d '1 second ago' +%Y-%m-%dT%H:%M:%SZ)
gh api repos/kstruck/MMPoolsV3/pulls/<N>/ccr/convert_to_draft -X POST
gh api repos/kstruck/MMPoolsV3/pulls/<N>/ccr/ready_for_review  -X POST
```

  Move `SINCE` forward FIRST, or the pre-existing artifacts satisfy you
  instantly and you read an old review as a fresh one.

⚠️ **A push can dismiss its approval, and that is an accepted cost.** Never hold
a push the PR needs in order to keep an approval — say once whose approval went.
Dismissal is not consistent: on #820 a push on 2026-12-03 left the approval
standing, so check rather than predict.

### The §2c over-cap exception is INERT again

It existed only to serve a qodo finding. With qodo gone nothing can force a
round past the cap, so **the cap is 10, flat.** Past 10, ask Kevin.

### `mmp-qodo-cycle` is DEAD, not dormant

The skill is kept only as the historical record of how the qodo loop worked.
Do not load it on a PR. Its calibration data is still worth reading once if you
ever evaluate another reviewer: qodo's defect findings were 17/17 valid on this
repo, and its style findings 7/7 rejected as miscalibrated to a camelCase
TypeScript codebase.

Dormancy history, kept for the record: paused 2026-07-25 → 2026-07-30, paused
2026-08-19 → 2026-09-01, restored 2026-09-01, **cancelled 2026-12-02.**

---

### The full procedure (LIVE)

**Run it on every PR.** A single report spreads across **three** surfaces and any
one of them can be empty, so a report is not absent until all three are:

```
gh api --paginate repos/kstruck/MMPoolsV3/issues/<n>/comments   # summary / zero-findings report
gh api --paginate repos/kstruck/MMPoolsV3/pulls/<n>/comments    # inline findings
gh api --paginate repos/kstruck/MMPoolsV3/pulls/<n>/reviews     # review-surface report
```

⚠️ **`gh` DOES NOT EXIST IN THE CLOUD CONTAINER.** Claude Code on the web has no
`gh`, no `hub` and no GitHub token in the shell — GitHub access there is the
`mcp__github__*` tools only (`pull_request_read` with `method: "get_comments"` /
`"get_reviews"`, `issue_read` with `method: "get_comments"`). The three commands
below are the **Windows-box** form. A cloud session that runs them gets
`gh: command not found` and must not read that as "no report": this section says
an empty result means the report is absent, and a missing binary would satisfy
the mandatory gate with no review at all — the same hole `--paginate` exists to
close, through a different door.

⚠️ **qodo SKIPS DRAFT PRs, and cloud sessions are told to open PRs as drafts.**
Those two rules silently cancel each other: a draft PR gets no qodo review ever,
so §2b's "qodo is clean" can never be satisfied and the PR sits at a gate it
cannot pass. `mmp-qodo-cycle` §0 recorded the draft behaviour; nothing recorded
the collision. **Open as a draft, then mark it ready when you want the review** —
`gh pr ready <N>`, or `mcp__github__update_pull_request` with `draft: false`.
A PR that stayed a draft has NOT been reviewed by qodo, whatever the watcher says.

⚠️ **`--paginate`, and REST rather than `gh pr view --json`, on all three.**
`gh pr view --json` is GraphQL and returns a first page only; the REST endpoints
return 30 per page. On a PR with more than a page of comments or reviews, either
shortcut can come back empty **after qodo has posted** — and this section says an
empty result means the report is absent, which would let the mandatory gate be
called clean with no review at all. `.claude/skills/mmp-qodo-cycle/SKILL.md` has
the full watcher; prefer it over running these by hand.

🛑 **ARM THE WATCHER IN THE TURN YOU OPEN THE PR, AND GIVE KEVIN NO MERGE
COMMAND UNTIL QODO'S VERDICT IS READ (promoted from auto-memory 2026-10-10).**
qodo posts 1–17 minutes after a PR opens, so "nothing on the three surfaces
yet" means it has not reported — it never means clean. A PR whose gates and
codex round are green is still not mergeable until the watcher has returned a
report and every finding in it has a written verdict. This was already a memory
rule and it was broken anyway: #664 merged ahead of its report, and on
2026-10-09 four PRs in one session did (#717, #720, #721, #723) — nine findings
then had to be absorbed after merge, in #722 and #724, on code that was already
on `main`. If the watcher times out, say so and hand Kevin the choice; do not
hand him a merge command with the gate unread.

**Absorb or reject each finding with written evidence.** A rejection is a
legitimate outcome and needs reasoning **on the PR**, not silence. qodo marks
absorbed findings `✓ Resolved`, and that mark is the confirmation — not your own
belief that you addressed it.

### Calibration — what its findings were actually worth here

Judge on evidence, but this is the prior. Over its previous run on this repo:

- **Defect findings: 17/17 valid**, and they caught things code-reading did not —
  a live production spread-unlock bug (#235), a `RangeError` on corrupt feed data
  (#231), and a vulnerable `brace-expansion` in `functions/` that a root-only fix
  missed and CI's root-scoped audit could never catch (#240).
- **Style/compliance findings: 7/7 rejected** as miscalibrated to this camelCase
  TypeScript repo (snake_case ×3, import order, `:any` counts, dependency
  placement).

So: take its defect findings seriously, and expect to reject its style ones with
a one-line reason.

### How qodo and codex divide the work (Kevin's ruling, 2026-07-30)

**Both run on every PR.** qodo costs nothing per run — it is a subscription —
while each `codex exec review` is a paid API call, so the round budget is spent
on codex, not qodo.

**The stopping rule is joint.** Stop when **qodo is clean AND a codex round is
clean AND your own read of the diff agrees**.

⚠️ **ORDER MATTERS: codex runs BEFORE the PR, qodo runs ON it.** So any code you
write to close a qodo finding is code codex has never seen. **Re-run codex on the
final diff before calling the gate satisfied** — §2c's "new code written to close a
finding earns its own round" does not stop applying because the finding came from
the other reviewer.

⚠️ **"qodo is clean" means qodo has REPORTED and every finding it raised is fixed
or rejected with written reasoning — NOT that a fresh qodo pass came back empty.**
qodo was observed **not** re-reviewing after a fix push on the same PR, so gating
on a second clean pass is unsatisfiable and would deadlock this rule on exactly
the PRs where it found something real. Its `✓ Resolved` marks are the
confirmation.

⚠️ **You CAN make it re-review, and you MUST try before recording a timeout**
(added 2026-08-02, measured on #338, #345 and #343): a push does not trigger it,
but toggling the PR draft → ready does, within ~90 seconds and stamped at the
current head. Move the watcher's `SINCE` forward FIRST, then toggle, then arm —
otherwise the pre-fix artifacts satisfy the watcher instantly and it hands you the
old review as a fresh one.

```bash
SINCE=$(date -u -d '1 second ago' +%Y-%m-%dT%H:%M:%SZ)
gh pr ready <N> --undo
gh pr ready <N>
```

⚠️ **qodo UPDATES its review comment in place — `created_at` does not move.**
Measured on #346: the re-review was `updated_at` 09:11:55Z on a comment created
08:35:48Z. Filter on `updated_at`, or the watcher reports TIMEOUT on a PR qodo has
just re-reviewed. It also posts a `Qodo is busy working` placeholder first, and
can REVISE the report minutes later — on #346 `Bugs (0)` became `Bugs (3)`. Settle
on the timestamp holding steady, never on first sight.

This matters most exactly where the gate is weakest: a rebased PR whose only qodo
evidence is a review of code no longer in it. *Waiting* on a re-review is still
not allowed, and a timeout AFTER the toggle is still "qodo did not re-review",
never "qodo is clean". Full procedure in `.claude/skills/mmp-qodo-cycle`.

**Spend fewer codex rounds.** Two independent reviewers coming back clean is
stronger evidence than one doing so, so when qodo is also clean you should reach
the bar in **fewer codex rounds** than the §2c cap allows — spend the cap only
when the reviewers disagree, when findings keep landing, or on a plan-gated
change. The cap is a ceiling, never a target.

`gh pr checks <n>` (CI) is required and gates independently of both.

`.claude/skills/mmp-qodo-cycle/SKILL.md` carries the absorption loop — watch the
PR, pull all three surfaces, make a validity call on every finding BEFORE fixing,
rerun the full gate set, report a per-finding verdict table. It is **LIVE again
from 2026-09-01** (dormant 2026-07-25 → 2026-07-30 and 2026-08-19 → 2026-09-01).

## 2c. Cross-model review is REQUIRED before opening a PR

`codex` (OpenAI) is installed and on PATH — `codex-cli 0.163.0` in the cloud
container, re-measured 2026-11-18 (this line said 0.155.1 until then, and
0.144.5 before that). **It works on the Windows box, and it works in the cloud
container once you log it in — see the warning below.**
**Run it on your own diff before opening any PR:**

```
git fetch origin                                  # ALWAYS first — see below
codex exec review --base origin/main              # the whole PR diff
codex exec review --uncommitted                   # work not yet committed
```

⚠️ **IN THE CLOUD CONTAINER codex STARTS LOGGED OUT. LOG IT IN — DO NOT RECORD
THE ROUND AS OWED.** Claude Code on the web has `codex` on PATH, and every call
dies with `401 Unauthorized: Missing bearer or basic authentication` against
`api.openai.com` until you authenticate. **The key is there** — the environment
carries `OPENAI_API_KEY`; `codex login status` says `Not logged in`, which is
the actual fault:

```bash
printenv OPENAI_API_KEY | codex login --with-api-key   # the --api-key FLAG is no longer supported
codex exec review --base origin/main -m gpt-5.6-terra  # codex's default model is not available to this key
```

Measured 2026-11-18 on #699: three rounds ran in the cloud this way, and rounds
1 and 2 each found a real defect.

⚠️ **This paragraph said the exact opposite until 2026-11-18, and it was wrong
in the expensive direction.** It read "CODEX CANNOT RUN FROM THE CLOUD
CONTAINER … There is no key in that environment", so a cloud session following
it skipped a mandatory reviewer and wrote "the codex round is OWED" into the PR
body instead. qodo found it as a defect in the very PR that added it — the PR
whose subject is docs drifting from measured reality. The lesson is the one §2c
already teaches: **an unavailable reviewer is never a clean reviewer, and
"unavailable" is a claim that needs re-measuring, not inheriting.**

**An unavailable reviewer is still never a clean reviewer.** If authentication
genuinely fails, or the review itself cannot complete, run the other gates,
self-review the diff, and write into the PR body, in those words, that **the
codex round is OWED** — naming what failed, so the next session can tell a real
outage from a stale belief. Do not report §2c as satisfied, and do not count a
failed invocation as a round. Reserve the OWED handoff for that case only.

⚠️ **`--base main`, not `origin/main`, is a trap in this repo.** Every worktree
shares one `main` ref, and it is only advanced by whoever runs `git pull` in the
main checkout — so in a worktree it is routinely stale. Reviewing against it
pulls unrelated already-merged upstream commits into the diff and reports on
code the PR never touched. Measured on 2026-07-21 mid-session: local `main` was
`e84dfa3` while `origin/main` was two merges ahead at `a28030d`. Fetch, then
name `origin/main` explicitly.

`--uncommitted` reviews only the working tree, so on its own it reports NOTHING
once the work is committed. Use it before a commit; use `--base origin/main`
for the PR. Found by codex reviewing this very section.

⚠️ **USE A THREE-DOT DIFF TO CHECK PR SCOPE. `..` LIES.**

```
git fetch origin
git diff --stat origin/main...HEAD    # THREE dots - what YOUR branch introduces
```

Two-dot `origin/main..HEAD` compares the two TIPS, so every commit `origin/main`
has gained since you branched shows up as a **reverse** change in your diff.
Three-dot diffs against the merge base and shows only what your branch actually
did.

This is written down because it produced a false alarm worth more than the true
positive would have been. On 2026-07-22 a two-dot diff on a security PR showed a
125-line `package-lock.json` "reversal", and the session concluded the PR would
revert the `fast-uri` fix from #254 and rebuilt the branch. Codex reviewed the
resulting write-up and disproved it. Verified after: no commit on that branch
ever touched `package-lock.json`, and `git diff origin/main...HEAD --
package-lock.json` was **empty**. Git's three-way merge would have preserved
`origin/main`'s lockfile. The PR was fine; the diff command was wrong.

The real lesson is the general one: **a scary reading of a command's output is a
hypothesis, not a finding.** Confirm which commits touched the file
(`git log origin/main..HEAD -- <path>`) before acting on it, and certainly
before writing it into a rule.

Branching cleanly is still worth doing - starting a PR from `origin/main` keeps
its history to its own commits - but it is hygiene, not a correctness fix, so it
is not something to reach for on a hunch.

⚠️ **Use `-b`, not `-B`, and never on a branch that already has commits.**

```
git fetch origin
git status --short                              # expect empty first
git checkout -b <NEW-branch-name> origin/main   # -b: fails if the branch exists
```

`-B` force-RESETS an existing branch's ref to `origin/main`, silently discarding
every commit on it. A clean `git status` does not protect you: it reports
uncommitted changes, and this destroys COMMITTED ones. Recovery is `git reflog`,
if you notice.

`-b` fails loudly when the branch already exists, which is the behaviour you
want. To move an existing branch onto a newer `origin/main`, rebase it
(`git rebase origin/main`) rather than resetting it.

One more thing `-b`/`-B` do NOT do: discard uncommitted work. Compatible changes
are CARRIED ALONG onto the new branch, and conflicting tracked changes abort the
checkout. The carried-along case is the quiet one - it is how unrelated edits
end up in a PR - which is why the `git status --short` check above comes first.

**Why this is a hard rule and not a nicety.** On 2026-07-21 a single session
produced 12 self-inflicted defects. Seven were facts asserted from memory that
one command would have checked. Four were the same class of bug the session had
just spent hours fixing in someone else's code — including reintroducing a
deploy-state SHA contradiction 30 minutes after fixing one. **Every single one
was caught by an external reviewer, none by self-review.**

The lesson is not "be careful". It is that a second model does not share the
first one's blind spots, and self-review reliably fails to catch the thing you
just did. When the qodo plan ran out, this replaced it.

Proof it works: the FIRST codex review run under this rule was on the docs-state
invariant in `tests/docs-state-invariants.test.ts`, and it found that the guard
matched only one of the three phrasings the docs actually use — i.e. a guard
that looked like it guarded and did not, which is precisely the class the guard
existed to stop. Written, reviewed, and holed in the same hour.

**Absorb or reject each finding with written evidence, same as the qodo rule in
§2b.** Codex is not automatically right — verify its claims against the code
before acting, as with any reviewer.

**The Claude pre-review is optional, runs BEFORE codex, and is NOT a round
(added 2026-11-23).** `node scripts/agent/pre-review.mjs` runs a read-only
Claude Agent SDK reviewer over `origin/main...HEAD`. It is paid for by the
Claude plan's monthly API credit, which Claude Code itself cannot spend and
which expires each billing cycle. Use it to remove the cheap findings before a
paid codex round.

⚠️ **"Paid by the credit" is a claim about BILLING, and only the Console
billing page can confirm it** (`platform.claude.com/settings/billing`:
"Promotional credits" must fall, the purchased balance must not). This
paragraph said "a run costs nothing extra" until 2026-11-23, and the first real
run cost **$1.06 of real money**. It was started from inside a Claude Code
session, the reviewer inherited that session's `CLAUDE_CODE_*` variables, and it
was billed as Claude Code — while the script's own check
(`apiKeySource=ANTHROPIC_API_KEY`) passed. Measured with same-size calls on one
key: plain API → credit; Agent SDK with no `CLAUDE*` inherited → credit; Agent
SDK with them inherited → purchased balance. `buildChildEnv` now drops every
inherited `CLAUDE*` and `ANTHROPIC_*` variable. If a run ever ends in
`Credit balance is too low` with credit remaining, that is this failure again:
read the billing page before running anything else.

**Nothing in the script can refuse a wrongly billed run — only an EMPTY
purchased balance does.** Auto-reload OFF stops the card being charged for
*more*; it does not protect credits already bought. A misrouted run spends the
existing purchased balance down to zero first and is refused only after that
(on 2026-11-23 that balance was $14.77, all of it exposed). So before relying on
a refusal, read the "Credit balance" figure at the top of the billing page: at
$0.00 with auto-reload off, a misrouted request fails with
`Credit balance is too low` and costs nothing; at any positive figure it is paid
from real money, silently. After a run, check that figure did not move.

```
npm --prefix scripts/agent ci                 # once per worktree
node scripts/agent/pre-review.mjs             # exit 0 CLEAN, 1 FINDINGS, 2 INCONCLUSIVE
```

It does not change the stopping rule, and it never substitutes for codex or
qodo. The reason is the one this section is built on: a second model does not
share the first one's blind spots, and this reviewer is the same model family
as the author, so it shares them. A clean pre-review is not a clean round. Exit
2 means the review did not complete (no key, credit exhausted, budget or turn
limit hit) and is never "clean". The key lives in `MMP_AGENT_API_KEY` — never
in `ANTHROPIC_API_KEY`, which Claude Code reads and which would then fail every
session with `Credit balance too low`. Each run appends its cost to
`%USERPROFILE%\.mmp-agent\cost-log.tsv`; whether it actually reduces codex
rounds is unmeasured until that log has rows.

**Expect several rounds. Use judgement up to 10 per artifact; past 10, ask
Kevin first and say WHY that artifact needs more (Kevin, 2026-07-27).** The cap
was 5 earlier that week; it was raised after a 5-round stop left two P1 findings
unresolved on #311, and resolving them turned out to need six more rounds — the
new code written to close a finding has never been reviewed, so it earns its own
round. Codex runs are paid, so do not burn rounds on trivial diffs.

🛑 **THE EXCEPTION BELOW IS INERT (qodo CANCELLED 2026-12-02, §2b).** It exists
only to serve a qodo finding, and qodo can no longer report, so nothing can
force a round past the cap. **The cap is 10, flat.** It was also inert
2026-08-19 → 2026-09-01; this time there is no restore coming. Kept because the
defect it caught on #472 is still the reason the overage existed at all.

⚠️ **EXCEPTION — a §2b-forced round may go up to 5 PAST the cap, no ask needed
(Kevin, 2026-08-18).** §2b requires a codex round on any code written to close a
**qodo** finding. On a PR that has already spent ten rounds and then gets a qodo
report, that mandate and this cap contradict each other, and the PR cannot
satisfy both. Kevin's ruling: **run up to 5 additional rounds in that case** —
so 15 is the ceiling when §2b forces the overage, 10 otherwise. Past 15, ask.

**Record every over-cap round in the PR body** — the artifact, the round count,
and the §2b finding that forced it. Kevin's ruling removes the *ask*, not the
*audit*: a paid overage nobody can see afterwards is indistinguishable from a
counter nobody was keeping. One line is enough ("13 rounds; 11–13 forced by §2b
after qodo's report"). This is the reviewable half of qodo's objection on #474,
which asked for a per-artifact approval gate — that half is rejected, because
Kevin's ruling is explicitly "no ask needed" and the §2b mandate is
unconditional, so a gate would make the rule unsatisfiable exactly when it
fires.

The exception earns its keep: it was written after #472 stopped at 11 and
merged three glossary lines un-reviewed. The round Kevin then authorised found
a real defect — `poolTypes: []` type-checks, makes a topic permanently
unreachable, and `buildRegistry` accepted it. Do not treat the extra rounds as
a formality to skip; the overage exists because the code most likely to be
wrong is the code written last, to close somebody else's finding.

**The stopping rule is evidence, not the counter**: stop when **a codex round
comes back clean AND your own read of the diff agrees**, plus the second
reviewer §2b currently names — Greptile today — having **reported** with every
finding absorbed or rejected in writing. The qodo condition is gone with the
subscription (2026-12-02), so do not hold a PR for it; and an unavailable
reviewer is never a clean reviewer, so if the named one cannot report, write
that into the PR body in those words rather than counting the gate satisfied.
If you stop with findings still open, write them into the PR body as named, unresolved
findings, say plainly that the PR carries them, and let Kevin decide. Never report
a PR as done while silently holding findings.

Measured over the 2026-07-21 run (before the cap): #245 took 4 rounds / 11
findings, #248 took 9 rounds, #250 took 4 rounds / 15 findings. The pattern is
worth knowing in advance — **round 1 finds defects in the code, and rounds 2+
find defects in the fixes**, including in the guards written to prove the fixes.
Three separate times it holed a test that looked like it guarded and did not. So
do not treat a clean round 1 as the review: **self-review the diff yourself**.
It earns its keep: on 2026-07-30 codex came back
clean on #322 round 3 and self-review immediately found a reachable error path
with copy that blamed the wrong subsystem.

A rejection is a legitimate outcome and must be written down with reasoning. Of
those 30 findings, 3 were rejected: two would have made a monitor cry wolf
(marking a job unhealthy forever over a config choice), and one asked for an
incident-latching mechanism that does not exist. Judge on evidence.

## 2d. Cadence near a deadline

The target is the Hall of Fame game, **2026-08-06** (Thu, 8:00pm ET; the first
16-game preseason slate follows 2026-08-13). From 2026-07-21, at Kevin's direction:
**one PR at a time** — build it, run all five gates, run `codex exec review`,
absorb findings, report to Kevin, and only then start the next. Batching ~10 PRs
in a night is what produced the defect count above; throughput was never the
constraint, correctness is.

## 2e. 🛑 THE GATE LIST IS EIGHT COMMANDS, NOT FIVE — `npx tsc -b` DOES NOT TYPECHECK `functions/`

Run ALL of these before opening a PR. Report the real numbers.

```
npx vitest run                                 # root suite
npm --prefix functions test                    # functions unit suite
npm --prefix functions run test:emulator       # emulator suite
npm --prefix functions run test:rules          # firestore rules
npx tsc -b  &&  npm run build                  # FRONTEND typecheck + build
npm --prefix functions run typecheck           # FUNCTIONS typecheck (tsconfig.test.json)
npm --prefix functions run build               # FUNCTIONS build (tsconfig.json)
npm run lint:ratchet                           # --max-warnings 993; exits 1 ABOVE THE CAP (see below)
```

🛑 **THE AUDIT GATE RUNS IN **THREE** TREES, AND A ROOT-ONLY RUN LOOKS CLEAN
WHILE CI IS RED.** `.github/workflows/security-scan.yml` runs
`scripts/auditGate.mjs` three times, each after its own `npm ci` — root,
`functions/`, and **`scripts/agent/`** (the Agent SDK loop runner). Reproduce it
the way CI does, not once from the root:

```
node scripts/auditGate.mjs                     # root
cd functions      && node ../scripts/auditGate.mjs
cd scripts/agent  && node ../auditGate.mjs
```

Measured 2026-12-03 on #821: a fix verified once from the root took CI from 11
blocking advisories to 1, and the survivor was a **critical** cross-spawn pinned
in `scripts/agent/package-lock.json` — a tree the author did not know existed.
The tell is in the output and is easy to read past: the allow-list note prints
**once per tree**, so three copies means three trees.

⚠️ **THE LOCKFILE IS THE EVIDENCE, NOT `npm ls`.** `npm audit` — and therefore
this gate — reads the lockfile. `npm ls <pkg>` reads `node_modules`, which can
be absent (it prints `(empty)` in `scripts/agent`, where the lockfile still
pinned a vulnerable version) or stale after a lockfile is reverted. Both of
2026-12-03's wrong answers on #821 came from trusting an installed tree: a
"dev-only" claim that was false in both trees, and a gate believed green while
CI disagreed. Read the lockfile:

```
python3 -c "import json;d=json.load(open('package-lock.json'));print(sorted({v.get('version') for k,v in d['packages'].items() if k.endswith('node_modules/<pkg>')}))"
```

⚠️ **`npm audit fix` CAN MAKE IT WORSE — CHECK, DO NOT ASSUME.** On #821 it
bumped `tar` 7.5.22 → 7.5.24 and took the count from 11 blocking to 16: the
newer version carried a fresh batch of node-tar advisories, one of them a
regression. Take each floor from the advisory's own affected range and raise an
`overrides` entry (both `package.json` files already use that mechanism), rather
than letting `audit fix` choose.

**Why the last two are on the list.** On 2026-08-27, PR #612 shipped a change
that added a fifth literal to a four-literal union in
`functions/src/migrations/reconcilePaymentTruth.ts`. Every one of the five gates
then in use came back **green** — including `npx tsc -b` — while
`npm --prefix functions run typecheck` failed with:

```
error TS2345: Argument of type '"PROMOTE_MEMBER" | "REPAIR_SUMMARY"' is not
assignable to parameter of type '"PROMOTE_MEMBER" | "MIRROR_ENTRY" | ...'
```

That error **blocks the functions build, and therefore the deploy.** It was
found by a codex round, not by the gates, and it would otherwise have surfaced
as a failed `npx firebase deploy` after the PR was merged.

The cause is structural, not a one-off: **the root `tsconfig` does not include
`functions/`.** `npx tsc -b` at the repo root can never see a type error in
Cloud Functions code, so any PR touching `functions/src/**` needs the two
functions-scoped commands explicitly.

CI now runs **both** of them. Until 2026-09-19 it ran only `typecheck`; the
`functions` **build** was on this list and in no automated gate anywhere, so the
emit step that `firebase deploy` actually performs was exercised by nothing but a
deploy. That is fixed in `.github/workflows/ci.yml` (`Build functions (deploy
config)`).

**The lint baseline is 993 warnings / 0 errors, and it is MACHINE-ENFORCED as
of 2026-09-19.** (Lowered from 1855 by the lint cleanup PR, 2026-11-30: the
deprecated `label-has-for` rule is off, test files may use `any`, and the
`_` prefix marks intentionally unused names.) Run `npm run lint:ratchet` — `eslint . --max-warnings 993` —
which is also what CI's `lint` job runs. Bare `npm run lint` is `eslint .`: it
exits 0 at any warning count, so it only ever gated *errors*.

This replaces the manual ritual that used to live here (commit, `git checkout
--detach origin/main`, re-run, compare, come back). Nobody ran it, and the proof
is that the number written here was **1881** while the measured count on
`37ac1aa` was **1855** — 26 low, drifting in the direction nobody checks. A
ratchet whose pawl is a human procedure is not a ratchet.

⚠️ **THE CAP IS A CEILING, NOT A ZERO-DELTA GATE.** `--max-warnings 993` exits
1 only ABOVE 993, so while the measured count sits below the cap the difference
is headroom: new warnings up to that many pass CI's required `lint` job. The
gate-list line above claimed "exits 1 on ANY new warning" until 2026-11-18,
which is the stronger promise the machine does not make (qodo's finding on
#699). Measured when the cap was lowered: **993**, i.e. no headroom: the cap now equals the floor.

So until the cap is lowered to meet the floor, **a PR that adds warnings must
compare its own count against `origin/main`** rather than trusting a green
`lint` job:

```bash
npm run lint 2>&1 | tail -3                  # this branch
git stash && git checkout --detach origin/main && npm run lint 2>&1 | tail -3
```

**To lower the floor** — which is the only direction it should move — fix the
warnings, then edit `--max-warnings` in `package.json` and say so in the PR.
`tests/loop-engineering-invariants.test.ts` fails if that number and the one in
this section ever disagree, so the doc cannot go stale again the way it just
did.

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

  This was already written down in the `deploy-commands` auto-memory BODY and
  was violated anyway, because bodies do not get read. It lives here now.

- Functions + rules: `npx firebase deploy`, project `gridiron-gamble-uzuqo`.
  Run `npm --prefix functions ci` first — **`ci`, not `install`**, which
  rewrites the lockfile and dirties the tree `firebase deploy` packages.
  Deploy functions BEFORE rules.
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
