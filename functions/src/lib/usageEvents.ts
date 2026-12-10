/**
 * Paid-provider usage attribution (PLAN-COST-CONTROLS Phase 1.3/1.4).
 *
 * Answers the question the plan exists to make answerable: "what did AI cost
 * last month, per pool?" — from recorded events rather than guesswork.
 *
 * ⚠️ THIS MODULE MUST NEVER THROW INTO ITS CALLER. It observes paid calls; a
 * telemetry failure must not fail the AI generation or the SMS send it is
 * watching. Same swallow-and-log principle as `lib/sentryServer.ts` and
 * `logClientError.ts`. Every export catches its own errors and returns.
 *
 * ⚠️ WHAT MUST NEVER BE WRITTEN HERE (plan 1.4): prompts, model responses,
 * user questions, or phone numbers. This collection is readable by SUPER_ADMIN
 * and retained for 90 days; it records SHAPE and COST, never content. The
 * `userId`/`poolId` pair is the attribution key and is the only identifying
 * data that belongs in it.
 */
import * as admin from "firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { estimateClaudeCostUSD, PRICE_CATALOG_VERSION } from "./priceCatalog";

/** Raw, per-call events. 90-day TTL (D3). */
export const USAGE_EVENTS_COLLECTION = "provider_usage_events";
/** Rolled-up daily counters. 24-month retention (D3) — small, kept for season-over-season. */
export const USAGE_DAILY_COLLECTION = "provider_usage_daily";

/** Retention for raw events (D3: 90 days), applied via an `expiresAt` field. */
export const RAW_EVENT_TTL_DAYS = 90;

/**
 * How long a caller will wait for the usage write before giving up on it.
 *
 * The module header promises this recorder "must not become a new way for paid
 * calls to fail", and swallowing a rejected commit only honours half of that:
 * every one of the twelve production call sites `await`s this function, so an
 * unbounded `batch.commit()` can hold a finished AI answer or an already
 * accepted SMS open until the CALLER times out. Catching the rejection does
 * nothing while we are still waiting for it. (Greptile on the Phase 1 re-cut.)
 *
 * A Firestore commit cannot be cancelled, so this is a wait budget, not a
 * deadline: past it we stop waiting and the write continues in the background.
 * Telemetry is best-effort by design, so losing the confirmation is the correct
 * trade against delaying a billed call that already succeeded.
 */
export const USAGE_WRITE_BUDGET_MS = 2000;

/**
 * The most WALL-CLOCK time an instance may spend with a caller waiting for a
 * usage write, inside one window.
 *
 * The budget above bounds one call. It does not bound a RUN: the reminder job
 * sends to its recipients one at a time and awaits each send, so with a slow
 * Firestore every recipient pays for its own write. 270 recipients at 2 seconds
 * is the job's whole 540-second timeout, spent on telemetry, and that is true
 * even with member SMS switched off, because a skipped send records an event
 * too (codex round 1 on the Claude re-cut). A limit that trips only when ONE
 * write passes 2 seconds does not close this: 300 writes at 1.9 seconds each
 * never trip it and cost 570 seconds (codex round 5).
 *
 * So the limit is on elapsed time. Each call may wait for what is left of this
 * window's allowance, and never more than the per-call budget. When the
 * allowance is spent, writes still start but nobody waits for them until the
 * next window. Worst case for a run: 6 seconds in every 60, which is 54 seconds
 * of a 540-second job.
 *
 * ⚠️ WAITS THAT OVERLAP ARE COUNTED ONCE. What is measured is the time during
 * which at least one caller is waiting, not the sum of every caller's wait.
 * The sum was used until codex round 9: 60 calls that ended in the same moment
 * on a healthy instance, each waiting 0.1 s for its write, were charged 6
 * seconds for 0.1 second of real time, and every later call in that minute was
 * not waited for. For a run of calls one after the other the two measures are
 * the same number, so the bound on a run is unchanged.
 *
 * A window is charged only for time inside it: when a window rolls over while
 * a wait is open, the new window counts that wait from the rollover (codex
 * round 8).
 *
 * What is given up: a write nobody waited for can be lost if the instance is
 * frozen right after. Telemetry is best-effort by design; a reminder that is
 * not sent is not.
 *
 * Per function instance, in memory: there is nothing to share across instances.
 */
