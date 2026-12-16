import * as admin from "firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import { HttpsError } from "firebase-functions/v2/https";
import { validated } from "./lib/validated";
import { scoreBracketEntriesSchema, finalizeTournamentPayoutsSchema, correctBracketAwardsSchema } from "./schemas/bracketScoring";
import { Tournament, BracketPool, BracketEntry } from "./types";
import { sendEmail } from "./reminders";
import { renderEmailHtml, escapeHtml, BASE_URL } from "./emailStyles";
import { rethrowOrInternal } from "./lib/safeError";
import { writeAuditEvent, computeDigitsHash } from "./audit";
import type { PayoutRecord } from "./shared/payoutRecords";
import {
    planBracketPayouts,
    reconcileBracketAwards,
    isTournamentFinished,
    hasSavedAward,
    type AwardChange,
    type LedgerConflict,
    type PayoutSkipReason,
} from "./lib/bracketPayouts";


// Scoring Constants — must match ROUND_CONFIG in BracketWizard.tsx
const SCORING_Multipliers = {
    CLASSIC:  [10, 20, 40, 80, 160, 320],        // Standard ESPN-style 10x base
    ESPN:     [10, 20, 40, 80, 160, 320],         // ESPN-style 10x base
    FIBONACCI: [10, 20, 30, 50, 80, 130],
};

/**
 * Returns a Set of Team IDs that have been eliminated from the tournament.
 */
export const getEliminatedTeams = (tournament: Tournament): Set<string> => {
    const eliminated = new Set<string>();
    Object.values(tournament.games).forEach(game => {
        if (game.status === 'FINAL' && game.winnerTeamId) {
            if (game.homeTeamId === game.winnerTeamId) {
                eliminated.add(game.awayTeamId);
            } else if (game.awayTeamId === game.winnerTeamId) {
                eliminated.add(game.homeTeamId);
            }
        }
    });
    return eliminated;
};

/**
 * @deprecated Team IDs are now display names (e.g. "Arkansas Razorbacks"), not formatted IDs.
 * Use getSeedForTeam(teamId, tournament) instead.
 */
export function extractSeedFromTeamId(teamId: string | undefined | null): number | null {
    if (!teamId) return null;
    // Legacy regex — may not match display-name team IDs. Use getSeedForTeam when tournament is available.
    const match = teamId.match(/^[A-Za-z]+(\d+)-/);
    if (match) return parseInt(match[1], 10);
    return null;
}

/**
 * Looks up the seed for a team by display name using the tournament's importedTeams map.
 * Falls back to the legacy regex for backwards compatibility.
 */
function getSeedForTeam(teamId: string | undefined | null, tournament: Tournament): number | null {
    if (!teamId) return null;
    // Primary: look up in importedTeams (keyed by display name, e.g. "Arkansas Razorbacks" → { seed: 4 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const seed = (tournament as any).importedTeams?.[teamId]?.seed;
    if (typeof seed === 'number' && seed > 0) return seed;
    // Fallback: legacy regex for old-format IDs
    return extractSeedFromTeamId(teamId);
}

/**
 * Calculates current score + potential remaining points.
 */
