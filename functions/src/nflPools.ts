import * as admin from 'firebase-admin';
import { isSimPool } from './shared/testPool';
import { latestStartedWeek, rebuyWeekProblem } from './lib/survivorRebuy';
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from 'firebase-functions/v2/https';
import { writeAuditEvent, type AuditOptions } from "./audit";
import { checkBillingAccess } from "./billing";
import { writeLedgerEvent } from "./paymentLedger";
import { assertPoolOwnerOrSuperAdmin, stripPrivilegedPoolFields, computeLaunchMode, assertPaidParticipantCeiling, simRunIdForCreate, assertSeasonNotForgedSim, isPoolOwnerOrManager } from "./poolOps";
import { loadBillingConfig, resolveCouponForQuote } from "./billing";
import { validLaunchCouponCode } from "./lib/launchCoupon";
import { normalizeAddonSelection } from "./lib/launchFields";
import { assertPoolCreationAllowed, assertNotMaintenance, assertNotBannedLive } from "./lib/systemGuards";
import { isPoolType, NFL_SEASON_TYPES, type PoolType } from "./shared/poolTypes";
import { nflWeekLabel } from "./shared/nflWeekLabel";
import { sendNFLPickConfirmation, type CommittedPickSave } from "./nflPickConfirmation";
import { ensureMemberRecord, membersCol } from "./lib/memberRecord";
import { assertEntryAdmitted, assertEntryNameFree, entryCountWrite, entryHasPick, freeDefaultEntryName, ownerStateAfter, resolveOwnedEntry } from "./lib/multiEntry";
import type { MemberRecord } from "./shared/memberRecord";
import { isGameLocked as isGameLockedAt, isGameLockedForGame, effectiveLockSettings, usesWeeklyHardLock, weekLockDecision, ensureHardLockFreeze } from "./lib/effectiveLock";
import { isTerminalGame, isWeekComplete } from "./lib/weekCompletion";
import {
  validateCreateInput,
  assertNotBanned,
  billingForLaunch,
  writePoolCreationSideEffects,
} from "./lib/poolCreation";
import { normalizeCreatePayoutLists } from './lib/weeklyPayoutsGate';
import {
  NFLGame,
  NFLSurvivorPool,
  NFLPickemEntry,
  SurvivorEntry,
  MarginEntry,
} from './nflPoolTypes';
import {
  scorePickemEntry,
  validateConfidenceValues,
  validatePerGameConfidence,
  computeSurvivorWeekUpdate,
  computeMNFTiebreakerTotal,
  buildWeeklyRecap,
  scoreMarginWeek,
  sortMarginLeaderboard,
  gradePickemGames,
  gradeSurvivorWeekGame,
  gradeMarginWeekGame,
  buildStandingsRows,
  poolUsesSpreads,
  isVoidWeek,
  computeWeeklyWinners,
  type WeeklyWinnerCandidate
} from './nflScoringEngine';
import { applyFrozenTarget, effectiveWeeklyTiebreaker, frozenTiebreakTargetFor, resolveTiebreakTargetIds, sameTargetIds, tiebreakerAsksForPrediction } from './shared/nflTiebreaker';
import { computeWeeklyPrizeSnapshot, priceWeeklyPlaces, rankWeeklyPlaces, type WeeklyPrizeSnapshot } from './shared/weeklyPrizes';
import { maybeFinalizeNFLPool } from './nflFinalize';
import {
  acquireScoringLease,
  releaseScoringLease,
  fencedWrite,
  assertNoScoringInProgress,
  retryWhileScoring,
  type ScoringFence,
} from './lib/scoringLease';
import { nextEntryRevision, ENTRY_REVISION_FIELD } from './lib/entryRevision';
import { countTeamUses, effectiveMaxTeamUses, UNLIMITED_TEAM_USES } from './shared/survivorReuse';
import { isVoidedPool } from './lib/autoScoreDecisions';
import { assertPoolAcceptsPlay } from './lib/settlement';
import { resolveGameSpreads } from './lib/frozenSpreads';
import { pickSubjectName } from './lib/displayName';
import { recomputeWeekConsensus } from './consensus';
import { validated } from "./lib/validated";
import { createPoolPermissiveSchema, submitNFLPicksSchema } from "./schemas/poolCore";
import { joinNFLPoolSchema, executeSurvivorRebuySchema, scoreNFLWeekSchema } from "./schemas/nflPools";
import { confirmedAdminClaim } from "./lib/confirmedRole";
import { FREE_PLAN_PARTICIPANT_CAP, FREE_PLAN_FULL_MESSAGE } from "./shared/freePlanCap";
import { rethrowOrInternal } from "./lib/safeError";
import { stampLockRuleVersion } from "./lib/lockRuleVersion";
import { nflLockMode, confidenceSlateFor } from "./shared/nflLockMode";

/**
 * The week label a HUMAN reads — "HOF Weekend", not "Week 1".
 *
 * Every client surface has rendered these since `nflWeekLabel` was introduced,
 * but this file's result strings, errors and audit-log messages interpolated the
 * RAW importer week. So scoring the Hall of Fame game reported
 * "Week 1 scored successfully." while the button the commissioner had just
 * pressed said "Score & Recap HOF Weekend" — and on preseason weeks the two
 * numberings are genuinely OFFSET, so "Week 1" and "Preseason Week 1" are two
 * different slates. This is the one place that disagreement is most expensive.
 *
 * `seasonType` is OPTIONAL on a pool and omitting it means REGULAR season
 * (`shared/schemas/nfl.ts`), so it defaults to 2 rather than coercing to NaN —
 * the direction #319 got wrong. Matches the client's `poolSeasonType`.
 */
const weekLabelFor = (p: { seasonType?: unknown } | null | undefined, w: number): string =>
  nflWeekLabel(Number(p?.seasonType) || 2, w);

/**
 * Creates an NFL pool (Pick'em, Survivor, or Margin).
 */
export const createNFLPool = validated(
  // TARGET-NOW-PERMISSIVE (ADR-0001): see createPool. Field-level work stays
  // with stripPrivilegedPoolFields + validateCreateInput below.
  { schema: createPoolPermissiveSchema, label: "createNFLPool", appCheck: "monitor" },
  async (input, request) => {
  try {
    const uid = request.auth!.uid;
    const db = admin.firestore();

    // deep clean raw data + strip privileged/server-controlled fields
    const data = stripPrivilegedPoolFields(JSON.parse(JSON.stringify(input)));

    const { type, name, season } = data;
    if (!type || !['NFL_PICKEM', 'NFL_SURVIVOR', 'NFL_MARGIN'].includes(type)) {
      throw new HttpsError('invalid-argument', 'Invalid or missing pool type.');
    }
    // Sim harness trust anchor, computed EARLY: the kill-switch bypass keys on
    // the same STAMPED simRunId the harness callables authorize against - never
    // on transient payload fields a handler might drop (codex r1,
    // PLAN-SIM-CREATION-BYPASS). simRunIdForCreate fails closed for non-admins
    // and malformed run ids.
    // Resolved claim (Phase 3, PLAN-API-TRUST-BOUNDARY): an unconfirmed
    // SUPER_ADMIN claim is stripped to undefined, so it can no longer mint a
    // sim pool past the creation kill-switch. Every other claim (incl. BANNED,
    // which assertNotBanned below reads) passes through untouched, no read.
    const claimRole = await confirmedAdminClaim(request);
    const simRunId = simRunIdForCreate((request.data || {}) as Record<string, any>, claimRole);
    // Feature-flag + maintenance guard (server-authoritative).
    await assertPoolCreationAllowed(type, { simBypass: simRunId !== undefined });
    if (!name || !season) {
      throw new HttpsError('invalid-argument', 'Missing required fields: name, season.');
    }

    // Shared validation gate + ban check (poolType already narrowed above).
    const poolType: PoolType = isPoolType(type) ? type : 'NFL_PICKEM';
    validateCreateInput(poolType, data);
    // The envelope is persisted as given below, so the parsed shape of the two
    // payout lists is applied here explicitly (PLAN-PAYMENT-LEDGER T1; codex r4 on #470).
    normalizeCreatePayoutLists(poolType, (data as { settings?: Record<string, unknown> }).settings);
    assertNotBanned(claimRole, undefined);

    const poolRef = db.collection('pools').doc();
    const poolId = poolRef.id;
    const now = Date.now();

    // Launch billing mode (NOTES-WAVE2 A1): NFL create payloads carry no per-pool
    // player cap, so with no paid add-on this resolves to 'free' (unchanged
    // behavior); a selected paid add-on forces 'trial'. Config read fails open.
    const billingConfig = await loadBillingConfig(db);
    // Remember the wizard's coupon (PLAN-WIZARD-BUYFLOW-FIXES T3). Read from the
    // RAW request: stripPrivilegedPoolFields deliberately removes `couponCode`
    // from the persisted envelope, so only a server-validated code is stamped.
    const launchCouponCode = await validLaunchCouponCode(
      (code) => resolveCouponForQuote(db, code, { userId: uid, poolType, now }),
      (request.data as Record<string, unknown> | undefined)?.couponCode,
    );
    const launchMode = computeLaunchMode(data, billingConfig.freePlayerThreshold);

    const newPool: any = {
      ...data,
      // Season is persisted as a STRING, always. nfl_games.season is written as
      // a string by the importer, and Firestore equality is type-sensitive — so
      // a pool created with `season: 2026` (the create envelope is permissive
      // and passes the payload through) matches no games at all: every member's
      // pick submission throws NOT_FOUND, manual scoring finds no slate, and the
      // scheduled scorer's candidate query never returns it. Coercing here fixes
      // all of those at once, which querying both representations per call site
      // would not.
      season: String(season),
      id: poolId,
      createdByUid: uid,
      ownerId: uid,
      managerUid: uid,
      createdAt: now,
      updatedAt: now,
      status: 'OPEN',
      isLocked: false,
      participantIds: [uid],
      // PLAN-MULTI-ENTRY D8: liable-entry count, server-maintained from t=0.
      // The seeded host owes nothing until they play, so it starts at 0.
      entryCount: 0,
      // free or trial per server-computed launch mode (server-authoritative)
      billing: {
        // T5/D2 — a trial unlocks the add-ons the commissioner selected, so the
        // trial can actually demo what it is selling. `normalizeAddonSelection`
        // reads only explicit `true`s off the create payload.
        ...billingForLaunch(launchMode, billingConfig.trialDays, now, normalizeAddonSelection(data)),
        // Remembered wizard coupon — validated above, never redeemed here (T3).
        ...(launchCouponCode ? { couponCode: launchCouponCode } : {}),
      },
    };

    // Sim harness trust anchor (stripped from clients; SUPER_ADMIN-only stamp,
    // computed above the creation guard).
    if (simRunId) newPool.simRunId = simRunId;
    assertSeasonNotForgedSim(newPool.season, simRunId);
    // PLAN-CONFIDENCE-PER-GAME-LOCK: a new pool's stored lockMode is the truth.
    stampLockRuleVersion(newPool);

    const userRef = db.collection('users').doc(uid);

    await db.runTransaction(async (transaction) => {
      const userDoc = await transaction.get(userRef);
      if (!userDoc.exists) {
        throw new HttpsError('not-found', 'User profile not found.');
      }

      const currentRole = userDoc.data()?.role as string | undefined;
      assertNotBanned(claimRole, currentRole);

      transaction.set(poolRef, newPool);

      // managedPools + participations + POOL_CREATED activity + role upgrade
      writePoolCreationSideEffects(transaction, {
        uid,
        poolId,
        poolName: newPool.name,
        poolType,
        nowMs: now,
        currentRole,
      });

      // Seed the owner's Member Record so the commissioner is on the roster from t=0
      // (ADR 0003). Brand-new pool -> no existing record.
      ensureMemberRecord(transaction, db, poolId, uid,
        {
          userName: userDoc.data()?.name || request.auth?.token?.name || 'Host', role: 'MANAGER', poolType, present: true,
          // Hosting is not playing: owner feeOwed stays 0 until they submit an entry (ADR 0005).
          entryFee: Number(newPool.settings?.entryFee ?? 0), hasPlayableEntry: false,
        },
        null, now);
    });

    // Log creation to audit trail
    await writeAuditEvent({
      poolId: poolId,
      type: 'POOL_CREATED',
      message: `NFL Pool "${name}" (${type}) created by manager ${uid}`,
      severity: 'INFO',
      actor: { uid, role: 'ADMIN', label: 'Host' },
      payload: { name, type, season }
    });

    return { success: true, poolId };
  } catch (error: any) {
    // Expected HttpsErrors keep their code/message; anything else is logged
    // server-side and the client gets the stable generic — the message no
    // longer carries error.message (Phase 1, PLAN-API-TRUST-BOUNDARY).
    rethrowOrInternal('createNFLPool', error);
  }
  },
);

/**
 * Join an NFL Pool using a shared invite link.
 */
/**
 * Explicit member-action subject context (ADR 0006 / PLAN-NFL-SIM-HARNESS Phase 2.17).
 * Public callables pass actor === subject from request.auth; the sim harness passes
 * the SUPER_ADMIN actor plus a simulated subject — with actorRole left undefined so
 * role-based bypasses stay OFF and every gate is enforced against the subject.
 */
export interface MemberActionContext {
  actorUid: string;
  actorRole?: string;
  subjectUid: string;
  subjectName?: string;
  requestId?: string;
  /**
   * There is NO BROWSER BUNDLE behind this submission — it is server code
   * calling in (the sim harness, ADR 0006), always running the code that was
   * just deployed.
   *
   * It exists only to exempt such a caller from the tiebreak ROLLOUT guard,
   * which infers "this client is out of date" from a missing
   * `displayedTiebreakTargetIds`. The sim harness never sends one and never
   * will, so without this the guard would freeze an empty tiebreak target on
   * every simulated Monday-less week forever — permanently withholding the fix
   * from the population that most needs it (no simulator path writes
   * `settings.weeklyTiebreaker`, so every sim pool is a legacy MNF_COMBINED
   * pool). codex r2 P2.
   *
   * 🛑 ON THE CONTEXT, NEVER THE PAYLOAD. `ctx` is built only by server code;
   * the payload is client-supplied and schema-validated, so a field there would
   * let any browser assert it and walk past the guard.
   *
   * It grants NOTHING else — not membership, not a lock bypass, not
   * SUPER_ADMIN. Those key off `actorRole`, which the sim harness deliberately
   * leaves undefined.
   */
  serverSideCaller?: boolean;
}

/**
 * The two seat gates a NEW participant must pass, in one place so the explicit
 * join (`joinNFLPoolInternal`) and the implicit one (`submitNFLPicksInternal`,
 * PLAN-ADMIN-PICK-IMPLICIT-JOIN) cannot drift. `participantCount` is the roster
 * size BEFORE this joiner. Pure; exported for unit tests.
 */
export function assertJoinCapacity(
  poolData: { billing?: { status?: string; paid?: { maxPlayersAllowed?: number } } | null },
  participantCount: number,
): void {
  const billingStatus = poolData.billing?.status ?? 'free';
  if (billingStatus === 'free' && participantCount >= FREE_PLAN_PARTICIPANT_CAP) {
    // G9 — MEMBER-appropriate copy. This is the message the 11th INVITEE
    // sees, and it used to explain the platform's billing tiers to someone
    // who has no billing relationship with us: "Free Plan", "upgrade to
    // premium", "pool manager". Nothing in it told them what to do, and it
    // read as though they had done something wrong. Say what happened, whose
    // move it is, and nothing about our pricing.
    throw new HttpsError('failed-precondition', FREE_PLAN_FULL_MESSAGE);
  }
  // Paid-ceiling gate (NOTES-WAVE2 A2, PLAN 6b(iii)): a PAID pool cannot exceed
  // its purchased participant ceiling. No-op for free/trial pools.
  assertPaidParticipantCeiling(poolData.billing, participantCount);
}

/**
 * EVERY write that enrolls `uid` as a participant, staged into the caller's
 * transaction — one definition shared by the explicit join
 * (`joinNFLPoolInternal`) and the implicit one (`submitNFLPicksInternal`), so
 * the two paths cannot drift (qodo #5 on PR #686). The roster slot is returned
 * as a PATCH rather than written, so each caller can merge it into the pool
 * update it already issues (`entryCount` rides the same write). `name`/`type`
 * are coalesced to `null`: firebase-admin here does not set
 * `ignoreUndefinedProperties`, and an `undefined` field would reject the whole
 * transaction — entry and Member Record included (qodo #1).
 */
