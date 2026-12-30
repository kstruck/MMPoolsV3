/**
 * billingGate.test.tsx — Component tests for BillingGate
 *
 * Tests rendering behavior across all billing states:
 * - free / active → children only, no banner
 * - trial → children + trial countdown banner
 * - grace_period → children + amber warning banner
 * - locked → blur overlay + modal, children blurred
 * - undefined billing → treated as free
 *
 * Runner: vitest + @testing-library/react
 *
 * NOTE: If @testing-library/react is not installed, run:
 *   npm install --save-dev @testing-library/react @testing-library/jest-dom
 */

import { describe, it, expect, vi, afterEach } from 'vitest';

// ─────────────────────────────────────────────────────────────────────────────
// Mock framer-motion before importing the component
// ─────────────────────────────────────────────────────────────────────────────

vi.mock('framer-motion', () => ({
    useReducedMotion: () => false,
  motion: {
    div: ({ children, style, ...props }: any) => (
      <div style={style} {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  Lock: () => <span data-testid="icon-lock">🔒</span>,
  AlertTriangle: () => <span data-testid="icon-alert">⚠️</span>,
  CreditCard: () => <span data-testid="icon-credit">💳</span>,
  Clock: () => <span data-testid="icon-clock">🕐</span>,
  ExternalLink: () => <span data-testid="icon-link">🔗</span>,
  CheckCircle2: () => <span data-testid="icon-paid">✅</span>,
  X: () => <span data-testid="icon-close">✕</span>,
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BillingGate } from '../components/billing/BillingGate';
import gridSource from '../components/Grid.tsx?raw';
import type { PoolBilling } from '../types';

let lastMarkup = '';
const render = (ui: React.ReactElement) => {
  lastMarkup = renderToStaticMarkup(ui);
};
const screen = {
  getByTestId: (id: string) => {
    const hasId = lastMarkup.includes(`data-testid="${id}"`) || lastMarkup.includes(`data-testid='${id}'`);
    if (!hasId) throw new Error(`Could not find element with data-testid: ${id}`);
    return true;
  },
  queryByText: (matcher: RegExp | string) => {
    if (typeof matcher === 'string') {
      return lastMarkup.includes(matcher) ? true : null;
    }
    return matcher.test(lastMarkup) ? true : null;
  },
  getByText: (matcher: RegExp | string) => {
    const matched = typeof matcher === 'string' ? lastMarkup.includes(matcher) : matcher.test(lastMarkup);
    if (!matched) throw new Error(`Could not find text: ${matcher}`);
    return true;
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Test Helpers
// ─────────────────────────────────────────────────────────────────────────────

const TestChild = () => <div data-testid="child-content">Pool Content</div>;

function createPool(billing?: PoolBilling) {
  return { id: 'test-pool', name: 'Test Pool', billing };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Free / Active — Children rendered, no banner
// ─────────────────────────────────────────────────────────────────────────────

describe('BillingGate — free / active state', () => {
  it('should render children without any banner when billing status is "free"', () => {
    const pool = createPool({
      status: 'free',
      tier: 'free_tier',
      pricePaid: 0,
      maxPlayersAllowed: 10,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/trial/i)).toBeNull();
    expect(screen.queryByText(/payment required/i)).toBeNull();
    expect(screen.queryByText(/pool locked/i)).toBeNull();
  });

  // The name of this test used to say "without any banner", which stopped
  // being true when #368 gave `active` a banner — and it never failed, because
  // all it asserts is the children and the ABSENCE OF AN UPGRADE CTA. Renamed
  // to what it checks, so the next reader does not take the old name as a
  // statement that an active pool renders nothing. Section 1b below owns the
  // banner itself.
  it('should render children and no upgrade CTA when billing status is "active"', () => {
    const pool = createPool({
      status: 'active',
      tier: 'standard_tier',
      pricePaid: 29,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: true,
        smsNotifications: true,
        whatIfSimulator: true,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/upgrade/i)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 1a. Free — the participant-cap banner, and the pool type exempt from it
//     (plan K2, Kevin 2026-11-17: SQUARES is exempt from the free-plan cap)
// ─────────────────────────────────────────────────────────────────────────────

describe('BillingGate — free-plan participant cap banner', () => {
  const freePool = (participants: number) => ({
    ...createPool({ status: 'free', tier: 'free_tier', pricePaid: 0, maxPlayersAllowed: 10 } as PoolBilling),
    participantIds: Array.from({ length: participants }, (_, i) => `uid-${i}`),
  });

  // Pins the behaviour every other pool type keeps: the default is unchanged.
  it('still shows the cap banner, and "locked" at the cap, when the cap applies (default)', () => {
    render(
      <BillingGate pool={freePool(10)} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );
    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.getByText(/Participant entries locked!/));
  });

  it('shows no cap banner for a pool type the cap does not apply to, even past ten', () => {
    for (const isCommissioner of [true, false]) {
      render(
        <BillingGate pool={freePool(37)} isCommissioner={isCommissioner} freePlanCapApplies={false}>
          <TestChild />
        </BillingGate>
      );
      expect(screen.getByTestId('child-content')).toBeTruthy();
      expect(screen.queryByText(/Free Plan/i)).toBeNull();
      expect(screen.queryByText(/entries locked/i)).toBeNull();
      expect(screen.queryByText(/Upgrade to Premium/i)).toBeNull();
    }
  });

  // The exemption only removes the free-plan banner. A squares pool that is on
  // a trial still gets the trial banner like any other pool.
  it('leaves the other billing states alone when the cap does not apply', () => {
    render(
      <BillingGate
        pool={createPool({ status: 'trial', trialEndsAt: Date.now() + 3 * 86_400_000 } as PoolBilling)}
        isCommissioner={true}
        freePlanCapApplies={false}
      >
        <TestChild />
      </BillingGate>
    );
    expect(screen.getByText(/trial/i));
  });

  // The squares pool page is the one caller that opts out. Read from source so
  // a refactor of Grid.tsx cannot silently drop the prop and bring the false
  // "N/10" banner back.
  it('the squares grid opts out', () => {
    const src = gridSource;
    const gate = src.slice(src.indexOf('<BillingGate'), src.indexOf('>', src.indexOf('freePlanCapApplies')) + 1);
    expect(gate).toMatch(/freePlanCapApplies=\{false\}/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 1b. Active — commissioner-only "hosting fees paid" banner
//
// `active` was the one status with no banner at all. The rule is deliberately
// narrower than "status === 'active'": a pool activated on the free allocation
// is `active` with `tier: 'free_tier'` and paid NOTHING, so claiming its
// hosting fees are paid would be a fabricated claim on a money surface.
// ─────────────────────────────────────────────────────────────────────────────

const activeBilling = (over: Partial<PoolBilling> = {}): PoolBilling => ({
  status: 'active',
  tier: 'standard_tier',
  pricePaid: 29,
  maxPlayersAllowed: 25,
  featuresUnlocked: {
    aiCommissioner: false,
    smsNotifications: false,
    whatIfSimulator: false,
    customBranding: true,
  },
  ...over,
});

describe('BillingGate — active state, hosting-fees-paid banner', () => {
  it('shows the commissioner a paid banner naming the amount', () => {
    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
    expect(screen.getByText('$29.00 paid')).toBeTruthy();
    expect(screen.getByTestId('icon-paid')).toBeTruthy();
  });

  it('is green with white text, per the request', () => {
    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    // Guards the two things that were actually specified. Without this a theme
    // refactor could silently turn the banner into the same slate gradient as
    // every other banner on the card.
    expect(screen.getByText(/linear-gradient\(135deg, ?#15803d/)).toBeTruthy();
    expect(screen.getByText(/color:#ffffff/)).toBeTruthy();
  });

  it('does NOT show it to a participant', () => {
    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/hosting fees paid/i)).toBeNull();
  });

  it('does NOT claim fees were paid on a FREE-ALLOCATION pool', () => {
    // active + free_tier + pricePaid 0 — the pool that is activated and owes
    // nothing because it was never charged. Claiming "fees paid" here is the
    // fabricated-claim failure this condition exists to avoid.
    render(
      <BillingGate
        pool={createPool(activeBilling({ tier: 'free_tier', pricePaid: 0, maxPlayersAllowed: 10 }))}
        isCommissioner={true}
      >
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/hosting fees paid/i)).toBeNull();
  });

  it('DOES show it on a credit/promo activation, without inventing an amount', () => {
    // A pool credit or a 100%-off coupon leaves pricePaid at 0 but keeps the
    // quoted paid tier. The commissioner owes nothing and genuinely settled —
    // so the banner shows, and the copy must not print "$0.00 paid".
    render(
      <BillingGate
        pool={createPool(activeBilling({ tier: 'premium_tier', pricePaid: 0 }))}
        isCommissioner={true}
      >
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
    expect(screen.getByText(/pool credit or promotion/i)).toBeTruthy();
    expect(screen.queryByText('$0.00 paid')).toBeNull();
  });

  it('DOES show it on a Pool Credit activation, which stays on the free tier', () => {
    // `redeemPoolCreditForPool` sets status active + paidVia 'credit' and never
    // touches `tier` (functions/src/entitlements.ts:446-453). Judging on tier
    // alone denies the banner to a commissioner who spent a credit.
    render(
      <BillingGate
        pool={createPool(activeBilling({ tier: 'free_tier', pricePaid: 0, paidVia: 'credit' }))}
        isCommissioner={true}
      >
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
    expect(screen.getByText(/pool credit or promotion/i)).toBeTruthy();
  });

  it('names the Unlimited Pass on a pool that a pass activated', () => {
    // PLAN-UNLIMITED-PASS-REDEEM: the server writes paidVia 'pass'. A legacy
    // free tier is used here to prove the banner does not depend on the tier.
    render(
      <BillingGate
        pool={createPool(activeBilling({ tier: 'free_tier', pricePaid: 0, paidVia: 'pass' }))}
        isCommissioner={true}
      >
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
    expect(screen.getByText(/with your Unlimited Pass/i)).toBeTruthy();
    expect(screen.queryByText(/pool credit or promotion/i)).toBeNull();
  });

  it('does NOT invent a payment story when the AMOUNT is missing', () => {
    // A coerced 0 would send the copy down the "pool credit or promotion"
    // branch and assert a specific payment method from the absence of data.
    // A legacy record can carry a paid tier with no amount (qodo finding 5).
    const billing = activeBilling();
    delete (billing as Partial<PoolBilling>).pricePaid;

    render(
      <BillingGate pool={createPool(billing)} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
    expect(screen.getByText('This pool is fully activated. Nothing further is due.')).toBeTruthy();
    expect(screen.queryByText(/pool credit or promotion/i)).toBeNull();
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  it('treats a non-numeric pricePaid as missing, not as zero', () => {
    const billing = activeBilling();
    (billing as unknown as Record<string, unknown>).pricePaid = 'NaN';

    render(
      <BillingGate pool={createPool(billing)} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.queryByText(/pool credit or promotion/i)).toBeNull();
    expect(screen.getByText('This pool is fully activated. Nothing further is due.')).toBeTruthy();
  });

  it('does NOT claim fees were paid when the tier is MISSING', () => {
    // `tier` is required by the TypeScript type but not by Firestore, so a
    // legacy pool can lack it. A `!== 'free_tier'` check would pass on
    // `undefined` and assert payment on no evidence. Unknown is not paid.
    const billing = activeBilling();
    delete (billing as Partial<PoolBilling>).tier;

    render(
      <BillingGate pool={createPool(billing)} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/hosting fees paid/i)).toBeNull();
  });

  it('never offers an upgrade CTA on an active pool', () => {
    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.queryByText(/upgrade/i)).toBeNull();
    expect(screen.queryByText('/pricing')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 1c. The commissioner can close the hosting banner
// ─────────────────────────────────────────────────────────────────────────────
// Requested by Kevin 2026-08-05: "I like the banner showing the hosting fees
// were paid, but I would also like to see a way to close it."
//
// The CLICK cannot be tested here — `renderToStaticMarkup` produces a string,
// not a live tree — so what these tests own is the half the markup can prove:
// the control exists and is labelled, and a dismissal already in storage
// suppresses the banner for that pool and only that pool. The storage helper's
// own behaviour is covered directly in
// `src/components/billing/hostingBannerDismissal.test.ts`.

/**
 * The `localStorage` descriptor as this file found it, captured once at module
 * load. The teardown restores THIS rather than assuming there was nothing to
 * restore: vitest shares a worker across test files, so deleting a global this
 * file did not create would leak into whatever runs next under a jsdom-style
 * environment. qodo's finding on PR #374.
 */
const ORIGINAL_LOCAL_STORAGE = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

/** Minimal `localStorage` stand-in; the node env this suite runs in has none. */
function installStorage(seed: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(seed));
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
      setItem: (k: string, v: string) => void data.set(k, String(v)),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: (i: number) => Array.from(data.keys())[i] ?? null,
      get length() {
        return data.size;
      },
    } as Storage,
    configurable: true,
    writable: true,
  });
}

describe('BillingGate — dismissing the hosting-fees-paid banner', () => {
  afterEach(() => {
    if (ORIGINAL_LOCAL_STORAGE) {
      Object.defineProperty(globalThis, 'localStorage', ORIGINAL_LOCAL_STORAGE);
      return;
    }
    delete (globalThis as { localStorage?: Storage }).localStorage;
  });

  it('renders a labelled close control on the banner', () => {
    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('hosting-banner-dismiss')).toBeTruthy();
    expect(screen.getByTestId('icon-close')).toBeTruthy();
    // The icon carries no text, so the accessible name is the only name.
    expect(screen.getByText('aria-label="Dismiss hosting fees notice"')).toBeTruthy();
  });

  it('is a type="button" so it cannot submit a surrounding dashboard form', () => {
    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText('type="button"')).toBeTruthy();
  });

  it('hides the banner when this pool was already dismissed', () => {
    installStorage({ 'mmp:hostingBannerDismissed:test-pool': '1' });

    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/hosting fees paid/i)).toBeNull();
  });

  it('still shows the banner when a DIFFERENT pool was dismissed', () => {
    installStorage({ 'mmp:hostingBannerDismissed:some-other-pool': '1' });

    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
  });

  it('dismissal suppresses ONLY the banner, never the pool content', () => {
    installStorage({ 'mmp:hostingBannerDismissed:test-pool': '1' });

    render(
      <BillingGate pool={createPool(activeBilling())} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
  });

  it('withholds the close control from a pool with no id, keeping the banner', () => {
    // codex holed the first revision here: it kept a session-only dismissal
    // under a shared `''` key, so closing the banner on one unidentifiable
    // pool hid it on the next one. No id, no control, no shared state.
    const { id: _id, ...poolWithoutId } = createPool(activeBilling());

    render(
      <BillingGate pool={poolWithoutId} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/hosting fees paid/i)).toBeTruthy();
    expect(screen.queryByText('data-testid="hosting-banner-dismiss"')).toBeNull();
  });

  it('a dismissal cannot resurrect the banner on a pool that never earned one', () => {
    // Free-allocation pool: the tier check denies it the banner. Storage state
    // must not be able to flip that decision in either direction.
    installStorage({ 'mmp:hostingBannerDismissed:test-pool': '1' });

    render(
      <BillingGate
        pool={createPool(activeBilling({ tier: 'free_tier', pricePaid: 0 }))}
        isCommissioner={true}
      >
        <TestChild />
      </BillingGate>
    );

    expect(screen.queryByText(/hosting fees paid/i)).toBeNull();
    expect(screen.getByTestId('child-content')).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Trial — Children + trial banner visible
// ─────────────────────────────────────────────────────────────────────────────

describe('BillingGate — trial state', () => {
  it('should render children AND a trial banner with days remaining', () => {
    const pool = createPool({
      status: 'trial',
      tier: 'free_tier',
      pricePaid: 0,
      trialEndsAt: Date.now() + 5 * 86_400_000, // 5 days from now
      maxPlayersAllowed: 10,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    // Children should still be rendered
    expect(screen.getByTestId('child-content')).toBeTruthy();
    // Trial banner text
    expect(screen.getByText(/trial ends in/i)).toBeTruthy();
  });

  it('should show "Upgrade Now" button for commissioner during trial', () => {
    const pool = createPool({
      status: 'trial',
      tier: 'free_tier',
      pricePaid: 0,
      trialEndsAt: Date.now() + 3 * 86_400_000,
      maxPlayersAllowed: 10,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/upgrade now/i)).toBeTruthy();
  });

  it('should NOT show "Upgrade Now" button for non-commissioner during trial', () => {
    const pool = createPool({
      status: 'trial',
      tier: 'free_tier',
      pricePaid: 0,
      trialEndsAt: Date.now() + 3 * 86_400_000,
      maxPlayersAllowed: 10,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.queryByText(/upgrade now/i)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Grace period — Children + amber warning banner visible
// ─────────────────────────────────────────────────────────────────────────────

describe('BillingGate — grace_period state', () => {
  it('should render children AND an amber warning banner', () => {
    const pool = createPool({
      status: 'grace_period',
      tier: 'standard_tier',
      pricePaid: 0,
      gracePeriodEndsAt: Date.now() + 3 * 86_400_000,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.getByText(/payment required/i)).toBeTruthy();
  });

  it('should show commissioner-specific message in grace period', () => {
    const pool = createPool({
      status: 'grace_period',
      tier: 'standard_tier',
      pricePaid: 0,
      gracePeriodEndsAt: Date.now() + 5 * 86_400_000,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/complete payment to avoid losing access/i)).toBeTruthy();
  });

  it('should show player-specific message in grace period', () => {
    const pool = createPool({
      status: 'grace_period',
      tier: 'standard_tier',
      pricePaid: 0,
      gracePeriodEndsAt: Date.now() + 5 * 86_400_000,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/pool commissioner needs to complete payment/i)).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Locked — Blur overlay + modal visible, children blurred
// ─────────────────────────────────────────────────────────────────────────────

describe('BillingGate — locked state', () => {
  it('should render children with blur and show a lockout overlay', () => {
    const pool = createPool({
      status: 'locked',
      tier: 'standard_tier',
      pricePaid: 0,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    // Children are rendered but inside a blurred container
    expect(screen.getByTestId('child-content')).toBeTruthy();
    // "Pool Locked" heading should be visible
    expect(screen.getByText(/pool locked/i)).toBeTruthy();
  });

  it('should show "Pay Now" button for commissioner when locked', () => {
    const pool = createPool({
      status: 'locked',
      tier: 'standard_tier',
      pricePaid: 0,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/pay now/i)).toBeTruthy();
  });

  // ── 5. Commissioner vs player — Different messages in locked state ─────

  it('should show commissioner message when locked and isCommissioner=true', () => {
    const pool = createPool({
      status: 'locked',
      tier: 'standard_tier',
      pricePaid: 0,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/your pool has been locked.*complete payment/i)).toBeTruthy();
  });

  it('should show player message when locked and isCommissioner=false', () => {
    const pool = createPool({
      status: 'locked',
      tier: 'standard_tier',
      pricePaid: 0,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByText(/paused while the commissioner completes payment/i)).toBeTruthy();
    expect(screen.getByText(/please contact your pool commissioner/i)).toBeTruthy();
  });

  it('should NOT show "Pay Now" button for player when locked', () => {
    const pool = createPool({
      status: 'locked',
      tier: 'standard_tier',
      pricePaid: 0,
      maxPlayersAllowed: 25,
      featuresUnlocked: {
        aiCommissioner: false,
        smsNotifications: false,
        whatIfSimulator: false,
        customBranding: true,
      },
    });

    render(
      <BillingGate pool={pool} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    // "Pay Now" only shows for commissioner
    expect(screen.queryByText(/^pay now$/i)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Undefined billing — Treated as free, no restrictions
// ─────────────────────────────────────────────────────────────────────────────

describe('BillingGate — undefined billing', () => {
  it('should render children with no banners when billing is undefined', () => {
    const pool = createPool(undefined);

    render(
      <BillingGate pool={pool} isCommissioner={false}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/trial/i)).toBeNull();
    expect(screen.queryByText(/payment required/i)).toBeNull();
    expect(screen.queryByText(/pool locked/i)).toBeNull();
  });

  it('should render children with no banners when billing is undefined (commissioner)', () => {
    const pool = createPool(undefined);

    render(
      <BillingGate pool={pool} isCommissioner={true}>
        <TestChild />
      </BillingGate>
    );

    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.queryByText(/upgrade/i)).toBeNull();
    expect(screen.queryByText(/pay now/i)).toBeNull();
  });
});