export const calculateEntryMaxScore = (
    entry: BracketEntry,
    tournament: Tournament,
    settings: BracketPool['settings'],
    eliminatedTeams?: Set<string>
): number => {
    const system = settings.scoringSystem;
    let multipliers = SCORING_Multipliers.CLASSIC;

    if (system === 'ESPN') multipliers = SCORING_Multipliers.ESPN;
    if (system === 'FIBONACCI') multipliers = SCORING_Multipliers.FIBONACCI;
    if (system === 'CUSTOM' && settings.customScoring && settings.customScoring.length > 0) {
        multipliers = settings.customScoring;
    }

    if (!eliminatedTeams) {
        eliminatedTeams = getEliminatedTeams(tournament);
    }

    const upsetBonusEnabled = settings.upsetBonus?.enabled ?? false;
    const upsetMultiplier = settings.upsetBonus?.multiplier ?? 1;

    let maxScore = 0;

    Object.entries(entry.picks).forEach(([slotId, pickedTeamId]) => {
        const slot = tournament.slots[slotId];
        if (!slot) return;

        const game = tournament.games[slot.gameId];
        if (!game) return;

        const roundIndex = game.round - 1;
        if (roundIndex < 0 || roundIndex >= multipliers.length) return;

        const points = multipliers[roundIndex];

        if (game.status === 'FINAL') {
            if (game.winnerTeamId === pickedTeamId) {
                maxScore += points;

                if (upsetBonusEnabled) {
                    const winnerSeed = getSeedForTeam(game.winnerTeamId, tournament);
                    const loserId = game.homeTeamId === game.winnerTeamId ? game.awayTeamId : game.homeTeamId;
                    const loserSeed = getSeedForTeam(loserId, tournament);

                    if (winnerSeed && loserSeed && winnerSeed > loserSeed) {
                        maxScore += (winnerSeed - loserSeed) * upsetMultiplier;
                    }
                }
            }
        } else {
            if (!eliminatedTeams.has(pickedTeamId)) {
                maxScore += points;

                if (upsetBonusEnabled) {
                    const pickSeed = getSeedForTeam(pickedTeamId, tournament);
                    if (pickSeed) {
                        const opponentId = game.homeTeamId === pickedTeamId ? game.awayTeamId : (game.awayTeamId === pickedTeamId ? game.homeTeamId : null);
                        if (opponentId && !eliminatedTeams!.has(opponentId)) {
                            const oppSeed = getSeedForTeam(opponentId, tournament);
                            if (oppSeed && pickSeed > oppSeed) {
                                maxScore += (pickSeed - oppSeed) * upsetMultiplier;
                            }
                        } else if (!opponentId && pickSeed > 1) {
                            maxScore += (pickSeed - 1) * upsetMultiplier;
                        }
                    }
                }
            }
        }
    });

    return maxScore;
};
/**
 * Calculates score for a single entry
 */
export const calculateEntryScore = (
    entry: BracketEntry,
    tournament: Tournament,
    settings: BracketPool['settings']
): number => {
    let score = 0;
    const system = settings.scoringSystem;
    let multipliers = SCORING_Multipliers.CLASSIC;

    if (system === 'ESPN') multipliers = SCORING_Multipliers.ESPN;
    if (system === 'FIBONACCI') multipliers = SCORING_Multipliers.FIBONACCI;
    if (system === 'CUSTOM' && settings.customScoring && settings.customScoring.length > 0) {
        multipliers = settings.customScoring;
    }

    const upsetBonusEnabled = settings.upsetBonus?.enabled ?? false;
    const upsetMultiplier = settings.upsetBonus?.multiplier ?? 1;

    // Iterate all picks
    Object.entries(entry.picks).forEach(([slotId, pickedTeamId]) => {
        // Find Game for this slot
        const slot = tournament.slots[slotId];
        if (!slot) return;

        const game = tournament.games[slot.gameId];
        if (!game || !game.winnerTeamId) return;

        // Check if pick is correct
        if (game.winnerTeamId === pickedTeamId) {
            // Add points based on round
            // Round is 1-6. Array is 0-5.
            const roundIndex = game.round - 1;
            if (roundIndex >= 0 && roundIndex < multipliers.length) {
                score += multipliers[roundIndex];
            }

            if (upsetBonusEnabled) {
                const winnerSeed = getSeedForTeam(game.winnerTeamId, tournament);
                const loserId = game.homeTeamId === game.winnerTeamId ? game.awayTeamId : game.homeTeamId;
                const loserSeed = getSeedForTeam(loserId, tournament);

                if (winnerSeed && loserSeed && winnerSeed > loserSeed) {
                    score += (winnerSeed - loserSeed) * upsetMultiplier;
                }
            }
        }
    });

    return score;
};

/**
 * Score and rank one pool's entries. Pure, and the only ranking rule: the scorer
 * saves its result, and the payout code uses it to prove the saved ranks are current.
 */
