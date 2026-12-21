export interface PlayerDetails {
    email?: string;
    phone?: string;
    address?: string;
    notes?: string;
    referral?: string;
}

export interface Square {
    id: number; // 0-99
    owner: string | null; // Name of owner
    // NOTE: player PII (email/phone/etc) is NOT stored here — it lives in the
    // restricted /pools/{poolId}/squarePrivate/{squareId} subcollection (audit H1).
    isPaid?: boolean;
    reservedAt?: number | null;
    /** When the square was claimed. NOT `reservedAt` — see `planClaim` in shared/squaresClaim.ts. */
    claimedAt?: number | null;
    /**
     * LEGACY — the guest's raw device key. No longer written (PLAN-SQUARES-REOPEN
     * A3): it sat on the world-readable pool document. Still present on squares
     * reserved before 2026-11; nothing honours it.
     */
    guestDeviceKey?: string | null;
    /** `sha256(poolId:key)` of the guest's device key — see lib/guestKey.ts. */
    guestKeyHash?: string | null;
    guestClaimId?: string | null;
    /** The account that holds the square. Stamped at reserve for a signed-in player. */
    reservedByUid?: string | null;
    pickedAsName?: string | null;
    paymentConfirmedAt?: number | null;
    paymentConfirmedByUid?: string | null;
}

export interface GameScore {
    home: number;
    away: number;
}

export interface Winner {
    period: string;
    squareId: number;
    owner: string;
    amount: number;
    homeDigit: number;
    awayDigit: number;
    isReverse?: boolean;
    isRollover?: boolean;
    description?: string;
    // Payout tracking
    isPaid?: boolean;
    paidAt?: number; // Timestamp
    paidByUid?: string; // Who marked it paid
    // Set on `final_rollover` by drawSquaresFinalPrize — the one-time random draw.
    drawnAt?: unknown;
    drawnByUid?: string;
    drawnFrom?: number; // how many sold squares the draw chose from
    drawnOwner?: string; // what the draw chose, apart from the computed `owner`
    drawnSquareId?: number;
    paidAmount?: number | null; // what the prize was when it was marked paid
}

export interface Scores {
    current: GameScore | null; // Live score right now
    q1: GameScore | null;
    half: GameScore | null;
    q3: GameScore | null;
    final: GameScore | null;
    gameStatus?: 'pre' | 'in' | 'post'; // Track game state
    clock?: string; // e.g. "12:45"
    period?: number; // 0=Pre, 1=Q1, 2=Q2, etc.
    startTime?: string; // ISO String
}

export interface PayoutConfig {
    q1: number;
    half: number;
    q3: number;
    final: number;
}

export interface CharityConfig {
    enabled: boolean;
    name: string;
    description?: string;
    url?: string;
    percentage: number; // 0-100
}

export interface AxisNumbers {
    home: number[]; // Array of 10 numbers (0-9)
    away: number[]; // Array of 10 numbers (0-9)
}

// --- ANNOUNCEMENTS ---
export interface Announcement {
    id: string;
    poolId: string;
    authorId: string;
    subject: string;
    message: string;
    html?: string;
    createdAt: number;
    readBy?: string[];
}

export type BracketRegion = 'East' | 'West' | 'South' | 'Midwest';

export interface ScoreEvent {
    id: string;
    home: number;
    away: number;
    description: string;
    timestamp: number;
}

export interface LinkItem {
    id: string;
    url: string;
    text: string;
}

export interface PropQuestion {
    id: string;
    text: string;
    options: string[];
    correctOption?: number; // 0 or 1, etc.
    points?: number;
    type?: 'standard' | 'tiebreaker';
    /** A void question scores for nobody (gradeProp, action "void"). */
    void?: boolean;
}

export interface PropCard {
    userId: string;
    userName?: string;
    cardName?: string; // User-given name for multiple cards
    purchasedAt: number;
    answers: Record<string, number>; // { questionId: optionIndex }
    score: number;
    tiebreakerVal?: number;
    isPaid?: boolean;
    updatedAt?: number;
}

