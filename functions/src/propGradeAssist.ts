import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { validated } from "./lib/validated";
import { hasConfirmedRole } from "./lib/confirmedRole";
import { ESPN_SITE_API } from "./lib/espnHost";
import { writeAuditEvent } from "./audit";
import {
    AI_TRIGGER_TIMEOUT_SECONDS,
    AIProviderError,
    claudeApiKey,
    generateAIResponse,
} from "./claude";
import { suggestPropGradesSchema } from "./schemas/propBets";
import { isPropsCommissioner } from "./propBets";
import { poolHasProps, propPicksClosed } from "./shared/propsRules";
import {
    buildPropGameFacts,
    PROP_GRADER_SYSTEM_PROMPT,
    sanitizeSuggestions,
    suggestableQuestions,
    SUGGESTION_SCHEMA,
    type PropGradeSuggestion,
} from "./lib/propGradeAssist";

/**
 * suggestPropGrades — the Side Hustle AI grading helper
 * (PLAN-PROPS-AI-GRADE-ASSIST, Kevin's option 2, 2026-12-07).
 *
 * 🛑 THIS CALLABLE NEVER GRADES. It reads the pool, reads the final box score
 * from ESPN, asks Claude for a proposed answer per question, and RETURNS the
 * proposals to the commissioner's screen. It writes nothing to the pool
 * document and nothing to `propCards`; its one write is an audit-log line
 * saying the helper was asked. A grade is written only by `gradeProp`, which
 * the screen calls when the commissioner clicks an answer and confirms it.
 * `propGradeAssist.test.ts` holds that line: the handler's dependencies offer
 * no write to the pool or its cards at all.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- pool documents are read untyped, as in propBets.ts
type PoolDoc = Record<string, any>;

export interface SuggestPropGradesDeps {
    readPool(poolId: string): Promise<PoolDoc | null>;
    isCommissioner(pool: PoolDoc): Promise<boolean>;
    isSuperAdmin(): Promise<boolean>;
    fetchGameSummary(gameId: string, league: string): Promise<unknown | null>;
    askClaude(facts: unknown): Promise<unknown>;
    /** Audit only. Has no access to the pool document or its cards. */
    audit(event: { suggested: number; unsure: number }): Promise<void>;
    now(): number;
}

export interface SuggestPropGradesResult {
    suggestions: PropGradeSuggestion[];
    gameStatus: string;
}

export async function runSuggestPropGrades(poolId: string, deps: SuggestPropGradesDeps): Promise<SuggestPropGradesResult> {
    const pool = await deps.readPool(poolId);
    if (!pool) throw new HttpsError("not-found", "Pool not found.");
    if (!(await deps.isCommissioner(pool))) {
        throw new HttpsError("permission-denied", "Only the pool commissioner can grade.");
    }
    if (!poolHasProps(pool)) throw new HttpsError("failed-precondition", "This pool has no Side Hustle game.");
    // The same rule gradeProp holds: no answers while cards can still change.
    if (!propPicksClosed(pool, deps.now())) {
        throw new HttpsError("failed-precondition", "Lock the pool before you grade. Picks are still open.");
    }
    // Claude is the paid AI Commissioner feature: the same entitlement the
    // AI Commissioner triggers check. A confirmed super admin may test it.
    if (pool.billing?.featuresUnlocked?.aiCommissioner !== true && !(await deps.isSuperAdmin())) {
        throw new HttpsError("failed-precondition", "AI grading help is part of the AI Commissioner add-on.");
    }

    const questions = suggestableQuestions(pool.props?.questions);
    if (questions.length === 0) throw new HttpsError("failed-precondition", "This pool has no questions to grade.");

    const gameId = typeof pool.gameId === "string" ? pool.gameId.trim() : "";
    if (!/^\d{1,20}$/.test(gameId)) {
        throw new HttpsError("failed-precondition", "This pool is not linked to a game, so there are no game facts to read. Grade by hand.");
    }
    const league = pool.league === "college" || pool.league === "ncaa" ? "college" : "nfl";

    const summary = await deps.fetchGameSummary(gameId, league);
    const facts = buildPropGameFacts(summary);
    if (!facts.ok) {
        throw new HttpsError("failed-precondition", facts.reason === "GAME_NOT_FINAL"
            ? "The game is not final yet. Ask again after it ends."
            : "The game feed did not answer. Try again in a minute, or grade by hand.");
    }

    let raw: unknown;
    try {
        raw = await deps.askClaude({
            game: facts.facts,
            questions: questions.map((q) => ({
                questionId: q.id,
                text: q.text,
                options: q.options.map((text, index) => ({ index, text })),
            })),
        });
    } catch (error) {
        const reason = error instanceof AIProviderError ? error.reason : "UNKNOWN";
        throw new HttpsError("unavailable", `Claude did not answer (${reason}). Try again, or grade by hand.`);
    }

    const suggestions = sanitizeSuggestions(raw, questions);
    const unsure = suggestions.filter((s) => s.optionIndex === null).length;
    await deps.audit({ suggested: suggestions.length - unsure, unsure });
    return { suggestions, gameStatus: String(facts.facts.status ?? "Final") };
}

async function fetchEspnSummary(gameId: string, league: string): Promise<unknown | null> {
    const leaguePath = league === "college" ? "college-football" : "nfl";
    const url = `${ESPN_SITE_API}/football/${leaguePath}/summary?event=${encodeURIComponent(gameId)}`;
    try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        if (!resp.ok) return null;
        return await resp.json();
    } catch (err) {
        console.warn(`[suggestPropGrades] ESPN summary failed for ${gameId}:`, (err as Error)?.message);
        return null;
    }
}

export const suggestPropGrades = validated(
    {
        schema: suggestPropGradesSchema,
        label: "suggestPropGrades",
        appCheck: "monitor",
        options: { secrets: [claudeApiKey], timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS },
    },
    async ({ poolId }, request: CallableRequest<unknown>) => {
        const db = admin.firestore();
        const poolRef = db.collection("pools").doc(poolId);
        return runSuggestPropGrades(poolId, {
            readPool: async () => {
                const snap = await poolRef.get();
                return snap.exists ? (snap.data() as PoolDoc) : null;
            },
            isCommissioner: (pool) => isPropsCommissioner(pool, request),
            isSuperAdmin: () => hasConfirmedRole(request, "SUPER_ADMIN"),
            fetchGameSummary: fetchEspnSummary,
            askClaude: (facts) => generateAIResponse(PROP_GRADER_SYSTEM_PROMPT, facts, SUGGESTION_SCHEMA),
            audit: ({ suggested, unsure }) => writeAuditEvent({
                poolId,
                type: "PROP_GRADES_SUGGESTED",
                message: `AI grading help asked: ${suggested} suggested, ${unsure} left to the commissioner. Nothing was graded.`,
                severity: "INFO",
                actor: { uid: request.auth!.uid, role: "ADMIN", label: "Admin" },
                payload: { suggested, unsure },
            }).then(() => undefined),
            now: () => Date.now(),
        });
    },
);