export const USAGE_WAIT_WINDOW_MS = 60_000;
export const USAGE_WAIT_PER_WINDOW_MS = 6_000;

let waitWindowStartMs = 0;
/** Waiting time of this window that has ENDED: time with no caller waiting now. */
let waitedInWindowMs = 0;
/** Callers waiting at this moment, and when that stretch of waiting began. */
let activeWaiters = 0;
let waitingSinceMs = 0;
let waitExhaustedLoggedForWindowMs = -1;

function rollWaitWindow(nowMs: number): void {
    if (nowMs - waitWindowStartMs >= USAGE_WAIT_WINDOW_MS) {
        waitWindowStartMs = nowMs;
        waitedInWindowMs = 0;
        // A stretch of waiting that is open across the rollover: the new
        // window counts it from here.
        if (activeWaiters > 0) waitingSinceMs = nowMs;
    }
}

/** How long this call may wait for its write: 0 when the window's allowance is spent. */
function waitAllowanceMs(nowMs: number): number {
    rollWaitWindow(nowMs);
    const openStretchMs = activeWaiters > 0 ? nowMs - waitingSinceMs : 0;
    const leftMs = USAGE_WAIT_PER_WINDOW_MS - waitedInWindowMs - openStretchMs;
    return Math.max(0, Math.min(USAGE_WRITE_BUDGET_MS, leftMs));
}

function beginWait(nowMs: number): void {
    if (activeWaiters === 0) waitingSinceMs = nowMs;
    activeWaiters++;
}

function endWait(nowMs: number): void {
    rollWaitWindow(nowMs);
    activeWaiters--;
    if (activeWaiters === 0) waitedInWindowMs += nowMs - waitingSinceMs;
}

/**
 * The most usage writes that may be open with NOBODY WAITING for them, per
 * function instance.
 *
 * Once a window's wait allowance is spent the caller does not wait, so nothing
 * else limits how many commits a loop can start against a backend that is
 * already slow. Past this number a new event is DROPPED, not queued: it is
 * counted and logged, and no write is started for it (codex round 2 on the
 * Claude re-cut).
 *
 * ⚠️ Only writes that nobody waits for count: one whose caller gave up at the
 * budget, or one started with no allowance left. A write its caller is still
 * waiting for does NOT count. It did, until codex round 8: then 21 paid calls
 * that ended in the same moment on one healthy instance lost the 21st event,
 * and a gen-2 instance does run that many requests at one time.
 */
export const USAGE_MAX_UNWAITED_WRITES = 20;

/**
 * The most usage writes that may be open at all, waited for or not, per
 * function instance.
 *
 * The limit above counts a write only after its caller has stopped waiting.
 * So a burst that arrives in one moment against a stalled backend passes it
 * whole: each write is still "waited for" when the next one starts (codex
 * round 9). This is the hard stop for that case.
 *
 * It must stay ABOVE the number of requests one instance runs at one time, or
 * it drops events on a healthy backend, which is the round 8 defect. That
 * number is 80 here (the gen-2 default; `lib/globalOptions.ts` does not change
 * it). A function that sets a higher `concurrency` must raise this with it.
 */
export const USAGE_MAX_OPEN_WRITES = 200;

/**
 * The part of each limit above that SKIPPED events may use.
 *
 * A skipped event records a call that was not made: no money moved. With
 * member SMS switched off, a reminder run makes one for every recipient. If
 * they could fill the limits, a slow Firestore would let them push out the
 * event of a call that WAS made on the same instance, an ops SMS for example,
 * and that is the event the ledger exists for (codex round 10 on the Claude
 * re-cut). So a skipped event is dropped at half of each limit, and the other
 * half is kept for calls that reached a provider.
 */
export const USAGE_SKIPPED_SHARE = 0.5;

let openWrites = 0;
let unwaitedOpenWrites = 0;
let droppedWrites = 0;

/** How many events this instance dropped at one of the two open-write limits. */
export function droppedUsageWriteCount(): number {
    return droppedWrites;
}