export interface GameState {
    id: string; // Unique ID
    type: 'SQUARES'; // Discriminated Union
    name: string; // Pool Name (Title)
    league?: string; // e.g. 'nfl' or 'college'
    urlSlug: string;
    gridUsername?: string;
    gridPassword?: string;
    contactEmail: string;
    managerName: string; // Name of the pool manager
    managerUid?: string; // UID of the pool manager
    // PLAN-CO-COMMISSIONERS: server-owned (rules lock #444); ONLY writer is
    // setPoolCoCommissioner. Honoured on NFL types only (isPoolCommissioner).
    coManagers?: string[];
    coManagersRevision?: number;
    paymentInstructions: string; // Instructions for payment (Venmo, etc.)
    theme: string;

    homeTeam: string; // Row Team
    awayTeam: string; // Column Team
    gameId?: string; // ESPN Game ID for automated tracking

    costPerSquare: number;
    maxSquaresPerPlayer: number;
    lockGrid: boolean; // Alias for isLocked logic in UI, mapped to isLocked
    numberSets: number; // 1 or 4

    // Display Settings
    numberTheSquares: boolean;
    showPaid: boolean;

    // Email Settings
    emailConfirmation: string;
    notifyAdminFull: boolean;
    emailNumbersGenerated: boolean;

    // User Settings
    collectReferral: boolean;
    collectPhone: boolean;
    collectNotes: boolean;
    collectAddress: boolean;

    // Links
    additionalLinks: LinkItem[];

    // Advanced
    requireCode: boolean;
    enableSecondaryAdmins: boolean;

    isPublic: boolean; // Visibility on public listing
    squares: Square[];
    axisNumbers: AxisNumbers | null; // Null means not generated yet
    quarterlyNumbers?: {
        q1?: AxisNumbers;
        q2?: AxisNumbers;
        q3?: AxisNumbers;
        q4?: AxisNumbers;
    };
    scores: Scores;
    scoreEvents: ScoreEvent[]; // Log of score changes
    scoreChangePayoutAmount: number; // Fixed $ amount per event
    payouts: PayoutConfig; // Percentages
    charity?: CharityConfig; // Optional charity configuration
    includeOvertime: boolean; // If true, Final score includes OT. If false, Final is end of Q4.
    isLocked: boolean; // If true, users can't buy squares, numbers are revealed
    ruleVariations: {
        reverseWinners: boolean; // Split pot with reverse digits
        quarterlyRollover: boolean; // Unsold squares roll money to next quarter
        scoreChangePayout: boolean; // Pay fixed amount on every score change
        scoreChangePayoutStrategy?: 'equal_split' | 'hybrid';
        scoreChangeHybridWeights?: { final: number; halftime: number; other: number };
        scoreChangeHandleUnsold?: 'rollover_next' | 'house' | 'split_winners';
        includeOTInScorePayouts?: boolean;
        combineTDandXP?: boolean;
    };
    ownerId?: string; // ID of the user who owns this pool
    createdByUid?: string; // Required for RBAC
    status?: 'DRAFT' | 'LOCKED' | 'LIVE' | 'FINAL';
    manualScoreOverride?: boolean;
    reminders?: ReminderSettings; // Simplified for backend
    // No `waitlist`: it lives in pools/{poolId}/waitlist (PLAN-WAITLIST-PRIVACY).
    // `lib/waitlistStore.ts` legacyWaitlist() reads the old array until PR 2.

    // Prop Bets / Side Hustle
    props?: {
        enabled: boolean;
        cost: number;
        maxCards?: number; // Max cards per user (default: 1)
        payouts?: number[]; // Percentage split [1st, 2nd, 3rd...]
        questions: PropQuestion[];
    };
    billing?: PoolBilling;
    entryCount?: number;
}

export interface WaitlistEntry {
    email: string;
    name: string;
    timestamp: number;
    userId?: string | null;
}

