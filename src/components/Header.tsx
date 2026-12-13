import React, { createContext, useCallback, useContext, useState } from 'react';
import { Logo } from './Logo';
import type { User } from '../types';
import {
    LayoutGrid, Shield, LogOut, User as UserIcon, Trophy, RefreshCw, CheckCircle, AlertCircle,
    BarChart3, Menu, X, ClipboardList, Compass, Users, BookOpen, Tag as TagIcon, Sparkles,
    Moon, Sun, Plus,
} from 'lucide-react';
import { authService } from '../services/authService';
import { isSuperAdmin, canCreatePool, canAccessPoolCreation } from '../utils/auth';
import { normalizeRole } from '../utils/roles';
import { logger } from '../utils/logger';
import { useNavigate, useLocation } from 'react-router';
import { ThemeToggle } from './ui/ThemeToggle';
import { useTheme } from '../contexts/ThemeContext';
// PLAN-HELP-SYSTEM T2 / K3: the Help button sits in the right cluster next to
// the theme toggle, in BOTH branches of this header — a signed-out reader on
// the wizard or a public pool needs it as much as a signed-in one.
import { HelpHeaderButton } from './help/HelpHeaderButton';
import { NavMenu, NavMenuItem, NavMenuAction, NavMenuSeparator } from './ui/NavMenu';
import { cn } from './ui/cn';

/*
 * 2026-08-27 grouped-nav redesign — members reported the bar as "too busy".
 *
 * It was: a signed-in commissioner saw THIRTEEN top-level controls (How it
 * Works, Public Pools, Pricing, Live Scores, My Entries, Manage My Pools,
 * Create a New Pool, SuperAdmin, theme, help, My Stats, name, log out), which
 * wrapped onto a second row on any laptop. Thirteen equally-weighted controls
 * is not a menu, it is a wall: nothing is primary, so everything has to be
 * read.
 *
 * It is now SIX, in three bands that map to three questions:
 *   1. "where is my stuff"  -> My Pools           (a disclosure once you also run pools)
 *   2. "what is happening"  -> Live Scores        (flat, gold, time-critical)
 *   3. "what else is there" -> Explore            (disclosure: how it works / features / pricing)
 *   + Public Pools flat, because joining a pool is how the platform grows
 *   + the one primary action (Create a New Pool), Help, and the account menu.
 *
 * Three rules held the redesign together:
 *
 * - GROUP, DO NOT RENAME. Every destination keeps the exact label it had.
 *   `src/help/glossary.ts` tells readers a page is "Reached from Manage My
 *   Pools in the header", and the Help system's own topics name these
 *   controls; a tidier label would have silently falsified all of it. Nothing
 *   was removed either — every route reachable before is still reachable.
 *   `/features` GAINED a door: it was signed-out-only before, and once
 *   Explore existed there was room to end that asymmetry.
 *
 * - ONE PRIMARY ACTION STAYS VISIBLE. Create a New Pool is the only red
 *   control and never moves behind a disclosure. Hiding the money-making
 *   action to win a slot is how nav cleanups quietly cost conversions.
 *
 * - A DISCLOSURE MUST EARN ITS CLICK. A menu holding one item is pure cost, so
 *   "My Pools" renders as a FLAT LINK for a member who only plays, and becomes
 *   a disclosure only once they also run pools and it has two real
 *   destinations. Same for the Explore group, which never has fewer than three
 *   — it still holds exactly three after Public Pools was promoted out of it
 *   to the top level (Kevin, 2026-08-31).
 *
 * Mobile keeps the single hamburger from the 2026-08-23 pass, but the drawer is
 * now sectioned rather than an undifferentiated pile of buttons. It stays FLAT
 * — labelled sections, no nested accordions — because an IA this shallow does
 * not justify making a phone user open two things to reach one page.
 */

interface HeaderProps {
    user: User | null;
    isManager?: boolean;
    onOpenAuth: (mode?: 'login' | 'register') => void;
    onLogout: () => void;
    onCreatePool?: () => void;
}

/* Nav link on the themed header (cream in light, charcoal in dark): DM Sans
   bold, mixed case, accent underline when active. */