export function stageEnrollment(
  tx: admin.firestore.Transaction,
  db: admin.firestore.Firestore,
  poolId: string,
  poolData: { name?: unknown; type?: unknown },
  uid: string,
  role: string,
  joinedAt: number,
): { participantIds: admin.firestore.FieldValue } {
  tx.set(db.collection('users').doc(uid).collection('participations').doc(poolId), {
    poolId,
    joinedAt,
    name: poolData.name ?? null,
    type: poolData.type ?? null,
    role,
  }, { merge: true });
  return { participantIds: FieldValue.arrayUnion(uid) };
}

/**
 * The NFL join is the join of the three NFL season formats and of nothing
 * else (PLAN-NFL-JOIN-TYPE-GUARD). Until this check `joinNFLPoolInternal` never
 * read `type`, so a signed-in caller could pass the id of a Squares, Bracket,
 * Props or Playoff pool and be written into its `participantIds`, given a
 * Member Record with `feeOwed` stamped, and counted in `entryCount`. The
 * invitation page stopped offering that (PR #927), but a page guard is not an
 * authorization check.
 *
 * FAIL-CLOSED on a missing or unknown type: `createNFLPool` always stamps one,
 * and the rest of the repo reads a typeless pool as SQUARES. Pure and exported
 * for unit tests.
 */
export function assertNFLSeasonPool(pool: { type?: unknown } | undefined | null): void {
  const type = pool?.type;
  if (typeof type !== 'string' || !(NFL_SEASON_TYPES as readonly string[]).includes(type)) {
    throw new HttpsError('failed-precondition', 'NOT_AN_NFL_POOL: This pool is not joined here. Open the pool page to enter.');
  }
}

/**
 * Join flow, extracted verbatim from the joinNFLPool callable (auth/maintenance
 * checks stay in the wrapper — they are auth-plane concerns). Enrolls the SUBJECT:
 * participantIds, participation doc, Member Record, join audit event.
 */
export async function joinNFLPoolInternal(
  db: admin.firestore.Firestore,
  ctx: { subjectUid: string; subjectName?: string },
  poolId: string,
): Promise<{ success: true }> {
  const uid = ctx.subjectUid;

  if (!poolId) {
    throw new HttpsError('invalid-argument', 'poolId is required.');
  }

  const poolRef = db.collection('pools').doc(poolId);

  const poolSnap = await poolRef.get();
  if (!poolSnap.exists) {
    throw new HttpsError('not-found', `Pool ${poolId} not found.`);
  }

  const pool = poolSnap.data() as any;

  // Refused here, before the scoring lease, so a wrong-type call costs one read
  // and never waits on a settlement. Decided AGAIN inside the transaction, on
  // the snapshot the writes use.
  assertNFLSeasonPool(pool);

  // Lease-checked like its two siblings (PLAN-SPLIT-POT-SETTLEMENT review r1 #2):
  // a join moves `entryCount`, which a settlement's finalizer prices the pot on.
  await retryWhileScoring(() => db.runTransaction(async (transaction) => {
    await assertNoScoringInProgress(transaction, poolRef, Date.now());
    const poolDoc = await transaction.get(poolRef);
    // Member Record read (before any writes) so we can seed it without clobbering paid state.
    const memberSnap = await transaction.get(membersCol(db, poolId).doc(uid));
    // Profile first, token second (lib/displayName.ts): the profile is what the
    // person or an admin last set; the token is what Auth knew at sign-in.
    // READ IN THE TRANSACTION, so the profile is in its conflict set: a name
    // edit (and its propagation) landing between a pre-transaction read and
    // this commit would otherwise be overwritten by the captured, older value
    // (qodo #690 finding 2). A concurrent edit now retries the transaction,
    // which re-reads and stamps the newer name.
    const profileSnap = await transaction.get(db.collection('users').doc(uid));
    const joinerName = pickSubjectName(profileSnap.data()?.name, ctx.subjectName) || 'Member';
    const poolData = poolDoc.data();
    if (!poolData) throw new HttpsError('not-found', 'Pool data not found');
    // Before every branch below, the "already a participant" one included: that
    // branch creates a Member Record too (PLAN-NFL-JOIN-TYPE-GUARD).
    assertNFLSeasonPool(poolData);

    // PLAN-MULTI-ENTRY D8: `pool.entryCount` counts LIABLE entries and an
    // ordinary member's join is one — derived from the Member Records when the
    // field is absent (legacy pool), read here because reads precede writes.
    const membersForCount = typeof poolData.entryCount === 'number'
      ? null
      : (await transaction.get(membersCol(db, poolId))).docs.map(d => d.data() as Record<string, unknown>);

    // Nobody joins a pool that is over — not even an existing participant
    // re-running join: that branch can create a Member Record and move
    // `entryCount` (codex code-review r6). The only caller is the Join page.
    assertPoolAcceptsPlay(poolData);

    const participantIds = poolData.participantIds || [];
    if (participantIds.includes(uid)) {
      // Already a participant — still ensure a Member Record exists (backfill-on-touch).
      const stamp = ensureMemberRecord(transaction, db, poolId, uid,
        {
          userName: joinerName, role: 'PARTICIPANT', poolType: poolData.type, present: true,
          entryFee: Number(poolData.settings?.entryFee ?? 0),
        },
        memberSnap.exists ? (memberSnap.data() as MemberRecord) : null, Date.now());
      const countPatch = entryCountWrite(poolData, membersForCount, stamp.liabilityDelta);
      if (Object.keys(countPatch).length > 0) transaction.update(poolRef, countPatch);
      return;
    }

    assertJoinCapacity(poolData, participantIds.length);

    // 3 (moved up so its liability delta can ride the pool write below).
    // Seed the Member Record (roster + payment truth, ADR 0003) — additive.
    // feeOwed stamped at join: dues are owed from membership, not from playing (ADR 0005).
    const stamp = ensureMemberRecord(transaction, db, poolId, uid,
      {
        userName: joinerName, role: 'PARTICIPANT', poolType: poolData.type, present: true,
        entryFee: Number(poolData.settings?.entryFee ?? 0),
        // hasPlayableEntry is deliberately OMITTED. An earlier version of this
        // stamped `false` here on the reasoning that a brand-new joiner has no
        // entry — but codex pointed out this branch is selected only because the
        // uid is absent from `participantIds`, which is NOT the same as being new.
        // A legacy entry-only user rejoining lands here, and because the latch is
        // one-way, a durable `false` for them could never be corrected by any
        // later non-submit touch. Omitting it preserves the documented UNKNOWN.
      },
      memberSnap.exists ? (memberSnap.data() as MemberRecord) : null, Date.now());

    // 1 + 2. Roster slot and the user-profile participation mirror — one
    // shared definition (`stageEnrollment`), merged with the liable-entry count (D8).
    transaction.update(poolRef, {
      ...stageEnrollment(transaction, db, poolId, poolData, uid, 'PARTICIPANT', Date.now()),
      ...entryCountWrite(poolData, membersForCount, stamp.liabilityDelta),
    });
  }));

  await writeAuditEvent({
    poolId,
    type: 'POOL_STATUS_CHANGED',
    message: `User ${uid} joined NFL Pool "${pool.name}"`,
    severity: 'INFO',
    actor: { uid, role: 'USER', label: 'Participant' }
  });

  return { success: true };
}

export const joinNFLPool = validated(
  { schema: joinNFLPoolSchema, label: "joinNFLPool", appCheck: "monitor" },
  async ({ poolId }, request) => {
    await assertNotMaintenance();
    return joinNFLPoolInternal(
      admin.firestore(),
      { subjectUid: request.auth!.uid, subjectName: (request.auth!.token as { name?: string })?.name },
      poolId,
    );
  },
);

/**
 * Membership gate for pick submission (PLAN-TEST-SUITE item 11). joinNFLPool is
 * a separate callable, and before this check submitNFLPicks accepted picks from
 * ANY authenticated user — writing an entry doc keyed by their uid into a pool
 * they never joined. Pure and exported for unit tests.
 */
export function assertNFLPickMembership(
  pool: { participantIds?: unknown; ownerId?: string; managerUid?: string; createdByUid?: string },
  uid: string,
  tokenRole?: string,
): void {
  const isMember = Array.isArray(pool.participantIds) && pool.participantIds.includes(uid);
  // `ownerId` is canonical and `createdByUid` only a fallback when it is absent
  // (poolOps `isPoolOwnerOrManager`, PLAN-CO-COMMISSIONERS D3). This gate used
  // to treat the two as coequal, which admitted a stale creator on any pool
  // whose two fields disagree — harmless-ish while a pick wrote no roster slot,
  // durable membership once the implicit join landed (qodo #3 on PR #686).
  const isOwnerOrManager = isPoolOwnerOrManager(pool, uid);
  if (!isMember && !isOwnerOrManager && tokenRole !== 'SUPER_ADMIN') {
    throw new HttpsError('permission-denied', 'NOT_POOL_MEMBER: Join this pool before submitting picks.');
  }
}

/**
 * Pick submission, extracted verbatim from the submitNFLPicks callable (auth +
 * ban checks stay in the wrapper). Every gate — membership, spreads, effective
 * locks, used-teams, idempotency — is enforced against ctx.subjectUid; the
 * SUPER_ADMIN membership bypass keys off ctx.actorRole, which the sim harness
 * deliberately leaves undefined (ADR 0006).
 */