export interface ReminderSettings {
    payment: {
        enabled: boolean;
        graceMinutes: number;
        repeatEveryHours: number;
        notifyUsers: boolean;
        autoRelease?: boolean;
        autoReleaseHours?: number;
    };
    lock: {
        enabled: boolean;
        lockAt?: number;
        scheduleMinutes: number[];
    };
    winner: {
        enabled: boolean;
        channels: ('email' | 'in-app')[];
        includeDigits: boolean;
        includeCharityImpact: boolean;
    };
}

export interface User {
    id: string;
    email: string;
    phone?: string;
    smsOptIn?: boolean;
    name: string;
    picture?: string | null; // Allow null for Firebase compatibility
    registrationMethod?: 'google' | 'email' | 'unknown';
    // Canonical roles (T6) + legacy values still present until the backfill runs.
    // Read through normalizeRole() — never compare raw.
    role?: 'SUPER_ADMIN' | 'MODERATOR' | 'COMMISSIONER' | 'MEMBER' | 'BANNED' | 'POOL_MANAGER' | 'PARTICIPANT';
    provider?: 'password' | 'google';
}

// --- AUDIT LOG ---
export type AuditEventType =
    | 'POOL_CREATED'
    | 'POOL_STATUS_CHANGED'
    | 'POOL_LOCKED'
    | 'POOL_UNLOCKED'
    // PLAN-SQUARES-SERVER-FIELDS: a squares pool linked to (or unlinked from) a game
    // by linkSquaresPoolGame. Payload {gameId, league, homeTeam, awayTeam, kickoff} or {unlinked}.
    | 'POOL_GAME_LINKED'
    | 'DIGITS_GENERATED'
    | 'SCORE_FINALIZED'
    | 'WINNER_COMPUTED'
    | 'SQUARE_RESERVED'
    | 'SQUARE_RELEASED'
    | 'ADMIN_OVERRIDE_SCORE'
    | 'ADMIN_OVERRIDE_WINNER'
    | 'ADMIN_OVERRIDE_DIGITS'
    | 'ADMIN_OVERRIDE_SQUARE_STATE'
    | 'PROP_CARD_PURCHASED'
    | 'PROP_QUESTION_GRADED'
    | 'PROP_GRADES_SUGGESTED'
    | 'PROP_CARD_UPDATED'
    | 'PROP_CARD_DELETED'
    | 'PROP_CARD_PAID'
    | 'PROP_CARD_RENAMED'
    | 'PROP_TIEBREAKER_SET'
    | 'SQUARE_MARKED_PAID'
    | 'PAYMENT_CONFIRMED'
    | 'AI_ARTIFACT_CREATED'
    | 'NOTIFICATION_SENT'
    | 'SURVIVOR_REBUY'
    | 'SURVIVOR_AUTO_STRIKE'
    | 'SCHEDULE_FLEX'
    | 'DEADLINE_EXTENDED'
    | 'PROXY_PICK_SUBMITTED'
    | 'POOL_CANCELED'
    | 'POOL_CLOSED'
    // PLAN-SPLIT-POT-SETTLEMENT: written in the same transaction as the flip,
    // payload {winners, prizePerEntry, pot, rebuyDuesExcluded, throughWeek}.
    | 'POOL_SETTLED'
    // PLAN-BRACKET-AWARD-CORRECTIONS: written in the same transaction as the
    // correction, payload {reason, previewId, pot, changes: [{id, from, to}]}.
    | 'BRACKET_AWARDS_CORRECTED'
    // PLAN-CO-COMMISSIONERS D2: {op, uid, before, after, revision} — the pool's own
    // audit trail, not admin_audit (that is the SUPER_ADMIN actor log).
    | 'CO_COMMISSIONER_CHANGED'
    // PLAN-MULTI-ENTRY-DUES D12: the delete is HARD, so this row and the ledger
    // line are the ONLY durable record that the entry ever existed. Payload
    // carries the entry NAME and INDEX, not just the id — ids are deterministic
    // and reusable (`e2:uid`), so two deletions of "entry 2" would otherwise be
    // indistinguishable in the trail.
    | 'ENTRY_DELETED';

