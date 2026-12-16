import * as admin from "firebase-admin";
import { onDocumentWritten, onDocumentCreated } from "firebase-functions/v2/firestore";
import * as crypto from "crypto";
import { generateAIResponse, AIProviderError, COMMISSIONER_SYSTEM_PROMPT, BANTER_SYSTEM_PROMPT, claudeApiKey, AI_TRIGGER_TIMEOUT_SECONDS } from "./claude";
import { writeAuditEvent } from "./audit";
import { resolveGameSpreads } from "./lib/frozenSpreads";
import {
    poolLockFacts, nflSeasonWeekFacts, isNFLSeasonPoolType, aiCurrentWeek, AI_WEEK_HOLD_LOOKBACK_MS,
} from "./lib/aiLockFacts";
import { loadWeekContext } from "./reminders";
import { normalizeBanterMood, banterTextFromAI, isPoolCommissionerUid, banterStandingsRow } from "./lib/banter";
import { GameState, Winner, AIArtifact, AIRequest, BracketPool, Tournament, BracketEntry } from "./types";

const db = admin.firestore();

// Helper to compute SHA256 of facts for idempotency
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const computeFactsHash = (facts: any): string => {
    const stableString = JSON.stringify(facts, Object.keys(facts).sort());
    return crypto.createHash("sha256").update(stableString).digest("hex");
};

// --- WINNER EXPLANATION TRIGGER (Squares only) ---
export const onWinnerUpdate = onDocumentWritten({
    document: "pools/{poolId}/winners/{periodId}",
    secrets: [claudeApiKey],
    // Longer than the provider deadline, with room to write a failure (`claude.ts`).
    timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS,
}, async (event) => {
    const periodId = event.params.periodId;
    const poolId = event.params.poolId;
    const winnerData = event.data?.after.data() as Winner | undefined;

    if (!winnerData) return;

    const poolRef = db.collection("pools").doc(poolId);
    const poolSnap = await poolRef.get();
    if (!poolSnap.exists) return;
    const pool = poolSnap.data() as GameState;

    // ENTITLEMENT (PLAN-COST-CONTROLS 0.5.2). Winner docs are functions-write-
    // only (firestore.rules), so this is not user-triggerable spend — it is
    // UNMONETIZED spend: every squares pool got a paid winner explanation
    // whether or not it bought the addon. Same deny-by-default as onAIRequest.
    if (!pool.billing?.featuresUnlocked?.aiCommissioner) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let axis: any = pool.axisNumbers;
    if (pool.numberSets === 4 && pool.quarterlyNumbers) {
        const key = periodId.toLowerCase() as keyof typeof pool.quarterlyNumbers;
        if (pool.quarterlyNumbers[key]) {
            axis = pool.quarterlyNumbers[key];
        }
    }

    const scoreSnap = await poolRef.collection("scores").doc(periodId).get();
    const score = scoreSnap.data();

    const auditSnap = await poolRef.collection("audit")
        .where("severity", "in", ["WARNING", "CRITICAL", "INFO"])
        .orderBy("timestamp", "desc")
        .limit(20)
        .get();

    const relevantAuditLogs = auditSnap.docs.map(d => {
        const data = d.data();
        let millis = Date.now();
        if (typeof data.timestamp === 'number') {
            millis = data.timestamp;
        } else if (data.timestamp && typeof data.timestamp.toMillis === 'function') {
            millis = data.timestamp.toMillis();
        }
        return { type: data.type, timestamp: new Date(millis).toISOString(), message: data.message };
    });

    const facts = {
        context: "WINNER_EXPLANATION",
        poolConfig: {
            homeTeam: pool.homeTeam,
            awayTeam: pool.awayTeam,
            costPerSquare: pool.costPerSquare,
            ruleVariations: pool.ruleVariations,
            includeOvertime: pool.includeOvertime
        },
        period: periodId,
        digits: axis,
        finalScore: score,
        winnerRecord: winnerData,
        auditTrail: relevantAuditLogs
    };

    const factsHash = computeFactsHash(facts);
    const artifactsRef = poolRef.collection("ai_artifacts");
    const existingSnap = await artifactsRef
        .where("type", "==", "WINNER_EXPLANATION")
        .where("period", "==", periodId)
        .where("factsHash", "==", factsHash)
        .limit(1)
        .get();

    if (!existingSnap.empty) {
        console.log(`Skipping AI generation for ${periodId}: factsHash match.`);
        return;
    }

    try {
        const aiContent = await generateAIResponse(COMMISSIONER_SYSTEM_PROMPT, facts, { feature: "ai.winner", poolId });
        const artifact: AIArtifact = {
            id: `winner-${periodId}-${factsHash.substring(0, 8)}`,
            type: "WINNER_EXPLANATION",
            period: periodId as "q1" | "half" | "q3" | "final",
            targetId: periodId,
            content: aiContent,
            factsHash,
            createdAt: Date.now()
        };
        await artifactsRef.doc(artifact.id).set(artifact);
        await writeAuditEvent({
            poolId,
            type: "AI_ARTIFACT_CREATED",
            message: `AI Commissioner explained ${periodId} winner`,
            severity: "INFO",
            actor: { uid: "ai-commissioner", role: "SYSTEM", label: "Claude" },
            payload: { artifactId: artifact.id, factsHash }
        });
    } catch (e) {
        console.error("AI Generation Failed", e);
    }
});