export function rankBracketEntries<T extends BracketEntry>(
    entries: readonly T[],
    tournament: Tournament,
    settings: BracketPool['settings'],
) {
    const eliminatedTeams = getEliminatedTeams(tournament);

    // Find championship to evaluate tiebreakers if finished
    const games = Object.values(tournament.games);
    const maxRound = games.reduce((max, g) => Math.max(max, g.round), 0);
    const championshipGame = games.find(g => g.round === maxRound);

    let actualTotal: number | null = null;
    if (championshipGame?.status === 'FINAL') {
        actualTotal = (championshipGame.homeScore || 0) + (championshipGame.awayScore || 0);
    }

    // 1. Calculate Score & Max for all
    const scoredEntries = entries.map(originalEntry => ({
        entry: { ...originalEntry, score: calculateEntryScore(originalEntry, tournament, settings) },
        max: calculateEntryMaxScore(originalEntry, tournament, settings, eliminatedTeams),
        originalEntry,
    }));

    // 2. Sort to compute Rank
    scoredEntries.sort((a, b) => {
        // Primary: Current score desc
        if (b.entry.score !== a.entry.score) return b.entry.score - a.entry.score;

        // Secondary: Max possible desc
        if (b.max !== a.max) return b.max - a.max;

        // Tiebreaker if Championship is finalized
        if (actualTotal !== null && a.entry.tieBreakerPrediction !== undefined && b.entry.tieBreakerPrediction !== undefined) {
            const diffA = a.entry.tieBreakerPrediction - actualTotal;
            const diffB = b.entry.tieBreakerPrediction - actualTotal;

            if (settings.tieBreakers?.closestUnder) {
                const aUnder = diffA <= 0;
                const bUnder = diffB <= 0;
                if (aUnder && !bUnder) return -1;
                if (!aUnder && bUnder) return 1;
                if (aUnder && bUnder) return Math.abs(diffA) - Math.abs(diffB);
            }

            return Math.abs(diffA) - Math.abs(diffB);
        }
        return 0;
    });

    // 3. Assign Ranks
    let currentRank = 1;
    scoredEntries.forEach((se, idx) => {
        if (idx > 0) {
            const prev = scoredEntries[idx - 1];
            let trulyTied = se.entry.score === prev.entry.score && se.max === prev.max;
            if (trulyTied && actualTotal !== null) {
                if (se.entry.tieBreakerPrediction !== undefined && prev.entry.tieBreakerPrediction !== undefined) {
                    const diffSe = se.entry.tieBreakerPrediction - actualTotal;
                    const diffPrev = prev.entry.tieBreakerPrediction - actualTotal;

                    if (settings.tieBreakers?.closestUnder) {
                        const seUnder = diffSe <= 0;
                        const prevUnder = diffPrev <= 0;
                        if (seUnder !== prevUnder || Math.abs(diffSe) !== Math.abs(diffPrev)) trulyTied = false;
                    } else {
                        if (Math.abs(diffSe) !== Math.abs(diffPrev)) trulyTied = false;
                    }
                } else if (se.entry.tieBreakerPrediction !== prev.entry.tieBreakerPrediction) {
                    trulyTied = false;
                }
            }

            if (!trulyTied) currentRank = idx + 1;
        }
        se.entry.rank = currentRank;
    });

    return scoredEntries;
}

/**
 * Internal logic to score all entries for a tournament.
 */
export const scoreTournamentEntries = async (db: admin.firestore.Firestore, tournamentId: string) => {
    const tournamentSnap = await db.collection('tournaments').doc(tournamentId).get();
    if (!tournamentSnap.exists) throw new Error('Tournament not found');

    const tournament = tournamentSnap.data() as Tournament;
    const poolsSnap = await db.collection('pools')
        .where('type', '==', 'BRACKET')
        .where('tournamentId', '==', tournamentId)
        .get();

    const pools = poolsSnap.docs.map(d => {
        const poolData = d.data() as BracketPool;
        poolData.id = d.id;
        return poolData;
    });

    let totalEntriesScored = 0;

    for (const pool of pools) {
        const entriesSnap = await db.collection('pools').doc(pool.id).collection('entries').get();
        if (entriesSnap.empty) continue;

        const scoredEntries = rankBracketEntries(
            entriesSnap.docs.map(doc => ({ ...(doc.data() as BracketEntry), docRef: doc.ref })),
            tournament,
            pool.settings,
        );

        // Batch Updates
        const updates = scoredEntries.filter(se =>
            se.entry.score !== se.originalEntry.score ||
            se.entry.rank !== se.originalEntry.rank ||
            se.max !== (se.originalEntry as unknown as { maxScore?: number }).maxScore
        );

        if (updates.length > 0) {
            let batch = db.batch();
            let batchCount = 0;

            for (const upd of updates) {
                batch.update(upd.originalEntry.docRef, {
                    score: upd.entry.score,
                    rank: upd.entry.rank,
                    maxScore: upd.max,
                    updatedAt: Date.now()
                });
                batchCount++;
                if (batchCount >= 400) {
                    await batch.commit();
                    batch = db.batch();
                    batchCount = 0;
                }
            }
            if (batchCount > 0) {
                await batch.commit();
            }
            totalEntriesScored += updates.length;
        }
    }
    return totalEntriesScored;
};