export interface AuditLogEvent {
    id: string;
    poolId: string;
    timestamp: number;
    type: AuditEventType;
    message: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    actor: {
        uid: string;
        role: 'SYSTEM' | 'ADMIN' | 'USER' | 'ESPN' | 'GUEST';
        label?: string;
    };
    payload?: Record<string, unknown>;
    dedupeKey?: string;
}

export interface NotificationLog {
    id: string;
    poolId: string;
    type: 'PAYMENT_HOST' | 'PAYMENT_USER' | 'LOCK_COUNTDOWN' | 'WINNER_ANNOUNCEMENT';
    recipient: string;
    sentAt: number;
    status: 'SENT' | 'FAILED' | 'SKIPPED';
    metadata?: Record<string, unknown>;
}

// --- AI COMMISSIONER ---

export interface AIArtifact {
    id: string;
    type: 'WINNER_EXPLANATION' | 'PERIOD_RECAP' | 'DISPUTE_RESPONSE' | 'POOL_SUMMARY' | 'WEEKLY_RECAP';
    period?: 'q1' | 'half' | 'q3' | 'final';
    targetId?: string; // winnerId or requestId
    content: {
        headline: string;
        summaryBullets: string[];
        explanationSteps: string[]; // Steps showing math
        confidence: number;
        missingFacts?: string[]; // If data was missing
    };
    factsHash: string; // SHA256 of input facts for idempotency
    createdAt: number;
}

export interface AIRequest {
    id: string;
    userId: string;
    poolId: string;
    question: string;
    /**
     * 'BANTER' (PLAN-WIZARD-BUYFLOW-FIXES T9) is the commissioner's trash-talk
     * request. It is handled by the SAME `onAIRequest` trigger as every other
     * category — deliberately, so it inherits the entitlement gate and whatever
     * cost controls that path carries, rather than opening a second door to the
     * paid provider.
     */
    category: 'DISPUTE' | 'CLARIFICATION' | 'OTHER' | 'BANTER';
    /** BANTER only: the tone the commissioner picked on the card. */
    mood?: 'savage' | 'professional' | 'analyst';
    /** 'GENERATING' is the claim onAIRequest takes before calling the provider,
     *  so an at-least-once redelivery cannot double-charge (T9, codex r3). */
    status: 'PENDING' | 'GENERATING' | 'COMPLETED' | 'ERROR';
    /** Machine-readable reason when status is ERROR (e.g. 'AI_NOT_UNLOCKED',
     *  written by onAIRequest's entitlement gate — PLAN-COST-CONTROLS 0.5.2). */
    error?: string;
    responseArtifactId?: string;
    createdAt: number;
    updatedAt?: number;
}




export interface BracketEntry {
    id: string;
    poolId: string;
    ownerUid: string;
    name: string;
    picks: Record<string, string>; // slotId -> teamId
    tieBreakerPrediction?: number; // Total score of championship
    status: 'DRAFT' | 'SUBMITTED';
    paidStatus: 'PAID' | 'UNPAID';
    score: number;
    rank?: number;
    amountWon?: number;
    isWinner?: boolean;

    createdAt: number;
    updatedAt: number;
}

export interface Tournament {
    id: string; // e.g. "mens-2025"
    seasonYear: number;
    gender: 'mens' | 'womens';
    isFinalized: boolean; // Tournament over?
    status?: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
    lockAt?: number; // Timestamp: auto-lock bracket entries at tournament start

    games: Record<string, Game>;
    slots: Record<string, TournamentSlot>;

    // ESPN Import Data
    importedGames?: Record<string, Game>;
    importedTeams?: Record<string, Team>;
    lastUpdated?: FirebaseFirestore.Timestamp;
}

