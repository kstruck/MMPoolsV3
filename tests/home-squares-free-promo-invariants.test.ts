/**
 * Homepage: squares pools are FREE for a limited time (Kevin, 2026-11-19).
 *
 * Kevin asked for three things on the hero: remove the countdown, turn
 * "Create an NFL Pool" into a squares CTA, and add a FREE tag. Read from the
 * source because `LandingPage` mounts the shared Header (auth, Firebase); the
 * promo card itself is rendered in `src/__tests__/SquaresFreePromo.test.tsx`.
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
        expect(landing).toMatch(/\{squaresPromo && \([\s\S]{0,200}?<SquaresFreePromo \/>/);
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

    it('the holiday card says what the offer is now: a holiday special through Dec 31, not Thanksgiving', () => {
        const promo = read('src/components/landing/SquaresFreePromo.tsx');
        expect(promo).toMatch(/Holiday special · free through Dec 31/);
        expect(promo).not.toMatch(/Thanksgiving special/);
    });

    it('the flags are on today (squares is $0 through 2026-12-31 — the holiday special, extended 2026-12-02)', () => {
        expect(SQUARES_FREE_PROMO).toBe(true);
        expect(SQUARES_CREATION_OPEN).toBe(true);
    });

    it('while it runs, the primary CTA hosts a SQUARES pool and wears the FREE tag', () => {
        const cta = landing.slice(landing.indexOf('{squaresPromo ? ('), landing.indexOf(') : (', landing.indexOf('{squaresPromo ? (')));
        expect(cta).toContain('onClick={canCreateSquares ? onCreateSquaresPool : undefined}');
        expect(cta).toContain("'Host a Squares Pool'");
        expect(cta).toMatch(/canCreateSquares && <FreeTag/);
        // Gated on the SQUARES switch, never the master one.
        expect(landing).toContain('const canCreateSquares = canAccessSquaresCreation(user);');
    });

    it('with the promo off, the hero falls back to the NFL button', () => {
        const fallback = landing.slice(landing.indexOf(') : (', landing.indexOf('{squaresPromo ? (')));
        expect(fallback.slice(0, 900)).toContain("'Create an NFL Pool'");
        expect(fallback.slice(0, 900)).toContain('onClick={canCreate ? onCreatePool : undefined}');
    });
});

describe('hero copy pushes the games that are still viable mid-season (Kevin, 2026-12-02)', () => {
    const hero = landing.slice(landing.indexOf('<h1'), landing.indexOf('{/* Hero Visual */}'));

    it("leads with Super Bowl squares, not Survivor / Pick'em", () => {
        expect(hero).toContain('Super Bowl Squares Pools');
        expect(hero).not.toMatch(/Survivor & Pick'em/);
    });

    it('names the Playoff Challenge and Side Hustle Props, and says the Super Bowl is near', () => {
        expect(hero).toContain('Playoff Challenge');
        expect(hero).toContain('Side Hustle Props');
        expect(hero).toMatch(/Super Bowl is only a few months away/);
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
        const faq = landing.slice(landing.indexOf('Football Pool FAQs'), landing.indexOf('</section>', landing.indexOf('Football Pool FAQs')));
        for (const text of [schemas, faq]) {
            expect(text).toContain('football squares pool work');
            expect(text).not.toMatch(/Survivor|Margin pool|Pick'em/i);
        }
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
