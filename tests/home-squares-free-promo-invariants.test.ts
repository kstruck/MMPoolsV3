/**
 * Homepage: squares pools are FREE for a limited time (Kevin, 2026-11-19).
 *
 * Kevin asked for three things on the hero: remove the countdown, turn
 * "Create an NFL Pool" into a squares CTA, and add a FREE tag. Read from the
 * source because `LandingPage` mounts the shared Header (auth, Firebase); the
 * promo card itself is rendered in `src/__tests__/SquaresFreePromo.test.tsx`.
 *
 * MELEE KIT REDESIGN (Kevin, 2026-12-12): the homepage was rebuilt to the
 * approved reference — "Build exactly what I gave you, ignore what is
 * currently on the homepage". The framed promo card became a slim strip under
 * the hero, the hero button became the general "Create a pool", and the FAQ
 * left the page. Each rule below keeps its INTENT against the new markup: the
 * promo is still gated on the same three signals, the squares CTA still hosts
 * a SQUARES pool behind the squares switch, and the page still does not sell
 * the closed season-long pools.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SQUARES_FREE_PROMO, SQUARES_CREATION_OPEN } from '../src/config/season';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const landing = read('src/components/LandingPage.tsx');
const app = read('src/App.tsx');

describe('homepage hero — free squares promo', () => {
    it('the countdown is gone from the homepage', () => {
        expect(landing).not.toMatch(/<Countdown\b/);
        expect(landing).not.toMatch(/import \{ Countdown \}/);
    });

    it('the promo shows only while BOTH the promo flag and squares creation are on', () => {
        expect(landing).toContain('const squaresPromo = SQUARES_FREE_PROMO && SQUARES_CREATION_OPEN && squaresLiveFree;');
        // The strip renders ONLY on the promo branch.
        expect(landing.match(/<SquaresFreePromo\b/g)).toHaveLength(1);
        expect(landing).toMatch(/\{squaresPromo \? \(\s*<SquaresFreePromo /);
    });

    it('and only while the LIVE state agrees (qodo on #792): squares not paused, every price tier $0', () => {
        expect(landing).toContain('const squaresLiveFree = useSquaresFreeOffer();');
        const hook = read('src/hooks/useSquaresFreeOffer.ts');
        expect(hook).toContain("doc(db, 'settings', 'billing_config')");
        expect(hook).toContain('squaresHostingIsFree(snap.data())');
        // Hidden until both live signals load, and on a read error.
        expect(hook).toContain('return !flagsLoading && poolTypeFlags.SQUARES !== false && free === true;');
        expect(hook).toContain('() => setFree(false)');
    });

    it('the promo frame is gold and ice only — red is for live/CTA/alerts (docs/UI-REVAMP-GUIDE.md)', () => {
        const promo = read('src/components/landing/SquaresFreePromo.tsx');
        expect(promo).not.toMatch(/via-brandred|from-brandred|to-brandred/);
    });

    it('the card says what the offer is now: free through Jan 31 (Kevin, 2026-12-22), not Dec 31 or Thanksgiving', () => {
        const promo = read('src/components/landing/SquaresFreePromo.tsx');
        expect(promo).toMatch(/Squares special · free through Jan 31/);
        expect(promo).not.toMatch(/Dec 31/);
        expect(read('src/components/ScoreboardPoolInvite.tsx')).toMatch(/free through Jan 31/);
        expect(read('src/components/ScoreboardPoolInvite.tsx')).not.toMatch(/Dec 31/);
        expect(promo).not.toMatch(/Thanksgiving special/);
    });

    it('the scoreboard link stays up through the date it promises, Jan 31 Mountain time', () => {
        const invite = read('src/components/ScoreboardPoolInvite.tsx');
        expect(invite).toContain("Date.parse('2027-02-01T00:00:00-07:00')");
    });

    it('the flags are on today (squares is $0 through 2027-01-31 — extended 2026-12-22)', () => {
        expect(SQUARES_FREE_PROMO).toBe(true);
        expect(SQUARES_CREATION_OPEN).toBe(true);
    });

    it('while it runs, the CTA band hosts a SQUARES pool and says it is free', () => {
        const cta = landing.slice(landing.indexOf('{squaresPromo ? ('), landing.indexOf(') : (', landing.indexOf('{squaresPromo ? (')));
        expect(cta).toContain('<SquaresFreePromo onStart={canCreateSquares ? onCreateSquaresPool : undefined} />');
        // The button and the word "free" live in the strip itself.
        const promo = read('src/components/landing/SquaresFreePromo.tsx');
        expect(promo).toContain('data-testid="hero-host-squares"');
        expect(promo).toContain('onClick={onStart}');
        expect(promo).toMatch(/\{onStart && \(/);
        expect(promo).toMatch(/Squares pools are <span[^>]*>free<\/span>/);
        expect(promo).toContain('Host a free Squares pool');
        // Gated on the SQUARES switch, never the master one.
        expect(landing).toContain('const canCreateSquares = canAccessSquaresCreation(user);');
    });

    it('with the promo off, the strip makes no free offer and no squares start', () => {
        const start = landing.indexOf(') : (', landing.indexOf('{squaresPromo ? ('));
        const fallback = landing.slice(start, landing.indexOf(')}', start));
        expect(fallback.length).toBeGreaterThan(100);
        expect(fallback).not.toMatch(/free/i);
        expect(fallback).not.toContain('onCreateSquaresPool');
        expect(fallback).not.toContain('hero-host-squares');
    });

    it('the hero button creates a pool behind the master switch, promo or not', () => {
        const hero = landing.slice(landing.indexOf('<h1'), landing.indexOf('{/* Hero Visual */}'));
        expect(hero).toContain('onClick={canCreate ? onCreatePool : undefined}');
        expect(hero).toContain('disabled={!canCreate}');
        expect(landing).toContain('const canCreate = canAccessPoolCreation(user);');
    });
});

