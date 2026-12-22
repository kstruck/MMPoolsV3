// FIRST import on purpose: setGlobalOptions only affects v2 functions defined
// after it runs, and modules evaluate in import order.
import "./lib/globalOptions";
import * as admin from "firebase-admin";

if (!admin.apps.length) {
    admin.initializeApp();
}

// Exported Cloud Functions
export { lockPool } from "./poolParams";
export { reserveSquare, reserveSquares, markSquaresPaid, updatePlayer, releaseSquares } from './squares';
export { confirmPayment } from './confirmPayment';
export { purchasePropCard, gradeProp, updatePropCard, managePropCard, setPropTiebreakerResult, repairPropsPools } from './propBets';
// AI grading help: proposes answers, never writes a grade (PLAN-PROPS-AI-GRADE-SUGGEST).
export { suggestPropGrades } from './propGradeSuggest';
export { syncGameStatus, fixPoolScores, simulateGameUpdate } from "./scoreUpdates";
export { recomputeSquaresWinners, drawSquaresFinalPrize, unlockSquaresPool, linkSquaresPoolGame } from "./squaresAdmin";
export { onWinnerUpdate, onAIRequest, onWeeklyRecapCreated } from "./aiCommissioner";
export { onSystemConfigWritten } from "./systemConfigAudit";
export { onUserCreated, syncAllUsers } from "./userSync";
export { onUserNameChanged } from "./userNameSync"; // profile name -> every pool copy (members/entries)
export { deleteUserAccount, sendAdminPasswordReset, sendSecuritySMSAlert, testSmsHttp, searchUsersByEmail, sendUserEmail } from "./userManagement";
export { runReminders, onWinnerComputed } from "./reminders";
export { notifyPasswordReset } from "./securityNotices"; // PLAN-AUDIT-AUTH-HARDENING A3
export { autoLockPools } from "./autoLock"; // NEW: Dedicated 1-minute auto-lock scheduler
export { autoClosePools } from "./autoClosePools"; // T2: daily stuck-pool close sweep (dry-run + kill-switch)
export { onPoolLocked, recalculateGlobalStats, recomputeGlobalStatsDaily } from "./statsTrigger";
// `createParticipantProfile` (a second Auth-create trigger with its own profile
// schema) was removed 2026-09-11; `onUserCreated` in userSync.ts is the one
// server-side profile creator. Deploy prompts to delete the old function.
export { createClaimCode, claimMySquares, claimByCode, syncParticipantIndices } from "./participant";
export { createPool, updatePoolSettings, recalculatePoolWinners, toggleWinnerPaid, fixParticipantIds, clearLegacyCoManagers } from "./poolOps";
export { setPoolCoCommissioner } from "./coCommissioners";
export { backfillPools } from "./backfill";
export { createBracketPool, publishBracketPool, joinBracketPool } from "./bracketPools";
export { setPoolPassword, verifyPoolAccess, migratePoolPasswords } from "./poolPassword";
export { createBracketEntry, updateBracketEntry, submitBracketEntry, deleteBracketEntry, updateEntryPayment, adminUpdateEntryOverrides, adminDeleteEntry } from "./bracketEntries";
export { markEntryPaidStatus, updateTournamentData } from "./bracketOps";
export { adminInitTournament, syncBracketTournament, scheduledBracketSync, importTournamentFromESPN, importConferenceTournamentFromESPN, syncPlayInPicks } from "./espnBracket";
export { onGameComplete } from "./postGameEmail";
export { onAnnouncementCreated } from "./announcements";
export { submitPlayoffPicks, calculatePlayoffScores, updateGlobalPlayoffResults, checkPlayoffScores, onPlayoffConfigUpdate, syncPlayoffPools, managePlayoffEntry } from "./playoffPools";
export { joinWaitlist, onSquareReleased, onPoolDeleted } from "./waitlist";
export { sendContactMessage } from "./contact";
export { sendVerificationEmail } from "./verificationEmail";
export { generateTestScenario, validateTestResults, generateTestReport } from "./aiTesting";
export { setUserRole, setSuperAdminClaim, syncMyClaims, backfillUserRoles } from "./adminClaims";
export { logAdminAction } from "./adminOps";
export { adminSaveBillingConfig, adminManageCoupon, adminUpdatePoolBilling, adminSetPoolFeature, adminAdjustUserCredits } from "./adminBillingOps";
// Canonical entitlements (Bundles + Pool Credits) — PLAN Phase 4 #14-17.
export { adminGrantEntitlement, adminRevokeEntitlement, redeemPoolCredit } from "./entitlements";
// Monetization tab — accounting alerts + coupon templates (PLAN Phase 6 #22-23).
export { monetizationAlerts } from "./monetizationAlerts"; // scheduled ~6h abuse/housekeeping alert sweep (dry-run + kill-switch)
export {
    createCouponTemplate,
    updateCouponTemplate,
    deleteCouponTemplate,
    mintCouponFromTemplate,
    acknowledgeMonetizationAlert,
} from "./couponTemplates";
export { initializeBigEastTournamentHttp, initializeBig12TournamentHttp } from "./conferenceTournaments";
export { scoreBracketEntries, finalizeTournamentPayouts, correctBracketAwards } from "./bracketScoring";