export async function submitNFLPicksInternal(
  db: admin.firestore.Firestore,
  ctx: MemberActionContext,
  payload: { poolId?: string; week?: number; picks?: any; confidence?: any; tiebreakerPrediction?: number; entryIndex?: number; entryName?: string; displayedTiebreakTargetIds?: string[] },
  // Out-param for the callable wrapper's pick confirmation email. Set to the
  // id of the entry this call WROTE; left unset on a requestId replay (a client
  // resend of a save that already landed), so a resend emails nothing. An
  // out-param rather than a new return field: the response shape is a contract
  // the client and the emulator suites compare exactly.
  committed?: CommittedPickSave,
): Promise<{ success: true }> {
  const uid = ctx.subjectUid;
  // What the attempt that COMMITTED wrote, captured inside the transaction so
  // the email describes THIS save — a read after commit could already see a
  // concurrent later save (codex r2). Reset per attempt: the body re-runs on
  // retry, and a later attempt can be a replay.
  let written: CommittedPickSave | undefined;
  // deep clean input
  const data = JSON.parse(JSON.stringify(payload || {}));
  const { poolId, week, picks, confidence, tiebreakerPrediction } = data;
  const requestId = ctx.requestId;
  // PLAN-MULTI-ENTRY T2 (D1): which of the caller's entries. Default 1 keeps
  // every existing client byte-identical — entry #1's id IS the uid.
  const entryIndex: number = Number.isInteger(data.entryIndex) && data.entryIndex >= 1 ? data.entryIndex : 1;
  const requestedEntryName: string | undefined = typeof data.entryName === 'string' ? data.entryName : undefined;
  // PLAN-WEEKLY-PRIZES §9 A6: the target the sheet displayed, if the client
  // sent one. Never stored — compared against the frozen/canonical list in-tx.
  const displayedTargetIds: string[] | undefined = Array.isArray(data.displayedTiebreakTargetIds)
    ? data.displayedTiebreakTargetIds.filter((x: unknown) => typeof x === 'string')
    : undefined;

  if (!poolId || !week || !picks) {
    throw new HttpsError('invalid-argument', 'Missing poolId, week, or picks.');
  }

  const poolRef = db.collection('pools').doc(poolId);
  const poolSnap = await poolRef.get();
  if (!poolSnap.exists) {
    throw new HttpsError('not-found', 'Pool not found.');
  }

  const pool = poolSnap.data() as any;
  
  const billingCheck = checkBillingAccess(pool.billing);
  if (!billingCheck.allowed) {
    throw new HttpsError("failed-precondition", billingCheck.reason || "Pool is locked due to billing.");
  }

  assertNFLPickMembership(pool, uid, ctx.actorRole);

  // Display name for the rows this submission writes. PROFILE FIRST, token
  // second (lib/displayName.ts). The token's `name` is minted at sign-in: it is
  // empty for the life of the token (~1h) when someone registers → joins → picks
  // in one sitting, and it is STALE after a profile edit — which is how a fixed
  // name kept reverting on the next pick (2026-09-10). `undefined` when neither
  // source has a name, so the call sites can prefer a name already stored over
  // overwriting it with the placeholder.
  // ASSIGNED INSIDE THE TRANSACTION (qodo #690 finding 2): the profile read
  // joins the transaction's conflict set, so a name edit landing between the
  // read and the commit retries the attempt instead of stamping the older
  // value over the newer propagated one. `retryWhileScoring` re-runs the
  // callback, and each run re-reads — hence `let`, refreshed per attempt.
  let subjectName: string | undefined;

  const type = pool.type;
  // MUTABLE, and refreshed at the top of every transaction attempt below. The
  // lease can bounce a submission and `retryWhileScoring` re-runs the transaction
  // up to a second later — a clock captured once out here would keep re-asserting
  // a deadline that has since passed and commit a late pick (codex r1).
  let now = Date.now();

  // 1. Fetch weekly games from firestore to validate lock-deadlines
  const gamesSnap = await db.collection('nfl_games')
    .where('season', '==', pool.season)
    .where('seasonType', '==', Number(pool.seasonType || 2))
    .where('week', '==', week)
    .get();

  // `frozen ?? working` (PLAN-NFL-SPREAD-FREEZE R1). Resolved HERE, at the load,
  // so the SPREADS_NOT_LOCKED gate below and every per-game check further down
  // read one number — the frozen one when the slate has been frozen, the working
  // `nfl_games.spread` when it has not.
  const games = await resolveGameSpreads(db, gamesSnap.docs.map(doc => doc.data() as NFLGame));
  if (games.length === 0) {
    throw new HttpsError('not-found', `No NFL games found for ${weekLabelFor(pool, week)}.`);
  }

  // 1.5 Spread Validation — ONLY for pools whose scoring consumes spreads.
  //
  // This check used to be unconditional, which meant it blocked pick submission
  // for pools that never read a spread: straight-up pick'em (the wizard's only
  // mode — it hardcodes pickMode 'STRAIGHT' and exposes no ATS control),
  // NFL_SURVIVOR, and NFL_MARGIN. A week with no betting lines therefore locked
  // out every member of every NFL pool over data none of them used. Preseason
  // made that visible — the 2026 preseason feed carries a line on 1 of 49 games
  // — but the defect was not preseason-specific.
  //
  // poolUsesSpreads lives beside the ATS branch in the scorer, so this gate
  // covers exactly the pools that need a spread to be graded correctly.
  if (poolUsesSpreads(pool)) {
    const allSpreadsLocked = games.every(g => g.spread?.locked === true);
    if (!allSpreadsLocked) {
      throw new HttpsError('failed-precondition', 'SPREADS_NOT_LOCKED: Picks cannot be submitted until all game spreads for the week are finalized and locked.');
    }
  }

  // 2. Determine lock context — single source of truth (effectiveLock helper, ADR 0004).
  // Folds in lock buffer + per-game kickoff + commissioner week override; every per-game
  // check below uses isGameLockedAt so the override is always respected.
  //
  // effectiveLockSettings applies the Survivor/Margin HARD weekly deadline: it snaps
  // the buffer to an allowed preset and drops weekLockOverrides for those types, so
  // no settings write can move their deadline to or past the first kickoff. Pick'em
  // settings pass through untouched.
  const lockSettings = effectiveLockSettings(pool.settings, type);
  // weekLockDecision also folds in the earliest-ever freeze for hard-lock pools, so
  // a commissioner cannot reopen an already-closed week by widening the buffer
  // (60 -> 5 would otherwise move the deadline 55 minutes LATER). `freezeTo` is the
  // value to persist; it is written below alongside the entry.
  const decision = weekLockDecision(
    pool as { type?: string; settings?: typeof pool.settings; hardLockByWeek?: Record<string, unknown> },
    week,
    games.map(g => g.startTime),
  );
  // Persist the freeze BEFORE enforcing the lock. If it were written only after the
  // checks passed, the first submission *after* a deadline would throw before
  // recording anything — leaving no frozen value to defend against a later buffer
  // widening, which is the reopen this exists to prevent.
  const effectiveWeekLock = decision.freezeTo !== undefined
    ? await ensureHardLockFreeze(poolRef, db.runTransaction.bind(db) as never, week, decision.lockAt)
    : decision.lockAt;
  // `effectiveWeekLock` is a fixed instant, so only the clock has to move — except
  // in a confidence pool, where a game that has left SCHEDULED closes the week
  // whatever the feed's `startTime` now says (PLAN-CONFIDENCE-PER-GAME-LOCK
  // §3.2a, codex r3): the status half never moves either.
  // STARTED (live or final) — not CANCELLED: a game cancelled before kickoff is
  // locked by itself but is no evidence the week's first kickoff happened
  // (codex r11).
  const weekStatusLocked = lockSettings.kickoffCeiling === true
    && games.some(g => g.status === 'IN_PROGRESS' || g.status === 'FINAL');
  let weekLocked = weekStatusLocked || now >= effectiveWeekLock;

  await retryWhileScoring(() => db.runTransaction(async (transaction) => {
    // Reads first (Firestore requires it) and the lease read first of all: a
    // submission must not interleave with a scoring pass, and putting the pool
    // doc in this transaction's read set also makes Firestore abort us if the
    // scorer commits while we are open.
    // Fresh clock per ATTEMPT — this body re-runs on a Firestore contention retry
    // and on a lease-busy retry, and every lock check below reads `now`.
    now = Date.now();
    written = undefined;
    weekLocked = weekStatusLocked || now >= effectiveWeekLock;
    await assertNoScoringInProgress(transaction, poolRef, now);
    // The pool doc as of THIS attempt: the max is judged against it (raise-only,
    // so a concurrent raise can only admit more) and `entryCount` is read off it.
    const poolInTx = (await transaction.get(poolRef)).data() as Record<string, any> | undefined;
    // The display name, read in THIS attempt (see the `let` above).
    subjectName = pickSubjectName((await transaction.get(db.collection('users').doc(uid))).data()?.name, ctx.subjectName);
    if (!poolInTx) throw new HttpsError('not-found', 'Pool not found.');
    // PLAN-SPLIT-POT-SETTLEMENT §2.3: a voided, closed (settled) or finalized
    // pool takes no more play. Judged on the pool AS READ IN THIS TRANSACTION.
    assertPoolAcceptsPlay(poolInTx);
    // IMPLICIT JOIN (PLAN-ADMIN-PICK-IMPLICIT-JOIN). `assertNFLPickMembership`
    // admits three kinds of caller: a participant, the owner/manager, and a
    // SUPER_ADMIN. Only the first is guaranteed to be in `participantIds`, and
    // that array is what every roster reader keys off — My Entries
    // (`ParticipantDashboard.tsx`), the participant count, reminder targets,
    // payout records and the Firestore rules. Measured 2026-09-10 on prod pool
    // ubHD4bgszL05oURYubrn: a SUPER_ADMIN who submitted picks without ever
    // calling joinNFLPool got a Member Record and an entry, but no
    // `participantIds` slot, so the pool he was PAID into was invisible to him.
    // A pick that is accepted is a membership, so this write makes the roster
    // say so. The seat gates still apply to the bypass — a super admin joins a
    // full pool exactly as any other new participant would not (§D1); the
    // owner/manager is the host and is never counted against their own ceiling.
    //
    // RE-ASSERTED AGAINST THE IN-TRANSACTION DOC (qodo #2 on PR #686). The gate
    // above ran on a snapshot read before this transaction opened. A member the
    // commissioner removes in that window is absent from `poolInTx`'s roster,
    // and reading that absence as "join" would recreate the slot, the Member
    // Record and the mirror — undoing a completed removal. So an ordinary caller
    // must still be on THIS roster; only the host and a confirmed SUPER_ADMIN may
    // be enrolled by a pick. Same precedence as the gate: `ownerId` canonical.
    assertNFLPickMembership(poolInTx, uid, ctx.actorRole);
    const rosterInTx: string[] = Array.isArray(poolInTx.participantIds) ? poolInTx.participantIds : [];
    const implicitJoin = !rosterInTx.includes(uid);
    const isHost = isPoolOwnerOrManager(poolInTx, uid);
    // Which doc is "entry n of uid" — deterministic id, owned-entries set, and
    // the auto-id fallback, all read in this transaction (lib/multiEntry.ts).
    const target = await resolveOwnedEntry(transaction, poolRef, uid, entryIndex);
    assertEntryAdmitted(poolInTx.settings, target);
    const entryRef = target.ref;
    const existingEntry = target.existing;
    // Member Record read (before any writes) for the base-dues stamp below (ADR 0005).
    const memberSnap = await transaction.get(membersCol(db, poolId).doc(uid));
    const existingMember = memberSnap.exists ? (memberSnap.data() as MemberRecord) : null;
    // D8: a legacy pool has no `entryCount`; derive it from the Member Records
    // (read now — Firestore forbids a read after a write) before incrementing.
    const membersForCount = typeof poolInTx.entryCount === 'number'
      ? null
      : (await transaction.get(membersCol(db, poolId))).docs.map(d => d.data() as Record<string, unknown>);
    // K5: the entry's display name. Explicit name (unique per owner, checked
    // against the owned set), else the stored one, else "Name #n" for a NEW
    // extra entry. Entry #1 has none by default — it shows `userName`.
    const ownerDisplayName = subjectName || existingMember?.userName || existingEntry?.userName || 'Participant';
    const entryName: string | undefined = requestedEntryName !== undefined
      ? assertEntryNameFree(requestedEntryName, target)
      : (typeof existingEntry?.entryName === 'string' ? existingEntry.entryName
        : (existingEntry === null ? freeDefaultEntryName(ownerDisplayName, entryIndex, target) : undefined));
    // The picks map as this write leaves it — `playableEntryCount` is derived
    // from post-write entry state, never from a stored counter (D2).
    let writtenPicks: Record<string, unknown> = {};

    // Idempotency: a retried submit (client resend after a lost response) whose
    // requestId already landed is a no-op success, not a duplicate write
    if (requestId && existingEntry?.lastRequestId === requestId) {
      return;
    }
    // Seat gates for the implicit join — AFTER the replay no-op above (qodo #8
    // on PR #686): a replay of a request that already landed must stay a
    // no-op success, never a capacity refusal, even for a caller whose first
    // landing predates the implicit join and left them off the roster.
    if (implicitJoin && !isHost) assertJoinCapacity(poolInTx, rosterInTx.length);

    // --- LOCK CHECKS & POOL SPECIFIC VALIDATIONS ---

    // Did this submission actually store a pick FOR THIS WEEK? Only then may the
    // `pickedWeeks` marker advance (PLAN-COMMISSIONER-BLIND-PICKS T1). Declared
    // inside the transaction body so a retry resets it.
    //
    // Two ways it can be false while the entry write still happens, both
    // pick'em-only — Survivor and Margin throw on a missing team above:
    //   1. `picks: {}`. `submitNFLPicksSchema` permits it and this handler does
    //      not require a selection, so an empty submission would otherwise mark
    //      the week and render "Hidden" for a pick nobody made (codex r2).
    //   2. keys that belong to ANOTHER week. The PER_GAME branch rejects an
    //      unknown gameId, but the weekly/confidence branch has no such loop, so
    //      a week-4 gameId submitted under week 5 would mark week 5.
    // Testing against this week's slate answers both at once.
    const weekGameIds = new Set(games.map(g => g.id));
    let committedPickForWeek = false;
    let frozenTargetWrite: Record<string, string[]> | null = null;

    if (type === 'NFL_PICKEM') {
      // The settings AS OF THIS ATTEMPT (codex r7): a manager enabling
      // confidence mode can commit between the pre-transaction read and here,
      // and Firestore then re-runs this body against the new pool doc. Reading
      // the stale copy would write a confidence entry with no weights — and the
      // confidence-mode gate would then refuse to correct the setting, because
      // that entry now holds a pick. The lock instants above were computed from
      // the pre-transaction settings, so a mode change mid-flight is refused
      // rather than applied to arithmetic done under the other mode; the
      // client's ordinary retry lands on a consistent read.
      const settings = (poolInTx.settings ?? pool.settings) as typeof pool.settings;
      // `lockRevision` covers the rest: every lock-affecting save bumps it
      // (buffer, extension, mode), so one comparison catches a deadline edit
      // that landed after the pre-transaction arithmetic (qodo #9 on #687).
      if (settings.confidenceMode !== pool.settings?.confidenceMode
          || settings.lockMode !== pool.settings?.lockMode
          || settings.lockRuleVersion !== pool.settings?.lockRuleVersion
          || (settings as { lockRevision?: number }).lockRevision !== (pool.settings as { lockRevision?: number } | undefined)?.lockRevision) {
        throw new HttpsError('aborted', 'SETTINGS_CHANGED: the pool\'s lock settings changed while your picks were being saved. Please submit again.');
      }
      // ONE rule, imported (PLAN-CONFIDENCE-PER-GAME-LOCK T2) — never restated
      // here again. A confidence pool plays weekly only while unstamped (legacy)
      // or when its lockMode says so.
      const weeklyLockMode = nflLockMode(type, settings) === 'WEEKLY';
      // D3: on a PER_GAME pool the tiebreaker prediction closes with its TARGET
      // game(s); computed inside the tiebreak block below, read after it.
      let tiebreakTargetLockedNow = false;
      // What actually lands in `weeklyTiebreakers[week]` — D3 may drop it.
      let predictionToWrite: number | undefined = tiebreakerPrediction;

      // THIS WEEK'S KEYS ONLY (codex r6 on the diff). The pick sheet hydrates the
      // entry's whole-season `picks` / `confidence` maps and sends them back on
      // every save, so a Week-2 submission carries Week-1 keys. A key outside
      // this week's slate is never validated and never written; a resent prior
      // week (even a stale draft of it) therefore cannot overwrite that week,
      // and a stray key cannot land under `merge`. Whether it is REFUSED or
      // IGNORED keeps each branch's long-standing contract:
      //   - WEEKLY tolerated any other-week key (a pick for another week's game
      //     never marked this week and never failed the save —
      //     `blindPicks.emulator.test.ts`);
      //   - PER_GAME refused an id not on this week's slate ("Game … not found"
      //     — `hofDressRehearsal`: a preseason pool must not see the
      //     regular-season slate), and still does for a key the entry has never
      //     held. A key the entry already holds is history being resent, and is
      //     ignored.
      const onlyThisWeek = <T>(map: Record<string, T>, stored: Record<string, T>): Record<string, T> => {
        const out: Record<string, T> = {};
        for (const [k, v] of Object.entries(map)) {
          if (weekGameIds.has(k)) out[k] = v;
          else if (!weeklyLockMode && stored[k] === undefined) {
            throw new HttpsError('invalid-argument', `Game ${k} not found.`);
          }
        }
        return out;
      };
      const weekPicks: Record<string, string> = onlyThisWeek(
        picks as Record<string, string>, (existingEntry?.picks ?? {}) as Record<string, string>);
      const weekWeights: Record<string, number> = settings.confidenceMode
        ? onlyThisWeek((confidence || {}) as Record<string, number>, (existingEntry?.confidence ?? {}) as Record<string, number>)
        : {};

      // FRESH STATUS FOR WHAT THIS SAVE CHANGES (qodo #5 on #687). The slate was
      // read before the transaction; a game that flips SCHEDULED → IN_PROGRESS
      // between that read and this commit is invisible to Firestore's conflict
      // detection unless its doc is read HERE. In a confidence pool "started"
      // is the whole rule, so the games whose pick or weight this save would
      // change are re-read inside the transaction (reads precede every write
      // below) and their live status overrides the pre-read copy. Straight
      // pools keep the clock rule and need no read.
      const liveById = new Map<string, NFLGame>();
      if (lockSettings.kickoffCeiling === true) {
        // The WHOLE slate, in either mode. WEEKLY: any game starting closes the
        // sheet (codex r11). PER_GAME: a game that started since the pre-read
        // and that this save does NOT touch still changes the confidence slate
        // — it becomes a MISS, which shrinks the range — so judging the sheet
        // on its stale SCHEDULED status would refuse a valid save as
        // "incomplete" (codex r12). At most the week's games, confidence pools
        // only; reads precede every write below.
        const snaps = await Promise.all(games.map(g => transaction.get(db.collection('nfl_games').doc(g.id))));
        for (const s of snaps) {
          const d = s.data() as Partial<NFLGame> | undefined;
          const base = games.find(g => g.id === s.id);
          // Status AND kickoff (codex r14): a still-SCHEDULED game rescheduled
          // since the pre-read must be judged on its new time, not the old.
          if (base && d) {
            liveById.set(s.id, {
              ...base,
              ...(typeof d.status === 'string' ? { status: d.status as NFLGame['status'] } : {}),
              ...(typeof d.startTime === 'number' ? { startTime: d.startTime } : {}),
            });
          }
        }
      }
      const live = (g: NFLGame): NFLGame => liveById.get(g.id) ?? g;
      // Started — live or final — not merely non-SCHEDULED (a cancellation is
      // not a kickoff; codex r11).
      const liveStatusLocksWeek = lockSettings.kickoffCeiling === true
        && games.some(g => { const s = live(g).status; return s === 'IN_PROGRESS' || s === 'FINAL'; });

      // PLAN-WEEKLY-PRIZES §2b / §9 A6 — freeze the week's tiebreak TARGET on
      // the first submission, once per pool-week, and hold every later
      // submission to it. The canonical list is computed HERE from the schedule
      // read for this request (`resolveTiebreakTargetIds`, the same function
      // the sheet used); a client-supplied list is only ever COMPARED, never
      // stored, so a first submitter cannot freeze a favourable game (codex r10
      // on the plan). Rejecting on mismatch is the right failure: the
      // alternative is accepting a prediction about a game the member never
      // agreed to answer — the client reloads and re-renders the sheet.
      // `NONE` freezes nothing; `MNF_COMBINED` (legacy) freezes the Monday set
      // so a later schedule change cannot re-target an in-flight week either.
      // The freeze is written even when this submission carries no prediction:
      // it is the WEEK's target, not this member's, and the next member's sheet
      // reads it.
      const tiebreakRule = effectiveWeeklyTiebreaker(poolInTx.settings as { weeklyTiebreaker?: unknown } | undefined);
      if (tiebreakerAsksForPrediction(tiebreakRule)) {
        // TWO DIFFERENT QUESTIONS, deliberately asked separately. `frozenTarget`
        // answers "does this week already have a freeze?" — the only input to
        // the write decision below. `authoritative` answers "what is this week's
        // target?", and takes the precedence rule from `applyFrozenTarget`,
        // shared with the pick sheet and the scorer.
        const frozenTarget = frozenTiebreakTargetFor(poolInTx as { frozenTiebreakTargets?: Record<string, unknown> }, week);
        const canonicalTarget = resolveTiebreakTargetIds(games, tiebreakRule);
        const authoritative = applyFrozenTarget(frozenTarget, games, tiebreakRule);
        // D3 (PLAN-CONFIDENCE-PER-GAME-LOCK): the prediction is an answer about
        // the TARGET game(s), so it closes when they do — when the week has no
        // target, when the week's last game does. Pre-existing hole: the
        // PER_GAME branch never checked it, so a member could rewrite the
        // number after Monday night kicked off.
        const targetGames = authoritative.length > 0
          ? games.filter(g => authoritative.includes(g.id))
          : [games.reduce((last, g) => (g.startTime > last.startTime ? g : last), games[0])];
        // `some`, not `every` (codex r4): a legacy MNF_COMBINED target is the SUM
        // of two Monday games, and once the first has started a member holding
        // the prediction open until the second locks would be revising a total
        // with half the outcome known.
        // Transaction-fresh status (codex r13): the target may have kicked off
        // since the pre-read, and `live()` already holds what this attempt saw.
        tiebreakTargetLockedNow = targetGames.some(g => isGameLockedForGame(now, live(g), week, lockSettings));
        // Hoisted: both the rejection below and the freeze guard further down
        // are scoped to the ONE week whose meaning this release changed.
        const noMondayGame = games.every(g => g.isMonday !== true);
        if (displayedTargetIds !== undefined && !sameTargetIds(displayedTargetIds, authoritative)) {
          throw new HttpsError('failed-precondition',
            'TIEBREAK_TARGET_STALE: the tiebreaker game shown on your sheet no longer matches the schedule for this week. Reload the page and submit again.');
        }
        // 🛑 THE INVERSE ORDERING (codex r3 P1). The freeze guard below covers a
        // stale client submitting FIRST. This covers the other order: a CURRENT
        // sheet submitted first and froze the fallback game, and a member on a
        // stale bundle then submits. Their sheet rendered no tiebreaker card, so
        // they send no `displayedTiebreakTargetIds` — which skips the staleness
        // check above, because there is nothing to compare — and the freeze
        // guard cannot help, because the week is already frozen. Their entry
        // would be saved with no prediction and lose any tied week to the
        // members who were asked.
        //
        // Refusing is SAFE here in a way it would not be in general: this state
        // is only reachable AFTER a current client submitted, which proves the
        // new frontend is live, so "reload and submit again" actually gets them
        // a sheet that asks the question. Silently accepting is the only option
        // that costs them the week.
        //
        // Scoped exactly as the freeze guard is — legacy `MNF_COMBINED`, no
        // Monday game, non-empty FROZEN target. A pre-#452 client on any other
        // week sends no displayed list either and must keep working, and a week
        // frozen EMPTY has nothing to miss. The sim harness is exempt for the
        // same reason as below.
        if (frozenTarget !== undefined && frozenTarget.length > 0
            && displayedTargetIds === undefined && tiebreakRule === 'MNF_COMBINED'
            && noMondayGame && ctx.serverSideCaller !== true) {
          throw new HttpsError('failed-precondition',
            'TIEBREAK_TARGET_STALE: this week now has a tiebreaker game and your pick sheet is out of date. Reload the page and submit again.');
        }
        // Freeze even an EMPTY canonical list: "no target this week" is a
        // state that must not change under members who already submitted
        // (qodo #9 on #452).
        if (frozenTarget === undefined) {
          // 🛑 THE ROLLOUT WINDOW — a submission that never saw the new target
          // must not introduce it (codex r1 on PLAN-TIEBREAKER-MONDAYLESS).
          //
          // Functions and the www frontend deploy SEPARATELY (CLAUDE.md §3:
          // Coolify is a manual trigger), so for a while the server knows about
          // the Monday-less fallback and a member's loaded bundle does not. That
          // member's legacy MNF_COMBINED sheet renders no tiebreaker card, sends
          // no prediction and no `displayedTiebreakTargetIds`. If this froze the
          // fallback game anyway, the next member to reload WOULD see the card,
          // answer it, and take any tied week outright — `computeWeeklyWinners`
          // DROPS a leader with no prediction as soon as one leader has one.
          // That is exactly the harm the freeze exists to prevent, arriving
          // through a code change instead of a schedule change.
          //
          // Deploying the frontend first is not an escape: a new sheet sends the
          // fallback id, an old server resolves `[]`, and every submission is
          // refused with TIEBREAK_TARGET_STALE.
          //
          // So: on the ONE week whose meaning this release changed — a legacy
          // MNF_COMBINED pool with no Monday game — a caller that did not take
          // part in the handshake freezes what the PREVIOUS release would have
          // frozen, `[]`. Nobody in that week is asked, and a tied week is
          // shared. Self-expiring: a current sheet always sends the list when it
          // asks, so once the frontend is deployed this branch stops firing.
          //
          // `ctx.serverSideCaller` is exempt: the sim harness has no browser
          // bundle to be stale and never sends a displayed list, so without the
          // exemption this would withhold the fallback from every simulated
          // Monday-less week permanently — and every simulator pool is a legacy
          // MNF_COMBINED pool, because no simulator path writes
          // `settings.weeklyTiebreaker` (codex r2 P2).
          const introducesNewQuestion =
            tiebreakRule === 'MNF_COMBINED' && noMondayGame
            && displayedTargetIds === undefined && ctx.serverSideCaller !== true;
          frozenTargetWrite = {
            [`frozenTiebreakTargets.${week}`]: introducesNewQuestion ? [] : canonicalTarget,
          };
        }
      }

      if (weeklyLockMode) {
        if (weekLocked || liveStatusLocksWeek) {
          throw new HttpsError('failed-precondition', 'WEEK_LOCKED: All picks in weekly lock pools are locked.');
        }

        // Validate unique confidence set if enabled
        if (settings.confidenceMode) {
          const confResult = validateConfidenceValues(weekPicks, weekWeights, games);
          if (!confResult.valid) {
            throw new HttpsError('invalid-argument', confResult.error ?? 'Invalid confidence values.');
          }
        }
      } else {
        // PER_GAME lock checks — status-aware in a confidence pool, where a game
        // that has left SCHEDULED is locked whatever the clock says
        // (PLAN-CONFIDENCE-PER-GAME-LOCK §3.2a).
        const lockedNow = (g: NFLGame) => isGameLockedForGame(now, live(g), week, lockSettings);
        for (const [gameId, pickedTeam] of Object.entries(weekPicks)) {
          const game = games.find(g => g.id === gameId);
          if (!game) throw new HttpsError('invalid-argument', `Game ${gameId} not found.`);
          const oldPick = existingEntry?.picks?.[gameId];
          if (lockedNow(game) && oldPick !== pickedTeam) {
            throw new HttpsError('failed-precondition', `GAME_LOCKED: Pick for game ${gameId} is locked.`);
          }
        }

        // PER_GAME confidence (PLAN-CONFIDENCE-PER-GAME-LOCK §3.2, D2): a locked
        // game's WEIGHT is as immutable as its pick, and the merged sheet — what
        // the entry holds after this write — is judged as a whole over the
        // confidence slate (a CANCELLED game nobody picked is not in it).
        if (settings.confidenceMode) {
          const submittedWeights: Record<string, number> = weekWeights;
          const storedPicks = (existingEntry?.picks ?? {}) as Record<string, string>;
          const storedWeights = (existingEntry?.confidence ?? {}) as Record<string, number>;
          // Every weight key names a game in THIS week's slate (codex r1 #7):
          // the schema allows an independent map, and a stray key would be
          // written under merge and never validated again.
          for (const gameId of Object.keys(submittedWeights)) {
            if (!weekGameIds.has(gameId)) throw new HttpsError('invalid-argument', `Game ${gameId} not found.`);
          }
          // The slate first: a weight on a game that is not in play (a CANCELLED
          // game nobody picked) is a clearer refusal than "locked".
          const slate = confidenceSlateFor(games, storedPicks, lockedNow, storedWeights);
          const slateSet = new Set(slate.slateIds);
          for (const gameId of Object.keys(submittedWeights)) {
            if (!slateSet.has(gameId)) {
              throw new HttpsError('invalid-argument', `Game ${gameId} is not in play this week.`);
            }
          }
          // Locked weight — whether or not a pick was sent alongside it.
          for (const game of games) {
            const sent = submittedWeights[game.id];
            if (sent !== undefined && lockedNow(game) && sent !== storedWeights[game.id]) {
              throw new HttpsError('failed-precondition', `CONFIDENCE_LOCKED: Confidence for game ${game.id} is locked.`);
            }
          }
          const merged = { picks: {} as Record<string, string>, confidence: {} as Record<string, number> };
          for (const id of slate.slateIds) {
            const p = picks[id] ?? storedPicks[id];
            if (p !== undefined) merged.picks[id] = p;
            const w = submittedWeights[id] ?? storedWeights[id];
            if (w !== undefined) merged.confidence[id] = w;
          }
          const openIds = new Set(games.filter(g => !lockedNow(g)).map(g => g.id));
          const confResult = validatePerGameConfidence(merged, slate, openIds);
          if (!confResult.valid) {
            throw new HttpsError('invalid-argument', confResult.error ?? 'Invalid confidence values.');
          }
        }

        // D3: once the tiebreak target has locked, a prediction the member
        // already holds cannot CHANGE (refused, so they know); a prediction they
        // never recorded cannot be recorded now (dropped, not refused — their
        // open picks still save, and the number never lands). An unchanged
        // resend is fine — the sheet always sends the number it holds.
        // `goldenArc` submits a first pick on an open Sunday game with the
        // Monday target already live; refusing the whole save there would block
        // a valid pick over a number that is simply not taken.
        if (tiebreakerPrediction !== undefined && tiebreakTargetLockedNow) {
          const stored = existingEntry?.weeklyTiebreakers?.[week];
          if (stored !== undefined && tiebreakerPrediction !== stored) {
            throw new HttpsError('failed-precondition',
              'TIEBREAK_LOCKED: the tiebreaker game has started, so the prediction can no longer be changed.');
          }
          if (stored === undefined) predictionToWrite = undefined;
        }
      }

      // Update Pick'em Entry. NOTE: `confidence` must be spread conditionally —
      // a literal `undefined` field crashes the Firestore serializer (this project
      // deliberately does NOT set ignoreUndefinedProperties), which made EVERY
      // submission to a non-confidence pick'em pool throw INTERNAL. Pre-existing;
      // found by the first real-path Golden Scenario (PLAN-NFL-SIM-HARNESS Phase 2)
      // — same bug class as the weekly-recap P0 in PR #152.
      const pickemEntry: NFLPickemEntry = {
        id: entryRef.id,
        poolId,
        ownerUid: uid,
        entryIndex,
        ...(entryName ? { entryName } : {}),
        userName: subjectName || existingEntry?.userName || 'Participant',
        picks: { ...(existingEntry?.picks || {}), ...weekPicks },
        // The MERGED map, explicitly: the validator judged `stored ∪ submitted`,
        // so that is what gets persisted. Relying on `{ merge: true }` to
        // deep-merge the nested map would leave a weight the client dropped as
        // stale (locked, changed, unsaved) at the mercy of the merge semantics —
        // and a locked weight that vanished would score that pick 0 (codex r5).
        ...(settings.confidenceMode && confidence
          ? { confidence: { ...((existingEntry?.confidence ?? {}) as Record<string, number>), ...weekWeights } }
          : {}),
        weeklyTiebreakers: {
          ...(existingEntry?.weeklyTiebreakers || {}),
          ...(predictionToWrite !== undefined ? { [week]: predictionToWrite } : {})
        },
        totalScore: existingEntry?.totalScore ?? 0,
        submittedAt: now,
        paidStatus: existingEntry?.paidStatus ?? 'UNPAID'
      };

      transaction.set(entryRef, {
        ...pickemEntry,
        ...(requestId ? { lastRequestId: requestId } : {}),
        // Per-entry watermark, advanced INSIDE this transaction so a submission
        // that commits after the scorer read entries still changes the week
        // fingerprint and forces one more pass (lib/entryRevision.ts).
        [ENTRY_REVISION_FIELD]: nextEntryRevision((existingEntry as any)?.[ENTRY_REVISION_FIELD]),
      }, { merge: true });

      committedPickForWeek = Object.keys(weekPicks).length > 0;
      writtenPicks = pickemEntry.picks;
      // Confidence: the merged map when this save wrote one; otherwise the
      // `merge: true` set leaves the stored map in place, so report that.
      written = {
        entryId: entryRef.id,
        ...(entryName ? { entryName } : {}),
        picks: pickemEntry.picks,
        confidence: pickemEntry.confidence ?? (existingEntry?.confidence as Record<string, number> | undefined) ?? null,
        tiebreaker: pickemEntry.weeklyTiebreakers?.[week] ?? null,
      };

    } else if (type === 'NFL_SURVIVOR') {
      const survivorEntry = (existingEntry as SurvivorEntry) || {
        id: entryRef.id,
        poolId,
        ownerUid: uid,
        entryIndex,
        userName: subjectName || 'Participant',
        status: 'ALIVE',
        strikesUsed: 0,
        rebuysUsed: 0,
        usedTeams: [],
        picks: {},
        exemptWeeks: [],
        submittedAt: now,
        paidStatus: 'UNPAID'
      };

      if (survivorEntry.status === 'ELIMINATED') {
        throw new HttpsError('failed-precondition', 'ELIMINATED: Eliminated players cannot submit picks.');
      }

      const teamPicked = picks[week]; // Keyed by week index e.g. week 1
      if (!teamPicked) {
        throw new HttpsError('invalid-argument', 'Missing Survivor team selection.');
      }

      // Check reuse — against every OTHER week, not this one.
      //
      // `usedTeams` is a season-long ledger that already contains this week's
      // own saved pick, so re-submitting the same team (a member double-checking
      // their pick, or a client retry) came back TEAM_ALREADY_USED about a pick
      // that was safely in — reported to them as a FAILED SAVE. The write path
      // below has always known to exclude it; only the guard did not, so the two
      // disagreed about what "used" means. One definition now, computed once and
      // used by both.
      //
      // TRI-MODE (PLAN-SURVIVOR-PARITY-SCORING Phase 2). At `maxTeamUses`
      // absent or 1 this is today's `usedTeams`-authority code, byte-for-byte —
      // a legacy entry whose seeded ledger diverges from its `picks` must keep
      // behaving exactly as it does now. Only a pool that actually configured a
      // different limit counts the `picks` map, because a Set cannot represent
      // "picked twice".
      const maxTeamUses = effectiveMaxTeamUses(pool.settings);
      const usedElsewhere = survivorEntry.usedTeams.filter(t => t !== survivorEntry.picks?.[week]);
      if (maxTeamUses === 1) {
        if (usedElsewhere.includes(teamPicked)) {
          throw new HttpsError('invalid-argument', `TEAM_ALREADY_USED: You have already picked the ${teamPicked} this season.`);
        }
      } else if (maxTeamUses !== UNLIMITED_TEAM_USES) {
        const uses = countTeamUses(survivorEntry.picks, week)[teamPicked] ?? 0;
        if (uses >= maxTeamUses) {
          throw new HttpsError(
            'invalid-argument',
            `TEAM_ALREADY_USED: You have already picked the ${teamPicked} ${maxTeamUses} time${maxTeamUses === 1 ? '' : 's'} this season.`,
          );
        }
      }

      // Validate team is playing and not on bye
      const game = games.find(g => g.homeTeam.abbreviation === teamPicked || g.awayTeam.abbreviation === teamPicked);
      if (!game) {
        throw new HttpsError('invalid-argument', `TEAM_NOT_PLAYING: The ${teamPicked} are not playing in ${weekLabelFor(pool, week)}.`);
      }

      // HARD weekly lock, derived from the pool TYPE (not settings.lockMode) so a
      // settings write that omits or changes lockMode cannot reopen picks mid-week.
      const isWeeklyLock = usesWeeklyHardLock(type) || pool.settings?.lockMode === 'WEEKLY';
      if (isWeeklyLock && weekLocked) {
        throw new HttpsError('failed-precondition', 'WEEK_LOCKED: Survivor picks are locked for this week.');
      }

      const isGameLocked = isGameLockedAt(now, game.startTime, week, lockSettings);
      const oldPick = survivorEntry.picks?.[week];
      if (!isWeeklyLock && isGameLocked && oldPick !== teamPicked) {
        throw new HttpsError('failed-precondition', `GAME_LOCKED: The game for ${teamPicked} has already locked.`);
      }

      // Update used teams and selections. At the default limit `usedElsewhere`
      // is the same set the reuse guard above tested — deliberately reused
      // rather than recomputed, because two copies of "every week except this
      // one" is what let the guard and the write disagree in the first place.
      //
      // Under reuse that remove-then-re-add rewrite is WRONG (it assumes one
      // use per team): KC picked in weeks 1 and 2, then week 1 changed to BUF,
      // would strip KC from the ledger despite the week-2 pick still standing.
      // So derive the ledger from the resulting picks map instead — the same
      // derivation `proxyPick` uses.
      survivorEntry.picks[week] = teamPicked;
      survivorEntry.usedTeams = maxTeamUses === 1
        ? [...new Set([...usedElsewhere, teamPicked])]
        : [...new Set(Object.values(survivorEntry.picks))];
      committedPickForWeek = true;   // the guard above threw on a missing team
      survivorEntry.submittedAt = now;
      // Heal-on-touch: an entry created while the token carried no name is stuck at
      // "Participant" forever otherwise — this branch reuses the existing entry and
      // never revisits the field. Never downgrades a stored name to the placeholder.
      survivorEntry.userName = subjectName || survivorEntry.userName || 'Participant';

      writtenPicks = survivorEntry.picks;
      written = { entryId: entryRef.id, ...(entryName ? { entryName } : {}), picks: { ...survivorEntry.picks } as Record<string, string> };
      transaction.set(entryRef, {
        ...survivorEntry,
        entryIndex,
        ...(entryName ? { entryName } : {}),
        ...(requestId ? { lastRequestId: requestId } : {}),
        [ENTRY_REVISION_FIELD]: nextEntryRevision((existingEntry as any)?.[ENTRY_REVISION_FIELD]),
      }, { merge: true });

    } else if (type === 'NFL_MARGIN') {
      const marginEntry = (existingEntry as MarginEntry) || {
        id: entryRef.id,
        poolId,
        ownerUid: uid,
        entryIndex,
        userName: subjectName || 'Participant',
        picks: {},
        usedTeams: [],
        weeklyScores: {},
        seasonTotal: 0,
        negativeBurden: 0,
        positiveWeeks: 0,
        bestWeek: 0,
        submittedAt: now,
        paidStatus: 'UNPAID'
      };

      const teamPicked = picks[week];
      if (!teamPicked) {
        throw new HttpsError('invalid-argument', 'Missing Margin team selection.');
      }

      // Check single-pick reuse — against every OTHER week. Twin of the
      // Survivor guard above; see that comment for the full reasoning.
      const usedElsewhere = marginEntry.usedTeams.filter(t => t !== marginEntry.picks?.[week]);
      if (usedElsewhere.includes(teamPicked)) {
        throw new HttpsError('invalid-argument', `TEAM_ALREADY_USED: You have already picked the ${teamPicked} this season.`);
      }

      // Validate team playing
      const game = games.find(g => g.homeTeam.abbreviation === teamPicked || g.awayTeam.abbreviation === teamPicked);
      if (!game) {
        throw new HttpsError('invalid-argument', `TEAM_NOT_PLAYING: The ${teamPicked} are not playing in ${weekLabelFor(pool, week)}.`);
      }

      // HARD weekly lock, derived from the pool TYPE — see the Survivor branch.
      const isWeeklyLock = usesWeeklyHardLock(type) || pool.settings?.lockMode === 'WEEKLY';
      if (isWeeklyLock && weekLocked) {
        throw new HttpsError('failed-precondition', 'WEEK_LOCKED: Margin picks are locked for this week.');
      }

      const isGameLocked = isGameLockedAt(now, game.startTime, week, lockSettings);
      const oldPick = marginEntry.picks?.[week];
      if (!isWeeklyLock && isGameLocked && oldPick !== teamPicked) {
        throw new HttpsError('failed-precondition', `GAME_LOCKED: The game for ${teamPicked} has already locked.`);
      }

      // Same set the guard tested — reused, not recomputed.
      marginEntry.picks[week] = teamPicked;
      marginEntry.usedTeams = [...new Set([...usedElsewhere, teamPicked])];
      committedPickForWeek = true;   // the guard above threw on a missing team
      marginEntry.submittedAt = now;
      // Heal-on-touch — twin of the Survivor line above.
      marginEntry.userName = subjectName || marginEntry.userName || 'Participant';

      writtenPicks = marginEntry.picks;
      written = { entryId: entryRef.id, ...(entryName ? { entryName } : {}), picks: { ...marginEntry.picks } as Record<string, string> };
      transaction.set(entryRef, {
        ...marginEntry,
        entryIndex,
        ...(entryName ? { entryName } : {}),
        ...(requestId ? { lastRequestId: requestId } : {}),
        [ENTRY_REVISION_FIELD]: nextEntryRevision((existingEntry as any)?.[ENTRY_REVISION_FIELD]),
      }, { merge: true });
    }

    // Base-dues stamp (ADR 0005 Phase 4): submitting a playable entry starts fee
    // liability — this is the moment a seeded owner's feeOwed upgrades 0 -> fee,
    // and it heals records that predate the feeOwed field (fill-on-touch).
    // PLAN-MULTI-ENTRY D2: the owner's post-write state — how many of their
    // entries hold a pick, and the id → {index, name} roster — counted from the
    // entry docs in this transaction (the doc just written included).
    const ownerState = ownerStateAfter(target.owned, {
      id: entryRef.id, entryIndex, ...(entryName ? { entryName } : {}), hasPick: entryHasPick({ picks: writtenPicks }),
    });
    const stamp = ensureMemberRecord(transaction, db, poolId, uid, {
      userName: subjectName || existingMember?.userName || 'Participant',
      role: existingMember?.role ?? (pool.ownerId === uid ? 'MANAGER' : 'PARTICIPANT'),
      poolType: type,
      present: true,
      entryFee: Number(poolInTx.settings?.entryFee ?? 0),
      playableEntryCount: ownerState.playableEntryCount,
      entries: ownerState.entries,
      // Only a submission that actually stored a pick starts fee liability
      // (PLAN-EMPTY-SUBMISSION-FEE, Q1–Q3). `picks: {}` is schema-legal on a
      // pick'em pool and reaches here; passing `true` unconditionally upgraded a
      // seeded MANAGER's feeOwed 0 -> fee for a pick nobody made. Survivor and
      // Margin throw on a missing team before this line, so for them the
      // predicate is always true and nothing changes. One predicate, shared
      // with `pickedWeek` below, so the latch and the marker cannot disagree.
      hasPlayableEntry: committedPickForWeek,
      // Pick marker (PLAN-COMMISSIONER-BLIND-PICKS T1). Rides the write that is
      // already here, in the same transaction as the entry, so the marker can
      // never disagree with the pick it describes. `undefined` when this
      // submission stored no pick for this week — see committedPickForWeek.
      ...(committedPickForWeek ? { pickedWeek: week } : {}),
    }, existingMember, now);
    // D8: `pool.entryCount` counts LIABLE entries — moved by exactly what this
    // write changed about the member's liability (0 on an ordinary resubmit).
    const countPatch = entryCountWrite(poolInTx, membersForCount, stamp.liabilityDelta);
    // The implicit join rides the SAME pool write as the count, in the same
    // transaction as the entry and the Member Record: the roster can never say
    // "member" without the entry, or hold the entry without saying "member".
    // `arrayUnion` is idempotent, so a retry that re-runs this body is safe.
    const poolPatch = {
      ...countPatch,
      ...(implicitJoin
        ? stageEnrollment(transaction, db, poolId, poolInTx, uid, existingMember?.role ?? (isHost ? 'MANAGER' : 'PARTICIPANT'), now)
        : {}),
    };
    if (Object.keys(poolPatch).length > 0) transaction.update(poolRef, poolPatch);
    // Only a submission that actually PLAYED the week freezes its target — an
    // empty / wrong-week submission (schema-valid, PLAN-EMPTY-SUBMISSION-FEE)
    // must not pin a target before any real entrant has one (codex r3 on #452).
    if (frozenTargetWrite && committedPickForWeek) transaction.update(poolRef, frozenTargetWrite);
    // 🛑 K11's apply step is GONE (PLAN-MULTI-ENTRY-DUES D6). Adding an entry no
    // longer mirrors UNPAID onto the member's OTHER entries and no longer writes
    // a `MARKED_UNPAID` line: they paid for those entries, and this one is
    // simply unpaid. `ensureMemberRecord` still moves the member's stored
    // SUMMARY to UNPAID in this same transaction — that half had to survive.
  }));

  // Fully-open live consensus (2026-07-09): refresh this pool's week immediately so the crowd
  // split updates on every submit, not at kickoff. Idempotent full-week recompute; non-fatal so
  // a consensus hiccup never fails the pick submission.
  try {
    await recomputeWeekConsensus(db, String(pool.season), Number(pool.seasonType || 2), Number(week), Date.now());
  } catch (e) {
    console.error('[submitNFLPicks] consensus recompute failed:', e);
  }

  if (committed && written) Object.assign(committed, written);
  return { success: true };
}