/**
 * Cloud Function to score ALL entries for a given tournament.
 */
export const scoreBracketEntries = validated(
    { schema: scoreBracketEntriesSchema, label: "scoreBracketEntries", role: "SUPER_ADMIN", appCheck: "monitor" },
    async ({ tournamentId }) => {
    const db = admin.firestore();

    try {
        let totalScored = 0;
        if (tournamentId) {
            // Score a specific tournament
            totalScored = await scoreTournamentEntries(db, tournamentId);
            logger.info(`Scored ${totalScored} entries for tournament ${tournamentId}.`);
        } else {
            // Score only tournaments that are linked to at least one BRACKET pool.
            // Querying pools first avoids scoring test/seed/empty tournament docs.
            const poolsSnap = await db.collection('pools')
                .where('type', '==', 'BRACKET')
                .get();

            // Collect unique tournament IDs that have active pools
            const tournamentIds = [...new Set(
                poolsSnap.docs
                    .map(d => d.data().tournamentId as string | undefined)
                    .filter((id): id is string => !!id)
            )];

            logger.info(`Scoring ${tournamentIds.length} pool-linked tournament(s): ${tournamentIds.join(', ')}`);

            for (const tid of tournamentIds) {
                try {
                    const count = await scoreTournamentEntries(db, tid);
                    totalScored += count;
                    logger.info(`Scored ${count} entries for tournament ${tid}.`);
                } catch (err) {
                    logger.warn(`Skipped tournament ${tid}:`, err);
                }
            }
        }
        logger.info(`Total scored: ${totalScored} entries.`);
        return { success: true, scored: totalScored, message: `Scoring complete! (${totalScored} entries)` };
    } catch (e: unknown) {
        logger.error('Error scoring bracket entries:', e);
        // Stable generic to the client; the log line above keeps the message
        // (Phase 1, PLAN-API-TRUST-BOUNDARY — this was an alias-shape leak).
        rethrowOrInternal('scoreBracketEntries', e);
    }
    },
);



type AwardRefusal = PayoutSkipReason | 'TOURNAMENT_NOT_FINISHED' | 'STANDINGS_OUT_OF_DATE';

interface AwardEvaluation {
    pool: BracketPool;
    tournament: Tournament;
    entries: BracketEntry[];
    pot: number;
    remainder: number;
    changes: AwardChange[];
    conflicts: LedgerConflict[];
}

/**
 * What a pool's awards should be, against what is saved. Reads only, and all of
 * it through `tx`, so the caller's writes rest on exactly these facts.
 */
async function evaluateBracketAwards(
    tx: admin.firestore.Transaction,
    poolRef: admin.firestore.DocumentReference,
): Promise<AwardEvaluation | { refused: AwardRefusal; detail?: string }> {
    const poolSnap = await tx.get(poolRef);
    const stored = poolSnap.data();
    if (!stored || stored.type !== 'BRACKET') throw new HttpsError('not-found', 'Bracket pool not found');
    const pool = { ...stored, id: poolRef.id } as BracketPool;
    if (!pool.tournamentId) throw new HttpsError('failed-precondition', 'This pool has no tournament');

    const tournament = (await tx.get(poolRef.firestore.collection('tournaments').doc(pool.tournamentId))).data() as Tournament | undefined;
    if (!tournament) throw new HttpsError('not-found', 'Tournament not found');
    if (!isTournamentFinished(tournament)) return { refused: 'TOURNAMENT_NOT_FINISHED' };

    const entries = (await tx.get(poolRef.collection('entries'))).docs
        .map(d => ({ ...(d.data() as BracketEntry), id: d.id }));
    // Prizes follow the saved ranks. A result corrected since the last scoring
    // run would otherwise pay the wrong entry.
    const current = rankBracketEntries(entries, tournament, pool.settings)
        .every(({ entry, originalEntry }) => entry.rank === originalEntry.rank && entry.score === originalEntry.score);
    if (!current) return { refused: 'STANDINGS_OUT_OF_DATE' };

    // Charity is read from both places, as calculatePoolPot does.
    const plan = planBracketPayouts({ ...pool.settings, charity: stored.charity || stored.settings?.charity }, entries);
    if (plan.kind === 'skipped') return { refused: plan.reason, detail: plan.detail };

    const ledger = (await tx.get(poolRef.collection('payoutRecords'))).docs.map(d => d.data() as PayoutRecord);
    const { pot, remainder, awards } = plan.kind === 'awards' ? plan : { pot: 0, remainder: 0, awards: [] };
    return { pool, tournament, entries, pot, remainder, ...reconcileBracketAwards(awards, entries, ledger) };
}

