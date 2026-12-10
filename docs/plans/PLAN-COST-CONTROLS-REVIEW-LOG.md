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

# Cycle 3 — Phase 1 (usage attribution), first build and Gemini re-cut — SUMMARY

_The full round-by-round text lives on the unmerged branch
`claude/cost-controls-phase1-replay` (#820, which re-cut #518). Summarised here
because that branch can no longer merge (#842 replaced Gemini with Claude) and
the findings still bind the Claude re-cut below._

#518 / #820 ran 3 codex rounds (2026-08-23) plus a codex round and two Greptile
findings on the 2026-12-02/03 re-cut. Every finding below is carried into the
Claude code, and each one cites its origin in a comment at the place it lands:

| Origin | Finding | Where it lands now |
|---|---|---|
| self-review r1 | a parse failure after a billed call double-counted (success + error) | `claude.ts` `providerCallRecorded`; widened to REFUSAL and MAX_TOKENS, which the Claude path also throws after billing |
| self-review r1 | a missing key threw with no telemetry | `claude.ts` records `skipped` / `NO_API_KEY` |
| codex r2 #1 | member SMS had no pool, collapsing every pool into one aggregate doc | required `context` on `sendCourierSMS` |
| codex r2 #2 | `sendOpsSMS` was an unattributed paid path | `opsAlertDispatcher.ts`, 4 return paths |
| codex r2 #3 | event and aggregate were separate writes | one `db.batch()` |
| codex r2 #4 | prefix match had no `-` boundary | `lookupModelPrice` |
| codex r2 #5 | structural guards were loosely scoped | `usageAttributionCoverage.test.ts`, brace-bounded; AST pass rejected (type system is the enforcement) |
| codex r2 #6 | `expiresAt` is inert without a TTL policy | `npm run deploy:ttl` + plan doc |
| codex r1 (re-cut) | daily aggregates had no expiry | `dailyAggregateExpiry(dayKey)` |
| Greptile (re-cut) | `testSmsHttp` sent with an empty context | `{ userId: decoded.uid }` |
| Greptile (re-cut) | the recorder awaited `batch.commit()` unbounded | `USAGE_WRITE_BUDGET_MS` (2 s) |

Named residual risk, unchanged: per-pool aggregate contention under one large
reminder blast. Sharded counter if ever needed; Phase 2's job.

---

# Cycle 4 — Phase 1 re-cut onto Claude (replaces #820), 2026-12-10

_Kevin, 2026-12-09: "1, rebuild now". Branch cut from `origin/main` at
`0ac388d1`; #820's code ported, not merged._

## What changed in the port (beyond renaming the provider)

1. **Attribution parameter position.** `generateAIResponse(system, facts,
   usageContext, jsonSchema, options)` — required, third, as on #820. The Claude
   signature had gained `options` since; it stays last.
2. **Success is recorded the moment the provider answers**, before the refusal /
   max_tokens / parse checks. All three throw after a billed call on the Claude
   path, so all three are covered by the double-count flag
   (`claudeUsageAccounting.test.ts`, one `it.each` case per reason).
3. **Tokens** come from `usage.input_tokens` / `usage.output_tokens`. Adaptive
   thinking is billed as output and is already inside `output_tokens`. Cache
   read/write tokens are NOT folded into input (different rates); this module
   sets no `cache_control`, so both are 0, and a non-zero value is logged.
4. **New caller: the prop-grading suggester** (`ai.propGrade`, from #842). Its
   injected `ask` now takes the context, and `runSuggestPropGrades` passes
   `{ poolId, userId: uid }`. Guarded by the coverage test and by one assertion
   in `propGradeSuggest.emulator.test.ts`.
5. **Price catalog has no Claude numbers.** This session had no web access
   and could not read Anthropic's price page. The module's own rule forbids a
   number from memory, so `CLAUDE_PRICES` is empty and every Claude event is
   `priced: false` with real tokens. **Kevin: fill the `claude-haiku-5-5` row
   and bump `PRICE_CATALOG_VERSION`.** The lookup rules are tested through an
   injected table, so filling it needs no test change.
6. `dailyAggregateId` now sanitises the pool id as well as the feature.
7. `MIN_FILES` recounted from the folder: 21 (#820 said 16 against an older main).

## Codex rounds — OWED

**No codex round has run on this re-cut.** The session that built it ran
unattended with a restricted shell: `codex`, `gh` and `git` writes were all
refused, so it could neither log codex in nor open the PR. That is an
environment limit, not a clean review. Per §2c, an unavailable reviewer is never
a clean one: the first session with codex must run
`codex exec review --base origin/main` before this goes out of draft.
Greptile has not reviewed it either (§2b).

The pre-review (`scripts/agent/pre-review.mjs`) was not run either.