/**
 * Securely submits picks for an NFL Pool with strict server-side kickoff lock checks.
 */
export const submitNFLPicks = validated(
  // Shape enforced at the gate; membership/spread/lock/used-teams gates stay
  // in submitNFLPicksInternal (also driven by the sim harness, ADR 0006).
  { schema: submitNFLPicksSchema, label: "submitNFLPicks", appCheck: "monitor" },
  async (input, request) => {
    await assertNotBannedLive(request.auth!.uid);
    const token = request.auth!.token as { name?: string; role?: string };
    const db = admin.firestore();
    const committed: CommittedPickSave = {};
    const result = await submitNFLPicksInternal(
      db,
      {
        actorUid: request.auth!.uid,
        // Unconfirmed SUPER_ADMIN claims stripped (Phase 3) — feeds
        // assertNFLPickMembership's admin bypass. Ordinary members pay no
        // extra read (confirmedAdminClaim short-circuits on the claim).
        actorRole: await confirmedAdminClaim(request),
        subjectUid: request.auth!.uid,
        subjectName: token?.name,
        requestId: input.requestId,
      },
      input,
      committed,
    );
    // Pick confirmation email (nflPickConfirmation.ts). Only here — a member
    // saving their own picks — never in the Internal, which proxy picks and
    // the sim harness also drive. Built from what the transaction WROTE, not
    // the input: the server merges earlier picks and can drop a submitted
    // tiebreaker (codex r1). Never throws; a requestId replay leaves
    // `committed` empty and sends nothing.
    if (committed.entryId) {
      await sendNFLPickConfirmation(db, {
        uid: request.auth!.uid,
        poolId: input.poolId,
        week: input.week,
        saved: committed,
      });
    }
    return result;
  },
);