/**
 * Save the changes. An entry that no longer wins loses both fields, as if it never won.
 *
 * All of a pool's changes go in one transaction, so it is never left half
 * corrected. Firestore removed the 500-write limit for commits and transactions
 * on 2023-03-29; the limit is now the request size, 18 MiB
 * (https://cloud.google.com/firestore/docs/release-notes).
 */
function writeAwardChanges(
    tx: admin.firestore.Transaction,
    poolRef: admin.firestore.DocumentReference,
    changes: AwardChange[],
) {
    for (const { id, to } of changes) {
        tx.update(poolRef.collection('entries').doc(id), {
            amountWon: to > 0 ? to : FieldValue.delete(),
            isWinner: to > 0 ? true : FieldValue.delete(),
            updatedAt: Date.now(),
        });
    }
}

/** Only for entries that passed `evaluateBracketAwards`, which proves each rank is set. */
const rankOf = (e: BracketEntry): number => e.rank as number;

/** A person with several entries is represented by the best one. */
function bestEntryPerOwner(entries: BracketEntry[]): Map<string, BracketEntry> {
    const best = new Map<string, BracketEntry>();
    for (const e of entries) {
        if (!e.ownerUid) continue;
        const current = best.get(e.ownerUid);
        if (!current || rankOf(e) < rankOf(current)) best.set(e.ownerUid, e);
    }
    return best;
}

/** users/{uid}/seasonHistory/{poolId}, one per person. A rewrite keeps the first `completedAt`. */
async function writeBracketSeasonHistory(
    db: admin.firestore.Firestore,
    { pool, tournament, entries }: Pick<AwardEvaluation, 'pool' | 'tournament' | 'entries'>,
): Promise<number> {
    const owners = [...bestEntryPerOwner(entries)];
    if (owners.length === 0) return 0;
    const refs = owners.map(([uid]) => db.collection('users').doc(uid).collection('seasonHistory').doc(pool.id));
    const saved = await db.getAll(...refs);
    const season = tournament.seasonYear
        || (pool as unknown as { season?: number }).season
        || pool.seasonYear
        || new Date().getFullYear();

    const batch = db.batch();
    owners.forEach(([, entry], i) => {
        batch.set(refs[i], {
            poolId: pool.id,
            poolName: pool.name,
            poolType: 'BRACKET',
            season,
            finalRank: rankOf(entry),
            totalEntries: entries.length,
            points: entry.score || 0,
            entryName: entry.name,
            isChampion: rankOf(entry) === 1,
            completedAt: saved[i].data()?.completedAt ?? Date.now(),
        }, { merge: true });
    });
    await batch.commit();
    return owners.length;
}

