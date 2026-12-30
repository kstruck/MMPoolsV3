import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * PUBLIC POOLS IS A TOP-LEVEL DESTINATION (Kevin, 2026-08-31).
 *
 * *"Move the Public Pools on the main menu out from under Explore and make it
 * its own main menu item."*
 *
 * The asymmetry this fixes: a signed-OUT visitor already got Public Pools as a
 * flat link, while the signed-IN nav buried it behind the Explore disclosure.
 * So the one destination that grows the platform — browsing open pools to join
 * — got HARDER to reach the moment somebody signed up.
 *
 * The header's own doc comment states three rules for this nav. The one at risk
 * here is "a disclosure must earn its click": a menu holding one item is pure
 * cost, and Explore "never has fewer than three". Removing Public Pools leaves
 * How it Works / Features / Pricing — exactly three — so the rule still holds.
 * That is asserted below rather than assumed, because the next promotion out of
 * Explore is the one that breaks it.
 */

const src = readFileSync(resolve(__dirname, '..', 'src/components/Header.tsx'), 'utf8');

/** The signed-in desktop branch: everything after the `) : (` that follows the signed-out nav. */
const signedInNav = (() => {
  const start = src.indexOf("{canManage ? (");
  const end = src.indexOf('{/* Right cluster: actions, not destinations. */}', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
})();

describe('Public Pools sits at the top level of the main menu', () => {
  it('renders as a flat NavLink for a signed-in user, not a menu item', () => {
    expect(signedInNav).toContain(
      `<NavLink to="/browse" active={isActive('/browse')} onClick={() => navigate('/browse')}>`,
    );
    // Bare label, matching how the signed-OUT nav renders the same link. The
    // header exists because it once wrapped onto a second row on a laptop, so a
    // new top-level item takes the narrower of two shapes that both work.
    expect(signedInNav).not.toContain('<Compass size={14} /> Public Pools');
    // The old shape: an item INSIDE the Explore disclosure.
    expect(signedInNav).not.toContain('to="/browse"\n                                        active=');
  });

  it('is no longer one of the Explore disclosure’s destinations', () => {
    // Explore's active-state predicate is the honest list of what it holds.
    expect(signedInNav).toContain(
      `<NavMenu label="Explore" active={isAnyActive('/how-it-works', '/features', '/pricing')}>`,
    );
    expect(signedInNav).not.toContain(`isAnyActive('/browse'`);
  });

  /**
   * 🛑 THE RULE THE HEADER DOC STATES, MEASURED.
   *
   * "A disclosure must earn its click… the Explore group never has fewer than
   * three." If a future change promotes another item out, this fails — which is
   * the point at which Explore should stop being a menu at all.
   */
  it('leaves Explore with three destinations, so it still earns its click', () => {
    const from = signedInNav.indexOf('<NavMenu label="Explore"');
    const to = signedInNav.indexOf('</NavMenu>', from);
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    const explore = signedInNav.slice(from, to);
    const items = explore.match(/<NavMenuItem/g) ?? [];
    expect(items).toHaveLength(3);
    for (const route of ['/how-it-works', '/features', '/pricing']) {
      expect(explore, route).toContain(`to="${route}"`);
    }
    expect(explore).not.toContain('/browse');
  });

  /**
   * GROUP, DO NOT RENAME — the header's first rule. `src/help/glossary.ts` and
   * the Help topics tell readers where controls live by name, so a relabel here
   * would silently falsify them.
   */
  it('keeps the exact label, so the Help copy that names it stays true', () => {
    expect(signedInNav).toContain('Public Pools');
    expect(signedInNav).not.toMatch(/Browse Pools|Open Pools|Find a Pool/);
  });

  /**
   * WIDTH — WHAT IS AND IS NOT ESTABLISHED HERE (codex r1).
   *
   * The header redesign exists because thirteen controls wrapped onto a second
   * row on a laptop, so adding one back at `lg` deserves scrutiny. codex raised
   * exactly that.
   *
   * ⚠️ THIS IS NOT A PIXEL MEASUREMENT. The dev server cannot render without
   * Firebase credentials, so the layout was not measured at 1024px. What IS
   * established: the signed-in nav renders FOUR top-level controls, the same
   * number the signed-OUT nav already ships at the same breakpoint in
   * production today. The new link is also rendered bare (no icon), matching
   * the signed-out treatment of the identical destination.
   *
   * A source COUNT would over-report signed-in as five: `My Pools` and
   * `My Entries` are two branches of one ternary and only ever one renders. So
   * this asserts the DESTINATION SET instead, which does not need that caveat.
   */
  it('renders exactly four top-level destinations for a signed-in user', () => {
    const topLevelRoutes = [...signedInNav.matchAll(/<NavLink\s+to="([^"]+)"/g)].map(m => m[1]);
    // The ternary pair collapses to one slot at runtime.
    const slots = new Set(topLevelRoutes.map(r => r.split('?')[0]));
    expect(slots).toEqual(new Set(['/participant', '/scoreboard', '/browse']));
    // ...plus the Explore disclosure = four controls.
    expect((signedInNav.match(/<NavMenu(?!Item)/g) ?? [])).toHaveLength(2); // My Pools + Explore
  });

  /**
   * The one width property that IS assertable without rendering: a top-level
   * label must never wrap onto a second row, which is the failure this whole
   * header was rebuilt to remove.
   */
  it('top-level links cannot wrap their labels', () => {
    expect(src).toContain('whitespace-nowrap shrink-0');
  });

  it('a signed-out visitor still reaches it directly, as they always did', () => {
    const signedOut = src.slice(0, src.indexOf('{canManage ? ('));
    expect(signedOut).toContain(`<NavLink to="/browse"`);
    expect(signedOut).toContain('Public Pools');
  });

  it('the mobile drawer still lists it as one tap, no accordion', () => {
    // The drawer was already flat; this pins that the promotion did not
    // accidentally nest it.
    expect(src).toContain(`<DrawerLink to="/browse" active={isActive('/browse')} onClick={() => navigate('/browse')} icon={<Compass size={16} />}>`);
  });

  it('the header’s own design note describes the nav it now renders', () => {
    // The comment is load-bearing documentation for the next person; it named
    // "browse" as an Explore destination and would have been a lie.
    const doc = src.slice(0, src.indexOf('interface HeaderProps'));
    expect(doc).toContain('Public Pools flat');
    expect(doc).not.toContain('(disclosure: browse / how it works / pricing)');
  });
});

describe('every Header caller passes the auth MODE through', () => {
  // 🛑 THE DEFECT THIS PINS (2026-09-14, codex rounds 2-3 on the dead-buttons
  // fix). The header's Get Started asks for 'register'. Ten pages handed it a
  // zero-argument login wrapper (`onOpenAuth={onLogin}`, or the inline
  // `() => onOpenAuth('login')`), which silently dropped the argument — so the
  // same button opened the sign-in form on /, /pricing and /contact and the
  // register form everywhere else. TypeScript cannot catch it: a `() => void`
  // is assignable to `(mode?) => void`. So it is pinned on the source.
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = resolve(dir, name);
      return statSync(full).isDirectory() ? walk(full) : full.endsWith('.tsx') ? [full] : [];
    });
  // ALL of src, not just src/components: App.tsx renders <Header> directly on
  // a dozen routes (qodo on #694).
  const root = resolve(__dirname, '..', 'src');
  const callers = walk(root)
    .filter((f) => !f.endsWith('Header.tsx') && !/[\\/]__tests__[\\/]/.test(f))
    .map((f) => ({ rel: f.slice(root.length + 1).replace(/\\/g, '/'), text: readFileSync(f, 'utf8') }))
    .filter(({ text }) => /<Header[\s>]/.test(text));

  it('finds the callers at all', () => {
    expect(callers.length).toBeGreaterThan(10);
  });

  it.each(callers)('$rel', ({ rel, text }) => {
    // One level of nested braces, so `() => { }` is captured whole.
    const values = [...text.matchAll(/onOpenAuth=\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1].trim());
    // `<Header {...props} />` forwards App's own handler untouched — that
    // carries the mode by construction.
    const spreads = /<Header\s+\{\.\.\.props\}/.test(text);
    expect(values.length > 0 || spreads, `${rel} renders <Header> without onOpenAuth`).toBe(true);
    for (const v of values) {
      // A no-op is honest on a surface that only renders signed in
      // (ParticipantDashboard, TournamentSimulator): the signed-out header
      // branch, and with it Log In / Get Started, never mounts there.
      if (/^\(\)\s*=>\s*\{\s*\}$/.test(v)) continue;
      // A hard-coded mode is the bug, whichever way it is spelled.
      expect(v, `${rel}: ${v}`).not.toMatch(/\((['"])(login|register)\1\)/);
      // An inline callback must take the mode and use it. `() => onLogin()`
      // has no literal to catch and still drops it (qodo on #694).
      if (v.includes('=>')) {
        expect(v, `${rel}: inline onOpenAuth must take \`mode\``).toMatch(/^\(?\s*mode\b/);
        expect(v, `${rel}: inline onOpenAuth must branch on \`mode\``).toMatch(/mode\s*===\s*(['"])register\1/);
      }
      // A bare handler name must be one that carries the mode. `onLogin` only
      // qualifies when the page declares it mode-aware.
      if (/^\w+$/.test(v)) {
        const modeAware = ['onOpenAuth', 'handleOpenAuth'].includes(v)
          || new RegExp(`\\b${v}\\??:\\s*\\(mode\\?:`).test(text);
        expect(modeAware, `${rel}: onOpenAuth={${v}} drops the mode`).toBe(true);
      }
    }
  });
});

/**
 * THE THEME SWITCH IS ON THE BAR, ON EVERY PAGE (Kevin, 2026-12-13).
 *
 * *"The light/dark mode button is missing on the menu ... Make sure that the
 * light/dark button works on every page."*
 *
 * Before this, only a signed-OUT visitor on a wide screen had the switch on the
 * bar. A signed-in member had to open the account menu, and anybody on a phone
 * had to open the drawer. A control you must open something to find reads as
 * missing.
 */
describe('the theme switch is visible on the header bar itself', () => {
  const cluster = (() => {
    const start = src.indexOf('{/* Right cluster: actions, not destinations. */}');
    const end = src.indexOf('{/* ---------- MOBILE: one hamburger, one sectioned drawer ---------- */}', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return src.slice(start, end);
  })();
  const [signedOut, signedIn] = (() => {
    const split = cluster.indexOf(') : (');
    expect(split).toBeGreaterThan(-1);
    return [cluster.slice(0, split), cluster.slice(split)];
  })();

  it('desktop, signed out: on the bar', () => {
    expect(signedOut).toContain('<ThemeToggle compact />');
  });

  it('desktop, signed in: on the bar, not only inside the account menu', () => {
    const onBar = signedIn.slice(0, signedIn.indexOf('<NavMenu'));
    expect(onBar).toContain('<ThemeToggle compact />');
  });

  it('below lg: beside the hamburger, outside the drawer, for both branches', () => {
    const start = src.indexOf('{/* ---------- MOBILE: one hamburger, one sectioned drawer ---------- */}');
    const beforeDrawer = src.slice(start, src.indexOf('{menuOpen && (', start));
    expect(beforeDrawer).toContain('<ThemeToggle compact className="lg:hidden ml-auto" />');
    // It comes before the hamburger, so `ml-auto` on it pushes both to the right.
    expect(beforeDrawer.indexOf('<ThemeToggle')).toBeLessThan(beforeDrawer.indexOf("aria-label={menuOpen ? 'Close menu' : 'Open menu'}"));
    // Not gated on the user: one element serves the signed-in and signed-out bar.
    expect(beforeDrawer).not.toMatch(/user\s*[?&]/);
  });
});
