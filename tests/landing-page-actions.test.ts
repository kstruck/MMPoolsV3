import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * THE PAGES THE FOOTER LINKS TO SAY TRUE THINGS AND LEAD SOMEWHERE
 * (Kevin, 2026-12-13).
 *
 * After the footer came back to the homepage, every footer link was clicked on
 * production. All sixteen opened, and six landed on a page with a defect:
 *
 *   - Twitter and Facebook pointed at accounts that do not exist.
 *   - /nfl-playoffs promised "payout calucations for every quarter or half"
 *     (a typo, and Squares wording on a Playoff Challenge page), sold "bracket
 *     and confidence pools" in its title, and had no button.
 *   - /march-madness and /charity had no button either.
 *   - "Blog & Guides" opened a strategy guide; there is no blog.
 *   - /pricing showed an internal label, "Monetization Dashboard V3".
 *   - /about said "glassmorphism", "premium and premium-grade" and "Firestore".
 *
 * These are pinned on the source because each one is a sentence somebody typed,
 * and the next edit to these pages is the one that brings it back.
 */

const read = (rel: string) => readFileSync(resolve(__dirname, '..', rel), 'utf8');
const footer = read('src/components/Footer.tsx');
const playoffs = read('src/components/NFLPlayoffsLanding.tsx');
const madness = read('src/components/MarchMadnessLanding.tsx');
const charity = read('src/components/CharityPage.tsx');
const pricing = read('src/components/PricingPage.tsx');
const about = read('src/components/AboutPage.tsx');
const seo = read('src/seoConfig.ts');
const selector = read('src/components/CreatePoolSelection.tsx');

/** JSX only: the design notes above each component quote the old wording on purpose. */
const jsx = (src: string) => src.slice(src.indexOf('return ('));

describe('footer', () => {
  it('has no social links, because the accounts do not exist', () => {
    const body = jsx(footer);
    expect(body).not.toMatch(/twitter|facebook|x\.com/i);
    // Every remaining anchor is internal: nothing leaves the site from the footer.
    expect(body).not.toMatch(/href="https?:/);
    expect(body).not.toContain('target="_blank"');
  });

  it('labels the strategy link for what it opens, not as a blog', () => {
    expect(jsx(footer)).toContain('<Link to="/how-it-works?view=strategy" className={linkCls}>Strategy Guides</Link>');
    expect(jsx(footer)).not.toMatch(/blog/i);
  });
});

describe('/nfl-playoffs describes the Playoff Challenge', () => {
  const body = jsx(playoffs);

  it('carries neither the typo nor the Squares wording', () => {
    expect(body).not.toContain('calucations');
    expect(body).not.toMatch(/quarter|half\b/i);
  });

  it('says what the format is: rank all 14 teams', () => {
    expect(body).toContain('NFL Playoff Challenge');
    expect(body).toContain('Rank all 14 playoff teams');
  });

  it('page title and description name the Playoff Challenge, not bracket or confidence pools', () => {
    const from = seo.indexOf("'/nfl-playoffs': {");
    expect(from).toBeGreaterThan(-1);
    const entry = seo.slice(from, seo.indexOf('},', from));
    expect(entry).toContain("title: 'NFL Playoff Challenge Pool Hosting | March Melee Pools'");
    expect(entry).toContain('ranked teams and round multipliers');
    expect(entry).not.toMatch(/bracket|confidence/i);
  });

  it('the create button opens and closes with the same switch as the create flow', () => {
    expect(body).toContain('<LandingActions');
    expect(body).toContain('canCreate={canAccessPlayoffCreation(user) && !playoffsStarted}');
    expect(body).toContain('onCreate={onCreatePool}');
    // The create flow's own card reads the same function.
    expect(selector).toContain('canAccessPlayoffCreation(user)');
  });
});

describe('/march-madness has the two buttons, and does not offer a closed format', () => {
  it('renders LandingActions from a switch, not a literal', () => {
    expect(jsx(madness)).toContain('<LandingActions');
    expect(jsx(madness)).toContain('canCreate={BRACKET_CREATION_OPEN}');
    expect(jsx(madness)).toContain('closedLabel={BRACKET_CLOSED_LABEL}');
  });

  /**
   * There is no season switch for brackets: `/create-pool` hard-codes a locked
   * card. So the two files can drift. This is the pawl: while the create flow's
   * bracket card is the locked one, this page must be closed with the same
   * words; when the card becomes a real button, this fails and both get changed.
   */
  it('agrees with the bracket card on /create-pool', () => {
    const cardIsLocked = selector.includes('{/* BRACKET OPTION - DISABLED/OFFSEASON */}');
    const pageIsOpen = /const BRACKET_CREATION_OPEN = true;/.test(madness);
    expect(pageIsOpen, 'the page offers bracket creation while /create-pool locks it').toBe(!cardIsLocked);
    if (cardIsLocked) {
      const label = /const BRACKET_CLOSED_LABEL = '([^']+)';/.exec(madness)?.[1];
      expect(label).toBeTruthy();
      expect(selector, 'the closed wording differs from /create-pool').toContain(label as string);
    }
  });
});

describe('/charity has the two buttons', () => {
  it('renders LandingActions behind the master creation switch', () => {
    expect(jsx(charity)).toContain('<LandingActions');
    expect(jsx(charity)).toContain('canCreate={canAccessPoolCreation(user)}');
    expect(jsx(charity)).toContain('onCreate={onCreatePool}');
  });
});

describe('no internal wording on public pages', () => {
  it('/pricing does not show the internal dashboard name', () => {
    expect(pricing).not.toMatch(/Monetization Dashboard/i);
    expect(pricing).toContain('>Pricing & Hosting</span>');
  });

  it('/about names no database, no CSS style, and no doubled adjective', () => {
    const body = jsx(about);
    expect(body).not.toMatch(/firestore/i);
    expect(body).not.toMatch(/glassmorphism/i);
    expect(body).not.toMatch(/premium and premium/i);
  });
});
