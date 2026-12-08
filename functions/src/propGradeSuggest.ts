/**
 * `suggestPropGrades` — Claude reads a finished game and PROPOSES an answer
 * for each ungraded prop question. The commissioner decides
 * (PLAN-PROPS-AI-GRADE-SUGGEST).
 *
 * THIS FILE CANNOT GRADE. It never writes a pool, a question or a card, and
 * it imports no code that does: the only server code that sets a grade is
 * `gradeProp` in `propBets.ts`, called by a commissioner's click. What this
 * callable writes is its own usage counters and one audit event.
 */
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { validated } from "./lib/validated";
import { writeAuditEvent } from "./audit";
import { AIProviderError, AI_TRIGGER_TIMEOUT_SECONDS, claudeApiKey, generateAIResponse } from "./claude";
import { isPropsCommissioner } from "./propBets";
import { suggestPropGradesSchema } from "./schemas/propBets";
import { poolHasProps, propPicksClosed } from "./shared/propsRules";
import { fetchGameSummary, type GameSummaryOutcome } from "./lib/espnGameSummary";
import {
    buildGameFacts,
    buildSuggestRequest,
    cleanSuggestions,
    gameMatchesPoolTeams,
    openQuestionSnapshots,
    propQuestionFingerprint,
    sameQuestion,
    storedPoolGameId,
    summaryGameDate,
    SUGGEST_SCHEMA,
    SUGGEST_SYSTEM_PROMPT,
    type QuestionSnapshot,
    type SuggestRequest,
} from "./lib/propGradeFacts";

/** The pool fields this file reads. Every one is checked before use. */
interface PoolDoc {
    [key: string]: unknown;
    type?: unknown;
    isLocked?: unknown;
    lockDate?: unknown;
    gameId?: unknown;
    homeTeam?: unknown;
    awayTeam?: unknown;
    props?: { enabled?: unknown; questions?: unknown } | null;
}

/** Limits (plan D2 and §2.1). A run is one call to the model. An attempt is one call that reached the feed. */
export const SUGGEST_LIMITS = {
    runsPerPool: 5,
    runsPerCallerPerDay: 20,
    runsPerDay: 100,
    attemptGapMs: 20_000,
    attemptsPerCallerPerDay: 60,
    attemptsPerDay: 500,
} as const;

/** Server-only. No rule matches this collection, so no client can read or write it. */
export const USAGE_COLLECTION = "prop_grade_usage";
const poolUsageId = (poolId: string) => `pool_${poolId}`;
const dayKey = (nowMs: number) => new Date(nowMs).toISOString().slice(0, 10);
const dayUsageId = (nowMs: number) => `day_${dayKey(nowMs)}`;
const callerDayUsageId = (nowMs: number, uid: string) => `day_${dayKey(nowMs)}_${uid}`;

const GAME_ID = /^\d{1,15}$/;
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export interface SuggestDeps {
    fetchSummary: (gameId: string) => Promise<GameSummaryOutcome>;
    ask: (request: SuggestRequest) => Promise<unknown>;
    now: () => number;
}

const defaultDeps: SuggestDeps = {
    fetchSummary: (gameId) => fetchGameSummary(gameId),
    // The browser waits 70 s for a callable, so the whole call stops at 60.
    ask: (request) => generateAIResponse(SUGGEST_SYSTEM_PROMPT, request, SUGGEST_SCHEMA, { timeoutMs: 55_000, deadlineMs: 60_000 }),
    now: () => Date.now(),
};

export interface PropGradeSuggestion {
    questionId: string;
    /** The option the AI proposes, or null when the facts do not decide the question. */
    optionIndex: number | null;
    confidence: "high" | "low";
    reason: string;
    /** Sent back to `gradeProp` on Accept: the question, whole. */
    fingerprint: string;
    /**
     * The question as the SERVER read it. The screen shows the answer with
     * these words and drops the row unless its own copy of the question is
     * the same, so an answer is never drawn beside another wording.
     */
    text: string;
    options: string[];
}

