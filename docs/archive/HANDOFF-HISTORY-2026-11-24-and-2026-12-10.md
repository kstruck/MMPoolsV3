# HANDOFF history — 2026-11-24 and 2026-12-10 boxes (archived 2026-12-21)

Moved here from the top-level `HANDOFF.md` on 2026-12-21 (lines 299–331 and 472–500 of
`HANDOFF.md` at commit `58ad2cf`) so the live handoff stays short enough to read at every
session start. Newest box first, as in the original. Text unchanged except one link, made
relative to this folder so it still resolves. The older history is in
[HANDOFF-HISTORY-2026-08-27-to-2026-10-10.md](HANDOFF-HISTORY-2026-08-27-to-2026-10-10.md).

**Nothing here is current state.** The open items these boxes held are carried in the
2026-12-21 📌 box in `HANDOFF.md`. Loop 2's "no scheduled run had happened" is superseded:
scheduled runs on 2026-12-18, 12-19 and 12-20 all ended `success` (read from GitHub
2026-12-21).

> ## 🟢 2026-12-10 — **AGENT DOCS RESTRUCTURED: `AGENTS.md` IS THE ENTRY FILE, `CLAUDE.md` POINTS AT IT. NO CODE, NO DEPLOY, NO PROD DATA TOUCHED.**
>
> - **`AGENTS.md`** now holds the routing and the hard rules, with the same
>   section numbers `CLAUDE.md` had, so "CLAUDE.md §2c" still resolves.
>   `CLAUDE.md` is one line, `@AGENTS.md`. Codex reads `AGENTS.md` by name, so
>   the required reviewer now gets the repo's rules.
> - **`docs/agent/`** holds the reasoning that used to sit in `CLAUDE.md`
>   §2b, §2c, §2e and §3, moved verbatim: `second-reviewer.md`,
>   `codex-review.md`, `gates.md`, `deploy.md`.
> - **This file was cut.** The boxes from 2026-08-27 through 2026-10-10 are in
>   [docs/archive/HANDOFF-HISTORY-2026-08-27-to-2026-10-10.md](HANDOFF-HISTORY-2026-08-27-to-2026-10-10.md),
>   text unchanged. Every pull request those boxes name is merged (read from
>   GitHub, 2026-12-10).
> - **The 2026-08-26 box stays at the bottom of the boxes, out of date order.**
>   It carries the one tagged deploy claim that
>   `tests/docs-state-invariants.test.ts` requires this file to hold and to
>   agree with `docs/runbooks/PICKUP-PRESEASON-PILOT.md`. That tagged SHA has
>   not been updated since 2026-08-26; later boxes record later deploys. This
>   PR does not change it.
> - **Two follow-ups in the archived boxes have no later record, and were not
>   checked against production.** Neither is known to be owed; neither is
>   known to be done.
>   1. The 2026-09-10 "New User" box called for
>      `npx firebase deploy --only functions,firestore:indexes`. The
>      2026-11-17 deploy below names functions, `www` and rules; it does not
>      name indexes.
>   2. The 2026-09-10 #687 box called for the **Backfill Confidence Lock
>      Mode** operation and for "Donkeys 2026" to be set to Per-Game. No box
>      records either.
> - **Not confirmed:** whether anything outside this repo (the global
>   `~/.claude/CLAUDE.md` on the Windows box, auto-memory, scheduled prompts)
>   quotes `CLAUDE.md` text or `HANDOFF.md` line numbers. Kevin is to check on
>   that box.

> ## 🟡 2026-11-24 — **LOOP 2 (STALE-PR PRUNER) IS BUILT AND APPROVED. IT IS NOT RUNNING YET.**
>
> `scripts/agent/run-loop.mjs` runs it through the Claude Agent SDK on a
> nightly GitHub Actions timer (`.github/workflows/loop-pr-pruner.yml`), paid by
> the Claude plan's API credit. The charter is `docs/plans/PLAN-LOOPS.md`.
>
> **It does nothing until Kevin does two things:** add the repository secret
> `MMP_AGENT_API_KEY`, and set the repository variable `MMP_LOOP_PR_PRUNER` to
> `on`. Before the first scheduled run: one manual dry run, with a read of the
> Console billing page before and after. That a run inside GitHub Actions
> spends the promotional credit is **not yet measured**.
>
> Rows of GitHub Actions runs, scheduled and manual, are comments on
> kstruck/MMPoolsV3#806, not lines in `LOOP-LOG.tsv`. The older box that says "loops 2–5 stay parked" (2026-09-19, now in the archive) is
> superseded for loop 2 only; loops 3–5 are still parked. Loop 1 is ACTIVE and
> has logged no run.
>
> **2026-11-25:** loop 2 is switched on. Each part of that was read from
> GitHub on that day, not assumed: the secret `MMP_AGENT_API_KEY` exists (Kevin's
> `gh secret list` output, pasted in chat); the variable `MMP_LOOP_PR_PRUNER`
> is `on` (`gh variable list`, set 05:05 UTC); one manual dry run finished
> `success` with a `CLEAN` row (run `45550884517`, row on #806). **No scheduled
> run had happened when this was written**, so "it runs every night" is still
> unproven. Re-measure with
> `gh run list --workflow loop-pr-pruner.yml --repo kstruck/MMPoolsV3 --event schedule --limit 3`.
> Loop 1 can now run through the runner, by hand, on the Windows box:
> `node scripts/agent/run-loop.mjs audit-sweep --mode offline` reads the last 30
> days of `admin_audit` read-only and needs no API key. **It has not been run
> against production**: the session that built it had no credential.
