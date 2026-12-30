import React, { useState, useEffect, useMemo } from 'react';
import { checkoutPricingType } from '../utils/checkoutPricingType';
import { useNavigate, useSearchParams } from 'react-router';
import type { User, Pool, BillingConfig } from '../types';
import { DEFAULT_TRIAL_DAYS, DEFAULT_FORMAT_TIER_MAP, normalizeLegacyPackage } from '@shared/schemas/billingConfig';
import { Header } from './Header';
import { Footer } from './Footer';
import { db } from '../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { dbService } from '../services/dbService';
import {
    CheckCircle, Sparkles, Zap,
    ArrowRight, LayoutGrid, Users,
    ChevronRight, HelpCircle as InfoIcon, X
} from 'lucide-react';
import { BillingInvoiceCard } from './billing/BillingInvoiceCard';
import { UpgradeInfoPopover } from './pricing/UpgradeInfoPopover';
import { EstimateSummaryCard } from './pricing/EstimateSummaryCard';
import { canAccessPoolCreation } from '../utils/auth';
import { setPostAuthIntent } from '../utils/postAuthIntent';
import { addonSeed } from './billing/addonSeed';
import { PaymentSuccessBanner } from './billing/PaymentSuccessBanner';
import { upgradeablePools, isUpgradeableStatus, canCheckoutPool, upgradeStatusLabel } from './billing/upgradeablePools';
import { addonablePools, purchasableAddons, ADDON_LABELS, type AddonablePool, type AddonFeatureConfig } from './billing/addonablePools';
import { BillingConfigSchema } from '@shared/schemas/billingConfig';
import { AddonUpgradeButton } from './billing/AddonUpgradeButton';

interface PricingPageProps {
    user?: User | null;
    isManager?: boolean;
    onLogin: () => void;
    onSignup: () => void;
    onLogout?: () => void;
    onCreatePool?: () => void;
    isLoggedIn: boolean;
}

const DEFAULT_BILLING_CONFIG: BillingConfig = {
    freePlayerThreshold: 10,
    gracePeriodDays: 7,
    pricing: {
        season: [
            { min: 11, max: 25, price: 29 },
            { min: 26, max: 50, price: 59 },
            { min: 51, max: 100, price: 99 },
            { min: 101, max: 9999, price: 149 }
        ],
        bracket: [
            { min: 11, max: 25, price: 19 },
            { min: 26, max: 50, price: 39 },
            { min: 51, max: 100, price: 69 },
            { min: 101, max: 9999, price: 99 }
        ],
        squares: [
            { min: 11, max: 25, price: 9 },
            { min: 26, max: 50, price: 19 },
            { min: 51, max: 100, price: 29 },
            { min: 101, max: 9999, price: 39 }
        ],
        props: [
            { min: 11, max: 25, price: 9 },
            { min: 26, max: 50, price: 19 },
            { min: 51, max: 100, price: 29 },
            { min: 101, max: 9999, price: 39 }
        ]
    },
    features: {
        aiCommissioner: { isPremium: true, addonPrice: 19 },
        smsNotifications: { isPremium: true, addonPrice: 9 },
        whatIfSimulator: { isPremium: true, addonPrice: 9 },
        customBranding: { isPremium: true, addonPrice: 29 }
    },
    trialDays: DEFAULT_TRIAL_DAYS,
    formatTierMap: DEFAULT_FORMAT_TIER_MAP,
    packagesList: [],
    packages: {
        buy_3: 49.00,
        unlimited_1yr: 129.00
    }
};

/* Hero band stays navy chrome (always dark); the pricing content below flips light/dark. */

const contentCard = 'bg-card border border-line';
const contentLabel = 'block font-display font-bold text-[10px] text-faint uppercase tracking-[0.16em]';