const NavLink: React.FC<{
    to: string;
    active?: boolean;
    onClick: () => void;
    children: React.ReactNode;
    className?: string;
}> = ({ to, active, onClick, children, className }) => (
    // A real <a> (a11y audit: every header item was a <button> — no URL
    // preview, no middle-click/open-in-new-tab). Plain left-click stays SPA
    // navigation via onClick; modified clicks fall through to the browser.
    // min-h keeps the touch target at the 24px floor (measured 23px before).
    <a
        href={to}
        aria-current={active ? 'page' : undefined}
        onClick={(e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onClick();
        }}
        className={cn(
            // whitespace-nowrap + shrink-0: the failure mode this header was
            // built to prevent is a label wrapping onto a second row on a
            // laptop. Without these, a two-word label like "Public Pools" is
            // the first thing to break when the row is squeezed (codex r1/r2
            // on the Public Pools promotion). No visual change when there is
            // room; it fails by scrolling rather than by wrapping.
            'relative flex items-center gap-1 min-h-[24px] whitespace-nowrap shrink-0 font-body font-bold text-[15px] pb-0.5 transition-colors',
            active ? 'text-[color:var(--text)]' : 'text-muted hover:text-[color:var(--text)]',
            'after:absolute after:left-0 after:right-0 after:-bottom-0.5 after:h-[2px] after:rounded-full after:bg-gold-500',
            active ? 'after:opacity-100' : 'after:opacity-0 hover:after:opacity-40',
            'after:transition-opacity',
            className
        )}
    >
        {children}
    </a>
);

/* The hamburger names the panel it controls (aria-controls), and the tests
   address the drawer by that same id rather than by a Tailwind class. */
const MOBILE_DRAWER_ID = 'mobile-nav-drawer';

/* Compact header action button. The header follows the theme. */
const chromeBtn =
    'inline-flex items-center gap-1.5 rounded-md px-3.5 min-h-[40px] font-body font-bold text-[14px] transition-ui duration-150 fine:hover:-translate-y-px';

/* Small gold caption over each mobile drawer section. */
const DrawerSection: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="w-full">
        <div className="px-1 pb-1.5 font-display font-extrabold uppercase text-[11px] tracking-[0.14em] text-faint">
            {label}
        </div>
        <div className="flex flex-col gap-0.5">{children}</div>
    </div>
);

/* Lets a drawer row close the drawer AFTER its own handler runs. The drawer
   used to close itself with an `onClickCapture` on its container, which
   silently killed every BUTTON in it on phones (Log In, Get Started, Log Out,
   theme) — see NavMenu for the mechanism. A bubble-phase handler on the
   container is not the fix either: jsx-a11y rightly flags a click handler on
   a static div. So each row closes the drawer itself. */
const DrawerCloseContext = createContext<() => void>(() => {});

/* One row in the mobile drawer. 44px min height — WCAG 2.2 SC 2.5.8 asks for
   24, but a thumb on a phone wants the platform 44. */
const DrawerLink: React.FC<{
    to: string;
    onClick: () => void;
    active?: boolean;
    icon: React.ReactNode;
    className?: string;
    children: React.ReactNode;
}> = ({ to, onClick, active, icon, className, children }) => {
    const close = useContext(DrawerCloseContext);
    return (
    <a
        href={to}
        aria-current={active ? 'page' : undefined}
        onClick={(e) => {
            close();
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onClick();
        }}
        className={cn(
            'flex items-center gap-3 min-h-[44px] rounded-md px-3 font-body font-bold text-[15px] transition-colors',
            active ? 'bg-cream text-[color:var(--text)]' : 'text-muted hover:bg-cream hover:text-[color:var(--text)]',
            className
        )}
    >
        <span className="shrink-0 text-gold-600 dark:text-gold-400" aria-hidden="true">{icon}</span>
        {children}
    </a>
    );
};

