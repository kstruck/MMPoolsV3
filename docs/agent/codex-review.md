# Cross-model review — why the rule in AGENTS.md §2c reads as it does

Moved here **verbatim** from `CLAUDE.md` §2c on 2026-12-10 (lines 169-426 of `CLAUDE.md` at commit `0ac388d1`).
The rule itself is in [AGENTS.md](../../AGENTS.md) §2c, which every session loads. This file is the record
behind it: the measurements, the incidents and the rejected alternatives. Read it when a rule in
`AGENTS.md` is unclear, contested, or about to be changed. Where the two disagree, `AGENTS.md` wins,
and the disagreement is a defect to fix here.

A citation such as "`CLAUDE.md` §2c" in a test, script, skill or older document means `AGENTS.md` §2c
for the rule and this file for the detail.

---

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
codex exec review --base origin/main -m <model>        # PROBE the model first — see below
```

**The model follows the LOGIN, so run `codex login status` first, then probe:**

```bash
codex exec --skip-git-repo-check "Reply with exactly: OK" </dev/null
```

🛑 **ON THE WINDOWS BOX, PASS NO `-m`. THE RULE NAMES NO MODEL ON PURPOSE.**
The ChatGPT login decides which models it accepts, and a model named in a rule
goes stale: it has happened twice (table below). Probe with no `-m`, run
the round with no `-m`, and write the model the run prints in the PR body.

```bash
codex login status                                        # expect: Logged in using ChatGPT
codex exec --skip-git-repo-check "Reply with exactly: OK" </dev/null   # read the `model:` line
codex exec review --base origin/main </dev/null
```

Measured 2026-12-31, `codex-cli 0.177.4`, "Logged in using ChatGPT":

| Command | Result |
|---|---|
| probe with `-m gpt-5.6-terra` | `ERROR: The 'gpt-5.6-terra' model is not supported when using Codex with a ChatGPT account.` |
| probe with no `-m` | runs; prints `model: gpt-6.3-astra` |

What each earlier version of this rule named, and when it stopped working:

| Rule said | True when | Stopped |
|---|---|---|
| `-m gpt-6.2-sol`, API-key login | 2026-12-03 | by 2026-12-13: the box was back on the ChatGPT login, which refuses it |
| `-m gpt-5.6-terra`, ChatGPT login | 2026-12-13 (codex-cli 0.154.0) | by 2026-12-28: the ChatGPT login refuses it |
| no `-m` | 2026-12-31 | |

If the no-`-m` probe fails too, the round is OWED (see the first rule of this
file); do not guess a model name to get past it. An older review log that
names `gpt-5.6-terra` or `gpt-6.2-sol` is a true record of that round, not a
rule.

- **ChatGPT login:** `-m gpt-6.2-sol` fails with `400 The 'gpt-6.2-sol' model is
  not supported when using Codex with a ChatGPT account`, and since 2026-12-28
  `-m gpt-5.6-terra` fails the same way. Rounds run on the ChatGPT plan and
  are not API-billed.
- **API-key login, key from Kevin's OpenAI organization:** the key is accepted
  and every call then fails with `400 This organization cannot be used for Codex
  usage because it is enrolled in the monthly API Credits benefit with ChatGPT
  subscriptions` (`codex_byok_restricted_by_api_credit_promo`). The organization
  gets a monthly API credit from the ChatGPT subscription, and OpenAI does not
  allow Codex on a key from an organization that has it. **Kevin keeps the
  credit (2026-12-13) — do not propose cancelling it to get the model.**

This section said the box "is on an API key from 2026-12-03 and its rounds are
API-billed", on `gpt-6.2-sol` (Kevin's ruling that day). That was true when
measured and had stopped being true by 2026-12-13: the box was back on the
ChatGPT login, and the first review of #874 was refused on the model the doc
named. The ruling's model is unreachable from this box; Kevin chose
`gpt-5.6-terra` for #874 and one round ran clean on it. That model was refused
in turn by 2026-12-28, which is why the rule above now names none.

⚠️ **Never `codex logout` the default login to try a key.** The CLI's login
lives in `~/.codex`; whether the Codex desktop app shares it was not measured,
and Kevin uses that app. Point a second folder at the key instead — it leaves
the default login alone:

```bash
export CODEX_HOME="C:/Users/kevin/.codex-api"   # this shell only; unset it to go back
codex login status
```

⚠️ **Two more ways a codex invocation is not a round**, both seen on #874. A run
whose every command dies with `CreateProcessAsUserW failed: 5 (Access is
denied.)` ends with "the requested diff could not be inspected" and still exits
0. A second run of the same review, started from PowerShell
(`cmd /c "codex exec review ... < NUL > out.txt 2>&1"`), read the diff and gave
a verdict, though two of its commands were denied the same way — so the cause is
not established and the shell may be a coincidence. Read the final verdict and
count the `git diff` commands that succeeded; retry once before giving up. And codex's
sandbox could not spawn esbuild, so it could not run Vitest: a clean codex round
is a read of the diff plus `tsc` and eslint, never proof the tests pass.

**Not measured: the cloud container.** Its `OPENAI_API_KEY` may belong to the
same organization, in which case the login above succeeds and the review is then
refused with `codex_byok_restricted_by_api_credit_promo`. If that is what you
see, it is a real outage of the API-key route, not a stale belief: write the
round up as OWED with that error code.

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
for whichever second reviewer §2b names (Greptile, which reviews again since
2026-12-25; qodo was cancelled 2026-12-02). The reason is the one this section is built on: a second model does not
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

⚠️ **HISTORICAL — DO NOT ACT ON THIS PARAGRAPH. It described a qodo-forced
round and qodo is cancelled (2026-12-02), so nothing can trigger it. The cap is
10. Kept for the ruling's reasoning, not as a live permission.** The rule was:
a §2b-forced round may go up to 5 PAST the cap, no ask needed (Kevin,
2026-08-18), because §2b required a codex round on any code written to close a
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
comes back clean AND your own read of the diff agrees**, plus every finding of
a report from the second reviewer §2b names being absorbed or rejected in
writing. §2b names Greptile, which reviews again since 2026-12-25 with few
credits. Whether you WAIT for its report depends on the change: a change that
touches money, authorization, production data or scoring waits for the first
report; any other PR is never held for one. The qodo condition is gone with the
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