// --- DISPUTE / INSIGHT RESOLUTION TRIGGER ---
export const onAIRequest = onDocumentCreated({
    document: "pools/{poolId}/ai_requests/{requestId}",
    secrets: [claudeApiKey],
    // Longer than the provider deadline, with room to write a failure (`claude.ts`).
    timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS,
}, async (event) => {
    const poolId = event.params.poolId;
    const snapshot = event.data;
    if (!snapshot) return;

    const requestData = snapshot.data() as AIRequest;
    console.log(`[AI-DEBUG] Request ${event.params.requestId}. Status: ${requestData?.status}`);

    if (!requestData || requestData.status !== 'PENDING') {
        console.log(`[AI-DEBUG] Skipping. Status is ${requestData?.status}`);
        return;
    }

    const poolRef = db.collection("pools").doc(poolId);
    const poolSnap = await poolRef.get();
    if (!poolSnap.exists) {
        await snapshot.ref.update({ status: 'ERROR' });
        return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const poolRaw = poolSnap.data() as any;

    // ENTITLEMENT (PLAN-COST-CONTROLS 0.5.2). Mirrors onWeeklyRecapCreated's
    // check, which was the ONLY provider-path entitlement gate in this file.
    // Deny-by-default: a missing flag is NOT a licence. Do NOT swap in
    // lib/billingAccess.checkBillingAccess here — its `!billing => allowed`
    // legacy carve-out would re-open this hole for exactly the pools most
    // likely to lack a billing object (SWEEPS §4).
    //
    // Defense in depth WITH the rules tighten (0.5.1), not instead of it: the
    // rule stops the write, this stops the spend if a write lands anyway.
    if (!poolRaw.billing?.featuresUnlocked?.aiCommissioner) {
        console.warn(`[AI] Request on pool ${poolId} without the aiCommissioner entitlement; not generating.`);
        await snapshot.ref.update({ status: 'ERROR', error: 'AI_NOT_UNLOCKED', updatedAt: Date.now() });
        return;
    }

    const poolType: string = poolRaw.type ?? 'SQUARES';

    // ── BANTER (PLAN-WIZARD-BUYFLOW-FIXES T9) ───────────────────────────────
    // The commissioner's trash-talk request. Handled HERE rather than in its
    // own trigger so it passes the same entitlement gate above and inherits
    // whatever cost controls this path carries — a second door to the paid
    // provider is exactly what PLAN-COST-CONTROLS 0.5 closed.
    //
    // It ends by writing into `pools/{id}/messages`, the member-readable feed,
    // rather than `ai_artifacts`: the message IS the artifact here, and the
    // feed is what every member reads on the pool homepage. The Admin SDK
    // bypasses rules, which is why the client is forbidden to stamp
    // `kind: 'AI'` — see firestore.rules.
    if (requestData.category === 'BANTER') {
        await generateBanter({ poolId, poolRef, poolRaw, poolType, requestData, requestRef: snapshot.ref });
        return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let facts: Record<string, any>;

    // ── BRACKET POOL: Build rich bracket-aware context ──────────────────────
    if (poolType === 'BRACKET') {
        const bracketPool = poolRaw as BracketPool;

        // Fetch tournament data
        let tournament: Tournament | null = null;
        if (bracketPool.tournamentId) {
            const tSnap = await db.collection('tournaments').doc(bracketPool.tournamentId).get();
            if (tSnap.exists) tournament = tSnap.data() as Tournament;
        }

        // Fetch all entries ordered by score
        const entriesSnap = await poolRef.collection('entries')
            .orderBy('score', 'desc')
            .limit(60)
            .get();
        const allEntries = entriesSnap.docs.map(d => d.data() as BracketEntry);

        // Top-20 standings summary
        const standings = allEntries.slice(0, 20).map((e, idx) => ({
            rank: idx + 1,
            name: e.name,
            score: e.score,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            maxPossibleScore: (e as any).maxPossibleScore ?? null,
            ownerUid: e.ownerUid,
        }));

        // Requesting user's own entries & picks
        const userId = requestData.userId;
        const userEntries = allEntries
            .filter(e => e.ownerUid === userId)
            .map(e => ({
                name: e.name,
                score: e.score,
                picks: e.picks,         // { slotId -> teamId }
                tieBreakerPrediction: e.tieBreakerPrediction ?? null,
            }));

        // Summarise completed & pending games
        let completedGames: object[] = [];
        let pendingGames: object[] = [];
        // Team seed map for AI context
        const teamSeedMap: Record<string, number> = {};
        if (tournament) {
            const games = Object.values(tournament.games);
            completedGames = games
                .filter(g => g.status === 'FINAL')
                .map(g => ({ id: g.id, round: g.round, winner: g.winnerTeamId, home: g.homeTeamId, away: g.awayTeamId }));
            pendingGames = games
                .filter(g => g.status !== 'FINAL')
                .map(g => ({ id: g.id, round: g.round, home: g.homeTeamId, away: g.awayTeamId, status: g.status }));

            // Build seed map so AI knows which teams are favorites/upsets
            if (tournament.importedTeams) {
                for (const [teamId, teamData] of Object.entries(tournament.importedTeams)) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    const seed = (teamData as any).seed;
                    if (seed !== undefined) teamSeedMap[teamId] = seed;
                }
            }
        }

        // Scoring values for Fibonacci or Classic so AI can calculate scenarios
        const scoringSystem = bracketPool.settings?.scoringSystem ?? 'classic';
        const scoringValues: Record<string, number[]> = {
            fibonacci: [1, 2, 3, 5, 8, 13],               // rounds 1-6
            classic:   [1, 2, 4, 8, 16, 32],
            ...(bracketPool.settings?.customScoring ? { custom: bracketPool.settings.customScoring } : {}),
        };

        // Identify the requesting user's top competitor (highest-ranked entry NOT owned by them)
        const topCompetitor = allEntries.find(e => e.ownerUid !== userId);

        facts = {
            context: "BRACKET_INSIGHT",
            userQuestion: requestData.question,
            poolConfig: {
                name: bracketPool.name,
                scoringSystem,
                scoringValues,                  // e.g. { fibonacci: [1,2,3,5,8,13] }
                upsetBonus: bracketPool.settings?.upsetBonus ?? null,
                entryFee: bracketPool.settings?.entryFee,
                totalEntries: allEntries.length,
                gender: bracketPool.gender,
                seasonYear: bracketPool.seasonYear,
            },
            lock: poolLockFacts(poolType, poolRaw, Date.now()),
            standings,
            userEntries,
            teamSeeds: teamSeedMap,             // { "DUKE": 1, "GONZAGA": 2, ... }
            topCompetitor: topCompetitor ? {
                name: topCompetitor.name,
                score: topCompetitor.score,
                picks: topCompetitor.picks,
            } : null,
            tournament: tournament ? {
                id: tournament.id,
                isFinalized: tournament.isFinalized,
                status: tournament.status,
                completedGamesCount: completedGames.length,
                pendingGamesCount: pendingGames.length,
                completedGames: completedGames.slice(0, 40),
                pendingGames: pendingGames.slice(0, 20),
            } : null,
        };
    } else if (poolType.startsWith('NFL_')) {
        // ── NFL POOLS: Context ────────────────────────────────────
        const entriesSnap = await poolRef.collection('entries').limit(60).get();
        const allEntries = entriesSnap.docs.map(d => d.data());
        
        // WHICH GAMES. This used to be `limit(32)` of the season in no order:
        // not a week, so no lock time could be worked out from it, and the AI
        // was given the rule alone. Now it is the FULL current week.
        //
        // WHICH WEEK. The reminders' week (`loadWeekContext`: the earliest week
        // that still has a game to start), HELD BACK while a game that has
        // kicked off is not FINAL (`aiCurrentWeek`). Without the hold, from the
        // last kickoff of a week until that game ends the AI got NEXT week's
        // games, and "who won this week" was answered about the wrong week.
        const now = Date.now();
        const seasonType = Number(poolRaw.seasonType || 2);
        let currentWeek: number | null = null;
        try {
            const nextWeek = (await loadWeekContext(db, poolRaw.season, seasonType, now))?.week ?? null;
            // Games that kicked off in the last day. Same (season, startTime)
            // index as `loadWeekContext`; seasonType is filtered in memory for
            // the same reason (no index holds it with startTime).
            const startedSnap = await db.collection('nfl_games')
                .where('season', '==', poolRaw.season)
                .where('startTime', '>', now - AI_WEEK_HOLD_LOOKBACK_MS)
                .where('startTime', '<=', now)
                .get();
            currentWeek = aiCurrentWeek(nextWeek, startedSnap.docs.map(d => d.data()), seasonType, now);
        } catch (e) {
            // Not fatal: the member still gets an answer, from the fallback below.
            console.warn(`[AI] Could not read the current week for pool ${poolId}; sending a season sample.`, e);
        }
        const gamesQuery = db.collection('nfl_games')
            .where('season', '==', poolRaw.season)
            .where('seasonType', '==', seasonType);
        // No current week (season over, or the schedule is not loaded): the old
        // sample, and it is LABELLED as one so the model does not read it as a week.
        const gamesSnap = currentWeek !== null
            ? await gamesQuery.where('week', '==', currentWeek).get()
            : await gamesQuery.limit(32).get();
        // `frozen ?? working` (PLAN-NFL-SPREAD-FREEZE R1). These game documents are
        // handed to the model as FACTS and quoted back to a member, spread included,
        // so an unresolved read lets the assistant state a line the pool is not
        // graded on.
        const resolvedGames = await resolveGameSpreads(
            db,
            gamesSnap.docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id })),
        );

        // Real lock times for Pick'em, Survivor and Margin, from the rules the
        // server enforces picks with (`lib/aiLockFacts.ts`). The Playoff
        // Challenge has one lock for the whole pool, read as before.
        const weekFacts = currentWeek !== null && isNFLSeasonPoolType(poolType)
            ? nflSeasonWeekFacts(poolType, poolRaw, currentWeek, resolvedGames, now)
            : null;

        facts = {
            context: "NFL_POOL_INSIGHT",
            userQuestion: requestData.question,
            poolConfig: {
                type: poolType,
                name: poolRaw.name,
                season: poolRaw.season,
                settings: poolRaw.settings
            },
            lock: weekFacts ? weekFacts.lock : poolLockFacts(poolType, poolRaw, now),
            standings: allEntries.slice(0, 20),
            userEntries: allEntries.filter(e => e.ownerUid === requestData.userId),
            currentWeek,
            gamesScope: currentWeek !== null
                ? `Every game of week ${currentWeek}. It is the current week: the earliest week that has a game still to start or a game that has started and is not final.`
                : "No week still has a game to start. These are up to 32 games of the season in no order, NOT one week.",
            games: weekFacts ? weekFacts.games : resolvedGames
        };
    } else if (poolType === 'PROPS') {
        // ── PROPS POOL: Context ────────────────────────────────────
        const cardsSnap = await poolRef.collection('propCards').get();
        const allCards = cardsSnap.docs.map(d => d.data());
        
        facts = {
            context: "PROPS_INSIGHT",
            userQuestion: requestData.question,
            poolConfig: {
                name: poolRaw.name,
                props: poolRaw.props
            },
            lock: poolLockFacts(poolType, poolRaw, Date.now()),
            standings: allCards.sort((a: any, b: any) => b.score - a.score).slice(0, 20),
            userCards: allCards.filter(c => c.userId === requestData.userId)
        };
    } else {
        // ── SQUARES POOL: Original context ────────────────────────────────────
        const pool = poolRaw as GameState;
        const auditSnap = await poolRef.collection("audit").orderBy("timestamp", "desc").limit(50).get();
        const auditTrail = auditSnap.docs.map(d => {
            const data = d.data();
            let millis = Date.now();
            if (typeof data.timestamp === 'number') {
                millis = data.timestamp;
            } else if (data.timestamp && typeof data.timestamp.toMillis === 'function') {
                millis = data.timestamp.toMillis();
            }
            return { type: data.type, time: new Date(millis).toISOString(), msg: data.message };
        });

        facts = {
            context: "DISPUTE_RESOLUTION",
            userQuestion: requestData.question,
            poolConfig: {
                name: pool.name,
                costPerSquare: pool.costPerSquare,
                homeTeam: pool.homeTeam,
                awayTeam: pool.awayTeam,
                payouts: pool.payouts,
                rules: pool.ruleVariations
            },
            // When the grid locks. Without it the AI told a member there was
            // no lock time while the page showed one (`lib/aiLockFacts.ts`).
            lock: poolLockFacts(poolType, pool, Date.now()),
            currentScore: pool.scores,
            digits: {
                current: pool.axisNumbers,
                quarterly: pool.quarterlyNumbers || null,
                numberSets: pool.numberSets || 1
            },
            auditTrail
        };
    }

    // Generate AI response
    try {
        // An INSIGHT request and a DISPUTE request both come through here.
        // Recorded as two features, so the rollup does not sum one into the
        // other (Aikido on #856). Two fixed labels: `category` is a string a
        // client wrote, and it must never become a label or a document id.
        const aiFeature = String(requestData.category) === "INSIGHT" ? "ai.insight" : "ai.dispute";
        const aiContent = await generateAIResponse(COMMISSIONER_SYSTEM_PROMPT, facts, { feature: aiFeature, poolId, userId: requestData.userId ?? null });

        const artifactId = `resp-${event.params.requestId}`;
        const artifact: AIArtifact = {
            id: artifactId,
            type: "DISPUTE_RESPONSE",
            targetId: event.params.requestId,
            content: aiContent,
            factsHash: computeFactsHash(facts),
            createdAt: Date.now()
        };

        const batch = db.batch();
        batch.set(poolRef.collection("ai_artifacts").doc(artifactId), artifact);
        batch.update(snapshot.ref, {
            status: 'COMPLETED',
            responseArtifactId: artifactId,
            updatedAt: Date.now()
        });
        await batch.commit();

        await writeAuditEvent({
            poolId,
            type: "AI_ARTIFACT_CREATED",
            message: `AI Commissioner responded: ${requestData.question.substring(0, 40)}...`,
            severity: "INFO",
            actor: { uid: "ai-commissioner", role: "SYSTEM", label: "Claude" },
            payload: { artifactId: artifact.id, requestId: event.params.requestId }
        });
    } catch (e) {
        console.error("AI Request Resolution Failed", e);
        // The short reason code goes on the request, as the banter path does
        // below, so the member's screen can say WHY. A bare `ERROR` took a
        // production log pull to read on 2026-12-06 (the provider account was
        // out of credit). Not the provider's full message: that can carry
        // request text.
        await snapshot.ref.update({
            status: 'ERROR',
            error: 'AI_FAILED',
            errorDetail: e instanceof AIProviderError ? e.reason : 'UNKNOWN',
            updatedAt: Date.now(),
        });
    }
});