/** Test seam: the window and the counters are module state and must not leak between tests. */
export function resetUsageWriteBackoffForTests(): void {
    waitWindowStartMs = 0;
    waitedInWindowMs = 0;
    waitExhaustedLoggedForWindowMs = -1;
    activeWaiters = 0;
    waitingSinceMs = 0;
    openWrites = 0;
    unwaitedOpenWrites = 0;
    droppedWrites = 0;
}

/** Retention for daily aggregates (D3: 24 months), applied via an `expiresAt` field. */
export const DAILY_AGGREGATE_TTL_MONTHS = 24;

/**
 * Expiry for a daily aggregate, derived from the DAY the aggregate covers — not
 * from the clock at write time.
 *
 * This distinction is the whole point. The aggregate doc is keyed by `dayKey`
 * and written once per call all day long with `merge: true`, so an expiry taken
 * from `now` would be pushed further out by every increment and the retention
 * window would run from the day's LAST call rather than from the day itself. A
 * day-derived value is deterministic and idempotent: every write that touches
 * one doc computes the same timestamp. (codex round 1 on the Phase 1 re-cut.)
 */
export function dailyAggregateExpiry(dayKey: string): admin.firestore.Timestamp {
    const [y, m, d] = dayKey.split("-").map(Number);
    // Month is 0-based here, so adding 24 lands on the same day two years on.
    // Date.UTC normalizes any overflow, so Feb 29 + 24mo becomes Mar 1.
    return admin.firestore.Timestamp.fromMillis(
        Date.UTC(y, m - 1 + DAILY_AGGREGATE_TTL_MONTHS, d)
    );
}

export type UsageProvider = "claude" | "courier";

/**
 * Outcome of the provider call.
 * - `success`  — the provider answered and we used the answer.
 * - `error`    — the call was ATTEMPTED and failed. Bills may still apply.
 * - `skipped`  — no call was made (kill-switch, missing token). Costs nothing,
 *                but is recorded so a silent feature-off is visible.
 */
export type UsageOutcome = "success" | "error" | "skipped";

export interface UsageEventInput {
    provider: UsageProvider;
    /** Stable label for the calling feature, e.g. "ai.dispute", "sms.reminder". */
    feature: string;
    outcome: UsageOutcome;
    /** Wall-clock duration of the provider call in ms. */
    latencyMs?: number | null;
    poolId?: string | null;
    userId?: string | null;
    /** Model the provider actually used (Claude only). */
    model?: string | null;
    /** Uncached input tokens, as the provider reports them. */
    inputTokens?: number | null;
    /** Output tokens, thinking included. */
    outputTokens?: number | null;
    /** Input tokens read from the prompt cache. 0 while no call site caches. */
    cacheReadTokens?: number | null;
    /** Input tokens written to the prompt cache. 0 while no call site caches. */
    cacheWriteTokens?: number | null;
    /** Courier only: how many messages the send represents. */
    messageCount?: number | null;
    /** Short error class, NEVER the provider's raw message (may echo the prompt). */
    errorCode?: string | null;
}

/** UTC day key. Deliberately UTC, not ET: aggregates must not shift under DST. */
export function dayKeyUTC(now: Date): string {
    return now.toISOString().slice(0, 10);
}

/**
 * Aggregate doc id. Includes the pool so "top pools by AI spend" (Phase 6) is a
 * query rather than a scan, and so the Phase 2.3 per-pool breaker can read one
 * document. `__none__` keeps the id well-formed for pool-less events (ops SMS).
 *
 * Firestore ids may not contain '/', so any slash in a caller-supplied feature
 * label would create a nested path instead of a document. Sanitized here rather
 * than trusted, because the label is written by call sites, not by a schema.
 */
export function dailyAggregateId(
    dayKey: string,
    provider: UsageProvider,
    feature: string,
    poolId: string | null | undefined
): string {
    const safeFeature = feature.replace(/[/\s]+/g, "_");
    return `${dayKey}__${provider}__${safeFeature}__${poolId || "__none__"}`;
}