/** The "Final results" email, once per person per pool. A failed one is tried again on the next run. */
async function sendBracketRecapEmails(
    db: admin.firestore.Firestore,
    { pool, entries }: Pick<AwardEvaluation, 'pool' | 'entries'>,
): Promise<number> {
    let sent = 0;
    const ranked = [...entries].sort((a, b) => rankOf(a) - rankOf(b));
    const champion = ranked[0];
    const podium = ranked.slice(0, 3);
    const ordinal = (n: number): string => {
        const rem = n % 100;
        if (rem >= 11 && rem <= 13) return `${n}th`;
        switch (n % 10) {
            case 1: return `${n}st`;
            case 2: return `${n}nd`;
            case 3: return `${n}rd`;
            default: return `${n}th`;
        }
    };
    const medals = ['🥇', '🥈', '🥉'];
    const podiumHtml = podium.map((e, i) =>
        `<li style="margin-bottom: 6px;">${medals[i] || ''} <strong>${escapeHtml(e.name)}</strong> — ${ordinal(rankOf(e))} place, ${e.score || 0} pts</li>`
    ).join('');

    // One email per owner, also when the owner has several entries.
    for (const [uid, entry] of bestEntryPerOwner(entries)) {
        const userSnap = await db.collection('users').doc(uid).get();
        const email = userSnap.exists ? (userSnap.data()?.email as string | undefined) : undefined;
        if (!email || !email.includes('@')) continue;

        const rank = rankOf(entry);
        const finishLine = rank === 1
            ? `🏆 Congratulations — <strong>you won the pool</strong> with &quot;${escapeHtml(entry.name)}&quot;!`
            : `You finished <strong>${ordinal(rank)} of ${entries.length}</strong> with &quot;${escapeHtml(entry.name)}&quot; (${entry.score || 0} pts).`;

        const body = `
            <p style="font-size: 18px;">🏆 <strong>${escapeHtml(champion.name)}</strong> is the champion of <strong>${escapeHtml(pool.name)}</strong>!</p>
            <p style="font-size: 16px; margin-bottom: 8px;"><strong>Final podium:</strong></p>
            <ul style="font-size: 16px; padding-left: 20px; margin-top: 0;">${podiumHtml}</ul>
            <p style="font-size: 16px;">${finishLine}</p>
            <p style="font-size: 16px;">Thanks for playing this season — see you next year!</p>
        `;
        const html = renderEmailHtml(`Final results: ${pool.name}`, body, `${BASE_URL}/pool/${pool.id}`, 'View Final Standings');
        const outcome = await sendEmail(db, email, `Final results: ${pool.name}`, html, {
            poolId: pool.id,
            category: 'results',
            idempotencyKey: `bracket-recap:${pool.id}:${uid}`,
        });
        if (outcome === 'queued') sent++;
    }
    return sent;
}

type SkipReason = AwardRefusal | 'NEEDS_CORRECTION' | 'LEDGER_CONFLICT' | 'FAILED';

/**
 * Save the FIRST awards for every pool of a finished tournament. The money rule
 * is `planBracketPayouts`. A pool that already has different awards is never
 * changed here: it is named in `skippedPools`, and `correctBracketAwards` is the
 * only way to replace a saved winner (PLAN-BRACKET-AWARD-CORRECTIONS).
 */
export const finalizeTournamentPayouts = validated(
    { schema: finalizeTournamentPayoutsSchema, label: "finalizeTournamentPayouts", role: "SUPER_ADMIN", appCheck: "monitor" },
    async ({ tournamentId }) => {
    const db = admin.firestore();
    const tournamentSnap = await db.collection('tournaments').doc(tournamentId).get();
    if (!tournamentSnap.exists) throw new HttpsError('not-found', 'Tournament not found');
    if (!isTournamentFinished(tournamentSnap.data() as Tournament)) {
        throw new HttpsError('failed-precondition', 'TOURNAMENT_NOT_FINISHED: every game must be final and have a winner.');
    }

    const poolsSnap = await db.collection('pools').where('type', '==', 'BRACKET').get();
    const pools = poolsSnap.docs.filter(p => (p.data() as BracketPool).tournamentId === tournamentId);

    let payoutCount = 0;
    let unchangedPools = 0;
    let historyWrites = 0;
    let recapEmails = 0;
    const skippedPools: { poolId: string; reason: SkipReason }[] = [];
    const skip = (poolId: string, reason: SkipReason, detail?: unknown) => {
        logger.warn(`finalizeTournamentPayouts: no awards made for pool ${poolId}`, { reason, detail });
        skippedPools.push({ poolId, reason });
    };

    for (const { id: poolId, ref: poolRef } of pools) {
        // One bad pool must not stop the others.
        try {
            const result = await db.runTransaction(async (tx) => {
                const found = await evaluateBracketAwards(tx, poolRef);
                if ('refused' in found) return found;
                if (found.conflicts.length > 0) return { refused: 'LEDGER_CONFLICT' as const, detail: found.conflicts };
                if (found.changes.length > 0 && found.entries.some(hasSavedAward)) {
                    return { refused: 'NEEDS_CORRECTION' as const, detail: found.changes };
                }
                writeAwardChanges(tx, poolRef, found.changes);
                return found;
            });
            if ('refused' in result) {
                skip(poolId, result.refused, result.detail);
                continue;
            }
            payoutCount += result.changes.length;
            if (result.changes.length === 0) unchangedPools++;
            logger.info(`finalizeTournamentPayouts: pool ${poolId}`, { pot: result.pot, remainder: result.remainder, awards: result.changes.length });

            // After the awards, and each on its own: a failure here never undoes a payout.
            try {
                historyWrites += await writeBracketSeasonHistory(db, result);
            } catch (err) {
                logger.error(`Season history writes failed for pool ${poolId}`, err);
            }
            try {
                recapEmails += await sendBracketRecapEmails(db, result);
            } catch (err) {
                logger.error(`Season recap emails failed for pool ${poolId}`, err);
            }
        } catch (err) {
            logger.error(`finalizeTournamentPayouts: pool ${poolId} failed`, err);
            skip(poolId, 'FAILED');
        }
    }

    logger.info(`finalizeTournamentPayouts(${tournamentId}): ${payoutCount} payouts, ${unchangedPools} pools unchanged, ${skippedPools.length} pools skipped, ${historyWrites} season-history docs, ${recapEmails} recap emails.`);
    return { success: true, payoutCount, unchangedPools, skippedPools, historyWrites, recapEmails };
    },
);