/**
 * Survivor rebuy, extracted verbatim from the executeSurvivorRebuy callable
 * (auth check stays in the wrapper). Enforced against ctx.subjectUid.
 */
export async function executeSurvivorRebuyInternal(
  db: admin.firestore.Firestore,
  ctx: MemberActionContext,
  payload: { poolId?: string; week?: number; entryIndex?: number },
): Promise<{ success: true }> {
  const uid = ctx.subjectUid;
  const { poolId, week } = payload || {};
  // PLAN-MULTI-ENTRY D3: each entry is its own Survivor life — a rebuy names one.
  const entryIndex = Number.isInteger(payload?.entryIndex) && (payload!.entryIndex as number) >= 1 ? (payload!.entryIndex as number) : 1;

  if (!poolId || !week) {
    throw new HttpsError('invalid-argument', 'poolId and week are required.');
  }

  const poolRef = db.collection('pools').doc(poolId);
  const poolSnap = await poolRef.get();
  if (!poolSnap.exists) {
    throw new HttpsError('not-found', 'Pool not found.');
  }

  const pool = poolSnap.data() as NFLSurvivorPool;
  if (pool.type !== 'NFL_SURVIVOR') {
    throw new HttpsError('invalid-argument', 'Rebuys are only applicable to Survivor pools.');
  }

  const settings = pool.settings;
  
  // 1. Verify Deadline cutoff
  if (week > settings.rebuyDeadlineWeek) {
    throw new HttpsError('failed-precondition', `PAST_DEADLINE: Rebuys are blocked after week ${settings.rebuyDeadlineWeek}.`);
  }
  // ...and against the week the season is really in, because `week` is the
  // caller's. A simulated pool has no real calendar, so it skips this half.
  const startedWeek = isSimPool(pool)
    ? null
    : await latestStartedWeek(db, pool.season, Number((pool as { seasonType?: number }).seasonType ?? 2), Date.now());
  const facts = { week, rebuyDeadlineWeek: settings.rebuyDeadlineWeek, latestStartedWeek: startedWeek };
  const closed = rebuyWeekProblem({ ...facts, eliminatedWeek: null });
  if (closed) throw new HttpsError('failed-precondition', closed);

  const memberRef = membersCol(db, poolId).doc(uid);
  const rebuyAmt = settings.rebuyCost ?? settings.entryFee ?? 0;
  let rebuyEntryId = uid;

  await retryWhileScoring(() => db.runTransaction(async (transaction) => {
    // Same mutex as pick submission: a rebuy flips ELIMINATED → ALIVE and wipes
    // the strike ledger, so interleaving it with a scoring pass that is writing
    // strikes from a pre-rebuy snapshot re-eliminates the player who just paid.
    await assertNoScoringInProgress(transaction, poolRef, Date.now());
    // PLAN-SPLIT-POT-SETTLEMENT §2.3: a voided, closed (settled) or finalized
    // pool takes no more play. Judged on the pool AS READ IN THIS TRANSACTION.
    assertPoolAcceptsPlay((await transaction.get(poolRef)).data());
    // Entry n of uid (lib/multiEntry.ts) — a rebuy never CREATES an entry.
    const target = await resolveOwnedEntry(transaction, poolRef, uid, entryIndex);
    const entryRef = target.ref;
    // Member Record read (before writes) so rebuy dues land on the roster (ADR 0003).
    const memberSnap = await transaction.get(memberRef);
    if (!target.existing) {
      throw new HttpsError('not-found', 'Participant entry not found.');
    }
    rebuyEntryId = entryRef.id;

    const entry = target.existing as SurvivorEntry;
    if (entry.status !== 'ELIMINATED') {
      throw new HttpsError('failed-precondition', 'NOT_ELIMINATED: Player is still alive.');
    }

    // 2. Verify Limit
    if (entry.rebuysUsed >= settings.maxRebuys) {
      throw new HttpsError('failed-precondition', `MAX_REBUYS_EXCEEDED: You have reached the limit of ${settings.maxRebuys} rebuys.`);
    }
    const wrongWeek = rebuyWeekProblem({ ...facts, eliminatedWeek: entry.eliminatedWeek });
    if (wrongWeek) throw new HttpsError('failed-precondition', wrongWeek);

    // 3. Reset strikes, increment rebuysUsed, retain previously used teams.
    // strikeWeeks is the per-week strike ledger scoreNFLWeek recomputes
    // strikesUsed from — a rebuy wipes both together.
    transaction.update(entryRef, {
      status: 'ALIVE',
      strikesUsed: 0,
      strikeWeeks: [],
      // Rescoring a week at/before the rebuy must not re-strike a player who
      // bought back in — scoreNFLWeek skips strike recomputation for weeks
      // <= lastRebuyWeek.
      lastRebuyWeek: week,
      rebuysUsed: entry.rebuysUsed + 1,
      eliminatedWeek: null,
      // A rebuy is an entry mutation like any other — without the bump the
      // scorer's fingerprint is unchanged and the revived entry is skipped.
      [ENTRY_REVISION_FIELD]: nextEntryRevision((entry as any)[ENTRY_REVISION_FIELD]),
    });

    // 4. Add rebuy dues to the Member Record so Dues Expected reflects them.
    if (memberSnap.exists) {
      transaction.set(memberRef, { rebuyOwed: (memberSnap.data()?.rebuyOwed || 0) + rebuyAmt }, { merge: true });
    } else {
      transaction.set(memberRef, {
        uid, poolId,
        userName: entry.userName || ctx.subjectName || 'Participant',
        role: 'PARTICIPANT', paidStatus: 'UNPAID', joinedAt: Date.now(), rebuyOwed: rebuyAmt,
      }, { merge: false });
    }
  }));

  await writeAuditEvent({
    poolId,
    type: 'SURVIVOR_REBUY',
    message: `Participant ${uid} successfully purchased Survivor Rebuy #${week}`,
    severity: 'INFO',
    actor: { uid, role: 'USER', label: 'Participant' },
    payload: { week }
  });

  // Money event: rebuy adds dues owed to the commissioner — record it where
  // the member can see it, with amount and timestamp
  const rebuyAmount = settings.rebuyCost ?? settings.entryFee ?? undefined;
  await writeLedgerEvent(db, poolId, {
    type: 'REBUY_DUE',
    uid,
    entryId: rebuyEntryId,
    amount: typeof rebuyAmount === 'number' ? rebuyAmount : undefined,
    note: `Survivor rebuy (week ${week})`,
    actorUid: uid,
  });

  return { success: true };
}

/**
 * Triggers a Survivor rebuy/buy-back for an eliminated participant.
 */
export const executeSurvivorRebuy = validated(
  { schema: executeSurvivorRebuySchema, label: "executeSurvivorRebuy", appCheck: "monitor" },
  async (input, request) => {
    const token = request.auth!.token as { name?: string; role?: string };
    return executeSurvivorRebuyInternal(
      admin.firestore(),
      {
        actorUid: request.auth!.uid,
        // The rebuy internal does not consult actorRole today; resolved anyway
        // (Phase 3) so no MemberActionContext ever carries an unconfirmed
        // SUPER_ADMIN into a helper that might grow a bypass.
        actorRole: await confirmedAdminClaim(request),
        subjectUid: request.auth!.uid,
        subjectName: token?.name,
      },
      input,
    );
  },
);

/**
 * What a scoring pass did. Every field is reported on dry runs too — including
 * `standings`, the rows the pass WOULD have published. A dry run that only
 * returned counts would be unverifiable (the count is one row per entry either
 * way); the rows are what make a dry-run trial evidence rather than a claim.
 */