export const PricingPage: React.FC<PricingPageProps> = ({
    user,
    isManager = false,
    onLogin,
    onSignup,
    onLogout,
    onCreatePool
}) => {
    const navigate = useNavigate();
    const canCreate = canAccessPoolCreation(user);
    const [searchParams] = useSearchParams();
    const targetPoolId = searchParams.get('poolId');

    // State Variables
    const [config, setConfig] = useState<BillingConfig>(DEFAULT_BILLING_CONFIG);
    /**
     * The STORED `billing_config.features`, or null until one has actually been
     * read. Deliberately NOT `config.features` (codex): `config` falls back to
     * DEFAULT_BILLING_CONFIG, whose add-on prices are non-zero, while the
     * SERVER's `loadBillingConfig` falls back to `addonPrice: 0` for every
     * add-on. Offering from the client default when no config doc exists would
     * put up buttons the server is certain to refuse as "nothing to buy".
     *
     * Raw and unparsed on purpose: a malformed doc leaves the fields `sellable
     * AddonKeys` requires missing, so it offers nothing — which is the right
     * answer for a config nobody can price from.
     */
    const [liveAddonFeatures, setLiveAddonFeatures] = useState<AddonFeatureConfig | null>(null);
    const [userPools, setUserPools] = useState<Pool[]>([]);
    const [selectedPoolId, setSelectedPoolId] = useState<string | null>(targetPoolId);
    /**
     * The raw pool snapshot behind the add-on list (PLAN-PER-POOL-PREMIUM C2).
     * `/pricing` is the surface because it is pool-type agnostic and is already
     * where the lock banner and the lock email send a commissioner — the
     * alternative was a bespoke CTA in three dashboards whose tab strips have
     * nowhere sensible to put one (Kevin's ruling, 2026-08-24, option (a)).
     *
     * ⚠️ RAW, and derived below rather than filtered on the way in. Filtering
     * into state left the list showing the PREVIOUS account's pools after a
     * sign-out or an account switch: the subscription effect returns early when
     * there is no user, so it never clears what it wrote. Deriving from
     * `user?.id` makes the list empty the instant the user goes away, with no
     * effect to remember to write. (codex.)
     */
    const [rawPools, setRawPools] = useState<AddonablePool[]>([]);
    const [selectedPoolData, setSelectedPoolData] = useState<Pool | null>(null);

    // Calculator Inputs State
    const [calcPoolType, setCalcPoolType] = useState<string>('BRACKET');
    const [calcPlayers, setCalcPlayers] = useState<number>(30);
    const [calcAi, setCalcAi] = useState<boolean>(false);
    const [calcSms, setCalcSms] = useState<boolean>(false);
    const [calcSim, setCalcSim] = useState<boolean>(false);

    // Explicit visitor-state machine — all render branching below keys off this.
    const visitorState: 'anon' | 'noPools' | 'hasUpgradeablePools' = !user
        ? 'anon'
        : userPools.length > 0
            ? 'hasUpgradeablePools'
            : 'noPools';

    /**
     * Render the real checkout, not the estimator. True when the user has any
     * upgradeable pool, OR when a ?poolId= deep link resolved to one they can
     * pay for (codex r2 [P1] on T3): the free / locked CTAs now carry a pool id,
     * so the page must be able to sell that pool even if the list is still
     * loading or the pool is not in it.
     */
    const selectedIsPayable =
        !!selectedPoolData &&
        canCheckoutPool(selectedPoolData as never, user?.id) &&
        isUpgradeableStatus(selectedPoolData.billing?.status);

    /**
     * G2 — the create CTAs used to `navigate('/create-pool')` for everyone,
     * including logged-out visitors. That route requires `user &&`
     * (`App.tsx`), so an anonymous click on a button captioned
     * "Build Your Pool — Free to Start / no account needed" was bounced to `/`
     * with no auth modal and no message at all. `canAccessPoolCreation` never
     * checks login, so nothing else caught it either.
     *
     * Now: open the auth modal, remember the intent, and continue to the wizard
     * as soon as the user exists.
     */
    const startCreate = () => {
        if (!canCreate) return;
        if (!user) {
            // The continuation is App's, not this page's: a brand-new account is
            // navigated to /participant on sign-up, which unmounts this page
            // before any effect here could run (codex r2 [P1]).
            setPostAuthIntent('/create-pool');
            onLogin();
            return;
        }
        navigate('/create-pool');
    };

    // Optional config-driven hero promo (shared BillingConfig schema field).
    const heroPromo = config.heroPromo;
    const heroPromoEndsAt = heroPromo?.endsAt != null ? new Date(heroPromo.endsAt).getTime() : Number.NaN;
    const showHeroPromo = Boolean(heroPromo?.code) && Number.isFinite(heroPromoEndsAt) && heroPromoEndsAt > Date.now();

    // Fetch monetization configuration
    useEffect(() => {
        const docRef = doc(db, 'settings', 'billing_config');
        const unsubscribe = onSnapshot(docRef, (docSnap) => {
            if (docSnap.exists()) {
                const raw = docSnap.data();
                setConfig(raw as BillingConfig);
                /**
                 * ⚠️ THE WHOLE DOCUMENT IS PARSED, not just `features` (codex r3).
                 * The server's `loadBillingConfig` runs `BillingConfigSchema`
                 * over the ENTIRE doc and falls back to `addonPrice: 0` for
                 * every add-on if ANY field fails — a broken `pricing` block
                 * included. Reading `features` raw would offer buttons off a
                 * document the server has already rejected wholesale.
                 *
                 * Same schema, so the two cannot disagree about what "valid"
                 * means. `setConfig` keeps its existing raw behaviour: the
                 * calculator's display is not this finding's business.
                 */
                const parsed = BillingConfigSchema.safeParse(raw);
                setLiveAddonFeatures(parsed.success ? parsed.data.features : null);
            } else {
                // A DELETED config must not leave the last-known features
                // standing — the server would be back to $0 add-ons. (codex r3.)
                setLiveAddonFeatures(null);
            }
        }, (err) => {
            console.warn('[PricingPage] Using default pricing config:', err);
            // Unreadable is not "unchanged": offer nothing rather than offer
            // from a snapshot we can no longer confirm.
            setLiveAddonFeatures(null);
        });
        return () => unsubscribe();
    }, []);

    // Fetch the user's UPGRADEABLE pools — trial, grace, free AND locked (G3).
    // Listing only trial/grace is what dead-ended the free-plan 10-player wall,
    // which is the moment both the lock banner and the lock email link here for.
    useEffect(() => {
        if (!user?.id) return;
        const unsubscribe = dbService.subscribeToPools((poolsList) => {
            setUserPools(upgradeablePools(poolsList, user.id));
            // C2: the ADD-ON list, from the same snapshot. Deliberately disjoint
            // from the upgrade list above — that one is pools with hosting still
            // to buy, this one is pools whose hosting is paid and which can be
            // sold a feature. A pool is never in both.
            setRawPools(poolsList as unknown as AddonablePool[]);
        }, (err) => {
            console.error('[PricingPage] Failed subscribing to user pools:', err);
        }, user.id);
        return () => unsubscribe();
    }, [user?.id]);

    /**
     * Derived, never stored: an empty `user` or an unloaded config yields an
     * empty list immediately. `config.features` is what stops us offering an
     * add-on the server would price at $0 and then refuse.
     */
    const addonPools = useMemo(
        () => addonablePools(rawPools, user?.id, liveAddonFeatures),
        [rawPools, user?.id, liveAddonFeatures],
    );

    // Keep selection in sync when the ?poolId= deep link changes after mount.
    useEffect(() => {
        if (targetPoolId) setSelectedPoolId(targetPoolId);
    }, [targetPoolId]);

    // Handle Selected Pool monitoring
    useEffect(() => {
        if (!selectedPoolId) {
            setSelectedPoolData(null);
            return;
        }

        const unsubscribe = dbService.subscribeToPool(selectedPoolId, (pool) => {
            if (pool) {
                setSelectedPoolData(pool);
                // Synchronize calculator inputs to match selected pool for convenience.
                // The type is the one checkout PRICES the pool as (its stored type,
                // normalized exactly as the server does), so the quote shown is the
                // price charged — including legacy 'playoff' and typeless pools.
                setCalcPoolType(checkoutPricingType((pool as { type?: unknown }).type));
                setCalcPlayers((pool as any).estimatedPlayers || ((pool as any).settings?.maxEntriesTotal > 0 ? (pool as any).settings.maxEntriesTotal : 30));
                // ⚠️ `pool.addons` FIRST, `billing.featuresUnlocked` only as the
                // legacy fallback (PLAN-WIZARD-BUYFLOW-FIXES T3). `addons` is the
                // commissioner's own wizard selection, stored top-level by
                // `readLaunchFields`. `featuresUnlocked` is what the pool has
                // ACTIVE — and a trial launch stamps it all-false
                // (`poolCreation.LOCKED_FEATURES`), so seeding from it wiped
                // every add-on the commissioner had picked and the upgrade page
                // opened with nothing selected. Kevin's repro exactly: a $147
                // quote in the wizard, an empty checkout on /pricing.
                const seed = addonSeed(pool);
                setCalcAi(seed.aiCommissioner);
                setCalcSms(seed.smsNotifications);
                setCalcSim(seed.whatIfSimulator);
                // seed.customBranding is deliberately dropped: branding is
                // included with every pool (T4/D1) and is no longer a toggle.
            }
        }, (err) => {
            console.error('[PricingPage] Error fetching pool details:', err);
        });
        return () => unsubscribe();
    }, [selectedPoolId]);

    return (
        <div className="min-h-screen text-[color:var(--text)] font-body bg-page flex flex-col">
            <Header
                user={user || null}
                isManager={isManager}
                onOpenAuth={(mode) => (mode === 'register' ? onSignup : onLogin)()}
                onLogout={onLogout || (() => { })}
                onCreatePool={onCreatePool}
            />

            {/* G5 (codex r1 [P1]) — bundle purchases come back HERE, to
                /pricing?payment=success, not to a pool route. Same banner, the
                bundle message: there is no pool status to wait on. */}
            <PaymentSuccessBanner purchase="bundle" />

            {/* Hero Header Section — navy chrome (always dark) */}
            <section className="relative overflow-hidden pt-24 pb-20 border-b border-[rgba(250,245,233,0.16)] text-white bg-navy-950">
                <div className="absolute inset-0 pointer-events-none">
                </div>

                <div className="max-w-5xl mx-auto px-6 relative z-10 text-center space-y-6 animate-in fade-in slide-in-from-bottom-8 duration-500">
                    <div className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 shadow-md bg-gold-500/10 border border-gold-500/25 backdrop-blur-md">
                        <Sparkles size={14} className="text-gold-400 animate-spin-slow" />
                        <span className="font-display font-bold text-[10px] uppercase tracking-[0.16em] text-gold-400">Pricing & Hosting</span>
                    </div>

                    <h1 className="font-poster font-extrabold uppercase text-4xl md:text-6xl text-white tracking-tight leading-[0.9]">
                        Flexible Pricing for <br />
                        <span className="text-gold-400">Pool Commissioners</span>
                    </h1>

                    <p className="text-base md:text-lg max-w-2xl mx-auto font-body text-[#c9c4b5] leading-relaxed">
                        Start every pool with a <strong className="text-white">14-day free trial</strong>. Upgrade anytime to unlock premium tools, live scoring syncs, AI updates, and SMS alerts.
                    </p>

                    {showHeroPromo && heroPromo && (
                        <div className="mt-6 inline-flex flex-col sm:flex-row items-center gap-3.5 px-6 py-4 rounded-3xl border border-gold-500/25 bg-navy-900/60 backdrop-blur-md shadow-panel relative overflow-hidden max-w-3xl mx-auto">
                            {/* Inner soft glow */}

                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gold-500/10 border border-gold-400/35 font-display font-bold text-[10px] uppercase tracking-[0.08em] text-gold-300 shadow-sm shrink-0">
                                <Sparkles size={12} className="animate-live-pulse" /> {heroPromo.discountLabel || 'Limited-Time Offer'}
                            </span>
                            <span className="text-xs sm:text-sm text-[#f6f0e2] font-body leading-relaxed text-left">
                                Limited-time promo — use code{' '}
                                <code className="px-2 py-0.5 rounded-md bg-navy-950 border border-gold-400/40 text-gold-300 font-mono font-black text-xs shadow-inner">
                                    {heroPromo.code}
                                </code>{' '}
                                at checkout.
                            </span>
                        </div>
                    )}

                    {/* Anonymous visitors get a direct, login-free path into the wizard. */}
                    {visitorState === 'anon' && (
                        <div className="pt-2 space-y-3">
                            <button
                                onClick={startCreate}
                                disabled={!canCreate}
                                title={canCreate ? 'Start building your pool — no account needed' : 'Pool creation is coming soon'}
                                className="inline-flex items-center justify-center gap-2 bg-gold-500 hover:bg-gold-400 text-navy-900 font-display font-bold uppercase tracking-[0.05em] py-4 px-8 rounded-2xl text-sm transition-ui duration-150 fine:hover:-translate-y-px shadow-red-cta group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                            >
                                {canCreate ? (
                                    <>
                                        Build Your Pool — Free to Start
                                        <ArrowRight size={16} className="fine:group-hover:translate-x-1 transition-transform" />
                                    </>
                                ) : (
                                    'Pool Creation Coming Soon'
                                )}
                            </button>
                            <p className="text-xs text-[#c9c4b5] font-body">
                                No account needed to start building — pools of <span className="num">{config.freePlayerThreshold}</span> players or fewer host free.
                            </p>
                        </div>
                    )}
                </div>
            </section>

            {/* Main Interactive Bento Layout */}
            <main className="flex-grow max-w-7xl mx-auto px-4 md:px-8 py-16 w-full">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

                    {/* LEFT COLUMN: Pricing Calculator Settings & User Pools */}
                    <div className="lg:col-span-7 space-y-8">

                        {/* Pool Upgrade Select (If Logged In & Has Trial Pools) */}
                        {visitorState === 'hasUpgradeablePools' && (
                            <div className="bg-card border border-gold-500/25 rounded-3xl p-6 space-y-4 shadow-panel">
                                <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] flex items-center gap-2">
                                    <Sparkles className="text-gold-600 dark:text-gold-400" size={20} />
                                    Your Pools — Ready to Upgrade
                                </h3>
                                <p className="text-xs font-body text-muted">
                                    Select a pool below to complete hosting payment and activate it permanently. Free-plan pools that have hit the player limit are listed here too.
                                </p>
                                <div className="grid grid-cols-1 gap-2.5">
                                    {userPools.map((pool) => (
                                        <button
                                            key={pool.id}
                                            onClick={() => setSelectedPoolId(pool.id)}
                                            className={`w-full flex items-center justify-between p-4 rounded-xl border text-left transition-ui ${
                                                selectedPoolId === pool.id
                                                    ? 'bg-gold-500/10 border-gold-500 shadow-lg'
                                                    : 'bg-surface border-line hover:border-gold-500/40'
                                            }`}
                                        >
                                            <div className="space-y-1">
                                                <span className="text-sm font-display font-bold uppercase text-[color:var(--text)] block">{pool.name}</span>
                                                <span className="text-xs text-faint font-mono capitalize">
                                                    Format: {pool.type.toLowerCase().replace('_', ' ')}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="bg-gold-500/10 border border-gold-500/25 text-gold-600 dark:text-gold-400 font-display font-bold text-[10px] uppercase tracking-[0.08em] px-2.5 py-1 rounded-full">
                                                    {upgradeStatusLabel(pool.billing?.status)}
                                                </span>
                                                <ChevronRight size={16} className="text-muted" />
                                            </div>
                                        </button>
                                    ))}
                                </div>
                                {selectedPoolId && (
                                    <button
                                        onClick={() => setSelectedPoolId(null)}
                                        className="inline-flex items-center gap-1 text-xs font-body text-faint hover:text-[color:var(--text)] transition-colors"
                                    >
                                        <X size={12} /> Clear selection and show calculator
                                    </button>
                                )}
                            </div>
                        )}

                        {/* ADD-ONS FOR ALREADY-PAID POOLS (C2).
                            Rendered only when there is something to sell: the
                            list is already filtered to active pools that are
                            missing at least one purchasable add-on, so an empty
                            list means every pool owns everything and a heading
                            would be noise. */}
                        {addonPools.length > 0 && (
                            <div className="bg-card border border-line rounded-3xl p-6 space-y-4 shadow-panel">
                                <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] flex items-center gap-2">
                                    <Sparkles className="text-gold-600 dark:text-gold-400" size={20} />
                                    Add-ons for your active pools
                                </h3>
                                <p className="text-xs font-body text-muted">
                                    These pools are paid for and running. Add a feature to one at any point in the season — it switches on by itself the moment the payment completes. The price is shown at checkout before anything is charged.
                                </p>
                                <div className="grid grid-cols-1 gap-2.5">
                                    {addonPools.map((pool: AddonablePool) => (
                                        <div
                                            key={pool.id}
                                            className="w-full p-4 rounded-xl border border-line bg-surface space-y-3"
                                        >
                                            <div className="space-y-1">
                                                <span className="text-sm font-display font-bold uppercase text-[color:var(--text)] block">{pool.name}</span>
                                                <span className="text-xs text-faint font-mono capitalize">
                                                    Format: {String(pool.type ?? '').toLowerCase().replace('_', ' ')}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {purchasableAddons(pool, liveAddonFeatures).map((addon) => (
                                                    <AddonUpgradeButton
                                                        key={addon}
                                                        pool={pool as never}
                                                        addon={addon}
                                                        label={ADDON_LABELS[addon]}
                                                        className="inline-flex items-center gap-1.5 border border-gold-500/60 text-gold-700 dark:text-gold-300 px-4 py-2 rounded-md font-display font-bold uppercase text-[10px] tracking-[0.08em] transition-ui duration-150 hover:bg-gold-500/10 disabled:opacity-50 disabled:cursor-not-allowed"
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Interactive Billing Calculator Panel — hidden when a PAYABLE pool is selected (that pool's checkout on the right is authoritative; the estimator is for exploring pricing before you pick a pool). A deep link to a pool the visitor cannot pay for keeps the estimator, since the right column stays estimate-only too. */}
                        {!selectedIsPayable && (
                        <div className={`${contentCard} p-6 md:p-8 rounded-3xl space-y-6 shadow-panel backdrop-blur-md hover:border-gold-500/40 transition-ui duration-300 relative overflow-hidden`}>
                            <section data-guide="P07" className="mx-auto my-6 w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 text-[color:var(--text)]">
                                <h2 className="font-display font-bold uppercase text-xl">Compare two group sizes</h2>
                                <p className="mt-3 leading-relaxed">Planning for 50 players with one more on the fence? Try 50 and 51 with the same format and extras. If the price changes, check the group size tier before you invite anyone.</p>
                                <p className="mt-3 leading-relaxed">The hosting estimate is separate from player buy-ins. Confirm the final quote and any promotion at checkout.</p>
                            </section>
                            {/* Inner background blob */}

                            <div className="space-y-2 relative z-10">
                                <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] flex items-center gap-2">
                                    <LayoutGrid size={22} className="text-gold-600 dark:text-gold-400" />
                                    Interactive Price Estimator
                                </h3>
                                <p className="text-xs font-body text-muted leading-relaxed">
                                    Estimate your custom hosting plan based on format, estimated participant size, and premium additions.
                                </p>
                                {visitorState !== 'hasUpgradeablePools' && !selectedIsPayable && (
                                    <p className="text-[10px] font-display font-bold uppercase tracking-[0.08em] text-gold-600 dark:text-gold-400">
                                        Estimate only — launch a pool to purchase
                                    </p>
                                )}
                            </div>

                            <div className="space-y-6 relative z-10">
                                {/* 1. Format Select */}
                                <div>
                                    <label className={`${contentLabel} mb-3`}>
                                        Select Pool Format
                                    </label>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                        {[
                                            { k: 'BRACKET', label: 'Bracket Tree' },
                                            { k: 'SQUARES', label: 'Gameday Grid' },
                                            { k: 'PROPS', label: 'Props Sheet' },
                                            { k: 'NFL_PICKEM', label: 'Pick\'em' },
                                            { k: 'NFL_SURVIVOR', label: 'Survivor' },
                                            { k: 'NFL_MARGIN', label: 'Margin' }
                                        ].map(f => (
                                            <button
                                                key={f.k}
                                                onClick={() => {
                                                    setCalcPoolType(f.k);
                                                    if (f.k === 'SQUARES') setCalcPlayers(100);
                                                    // What-If Simulator is a Bracket-only add-on (matches the checkout gating); clear it when switching to another format.
                                                    if (f.k.toUpperCase() !== 'BRACKET') setCalcSim(false);
                                                }}
                                                className={`py-3.5 px-3 rounded-2xl text-xs font-display font-bold uppercase tracking-[0.05em] transition-ui border ${
                                                    calcPoolType === f.k
                                                        ? 'bg-gold-500/15 text-[color:var(--text)] border-gold-500 shadow-lg shadow-gold-500/10'
                                                        : 'bg-surface text-muted border-line hover:border-gold-500/30 hover:text-[color:var(--text)]'
                                                }`}
                                            >
                                                {f.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* 2. Player Input Slider (if not Squares which is locked at 100) */}
                                {calcPoolType !== 'SQUARES' && (
                                    <div className="space-y-4 bg-surface p-5 rounded-2xl border border-line">
                                        <div className="flex justify-between items-center text-xs font-display font-bold uppercase text-muted">
                                            <span className="tracking-[0.16em] text-[10px]">Estimated Participants</span>
                                            <span className="text-gold-600 dark:text-gold-400 text-sm font-mono font-black bg-gold-500/10 px-3 py-1 rounded-full border border-gold-500/25 num">{calcPlayers} Players</span>
                                        </div>
                                        <div className="flex gap-4 items-center">
                                            <input
                                                type="range"
                                                min="1"
                                                max="150"
                                                value={calcPlayers}
                                                onChange={(e) => setCalcPlayers(Number(e.target.value))}
                                                className="flex-grow h-2 rounded-lg appearance-none cursor-pointer bg-line accent-gold-600 focus:outline-none"
                                            />
                                            <input
                                                type="number"
                                                value={calcPlayers}
                                                min={1}
                                                onChange={(e) => setCalcPlayers(Math.max(1, Number(e.target.value) || 1))}
                                                className="w-16 bg-card border border-line rounded-xl px-2 py-2 text-center text-[color:var(--text)] font-bold outline-none font-mono num focus:border-gold-500/50 transition-colors"
                                            />
                                        </div>
                                        {calcPlayers <= config.freePlayerThreshold && (
                                            <div className="p-3.5 bg-[#0F7B4A]/15 border border-[#0F7B4A]/40 text-emerald-600 dark:text-emerald-400 text-xs rounded-xl flex items-center gap-2.5 animate-in fade-in">
                                                <Sparkles size={14} className="animate-live-pulse" />
                                                <span>Under <span className="num">{config.freePlayerThreshold}</span> players? This pool qualifies for the <strong className="text-[color:var(--text)]">Free Tier</strong>!</span>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* 3. Feature Add-ons selection */}
                                <div className="space-y-3">
                                    <label className={contentLabel}>
                                        Premium Upgrades (Optional)
                                    </label>
                                    <div className="space-y-2.5">
                                        {config.features.aiCommissioner.isPremium && (
                                            <label className={`flex items-center justify-between cursor-pointer p-4 bg-surface border rounded-2xl hover:border-gold-500/30 hover:bg-card transition-ui duration-300 ${
                                                calcAi ? 'border-gold-500 bg-gold-500/5' : 'border-line'
                                            }`}>
                                                <div className="flex gap-3 items-center">
                                                    <div className={`p-2.5 rounded-xl bg-gold-500/10 text-gold-600 dark:text-gold-400 border border-gold-500/25`}>
                                                        <Zap size={16} />
                                                    </div>
                                                    <div>
                                                        <span className="text-sm font-display font-bold uppercase text-[color:var(--text)] block flex items-center gap-1">
                                                            AI Commissioner Newsletter
                                                            <UpgradeInfoPopover
                                                                title="AI commissioner"
                                                                description="Generates weekly recaps, round-by-round highlights, and humorous trash-talking articles automatically. Uses state-of-the-art Claude AI tailored exactly to your pool's rules and active standings."
                                                            />
                                                        </span>
                                                        <span className="text-xs font-body text-muted">Auto-generate trash-talk posts & round recaps (+<span className="num">${config.features.aiCommissioner.addonPrice}</span>)</span>
                                                    </div>
                                                </div>
                                                <input
                                                    type="checkbox"
                                                    checked={calcAi}
                                                    onChange={(e) => setCalcAi(e.target.checked)}
                                                    className="w-5 h-5 rounded border-line bg-surface text-gold-500 focus:ring-gold-500 cursor-pointer"
                                                />
                                            </label>
                                        )}

                                        {config.features.smsNotifications?.isPremium && (
                                            <label className={`flex items-center justify-between cursor-pointer p-4 bg-surface border rounded-2xl hover:border-gold-500/30 hover:bg-card transition-ui duration-300 ${
                                                calcSms ? 'border-gold-500 bg-gold-500/5' : 'border-line'
                                            }`}>
                                                <div className="flex gap-3 items-center">
                                                    <div className={`p-2.5 rounded-xl bg-navy-600/15 text-navy-700 dark:text-[#c9c4b5] border border-line`}>
                                                        <Users size={16} />
                                                    </div>
                                                    <div>
                                                        <span className="text-sm font-display font-bold uppercase text-[color:var(--text)] block flex items-center gap-1">
                                                            Smart SMS Broadcasts
                                                            <UpgradeInfoPopover
                                                                title="smart sms broadcasts"
                                                                description="Keeps your players active and engaged! Automatically sends SMS notifications to all players when bracket locks are near, pick deadlines approach, payouts are declared, or scores change."
                                                            />
                                                        </span>
                                                        <span className="text-xs font-body text-muted">Deliver text alert pick deadlines & payouts (+<span className="num">${config.features.smsNotifications?.addonPrice}</span>)</span>
                                                    </div>
                                                </div>
                                                <input
                                                    type="checkbox"
                                                    checked={calcSms}
                                                    onChange={(e) => setCalcSms(e.target.checked)}
                                                    className="w-5 h-5 rounded border-line bg-surface text-gold-500 focus:ring-gold-500 cursor-pointer"
                                                />
                                            </label>
                                        )}

                                        {config.features.whatIfSimulator.isPremium && calcPoolType.toUpperCase() === 'BRACKET' && (
                                            <label className={`flex items-center justify-between cursor-pointer p-4 bg-surface border rounded-2xl hover:border-gold-500/30 hover:bg-card transition-ui duration-300 ${
                                                calcSim ? 'border-gold-500 bg-gold-500/5' : 'border-line'
                                            }`}>
                                                <div className="flex gap-3 items-center">
                                                    <div className={`p-2.5 rounded-xl bg-navy-600/15 text-navy-700 dark:text-[#c9c4b5] border border-line`}>
                                                        <CheckCircle size={16} />
                                                    </div>
                                                    <div>
                                                        <span className="text-sm font-display font-bold uppercase text-[color:var(--text)] block flex items-center gap-1">
                                                            Standings What-If Simulator
                                                            <UpgradeInfoPopover
                                                                title="what-if standings simulator"
                                                                description="Enables the interactive simulator dashboard for all players! Participants can model future match outcomes and instantly visualize changes in standings and potential cash payouts."
                                                            />
                                                        </span>
                                                        <span className="text-xs font-body text-muted">Interactive live scenarios modeling standings (+<span className="num">${config.features.whatIfSimulator.addonPrice}</span>)</span>
                                                    </div>
                                                </div>
                                                <input
                                                    type="checkbox"
                                                    checked={calcSim}
                                                    onChange={(e) => setCalcSim(e.target.checked)}
                                                    className="w-5 h-5 rounded border-line bg-surface text-gold-500 focus:ring-gold-500 cursor-pointer"
                                                />
                                            </label>
                                        )}

                                        {/* Custom Branding removed 2026-08-23 (T4/D1): included with
                                            every pool, so it is not an upsell. The config key and the
                                            featuresUnlocked plumbing stay dormant for a future premium
                                            branding tier — see src/config/freeAddons.ts. */}
                                    </div>
                                </div>
                            </div>
                        </div>
                        )}

                        {/* When paying for a specific pool: adjust participant estimate. Format is fixed to the pool (changing it would mean re-running the wizard), but size drives price so it stays editable. */}
                        {selectedPoolData && (
                            <div className={`${contentCard} p-6 rounded-3xl space-y-4 shadow-panel`}>
                                <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] flex items-center gap-2">
                                    <LayoutGrid size={20} className="text-gold-600 dark:text-gold-400" />
                                    Adjust Participant Estimate
                                </h3>
                                <p className="text-xs font-body text-muted leading-relaxed">
                                    Pricing scales with pool size. Estimate how many players <strong className="text-[color:var(--text)]">{selectedPoolData.name}</strong> will have — change it anytime before paying.
                                </p>
                                <div className="space-y-4 bg-surface p-5 rounded-2xl border border-line">
                                    <div className="flex justify-between items-center text-xs font-display font-bold uppercase text-muted">
                                        <span className="tracking-[0.16em] text-[10px]">Estimated Participants</span>
                                        <span className="text-gold-600 dark:text-gold-400 text-sm font-mono font-black bg-gold-500/10 px-3 py-1 rounded-full border border-gold-500/25 num">{calcPlayers} Players</span>
                                    </div>
                                    <div className="flex gap-4 items-center">
                                        <input type="range" min="1" max="150" value={calcPlayers}
                                            onChange={(e) => setCalcPlayers(Number(e.target.value))}
                                            className="flex-grow h-2 rounded-lg appearance-none cursor-pointer bg-line accent-gold-600 focus:outline-none" />
                                        <input type="number" value={calcPlayers} min={1}
                                            onChange={(e) => setCalcPlayers(Math.max(1, Number(e.target.value) || 1))}
                                            className="w-16 bg-card border border-line rounded-xl px-2 py-2 text-center text-[color:var(--text)] font-bold outline-none font-mono num focus:border-gold-500/50 transition-colors" />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* RIGHT COLUMN: state-driven — real checkout for trial pools, estimate-only quote otherwise */}
                    <div className="lg:col-span-5 space-y-6">
                        {visitorState === 'hasUpgradeablePools' || selectedIsPayable ? (
                            // ⚠️ `selectedIsPayable`, NOT `selectedPoolData` (codex r3 [P2]).
                            // Pool documents are publicly readable, so a bare
                            // `?poolId=` of somebody else's pool would otherwise
                            // render a full checkout — quote, terms and all —
                            // that only fails at the server's ownership rule.
                            selectedIsPayable ? (
                                <>
                                    <div className="bg-card border border-gold-500/25 p-5 rounded-2xl space-y-2">
                                        <h4 className="text-sm font-display font-bold uppercase text-[color:var(--text)] flex items-center gap-1.5">
                                            <Sparkles size={16} className="text-gold-600 dark:text-gold-400" /> Pay For Selected Pool
                                        </h4>
                                        <div className="text-xs font-body text-muted leading-relaxed">
                                            You are preparing checkout for: <strong className="text-[color:var(--text)] font-mono">{selectedPoolData.name}</strong>.
                                            Applying a validated coupon below updates your Stripe session total immediately!
                                        </div>
                                    </div>

                                    <BillingInvoiceCard
                                        poolId={selectedPoolId || undefined}
                                        poolDoc={selectedPoolData}
                                        pricePaid={selectedPoolData.billing?.pricePaid || 0}
                                        poolName={selectedPoolData.name}
                                        // The type checkout PRICES this pool as, not the
                                        // calculator's format buttons: with a pool picked,
                                        // a click on another format showed that format's
                                        // price while the server charged the pool's own.
                                        poolType={checkoutPricingType((selectedPoolData as { type?: unknown }).type)}
                                        estimatedPlayers={calcPlayers}
                                        hasAiCommissioner={calcAi}
                                        hasSmsNotifications={calcSms}
                                        hasWhatIfSimulator={calcSim}
                                        isWizard={false} // Renders "Complete Payment & Upgrade" button
                                        initialCouponCode={selectedPoolData.billing?.couponCode || ''}
                                    />
                                </>
                            ) : (
                                <>
                                    {/* No pool picked yet — nudge toward the trial list instead of a dead pay button */}
                                    <div className="bg-card border border-gold-500/25 p-5 rounded-2xl space-y-2">
                                        <h4 className="text-sm font-display font-bold uppercase text-[color:var(--text)] flex items-center gap-1.5">
                                            <InfoIcon size={16} className="text-gold-600 dark:text-gold-400" /> Pick a Pool to Check Out
                                        </h4>
                                        <p className="text-xs font-body text-muted leading-relaxed">
                                            Choose a pool from the <strong className="text-[color:var(--text)]">Your Pools — Ready to Upgrade</strong> list to load its checkout here.
                                        </p>
                                    </div>

                                    <EstimateSummaryCard
                                        config={config}
                                        poolType={calcPoolType}
                                        players={calcPlayers}
                                        hasAiCommissioner={calcAi}
                                        hasSmsNotifications={calcSms}
                                        hasWhatIfSimulator={calcSim}
                                    />

                                    <button
                                        onClick={startCreate}
                                        disabled={!canCreate}
                                        className="w-full bg-surface hover:bg-card text-[color:var(--text)] border border-line hover:border-gold-500/40 py-4 px-6 rounded-2xl text-sm font-display font-bold uppercase tracking-[0.05em] transition-ui duration-150 fine:hover:-translate-y-px flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:border-line"
                                        title={canCreate ? 'Launch a new pool' : 'Pool creation is coming soon'}
                                    >
                                        {canCreate ? <>Launch a New Pool Instead
                                        <ArrowRight size={14} className="fine:group-hover:translate-x-1 transition-transform" /></> : 'Pool Creation Coming Soon'}
                                    </button>
                                </>
                            )
                        ) : (
                            <>
                                {/* anon / noPools: estimate only — no payment or checkout card is rendered */}
                                <EstimateSummaryCard
                                    config={config}
                                    poolType={calcPoolType}
                                    players={calcPlayers}
                                    hasAiCommissioner={calcAi}
                                    hasSmsNotifications={calcSms}
                                    hasWhatIfSimulator={calcSim}
                                />

                                <button
                                    onClick={startCreate}
                                    disabled={!canCreate}
                                    className="w-full bg-gold-500 hover:bg-gold-400 text-navy-900 py-4 px-6 rounded-2xl text-sm font-display font-bold uppercase tracking-[0.05em] transition-ui duration-150 fine:hover:-translate-y-px shadow-red-cta flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                                    title={canCreate ? 'Launch a new pool' : 'Pool creation is coming soon'}
                                >
                                    {canCreate ? (
                                        <>
                                            {visitorState === 'anon' ? 'Build Your Pool — Free to Start' : 'Create Your Pool'}
                                            <ArrowRight size={14} className="fine:group-hover:translate-x-1 transition-transform" />
                                        </>
                                    ) : (
                                        'Pool Creation Coming Soon'
                                    )}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Packages & Bundles Section */}
                <div className="mt-20 border-t border-line pt-16 space-y-10 animate-in fade-in">
                    <div className="text-center max-w-2xl mx-auto space-y-3">
                        <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 shadow-sm bg-gold-500/10 border border-gold-500/25">
                            <Sparkles size={14} className="text-gold-600 dark:text-gold-400" />
                            <span className="font-display font-bold text-[10px] uppercase tracking-[0.16em] text-gold-600 dark:text-gold-400">Commissioner Packages</span>
                        </div>
                        <h2 className="font-poster font-extrabold uppercase text-3xl leading-[0.95] text-[color:var(--text)]">
                            Multi-Pool Bundles & Commissioner Packages
                        </h2>
                        <p className="text-sm font-body text-muted leading-relaxed">
                            Are you a professional pool manager? Save big by purchasing reusable pool credits upfront or unlocking unlimited annual hosting for all your pool formats.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-7xl mx-auto pt-6 justify-center">
                        {/* Dynamic Custom Bundles */}
                        {Array.isArray(config.packagesList) && config.packagesList.map(normalizeLegacyPackage).filter(b => b.isActive).length > 0 ? (
                            config.packagesList.map(normalizeLegacyPackage).filter(b => b.isActive).map((b) => {
                                const isUnlimited = b.kind === 'UNLIMITED_PASS';

                                const badgeLabel = isUnlimited ? 'Unlimited Pass' : b.poolType === 'ALL' ? 'Universal Pack' : `${b.poolType} Pack`;
                                const pricePerPoolLabel = isUnlimited
                                    ? 'unlimited hosting'
                                    : `$${(b.price / b.poolsIncluded).toFixed(2)} / pool`;

                                return (
                                    <div key={b.id} className={`${contentCard} rounded-3xl p-6 md:p-8 relative overflow-hidden backdrop-blur-md flex flex-col justify-between hover:border-gold-500/40 transition-ui duration-300 shadow-panel group fine:hover:-translate-y-1`}>
                                        <div className="space-y-4">
                                            <span className="bg-gold-500/10 border border-gold-500/25 text-gold-600 dark:text-gold-300 font-display font-bold text-[10px] uppercase tracking-[0.08em] px-2.5 py-1 rounded-full inline-block">
                                                {badgeLabel}
                                            </span>
                                            <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)]">{b.name}</h3>
                                            <p className="text-xs font-body text-muted leading-relaxed min-h-[48px]">
                                                {b.description}
                                            </p>

                                            {/* Constraints Info */}
                                            <div className="bg-surface p-4 rounded-2xl border border-line space-y-2 text-[10px] font-mono text-muted num">
                                                <div className="flex justify-between">Format: <strong className="text-[color:var(--text)]">{b.poolType}</strong></div>
                                                <div className="flex justify-between">Max size per pool: <strong className="text-[color:var(--text)]">{b.maxPlayersPerPool === 9999 ? 'Unlimited' : `${b.maxPlayersPerPool} players`}</strong></div>
                                                <div className="flex justify-between">Validity: <strong className="text-[color:var(--text)]">{b.kind === 'UNLIMITED_PASS' ? `${b.termDays} days` : 'No expiration'}</strong></div>
                                            </div>

                                            <div className="pt-2 flex items-baseline gap-1.5">
                                                <span className="font-display font-extrabold text-3xl text-[color:var(--text)] num">${Number(b.price).toFixed(2)}</span>
                                                <span className="font-display font-bold text-[10px] text-faint uppercase tracking-[0.08em] num">
                                                    ({pricePerPoolLabel})
                                                </span>
                                            </div>
                                        </div>
                                        <div className="pt-6">
                                            <button
                                                onClick={async () => {
                                                    if (!user) {
                                                        onLogin();
                                                        return;
                                                    }
                                                    try {
                                                        const response = await dbService.createCheckoutSession({
                                                            price: Number(b.price),
                                                            bundleType: b.id,
                                                            poolId: `bundle_${b.id}`,
                                                            poolName: b.name,
                                                            poolType: 'BUNDLE',
                                                            tier: 'bundle',
                                                            successUrl: `${window.location.origin}/payment-success?poolId=bundle_${b.id}`,
                                                            cancelUrl: window.location.href
                                                        } as any);
                                                        if (response?.sessionUrl) {
                                                            window.location.href = response.sessionUrl;
                                                        }
                                                    } catch (err) {
                                                        console.error("Bundle purchase failed:", err);
                                                    }
                                                }}
                                                className="w-full bg-gold-500 hover:bg-gold-400 text-navy-900 font-display font-bold uppercase tracking-[0.05em] py-3.5 px-6 rounded-md text-xs transition-ui duration-150 fine:hover:-translate-y-px shadow-red-cta flex items-center justify-center gap-1.5 group/btn"
                                            >
                                                Purchase {b.name}
                                                <ArrowRight size={12} className="group-hover/btn:translate-x-0.5 transition-transform" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        ) : (
                            <>
                                {/* Package 1: 3-Pool Bundle */}
                                <div className={`${contentCard} p-6 md:p-8 rounded-3xl relative overflow-hidden backdrop-blur-md flex flex-col justify-between hover:border-gold-500/40 transition-ui duration-300 shadow-panel group fine:hover:-translate-y-1`}>
                                    <div className="space-y-4">
                                        <span className="bg-gold-500/10 border border-gold-500/25 text-gold-600 dark:text-gold-300 font-display font-bold text-[10px] uppercase tracking-[0.08em] px-2.5 py-1 rounded-full inline-block">
                                            Most Popular Bundle
                                        </span>
                                        <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)]">3-Pool Credits Package</h3>
                                        <p className="text-xs font-body text-muted leading-relaxed">
                                            Purchase 3 premium pool hosting credits upfront. Use them anytime to instantly upgrade any format (Season, Bracket, Squares, Props) to Premium. Credits never expire!
                                        </p>

                                        <div className="bg-surface p-4 rounded-2xl border border-line space-y-2 text-[10px] font-mono text-muted num">
                                            <div className="flex justify-between">Credits: <strong className="text-[color:var(--text)]">3 Pools Included</strong></div>
                                            <div className="flex justify-between">Validity: <strong className="text-[color:var(--text)]">Never Expires</strong></div>
                                            <div className="flex justify-between">Pool Formats: <strong className="text-[color:var(--text)]">Universal</strong></div>
                                        </div>

                                        <div className="pt-2 flex items-baseline gap-1.5">
                                            <span className="font-display font-extrabold text-3xl text-[color:var(--text)] num">${(config.packages?.buy_3 ?? 49.00).toFixed(2)}</span>
                                            <span className="font-display font-bold text-[10px] text-faint uppercase tracking-[0.08em] num">one-time (${((config.packages?.buy_3 ?? 49.00) / 3).toFixed(2)} / pool)</span>
                                        </div>
                                    </div>
                                    <div className="pt-6">
                                        <button
                                            onClick={async () => {
                                                if (!user) {
                                                    onLogin();
                                                    return;
                                                }
                                                try {
                                                    const response = await dbService.createCheckoutSession({
                                                        price: config.packages?.buy_3 ?? 49.00,
                                                        bundleType: 'buy_3',
                                                        poolId: 'bundle_buy_3',
                                                        poolName: '3-Pool Bundle Package',
                                                        poolType: 'BUNDLE',
                                                        tier: 'bundle',
                                                        successUrl: `${window.location.origin}/payment-success?poolId=bundle_buy_3`,
                                                        cancelUrl: window.location.href
                                                    } as any);
                                                    if (response?.sessionUrl) {
                                                        window.location.href = response.sessionUrl;
                                                    }
                                                } catch (err) {
                                                    console.error("Bundle purchase failed:", err);
                                                }
                                            }}
                                            className="w-full bg-gold-500 hover:bg-gold-400 text-navy-900 font-display font-bold uppercase tracking-[0.05em] py-3.5 px-6 rounded-md text-xs transition-ui duration-150 fine:hover:-translate-y-px shadow-red-cta flex items-center justify-center gap-1.5 group/btn"
                                        >
                                            Purchase 3-Pool Credits Bundle
                                            <ArrowRight size={12} className="group-hover/btn:translate-x-0.5 transition-transform" />
                                        </button>
                                    </div>
                                </div>

                                {/* Package 2: Unlimited Annual Pass */}
                                <div className="bg-card border border-gold-500/35 p-6 md:p-8 rounded-3xl relative overflow-hidden backdrop-blur-md flex flex-col justify-between hover:border-gold-500/70 transition-ui duration-300 shadow-panel group fine:hover:-translate-y-1">
                                    <div className="space-y-4">
                                        <span className="bg-gold-foil text-navy-900 font-display font-bold text-[10px] uppercase tracking-[0.08em] px-2.5 py-1 rounded-full inline-block">
                                            Unlimited Access
                                        </span>
                                        <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)]">1-Year Unlimited Pool Pass</h3>
                                        <p className="text-xs font-body text-muted leading-relaxed">
                                            Unlock absolute freedom! Create and host unlimited pools of any format with unlimited participants for a full 365 days. Perfect for corporate leagues and multi-format clubs.
                                        </p>

                                        <div className="bg-surface p-4 rounded-2xl border border-line space-y-2 text-[10px] font-mono text-muted num">
                                            <div className="flex justify-between">Pool Limit: <strong className="text-[color:var(--text)]">Unlimited pools</strong></div>
                                            <div className="flex justify-between">Duration: <strong className="text-[color:var(--text)]">365 Days</strong></div>
                                            <div className="flex justify-between">Size Limit: <strong className="text-[color:var(--text)]">Unlimited players</strong></div>
                                        </div>

                                        {/* ⚠️ NOT "billed annually" — that names a CADENCE and promises a
                                            second charge next year. There is none: the Pass is a single
                                            Checkout session (`functions/src/stripe.ts` mode:"payment"),
                                            `mode:"subscription"` appears nowhere in `functions/`, and the
                                            Pass stamps a one-off `termEndsAt` that simply expires
                                            (DECISION-COMMERCE-MODEL.md §1/§3). The invoice card carries the
                                            IDENTICAL qualifier string; `tests/commerce-copy-honesty.test.ts`
                                            pins both, so the two surfaces cannot drift apart or drift back. */}
                                        <div className="pt-2 flex items-baseline gap-1.5">
                                            <span className="font-display font-extrabold text-3xl text-[color:var(--text)] num">${(config.packages?.unlimited_1yr ?? 129.00).toFixed(2)}</span>
                                            <span className="font-display font-bold text-[10px] text-faint uppercase tracking-[0.08em]">one-time · 365 days</span>
                                        </div>
                                    </div>
                                    <div className="pt-6">
                                        <button
                                            onClick={async () => {
                                                if (!user) {
                                                    onLogin();
                                                    return;
                                                }
                                                try {
                                                    const response = await dbService.createCheckoutSession({
                                                        price: config.packages?.unlimited_1yr ?? 129.00,
                                                        bundleType: 'unlimited_1yr',
                                                        poolId: 'bundle_unlimited_1yr',
                                                        poolName: '1-Year Unlimited Pool Pass',
                                                        poolType: 'BUNDLE',
                                                        tier: 'bundle',
                                                        successUrl: `${window.location.origin}/payment-success?poolId=bundle_unlimited_1yr`,
                                                        cancelUrl: window.location.href
                                                    } as any);
                                                    if (response?.sessionUrl) {
                                                        window.location.href = response.sessionUrl;
                                                    }
                                                } catch (err) {
                                                    console.error("Bundle purchase failed:", err);
                                                }
                                            }}
                                            className="w-full bg-gold-foil text-navy-900 font-display font-bold uppercase tracking-[0.05em] py-3.5 px-6 rounded-md text-xs transition-ui duration-150 fine:hover:-translate-y-px hover:brightness-105 shadow-[0_6px_16px_rgba(25,25,21,0.28)] flex items-center justify-center gap-1.5 group/btn"
                                        >
                                            Unlock 1-Year Unlimited Pass
                                            <ArrowRight size={12} className="group-hover/btn:translate-x-0.5 transition-transform" />
                                        </button>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </main>

            <Footer />
        </div>
    );
};
