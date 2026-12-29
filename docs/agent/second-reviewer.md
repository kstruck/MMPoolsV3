# The second reviewer — why the rule in AGENTS.md §2b reads as it does

Moved here **verbatim** from `CLAUDE.md` §2b on 2026-12-10 (lines 29-168 of `CLAUDE.md` at commit `0ac388d1`).
The rule itself is in [AGENTS.md](../../AGENTS.md) §2b, which every session loads. This file is the record
behind it: the measurements, the incidents and the rejected alternatives. Read it when a rule in
`AGENTS.md` is unclear, contested, or about to be changed. Where the two disagree, `AGENTS.md` wins,
and the disagreement is a defect to fix here.

A citation such as "`CLAUDE.md` §2b" in a test, script, skill or older document means `AGENTS.md` §2b
for the rule and this file for the detail.

---

## 2b. The second reviewer — qodo is CANCELLED; Greptile REVIEWS AGAIN, few credits (Kevin, 2026-12-25)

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

### Greptile reviews again — few credits (Kevin, 2026-12-25)

Kevin, 2026-12-25: the credits on the free account renewed for the next month.
He wants them spent on larger work only, if there is a way; if there is not,
that is fine.

What is measured:

- `Greptile Security` and `Greptile Review` both returned `success` on #930
  (2026-12-25), #936, #938 and #941 (2026-12-27).
- On #930 it posted one finding, P2: the new tests proved the grace filter but
  never called `checkPaymentReminders`. The finding was right. Six tests that
  drive the sender went in as `d32ac7d3`, and Greptile approved that head at
  2026-12-25T18:27:30Z.
- No way to keep it off a small PR is known. It reviews every non-draft PR,
  and a draft only moves the review to the moment the PR is marked ready. What
  a session controls is the re-review: a draft toggle asks for a second run.

So the rule in `AGENTS.md` §2b is:

- A report that is on the PR is part of the gate: absorb or reject each
  finding with written evidence, reply in its thread, resolve the thread.
- Never hold a small PR for it, and never toggle draft on one to get a second
  review. Trigger a re-review only on a change that touches money,
  authorization, production data or scoring, or when Kevin asks. That scope is
  a session's reading of "larger work", not Kevin's words.
- A change that touches one of those four waits for Greptile's FIRST report:
  both checks completed on the current head, or the completed pause signal
  below. Codex raised this on the change that wrote this section: the report
  is normally absent for the first minutes after a PR is marked ready, so
  "did not report" was a way to merge a high-risk change before the reviewer
  ran. Waiting for a first report spends no extra credit; only a re-review
  does.
- The PR body says what Greptile reported and how each finding was closed, or
  "No second reviewer: Greptile did not report."
- When `Greptile Security` has COMPLETED as `neutral` or `skipping`, the
  credits are gone and the pause below applies again at once. An absent or
  `pending` check is not that signal (codex on this change): `Greptile Review`
  is absent on a draft and for the first minutes after a PR is marked ready,
  so reading "absent" as "paused" lets a session merge before a live report
  lands. On #930 the security report came inside a few minutes of the PR
  opening, and the review finding a few minutes after it.

### The pause, 2026-12-03 to 2026-12-25 — the rule that returns when the credits run out

Kevin, 2026-12-16, after PR #888's body and the chat both told him to wait for
a Greptile report: *"Greptile is paused - no credits, I have told you this
multiple times. I merged 888."*

What is measured:

- Its credits ran out on 2026-12-03 (the `neutral` check below). Since then
  `Greptile Security` has returned `neutral` or `skipping` and `Greptile
  Review` has not appeared: on #856 (still open), on the five PRs merged
  2026-12-13, and on #888 (`Greptile Security  skipping`, 2026-12-16).
- Kevin merged the five and #888 without it.

So the seat is **empty**, and this is the same failure the qodo text above
records: a gate with no reviewer behind it cannot be satisfied, and a PR parked
at it waits for nothing. The rule in `AGENTS.md` §2b now says so in the first
lines a session reads:

- Do not wait for Greptile, toggle draft to trigger it, list it as pending, or
  tell Kevin to hold a merge for it.
- The merge gate is CI green, a clean codex round and your own read (§2c).
- The PR body carries one line: "No second reviewer: Greptile is paused (no
  credits)."

It ended on 2026-12-25, when Kevin said the credits had renewed (see above).
The three lines above are the rule again on the day the checks go back to
`neutral` or `skipping`.

### The stopping rule is TWO conditions; a second reviewer is added when one works

Stop when **a codex round comes back clean AND your own read of the diff agrees**
(§2c). When a second reviewer is working, every finding of a report that is on
the PR must also be **absorbed or rejected with written evidence**; a change
that touches money, authorization, production data or scoring waits for that
report, and no other PR is held for it. Greptile filled that
seat from 2026-12-02 until its credits ran out on 2026-12-03, and fills it again
since 2026-12-25 (see above). Never report a second review as done when none ran.

### Greptile — its measured limits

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

# Windows box / anywhere with full gh:
gh pr ready <N> --undo
gh pr ready <N>

# Claude Code on the web: gh porcelain and GraphQL are refused there, and the
# draft routes are served under a ccr/ shim instead. These are NOT GitHub REST
# endpoints — `pulls/<N>/convert_to_draft` without the prefix 404s, and so does
# the hyphenated public spelling. Verified working on #820 and #821, 2026-12-02/03.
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

### The qodo procedure — REMOVED 2026-12-03, kept in git history only

The three-surface watcher, the re-review toggle, the absorption loop and the
`gh api --paginate` warnings that used to live here were **deleted** rather than
marked dormant. They described how to wait for a reviewer that no longer exists,
and leaving them under a cancelled-reviewer heading is how a session ends up
arming a watcher for a gate it can never pass — which is precisely what happened
to #820 on 2026-12-02 (found by a codex round on this very rewrite: the heading
said "do not open `mmp-qodo-cycle`" while the section below still said to arm
it).

`git log -p -- CLAUDE.md` has the full text if another subscription reviewer is
ever adopted. Two parts of it generalize and are worth re-reading first:

- **A report is not absent until every surface is empty.** qodo spread one
  report across issue comments, inline PR comments and the reviews endpoint, and
  it UPDATED its comment in place, so `created_at` never moved. Any future
  reviewer gets checked on all three surfaces, filtered on `updated_at`, and
  **paged until a page comes back empty** — not a single `page=1`, which is its
  own way of missing a finding on a busy PR:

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

  Use the loop rather than `--paginate`: in Claude Code on the web `--paginate`
  can stop silently after the first page, which is the worse failure because it
  looks like a complete answer. Greptile in §2b is checked the same way.
- **Nothing on a PR page is evidence by itself.** The qodo era's lesson was that
  an empty surface means "has not reported", never "clean". Greptile added the
  mirror image: an `APPROVED` badge can sit on top of a credit-paused run that
  never looked at the code. Read the check runs.