export interface SuggestPropGradesResult {
    /**
     * The game that was read. `id` and `linked` go back to `gradeProp` with
     * every Accept. `linked` = the pool stored this game as its own.
     */
    game: { id: string; linked: boolean; date: string | null; away: string; home: string; awayScore: string; homeScore: string };
    /** Do the game's teams look like the pool's teams? null = the pool names none. */
    teamsMatch: boolean | null;
    suggestions: PropGradeSuggestion[];
    /** Questions too long to send. They are graded by hand. */
    tooLong: string[];
    runsLeft: number;
}

/** The off switch: `system/config.propGradeSuggest.enabled`. A read error is OFF. */
async function suggestEnabled(db: admin.firestore.Firestore): Promise<boolean> {
    try {
        const cfg = (await db.doc("system/config").get()).data()?.propGradeSuggest as { enabled?: unknown } | undefined;
        return cfg?.enabled !== false;
    } catch {
        return false;
    }
}

const SWITCHED_OFF = "AI grading help is switched off right now. Grade by hand.";

/** Checks 3–6 of the gate. Used before the work and again before the answer is returned. */
async function assertMayAsk(pool: PoolDoc | undefined, request: CallableRequest<unknown>, nowMs: number, gameId: string): Promise<void> {
    if (!pool) throw new HttpsError("not-found", "Pool not found.");
    if (!(await isPropsCommissioner(pool, request))) {
        throw new HttpsError("permission-denied", "Only the pool commissioner can ask for grading help.");
    }
    if (!poolHasProps(pool)) throw new HttpsError("failed-precondition", "This pool has no Side Hustle game.");
    // A suggestion is a likely answer key: the same rule as a grade.
    if (!propPicksClosed(pool, nowMs)) {
        throw new HttpsError("failed-precondition", "Lock the pool before you ask for grading help. Picks are still open.");
    }
    // A props pool made by the wizard stores no game id. One that does (a
    // squares pool with a props add-on) is read from that game only.
    const stored = storedPoolGameId(pool);
    if (stored !== null && stored !== gameId) {
        throw new HttpsError("failed-precondition", "This pool is linked to a different game. Pick the pool's own game.");
    }
}

/**
 * The work of `suggestPropGrades`, with the feed and the model passed in so a
 * test can stand in for both.
 */
/** Runs `work`; a refusal it throws keeps its code and words, and gains `runsLeft`. */
async function chargedRefusalsSay<T>(runsLeft: number, work: () => Promise<T>): Promise<T> {
    try {
        return await work();
    } catch (e) {
        if (!(e instanceof HttpsError)) throw e;
        const details = e.details && typeof e.details === "object" ? (e.details as Record<string, unknown>) : {};
        throw new HttpsError(e.code, e.message, { ...details, runsLeft });
    }
}

/** Refuses when the pool, the caller or the site has no model run left. */
function assertRunLeft(poolRuns: number, callerDayRuns: number, dayRuns: number): void {
    if (poolRuns >= SUGGEST_LIMITS.runsPerPool) {
        throw new HttpsError("resource-exhausted", `This pool has used its ${SUGGEST_LIMITS.runsPerPool} AI grading runs. Grade the rest by hand.`, { runsLeft: 0 });
    }
    if (callerDayRuns >= SUGGEST_LIMITS.runsPerCallerPerDay || dayRuns >= SUGGEST_LIMITS.runsPerDay) {
        throw new HttpsError("resource-exhausted", "AI grading help has been used too many times today. Grade by hand, or try again tomorrow.");
    }
}

