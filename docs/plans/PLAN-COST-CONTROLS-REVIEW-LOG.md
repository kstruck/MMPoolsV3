# Plan Review Log: Cost Controls (PLAN-COST-CONTROLS.md)

_Adversarial cross-model review per CLAUDE.md §2c. PLAN_FILE=PLAN-COST-CONTROLS.md.
MAX_ROUNDS=10 flat (qodo DORMANT per §2b — stopping rule is TWO conditions: a
clean codex round AND Claude's own read of the diff). Run 2026-08-22 from the
cloud environment AFTER Kevin's network fix (api.openai.com allowed,
`OPENAI_API_KEY` set) — this closes the "§2c review NOT run" flag the PR carried
from the pre-fix session. Reviewer: `codex exec`, codex-cli 0.149.0. The
environment's API project does not carry codex's default model; rounds ran
pinned to the codex-family model the key exposes (`gpt-5.3-codex`)._

## Round 1 — codex (`codex exec review --base origin/main`)

VERDICT: CLEAN — "The diff only adds documentation and planning content
(CLAUDE.md and a new PLAN-COST-CONTROLS.md) without changing executable code
paths, so there are no introduced runtime bugs to flag."

### Claude's response

Recorded but NOT treated as the review. The stock review prompt targets
introduced runtime bugs, and a docs-only diff trivially has none — a clean
verdict that never engaged the plan's content is vacuous for a plan-gated
artifact. §2c's own warning ("do not treat a clean round 1 as the review")
applies squarely. Round 2 re-ran codex with an explicit adversarial
plan-review brief; independently, Claude verified every file:line claim in the
plan against the repo (all held — see the round 2 response for the one
discrepancy Claude found in parallel with codex).

## Round 2 — codex (adversarial plan-content brief: verify claims against code, hunt contradictions/sequencing/arithmetic)

VERDICT: REVISE. 7 findings, all accepted (final arbiter: Claude; #7 accepted
narrowly). Summary:

1. (Critical) Phase 0.5.3's kill-switch mechanism contradicts D4's exemptions:
   the D4-exempt security-alert SMS (`userManagement.ts:174`) and `testSmsHttp`
   (`:219`) flow through the SAME `sendCourierSMS` (`smsService.ts:36`) as the
   member sends the switch must block — a bare check at the top of the function
   cannot scope to "member-facing sends" as 0.5.3 claimed. (Claude's own
   self-review found this same defect independently before round 2 ran.)
2. (High) Phase 2's quota placement leaves a bypass window: 7.5 deliberately
   keeps direct `ai_requests` creates allowed until the client cutover is
   verified, so quotas enforced only in the Phase 2.1 callable would be
   bypassed by every legacy direct write (`AICommissioner.tsx:59,80` against
   `firestore.rules:500`) during that window.
3. (High) Phase 7.2's sweep definition ("no direct `generateAIResponse` /
   `sendCourierSMS` callers outside the wrappers") cannot prove
   centralization: `sendOpsSMS` already fetches `api.courier.com/send`
   directly (`opsAlertDispatcher.ts:126`), which a name-only sweep misses.
4. (Medium) Inventory claim wrong: Sentry is not client-side only — backend
   `functions/src/lib/sentryServer.ts` exists (monetization-alert mirror,
   invoked from `stripe.ts`), dormant until a `SENTRY_DSN` is configured.
5. (Medium) Email inventory incomplete: `sendEmail` (defined `reminders.ts:34`)
   is called from 19 functions files, and `opsAlertDispatcher.ts` enqueues to
   `mail` directly — the plan implied a reminders-only path.
6. (Medium) Phase 3.5(b)'s refusal shape ("headline … with no other content")
   is unproducible: the enforced schema (`gemini.ts:28`) REQUIRES
   `summaryBullets`, `explanationSteps` and `confidence`.
7. (Low) Phase 0.3's arithmetic is a single loose band, and the plan never
   states precedence between the global $50 and per-pool $5 breakers.

### Claude's response