export interface Game {
    id: string;
    startTime: string; // ISO
    status: 'SCHEDULED' | 'IN_PROGRESS' | 'FINAL';
    homeTeamId: string;
    awayTeamId: string;
    homeScore: number;
    awayScore: number;
    winnerTeamId?: string | null;
    round: number; // 0=FirstFour, 1=R64, 2=R32...
    region?: string | null;
    isFirstFour?: boolean;
    nextGameId?: string;
    period?: number | null;
    clock?: string | null;
    broadcast?: string | null;
    externalId?: string;
}

export interface TournamentSlot {
    id: string; // e.g. "R1-W1"
    gameId: string;
    nextSlotId?: string | null; // Where winner goes (null = championship, no next)

    // If play-in mapping
    isPlayInPlaceholder?: boolean;
    playInGameId?: string;
}

export interface Team {
    id: string;
    name: string;
    seed: number;
    region: string;
    logoUrl?: string;
}

// --- Core Pool Types
import {
  NFLPickemPool,
  NFLSurvivorPool,
  NFLMarginPool,
} from './nflPoolTypes';

export * from './nflPoolTypes';

// --- Core Pool Types
export type PoolType = 'SQUARES' | 'BRACKET' | 'NFL_PLAYOFFS' | 'PROPS' | 'NFL_PICKEM' | 'NFL_SURVIVOR' | 'NFL_MARGIN';
export type Pool = (GameState | BracketPool | PlayoffPool | PropsPool | NFLPickemPool | NFLSurvivorPool | NFLMarginPool) & { billing?: PoolBilling };

// --- NFL Playoff Pool Types ---

export type PlayoffRound = 'WILD_CARD' | 'DIVISIONAL' | 'CONF_CHAMP' | 'SUPER_BOWL';

export interface PlayoffTeam {
    id: string;
    name: string;
    conference: 'AFC' | 'NFC';
    seed: number;
    eliminated: boolean;
    eliminatedRound?: PlayoffRound;
}

export interface PlayoffEntry {
    id?: string; // Unique Entry ID
    userId: string;
    userName: string;
    entryName?: string; // NEW: Custom entry name
    /**
     * teamId -> rank (1-14). NOT on the pool document while picks are open:
     * until the reveal it lives in `pools/{id}/playoffPicks/{entryId}`
     * (`lib/playoffPicks.ts`). Optional for that reason.
     */
    rankings?: Record<string, number>;
    /** Super Bowl total guess. Kept with the rankings until the reveal. */
    tiebreaker?: number;
    totalScore: number;
    submittedAt: number;
    paid?: boolean; // NEW: Payment status
    paymentReminderSent?: boolean;
}

export interface PlayoffPool {
    id: string;
    type: 'NFL_PLAYOFFS';
    league: 'NFL';
    name: string;
    ownerId: string;
    urlSlug?: string;
    season: string;
    /**
     * True once the picks are on this document (lib/playoffPicks.ts). Written
     * by the server only. A revealed pool is closed for good.
     */
    picksRevealed?: boolean;
    createdAt: number;

    settings: {
        entryFee: number;
        paymentInstructions: string;
        isListedPublic: boolean;
        payouts: PayoutSettings;
        maxEntriesPerUser?: number; // NEW: Limit entries
        scoring: {
            roundMultipliers: {
                WILD_CARD: number;
                DIVISIONAL: number;
                CONF_CHAMP: number;
                SUPER_BOWL: number;
            };
        };
    };

    // NEW: Manager Contact Info
    managerName?: string;
    contactEmail?: string;
    venmo?: string;
    googlePay?: string;
    cashapp?: string;
    paypal?: string;

    // NEW: Branding Customization
    branding?: {
        logo?: string; // Firebase Storage URL
        bgColor?: string;
        primaryColor?: string;
        secondaryColor?: string;
    };