// --- NFL POOLS FUNCTIONS ---
export { syncNFLScoresJob, importNFLSchedule, nflDeepScoreSweepJob } from "./nflSchedule";
// `lockNFLSpreadsJob` keeps its deployed name and moved to nflSpreadFreeze.ts
// (PLAN-NFL-SPREAD-FREEZE Phase 1) — it now FETCHES the slate and writes
// nfl_frozen_spreads instead of flipping a flag on whatever was lying around.
export { lockNFLSpreadsJob, runNFLSpreadFreeze } from "./nflSpreadFreeze";
export { overrideLockedSpread, nflFrozenSpreadTrigger } from "./nflSpreadOverride";
export { createNFLPool, joinNFLPool, submitNFLPicks, executeSurvivorRebuy, scoreNFLWeek } from "./nflPools";
export { renameNFLEntry } from "./nflEntryRename";
export { deleteNFLEntry } from "./nflEntryDelete";
export { getPoolDues } from "./nflPoolDues";
export { getPoolPicks } from "./nflPickReveal";
// Operator loop (PLAN-NFL-PRESEASON-PILOT A3a): hourly pre-kickoff tripwire that
// pages ops when a week's spreads aren't all locked. Kill-switch + dry-run gated.
export { nflLockWatchJob } from "./nflLockWatch";
// Real-time scoring LIVE tier (PLAN-REALTIME-SCORING §5, G1 PR-B1): 10-minute
// provisional scorer. Kill-switch + dry-run gated; ships OFF.
export { nflAutoScoreJob } from "./nflAutoScore";
// The locked-spread half of the nfl_rescore_queue handoff (PLAN-REALTIME-SCORING
// §5b). Enqueue-only: it never scores anything itself, and the queue is inert
// until nflAutoScoreJob is armed.
export { nflSpreadRescoreTrigger } from "./nflSpreadRescore";
export { sendManualReminder } from "./manualReminders";
// Sim harness (PLAN-TEST-SUITE 8e/8f): SUPER_ADMIN-only, simRunId-scoped Test
// Suite mutations + cleanup. See functions/src/simHarness.ts.
export { simStartRun, simWriteEntries, simUpdatePool, simSeedNFLGames, cleanupSimPool, sweepSimRuns, simJoinMembers, simSubmitPicks, simExecuteRebuy, simFinalizePool, simReportRun } from "./simHarness";
// Legacy-simulator migration (PLAN-NFL-SIM-HARNESS Phase 5): tournament test
// infra + squares grid fill off raw client writes. See functions/src/simLegacy.ts.
export { simSetTournament, simDeleteTournament, simFillSquares } from "./simLegacy";

// --- BILLING & MONETIZATION ---
export { enforceBillingStatus, validateBillingAccess, redeemCoupon, onPoolParticipantChange, getPoolQuote } from "./billing";

// --- STRIPE PAYMENTS ---
// releaseStaleCouponReservations: 30-min sweep releasing stale coupon holds (ADR-0002; dry-run + kill-switch)
export { createCheckoutSession, handleStripeWebhook, releaseStaleCouponReservations } from "./stripe";

// --- SOCIAL LINK PREVIEWS (per-pool OG tags for /join/:id shares) ---
export { joinPreview } from "./joinPreview";