describe('the homepage offers only the games that are still viable mid-season (Kevin, 2026-12-02; reference hero 2026-12-12)', () => {
    const hero = landing.slice(landing.indexOf('<h1'), landing.indexOf('{/* Hero Visual */}'));
    const cards = read('src/components/landing/FormatExamples.tsx');

    it('the hero is the approved reference headline, and names no closed pool type', () => {
        expect(hero.length).toBeGreaterThan(200);
        expect(hero).toContain('Game day.');
        expect(hero).toContain('Your way.');
        expect(hero).not.toMatch(/Survivor|Pick'em|Margin/i);
    });

    it('the pool cards are Squares, Side Hustle Props and the Playoff Challenge', () => {
        expect(cards).toMatch(/Super Bowl Squares/i);
        expect(cards).toContain('Side Hustle Props');
        expect(cards).toContain('Playoff Challenge');
        expect(cards).not.toMatch(/Survivor|Pick'em|Margin pool/i);
    });
});

describe('the homepage carries the full site menu (Kevin, 2026-12-13)', () => {
    // The first cut of the redesign gave `/` its own four-link header: no Log
    // In, no Get Started, no account menu, so a signed-in member could not log
    // out from the homepage. Kevin: "Add the current menus to the new design
    // ... Include the login/get started buttons."
    it('mounts the shared Header, wired to the real auth and create callbacks', () => {
        expect(landing).toContain("import { Header } from './Header';");
        const el = landing.slice(landing.indexOf('<Header'), landing.indexOf('/>', landing.indexOf('<Header')));
        expect(el).toContain('user={user ?? null}');
        expect(el).toContain("onOpenAuth={(mode) => (mode === 'register' ? onSignup() : onLogin())}");
        expect(el).toContain('onLogout={onLogout');
        expect(el).toContain('onCreatePool={onCreatePool}');
    });

    it('has no second, home-made header or nav', () => {
        expect(landing.match(/<Header\b/g)).toHaveLength(1);
        expect(landing).not.toMatch(/<header\b|<nav\b/);
    });

    it('App hands the homepage both auth modes and logout', () => {
        const el = app.slice(app.indexOf('<LandingPage'), app.indexOf('/>', app.indexOf('<LandingPage')));
        expect(el).toContain("onLogin={() => handleOpenAuth('login')}");
        expect(el).toContain("onSignup={() => handleOpenAuth('register')}");
        expect(el).toContain('onLogout={handleLogout}');
    });
});

describe('closed season-long pools cannot be reached by direct link', () => {
    it.each(['pickem', 'survivor', 'margin'])('/create/%s is behind the season gate', (type) => {
        expect(app).toMatch(new RegExp(`path="/create/${type}" element=\\{\\s*user && canAccessSeasonPoolCreation\\(user\\)`));
    });

    it('the gate is closed today, with a super-admin bypass only', () => {
        expect(read('src/config/season.ts')).toContain('export const NFL_SEASON_POOLS_OPEN = false;');
        expect(read('src/utils/auth.ts')).toContain('return isSuperAdmin(user) || (NFL_SEASON_POOLS_OPEN && canAccessPoolCreation(user));');
    });
});

describe('homepage FAQ does not sell the closed pool types (codex round 2)', () => {
    it('neither the visible FAQ nor the structured data offers to start them', () => {
        const seo = read('src/seoConfig.ts');
        const schemas = seo.slice(seo.indexOf('const homeSchemas'), seo.indexOf('export const SEO_CONFIG'));
        expect(schemas).toContain('football squares pool work');
        expect(schemas).not.toMatch(/Survivor|Margin pool|Pick'em/i);
        // The visible FAQ left the homepage with the redesign (2026-12-12), so
        // the rule now covers the WHOLE page rather than one section of it.
        expect(landing).not.toContain('Football Pool FAQs');
        expect(landing).not.toMatch(/Survivor|Margin pool|Pick'em/i);
    });
});

describe('the squares CTA reaches the squares wizard, signed in or not', () => {
    it('App wires the homepage to the squares handler', () => {
        const el = app.slice(app.indexOf('<LandingPage'), app.indexOf('/>', app.indexOf('<LandingPage')));
        expect(el).toContain('onCreateSquaresPool={handleSquaresPoolCreate}');
    });

    it('an anonymous visitor keeps the intent through sign-up (G2), set BEFORE the auth check', () => {
        const fn = app.slice(app.indexOf('const handleSquaresPoolCreate'), app.indexOf('};', app.indexOf('const handleSquaresPoolCreate')));
        const intent = fn.indexOf("if (!user) setPostAuthIntent('/create/squares');");
        expect(intent).toBeGreaterThan(0);
        expect(intent).toBeLessThan(fn.indexOf('if (!checkAccess()) return;'));
        expect(fn).toContain("navigate('/create/squares');");
    });
});

describe('the homepage follows the light/dark theme (Kevin, 2026-12-13)', () => {
    // The first cut pinned `/` to a cream "paper poster" in both themes. Kevin,
    // on the live site: "The home page is light in color, the rest of the pages
    // are dark." The page now uses the theme tokens like every other page.
    const css = readFileSync(resolve(__dirname, '..', 'src/index.css'), 'utf8');

    it('does not pin the light surface variables any more', () => {
        expect(landing).not.toContain('mk-paper');
        expect(css).not.toContain('.mk-paper');
    });

    it('paints the page and its copy from the theme tokens', () => {
        expect(landing).toContain('min-h-screen bg-page font-body text-[color:var(--text)]');
        // No fixed cream page and no fixed ink copy outside the ink bands.
        expect(landing).not.toContain('bg-[#faf5e9]');
        expect(landing).not.toMatch(/border-\[#191915\]|text-\[#494944\]|border-\[#ccc8bb\]/);
    });

    it('shows the hero art without `multiply` in dark mode', () => {
        // `multiply` over a charcoal page turns the whole picture black.
        const dark = css.slice(css.indexOf('.dark .mk-hero-art {'));
        expect(css).toContain('.dark .mk-hero-art {');
        expect(dark.slice(0, dark.indexOf('}'))).toContain('mix-blend-mode: normal;');
    });
});