    // NEW: Reminder & Notification Settings
    reminders?: {
        auto24h?: boolean; // Send reminder 24h before lock
        auto1h?: boolean; // Send reminder 1h before lock
        autoLock?: boolean; // Auto-lock at Wild Card start
        announceWinner?: boolean; // Auto-announce winner when complete
        recipientFilter?: 'all' | 'unpaid' | 'noentry'; // Who gets reminders
        smsEnabled?: boolean; // SMS feature
    };

    // NEW: Access Control & Data Collection
    accessControl?: {
        password?: string; // Pool password
        requireEmail?: boolean;
        requirePhone?: boolean;
        customFields?: { label: string; required: boolean }[];
    };

    // NEW: QR Code for sharing
    qrCode?: string; // Data URI or Firebase Storage URL

    // State
    teams: PlayoffTeam[];
    entries: Record<string, PlayoffEntry>;
    results: {
        [key in PlayoffRound]?: string[];
    };

    isLocked: boolean;
    lockDate?: number;
    billing?: PoolBilling;
    entryCount?: number;
}

export interface PropsPool {
    id: string;
    type: 'PROPS';
    name: string;
    ownerId: string;
    createdAt: number;
    contactEmail?: string; // Consistent with other pool types

    // Custom Branding
    theme: string;
    branding?: {
        logoUrl?: string;
        backgroundColor?: string;
    };

    // Game Info
    gameId?: string;
    homeTeam?: string;
    awayTeam?: string;
    seasonType?: '1' | '2' | '3';
    week?: number;
    date?: number;

    // Configuration
    props: {
        enabled: true;
        cost: number;
        maxCards: number;
        payouts?: number[];
        questions: PropQuestion[];
    };

    // State
    isLocked: boolean;
    lockDate?: number;
    status?: 'active' | 'archived';

    // Reminders
    reminders?: ReminderSettings;
}

// --- BRACKET POOL TYPES ---

export interface BracketPool {
    id: string;
    type: 'BRACKET';
    slug: string;
    slugLower: string;
    isListedPublic: boolean;
    isPublic?: boolean; // Added for rules compatibility
    passwordHash?: string;
    lockAt: number;
    status: 'DRAFT' | 'OPEN' | 'LOCKED' | 'LIVE' | 'COMPLETED';

    settings: {
        maxEntriesTotal: number;
        maxEntriesPerUser: number;
        entryFee: number;
        paymentInstructions: string;
        scoringSystem: 'CLASSIC' | 'ESPN' | 'FIBONACCI' | 'CUSTOM';
        customScoring?: number[];
        tieBreakers: {
            closestAbsolute: boolean;
            closestUnder: boolean;
        };
        payouts: PayoutSettings;
        upsetBonus?: {
            enabled: boolean;
            multiplier: number; // Points per seed differential (default: 5)
        };
        lockUnpaid?: boolean; // If true, entries must be PAID to submit brackets
    };

    name: string;
    description?: string;
    managerUid: string;
    ownerId?: string; // Back-compat / Rules
    seasonYear: number;
    gender: 'mens' | 'womens';
    tournamentId: string; // Links to tournaments/{id}
    tournamentType?: 'ncaa' | 'conference'; // Conference pool or standard NCAA

    // NEW: Manager Contact Info
    managerName?: string;
    contactEmail?: string;
    venmo?: string;
    googlePay?: string;
    cashapp?: string;
    paypal?: string;

    // NEW: Branding Customization
    branding?: {
        logo?: string; // Firebase Storage URL
        bgColor?: string;
        primaryColor?: string;
        secondaryColor?: string;
    };

    // NEW: Reminder & Notification Settings
    reminders?: {
        auto24h?: boolean; // Send reminder 24h before lock
        auto1h?: boolean; // Send reminder 1h before lock
        autoLock?: boolean; // Auto-lock at tournament start
        announceWinner?: boolean; // Auto-announce winner when complete
        recipientFilter?: 'all' | 'unpaid' | 'noentry'; // Who gets reminders
        smsEnabled?: boolean; // SMS feature
    };

