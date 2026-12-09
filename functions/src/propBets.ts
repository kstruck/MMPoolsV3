import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import type { DocumentReference, Firestore, Transaction } from "firebase-admin/firestore";
import * as admin from 'firebase-admin';
import { PropCard, PropQuestion } from './types';
import { writeAuditEvent } from './audit';
import { checkBillingAccess } from './billing';
import { validated } from "./lib/validated";
import { hasConfirmedRole } from "./lib/confirmedRole";
import { writeAdminAudit } from "./lib/adminAudit";
import { purchasePropCardSchema } from "./schemas/squaresProps";
import {
    gradePropSchema,
    managePropCardSchema,
    repairPropsPoolsSchema,
    setPropTiebreakerResultSchema,
    updatePropCardSchema,
} from "./schemas/propBets";
import { FREE_PLAN_PARTICIPANT_CAP, FREE_PLAN_FULL_MESSAGE } from "./shared/freePlanCap";
import { resolveSubjectName } from "./lib/displayName";
import { newPropQuestionId } from "./lib/propIds";
import { propQuestionFingerprint, storedPoolGameId } from "./lib/propGradeFacts";
import {
    poolHasProps,
    propPicksClosed,
    propQuestionId,
    repairPropQuestionIds,
    resolvePropMaxCards,
    scorePropCard,
    validatePropAnswers,
} from "./shared/propsRules";

/**
 * SIDE HUSTLE (props) callables (PLAN-SIDE-HUSTLE-READY).
 *
 * Every write to `pools/{id}/propCards` is in this file. The rules refuse all
 * client writes to that collection, so these callables are the only way a
 * card is made, changed, scored or removed.
 *
 * Two fields on the POOL document are the server's and are locked in the
 * rules (`propsServerFieldsUnchanged`):
 *   - `propCardCount`: how many cards the pool has. Every purchase and delete
 *     reads and writes it in the same transaction, which is also what makes
 *     the per-player card limit hold when two purchases arrive together. The
 *     rules freeze `props.questions` for the client while it is above zero.
 *   - `propTiebreakerActual`: the real tiebreaker value, once known.
 */

type PoolDoc = Record<string, any>;

const CARD_NAME_MAX = 100;

/**
 * The tiebreaker a player typed, or undefined when they typed none. `0` and
 * `"0"` are real answers. An empty string is NOT 0: `Number('')` is 0, and
 * that is how a blank box used to store a zero.
 */