export interface ScoreWeekResult {
  success: true;
  message: string;
  dryRun: boolean;
  /** Whether this pass ran under the mid-week reveal/finalization safeguards. */
  provisional: boolean;
  pickemScored: number;
  survivorScored: number;
  marginScored: number;
  aliveCount: number;
  standings: ReturnType<typeof buildStandingsRows>;
  standingsWritten: boolean;
  recapWritten: boolean;
  /**
   * The finalize check THREW. Finalization is best-effort and deliberately does
   * not fail the scoring pass, which means a season-completing pass can leave a
   * pool unfinalized with nothing to say so — and the backstop sweep is disabled
   * by default. Surfaced so a scheduled caller can decline to record this pass as
   * settled and retry it. `false` also covers "finalize declined cleanly" (season
   * not complete yet), which is the normal mid-season answer, not a failure.
   */
  finalizeFailed: boolean;
  /**
   * Another scoring pass held the fenced lease, so this one did nothing at all —
   * nothing read, nothing written. Distinct from a failure: it is the mutex
   * working. A caller must NOT record this pass as settled; retry later.
   */
  leaseBusy: boolean;
  /**
   * The pool was VOIDED (cancelled / closed out / archived) by the time the lease
   * was held, so this pass did nothing at all. Every caller filters retired pools
   * from its own candidate snapshot, but `cancelPool` takes no lease and can
   * commit in the gap — and `maybeFinalizeNFLPool` only notices cancellation
   * AFTER the entry/standings/recap/audit writes, so it cannot undo them.
   * Like `leaseBusy`, this is nothing-happened, not a failure — but unlike it,
   * retrying will never help.
   */
  poolRetired: boolean;
}

export interface ScoreWeekOptions {
  pool: any;
  games: NFLGame[];
  // Reuses the audit contract's actor so an invalid role fails to compile —
  // the scheduled scorer will pass a SYSTEM actor here.
  actor: AuditOptions['actor'];
  dryRun?: boolean;
  provisional?: boolean;
  /** Injectable clock — the lock gates below are time-dependent. */
  now?: number;
}

// ---------------------------------------------------------------------------
// PLAN-WEEKLY-PRIZES §3 — the Weekly Winners List and the frozen weekly prize
// ---------------------------------------------------------------------------

/**
 * How many weeks this pool's season has — the divisor of the weekly pot (D5).
 * `pool.weeksInSeason` when present (frozen at creation — a later PR writes it
 * from the wizard); else derived ONCE from `nfl_games` for the pool's season +
 * season type and frozen into the recap snapshot with the pot, so a published
 * week's figure never moves even if the schedule import changes later.
 * Undefined when the schedule is empty (nothing to price against).
 */
async function weeksInSeasonFor(db: admin.firestore.Firestore, pool: any): Promise<number | undefined> {
  const stored = pool?.weeksInSeason;
  if (Number.isInteger(stored) && stored >= 1) return stored;
  const snap = await db.collection('nfl_games')
    .where('season', '==', pool.season)
    .where('seasonType', '==', Number(pool.seasonType || 2))
    .select('week')
    .get();
  const weeks = new Set<number>();
  for (const d of snap.docs) {
    const w = Number((d.data() as { week?: unknown }).week);
    if (Number.isInteger(w) && w >= 1) weeks.add(w);
  }
  return weeks.size > 0 ? weeks.size : undefined;
}

/**
 * What the recap carries for the week's places and prize, computed from the
 * pool doc AS READ IN THE RECAP'S FENCED TRANSACTION (`freshPool`) — never the
 * pre-lease snapshot, so a settings edit that committed during the pass is
 * either frozen in or frozen out, but never half-seen. Never throws.
 *
 * `frozen`: the prior recap's `weeklyPrize` — a snapshot, `null` (published
 * UNPRICED — SEASON mode / no pot at first publication, an explicit sentinel
 * so a later mode/fee edit cannot retroactively price an already-published
 * week), or `undefined` (never published by this feature). Anything but
 * `undefined` is reused verbatim (§3b-i).
 */
export function weeklyPlacesPublication(
  freshPool: any,
  week: number,
  candidates: WeeklyWinnerCandidate[],
  voidWeek: boolean,
  frozen: WeeklyPrizeSnapshot | null | undefined,
  entryDocCount: number,
  derivedWeeksInSeason: number | undefined,
): {
  recap: { weeklyPlaces?: ReturnType<typeof rankWeeklyPlaces>; weeklyPrize?: WeeklyPrizeSnapshot | null; weeklyPlacesError?: string };
  /**
   * Set when the divisor was DERIVED (the pool has no `weeksInSeason`): frozen
   * on the pool doc in the same fenced write as the recap (D5), so every later
   * week of this pool prices against the SAME divisor even if the schedule
   * import changes (codex r1 on the step-4 PR).
   */
  poolPatch?: { weeksInSeason: number };
} {
  try {
    if (voidWeek || candidates.length === 0) return { recap: {} };
    const ranked = rankWeeklyPlaces(candidates);
    let snapshot: WeeklyPrizeSnapshot | null | undefined = frozen;
    let poolPatch: { weeksInSeason: number } | undefined;
    if (snapshot === undefined) {
      // First publication: compute from the in-tx pool. A3: `pool.entryCount`
      // (server-maintained since multi-entry T2), derived by counting entry
      // docs when a legacy pool lacks the field. D5: `pool.weeksInSeason` when
      // present, else the schedule-derived count (frozen on the pool below).
      const entryCount = Number.isInteger(freshPool?.entryCount) && freshPool.entryCount >= 0 ? freshPool.entryCount : entryDocCount;
      const storedWeeks = Number.isInteger(freshPool?.weeksInSeason) && freshPool.weeksInSeason >= 1 ? freshPool.weeksInSeason as number : undefined;
      const weeks = storedWeeks ?? derivedWeeksInSeason;
      const mode = freshPool?.settings?.payoutMode;
      if ((mode === 'WEEKLY' || mode === 'HYBRID') && weeks === undefined) {
        // A priced mode with no divisor is NOT "unpriced" — it is "cannot price
        // yet" (the schedule query was skipped or failed, or the mode changed
        // during this pass — codex r4). Fail closed WITHOUT the null sentinel so
        // the next pass prices it.
        return { recap: { weeklyPlaces: ranked, weeklyPlacesError: 'WEEKS_UNKNOWN' } };
      }
      snapshot = computeWeeklyPrizeSnapshot(freshPool?.settings ?? {}, entryCount, weeks, Date.now()) ?? null;
      if (snapshot && storedWeeks === undefined) poolPatch = { weeksInSeason: snapshot.weeksInSeason };
    }
    if (snapshot === null) return { recap: { weeklyPlaces: ranked, weeklyPrize: null } };
    const priced = priceWeeklyPlaces(ranked, snapshot);
    return { recap: { weeklyPlaces: priced.rows, weeklyPrize: snapshot }, poolPatch };
  } catch (e) {
    const code = e instanceof Error ? (e.message.split(':')[0] || 'WEEKLY_PLACES_ERROR') : 'WEEKLY_PLACES_ERROR';
    console.warn(`[scoreNFLWeek] weekly places not published for ${freshPool?.id ?? '?'} week ${week}: ${code}`, e);
    return { recap: { weeklyPlacesError: code } };
  }
}

/**
 * Scores one NFL week, extracted verbatim from the scoreNFLWeek callable. Auth,
 * the ACTIVE_GAMES gate and the pool/games reads stay in the wrapper — the pool
 * doc and the week's slate are passed IN so a caller that already holds them
 * (the callable today, the scheduled scorer next) never reads them twice.
 *
 * `opts.dryRun` computes every grade and the standings projection and writes
 * NOTHING (the deep-sweep dry-run contract): no entry writes, no standings, no
 * pool markers, no recap, no audit events, no finalize check. The counts still
 * come back, so a dry pass reports what a live pass would have done.
 *
 * `opts.actor` threads audit attribution — without it the extraction would lose
 * the caller identity the inline scorer took from `request.auth`.
 *
 * `opts.provisional` is the whole "this is a live mid-week pass" behavior, and
 * defaults to `false` so every pre-existing caller is byte-identical. When true:
 *  1. Penalties are gated on the WEEKLY lock, not on the pass running, and a made
 *     pick stays untouched until its own picked game concludes.
 *  2. Only concluded, lock-closed games are graded — including the per-week
 *     summary counts, since a raw pick count leaks how many still-open picks each
 *     member has already submitted.
 *  3. No `scoredWeeks`/`scoredThroughWeek` markers and no `maybeFinalizeNFLPool`,
 *     so a mid-week pass on a season's last slate cannot finalize it.
 *  4. No weekly recap (its create trigger fires AI trash-talk, and the later
 *     complete pass would only UPDATE the doc, so it would never refire on
 *     complete standings) and no `SCORE_FINALIZED` audit.
 * `standings/current` IS still written — live standings are the point.
 *
 * CONCURRENCY (PR-B′). A live pass takes the fenced scoring lease for the whole
 * pool before it writes anything, and every write asserts that lease inside its
 * own committing transaction. This is the single point where all scorers
 * serialize, so no caller can forget to. A pass that finds the lease held returns
 * `leaseBusy: true` having read and written NOTHING.
 */
/**
 * The label a recap callout shows for one entry (PLAN-MULTI-ENTRY §0b.4).
 * `entryName ?? userName` — the same rule every row surface uses, so "Sharp of
 * the Week" names the entry that earned it rather than a player who holds two.
 */
function entryLabel(entry: { userName?: string; entryName?: string }): string {
  return (typeof entry.entryName === 'string' && entry.entryName) ? entry.entryName : (entry.userName ?? '');
}

export async function scoreNFLWeekInternal(
  db: admin.firestore.Firestore,
  poolId: string,
  week: number,
  opts: ScoreWeekOptions,
): Promise<ScoreWeekResult> {
  // A dry run writes nothing, so it needs no mutex — and taking one would park a
  // real scoring pass behind a report.
  if (opts.dryRun) return scoreWeekPass(db, poolId, week, opts, undefined);

  // Every scorer goes through here — the scheduled job, the manual "Score Week"
  // button, and (next) the reconciliation drain — so acquiring the lease at this
  // single point is what makes the mutex hold across all of them. Two passes
  // reading the same stale entries would each REPLACE whole weeklyPoints /
  // weeklyScores maps, and the later commit would silently lose the other's work.
  //
  // The lease uses the WALL clock, deliberately not `opts.now`. `opts.now` is the
  // injectable SCORING clock — the auto-scorer captures it once per run and
  // passes the same value to every pool it processes in sequence. A run that has
  // been working for longer than the lease TTL would otherwise write a lease that
  // is already expired, and the first fenced write (which compares against the
  // real clock) would throw FENCE_LOST and score nothing for every pool after
  // that point. Found by codex r1.
  const fence = await acquireScoringLease(db, poolId, Date.now());
  if (!fence) {
    return {
      success: true,
      message: 'Another scoring pass is already running for this pool; nothing was written.',
      dryRun: false, provisional: opts.provisional ?? false,
      pickemScored: 0, survivorScored: 0, marginScored: 0, aliveCount: 0,
      standings: [], standingsWritten: false, recapWritten: false,
      finalizeFailed: false, leaseBusy: true, poolRetired: false,
    };
  }
  try {
    // RE-READ the pool now that the lease is held (codex r2).
    //
    // `opts.pool` was fetched by the caller BEFORE the lease existed, so an
    // `extendWeekDeadline` could have committed in between: it correctly saw no
    // live lease, wrote the override and bumped `lockRevision` — and the fence
    // captured the ALREADY-BUMPED revision, so the revision backstop never fires.
    // Grading from the stale doc would then treat a finished game as revealable
    // and publish it while the newly accepted override keeps picks open. Once the
    // lease is held no further extension can commit, so this one read is the
    // point at which the snapshot becomes trustworthy.
    //
    // Only the POOL is re-read, not the slate: a stale `games` snapshot can only
    // be older, and older can only UNDER-reveal (a game not yet seen as terminal),
    // which is the safe direction. Restated ESPN scores are the reconciliation
    // tier's job (§5b), not this fence's.
    const fresh = (await db.collection('pools').doc(poolId).get()).data();
    if (!fresh) return await scoreWeekPass(db, poolId, week, opts, fence);

    // The same gap, for the other lifecycle write (codex r5). `cancelPool` takes
    // no lease, so it can void the pool between the caller's candidate read and
    // this one. Every caller filters retired pools from its OWN snapshot and
    // `maybeFinalizeNFLPool` only checks cancellation after the writes — this is
    // the one point where the answer is trustworthy, so the refusal belongs here
    // rather than in any single caller.
    if (isVoidedPool(fresh)) {
      return {
        success: true,
        message: 'This pool has been voided; nothing was scored.',
        dryRun: false, provisional: opts.provisional ?? false,
        pickemScored: 0, survivorScored: 0, marginScored: 0, aliveCount: 0,
        standings: [], standingsWritten: false, recapWritten: false,
        finalizeFailed: false, leaseBusy: false, poolRetired: true,
      };
    }

    // `provisional` is derived by the CALLER from the same pre-lease snapshot, and
    // it gates finalization — `scoredWeeks`, `maybeFinalizeNFLPool`, the weekly
    // recap. An override that landed in the gap makes the week incomplete, so a
    // `provisional: false` computed from the stale doc would finalize a week whose
    // pick window is open. Re-derived here, and only ever made MORE provisional:
    // OR-ing preserves a caller (or a test) that deliberately forced it on, and
    // withholding is always the safe direction.
    const provisional = (opts.provisional ?? false)
      || !isWeekComplete(fresh, week, opts.games, opts.now ?? Date.now());
    return await scoreWeekPass(db, poolId, week, { ...opts, pool: fresh, provisional }, fence);
  } finally {
    // Best-effort: a failed release only means the lease expires on its own TTL,
    // which is what the expiry is for. Throwing here would mask the real error.
    await releaseScoringLease(db, poolId, fence).catch((e) => {
      console.warn(`[scoreNFLWeek] lease release failed for ${poolId}:`, e);
    });
  }
}

/**
 * One scoring pass, under a fence when it writes. `fence === undefined` means a
 * dry run: no lease, no writes, no assertions.
 */