// --- REFERRAL SYSTEM ---
export { creditReferralOnPayment, generateReferralToken, resolveReferralToken } from "./referral";

// --- SERVER TIME (client clock-drift correction for countdown/lock UI) ---
export { getServerTime } from "./serverTime";

// --- CLIENT ERROR TELEMETRY (App-Check-gated sink; system_logs is functions-only) ---
export { logClientError } from "./logClientError";

// --- ADMIN HEALTH (real Super-Admin Overview vitals; replaces fake status card) ---
export { getAdminHealthSnapshot, scheduledHealthCheck } from "./adminHealth";
export { readiness } from "./readiness";
export { getOpsHealthSummary } from "./opsHealth";
// Production Watchdog — user-activity digest (opsHealth's sibling: that one
// watches the machinery, this one watches the people).
export { getProdWatchdog } from "./prodWatchdog";
export { webhookDurabilitySweep } from "./webhookDurabilitySweep";

// --- REVENUE AGGREGATES (platform revenue from billingCharges → admin_stats/revenue) ---
export { aggregateRevenueDaily, recomputeRevenue } from "./revenueAggregates";

// --- EMAIL PREFERENCES (unsubscribe compliance + category preferences) ---
export { emailUnsubscribe } from "./emailUnsubscribeHttp";
export { manageEmailPrefs } from "./emailPrefsPage";

// --- COMMISSIONER EXCEPTION TOOLS (audited mid-season corrections) ---
export { extendWeekDeadline, proxyPick, cancelPool, closePool } from "./poolExceptions";
export { settlePool } from "./poolSettlement";

// --- POOL INVITES (bulk email invites) ---
export { sendPoolInvites } from "./invites";

// --- MEMBER RECORD ROSTER (ADR 0003) — additive; writer wiring lands separately ---
export { setPaidStatus } from "./setPaidStatus";
export { onMemberRecordWrite, onWinnerWrite, onPoolRosterFieldsChange } from "./rosterAggregate";
export { backfillFrozenSpreads } from "./migrations/backfillFrozenSpreads";
export { backfillMemberRecords } from "./migrations/backfillMemberRecords";
export { backfillProfileData } from "./migrations/backfillProfileData";
export { backfillPublishedWeeks } from "./migrations/backfillPublishedWeeks";
export { backfillConfidenceLockMode } from "./migrations/backfillConfidenceLockMode";
export { reconcilePaymentTruth } from "./migrations/reconcilePaymentTruth";

// --- CONSENSUS + LIVE WIN PROBABILITY (ADR 0004) ---
export { consensusRefreshJob, recomputeConsensus } from "./consensus";
export { syncWinProbabilityJob } from "./winProbability";
export { syncExpertPicksJob, refreshExpertPicks } from "./expertPicks";

// --- PLAYER PROFILES (ADR 0004) ---
export { onEntryChangedRecomputeProfile, recomputeMyProfile, getProfilePoolDetail } from "./userProfile";

// --- SEASON FINALIZATION (ADR 0005 Phase 3) — kill-switched, dry-run-default sweep ---
export { nflFinalizeSweepJob } from "./nflFinalize";

// --- FEED REPLAY (A5 part 2) — rebuild a week from a stored ESPN snapshot ---
export { replayFeedSnapshot } from "./feedReplay";

// --- PAYOUT RECORDS (ADR 0005 Phase 4) — commissioner-recorded prize truth ---
export { recordPoolPayouts, setPayoutSettled } from "./payoutRecords";

// --- SITE AVERAGES — real league-average line for the profile Performance Chart ---
export { siteAveragesJob, refreshSiteAverages } from "./siteAverages";

// --- EXPERT PROFILES (ADR 0005 Phase 6) — experts rendered through the same projection ---
export { gradeExpertProfilesJob, refreshExpertProfiles } from "./expertProfiles";
export { cspReport } from "./cspReport"; // CSP violation sink — bounded collector behind the CSP report-uri/report-to

// --- FIREBASE AUTH BACKUP (PLAN-BACKUPS-PHASE3 item 18) — kill-switched, dry-run-default ---
export { authBackupJob, runAuthBackup } from "./authBackup";