// --- PROACTIVE WEEKLY RECAP / TRASH TALK TRIGGER ---
export const onWeeklyRecapCreated = onDocumentCreated({
    document: "pools/{poolId}/weekly_recaps/{recapId}",
    secrets: [claudeApiKey],
    // Longer than the provider deadline, with room to write a failure (`claude.ts`).
    timeoutSeconds: AI_TRIGGER_TIMEOUT_SECONDS,
}, async (event) => {
    const poolId = event.params.poolId;
    const recapSnap = event.data;
    if (!recapSnap) return;

    const recapData = recapSnap.data();

    const poolRef = db.collection("pools").doc(poolId);
    const poolSnap = await poolRef.get();
    if (!poolSnap.exists) return;

    const poolRaw = poolSnap.data() as any;
    
    // Ensure AI Commissioner is active for this pool
    if (!poolRaw.billing?.featuresUnlocked?.aiCommissioner) return;

    const facts = {
        context: "WEEKLY_RECAP_TRASH_TALK",
        poolConfig: {
            name: poolRaw.name,
            type: poolRaw.type,
            season: poolRaw.season
        },
        recapData
    };

    const factsHash = computeFactsHash(facts);
    const artifactsRef = poolRef.collection("ai_artifacts");
    const existingSnap = await artifactsRef
        .where("factsHash", "==", factsHash)
        .limit(1)
        .get();

    if (!existingSnap.empty) return;

    try {
        const aiContent = await generateAIResponse(COMMISSIONER_SYSTEM_PROMPT, facts, { feature: "ai.recap", poolId });
        const artifact: AIArtifact = {
            id: `recap-${recapData.week}-${factsHash.substring(0, 8)}`,
            type: "WEEKLY_RECAP",
            targetId: recapSnap.id,
            content: aiContent,
            factsHash,
            createdAt: Date.now()
        };
        await artifactsRef.doc(artifact.id).set(artifact);
        await writeAuditEvent({
            poolId,
            type: "AI_ARTIFACT_CREATED",
            message: `AI Commissioner published weekly recap trash talk for week ${recapData.week}`,
            severity: "INFO",
            actor: { uid: "ai-commissioner", role: "SYSTEM", label: "Claude" },
            payload: { artifactId: artifact.id, factsHash }
        });
    } catch (e) {
        console.error("Weekly Recap AI Generation Failed", e);
    }
});