All 7 verified against the code before absorbing (each cite re-read; #4's
`sentryServer.ts` and #5's 19-file count confirmed by grep). Plan amended:

1. **Accepted.** 0.5.3 rewritten: `sendCourierSMS` gains a required
   `audience: 'member' | 'security' | 'test'` parameter; the kill-switch blocks
   `'member'` only; per-caller assignments enumerated; `sendOpsSMS` untouched.
2. **Accepted.** 2.2 amended: the quota transaction lives in `onAIRequest`
   before the Gemini call (over-quota ⇒ `status: 'RATE_LIMITED'`, no provider
   call); the callable pre-check is UX only.
3. **Accepted.** 7.2 widened to endpoint/SDK-class sweeps
   (`generativelanguage.googleapis.com`, `GoogleGenAI`, `api.courier.com`)
   against an explicit allowlist (wrapper modules + D4-exempt
   `opsAlertDispatcher.ts`). PLAN-COST-CONTROLS-SWEEPS.md Sweeps 1–2 already
   run at endpoint level and confirm the inventory.
4. **Accepted.** Inventory Sentry row corrected (backend module named,
   DSN-gated dormant), marked as a round-2 correction in the plan text.
5. **Accepted.** Inventory email row corrected (19 caller files + the ops
   dispatcher's direct enqueue); full writer enumeration stays Phase 1 work —
   email remains inventory-only this phase.
6. **Accepted.** 3.5(b) refusal shape corrected to schema-valid (fixed
   headline, empty arrays, `confidence: 0`), pinned by a Phase 7.1 unit test.
7. **Accepted narrowly.** 0.3 gains an explicit cap-precedence paragraph
   (independent breakers, each disables its own scope) and commits Phase 0.2
   to a low/base/high cost table before quota numbers are final. The exact
   table itself is NOT written now — it depends on Phase 0.2's verified
   prices, and inventing numbers ahead of them is the failure mode the plan's
   own "prices are Phase 0.2-verify targets, not gospel" line guards against.

Claude's parallel self-review additionally verified (no plan change needed):
the 0.5.1 "no extra read billed" claim (`isPoolParticipant()` at
`firestore.rules:411` gets the same pool doc the entitlement check reads;
Firestore dedupes same-doc `get()`s), and the absence of entitlement checks in
both `onWinnerUpdate` (`:19-116`) and `onAIRequest` (`:119-370`) — the plan's
central defect claims hold.

## Round 3 — codex (re-review of the amended plan; brief: confirm each round-2 fix landed, hunt new defects in the new text)

VERDICT: REVISE. Confirmed all 7 round-2 fixes landed as amended ("Everything
else from the 7 accepted round-2 items checks out"). 2 new findings, both
accepted — both in text written during round 2, which is exactly the
"new code written to close a finding" class §2c prices a round for:

1. (High) The amended 0.5.1 weakens identity binding if implemented literally:
   it named `isPoolParticipant()` + the entitlement get but did not restate the
   EXISTING `request.resource.data.userId == request.auth.uid` condition
   (`firestore.rules:500-501`) — "tighten" could be read as "replace",
   and dropping it would let a participant forge `userId` (attribution
   poisoning; per-user quota framing once Phase 2 lands).
2. (Low) The round-2 email correction over-counted: "19 functions files" call
   `sendEmail`; the real invocation count is 17 — two of the 19
   (`emailPrefs.ts:10`, `opsAlertDispatcher.ts:92`) mention it in comments only.

### Claude's response

Both verified against the code, then absorbed:

1. **Accepted.** 0.5.1 rewritten to enumerate ALL FOUR conditions explicitly —
   `request.auth != null`, `userId == request.auth.uid` (retained, with the
   forgery rationale in the plan text), `isPoolParticipant()`, entitlement
   `== true` — with "tighten must not read as replace" named in place.
2. **Accepted.** Verified by re-grep (17 files with real invocations;
   `emailPrefs.ts` and `opsAlertDispatcher.ts` are comment-only, exactly as
   codex said). Plan corrected to 17. A lesson recorded: the 19 came from
   `grep -l "sendEmail("`, which counts mentions, not calls.

## Round 4 — codex (re-review of the two round-3 amendments)

VERDICT: APPROVED. Verification notes confirmed both amendments against the
code: the 0.5.1 wording is "explicitly additive, not replacing" and matches
`firestore.rules:497-503` / `:411` reality; the 17-file email count is accurate
(the two extras are comment-only); the ops dispatcher's direct `mail` enqueue
confirmed at `opsAlertDispatcher.ts:96`. No new findings.

### Claude's response

Nothing to absorb. Own read of the final diff (plan + log + sweeps) agrees:
every amendment traces to a logged finding, every factual claim in the plan now
carries a cite that was re-read this session, and the sweeps confirm the
inventories at endpoint level.

## Resolution — CONVERGED (clean final round, not a cap stop)

4 rounds, 9 findings total (1 Critical / 3 High / 3 Medium / 2 Low), 9 accepted
(#7 of round 2 narrowly — precedence paragraph now, exact cost table deferred to
Phase 0.2's verified prices), 0 rejected. Finding count fell 7 → 2 → 0 and
severity fell with it (the Critical came in round 2; round 3's two findings were
both in round-2's own amendments; round 4 was clean). Stopping rule per
CLAUDE.md §2c while §2b is DORMANT — TWO conditions, both met: round 4 came
back clean AND Claude's own read of the final diff agrees. No findings are
carried open. qodo was not waited for (DORMANT, Kevin 2026-08-19).

Round accounting: 4 of the 10-round cap spent. Round 1 (the stock
`codex exec review --base origin/main`) is counted even though its clean verdict
was vacuous for a docs-only diff — it was a paid run. Rounds 2–4 were
adversarial plan-content briefs, which is the shape this repo's plan gates
actually need.

---

# Phase 0.5 — implementation review (PR #516)

_Separate cycle from the plan review above: that one reviewed the PLAN, this one
reviews the CODE that implements Phase 0.5. Same reviewer and same rules
(CLAUDE.md §2c, qodo DORMANT, cap 10). Run 2026-08-22, `codex exec`,
`-m gpt-5.3-codex`._

## Round 1 — `codex exec review --base origin/main`

VERDICT: CLEAN — "tightens Firestore access controls, adds corresponding rules
tests, and propagates a new explicit SMS channel parameter consistently across
call sites without introducing obvious logic regressions."

### Claude's response

Recorded, not treated as the review — same reasoning as the plan cycle's round 1.
Rounds 2+ used adversarial briefs naming this diff's actual risk areas (a zod
transform on a money path, the rules `get()` budget, the collection-group index,
the audience split).

## Round 2 — adversarial: money paths, rules budget, index, audience coverage

VERDICT: REVISE. 1 finding (Medium), accepted.

1. (Medium) The schema transform stops SMS being SOLD going forward, but
   `finalizePoolPayment` trusts the PERSISTED session snapshot rather than
   re-parsing (`stripe.ts:725-732`, `:782`). A checkout session created before
   the deploy could still stamp `billing.featuresUnlocked.smsNotifications`.

Codex also verified clean: every buy path parses through the shared schemas; the
transform creates no type hole; no wrongful revocation for already-paid pools;
the rules change is budget-safe (`isSuperAdmin` is claim-based, total document
accesses well under 10); the collection-group query and its field override
match; every `sendCourierSMS` call site passes an audience.

### Claude's response

**Accepted, with half its proposed fix rejected.** The clamp now runs in the
webhook too, reading the SAME `UNSELLABLE_ADDON_KEYS` the transform uses so the
two cannot drift, and it writes an `UNSELLABLE_ADDON_SOLD` monetization alert —
clamping silently would leave a customer charged for SMS and not granted it,
with no record to refund from.

**Rejected:** filtering `snapshot.addons`. That array is the record of what was
PAID FOR and feeds `assertPaidCeilingForUpdate`; stripping it would make a
customer who already paid pay again if SMS returns, and it grants nothing today
because no client path can write `featuresUnlocked`.

## Round 3 — re-review of the round-2 fix

VERDICT: REVISE. 3 findings, all accepted. **Two were defects in round 2's own
fix** — the pattern §2c prices a round for.

1. (Medium) The alert `txn.set` sat ABOVE a coupon `txn.get` in the same
   transaction. Firestore requires all reads before all writes, so any checkout
   using BOTH a coupon and an unsellable add-on would have thrown the
   transaction and retried forever.
2. (Low) `clampUnsellableAddons` echoed its generic `T`, so the compiler could
   keep believing a clamped field was still literal `true`.
3. (Low) The new webhook tests were string-presence assertions that would pass
   with the executable code deleted.

### Claude's response

All three accepted. The clamp decision became a pure function
(`unsellableClampOutcome`) computed in place; only the alert write moved below
every read. The helper returns a widened boolean-valued mapped type. The tests
became behavioural, including the ordinary purchase that must NOT alert.

⚠️ **The ordering guard I wrote for finding 1 was itself vacuous.** Its first
version searched the whole file, matched a coupon read belonging to a DIFFERENT
function, and passed with the bug reintroduced. Caught by reverting the fix and
watching the test stay green. Now scoped to the `finalizePoolPayment` body,
asserting against the LAST transaction read, and it fails if its own markers go
stale.

## Round 4 — re-review of the round-3 fix

VERDICT: REVISE. 2 findings, both accepted.

1. (Medium) `checkAiVolume` delegated to `timed()`, which turns any throw into
   `ok: false` — while carrying a comment promising it would never do that. The
   Overview card ANDs every check (`SuperAdminBentoDashboard.tsx:164`), so a
   missing index would print "Degradation detected" over a healthy platform.
2. (Low) The ordering guard matched only `txn.get(`, which `txn.getAll(` does
   not contain.

### Claude's response

Both accepted. The probe catches its own errors, stays `ok: true`, and reports
`AI volume unavailable: <reason>` — never a `0`, which would read as "no AI
spend" exactly when the thing watching spend is broken. It is exported so it can
be tested by BEHAVIOUR rather than by string-matching (the round-3 lesson applied
unprompted). The guard now matches every read form.

## Round 5 — re-review of the round-4 fix

VERDICT: REVISE. 3 findings, 2 accepted, 1 rejected.

1. (Medium) `sendCourierSMS` consults the switch on every send and the reminder
   passes call it once per RECIPIENT — one `system/config` read per member per
   run, i.e. spending Firestore reads to check a cost-control switch.
2. (Low) The AI-volume test pinned the query's field and operator but not the
   24h window.
3. (Low) The ordering guard cannot see `txn['get'](…)`, an aliased handle, or a
   read inside a helper.

### Claude's response

**1 and 2 accepted.** 60s process-level TTL cache, with the staleness tradeoff
stated in the code and failures deliberately NOT cached. The window is now
asserted within a second of `now - 24h`.

**3 REJECTED, with reasoning recorded at the assertion itself.** Closing it means
an AST pass or an emulator test that deliberately mis-orders a read, and neither
is worth its weight against a tripwire: the regression that actually happened was
an ordinary `txn.get(` added below a write, which this catches. The limitation is
now named in the test rather than left implied.

## Round 6 — re-review of the round-5 fix

VERDICT: REVISE. 1 finding (Medium), accepted.

1. (Medium) Overlapping cache misses each issued their own read, and the last to
   finish installed its value — which can put an older config over a newer one
   and push real staleness past the 60s the module advertises.

### Claude's response

Accepted. `loadCostControls` now single-flights; the cache entry is stamped at
COMPLETION so a slow read cannot install an already-old entry; the `finally`
clearing `inflight` has its own test (a parked rejected promise would make every
later caller reuse the failure).

## Round 7 — re-review of the round-6 fix

VERDICT: **APPROVED.** "I don't see a new material issue worth a seventh paid
round." Confirmed: `inflight` is never left dangling, settled promises are not
reused, fail-closed holds on every read-error path, waiters on a rejected shared
promise receive the resolved `null` rather than an uncaught rejection, and
stamping at completion introduces no new staleness mode. Fresh-eyes sweep of the
whole diff found no new authorization holes.

One caveat raised and agreed as test-seam behaviour, not a production defect: a
read already in flight when `__resetCostControlsCache()` is called still writes
the cache when it settles. Nothing in production calls the reset; the limitation
is now named in its doc comment.

## Resolution — CONVERGED (clean final round)

7 rounds, 10 findings (5 Medium / 5 Low — no Critical), **9 accepted, 1 rejected
with written reasoning**, plus one half-rejection (round 2's proposal to filter
the paid-addons record). Severity never rose above Medium and the count fell
1 → 3 → 2 → 3 → 1 → 0. Stopping rule per §2c while §2b is DORMANT: round 7 came
back clean AND Claude's own read of the diff agrees. No findings carried open.

**Three of the ten findings were defects in code written to close an earlier
finding**, and one was a GUARD THAT DID NOT GUARD — the exact failure §2c
documents. Every guard in this PR was therefore checked by reverting the thing it
protects and confirming the test goes red: the rules tighten (3 assertions fail),
the audience assignments, the transaction ordering, the health probe, the 24h
window, and single-flight.

---

# Cycle 3 — Phase 1 (usage attribution)

_Third review cycle on this plan: cycle 1 reviewed the plan document, cycle 2
reviewed the Phase 0.5 implementation, this one reviews Phase 1. Run 2026-08-23,
`codex exec`, codex-cli 0.149.0, model `gpt-5.3-codex` (the API project does not
carry codex's default model). MAX_ROUNDS=10 flat; qodo DORMANT per §2b, so the
stopping rule is TWO conditions — a clean codex round AND my own read agreeing._

## Round 1 — `codex exec review --base origin/main`

VERDICT: CLEAN. "I reviewed the diff against the specified merge base and did
not find discrete, actionable defects introduced by this patch."

### Claude's response

Recorded, not treated as the review — §2c: "round 1 finds defects in the code,
and rounds 2+ find defects in the fixes… do not treat a clean round 1 as the
review." Self-review of the same diff immediately found TWO defects the stock
prompt missed, both in code written this cycle:

1. **Double-count.** `generateAIResponse` parses the model's JSON *inside* the
   same `try` as the API call, and a malformed response throws
   `Failed to parse AI JSON` into the outer catch — the catch that records
   provider failures. One billed call therefore recorded BOTH a `success` (with
   tokens and cost) and an `error`, inflating `calls` in the rollup and dragging
   per-call cost averages low. Fixed with a `providerCallRecorded` flag: a parse
   failure on our side does not change whether the provider billed us.
2. **Silent misconfiguration.** `if (!apiKey) throw` sits OUTSIDE that try, so a
   missing Gemini key threw with zero telemetry — indistinguishable in the
   rollup from "nobody used the feature", while the equivalent missing-Courier-
   token path already recorded `skipped`. Now records `skipped` /
   `not_configured`.

Both pinned by `geminiUsageAccounting.test.ts`, and both revert-checked.

## Round 2 — adversarial: write amplification, telemetry latency, accounting holes, guard quality

VERDICT: REVISE. 6 findings (1 High, 2 Medium, 3 Low). All 6 verified against
the code, all 6 accepted.

1. (High) Member SMS carried no pool context, so every pool's SMS collapsed into
   ONE daily aggregate doc (`…__sms.member____none__`) — losing per-pool spend
   attribution AND creating 1-write/sec contention on a single document during a
   reminder blast.
2. (Medium) `sendOpsSMS` reaches `api.courier.com` directly and recorded
   nothing, so the Phase 1 exit gate ("every external paid call produces an
   attributable usage event") was **false as written**, and Courier invoice
   reconciliation would be incomplete.
3. (Medium) The raw event and its daily aggregate were two separate awaits: the
   event could land while the increment failed, leaving the rollup reading LOW
   while calls were billed — and that rollup is what the Phase 2.3 breaker and
   the Phase 6 cost card read.
4. (Low) `normalized.startsWith(key)` has no delimiter boundary, so a
   non-delimited id like `gemini-2.0-flashlite` would price as
   `gemini-2.0-flash` — a WRONG number rather than the honest null this module
   exists to return.
5. (Low) The structural guards were loose: the SMS guard sliced from the
   function declaration to end-of-file, and the AI guard accepted `feature:`
   appearing anywhere in the argument list.
6. (Low) The 90-day `expiresAt` is inert without a Firestore TTL policy, which
   no deploy command creates and nothing in the repo can assert.

### Claude's response

All accepted; #5 accepted in part, with the AST half declined and reasoned.

1. **Accepted.** `sendCourierSMS` takes a required 4th `context` parameter;
   `reminders.ts:291,757` pass `{ poolId: pool.id }`, `userManagement.ts:174`
   passes `{ userId: uid }`, `:219` passes `{}`. Required rather than defaulted
   for the same reason as the `audience` parameter: a default makes a new call
   site silently un-attributed.
2. **Accepted.** `sendOpsSMS` instrumented on all four return paths as
   `sms.ops`, with its own brace-bounded coverage guard. D4 exempts ops paging
   from the KILL-SWITCH; it does not exempt it from costing money.
3. **Accepted.** Both writes now commit in one `db.batch()`. Tests assert a
   failed commit writes NEITHER document.
4. **Accepted.** Boundary-safe (`key + "-"`), with regression tests for a
   lookalike id.
5. **Accepted in part.** The scoping half is a real defect and is fixed:
   `extractFunctionBody()` brace-bounds both SMS guards, and `splitTopLevelArgs()`
   makes the AI guard check the THIRD POSITIONAL argument. A correctness
   experiment confirmed the change is not cosmetic — with a neighbouring
   function appended below `sendCourierSMS`, the old slice-to-EOF guard reported
   `6 outcome returns but only 5 usage events`, and the brace-bounded one is
   unaffected. **The AST proposal is REJECTED**, on the same reasoning this repo
   used to reject the equivalent request on #516's transaction-ordering guard:
   the primary enforcement is the TYPE SYSTEM — `usageContext` is a required
   parameter, so an omitted context is a compile error and CI typechecks — and
   these tests are a tripwire for the day someone makes it optional, not the
   enforcement itself. An AST pass is not worth its weight against a
   compiler-enforced invariant. Recorded at the assertion rather than left
   implied.
6. **Accepted.** Recorded in `PLAN-COST-CONTROLS.md` as a required manual step
   with the exact `gcloud firestore fields ttls update` command, and the
   90-day retention line marked **aspirational until it runs**. The
   automated-check half is not actionable from this repo: TTL is GCP-level
   configuration and appears in no file CI can read.

Two existing fixtures also needed updating — not product defects: `costControls`'
call-site regexes assumed the audience was the final argument, and the
`usageEvents` mock had to model a batch.

## Round 3 — re-review of all six fixes, plus a hunt in the new code

VERDICT: **APPROVED.** Confirmed each of the six fixes closes its finding, with
file:line evidence for every one. No new findings. It also independently
confirmed two properties I had checked myself: the batch rewrite preserves
`merge: true` and the never-throws contract, and the ops-SMS attribution
introduces no reentrancy loop (`recordUsageEvent` swallows its own failures and
never dispatches an ops alert, so `sendOpsSMS → recordUsageEvent → fail` cannot
recurse).

### Claude's response

Nothing to absorb.

## Resolution — CONVERGED (clean final round), with ONE residual risk named

3 rounds, **8 findings** (1 High, 2 Medium, 3 Low from codex; 2 more from
self-review that codex's clean round 1 missed), 7 accepted outright, 1 accepted
in part with the rejected half reasoned above. Round 3 came back APPROVED and my
own read of the diff agrees — the two conditions §2c requires while §2b is
dormant. 3 of the 10-round cap spent.

⚠️ **NAMED RESIDUAL RISK — per-pool aggregate contention under a large blast.**
Round 2's finding 1 fixed the *global* collapse; it did not eliminate
contention, it scoped it. A reminder blast to one large pool still increments a
single document (`{day}__courier__sms.member__{poolId}`) once per recipient, and
`recordUsageEvent` swallows write failures — so a contended write is DROPPED,
undercounting the rollup rather than erroring. Judged low in practice and NOT
fixed here, for three measured reasons: sends are sequential and awaited, so the
rate is bounded by Courier's round-trip; the call is already gated behind
`pool.reminders?.smsEnabled && smsOptIn && phone`, so the write count is
proportional to real intended sends rather than to membership; and member SMS is
OFF by Kevin's decision #3, so the live rate is currently zero. **The fix, if it
is ever needed, is a sharded counter, and Phase 2 is where it belongs** — that
phase already introduces a per-pool quota transaction on the same key. Recorded
here rather than in a comment so it is Kevin's call, not an assumption.

---

# Cycle 4 — Phase 1 rebuilt for the Claude provider (2026-12-09)

Kevin, 2026-12-09: "1, rebuild now". #820 instrumented `functions/src/gemini.ts`,
which #842 deleted on 2026-12-06. This cycle merges #820's branch onto `main`
and ports the provider half to `functions/src/claude.ts`: the usage recording,
the price catalog (Claude Haiku 5.5, both rate cards, read from
`platform.claude.com/docs/en/about-claude/pricing.md` on 2026-12-09), the
attribution of `suggestPropGrades` (`ai.propGrade`), and the tests. The Courier
half, the rules and the recorder are #820's, already reviewed in cycle 3.

Reviewer: `codex exec review --base origin/main -m gpt-6.2-sol` (API-key login).
The round counter starts at 1: this is a new artifact on a new branch.

## Round 1 — head `e80c3daa`

Codex's summary, verbatim: "The changes can make reminder delivery time out when
telemetry writes stall, and they omit model and recipient attribution available
at the call sites. Git execution was denied, so I compared the supplied base and
HEAD using the repository's Git objects and inspected the changed working-tree
files; tests were not run."

1. **[P2] Bound telemetry wait across the reminder run** — `reminders.ts:814-816`.
   "The two-second write budget applies per recipient, and the reminder loops
   await each SMS result before moving on. If usage commits stall, 270
   SMS-eligible recipients across the scanned pools can exhaust the job's entire
   540-second timeout on telemetry alone, even with member SMS switched off."
2. **[P2] Price Claude usage using the model returned by the provider** —
   `claude.ts:190-195`. "The success event stores the requested `CLAUDE_MODEL`
   rather than `response.model`, even though the plan requires recording the
   model actually used."
3. **[P2] Include the known recipient UID in reminder SMS usage** —
   `reminders.ts:815`. "This loop already has the recipient UID, but the usage
   context only passes the pool ID."

### Claude's response

All three ACCEPTED. Each was checked against the code first.

1. **Accepted.** The arithmetic holds: 270 x 2 s = 540 s, and a skipped send
   records an event, so the kill-switch being off does not protect the job.
   Cycle 3 named the per-pool contention risk and did not see this one. Fix in
   `lib/usageEvents.ts`: after ONE write runs past the budget, later writes are
   started but not waited for during `USAGE_SLOW_WRITE_PAUSE_MS` (60 s). A slow
   backend now costs a run about 2 s in every 62, not 2 s per recipient. A write
   that FAILS inside the budget starts no pause. Two new tests: 200 calls after
   a slow one return with no time passing and each still starts its write; a
   fast failure does not switch the wait off. Cost of the trade, stated: an
   instance frozen during a pause can lose the events it did not wait for.
2. **Accepted.** `response.model` is recorded, with the requested id as the
   fallback when the answer names none. Two new tests. An id with no price row
   records as unpriced, which is the catalog's existing rule.
3. **Accepted.** Both reminder sends pass `userId` now. The payment-reminder
   recipient list carries `entry.userId` for that purpose only.

Gates after the fixes: `functions` typecheck clean; `functions` unit suite
161 files, 2765 tests, all pass.

## Round 2 — head `c35ccadc`

Codex's summary, verbatim: "The timeout bounds how long callers wait, but the
backoff still allows stalled Firestore commits to accumulate during reminder
runs."

1. **[P2] Bound in-flight telemetry writes during the backoff window** —
   `lib/usageEvents.ts:257-263`. "The backoff stops waiting for writes but still
   starts a new `batch.commit()` for every event. If Firestore stalls during a
   large reminder run, the sequential recipient loop can turn into a burst of
   concurrent Firestore writes ... Cap in-flight telemetry commits before
   starting another one, and explicitly count or log events dropped when the cap
   is reached."

### Claude's response

**Accepted.** This is a defect in the round 1 fix, which is the pattern §2c
predicts for round 2. `USAGE_MAX_IN_FLIGHT_WRITES` (20) limits the writes one
instance has open. Past it an event is dropped: no write is started, the drop
is counted (`droppedUsageWriteCount()`), and one log line names the provider,
the feature and the outcome. A write frees its place when it settles, whether
it resolved or rejected. Three tests: 200 calls against a stalled backend start
20 writes and drop 181; 60 prompt writes in a row drop none; rejected writes
free their place.

What is still true and is not fixed: an event dropped or not waited for is an
event the ledger does not have. That happens only while Firestore is slow, and
the log line and the counter make it visible. A durable queue is the complete
answer and it is out of scope for a best-effort recorder.

## Round 3 — head `92c1ef6e`

Codex's summary, verbatim: "The daily rollup reports skipped requests as
unpriced usage even though they cannot incur provider charges."

1. **[P2] Exclude skipped calls from the unpriced usage count** —
   `lib/usageEvents.ts:263-264`. "When the SMS kill switch is off or provider
   credentials are missing, no provider request is made, but the daily rollup
   increments `unpricedCalls` anyway. This makes a day with only skipped
   attempts look like it contains usage with unknown spend."

### Claude's response

**Accepted.** This one is in #820's code, not in the port, and cycle 3 did not
see it. It matters today: member SMS is off, so every reminder SMS is a skipped
event, and each one counted as a call of unknown cost. `unpricedCalls` now
leaves out `skipped` events. An `error` event still counts, on purpose: whether
a failed request was billed is not known from the caller's side. Five tests pin
the five cases (skipped SMS, skipped AI call, sent SMS, failed AI call, priced
AI call).

## Round 4 — head `72959d6c`

Codex's summary, verbatim: "The usage ledger cannot distinguish two member SMS
features, so it does not provide the planned per-feature attribution."

1. **[P2] Attribute payment reminders and recap blasts separately** —
   `notifications/smsService.ts:73-74`. "`feature` is derived from the SMS
   audience, so payment reminders and recap blasts both write `sms.member`.
   When both run for the same pool on the same UTC day, their message counts
   and outcomes merge into one daily document ... Pass a distinct feature label
   from each call site and keep `audience` for kill-switch policy."

### Claude's response

**Accepted, with one correction to the finding.** The two member sends are the
payment reminder (`checkPlayoffReminders`) and the lock reminder
(`checkBracketReminders`); there is no recap SMS. The defect is as described.
This is #820's code again. `SmsUsageContext` has an optional `kind`, and the
feature is `sms.<audience>.<kind>`: `sms.member.paymentReminder` and
`sms.member.lockReminder`. The kill-switch still reads `audience` only. The
security alert and the test send are each the one send of their audience, so
they stay `sms.security` and `sms.test`. A source-level test pins that the two
sends in `reminders.ts` name different kinds, their pool and their member.

## Round 5 — head `ea2a3cac`

Codex's summary, verbatim: "The telemetry timeout bounds individual writes but
still allows cumulative write latency to exhaust a reminder run's deadline."

1. **[P2] Bound cumulative telemetry wait in sequential SMS jobs** —
   `lib/usageEvents.ts:316-318`. "The pause only starts when a commit exceeds
   two seconds. If Firestore consistently takes just under that limit, each
   sequential reminder still waits for its own telemetry write: 300 commits at
   1.9 seconds each would consume 570 seconds."
2. **[P3] Leave usage unpriced when Claude omits the served model** —
   `claude.ts:194-196`. "When Claude returns token counts but no usable model
   ID, this fallback records and prices the requested model as if Claude
   confirmed it."

### Claude's response

Both ACCEPTED.

1. **Accepted, and the round 1 design is replaced, not patched.** A limit that
   trips on one slow write has an edge just under it, and any other single
   threshold has the same edge. The limit is now on the SUM:
   `USAGE_WAIT_PER_WINDOW_MS` (6 s) of waiting in each `USAGE_WAIT_WINDOW_MS`
   (60 s), shared by every caller on the instance, with the 2 s per-call budget
   kept as the cap on one call. The round 1 pause (`USAGE_SLOW_WRITE_PAUSE_MS`)
   is removed. Worst case for a 540 s run: 54 s. Tests: a stalled backend holds
   a 200-send loop for 6 s in total; 300 writes at 1.9 s each hold it for 6 s,
   not 570 s; a new window waits again. The round 2 in-flight limit is
   unchanged and still tested.
   The cost, stated in the code: with a healthy Firestore a sequential loop
   gets about 60 waited writes a minute, and the ones after that are started
   and not waited for.
2. **Accepted.** No model id in the answer records `model: null`, which the
   recorder prices as unknown. The SDK types the field as always present, so
   this is a guard for a case not seen, and the honest value for it is "not
   known".

## Round 6 — head `22236e28`

Codex's summary, verbatim: "Concurrent writes can exceed the shared telemetry
wait budget, and unrecognized model variants can be reported as priced."

1. **[P2] Reserve the shared wait budget before awaiting telemetry** —
   `lib/usageEvents.ts:327-329`. "The remaining allowance is calculated before
   the write is awaited, but charged only after the wait ends. On an instance
   handling 20 concurrent calls with slow Firestore commits, all 20 can see the
   full two-second allowance and wait for about 40 caller-seconds in a window
   capped at six. Reserve each call's allowance synchronously, then refund
   unused time only to the window that granted it."
2. **[P2] Restrict model price matching to recognized variants** —
   `lib/priceCatalog.ts:105-106`. "The prefix check prices any suffix after a
   dash, not just dated variants. If the provider returns an unlisted model such
   as `claude-haiku-5-5-preview`, the rollup applies the existing rate and does
   not increment `unpricedCalls`."

### Claude's response

1. **REJECTED, with the comment that invited it corrected.** The description is
   accurate: overlapping calls can each wait 2 s. It is not a defect. The window
   limit exists for one harm, a SEQUENTIAL run losing wall-clock time (rounds 1
   and 5). Calls that overlap do not add to each other's wall time, and each is
   still held to the 2 s per-call budget, which is the promise made to a caller.
   The proposed fix has a cost the finding does not weigh: with 2 s reserved per
   call, the 4th overlapping call on an instance gets an allowance of zero while
   Firestore is healthy and its write needs about 0.1 s. A write nobody waits
   for is the one an instance freeze can lose, and gen-2 functions run many
   requests on one instance. That would trade real events on a healthy backend
   for a tidy sum on a slow one. What was wrong is my comment, which said "ALL
   callers". It now says what is limited (a sequential run, charged when a wait
   ends) and records this decision. One test pins that 10 overlapping calls each
   wait for their write.
2. **Accepted.** An id prices as a row only when it IS the row's key, or the key
   plus a dated snapshot suffix (`-` and eight digits). Every other longer id
   is unpriced and counts as unpriced. Eight ids that the prefix rule priced
   are pinned as null, and `claude-haiku-5-5-preview` on the live table.

## Round 7 — head `d52c5e54`

Codex's summary, verbatim: "The documented rollout leaves daily aggregate
retention unenforced, and per-request rounding biases the spend totals."

1. **[P2] Include daily aggregate TTL in the required rollout steps** —
   `PLAN-COST-CONTROLS.md:367-373`. "The required post-deploy command enables
   TTL only for raw events ... Replace the raw-only command with
   `npm run deploy:ttl`, which configures both collections, and document how to
   verify both policies."
2. **[P3] Round estimated spend after aggregation, not per request** —
   `lib/priceCatalog.ts:172-175`. "Rounding each estimate to six decimal places
   before the daily increment permanently discards sub-microdollar amounts."

### Claude's response

Both ACCEPTED.

1. **Accepted.** The plan's Phase 1 section named one policy; `HANDOFF.md` and
   `package.json` already named two. The section now names both, gives
   `npm run deploy:ttl`, the console path for a machine with no `gcloud`, and
   the `gcloud firestore fields ttls list` check. That `list` command and the
   `ACTIVE` / `CREATING` state names are from memory of the gcloud CLI and were
   NOT run on 2026-12-09: Kevin's machine has no `gcloud`.
2. **Accepted.** The size is small (at most half a millionth of a dollar a
   call) and the direction is fixed for fixed token counts, so it does not
   cancel. Costs are kept to nine decimals now. The smallest per-token price in
   the catalog is $0.00000001, so every token is exact and the rounding only
   removes float noise. Tests: one input token and one cache-read token are not
   zero; one call summed 1000 times is exact to nine decimals.

## Round 8 — head `689b1a4e`

Codex's summary, verbatim: "The usage recorder can undercount paid calls during
healthy concurrent traffic and can prematurely stop waiting for writes after a
budget-window rollover. These findings are from static review; tests were not
run."

1. **[P2] Don't drop usage events during normal concurrent traffic** —
   `lib/usageEvents.ts:316-324`. "The 20-write cap applies even when Firestore
   is healthy and every commit is still within its wait budget ... if 21 paid
   requests finish on one instance before the first usage commit settles, the
   last request returns without writing either its raw event or its daily
   increment ... Apply the cap to writes that have outlived their wait budget
   rather than to all in-flight commits."
2. **[P2] Charge usage-write waits to the window that admitted them** —
   `lib/usageEvents.ts:368-372`. "If a write starts just before the 60-second
   rollover and another request opens a new window while that write is pending,
   the old write's `finally` charges its full delay to the new window."

### Claude's response

Both ACCEPTED. Both are defects in code this cycle wrote (rounds 2 and 5), and
finding 1 is the same hazard I used to reject round 6's finding 1: losing an
event on a HEALTHY backend. I named the hazard there and had built it here.

1. **Accepted.** The limit counts only writes that nobody is waiting for: one
   whose caller gave up at the budget, or one started with no allowance left.
   `USAGE_MAX_IN_FLIGHT_WRITES` is renamed `USAGE_MAX_UNWAITED_WRITES`. Test: a
   burst of 60 overlapping healthy writes starts 60 commits and drops none. The
   stalled-backend test is unchanged in its numbers (20 started, 180 dropped).
2. **Accepted.** The window that grants an allowance is the one charged for it;
   a wait that ends in a later window charges nothing. Test: three 1.9 s writes
   that straddle the rollover leave the new window with its allowance, and the
   next calls are waited for.

## Round 9 — head `79b4767f`

Codex's summary, verbatim: "Concurrent writes can prematurely exhaust the
telemetry wait budget and bypass the intended limit on background commits."

1. **[P2] Count overlapping telemetry waits only once** —
   `lib/usageEvents.ts:394-396`. "On a Gen 2 instance, 60 concurrent commits
   that each finish in 100 ms can exhaust the entire minute's budget after only
   100 ms of elapsed time. Later calls then return without waiting for their
   ledger writes ... Charge the union of overlapping wait intervals."
2. **[P2] Bound outstanding usage commits during concurrent timeouts** —
   `lib/usageEvents.ts:339-345`. "If Firestore stalls while 80 calls enter
   together, all 80 can start commits while the count is zero, then all 80 time
   out and become background writes ... enforce a separate hard limit on total
   in-flight commits before starting another one."

### Claude's response

Both ACCEPTED.

1. **Accepted.** This is the other half of round 6's finding 1, and it shows
   that my rejection there was right about the fix and incomplete about the
   problem: charging each caller's wait in full is wrong for overlapping calls
   in BOTH directions. The window now counts the time during which at least
   one caller is waiting. For a sequential run that is the same number as the
   sum, so rounds 1 and 5 stay closed. A window is charged only for time inside
   it, which keeps round 8's finding 2 closed by construction, not by a
   comparison of window ids. Tests: 5 bursts of 60 healthy writes leave the
   allowance for a later slow write; callers that keep arriving against a
   stalled backend are all released by 6 s.
2. **Accepted.** `USAGE_MAX_OPEN_WRITES` (200) is a hard limit on every open
   write, waited for or not. It is above the 80 requests a gen-2 instance runs
   at one time, so a healthy burst still drops nothing (round 8), and a test
   pins that it stays above 80. Test: 250 calls in one moment against a stalled
   backend start 200 writes and drop 50.

## Round 10 — head `1650b10c`

Codex's summary, verbatim: "The shared telemetry write cap lets unpaid skips
crowd out paid events, undermining Phase 1 attribution during Firestore
slowdowns. This finding is based on static review; tests were not run."

1. **[P2] Keep skipped SMS writes from exhausting paid-event capacity** —
   `lib/usageEvents.ts:366-374`. "During a reminder run with member SMS
   disabled, each skipped recipient still submits a Firestore batch and consumes
   the same wait budget and pending-write capacity as paid calls. If Firestore
   is slow enough to fill that capacity, a later paid event on the same
   instance—for example, an ops SMS—can be dropped before its batch is
   submitted ... Coalesce skip telemetry or give it a separate budget so it
   cannot displace paid events."

### Claude's response

**Accepted.** A skipped event is dropped at HALF of each of the two open-write
limits (`USAGE_SKIPPED_SHARE`), so half of each is kept for calls that reached
a provider. Tests: 200 skipped events against a stalled backend start 10
writes, and the 10 paid events after them all start theirs; a burst of 200
skipped events in one moment starts 100, and a paid call after it still gets a
place.

Not changed, on purpose: the WAIT allowance is still shared. A paid event that
arrives after skipped events used the window's 6 s is written and not waited
for. It is not dropped, which is what the finding is about.

## Resolution — NOT CONVERGED. The cap of 10 is reached.

10 rounds, **16 findings**: 15 accepted, 1 rejected with reasoning (round 6,
finding 1). No round came back clean.

🛑 **THE ROUND 10 FIX HAS NO CODEX ROUND OF ITS OWN.** §2c's cap is 10, flat,
and past it the rule is to ask Kevin. The fix is 2 lines of logic and 2 tests,
and the gates pass with it. That is not a review.

**The pattern, stated plainly.** Rounds 1, 2, 5, 6, 8, 9 and 10 are all about
one thing: how long, and how many at a time, the recorder may wait for its
Firestore write when Firestore is slow. Round 1 found a real defect in #820's
design (a run could lose its whole timeout). Each later round found a real
defect in the fix of the round before. The provider port itself (the reason
for this cycle) drew 3 findings in 10 rounds, all small: the served model id
(rounds 1 and 5) and the model-id match (round 6). The 3 other findings are in
#820's Courier and rollup code (rounds 3, 4) and in the plan text (round 7).

**What is still open, by my own read:**

1. The wait limit is now ~120 lines of in-memory state for a best-effort
   recorder. It is tested (16 tests on it) and each rule in it answers a named
   finding. It is also the part of this PR most likely to hold one more defect,
   for the reason §2c gives: it was written last.
2. A skipped-heavy run still uses the shared 6 s wait allowance (above).
3. An event that is dropped, or not waited for and then lost to an instance
   freeze, is an event the ledger does not have. That happens only while
   Firestore is slow, and it is logged and counted. A durable queue is the
   complete answer and is out of scope.

Kevin decides: merge as it is, or one more round on the round 10 fix first.

## Aikido on #856 (2026-12-10 UTC) — three inline comments, after the ten rounds

1. **[Medium] Insight requests are charged to the dispute feature** —
   `aiCommissioner.ts:380`. **Accepted.** Checked: `src/components/AICommissioner.tsx`
   sends `category: 'INSIGHT'` and `category: 'DISPUTE'`, and `onAIRequest`
   recorded both as `ai.dispute`. It is #820's code. The label is now one of two
   fixed strings, `ai.insight` or `ai.dispute`. Aikido's suggested line does the
   same thing; the label is not built from `category`, which is client-written.
   One source-level test.
2. **[Medium] Usage telemetry remains readable with a stale admin token** —
   `firestore.rules:1209`. **Rejected for this PR.** The claim is accurate: a
   demoted SUPER_ADMIN keeps the claim until the token expires (at most an
   hour). It is a property of `isSuperAdmin()`, which reads the token, and ten
   read rules in `firestore.rules` use it in that form, `admin_audit` and the
   billing ledger among them. Adding a `get()` on the user doc to these two
   collections only would leave the more sensitive ones as they are and make
   the rules disagree with each other. Whether SUPER_ADMIN reads should check
   the live role is a repo-wide authorization decision, with its own plan.
3. **[Medium] Stalled Courier requests bypass usage recording** —
   `smsService.ts:160`. **Rejected for this PR.** The claim is accurate, and it
   is `main`'s behaviour: `sendCourierSMS` has no timeout on its request today.
   A timeout changes when a send is abandoned, in a path that reaches members.
   Provider timeouts and retries are Phase 3 of this plan. Until then, a Courier
   request that never returns records no event. Named as open in the PR body.

**The finding 1 fix has no codex round** (the cap was reached before Aikido
reported). It is one line of logic and one test.

4. **[Low] Client-controlled categories can spoof the insight cost bucket** —
   `aiCommissioner.ts:384`, posted on the finding 1 fix. **Rejected for this PR,
   and the claim is accurate.** `category` is client-written, the `ai_requests`
   create rule does not check it, and so a participant can make their own
   dispute count as `ai.insight`. What that moves is a count between two labels
   of the SAME pool's AI spend. The pool's total, the caller's `userId` and the
   cost are not affected, and nothing reads the two labels apart today: the
   Phase 2 quotas are per user and per pool, not per feature. The fix asked for
   is a new check in `firestore.rules` on what a participant may create, which
   is an authorization change with its own plan gate. It belongs to Phase 2.1,
   which moves AI request creation to a callable and denies direct creates.
   Until then, read `ai.insight` and `ai.dispute` as one bucket for any control,
   and as two only for reports.

**Update, 2026-12-19.** #888 added `aiRequestShapeValid()` to `main`: the create
rule now accepts only `DISPUTE`, `INSIGHT` or `BANTER`. So "the create rule does
not check it" above is no longer true. A participant can still choose between
the first two, so the rest of the answer stands.

## Refresh onto `main` at `99a12707` (2026-12-19)

`main` was 22 commits ahead. Two files conflicted:

- `smsService.ts`: #888 masks the phone number and redacts the provider's answer
  in the logs. Both are kept, and so is every usage event. A test now pins it.
- `run-rules-tests.mjs`: the floor is 23, counted from the folder. `main` said
  22 and this branch said 21.

`reminders.ts`, `userManagement.ts`, `firestore.rules` and `HANDOFF.md` merged
with no conflict and were read by hand. `main` gained no new paid-provider call.
The Claude Haiku 5.5 prices were read again from the public price page on
2026-12-19 and have not changed.