/** An audit document holds at most 1 MiB, so a very large correction is split. */
const CHANGES_PER_AUDIT_EVENT = 500;

/**
 * Replace the saved winners of ONE pool. Without a `previewId` it only shows what
 * would change. With one, it saves exactly that preview or refuses: the result is
 * worked out again inside the transaction and must still match. The old and new
 * amounts go to the pool audit log in the same commit. Nobody is emailed (D3).
 */
export const correctBracketAwards = validated(
    { schema: correctBracketAwardsSchema, label: "correctBracketAwards", role: "SUPER_ADMIN", appCheck: "monitor" },
    async (input, request) => {
    const db = admin.firestore();
    const poolRef = db.collection('pools').doc(input.poolId);
    const apply = 'previewId' in input ? input : undefined;

    const result = await db.runTransaction(async (tx) => {
        const found = await evaluateBracketAwards(tx, poolRef);
        if ('refused' in found) {
            throw new HttpsError('failed-precondition', found.detail ? `${found.refused}: ${found.detail}` : found.refused);
        }
        const { pot, remainder, changes, conflicts } = found;
        const previewId = computeDigitsHash({ poolId: input.poolId, pot, remainder, changes, conflicts });
        if (apply) {
            if (apply.previewId !== previewId) {
                throw new HttpsError('failed-precondition', 'PREVIEW_STALE: the result changed after the preview. Preview again.');
            }
            if (conflicts.length > 0) {
                throw new HttpsError('failed-precondition', 'LEDGER_CONFLICT: correct the payout ledger first.');
            }
            writeAwardChanges(tx, poolRef, changes);
            for (let i = 0; i < changes.length; i += CHANGES_PER_AUDIT_EVENT) {
                await writeAuditEvent({
                    poolId: input.poolId,
                    type: 'BRACKET_AWARDS_CORRECTED',
                    message: `Bracket awards corrected (${changes.length} entries): ${apply.reason}`,
                    severity: 'WARNING',
                    actor: { uid: request.auth!.uid, role: 'ADMIN', label: 'Super admin' },
                    payload: { reason: apply.reason, previewId, pot, changes: changes.slice(i, i + CHANGES_PER_AUDIT_EVENT) },
                }, tx);
            }
        }
        return { ...found, previewId };
    });

    let historyWrites = 0;
    if (apply) {
        try {
            // The champion may have changed. Confirming an empty preview repeats this step.
            historyWrites = await writeBracketSeasonHistory(db, result);
        } catch (err) {
            logger.error(`Season history writes failed for pool ${input.poolId}`, err);
        }
        logger.info(`correctBracketAwards: pool ${input.poolId}, ${result.changes.length} entries changed`, { previewId: result.previewId });
    }
    const { pot, remainder, changes, conflicts, previewId } = result;
    return { applied: !!apply, previewId, pot, remainder, changes, conflicts, historyWrites };
    },
);
