---
name: mmp-qodo-cycle
description: >
  🛑 CANCELLED 2026-12-02 — DO NOT LOAD THIS, ON A PR OR OTHERWISE. Kevin:
  "Qodo subscription cancelled. No longer active. I am testing greptile as a
  replacement." The subscription is GONE, so qodo can never report and every
  procedure in here waits for something that cannot arrive. This is not a
  pause like 2026-07-25 or 2026-08-19 — there is no restore coming. The live
  second-reviewer rule is CLAUDE.md §2b, which says whether any second
  reviewer is working today; the stopping rule is TWO conditions, NOT three. Kept only as the
  historical record of how the qodo loop worked, for whoever evaluates the
  next subscription reviewer. Loading it on a PR parks that PR at a gate
  nothing can satisfy, which is exactly what happened to #820 on 2026-12-02.
---

# mmp-qodo-cycle — absorb a qodo.ai PR review autonomously

> 🛑 **CANCELLED 2026-12-02. DO NOT RUN ANY OF THIS.** Kevin: *"Qodo
> subscription cancelled. No longer active. I am testing greptile
> (https://www.greptile.com/) as a replacement."*
>
> The subscription is gone. qodo cannot report, so arming its watcher
> means waiting forever, and a PR held for its verdict never becomes mergeable.
> **This is not a pause** like 2026-07-25 → 2026-07-30 or 2026-08-19 →
> 2026-09-01; both of those ended in a restore and this does not.
>
> **The live rule is `CLAUDE.md` §2b:** the stopping rule is TWO conditions —
> a clean codex round and your own read of the diff — plus the second
> reviewer §2b names, if it names one, having reported with every finding absorbed or rejected in
> writing. **Read §2b for who holds that seat today; this file does not say,
> because it went stale when it did** (it called Greptile "on trial" after
> Kevin paused it, 2026-12-16).
>
> **Why this file still exists:** as the record of how a subscription-reviewer
> loop was actually run here, for whoever evaluates the next one. The two parts
> worth reading first are the three-surface rule (a report is not absent until
> every surface is empty, and filter on `updated_at` because qodo edited its
> comment in place) and the calibration numbers below (defect findings 17/17
> valid, style findings 7/7 rejected).
>
> ⚠️ **It was left saying LIVE for a day after the cancellation**, and its
> `description` — the text a session reads when deciding what to load — still
> said "Load on EVERY PR". Found by a codex round on the CLAUDE.md rewrite that
> cancelled it, which had itself missed this file twice.

## The procedure — REMOVED 2026-12-09, kept in git history only

This file used to carry the whole qodo loop under the banner above: the
three-surface watcher script, the draft → ready re-review toggle, the
per-finding validity pass, the gate re-run and the notify step. The banner said
not to run any of it and the body still told a session how to run it, command
by command. A reader who skipped the banner, or a tool that read only the body,
got live instructions to arm a watcher and treat qodo as a merge gate. That
contradiction is the same one `CLAUDE.md` §2b was cleaned of on 2026-12-03, and
it was raised against this file by the Aikido scan on #830.

So the body is deleted, not marked dormant. Nothing in this file is a
procedure any more. To read the old text:

```
git log -p -- .claude/skills/mmp-qodo-cycle/SKILL.md
```

## What is still worth knowing (history, not instructions)

- **Calibration.** qodo's defect findings were 17/17 valid on this repo and its
  style findings 7/7 rejected as miscalibrated to a camelCase TypeScript
  codebase. Across #156–#159 severity fell every round (production bug, then
  invariant holes, then ordering, then response shape), so the tail of a review
  was worth rejecting with reasons rather than chasing.
- **A report was not absent until every surface was empty.** qodo spread one
  report across issue comments, inline PR comments and the reviews endpoint,
  and it edited its review comment in place, so `created_at` never moved.
- **Quiet was not a verdict.** Its summary landed up to 16.5 minutes before its
  findings (measured on #432), so a stable count of zero after the summary was
  the gap between two posts, not a clean review.
- **Silence read as success was the repeated defect.** A failed API call, an
  empty timestamp and a billing notice were each counted as a clean report at
  some point. Any future reviewer loop has to fail closed on all three.

The live review rule is `CLAUDE.md` §2b and §2c. Use those, not this file.