const DrawerAction: React.FC<{
    onClick: () => void;
    icon: React.ReactNode;
    className?: string;
    /** Leave the drawer open after the action — for the theme switch, whose
        whole point is seeing the result. Default closes, like every row. */
    keepOpen?: boolean;
    children: React.ReactNode;
}> = ({ onClick, icon, className, keepOpen = false, children }) => {
    const close = useContext(DrawerCloseContext);
    return (
    <button
        type="button"
        onClick={() => { onClick(); if (!keepOpen) close(); }}
        className={cn(
            'flex items-center gap-3 min-h-[44px] rounded-md px-3 text-left font-body font-bold text-[15px] text-muted transition-colors hover:bg-cream hover:text-[color:var(--text)]',
            className
        )}
    >
        <span className="shrink-0 text-gold-600 dark:text-gold-400" aria-hidden="true">{icon}</span>
        {children}
    </button>
    );
};

export const Header: React.FC<HeaderProps> = ({ user, isManager = false, onOpenAuth, onLogout, onCreatePool }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const { theme, toggleTheme } = useTheme();
    const [isResending, setIsResending] = useState(false);
    const [resendStatus, setResendStatus] = useState<'idle' | 'sent' | 'error'>('idle');
    // Mobile drawer (2026-08-23 redesign). The wrapped 8-button cluster ate half
    // a phone screen and was one of the three stacked menus members complained
    // about; on mobile it now lives behind one hamburger.
    const [menuOpen, setMenuOpen] = useState(false);
    const closeDrawer = useCallback(() => setMenuOpen(false), []);

    const isActive = (path: string) => location.pathname === path;
    const isAnyActive = (...paths: string[]) => paths.some(isActive);

    // Both "My Entries" and "Manage My Pools" are tabs of ONE page, which is
    // why grouping them under a single trigger is honest rather than cosmetic.
    // The old bar printed every role next to the name — "KEVIN (SUPER_ADMIN)",
    // but also "(MEMBER)", which told nobody anything and was part of the
    // clutter. The signal worth keeping is the ELEVATED one: an admin should
    // never have to open a menu to learn they are operating with elevated
    // rights. So the chip survives for SUPER_ADMIN and MODERATOR and vanishes
    // for everyone else. (tests/e2e/admin-claims.spec.ts waits on this text to
    // confirm the client saw the promotion before it hits the gated route.)
    const elevatedRole = user && (['SUPER_ADMIN', 'MODERATOR'] as const).find(r => r === normalizeRole(user.role));
    const canManage = isManager || canCreatePool(user);
    const canCreate = canAccessPoolCreation(user);
    const createLabel = canCreate ? 'Create a New Pool' : 'Pool Creation Coming Soon';

    const handleResend = async () => {
        setIsResending(true);
        setResendStatus('idle');
        try {
            await authService.resendVerification();
            setResendStatus('sent');
            setTimeout(() => setResendStatus('idle'), 5000); // Reset after 5s
        } catch (error) {
            logger.error(error);
            setResendStatus('error');
        } finally {
            setIsResending(false);
        }
    };

    logger.log('Header Rendered. User:', user, 'Role:', user?.role);
    return (
        <>
            {user && !user.emailVerified && user.provider === 'password' && (
                <div className="bg-navy-900 text-[#faf5e9] text-xs font-bold text-center py-1 flex justify-center items-center gap-2">
                    <span>Verify your email to secure your account — check your inbox for the link.</span>
                    {resendStatus === 'sent' ? (
                        <span className="flex items-center gap-1 bg-white/15 px-2 py-0.5 rounded-sm">
                            <CheckCircle size={12} /> Sent!
                        </span>
                    ) : resendStatus === 'error' ? (
                        <span className="flex items-center gap-1 bg-brandred-600 px-2 py-0.5 rounded-sm text-white">
                            <AlertCircle size={12} /> Error
                        </span>
                    ) : (
                        <button
                            onClick={handleResend}
                            disabled={isResending}
                            className="underline hover:text-gold-300 flex items-center gap-1 disabled:opacity-50"
                        >
                            {isResending ? <RefreshCw size={12} className="animate-spin" /> : 'Resend Email'}
                        </button>
                    )}
                </div>
            )}
            {/* Sticky everywhere, same as before the redesign — the mobile bar
                is one compact row now that the button cluster lives behind the
                hamburger, so keeping it pinned costs ~73px, not half the
                screen. Surfaces with their own sticky strip (the NFL pool tab
                strip) stack theirs BELOW this one with a top offset. Two
                earlier attempts un-stuck this header instead and both
                regressed some other page's only navigation (codex r2 + r3,
                both P2): /pool/:id also serves Bracket/Playoff/Squares
                dashboards that have no replacement strip. */}
            <header className="bg-page text-[color:var(--text)] border-b border-line sticky top-0 z-50">
                <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-4">
                    <a href="/" aria-label="March Melee Pools home" className="flex items-center gap-3 cursor-pointer rounded-sm" onClick={(e) => {
                        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        e.preventDefault(); setMenuOpen(false); navigate('/');
                    }}>
                        <Logo height="h-9 sm:h-10" />
                    </a>

                    {/* ---------- DESKTOP: destinations, then actions ----------
                        Two clusters with real space between them, instead of one
                        undifferentiated run of controls. Left = where you can
                        GO, right = what you can DO. `hidden md:flex` — the
                        mobile drawer below renders its own markup, because a
                        disclosure inside a drawer would be a second layer to
                        open on the smallest screen. */}
                    <nav aria-label="Main" className="hidden lg:flex flex-1 items-center gap-4 xl:gap-6">
                        {!user ? (
                            <>
                                <NavMenu
                                    label="How it Works"
                                    active={isAnyActive('/how-it-works', '/features')}
                                >
                                    <NavMenuItem
                                        to="/how-it-works"
                                        active={isActive('/how-it-works')}
                                        onClick={() => navigate('/how-it-works')}
                                        icon={<BookOpen size={15} />}
                                        hint="Run or join a pool, start to finish"
                                    >
                                        How it Works
                                    </NavMenuItem>
                                    <NavMenuItem
                                        to="/features"
                                        active={isActive('/features')}
                                        onClick={() => navigate('/features')}
                                        icon={<Sparkles size={15} />}
                                        hint="Everything the platform does"
                                    >
                                        Features
                                    </NavMenuItem>
                                </NavMenu>
                                <NavLink to="/browse" active={isActive('/browse')} onClick={() => navigate('/browse')}>
                                    Public Pools
                                </NavLink>
                                <NavLink to="/pricing" active={isActive('/pricing')} onClick={() => navigate('/pricing')}>
                                    Pricing
                                </NavLink>
                                <NavLink to="/scoreboard" active={isActive('/scoreboard')} onClick={() => navigate('/scoreboard')} className="text-gold-600 hover:text-gold-700 dark:text-gold-400 dark:hover:text-gold-300">
                                    <Trophy size={14} /> Live Scores
                                </NavLink>
                            </>
                        ) : (
                            <>
                                {canManage ? (
                                    <NavMenu label="My Pools" active={isActive('/participant')}>
                                        <NavMenuItem
                                            to="/participant?tab=entries"
                                            onClick={() => navigate('/participant?tab=entries')}
                                            icon={<ClipboardList size={15} />}
                                            hint="Pools you have joined as a participant"
                                        >
                                            My Entries
                                        </NavMenuItem>
                                        <NavMenuItem
                                            to="/participant?tab=commissioner"
                                            onClick={() => navigate('/participant?tab=commissioner')}
                                            icon={<Users size={15} />}
                                            hint="Pools you created and control"
                                        >
                                            Manage My Pools
                                        </NavMenuItem>
                                    </NavMenu>
                                ) : (
                                    // One destination is not a menu. A member who
                                    // only plays gets the direct link.
                                    <NavLink
                                        to="/participant?tab=entries"
                                        active={isActive('/participant')}
                                        onClick={() => navigate('/participant?tab=entries')}
                                    >
                                        <LayoutGrid size={14} /> My Entries
                                    </NavLink>
                                )}

                                <NavLink to="/scoreboard" active={isActive('/scoreboard')} onClick={() => navigate('/scoreboard')} className="text-gold-600 hover:text-gold-700 dark:text-gold-400 dark:hover:text-gold-300">
                                    <Trophy size={14} /> Live Scores
                                </NavLink>

                                {/* TOP LEVEL, NOT UNDER Explore (Kevin, 2026-08-31).
                                    A signed-OUT visitor already got Public Pools as a
                                    flat link; only the signed-in nav buried it behind a
                                    disclosure, so the one destination that grows the
                                    platform got harder to reach the moment somebody
                                    joined. Explore keeps three destinations, so the
                                    "a disclosure must earn its click" rule still holds. */}
                                <NavLink to="/browse" active={isActive('/browse')} onClick={() => navigate('/browse')}>
                                    Public Pools
                                </NavLink>

                                <NavMenu label="Explore" active={isAnyActive('/how-it-works', '/features', '/pricing')}>
                                    <NavMenuItem
                                        to="/how-it-works"
                                        active={isActive('/how-it-works')}
                                        onClick={() => navigate('/how-it-works')}
                                        icon={<BookOpen size={15} />}
                                        hint="Run or join a pool, start to finish"
                                    >
                                        How it Works
                                    </NavMenuItem>
                                    <NavMenuItem
                                        to="/features"
                                        active={isActive('/features')}
                                        onClick={() => navigate('/features')}
                                        icon={<Sparkles size={15} />}
                                        hint="Everything the platform does"
                                    >
                                        Features
                                    </NavMenuItem>
                                    <NavMenuItem
                                        to="/pricing"
                                        active={isActive('/pricing')}
                                        onClick={() => navigate('/pricing')}
                                        icon={<TagIcon size={15} />}
                                        hint="What hosting a pool costs"
                                    >
                                        Pricing
                                    </NavMenuItem>
                                </NavMenu>
                            </>
                        )}
                    </nav>

                    {/* Right cluster: actions, not destinations. */}
                    <div className="hidden lg:flex items-center gap-2">
                        {!user ? (
                            <>
                                <ThemeToggle compact />
                                <HelpHeaderButton />
                                <button
                                    onClick={() => onOpenAuth('login')}
                                    className={cn(chromeBtn, 'text-muted hover:text-[color:var(--text)]')}
                                >
                                    Log In
                                </button>
                                <button
                                    onClick={() => onOpenAuth('register')}
                                    className={cn(chromeBtn, 'bg-gold-500 text-navy-900 hover:bg-gold-400')}
                                >
                                    Get Started
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    onClick={canCreate ? onCreatePool : undefined}
                                    disabled={!canCreate}
                                    className={cn(
                                        chromeBtn,
                                        canCreate
                                            ? 'bg-gold-500 text-navy-900 hover:bg-gold-400'
                                            : 'bg-cream text-faint cursor-not-allowed hover:translate-y-0'
                                    )}
                                    title={canCreate ? 'Create a new pool' : 'Pool creation is coming soon'}
                                >
                                    <Plus size={14} /> {createLabel}
                                </button>

                                {/* The theme switch is on the bar itself, not only in the
                                    account menu: a member must find it without opening
                                    anything (owner report, 2026-12-13). */}
                                <ThemeToggle compact />
                                <HelpHeaderButton />

                                {/* Account. Everything that is about YOU rather
                                    than about pools — stats, profile, theme,
                                    admin, log out — collapses to one trigger
                                    that still shows who is signed in. */}
                                <NavMenu
                                    align="right"
                                    active={isAnyActive('/profile', '/super-admin')}
                                    ariaLabel={`Account menu for ${user.name}`}
                                    triggerClassName="rounded-md border border-line px-3 min-h-[40px] hover:border-[color:var(--text)]"
                                    label={
                                        <span className="flex items-center gap-1.5">
                                            <UserIcon size={14} aria-hidden="true" />
                                            <span className="max-w-[12ch] truncate">{user.name.split(' ')[0]}</span>
                                            {elevatedRole && (
                                                <span className="rounded-[4px] bg-gold-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.08em] text-gold-700 dark:text-gold-300">
                                                    {elevatedRole}
                                                </span>
                                            )}
                                        </span>
                                    }
                                >
                                    <div className="px-3 pt-1.5 pb-2">
                                        <div className="font-body font-bold text-[14px] text-[color:var(--text)]">
                                            {user.name}
                                        </div>
                                        <div className="font-body text-[11px] text-faint">{user.role}</div>
                                    </div>
                                    <NavMenuSeparator />
                                    <NavMenuItem
                                        to={`/profile/${user.id}`}
                                        active={isActive(`/profile/${user.id}`)}
                                        onClick={() => navigate(`/profile/${user.id}`)}
                                        icon={<BarChart3 size={15} />}
                                        hint="My public player profile"
                                    >
                                        My Stats
                                    </NavMenuItem>
                                    <NavMenuItem
                                        to="/profile"
                                        active={isActive('/profile')}
                                        onClick={() => navigate('/profile')}
                                        icon={<UserIcon size={15} />}
                                        hint="Account and notification settings"
                                    >
                                        My Profile
                                    </NavMenuItem>
                                    {isSuperAdmin(user) && (
                                        <>
                                            <NavMenuSeparator />
                                            <NavMenuItem
                                                to="/super-admin"
                                                active={isActive('/super-admin')}
                                                onClick={() => navigate('/super-admin')}
                                                icon={<Shield size={15} />}
                                                className="text-gold-700 hover:text-gold-700 dark:text-gold-300 dark:hover:text-gold-300"
                                            >
                                                SuperAdmin
                                            </NavMenuItem>
                                        </>
                                    )}
                                    <NavMenuSeparator />
                                    <NavMenuAction
                                        onClick={toggleTheme}
                                        icon={theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                                    >
                                        {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
                                    </NavMenuAction>
                                    <NavMenuAction onClick={onLogout} icon={<LogOut size={15} />}>
                                        Log Out
                                    </NavMenuAction>
                                </NavMenu>
                            </>
                        )}
                    </div>

                    {/* ---------- MOBILE: one hamburger, one sectioned drawer ---------- */}
                    {/* Below `lg` the right cluster is hidden, so the theme switch
                        sits beside the hamburger: visible on every page, signed
                        in or not, without opening the drawer. */}
                    <ThemeToggle compact className="lg:hidden ml-auto" />
                    <button
                        className="lg:hidden p-2 text-muted hover:text-[color:var(--text)]"
                        aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                        aria-expanded={menuOpen}
                        aria-controls={MOBILE_DRAWER_ID}
                        onClick={() => setMenuOpen(o => !o)}
                    >
                        {menuOpen ? <X size={22} /> : <Menu size={22} />}
                    </button>
                    {menuOpen && (
                        <div
                            id={MOBILE_DRAWER_ID}
                            // max-h is 80vh, NOT 100vh minus an assumed 73px bar:
                            // the unverified-email strip sits above this header
                            // and makes any hardcoded bar height wrong exactly
                            // for the users who have the most rows to scroll.
                            className="lg:hidden absolute left-0 right-0 top-full max-h-[80vh] overflow-y-auto bg-page border-b border-line shadow-panel px-4 py-4 flex flex-col gap-5"
                        >
                            {/* Rows close the drawer through DrawerCloseContext (see
                                its comment). The theme toggle and Help button
                                deliberately do NOT: switching theme is something
                                you want to see, and Help opens over the top. */}
                            <DrawerCloseContext.Provider value={closeDrawer}>
                            {!user ? (
                                <>
                                    <DrawerSection label="Explore">
                                        <DrawerLink to="/browse" active={isActive('/browse')} onClick={() => navigate('/browse')} icon={<Compass size={16} />}>
                                            Public Pools
                                        </DrawerLink>
                                        <DrawerLink to="/scoreboard" active={isActive('/scoreboard')} onClick={() => navigate('/scoreboard')} icon={<Trophy size={16} />} className="text-gold-600 dark:text-gold-400">
                                            Live Scores
                                        </DrawerLink>
                                        <DrawerLink to="/how-it-works" active={isActive('/how-it-works')} onClick={() => navigate('/how-it-works')} icon={<BookOpen size={16} />}>
                                            How it Works
                                        </DrawerLink>
                                        <DrawerLink to="/features" active={isActive('/features')} onClick={() => navigate('/features')} icon={<Sparkles size={16} />}>
                                            Features
                                        </DrawerLink>
                                        <DrawerLink to="/pricing" active={isActive('/pricing')} onClick={() => navigate('/pricing')} icon={<TagIcon size={16} />}>
                                            Pricing
                                        </DrawerLink>
                                    </DrawerSection>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => { onOpenAuth('login'); closeDrawer(); }}
                                            className={cn(chromeBtn, 'flex-1 justify-center border border-[color:var(--text)] text-[color:var(--text)] hover:bg-cream')}
                                        >
                                            Log In
                                        </button>
                                        <button
                                            onClick={() => { onOpenAuth('register'); closeDrawer(); }}
                                            className={cn(chromeBtn, 'flex-1 justify-center bg-gold-500 text-navy-900 hover:bg-gold-400')}
                                        >
                                            Get Started
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <ThemeToggle />
                                        <HelpHeaderButton />
                                    </div>
                                </>
                            ) : (
                                <>
                                    <button
                                        onClick={canCreate ? () => { onCreatePool?.(); closeDrawer(); } : undefined}
                                        disabled={!canCreate}
                                        className={cn(
                                            chromeBtn,
                                            'w-full justify-center min-h-[44px]',
                                            canCreate
                                                ? 'bg-gold-500 text-navy-900 hover:bg-gold-400'
                                                : 'bg-cream text-faint cursor-not-allowed hover:translate-y-0'
                                        )}
                                        title={canCreate ? 'Create a new pool' : 'Pool creation is coming soon'}
                                    >
                                        <Plus size={16} /> {createLabel}
                                    </button>

                                    <DrawerSection label="My Pools">
                                        <DrawerLink to="/participant?tab=entries" active={isActive('/participant')} onClick={() => navigate('/participant?tab=entries')} icon={<ClipboardList size={16} />}>
                                            My Entries
                                        </DrawerLink>
                                        {canManage && (
                                            <DrawerLink to="/participant?tab=commissioner" onClick={() => navigate('/participant?tab=commissioner')} icon={<Users size={16} />}>
                                                Manage My Pools
                                            </DrawerLink>
                                        )}
                                    </DrawerSection>

                                    <DrawerSection label="Explore">
                                        <DrawerLink to="/scoreboard" active={isActive('/scoreboard')} onClick={() => navigate('/scoreboard')} icon={<Trophy size={16} />} className="text-gold-600 dark:text-gold-400">
                                            Live Scores
                                        </DrawerLink>
                                        <DrawerLink to="/browse" active={isActive('/browse')} onClick={() => navigate('/browse')} icon={<Compass size={16} />}>
                                            Public Pools
                                        </DrawerLink>
                                        <DrawerLink to="/how-it-works" active={isActive('/how-it-works')} onClick={() => navigate('/how-it-works')} icon={<BookOpen size={16} />}>
                                            How it Works
                                        </DrawerLink>
                                        <DrawerLink to="/features" active={isActive('/features')} onClick={() => navigate('/features')} icon={<Sparkles size={16} />}>
                                            Features
                                        </DrawerLink>
                                        <DrawerLink to="/pricing" active={isActive('/pricing')} onClick={() => navigate('/pricing')} icon={<TagIcon size={16} />}>
                                            Pricing
                                        </DrawerLink>
                                    </DrawerSection>

                                    <DrawerSection label={user.name}>
                                        <DrawerLink to={`/profile/${user.id}`} active={isActive(`/profile/${user.id}`)} onClick={() => navigate(`/profile/${user.id}`)} icon={<BarChart3 size={16} />}>
                                            My Stats
                                        </DrawerLink>
                                        <DrawerLink to="/profile" active={isActive('/profile')} onClick={() => navigate('/profile')} icon={<UserIcon size={16} />}>
                                            My Profile
                                        </DrawerLink>
                                        {isSuperAdmin(user) && (
                                            <DrawerLink to="/super-admin" active={isActive('/super-admin')} onClick={() => navigate('/super-admin')} icon={<Shield size={16} />} className="text-gold-700 dark:text-gold-300">
                                                SuperAdmin
                                            </DrawerLink>
                                        )}
                                        <DrawerAction onClick={toggleTheme} keepOpen icon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}>
                                            {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
                                        </DrawerAction>
                                        <DrawerAction onClick={onLogout} icon={<LogOut size={16} />}>
                                            Log Out
                                        </DrawerAction>
                                    </DrawerSection>

                                    <div className="flex items-center gap-2">
                                        <HelpHeaderButton />
                                    </div>
                                </>
                            )}
                            </DrawerCloseContext.Provider>
                        </div>
                    )}
                </div>
            </header>
        </>
    );
};