export function parseCardTiebreaker(value: unknown): number | undefined {
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value !== 'string' || value.trim() === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

const poolQuestions = (pool: PoolDoc): PropQuestion[] =>
    Array.isArray(pool.props?.questions) ? (pool.props.questions as PropQuestion[]) : [];

function assertHasProps(pool: PoolDoc): void {
    if (!poolHasProps(pool)) {
        throw new HttpsError('failed-precondition', 'This pool has no Side Hustle game.');
    }
}

function assertBilling(pool: PoolDoc): void {
    const billingCheck = checkBillingAccess(pool.billing);
    if (!billingCheck.allowed) {
        throw new HttpsError('failed-precondition', billingCheck.reason || 'Pool is locked due to billing.');
    }
}

/**
 * Is the caller this pool's commissioner (owner or manager) or a CONFIRMED
 * super admin? `hasConfirmedRole` reads `users/{uid}` only when the token
 * claims the role, so a normal caller costs no read.
 */
export async function isPropsCommissioner(pool: PoolDoc, request: CallableRequest<unknown>): Promise<boolean> {
    const uid = request.auth!.uid;
    const owner = pool.ownerId || pool.createdByUid;
    if (uid === owner || uid === pool.managerUid) return true;
    return hasConfirmedRole(request, 'SUPER_ADMIN');
}

async function readPoolInTransaction(t: Transaction, poolRef: DocumentReference): Promise<PoolDoc> {
    const snap = await t.get(poolRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Pool not found.');
    return snap.data() as PoolDoc;
}

/**
 * What name goes on the card.
 *
 * A card carries the PROFILE name (`users/{uid}.name`), read here, with the
 * caller-supplied / token name only as the fallback for a missing or
 * placeholder profile — the same profile-first rule every other pool copy
 * follows (lib/displayName.ts `resolveSubjectName`). Until this read, a card
 * stamped whatever the client sent, so a card bought after a profile fix
 * still showed the old name and `onUserNameChanged` had nothing to correct
 * (qodo #691 finding 2).
 *
 * A BUYER IS SIGNED IN (PLAN-SIDE-HUSTLE-READY item 4). There was a guest
 * path here: a name and an email with no account, keyed `guest:<email>`. A
 * guest could not be shown their own card under the new read rule (nothing
 * proves who they are), could buy past the card limit with a second address,
 * and put an email address on a document every signed-in user could read. The
 * card no longer stores an email at all: one that is needed is read from
 * `users/{uid}` on the server.
 */
export async function resolvePropCardIdentity(
    db: Firestore,
    auth: { uid: string; token: object } | undefined,
    input: { userName?: string },
): Promise<{ userId: string; finalUserName: string }> {
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in to buy a card.');
    const finalUserName = (await resolveSubjectName(db, auth.uid, input.userName || (auth.token as { name?: unknown }).name)) || 'Anonymous';
    return { userId: auth.uid, finalUserName };
}

// 1. Purchase Prop Card (Supports multiple cards per user)
export const purchasePropCard = validated(
    // Sign-in required (the wrapper's default). The schema still ACCEPTS
    // `email` so a browser bundle from before this change is not refused on
    // shape; the value is not read.
    { schema: purchasePropCardSchema, label: "purchasePropCard", appCheck: "monitor" },
    async (input, request) => {
    const { poolId, answers, tiebreakerVal, userName, cardName } = input;
    const db = admin.firestore();
    const { userId, finalUserName } = await resolvePropCardIdentity(db, request.auth, { userName });
    const tiebreaker = parseCardTiebreaker(tiebreakerVal);
    const trimmedName = typeof cardName === 'string' ? cardName.trim().slice(0, CARD_NAME_MAX) : '';

    const poolRef = db.collection('pools').doc(poolId);
    const cardRef = poolRef.collection('propCards').doc();

    // EVERYTHING IS CHECKED IN THE TRANSACTION THAT WRITES. Outside one, two
    // purchases sent together both counted zero cards and both wrote, and a
    // purchase that read "open" a moment before the lock landed after it.
    // Both transactions read AND write the pool document, so the second waits
    // for the first and then sees its card.
    const result = await db.runTransaction(async (t) => {
        const pool = await readPoolInTransaction(t, poolRef);
        assertHasProps(pool);
        if (propPicksClosed(pool, Date.now())) {
            throw new HttpsError('failed-precondition', 'Picks are closed. No new cards are allowed.');
        }
        assertBilling(pool);

        // Enforce 10-player Free Plan participant lock
        const billingStatus = pool.billing?.status ?? 'free';
        // What the cap counts. On a stand-alone pool a card IS an entry, so
        // `entryCount`. On an add-on, `entryCount` belongs to the host pool
        // (an NFL host counts its own entries there, and the pot and the
        // settlement read it), so the cards are counted by `propCardCount`
        // and `entryCount` is not touched (codex r4).
        const standalone = pool.type === 'PROPS';
        const currentEntriesCount = standalone ? count(pool.entryCount) : count(pool.propCardCount);
        if (billingStatus === 'free' && currentEntriesCount >= FREE_PLAN_PARTICIPANT_CAP) {
            throw new HttpsError('failed-precondition', FREE_PLAN_FULL_MESSAGE);
        }

        const questions = poolQuestions(pool);
        const problem = validatePropAnswers(answers, questions);
        if (problem) throw new HttpsError('invalid-argument', problem);

        const maxCards = resolvePropMaxCards(pool.props?.maxCards);
        const mine = await t.get(poolRef.collection('propCards').where('userId', '==', userId));
        if (mine.size >= maxCards) {
            throw new HttpsError('resource-exhausted', `You can only purchase ${maxCards} card(s) for this pool.`);
        }

        const card: PropCard = {
            userId,
            userName: finalUserName,
            cardName: trimmedName || `Card #${mine.size + 1}`,
            purchasedAt: Date.now(),
            answers,
            // 0 unless the pool was graded and then reopened: always the full
            // recompute, never a number carried from somewhere else.
            score: scorePropCard(answers, questions),
            ...(tiebreaker !== undefined ? { tiebreakerVal: tiebreaker } : {}),
        };
        t.set(cardRef, card);
        // Written as numbers from this read, not increments: the pool
        // document is locked by this transaction, and a delete can then clamp
        // at zero. `entryCount` moves on a stand-alone pool only (see above).
        t.update(poolRef, {
            ...(standalone ? { entryCount: currentEntriesCount + 1 } : {}),
            propCardCount: count(pool.propCardCount) + 1,
        });
        return { card, cardCount: mine.size + 1 };
    });

    await writeAuditEvent({
        poolId,
        type: 'PROP_CARD_PURCHASED',
        message: `${finalUserName} purchased a Prop Card: ${result.card.cardName}`,
        severity: 'INFO',
        actor: { uid: userId, role: 'USER', label: finalUserName },
        payload: { userId, cardId: cardRef.id, cardName: result.card.cardName, timestamp: result.card.purchasedAt }
    });

    return { success: true, cardCount: result.cardCount, cardId: cardRef.id };
    },
);

/** How many cards one scoring transaction reads and writes. */
const SCORE_CHUNK = 200;

/**
 * Bring every card's `score` in line with the pool's questions. A FULL
 * recompute of each card, in chunks, each chunk in its own transaction that
 * reads the pool again: so it is safe to run twice, a run that failed part-way
 * is finished by the next one, and two gradings that overlap both end on the
 * newest questions.
 *
 * The cards are listed first and scored after, so a card can be deleted in
 * between. It is skipped: an update of a missing document fails the whole
 * chunk, and a `set` would bring the card back as a score and nothing else.
 * (A delete that arrives DURING a chunk waits for it: both transactions hold
 * the pool document.)
 *
 * `afterList` is for the test only: it runs between the listing and the
 * scoring, which is the moment that race needs.
 */
export async function recomputePropScores(
    poolRef: DocumentReference,
    afterList?: () => Promise<void>,
): Promise<{ cards: number; written: number }> {
    const db = admin.firestore();
    const refs = (await poolRef.collection('propCards').select().get()).docs.map((d) => d.ref);
    if (afterList) await afterList();
    let written = 0;
    for (let i = 0; i < refs.length; i += SCORE_CHUNK) {
        const chunk = refs.slice(i, i + SCORE_CHUNK);
        written += await db.runTransaction(async (t) => {
            const poolSnap = await t.get(poolRef);
            if (!poolSnap.exists) return 0;
            const questions = poolQuestions(poolSnap.data() as PoolDoc);
            const cards = await t.getAll(...chunk);
            let changed = 0;
            for (const card of cards) {
                if (!card.exists) continue;
                const score = scorePropCard(card.get('answers'), questions);
                if (card.get('score') !== score) {
                    t.update(card.ref, { score });
                    changed++;
                }
            }
            return changed;
        });
    }
    return { cards: refs.length, written };
}

// 2. Grade Prop (commissioner, or a confirmed super admin)
export const gradeProp = validated(
    // Owner/manager gate stays in-handler (needs the pool doc).
    { schema: gradePropSchema, label: "gradeProp", appCheck: "monitor" },
    async ({ poolId, questionId, correctOptionIndex, action, expect }, request) => {
    const db = admin.firestore();
    const poolRef = db.collection('pools').doc(poolId);
    const mode = action ?? 'grade';

    const question = await db.runTransaction(async (t) => {
        const pool = await readPoolInTransaction(t, poolRef);
        if (!(await isPropsCommissioner(pool, request))) {
            throw new HttpsError('permission-denied', 'Only the pool commissioner can grade.');
        }
        assertHasProps(pool);
        // A grade shows every player the right answer. While cards can still
        // be bought or changed, that is the answer key handed out early.
        if (!propPicksClosed(pool, Date.now())) {
            throw new HttpsError('failed-precondition', 'Lock the pool before you grade. Picks are still open.');
        }

        const questions = poolQuestions(pool);
        const qIndex = questions.findIndex((q) => propQuestionId(q) === questionId);
        if (qIndex === -1) {
            throw new HttpsError('not-found', 'That question is not in this pool.');
        }
        const current = questions[qIndex];
        const next: PropQuestion = { ...current };
        if (mode === 'grade') {
            const optionCount = Array.isArray(current.options) ? current.options.length : 0;
            if (typeof correctOptionIndex !== 'number' || correctOptionIndex >= optionCount) {
                throw new HttpsError('invalid-argument', 'That answer is not one of the options of this question.');
            }
            // An ACCEPTED AI SUGGESTION sends `expect` (PLAN-PROPS-AI-GRADE-
            // SUGGEST §2.2): the grade is written only on the question the
            // commissioner read, and only while nobody has graded it. A
            // manual grade sends no `expect` and is not checked here.
            if (expect) {
                if (current.void === true || typeof current.correctOption === 'number') {
                    throw new HttpsError('failed-precondition', 'This question was graded while you were reading. Check it again.');
                }
                if (propQuestionFingerprint(current) !== expect.fingerprint) {
                    throw new HttpsError('failed-precondition', 'This question changed. Check it again.');
                }
                // The pool's game link must be what it was when the game was
                // read (codex r2, r3): the same stored game, or still none. A
                // link that was changed, removed or added since, refuses.
                const linkedThen = expect.linked ? expect.gameId : null;
                if (storedPoolGameId(pool) !== linkedThen) {
                    throw new HttpsError('failed-precondition', "This pool's game changed. Ask for suggestions again.");
                }
            }
            next.correctOption = correctOptionIndex;
            delete next.void;
        } else if (mode === 'void') {
            next.void = true;
            delete next.correctOption;
        } else {
            delete next.correctOption;
            delete next.void;
        }
        const updatedQuestions = [...questions];
        updatedQuestions[qIndex] = next;
        t.update(poolRef, { 'props.questions': updatedQuestions });
        return next;
    });

    const scored = await recomputePropScores(poolRef);

    await writeAuditEvent({
        poolId,
        type: 'PROP_QUESTION_GRADED',
        message: mode === 'grade'
            ? `Question Graded: "${question.text}"`
            : mode === 'void' ? `Question Voided: "${question.text}"` : `Grade Cleared: "${question.text}"`,
        severity: 'INFO',
        actor: { uid: request.auth!.uid, role: 'ADMIN', label: 'Admin' },
        payload: { questionId, action: mode, correctOptionIndex: mode === 'grade' ? correctOptionIndex : null }
    });

    return { success: true, updated: scored.cards, written: scored.written };
    },
);

// 3. Update Prop Card (a player edits their own card before lock)
export const updatePropCard = validated(
    // Card-ownership gate stays in-handler (needs the card doc).
    { schema: updatePropCardSchema, label: "updatePropCard", appCheck: "monitor" },
    async ({ poolId, cardId, answers, tiebreakerVal, cardName }, request) => {
    const userId = request.auth!.uid;
    const db = admin.firestore();
    const poolRef = db.collection('pools').doc(poolId);
    const cardRef = poolRef.collection('propCards').doc(cardId);
    const tiebreaker = parseCardTiebreaker(tiebreakerVal);
    const trimmedName = typeof cardName === 'string' ? cardName.trim().slice(0, CARD_NAME_MAX) : '';

    const card = await db.runTransaction(async (t) => {
        const pool = await readPoolInTransaction(t, poolRef);
        const cardSnap = await t.get(cardRef);
        if (!cardSnap.exists) {
            throw new HttpsError('not-found', 'Card not found.');
        }
        const cardData = cardSnap.data() as PropCard;
        if (cardData.userId !== userId) {
            throw new HttpsError('permission-denied', 'You can only edit your own cards.');
        }
        assertHasProps(pool);
        if (propPicksClosed(pool, Date.now())) {
            throw new HttpsError('failed-precondition', 'Picks are closed. Cards can no longer be changed.');
        }
        assertBilling(pool);

        const questions = poolQuestions(pool);
        const problem = validatePropAnswers(answers, questions);
        if (problem) throw new HttpsError('invalid-argument', problem);

        const finalName = trimmedName || cardData.cardName;
        t.update(cardRef, {
            answers,
            score: scorePropCard(answers, questions),
            ...(tiebreaker !== undefined ? { tiebreakerVal: tiebreaker } : {}),
            ...(finalName ? { cardName: finalName } : {}),
            updatedAt: Date.now()
        });
        return { userName: cardData.userName, cardName: finalName };
    });

    await writeAuditEvent({
        poolId,
        type: 'PROP_CARD_UPDATED',
        message: `${card.userName} updated Prop Card: ${card.cardName}`,
        severity: 'INFO',
        actor: { uid: userId, role: 'USER', label: card.userName },
        payload: { cardId, cardName: card.cardName }
    });

    return { success: true };
    },
);

// 4. The commissioner's card actions: mark paid / unpaid, delete, fix a name.
export const managePropCard = validated(
    { schema: managePropCardSchema, label: "managePropCard", appCheck: "monitor" },
    async ({ poolId, cardId, action, isPaid, userName }, request) => {
    const db = admin.firestore();
    const poolRef = db.collection('pools').doc(poolId);
    const cardRef = poolRef.collection('propCards').doc(cardId);

    // Read and write in one transaction: a "mark paid" that landed after a
    // delete would otherwise fail loudly at best, and a delete that raced a
    // purchase would leave the counts wrong.
    const done = await db.runTransaction(async (t) => {
        const pool = await readPoolInTransaction(t, poolRef);
        if (!(await isPropsCommissioner(pool, request))) {
            throw new HttpsError('permission-denied', 'Only the pool commissioner can do that.');
        }
        const cardSnap = await t.get(cardRef);
        if (!cardSnap.exists) throw new HttpsError('not-found', 'Card not found.');
        const card = cardSnap.data() as PropCard;

        if (action === 'delete') {
            t.delete(cardRef);
            t.update(poolRef, {
                // The host pool's own `entryCount` is not this callable's.
                ...(pool.type === 'PROPS' ? { entryCount: Math.max(0, count(pool.entryCount) - 1) } : {}),
                propCardCount: Math.max(0, count(pool.propCardCount) - 1),
            });
        } else if (action === 'setPaid') {
            t.update(cardRef, { isPaid: isPaid === true });
        } else {
            t.update(cardRef, { userName });
        }
        return { cardName: card.cardName, userName: card.userName, userId: card.userId };
    });

    const type = action === 'delete' ? 'PROP_CARD_DELETED' : action === 'setPaid' ? 'PROP_CARD_PAID' : 'PROP_CARD_RENAMED';
    const what = action === 'delete'
        ? 'deleted'
        : action === 'setPaid' ? (isPaid ? 'marked paid' : 'marked unpaid') : `renamed to "${userName}"`;
    await writeAuditEvent({
        poolId,
        type,
        message: `Prop Card "${done.cardName ?? cardId}" (${done.userName ?? 'Unknown'}) ${what}`,
        severity: action === 'delete' ? 'WARNING' : 'INFO',
        actor: { uid: request.auth!.uid, role: 'ADMIN', label: 'Commissioner' },
        payload: { cardId, action, cardUserId: done.userId, ...(action === 'setPaid' ? { isPaid: isPaid === true } : {}) }
    });

    return { success: true };
    },
);

// 5. The actual tiebreaker value (or null to clear it).
export const setPropTiebreakerResult = validated(
    { schema: setPropTiebreakerResultSchema, label: "setPropTiebreakerResult", appCheck: "monitor" },
    async ({ poolId, value }, request) => {
    const db = admin.firestore();
    const poolRef = db.collection('pools').doc(poolId);

    await db.runTransaction(async (t) => {
        const pool = await readPoolInTransaction(t, poolRef);
        if (!(await isPropsCommissioner(pool, request))) {
            throw new HttpsError('permission-denied', 'Only the pool commissioner can set the tiebreaker result.');
        }
        assertHasProps(pool);
        // The result decides a tie. Like a grade, it is not set while a card
        // can still be changed toward it.
        if (!propPicksClosed(pool, Date.now())) {
            throw new HttpsError('failed-precondition', 'Lock the pool before you set the tiebreaker result. Picks are still open.');
        }
        t.update(poolRef, { propTiebreakerActual: value === null ? admin.firestore.FieldValue.delete() : value });
    });

    await writeAuditEvent({
        poolId,
        type: 'PROP_TIEBREAKER_SET',
        message: value === null ? 'Tiebreaker result cleared' : `Tiebreaker result set to ${value}`,
        severity: 'INFO',
        actor: { uid: request.auth!.uid, role: 'ADMIN', label: 'Commissioner' },
        payload: { value }
    });

    return { success: true };
    },
);

/** Above this many cards a pool is reported and left for a hand repair: one transaction reads them all. */
const REPAIR_MAX_CARDS = 400;
const REPAIR_DEFAULT_LIMIT = 25;

export interface PropsPoolRepairReport {
    poolId: string;
    /** Questions that had no usable id and get one. */
    idsAssigned: number;
    /** Cards whose answers move from the old key to the new question id. */
    cardsRekeyed: number;
    /** Cards that keep an answer key no question has: they cannot be scored and need a new pick. */
    cardsUnmatched: number;
    /** Cards that lose a stored `email` / `userEmail`. */
    emailsRemoved: number;
    /** Cards whose stored score is not what the repaired questions give. */
    scoresChanged: number;
    /** The stored and the real card count, when they differ. */
    cardCount: { stored: number; actual: number } | null;
    skipped?: string;
    changed: boolean;
}

/**
 * Repair ONE pool, in one transaction: question ids and points, the card keys
 * that can be moved, the email fields that must not be on a card, and the
 * server's card count. With `apply` false it reads the same things and writes
 * nothing. Running it again on a repaired pool changes nothing.
 */
export async function repairPropsPool(poolRef: DocumentReference, apply: boolean): Promise<PropsPoolRepairReport> {
    const db = admin.firestore();
    return db.runTransaction(async (t) => {
        const report: PropsPoolRepairReport = {
            poolId: poolRef.id, idsAssigned: 0, cardsRekeyed: 0, cardsUnmatched: 0, emailsRemoved: 0, scoresChanged: 0, cardCount: null, changed: false,
        };
        const poolSnap = await t.get(poolRef);
        if (!poolSnap.exists) return { ...report, skipped: 'not found' };
        const pool = poolSnap.data() as PoolDoc;
        if (!pool.props || typeof pool.props !== 'object') return { ...report, skipped: 'no props' };
        const cards = await t.get(poolRef.collection('propCards').limit(REPAIR_MAX_CARDS + 1));
        if (cards.size > REPAIR_MAX_CARDS) return { ...report, skipped: `more than ${REPAIR_MAX_CARDS} cards` };

        const stored = poolQuestions(pool);
        const repair = repairPropQuestionIds(stored, newPropQuestionId);
        const questionsChanged = JSON.stringify(repair.questions) !== JSON.stringify(stored);
        report.idsAssigned = repair.assigned;
        const ids = new Set(repair.questions.map((q) => q.id as string));

        for (const card of cards.docs) {
            const data = card.data();
            const answers = (data.answers && typeof data.answers === 'object' ? data.answers : {}) as Record<string, unknown>;
            const next: Record<string, unknown> = {};
            let rekeyed = false;
            for (const [key, value] of Object.entries(answers)) {
                const target = !ids.has(key) && repair.rekey[key] ? repair.rekey[key] : key;
                if (target !== key) rekeyed = true;
                next[target] = value;
            }
            const unmatched = Object.keys(next).some((key) => !ids.has(key));
            if (unmatched) report.cardsUnmatched++;
            const hasEmail = 'email' in data || 'userEmail' in data;
            if (hasEmail) report.emailsRemoved++;
            if (rekeyed) report.cardsRekeyed++;
            // Every card is scored again from the repaired questions, moved or
            // not. A repair can change a question's id or its points with no
            // card key to move, and the stored score would then be one the
            // questions no longer give (codex r1).
            const score = scorePropCard(next, repair.questions);
            const scoreChanged = data.score !== score;
            if (scoreChanged) report.scoresChanged++;
            if (!rekeyed && !hasEmail && !scoreChanged) continue;
            if (apply) {
                t.update(card.ref, {
                    ...(rekeyed ? { answers: next } : {}),
                    ...(scoreChanged ? { score } : {}),
                    ...(hasEmail ? { email: admin.firestore.FieldValue.delete(), userEmail: admin.firestore.FieldValue.delete() } : {}),
                });
            }
        }

        const storedCount = typeof pool.propCardCount === 'number' ? pool.propCardCount : -1;
        if (storedCount !== cards.size) report.cardCount = { stored: storedCount, actual: cards.size };
        report.changed = questionsChanged || report.cardsRekeyed > 0 || report.emailsRemoved > 0 || report.scoresChanged > 0 || report.cardCount !== null;
        if (apply && (questionsChanged || report.cardCount !== null)) {
            t.update(poolRef, {
                ...(questionsChanged ? { 'props.questions': repair.questions } : {}),
                ...(report.cardCount !== null ? { propCardCount: cards.size } : {}),
            });
        }
        return report;
    });
}

// 6. Repair pools saved before question ids existed. SUPER_ADMIN, dry run by default.
export const repairPropsPools = validated(
    { schema: repairPropsPoolsSchema, label: "repairPropsPools", role: "SUPER_ADMIN", appCheck: "monitor" },
    async ({ dryRun, limit, poolId, startAfter }, request) => {
    const db = admin.firestore();
    const apply = dryRun === false; // dry run unless told otherwise, in so many words
    const cap = limit ?? REPAIR_DEFAULT_LIMIT;

    let refs: DocumentReference[];
    let nextStartAfter: string | null = null;
    if (poolId) {
        refs = [db.collection('pools').doc(poolId)];
    } else {
        // Stand-alone props pools, by document id, one page a run. An add-on
        // on another pool type is repaired by naming its `poolId`.
        let query = db.collection('pools').where('type', '==', 'PROPS').orderBy(admin.firestore.FieldPath.documentId()).limit(cap);
        if (startAfter) query = query.startAfter(startAfter);
        const page = await query.select().get();
        refs = page.docs.map((d) => d.ref);
        nextStartAfter = page.size === cap ? page.docs[page.size - 1].id : null;
    }

    const reports: PropsPoolRepairReport[] = [];
    for (const ref of refs) {
        reports.push(await repairPropsPool(ref, apply));
    }
    const needing = reports.filter((r) => r.changed);

    await writeAdminAudit({
        actorUid: request.auth!.uid,
        actorEmail: request.auth!.token.email,
        action: 'PROPS_POOLS_REPAIR',
        targetType: 'pool',
        targetId: poolId ?? undefined,
        metadata: {
            dryRun: !apply,
            scanned: reports.length,
            needingRepair: needing.length,
            poolIds: needing.map((r) => r.poolId).slice(0, 20).join(','),
            nextStartAfter,
        },
        status: 'success',
    });

    return { success: true, dryRun: !apply, scanned: reports.length, needingRepair: needing.length, nextStartAfter, pools: needing, skipped: reports.filter((r) => r.skipped) };
    },
);