    // NEW: Access Control & Data Collection
    accessControl?: {
        password?: string; // Pool password (separate from passwordHash for editing)
        requireEmail?: boolean;
        requirePhone?: boolean;
        customFields?: { label: string; required: boolean }[];
    };

    // NEW: QR Code for sharing
    qrCode?: string; // Data URI or Firebase Storage URL

    participantCount?: number;
    entryCount?: number;

    createdAt: number;
    updatedAt?: number;
    billing?: PoolBilling;
}

export interface PayoutSettings {
    places: { rank: number; percentage: number }[];
    bonuses: { name: string; percentage: number }[];
}

export interface Team {
    id: string;
    name: string;
    seed: number;
    region: string;
    logoUrl?: string;
}

// --- BILLING AND MONETIZATION ---

export type BillingStatus = 'free' | 'trial' | 'active' | 'grace_period' | 'locked';
export type BillingTier = 'free_tier' | 'standard_tier' | 'premium_tier';
export type ServerPoolType = 'SQUARES' | 'BRACKET' | 'NFL_PLAYOFFS' | 'PROPS' | 'NFL_PICKEM' | 'NFL_SURVIVOR' | 'NFL_MARGIN';

export interface PoolBilling {
    status: BillingStatus;
    tier: BillingTier;
    pricePaid: number;
    stripeSessionId?: string;
    trialEndsAt?: number;
    gracePeriodEndsAt?: number;
    maxPlayersAllowed: number;
    couponCode?: string;
    featuresUnlocked: {
        aiCommissioner: boolean;
        smsNotifications: boolean;
        whatIfSimulator: boolean;
        customBranding: boolean;
    };
    // Buy-flow overhaul (NOTES-WAVE2 A4). Written by the checkout/webhook path via
    // the Admin SDK (dotted paths / `as any`), so these are documented here for
    // legibility rather than being a compile requirement.
    // - pendingSessionId: the live checkout reservation gating one session per pool
    //   (createCheckoutSession idempotency, PLAN Phase 2 #6d).
    // - paid: the paid ceiling snapshot copied from the reservation on successful
    //   payment/redemption; enforced on edit (updatePoolSettings) and join.
    pendingSessionId?: { reservationId: string; at: number };
    paid?: { tier: string; maxPlayersAllowed: number; addons: string[]; at: number };
}

// Billing config: the canonical contract is the zod schema in
// shared/schemas/billingConfig.ts (mirrored into ./shared by copy-shared).
// This file previously duplicated a drifted interface (tier1..tier4 records,
// flatPrice squares/props) that never matched the real settings/billing_config
// doc — re-export the shared inferred types instead of re-declaring them.
export type {
    BillingConfig,
    BillingConfigInput,
    PricingTier,
    PricingKey,
    FormatTierMap,
    Package,
    CreditBundlePackage,
    UnlimitedPassPackage,
    HeroPromo,
    BillingFeatureFlag,
    LegacyBillingBundle,
} from "./shared/schemas/billingConfig";

/** @deprecated Legacy alias — use PricingTier from shared/schemas/billingConfig. */
export type BillingTierPrice = import("./shared/schemas/billingConfig").PricingTier;

export interface Coupon {
    id?: string;
    code: string;
    discountType: 'percentage' | 'flat';
    discountValue: number;
    isActive: boolean;
    maxUses?: number;
    usesCount: number;
    expiresAt?: number;
    createdAt?: number;
    perUserLimit?: number;
    allowedPoolTypes?: ServerPoolType[];
    usageLog?: Array<{ userId: string; poolId: string; usedAt: number }>;
}

export interface ReferralConfig {
    creditsRequiredForFreePool: number;
    discountPerCredit: number;
    rewardType: 'free_pool' | 'discount';
}

export interface ReferralRecord {
    referrerId: string;
    referredUserId: string;
    status: 'pending' | 'confirmed';
    createdAt: number;
    confirmedAt?: number;
    creditAwarded: boolean;
}