// ---------------------------------------------------------------------------
// BANTER generation (PLAN-WIZARD-BUYFLOW-FIXES T9)
// ---------------------------------------------------------------------------


async function generateBanter(args: {
    poolId: string;
    poolRef: FirebaseFirestore.DocumentReference;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    poolRaw: any;
    poolType: string;
    requestData: AIRequest;
    requestRef: FirebaseFirestore.DocumentReference;
}): Promise<void> {
    const { poolId, poolRef, poolRaw, poolType, requestData, requestRef } = args;
    const mood = normalizeBanterMood(requestData.mood);

    // ⚠️ COMMISSIONER-ONLY (codex r1 [P1] on T9). `ai_requests` create is
    // participant-scoped — correctly, since disputes and insights are a
    // member's to ask — but BANTER is different in kind: the result is posted
    // pool-wide under the AI Commissioner's identity. Without this, any
    // participant could bypass the manager-only card, spend the paid provider,
    // and publish AI-authored posts to everyone.
    //
    // Enforced HERE rather than by widening the ai_requests create rule: those
    // four conditions are load-bearing and category-blind, and a per-category
    // branch in a security rule is the kind of complexity that gets
    // "simplified" later. This also stops the SPEND, which the rule would not
    // if a write ever landed another way.
    // The role read is deliberately LAST and only on the path where the cheap
    // pool-field checks already failed: one extra document read on a rare
    // request, never on the common commissioner one.
    const callerRole = isPoolCommissionerUid(poolRaw, requestData.userId)
        ? undefined
        : (await db.collection('users').doc(requestData.userId).get()).data()?.role;
    if (!isPoolCommissionerUid(poolRaw, requestData.userId, callerRole)) {
        console.warn(`[AI] BANTER request on pool ${poolId} from a non-commissioner; refusing.`);
        await requestRef.update({ status: 'ERROR', error: 'BANTER_NOT_COMMISSIONER', updatedAt: Date.now() });
        return;
    }
    // Re-checked again inside the claim transaction below, against a FRESH read
    // of the pool. This early check exists to fail cheap; that one is the guard.

    try {
        // IDEMPOTENCY (codex r2/r3 [P2]). `onDocumentCreated` is at-least-once,
        // and the event PAYLOAD is the original document — so
        // `requestData.status` reads 'PENDING' on every redelivery, however
        // many times it arrives. A plain re-read is not enough either: two
        // overlapping deliveries both read PENDING and both call the provider.
        //
        // So the request is CLAIMED in a transaction before the provider is
        // touched. The loser of the race sees 'GENERATING' and returns without
        // spending.
        //
        // ⚠️ No abandoned-claim recovery, deliberately. If this process dies
        // mid-generation the request stays 'GENERATING' and no post appears —
        // the commissioner asks again, which creates a NEW request doc and
        // costs one call. The alternative, a lease with a TTL, is a
        // reclaim-and-retry machine whose failure mode is the double charge it
        // exists to prevent. Stuck-and-visible beats charged-twice on a paid
        // provider.
        //
        // The pool is RE-READ inside the same transaction and the commissioner
        // check re-run against it (codex r5 [P2]). Document triggers run
        // asynchronously, so ownership or a co-commissioner assignment can be
        // revoked between the snapshot above and this write — and the thing
        // being authorized is a message published to the whole pool.
        const claim = await db.runTransaction(async (txn) => {
            const cur = await txn.get(requestRef);
            if (cur.data()?.status !== 'PENDING') return 'ALREADY_CLAIMED' as const;
            const freshPool = await txn.get(poolRef);
            if (!isPoolCommissionerUid(freshPool.data(), requestData.userId, callerRole)) {
                txn.update(requestRef, { status: 'ERROR', error: 'BANTER_NOT_COMMISSIONER', updatedAt: Date.now() });
                return 'NOT_COMMISSIONER' as const;
            }
            txn.update(requestRef, { status: 'GENERATING', updatedAt: Date.now() });
            return 'CLAIMED' as const;
        });
        if (claim !== 'CLAIMED') {
            console.log(`[AI] BANTER request ${requestRef.id} not claimed (${claim}); skipping.`);
            return;
        }

        // A deliberately SMALL fact set. Banter needs the scoreboard, not the
        // schedule: the dispute path's game/tournament fetches are several reads
        // per request and none of them makes a one-liner funnier.
        const standingsSnap = await poolRef.collection('standings').doc('current').get();
        const standingsRows = (standingsSnap.data()?.rows ?? []) as Record<string, unknown>[];

        const facts = {
            context: 'POOL_BANTER',
            mood,
            commissionerPrompt: requestData.question,
            poolConfig: {
                type: poolType,
                name: poolRaw.name,
                season: poolRaw.season,
            },
            // Names and numbers only. Everything the model is allowed to be rude
            // about has to be in here, and nothing else is. Mapped through
            // `banterStandingsRow` because the projection's field names are
            // type-specific and none of them is the obvious one (codex r3 [P1]).
            standings: standingsRows.slice(0, 20).map((r) => banterStandingsRow(r, poolType)),
            hasPlayedAWeek: standingsRows.length > 0,
        };

        const ai = await generateAIResponse(BANTER_SYSTEM_PROMPT, facts, { feature: "ai.banter", poolId, userId: requestData.userId ?? null });
        const text = banterTextFromAI(ai);
        if (!text) throw new Error('BANTER_EMPTY');

        const batch = db.batch();
        // DETERMINISTIC id, for the same reason and as a second line: if a
        // redelivery does slip past the check above (two invocations racing),
        // it OVERWRITES this post rather than adding a second one to a feed the
        // whole pool reads. Mirrors the dispute path's `resp-${requestId}`.
        batch.set(poolRef.collection('messages').doc(`banter-${requestRef.id}`), {
            authorUid: 'ai-commissioner',
            authorName: 'AI Commissioner',
            text,
            kind: 'AI',
            mood,
            requestedByUid: requestData.userId,
            timestamp: Date.now(),
        });
        batch.update(requestRef, { status: 'COMPLETED', updatedAt: Date.now() });
        await batch.commit();

        // ⚠️ Its OWN catch, deliberately (codex r6 [P2]). The post and the
        // COMPLETED status are already committed at this point, so letting an
        // audit-write failure fall into the outer catch would stamp the request
        // ERROR and tell the commissioner nothing was posted — while the post
        // is sitting in the feed for the whole pool to read. A lost audit line
        // is a lost audit line.
        try {
            await writeAuditEvent({
                poolId,
                type: 'AI_ARTIFACT_CREATED',
                message: `AI Commissioner posted ${mood} banter`,
                severity: 'INFO',
                actor: { uid: 'ai-commissioner', role: 'SYSTEM', label: 'Claude' },
                payload: { mood, requestedByUid: requestData.userId },
            });
        } catch (auditErr) {
            console.error('AI Banter audit write failed AFTER the post was published', auditErr);
        }
    } catch (e) {
        console.error('AI Banter generation failed', e);
        // Same shape as every other failure on this trigger: the request carries
        // the verdict so the card can say something specific instead of spinning.
        //
        // `errorDetail` is NEW and is the whole point of this change: `error`
        // stays the stable code the UI branches on, and the detail names WHICH
        // provider failure it was. Without it, a 403 on the API key and a
        // transient network blip both reached the commissioner as "the AI could
        // not write that one", which is what turned a config mistake into a
        // production log pull. Not the provider's full message — that can carry
        // request text — just the short reason code.
        await requestRef.update({
            status: 'ERROR',
            error: 'BANTER_FAILED',
            errorDetail: e instanceof AIProviderError ? e.reason : 'UNKNOWN',
            updatedAt: Date.now(),
        });
    }
}