export async function runSuggestPropGrades(
    input: { poolId: string; gameId: string },
    request: CallableRequest<unknown>,
    deps: SuggestDeps = defaultDeps,
): Promise<SuggestPropGradesResult> {
    const db = admin.firestore();
    const uid = request.auth!.uid;
    const poolRef = db.collection("pools").doc(input.poolId);
    const usage = db.collection(USAGE_COLLECTION);

    // --- A. Gate -------------------------------------------------------
    if (!(await suggestEnabled(db))) throw new HttpsError("failed-precondition", SWITCHED_OFF);
    const pool = (await poolRef.get()).data() as PoolDoc | undefined;
    const startedAt = deps.now();
    const gameId = input.gameId;
    if (!GAME_ID.test(gameId)) throw new HttpsError("invalid-argument", "Pick the game first.");
    await assertMayAsk(pool, request, startedAt, gameId);
    // The pool's stored game at the start: this game, or none.
    const linkAtStart = storedPoolGameId(pool);
    const open = openQuestionSnapshots(pool!.props?.questions);
    if (open.length === 0) throw new HttpsError("failed-precondition", "Every question is graded already.");

    // Attempt limits, before any feed read. An attempt charges no model call.
    const poolUsageRef = usage.doc(poolUsageId(input.poolId));
    const dayRef = usage.doc(dayUsageId(startedAt));
    const callerDayRef = usage.doc(callerDayUsageId(startedAt, uid));
    await db.runTransaction(async (t) => {
        const [poolUse, day, callerDay] = await Promise.all([t.get(poolUsageRef), t.get(dayRef), t.get(callerDayRef)]);
        const last = count(poolUse.data()?.lastAttemptAt);
        if (last && startedAt - last < SUGGEST_LIMITS.attemptGapMs) {
            throw new HttpsError("resource-exhausted", "Wait a few seconds, then try again.");
        }
        if (count(callerDay.data()?.attempts) >= SUGGEST_LIMITS.attemptsPerCallerPerDay || count(day.data()?.attempts) >= SUGGEST_LIMITS.attemptsPerDay) {
            throw new HttpsError("resource-exhausted", "AI grading help has been used too many times today. Grade by hand, or try again tomorrow.");
        }
        // No run is left: refuse here, before the feed read, and charge no
        // attempt (codex r6). The reservation below checks again, for
        // requests that race.
        assertRunLeft(count(poolUse.data()?.runs), count(callerDay.data()?.runs), count(day.data()?.runs));
        t.set(poolUsageRef, { lastAttemptAt: startedAt, lastAttemptBy: uid }, { merge: true });
        t.set(dayRef, { attempts: count(day.data()?.attempts) + 1 }, { merge: true });
        t.set(callerDayRef, { attempts: count(callerDay.data()?.attempts) + 1 }, { merge: true });
    });

    // --- B. The game ---------------------------------------------------
    const outcome = await deps.fetchSummary(gameId);
    if (outcome.kind === "unreachable") throw new HttpsError("unavailable", "The score feed did not answer. Try again in a minute.");
    if (outcome.kind === "too-large") throw new HttpsError("failed-precondition", "This game's data is too large for the AI to read. Grade by hand.");
    if (outcome.kind === "not-found") throw new HttpsError("failed-precondition", "That game was not found in the score feed. Pick it again, or grade by hand.");
    if (!outcome.final) throw new HttpsError("failed-precondition", "The game is not final yet. Try again after it ends.");

    // --- D (first half). The request, built before any run is charged ---
    const facts = buildGameFacts(outcome.summary);
    const built = buildSuggestRequest(facts, open);
    if (!built.ok) {
        if (built.problem === "facts-too-large") throw new HttpsError("failed-precondition", "This game's data is too large for the AI to read. Grade by hand.");
        throw new HttpsError("failed-precondition", "These questions are too long for the AI to read. Grade by hand.");
    }

    // --- C. Reserve one run. Charged here, never given back -------------
    if (!(await suggestEnabled(db))) throw new HttpsError("failed-precondition", SWITCHED_OFF);
    const runsLeft = await db.runTransaction(async (t) => {
        const [poolUse, day, callerDay] = await Promise.all([t.get(poolUsageRef), t.get(dayRef), t.get(callerDayRef)]);
        const poolRuns = count(poolUse.data()?.runs);
        assertRunLeft(poolRuns, count(callerDay.data()?.runs), count(day.data()?.runs));
        t.set(poolUsageRef, { runs: poolRuns + 1, lastRunAt: startedAt, lastRunBy: uid }, { merge: true });
        t.set(dayRef, { runs: count(day.data()?.runs) + 1 }, { merge: true });
        t.set(callerDayRef, { runs: count(callerDay.data()?.runs) + 1 }, { merge: true });
        return SUGGEST_LIMITS.runsPerPool - poolRuns - 1;
    });

    // --- D (second half). Ask ------------------------------------------
    let raw: unknown;
    try {
        raw = await deps.ask(built.request);
    } catch (e) {
        const reason = e instanceof AIProviderError ? e.reason : "UNKNOWN";
        // The run is charged already: say how many the pool has left, so the
        // screen does not show the count from before (codex r8).
        throw new HttpsError("unavailable", "The AI service is not available right now. Grade by hand, or try again later.", { reason, runsLeft });
    }

    // --- E. Check what came back ---------------------------------------
    const cleaned = cleanSuggestions(raw, built.sent);

    // --- F. Recheck: nothing is returned on a pool that changed ---------
    // The run is charged. A refusal from here on says the pool's runs left,
    // so the screen does not keep the count from before (codex r9).
    const poolNow = await chargedRefusalsSay(runsLeft, async () => {
        if (!(await suggestEnabled(db))) throw new HttpsError("failed-precondition", SWITCHED_OFF);
        const now = (await poolRef.get()).data() as PoolDoc | undefined;
        await assertMayAsk(now, request, deps.now(), gameId);
        // A link that was removed or added while the AI was reading (codex
        // r4): the answer is about a pool that is set up another way now.
        if (storedPoolGameId(now) !== linkAtStart) {
            throw new HttpsError("failed-precondition", "This pool's game changed while the AI was reading. Ask again.");
        }
        return now;
    });
    const openNow = new Map<string, QuestionSnapshot>(openQuestionSnapshots(poolNow!.props?.questions).map((q) => [q.id, q]));
    const sentById = new Map(built.sent.map((q) => [q.id, q]));
    const suggestions: PropGradeSuggestion[] = [];
    for (const row of cleaned) {
        const sent = sentById.get(row.questionId)!;
        if (!sameQuestion(sent, openNow.get(row.questionId))) continue; // graded, void, gone or reworded meanwhile
        suggestions.push({ ...row, fingerprint: propQuestionFingerprint(sent), text: sent.text, options: [...sent.options] });
    }

    await writeAuditEvent({
        poolId: input.poolId,
        type: "PROP_GRADES_SUGGESTED",
        message: `AI grading help: ${suggestions.filter((s) => s.optionIndex !== null).length} of ${built.sent.length} questions got a suggestion.`,
        severity: "INFO",
        actor: { uid, role: "ADMIN", label: "Admin" },
        // Counts only. The suggested answers are never stored.
        payload: {
            asked: built.sent.length,
            suggested: suggestions.filter((s) => s.optionIndex !== null).length,
            high: suggestions.filter((s) => s.optionIndex !== null && s.confidence === "high").length,
            tooLong: built.tooLong.length,
            gameId,
        },
    });

    return {
        game: { id: gameId, linked: linkAtStart !== null, date: summaryGameDate(outcome.summary), away: facts.away.team, home: facts.home.team, awayScore: facts.away.score, homeScore: facts.home.score },
        teamsMatch: gameMatchesPoolTeams(poolNow, facts),
        suggestions,
        tooLong: built.tooLong.filter((id) => openNow.has(id)),
        runsLeft,
    };
}

export const suggestPropGrades = validated(
    {
        schema: suggestPropGradesSchema,
        label: "suggestPropGrades",
        appCheck: "monitor",
        options: { secrets: [claudeApiKey], timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS },
    },
    (data, request) => runSuggestPropGrades(data, request),
);
