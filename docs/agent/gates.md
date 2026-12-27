# The gate list — why the rule in AGENTS.md §2e reads as it does

Moved here **verbatim** from `CLAUDE.md` §2e on 2026-12-10 (lines 436-579 of `CLAUDE.md` at commit `0ac388d1`).
The rule itself is in [AGENTS.md](../../AGENTS.md) §2e, which every session loads. This file is the record
behind it: the measurements, the incidents and the rejected alternatives. Read it when a rule in
`AGENTS.md` is unclear, contested, or about to be changed. Where the two disagree, `AGENTS.md` wins,
and the disagreement is a defect to fix here.

A citation such as "`CLAUDE.md` §2e" in a test, script, skill or older document means `AGENTS.md` §2e
for the rule and this file for the detail.

---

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
npm run lint:ratchet                           # --max-warnings 893; exits 1 ABOVE THE CAP (see below)
```

🛑 **THE AUDIT GATE RUNS IN **THREE** TREES, AND A ROOT-ONLY RUN LOOKS CLEAN
WHILE CI IS RED.** `.github/workflows/security-scan.yml` runs
`scripts/auditGate.mjs` three times, each after its own `npm ci` — root,
`functions/`, and **`scripts/agent/`** (the Agent SDK loop runner). Reproduce it
the way CI does, not once from the root:

⚠️ **CI INSTALLS npm 11 FIRST, AND THE REASON IS MEASURED.** npm 10 — the
version bundled with node 22 — audits against an endpoint the registry has
RETIRED; it answers `400 Invalid package tree` and npm treats that as fatal, so
this REQUIRED check went red on every branch including `main` until
`security-scan.yml` pinned `npm install -g npm@11`. Check `npm --version`
before trusting a local run: a result from npm 10 is not the same experiment as
CI's.

⚠️ **The retry is CI's, not the script's.** `auditGate.mjs` runs `npm audit`
once; on a registry failure it prints `audit endpoint returned an error` and
exits non-zero. The three-attempt loop lives in `security-scan.yml`, which
retries ONLY on that string and fails outright on anything else — so a one-off
local failure is not the transient CI would have ridden out. To match CI, wrap
it:

```bash
for i in 1 2 3; do
  out=$(node scripts/auditGate.mjs 2>&1) && { echo "$out"; break; }
  echo "$out"; grep -q "audit endpoint returned an error" <<<"$out" || break
  echo "registry error (attempt $i/3) — retrying in 20s"; sleep 20
done
```

```bash
# Subshells, NOT bare `cd` — pasted sequentially, a bare `cd functions` leaves
# you there and the next `cd scripts/agent` resolves to functions/scripts/agent,
# fails, and SKIPS THE THIRD TREE while the transcript still looks like three
# runs. (codex caught this in the commit that added this very block.)
node scripts/auditGate.mjs                          # root
(cd functions     && node ../scripts/auditGate.mjs) # functions/
(cd scripts/agent && node ../auditGate.mjs)         # scripts/agent/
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
`overrides` entry in the manifest of **whichever tree reports it** — and there
are THREE: `package.json`, `functions/package.json` and
`scripts/agent/package.json`. All three already carry an `overrides` section, so
there is no new mechanism to introduce. Fixing only the first two is exactly how
#821 left a critical `cross-spawn` pinned in `scripts/agent` while the root
looked clean.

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

**The lint baseline is 893 warnings / 0 errors, and it is MACHINE-ENFORCED as
of 2026-09-19.** (Lowered from 1855 to 993 by the lint cleanup PR, 2026-11-30: the
deprecated `label-has-for` rule is off, test files may use `any`, and the
`_` prefix marks intentionally unused names. Lowered to 971 on 2026-12-20,
after other PRs had removed 22 more, and to 924 on 2026-12-25, when 14 unused
files were deleted, and to 893 on 2026-12-26, when unused variables, unused
eslint-disable comments and unused exports were removed.) Run `npm run lint:ratchet` — `eslint . --max-warnings 893` —
which is also what CI's `lint` job runs. Bare `npm run lint` is `eslint .`: it
exits 0 at any warning count, so it only ever gated *errors*.

This replaces the manual ritual that used to live here (commit, `git checkout
--detach origin/main`, re-run, compare, come back). Nobody ran it, and the proof
is that the number written here was **1881** while the measured count on
`37ac1aa` was **1855** — 26 low, drifting in the direction nobody checks. A
ratchet whose pawl is a human procedure is not a ratchet.

⚠️ **THE CAP IS A CEILING, NOT A ZERO-DELTA GATE.** `--max-warnings 893` exits
1 only ABOVE 893, so while the measured count sits below the cap the difference
is headroom: new warnings up to that many pass CI's required `lint` job. The
gate-list line above claimed "exits 1 on ANY new warning" until 2026-11-18,
which is the stronger promise the machine does not make (qodo's finding on
#699). Measured when the cap was last lowered (2026-12-26): **893**, i.e. no headroom: the cap now equals the floor.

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