/**
 * Record one paid-provider call. Fire-and-forget by design — callers should
 * `await` it (it is cheap and keeps the write inside the function's lifetime,
 * which a detached promise does not guarantee on Cloud Functions), but they
 * must never branch on it: it resolves even when the write fails.
 */
export async function recordUsageEvent(input: UsageEventInput): Promise<void> {
    try {
        const db = admin.firestore();
        const now = new Date();
        const dayKey = dayKeyUTC(now);

        const cost = input.provider === "claude"
            ? estimateClaudeCostUSD(input.model, {
                inputTokens: input.inputTokens,
                outputTokens: input.outputTokens,
                cacheReadTokens: input.cacheReadTokens,
                cacheWriteTokens: input.cacheWriteTokens,
            })
            : { estimatedCostUSD: null, priced: false, pricedAs: null, catalogVersion: PRICE_CATALOG_VERSION };

        const event = {
            provider: input.provider,
            feature: input.feature,
            outcome: input.outcome,
            poolId: input.poolId ?? null,
            userId: input.userId ?? null,
            model: input.model ?? null,
            inputTokens: input.inputTokens ?? null,
            outputTokens: input.outputTokens ?? null,
            cacheReadTokens: input.cacheReadTokens ?? null,
            cacheWriteTokens: input.cacheWriteTokens ?? null,
            messageCount: input.messageCount ?? null,
            latencyMs: input.latencyMs ?? null,
            errorCode: input.errorCode ?? null,
            estimatedCostUSD: cost.estimatedCostUSD,
            priced: cost.priced,
            pricedAs: cost.pricedAs,
            priceCatalogVersion: cost.catalogVersion,
            dayKey,
            createdAt: FieldValue.serverTimestamp(),
            // Firestore TTL deletes on this field once a TTL policy names it.
            // ⚠️ The policy itself is a console/gcloud action and is NOT created
            // by any deploy command — until it exists this field is inert and
            // raw events accumulate. See the plan's deploy notes.
            expiresAt: admin.firestore.Timestamp.fromMillis(
                now.getTime() + RAW_EVENT_TTL_DAYS * 24 * 60 * 60 * 1000
            ),
        };

        // ⚠️ ONE ATOMIC BATCH, not two awaits. Written separately, an event
        // could land while its aggregate increment failed, leaving the rollup
        // reading LOW while real calls were billed — and the rollup is what the
        // Phase 2.3 breaker and the Phase 6 dashboard read (codex round 2,
        // finding 3). A batch commits both or neither, so the two collections
        // cannot disagree.
        const batch = db.batch();
        const eventRef = db.collection(USAGE_EVENTS_COLLECTION).doc();
        batch.set(eventRef, event);

        // Daily rollup (1.4). Counters only — no identifying data beyond the
        // pool the aggregate is already keyed by.
        const aggRef = db
            .collection(USAGE_DAILY_COLLECTION)
            .doc(dailyAggregateId(dayKey, input.provider, input.feature, input.poolId));

        // `unpricedCalls` is what stops a rollup reading as a small bill when it
        // is really an unknown one: cost sums NULL as nothing, so without this
        // counter an all-unpriced day and a genuinely free day look identical.
        batch.set(aggRef, {
            dayKey,
            provider: input.provider,
            feature: input.feature,
            poolId: input.poolId ?? null,
            calls: FieldValue.increment(1),
            successes: FieldValue.increment(input.outcome === "success" ? 1 : 0),
            errors: FieldValue.increment(input.outcome === "error" ? 1 : 0),
            skipped: FieldValue.increment(input.outcome === "skipped" ? 1 : 0),
            inputTokens: FieldValue.increment(input.inputTokens ?? 0),
            outputTokens: FieldValue.increment(input.outputTokens ?? 0),
            cacheReadTokens: FieldValue.increment(input.cacheReadTokens ?? 0),
            cacheWriteTokens: FieldValue.increment(input.cacheWriteTokens ?? 0),
            messageCount: FieldValue.increment(input.messageCount ?? 0),
            estimatedCostUSD: FieldValue.increment(cost.estimatedCostUSD ?? 0),
            // A SKIPPED event made no provider request (kill-switch off, or no
            // credentials), so its cost is zero and KNOWN. Counting it here
            // made a day of skipped sends read as a day of unknown spend
            // (codex round 3 on the Claude re-cut). An `error` still counts:
            // whether a failed request was billed is not known from here.
            unpricedCalls: FieldValue.increment(cost.priced || input.outcome === "skipped" ? 0 : 1),
            priceCatalogVersion: cost.catalogVersion,
            updatedAt: FieldValue.serverTimestamp(),
            // D3 gives aggregates 24 months, and this field is what makes that
            // true rather than merely documented. Derived from `dayKey`, so the
            // repeated increments above cannot push the window out.
            // ⚠️ Needs a TTL policy on `provider_usage_daily` — a separate
            // gcloud action from the one on `provider_usage_events`, and no
            // deploy command creates either. Until it exists this is inert.
            expiresAt: dailyAggregateExpiry(dayKey),
        }, { merge: true });

        // Bounded wait, not a cancellation: the commit keeps going if we stop
        // waiting. The `.catch` below is what keeps a late rejection from
        // surfacing as an unhandled promise rejection once we have moved on.
        const share = input.outcome === "skipped" ? USAGE_SKIPPED_SHARE : 1;
        if (unwaitedOpenWrites >= USAGE_MAX_UNWAITED_WRITES * share || openWrites >= USAGE_MAX_OPEN_WRITES * share) {
            droppedWrites++;
            // The provider and the feature only: no prompt, no recipient.
            console.warn(
                `[usageEvents] ${openWrites} usage writes are open, ${unwaitedOpenWrites} of them with nobody waiting; ` +
                `this event is DROPPED, not written (${input.provider}/${input.feature}, ${input.outcome}). ` +
                `Dropped by this instance so far: ${droppedWrites}.`
            );
            return;
        }
        // `open` and `unwaited` are this write's own state. `unwaited` is set
        // at the moment the caller stops waiting, and it is counted only while
        // the write is still open.
        let open = true;
        let unwaited = false;
        const settle = () => {
            open = false;
            openWrites--;
            if (unwaited) unwaitedOpenWrites--;
        };
        const stopWaiting = () => {
            if (open && !unwaited) {
                unwaited = true;
                unwaitedOpenWrites++;
            }
        };
        openWrites++;
        const commit = batch.commit();
        commit.then(settle, (e) => {
            settle();
            console.warn("[usageEvents] usage write rejected", e);
        });

        // This window's wait allowance is spent: the write is started, and
        // nobody waits for it. One log line per window, not one per event.
        const allowanceMs = waitAllowanceMs(Date.now());
        if (allowanceMs <= 0) {
            stopWaiting();
            if (waitExhaustedLoggedForWindowMs !== waitWindowStartMs) {
                waitExhaustedLoggedForWindowMs = waitWindowStartMs;
                console.warn(
                    `[usageEvents] ${USAGE_WAIT_PER_WINDOW_MS}ms of waiting for usage writes is spent for this ` +
                    `${USAGE_WAIT_WINDOW_MS}ms window; later writes are started and not waited for.`
                );
            }
            return;
        }

        let timer: NodeJS.Timeout | undefined;
        const budget = new Promise<"timeout">((resolve) => {
            timer = setTimeout(() => resolve("timeout"), allowanceMs);
        });
        beginWait(Date.now());
        try {
            // `commit` is already catch-handled above, so race on a copy that
            // resolves either way — a rejection must not beat the budget and
            // propagate out of the race as this function's own failure.
            const settled = await Promise.race([
                commit.then(() => "written" as const, () => "failed" as const),
                budget,
            ]);
            if (settled === "timeout") {
                stopWaiting();
                console.warn(
                    `[usageEvents] usage write exceeded its ${allowanceMs}ms wait budget; ` +
                    "continuing without confirmation (the write may still land)"
                );
            }
        } finally {
            // Without this the pending timer can hold the function instance
            // awake for the rest of the budget after the write has landed.
            if (timer) clearTimeout(timer);
            endWait(Date.now());
        }
    } catch (e) {
        // Deliberately swallowed — see the module header.
        console.warn("[usageEvents] failed to record usage event; continuing", e);
    }
}