async function scoreWeekPass(
  db: admin.firestore.Firestore,
  poolId: string,
  week: number,
  opts: ScoreWeekOptions,
  fence: ScoringFence | undefined,
): Promise<ScoreWeekResult> {
  const { pool, games, actor, dryRun = false, provisional = false, now = Date.now() } = opts;
  const poolRef = db.collection('pools').doc(poolId);
  // Every `fence!` below is safe exactly because of this line. Asserted rather
  // than assumed: a future refactor that reached the write path without a lease
  // would otherwise fence nothing and look fine.
  if (!dryRun && !fence) {
    throw new Error('scoreWeekPass: a writing pass requires a scoring fence.');
  }

  const lockSettings = effectiveLockSettings(pool?.settings, pool?.type);
  // Status-aware in a confidence pool (PLAN-CONFIDENCE-PER-GAME-LOCK §3.2a):
  // a FINAL game whose feed `startTime` moved later is still closed, so its
  // result is gradable and revealable — the same predicate the submit path uses.
  const gameLockClosed = (g: NFLGame) => isGameLockedForGame(now, g, week, lockSettings);
  const revealed = (g: NFLGame) => isTerminalGame(g) && gameLockClosed(g);

  // Pick'em grades off this set. On a complete pass it IS `games`, so nothing
  // changes; on a provisional pass it withholds both un-concluded games and
  // concluded-but-still-unlocked ones (the Pick'em override case).
  const gradableGames = provisional ? games.filter(revealed) : games;

  // The weekly deadline for penalty purposes — hard-lock aware (frozen value
  // wins for Survivor/Margin). Read-only: persisting the freeze belongs to the
  // submission path, not to the scorer.
  const weekLockAt = weekLockDecision(
    pool as { type?: string; settings?: typeof pool.settings; hardLockByWeek?: Record<string, unknown> },
    week,
    games.map(g => g.startTime),
  ).lockAt;
  const weekLockPassed = now >= weekLockAt;

  /**
   * Is this entry's week ready to be written on a provisional pass?
   *
   * Two distinct holds, and conflating them is the bug this guards:
   *  - NO PICK: the penalty (Survivor strike / Margin -14) is due at the WEEKLY
   *    LOCK, not merely because a pass fired. The scorer's candidate window
   *    reaches 2h before kickoff, so a pass can run while the pick window is
   *    still open — striking then eliminates a member whose valid pick
   *    submitNFLPicks would afterwards reject as ELIMINATED.
   *  - MADE PICK: the engines do NOT skip a non-terminal picked game —
   *    computeSurvivorWeekUpdate reports `survived: true` and scoreMarginWeek
   *    returns null (→ 0). Writing that would publish an unplayed pick as a
   *    survival or a 0 margin that flips when the game ends.
   */
  const weeklyPickReady = (pick: string | undefined): boolean => {
    if (!provisional) return true;
    // NOTHING about a hard-locked week is due before its deadline — not the
    // no-pick penalty, and not a made pick either. The second half matters for
    // one case: ESPN can mark a game CANCELLED days BEFORE kickoff, which makes
    // it terminal while the pick window is still wide open. Grading it would
    // publish a VOID survival / a 0 margin into member-readable standings —
    // revealing that member's pick — for a pick they can still change, and the
    // value would then flip. For a game that reached a normal FINAL this check
    // is already satisfied (its kickoff has passed, and the weekly lock sits a
    // buffer BEFORE the earliest kickoff), so it costs nothing in the normal
    // path.
    if (!weekLockPassed) return false;
    if (!pick) return true;
    const g = games.find(
      gm => gm.homeTeam.abbreviation === pick || gm.awayTeam.abbreviation === pick,
    );
    return !!g && isTerminalGame(g);
  };

  let pickemScored = 0;
  let survivorScored = 0;
  let marginScored = 0;

  // 2. Fetch all entries
  const entriesSnap = await poolRef.collection('entries').get();
  if (entriesSnap.empty) {
    return {
      success: true, message: 'No entries to score.', dryRun, provisional,
      pickemScored: 0, survivorScored: 0, marginScored: 0, aliveCount: 0,
      standings: [], standingsWritten: false, recapWritten: false,
      finalizeFailed: false, leaseBusy: false, poolRetired: false,
    };
  }

  // Staged, chunked writes — a transaction caps at 500 ops (400 entries + the
  // pool doc's own lease renewal stays well inside it), so pools with >500
  // entries would throw on commit and score nobody.
  //
  // These are TRANSACTIONS rather than plain batches because the fence has to be
  // asserted in the same commit as the data (lib/scoringLease.ts): a separate
  // "do I still hold the lease?" check before a `batch.commit()` is a TOCTOU race
  // — a newer pass can take the lease in between, and the stale writes land
  // anyway. A lost fence throws `aborted` out of here and aborts the whole pass,
  // deliberately: continuing would write grades computed against settings the
  // fence just invalidated.
  let staged: Array<[admin.firestore.DocumentReference, any]> = [];
  // Dry runs never stage a write; they record what WOULD have been written so
  // the two re-read passes below (Margin ranks, standings projection) still see
  // this week's numbers instead of last week's stale committed ones.
  const stagedDry = new Map<string, any>();
  const commitStaged = async () => {
    if (staged.length === 0) return;
    const chunk = staged;
    staged = [];
    await fencedWrite(db, poolRef, fence!, (tx) => {
      for (const [ref, data] of chunk) tx.update(ref, data);
    });
  };
  const stage = async (ref: admin.firestore.DocumentReference, data: any) => {
    if (dryRun) {
      stagedDry.set(ref.path, { ...(stagedDry.get(ref.path) || {}), ...data });
      return;
    }
    staged.push([ref, data]);
    if (staged.length >= 400) await commitStaged();
  };
  const flushBatch = async () => {
    if (dryRun) return;
    await commitStaged();
  };
  // Post-write view of the entries. Live: re-read (authoritative, unchanged).
  // Dry: the pre-read docs with the staged updates merged over them.
  const readScoredEntries = async (): Promise<any[]> => {
    if (dryRun) {
      return entriesSnap.docs.map(d => ({
        ...(d.data() as any),
        ...(stagedDry.get(d.ref.path) || {}),
        id: d.id,
      }));
    }
    const snap = await poolRef.collection('entries').get();
    return snap.docs.map(d => ({ ...(d.data() as any), id: d.id }));
  };

  // Recaps highlighting metrics
  // PLAN-MULTI-ENTRY D4 — the recap callouts name an ENTRY, not a player.
  // `uid` stays the owner (it is the payee side of the recap and every reader
  // treats it as a person), `entryId` identifies the row, and `name` is
  // `entryName ?? userName` so a two-entry player's two rows are told apart on
  // the card. Without the name change a recap reading "Kevin" would be true of
  // both his entries and identify neither.
  let sharpUser: { uid: string; entryId: string; name: string; val: number } | null = null;
  let closestTie: { uid: string; entryId: string; name: string; diff: number } | null = null;

  // WEEKLY WINNER candidates (PLAN-WEEKLY-TIEBREAKERS §8). One per SCORED entry
  // for the types that have a weekly score — Pick'em and Margin. Survivor has
  // no week to win, so it contributes none and the recap gains no field.
  //
  // This is the list `sharpUser` above should always have been: `sharpUser`
  // keeps only the running maximum with a strict `>`, so it silently awards
  // every TIED week to whichever entry Firestore iterated first. Collecting the
  // candidates lets `computeWeeklyWinners` apply the pool's chosen tiebreaker
  // and, when that cannot separate them, say SHARED instead of picking one.
  const winnerCandidates: WeeklyWinnerCandidate[] = [];

  // The tiebreaker TARGET, under this pool's rule (`settings.weeklyTiebreaker`,
  // absent ⇒ MNF_COMBINED — the historical behaviour, no migration). Resolved
  // only once the game(s) it names are FINAL; mid-Monday admin scoring stays
  // provisional and a rescore recomputes it.
  const tiebreakerRule = effectiveWeeklyTiebreaker(pool?.settings as { weeklyTiebreaker?: unknown } | undefined);
  // The FROZEN target wins over the live schedule (PLAN-WEEKLY-PRIZES §2b): set
  // by the week's first submission, so a flex move or a postponement after
  // members submitted cannot re-point their prediction. Absent (a week nobody
  // has submitted for yet, or a pool from before the freeze existed) → the
  // canonical resolution from the current schedule, exactly as before.
  const frozenTarget = frozenTiebreakTargetFor(pool as { frozenTiebreakTargets?: Record<string, unknown> } | undefined, week);
  const mnfTotalScore = computeMNFTiebreakerTotal(games, tiebreakerRule, frozenTarget);

  // Survivor tracking
  let aliveCount = 0;
  const pendingStrikeAudits: Array<{ userName: string }> = [];

  for (const doc of entriesSnap.docs) {
    const entryRef = doc.ref;

    if (pool.type === 'NFL_PICKEM') {
      const entry = doc.data() as NFLPickemEntry;
      const { points, correctCount } = scorePickemEntry(entry, gradableGames, pool);

      const weeklyPoints = { ...(entry.weeklyPoints || {}), [week]: points };
      const totalScore = Object.values(weeklyPoints).reduce((sum, p) => sum + p, 0);

      // Persist the real per-week W-L (correct/total) that scorePickemEntry already computes
      // and previously discarded — makes accuracy truthful (ADR 0004). resultsVersion lets the
      // Phase E per-user aggregate recompute idempotently. Per-game graded outcomes + pick
      // mode added by ADR 0005 (written post-final only — reveal-safe; rescore overwrites).
      // Counted over the GRADABLE set, not the whole slate. buildStandingsRows
      // copies `total` into member-readable standings/current, so on a
      // provisional pass a raw slate count would tell every member how many
      // still-open picks each rival has already submitted — a reveal hole even
      // though the grades themselves are lock-safe.
      const picksThisWeek = gradableGames.filter(g => !!entry.picks?.[g.id]).length;
      const weeklyResults = {
        ...((entry as any).weeklyResults || {}),
        [week]: {
          correct: correctCount,
          total: picksThisWeek,
          points,
          mode: pool.settings?.pickMode === 'ATS' ? 'ATS' : 'STRAIGHT',
          games: gradePickemGames(entry, gradableGames, pool),
        },
      };

      await stage(entryRef, {
        weeklyPoints,
        totalScore,
        weeklyResults,
        resultsVersion: (((entry as any).resultsVersion) || 0) + 1,
      });
      pickemScored++;

      // Sharp calculation
      if (!sharpUser || points > sharpUser.val) {
        sharpUser = { uid: entry.ownerUid, entryId: doc.id, name: entryLabel(entry), val: points };
      }

      // Tiebreaker
      if (mnfTotalScore !== null) {
        const prediction = entry.weeklyTiebreakers?.[week] ?? 0;
        const diff = Math.abs(prediction - mnfTotalScore);
        if (!closestTie || diff < closestTie.diff) {
          closestTie = { uid: entry.ownerUid, entryId: doc.id, name: entryLabel(entry), diff };
        }
      }

      // Weekly-winner candidate — ONLY for entries that actually played this
      // week. `picksThisWeek` counts this week's gradable slate, so a member who
      // never submitted contributes nothing.
      //
      // ⚠️ THE GATE IS NOT COSMETIC. Without it every non-submitter enters at 0
      // points, and on a week where the real players also finish at 0 — or on a
      // pool with no usable tiebreak target — the "winners" would be everybody
      // who did not play, listed as a shared win. Margin has always gated its
      // sharp line for this reason (`if (pick && ...)`, below); Pick'em's
      // equivalent was missing here. (codex P1, round 1 on the implementation.)
      //
      // The diff is deliberately NOT the `?? 0` one above: `closestTiebreaker`
      // is a trivia callout where coercing a missing guess to 0 merely makes
      // that member lose, but this diff DECIDES the week. A member who never
      // answered must be ABSENT, not sitting on an invented prediction of 0
      // that a low-scoring Monday could turn into a WIN.
      // (PLAN-WEEKLY-TIEBREAKERS §8c; codex P1, plan round 11.)
      if (picksThisWeek > 0) {
        const ownPrediction = entry.weeklyTiebreakers?.[week];
        winnerCandidates.push({
          entryId: doc.id,
          userId: entry.ownerUid,
          userName: entry.userName,
          ...(typeof entry.entryName === 'string' && entry.entryName ? { entryName: entry.entryName } : {}),
          points,
          ...(mnfTotalScore !== null && typeof ownPrediction === 'number'
            ? { tiebreakDiff: Math.abs(ownPrediction - mnfTotalScore) }
            : {}),
        });
      }

    } else if (pool.type === 'NFL_SURVIVOR') {
      const entry = doc.data() as SurvivorEntry;

      // Mid-week hold: nothing is written for this entry's week until its
      // penalty is actually due (weekly lock passed) or its own pick concluded.
      if (!weeklyPickReady(entry.picks?.[week])) {
        if (entry.status !== 'ELIMINATED') aliveCount++;
        continue;
      }

      // The FULL slate is passed on purpose — checkAutoSurviveExemption derives
      // "teams playing this week" from it, so a filtered list would invent an
      // exemption for a member whose only remaining teams simply have not
      // kicked off yet.
      // Idempotent per-(entry, week) recompute — set semantics, revive-capable
      // on rescore, rebuy-aware, strike audit deduped. See
      // computeSurvivorWeekUpdate for the full contract.
      const result = computeSurvivorWeekUpdate(entry, week, games, pool);

      if (!result.skipped) {
        // ADR 0004/0005: per-week scored outcome + per-pick game record, idempotent
        // (rescore overwrites this week's key), versioned for the profile recompute.
        const struckThisWeek = result.update.strikeWeeks.includes(week);
        const game = gradeSurvivorWeekGame(entry, week, games, struckThisWeek);
        const weeklyResults = {
          ...((entry as any).weeklyResults || {}),
          [week]: {
            survived: !struckThisWeek,
            strike: struckThisWeek,
            ...(game ? { game } : {}),
          },
        };
        await stage(entryRef, {
          ...result.update,
          weeklyResults,
          resultsVersion: (((entry as any).resultsVersion) || 0) + 1,
        });
        survivorScored++;
      }
      if (result.alive) aliveCount++;

      // BUFFERED, not written here. An audit event cannot participate in the
      // fenced transaction (different collection, its own writer), and a strike
      // audit is the one artifact a retry cannot un-write — so it is emitted only
      // after the entry writes it describes have actually committed under the
      // fence. A pass that loses the lease throws out of the flush below and
      // never reaches this, which is the point.
      if (result.strikeIsNew && !dryRun) {
        pendingStrikeAudits.push({ userName: entry.userName });
      }

    } else if (pool.type === 'NFL_MARGIN') {
      const entry = doc.data() as MarginEntry;
      const pick = entry.picks[week];
      let weekScore = 0;

      // Same mid-week hold as Survivor: the -14 is due at the weekly lock, and a
      // made pick must not be published as a 0 that flips when its game ends.
      if (!weeklyPickReady(pick)) continue;

      if (pick) {
        const res = scoreMarginWeek(pick, games);
        // `null` means NOT READY — an unplayed game, or a FINAL the feed
        // reported no scores for (NFL7-3). `?? 0` would write a fabricated 0
        // into weeklyScores and the season total.
        //
        // ⚠️ UNREACHABLE BY CONSTRUCTION, and said out loud rather than left to
        // look tested. Its mutation SURVIVES: `weeklyPickReady` above already
        // drops a made pick whose game is not terminal, and a non-provisional
        // pass requires `isWeekComplete`, which now requires every game to be
        // terminal — so `res` cannot be null here today. It is kept as the local
        // restatement of the contract `scoreMarginWeek` documents, because the
        // thing standing between this line and a fabricated 0 is a guard in a
        // different function that a refactor could narrow. No test pins it; the
        // tested guards are `weeklyPickReady` and `scoreMarginWeek` itself.
        if (res === null) continue;
        weekScore = res;
      } else if (isVoidWeek(games)) {
        // Nothing to submit: every game of the week was cancelled (NFL7-2). The
        // -14 punishes not showing up for a game, and there was none. 0 is also
        // what a member who DID pick a cancelled game receives, so the two cases
        // agree rather than diverging.
        weekScore = 0;
      } else {
        // Auto-Strike / Non-submission in Margin counts as -14 (standard heavy burden penalty)
        weekScore = -14;
      }

      const weeklyScores = { ...(entry.weeklyScores || {}), [week]: weekScore };
      const seasonTotal = Object.values(weeklyScores).reduce((sum, s) => sum + s, 0);

      // Compute negative burden
      const negativeBurden = Object.values(weeklyScores)
        .filter(s => s < 0)
        .reduce((sum, s) => sum + Math.abs(s), 0);

      // Positive weeks count
      const positiveWeeks = Object.values(weeklyScores).filter(s => s > 0).length;

      // Best single week
      const bestWeek = Object.values(weeklyScores).length > 0 ? Math.max(...Object.values(weeklyScores)) : 0;

      // ADR 0004/0005: per-week scored outcome + per-pick game record, idempotent + versioned.
      const game = gradeMarginWeekGame(pick, games);
      const weeklyResults = {
        ...((entry as any).weeklyResults || {}),
        [week]: { net: weekScore, ...(game ? { game } : {}) },
      };

      await stage(entryRef, {
        weeklyScores,
        seasonTotal,
        negativeBurden,
        positiveWeeks,
        bestWeek,
        weeklyResults,
        resultsVersion: (((entry as any).resultsVersion) || 0) + 1
      });
      marginScored++;

      // Sharp of the week — the largest margin of victory anyone posted.
      //
      // ONLY entries that actually submitted a pick are eligible. `weekScore` is
      // also -14 for a no-show, and a week where everyone forgot would otherwise
      // crown the least-punished absentee "Sharp of the Week". A member who
      // picked and lost by 3 is genuinely the sharpest of a bad week; a member
      // who did not play is not in the running at all.
      //
      // Without this the Margin recap doc carried nothing but id/poolId/week/
      // createdAt — `sharpUser` was computed only in the PICK'EM branch and
      // `attritionCount` only for NFL_SURVIVOR — so `buildWeeklyRecap` emitted a
      // recap with no fields and the client rendered an empty card.
      if (pick && (!sharpUser || weekScore > sharpUser.val)) {
        sharpUser = { uid: entry.ownerUid, entryId: doc.id, name: entryLabel(entry), val: weekScore };
      }

      // Weekly-winner candidate, gated on `pick` for the same reason the sharp
      // line above is: a no-show also scores -14, and a week everybody forgot
      // would otherwise crown the least-punished absentee.
      //
      // NO `tiebreakDiff` EVER on Margin. The Margin sheet asks for no
      // prediction, so there is nothing to break a tie with and tied leaders
      // SHARE. Passing the Pick'em diff here would be worse than useless — it
      // would rank Margin players on a number their sheet never collected.
      if (pick) {
        winnerCandidates.push({
          entryId: doc.id, userId: entry.ownerUid, userName: entry.userName, points: weekScore,
          ...(typeof entry.entryName === 'string' && entry.entryName ? { entryName: entry.entryName } : {}),
        });
      }
    }
  }

  // 3. Margin leaderboard sorting.
  //
  // Gated on something actually having been scored. A provisional pass whose
  // picks are all still pending scores nobody, and ranks derived from unchanged
  // season totals are unchanged too — but staging them anyway is a write per
  // entry, every poll, each one firing the entry-change profile recompute. That
  // pool also banks no fingerprint (by design, so a late entry is not skipped
  // forever), so the retry is meant to be read-only.
  if (pool.type === 'NFL_MARGIN' && marginScored > 0) {
    // Flush pending score writes first so the re-read ranks on THIS week's
    // fresh totals rather than last week's stale data.
    await flushBatch();
    const updatedEntries = (await readScoredEntries()) as MarginEntry[];
    const ranked = sortMarginLeaderboard(updatedEntries);

    // Write standings back
    for (let index = 0; index < ranked.length; index++) {
      const r = ranked[index];
      // 🛑 `r.id`, NEVER `r.ownerUid` (PLAN-MULTI-ENTRY D4, sweeps S1a).
      // `entries/{ownerUid}` is entry #1's document, so a player's second entry
      // would write ITS rank over entry #1's and leave its own doc rankless —
      // the silent-merge failure R1 names. `readScoredEntries` stamps `id` from
      // the document id on both the live and dry-run paths.
      const docRef = poolRef.collection('entries').doc(r.id);
      await stage(docRef, { rank: index + 1 });
    }
  }

  await flushBatch();

  // Strike audits, now that the entry writes they describe have committed.
  //
  // A `SURVIVOR_AUTO_STRIKE` is immutable — a corrective rescore cannot remove
  // one — and this loop is serial, so on a large pool it can outlive the lease
  // and keep emitting strikes from a superseded pass (codex r2). It cannot be
  // done inside the fenced transaction (different collection, its own writer), so
  // the fence is re-asserted and RENEWED as the loop runs. The renewal is
  // time-based rather than per-audit: an empty fenced write is a transaction on
  // the pool doc, and one per strike would serialize hundreds of them.
  let lastFenceTouch = Date.now();
  for (const strike of pendingStrikeAudits) {
    if (fence && Date.now() - lastFenceTouch > fence.ttlMs / 2) {
      await fencedWrite(db, poolRef, fence, () => {});
      lastFenceTouch = Date.now();
    }
    await writeAuditEvent({
      poolId,
      type: 'SURVIVOR_AUTO_STRIKE',
      message: `Participant ${strike.userName} suffered a strike in ${weekLabelFor(pool, week)}`,
      severity: 'WARNING',
      actor: { uid: 'system', role: 'SYSTEM', label: 'Scoring Engine' },
      payload: { week }
    });
  }

  // 3b. Member-readable standings projection + pool-level scoring markers (ADR 0005
  // Phase 2). Written AFTER all entry writes commit so rows reflect this scoring pass
  // (including the Margin rank pass). Rows are allowlist-built — no picks, confidence,
  // tiebreakers, or usedTeams (usedTeams updates at submit time and would leak the
  // current week's un-scored pick). This projection is what member views read once
  // raw entry reads tighten to own-entry-only.
  // ponytail: single doc, fine for realistic pool sizes; shard to standings/part_N
  // before the 1MB doc limit if a pool ever has >500 entries (ADR 0004 shard path).
  const standingsRows = buildStandingsRows(pool.type, await readScoredEntries());
  const recapWritten = !dryRun && !provisional;
  let finalizeFailed = false;
  if (!dryRun) {
    // The standings publish and the publication marker land in ONE fenced
    // transaction. The marker must not be able to lag the reveal it certifies:
    // `extendWeekDeadline` reads it transactionally, so a marker written a moment
    // after the rows would leave a window in which an extension is accepted for a
    // week whose result members can already see.
    const standingsDoc = {
      poolType: pool.type,
      season: String(pool.season ?? ''),
      lastScoredWeek: week,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      rows: standingsRows,
    };

    // Publication marker — set-once, and NOT provisional-only. It is the durable
    // evidence that a week's result has been shown to members, which the
    // deadline-extension guard reads. A one-game slate (the HOF opener) finishes
    // in a single COMPLETE pass, so gating this on `provisional` would publish
    // standings with no marker and leave the week reopenable after its result
    // was exposed. Stamped only when something was actually revealed, so a pass
    // that fires 2h before kickoff with nothing concluded does not claim
    // publication.
    const revealedAny = games.some(revealed);
    await fencedWrite(db, poolRef, fence!, (tx) => {
      tx.set(poolRef.collection('standings').doc('current'), standingsDoc);
    }, {
      lastScoredAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(revealedAny ? { [`publishedWeeks.${week}`]: true } : {}),
      // Finalization-sensitive markers are withheld on a provisional pass:
      // maybeFinalizeNFLPool keys off scoredWeeks + terminal game status and does
      // NOT consult effective locks, so writing them mid-week would let a pass on
      // the season's last slate finalize the pool while picks are still open.
      ...(provisional ? {} : {
        scoredThroughWeek: Math.max(Number(pool.scoredThroughWeek || 0), Number(week)),
        // Which weeks have actually been scored (out-of-order safe) — the Season
        // Finalization completeness check reads this, not scoredThroughWeek.
        [`scoredWeeks.${week}`]: true,
      }),
    });

    if (!provisional) {
      // 3c. Season Finalization (ADR 0005 Phase 3): if this scoring pass completed the
      // season, finalize automatically — stats never wait on a human. Best-effort:
      // a finalize failure must never fail the scoring call (the sweep job catches up).
      //
      // The fence is threaded IN rather than rechecked around the call: the
      // finalizer writes season history and stamps `finalizedAt`, and a pass that
      // lost its lease must not do either from a partially-updated entry set.
      try {
        await maybeFinalizeNFLPool(db, poolId, { fence });
      } catch (e) {
        finalizeFailed = true;
        console.warn(`[scoreNFLWeek] finalize check failed for ${poolId} (sweep will retry):`, e);
      }

      // 4. Generate automated Weekly Recap. buildWeeklyRecap omits undefined
      // optional fields — Firestore's set() throws on a literal `undefined` value
      // (no ignoreUndefinedProperties here), which crashed every prior call that
      // had no sharp user / no MNF tiebreaker / a non-Survivor pool.
      const recapRef = poolRef.collection('weekly_recaps').doc(`week_${week}`);
      // The weekly winner is computed HERE and nowhere else, and this branch is
      // `!provisional` — i.e. the week is complete: every game concluded AND
      // past its own effective lock. That is the whole reveal-safety argument
      // for publishing a winner (PLAN-WEEKLY-TIEBREAKERS §8b). A mid-Sunday
      // "leader so far", which members would read as a result, cannot be
      // written because this code does not run until it would be true.
      // ⚠️ A VOID WEEK HAS NO WINNER, and this is the one case the cascade
      // cannot work out for itself. Every game cancelled means every Pick'em
      // entry scores 0 and no Monday game reaches FINAL, so the candidates are
      // all tied at 0 with no tiebreak target — a textbook shared win, over a
      // week nobody played. On a `payoutMode: WEEKLY` pool that publishes "pay
      // everyone". `isVoidWeek` is all-cancelled only, so a week with one
      // cancelled game still has a real winner and still gets one.
      const weeklyWinners = isVoidWeek(games) ? [] : computeWeeklyWinners(winnerCandidates);

      // 4b. The Weekly Winners List + frozen weekly prize (PLAN-WEEKLY-PRIZES
      // §3, §9 A1–A5). Same reveal-safety argument as `weeklyWinners`: this
      // branch is `!provisional`. The FULL ranking is published (A2); the pot,
      // the place list, the entry count and the weeks divisor are FROZEN in the
      // recap at first publication and re-read verbatim on every later pass
      // (§3b-i) — a rescore re-ranks players against a pot that does not move,
      // and a commissioner editing settings afterwards affects future weeks
      // only. Fails CLOSED (A5): any error here leaves the recap without
      // `weeklyPlaces`, stamps `weeklyPlacesError`, and the week still scores.
      const priorRecap = (await recapRef.get()).data() as { weeklyPrize?: WeeklyPrizeSnapshot | null } | undefined;
      // `undefined` = never published by this feature; `null` = published unpriced.
      const frozenPrize: WeeklyPrizeSnapshot | null | undefined =
        priorRecap && Object.prototype.hasOwnProperty.call(priorRecap, 'weeklyPrize') ? (priorRecap.weeklyPrize ?? null) : undefined;
      // Schedule-derived, so it can be read outside the transaction; only used
      // when the in-tx pool has no stored `weeksInSeason`, and only needed on a
      // priced mode. Wrapped so a query failure lands as `weeklyPlacesError`
      // (fail-closed) instead of failing the scoring run (qodo #7 on #453).
      // The mode is read from the pre-lease snapshot; if it flips to a priced
      // mode during the pass, `weeklyPlacesPublication` fails closed with
      // WEEKS_UNKNOWN (no null sentinel) and the next pass prices the week.
      const needsWeeks = frozenPrize === undefined
        && (pool?.settings?.payoutMode === 'WEEKLY' || pool?.settings?.payoutMode === 'HYBRID')
        && !(Number.isInteger(pool?.weeksInSeason) && pool.weeksInSeason >= 1);
      let derivedWeeks: number | undefined;
      let weeksQueryError: string | undefined;
      if (needsWeeks) {
        try {
          derivedWeeks = await weeksInSeasonFor(db, pool);
        } catch (e) {
          weeksQueryError = 'WEEKS_QUERY_FAILED';
          console.warn(`[scoreNFLWeek] weeksInSeason query failed for ${poolId} week ${week}:`, e);
        }
      }
      const voidWeek = isVoidWeek(games);
      // Fenced: creating this doc fires onWeeklyRecapCreated → AI trash-talk, and
      // the later authoritative pass only UPDATEs it, so a recap created from a
      // pass that lost its lease can never be regenerated on correct standings.
      // The derived weeks divisor (if any) is frozen on the pool in the SAME
      // fenced write — set once, only when absent (D5). This is the one
      // production write PLAN-WEEKLY-PRIZES §5 names; it rides the scorer's
      // existing kill-switch + dryRun (`system/config.nflAutoScore`) and this
      // `!dryRun && !provisional` branch, like every other pool patch here.
      await fencedWrite(db, poolRef, fence!, (tx, freshPool) => {
        // Prices from the pool doc read IN this transaction (codex r2): an edit
        // to fee / payouts / charity / mode that committed after the pre-lease
        // read is seen here, so what is frozen is what was saved.
        const publication = weeksQueryError
          ? { recap: { weeklyPlacesError: weeksQueryError } }
          : weeklyPlacesPublication(
            { ...(freshPool ?? {}), id: poolId }, week, winnerCandidates, voidWeek, frozenPrize, entriesSnap.size, derivedWeeks,
          );
        const recapDoc = buildWeeklyRecap({
          poolId, week, poolType: pool.type, sharpUser, closestTie, aliveCount,
          weeklyWinners,
          ...publication.recap,
        });
        tx.set(recapRef, recapDoc);
        return publication.poolPatch;
      });

      await writeAuditEvent({
        poolId,
        type: 'SCORE_FINALIZED',
        message: `NFL Pool Scoring concluded for ${weekLabelFor(pool, week)}`,
        severity: 'INFO',
        actor: actor,
        payload: { week }
      });
    }
  }

  return {
    success: true,
    message: dryRun
      ? `${weekLabelFor(pool, week)} dry run — nothing written.`
      : provisional
        ? `${weekLabelFor(pool, week)} scored provisionally — live standings updated.`
        : `${weekLabelFor(pool, week)} scored successfully.`,
    dryRun,
    provisional,
    pickemScored,
    survivorScored,
    marginScored,
    aliveCount,
    standings: standingsRows,
    standingsWritten: !dryRun,
    recapWritten,
    finalizeFailed,
    leaseBusy: false, poolRetired: false,
  };
}

/**
 * Evaluates and scores an NFL week. Fetches all games, parses scores, evaluates picks,
 * updates standings, and creates automated weekly recap summaries.
 * SuperAdmin or Pool Owner only.
 */
export const scoreNFLWeek = validated(
  // owner/SUPER_ADMIN check happens in-handler (assertPoolOwnerOrSuperAdmin
  // needs the pool doc's owner fields, unavailable at the role-gate stage).
  { schema: scoreNFLWeekSchema, label: "scoreNFLWeek", appCheck: "monitor" },
  async ({ poolId, week }, request) => {
    const uid = request.auth!.uid;
    const db = admin.firestore();

    const poolRef = db.collection('pools').doc(poolId);
    const poolSnap = await poolRef.get();
    if (!poolSnap.exists) {
      throw new HttpsError('not-found', 'Pool not found.');
    }

    const pool = poolSnap.data() as any;

    // RBAC checks. CLAIM+DOC (PLAN-AUDIT-BACKEND-RESIDUE 17d):
    // assertPoolOwnerOrSuperAdmin short-circuits on `userRole === 'SUPER_ADMIN'`,
    // so feeding it the raw claim let a demoted admin score any pool's week.
    // confirmedAdminClaim strips an UNCONFIRMED SUPER_ADMIN claim to undefined
    // and passes every other value through untouched — the helper branches on
    // SUPER_ADMIN and nothing else, so 'USER' vs undefined is not a distinction
    // it can see.
    const userRole = await confirmedAdminClaim(request);
    try {
      assertPoolOwnerOrSuperAdmin(pool, uid, userRole);
    } catch {
      throw new HttpsError('permission-denied', 'Only pool managers or super admins can trigger scoring.');
    }

    // 1. Retrieve all NFL games for this season and week
    const gamesSnap = await db.collection('nfl_games')
      .where('season', '==', pool.season)
      .where('seasonType', '==', Number(pool.seasonType || 2))
      .where('week', '==', week)
      .get();

    // `frozen ?? working` before anything grades against it — an ATS pool is
    // scored on `spread.value`, and the whole point of the freeze is that the
    // number scored is the number members picked against.
    const games = await resolveGameSpreads(db, gamesSnap.docs.map(doc => doc.data() as NFLGame));
    if (games.length === 0) {
      throw new HttpsError('failed-precondition', `No games found to score for ${weekLabelFor(pool, week)}.`);
    }

    // Confirm all games are final.
    //
    // ⚠️ SECOND CONSUMER of `userRole`, and it is a SCORING bypass, not just an
    // authorization one — exempting SUPER_ADMIN here lets the button score
    // mid-week, applying Survivor strikes and Margin -14s while pick windows are
    // still open (see the `provisional` note below). 17d's claim+doc resolution
    // therefore reaches this gate too, which is the intended direction: a
    // SUPER_ADMIN claim the users doc does not back no longer gets the bypass.
    // Strictly more restrictive; no principal gains anything.
    const activeGamesCount = games.filter(g => g.status !== 'FINAL' && g.status !== 'CANCELLED').length;
    if (activeGamesCount > 0 && userRole !== 'SUPER_ADMIN') {
      throw new HttpsError('failed-precondition', `ACTIVE_GAMES: Cannot score the week while ${activeGamesCount} games are still active.`);
    }

    // The pool doc and the slate are already in hand — pass them down rather
    // than paying for the same two reads again inside the scorer.
    //
    // `provisional` is DERIVED here, not hard-coded false. The ACTIVE_GAMES gate
    // above exempts SUPER_ADMIN, so this button can score mid-week — and a
    // hard-coded `false` would then apply Survivor strikes, Margin -14s and
    // finalization artifacts while later pick windows are still open, which is
    // the exact hazard the flag exists to prevent. On a normal end-of-week score
    // every game is concluded and locked, so this is `false` and the button
    // behaves exactly as before.
    const now = Date.now();
    const result = await scoreNFLWeekInternal(db, poolId, week, {
      pool,
      games,
      actor: { uid, role: 'ADMIN', label: 'Host' },
      provisional: !isWeekComplete(pool, week, games, now),
      now,
    });

    // Response shape is unchanged on purpose: dbService.scoreNFLWeek types it as
    // { success, message } and NFLManagerView renders the message.
    return { success: result.success, message: result.message };
  },
);
