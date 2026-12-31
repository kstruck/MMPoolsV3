/** Use the same Google tag and native session attribution on the app and guides. */
declare global {
    interface Window { dataLayer?: unknown[] }
}
export const GA_ID = 'G-V051BTG0JZ';

// A production build can also be served locally. Require both the build and exact HTTPS origin.
function analyticsAllowed(): boolean {
    try {
        return import.meta.env.PROD && import.meta.env.MODE === 'production' &&
            import.meta.env.VITE_USE_FIREBASE_EMULATOR !== 'true' && !navigator.webdriver &&
            ['https://www.marchmeleepools.com', 'https://marchmeleepools.com'].includes(location.origin);
    } catch { return false; }
}

// Google reads arguments objects, not arrays. Analytics must never interrupt a user action.
function tag(..._args: unknown[]) {
    try {
        if (!analyticsAllowed()) return;
        // eslint-disable-next-line prefer-rest-params
        (window.dataLayer ??= []).push(arguments);
    } catch { /* blocked or unavailable */ }
}

export function startAnalytics(): void {
    if (!analyticsAllowed()) return;
    try {
        tag('js', new Date());
        const url = new URL(location.href);
        // Never put a checkout session into the page_view URL.
        if (url.searchParams.has('session_id')) {
            tag('config', GA_ID, { page_location: url.origin + '/checkout-return', page_title: 'Checkout return', ignore_referrer: true });
        } else if (url.searchParams.has('fill')) {
            // Nor the unsubmitted picks a pick link carries (utils/pickFill).
            url.searchParams.delete('fill');
            tag('config', GA_ID, { page_location: url.href });
        } else {
            tag('config', GA_ID);
        }
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
        document.head.append(script);
    } catch { /* blocked analytics must never prevent app startup */ }
}

type Signal = 'sign_up' | 'pool_created' | 'begin_checkout' | 'calculator_used' | 'grid_customized' | 'grid_print_requested';
export function measure(signal: Signal) {
    try {
        const page = /^\/(football-squares-generator|football-squares-payout-calculator|printable-football-squares)\/$/.test(location.pathname)
            ? location.pathname : '/';
        tag('event', signal, { send_to: GA_ID, page_location: location.origin + page,
            page_title: 'March Melee Pools', page_referrer: '' });
    } catch { /* unavailable browser globals */ }
}

// The static guides have their own entry point. Neither field values nor form
// contents are read. A print request is not evidence that printing completed.
export function startGuideAnalytics() {
    if (!analyticsAllowed()) return;
    try {
        startAnalytics();
        document.getElementById('pot')?.addEventListener('input', () => measure('calculator_used'), { once: true });
        document.getElementById('labels')?.addEventListener('input', () => measure('grid_customized'), { once: true });
        document.getElementById('print')?.addEventListener('click', () => measure('grid_print_requested'), { once: true });
    } catch { /* a blocked tag must not prevent the guide from rendering */ }
}

// Only measure the initial hosting fee. pricePaid is cumulative, so match
// the initial quote as well as the live webhook-confirmed session. Never use
// an entry fee, URL flag, credit, add-on or client quote as revenue.
const pending = 'mmp.analytics.hosting';
export function hostingCheckout(url: string, expected: number | undefined) {
    try {
        if (!analyticsAllowed()) return;
        const checkout = new URL(url);
        if (checkout.origin !== 'https://checkout.stripe.com') return;
        sessionStorage.removeItem(pending);
        if (!expected || !Number.isFinite(expected) || expected <= 0) return;
        const match = checkout.pathname.match(/^\/c\/pay\/(cs_live_[a-zA-Z0-9]{20,})$/);
        if (!match) return;
        measure('begin_checkout');
        sessionStorage.setItem(pending, JSON.stringify({
            tail: match[1].slice(-16), cents: Math.round(expected * 100), started: Date.now(),
        }));
    } catch { /* unavailable storage or unexpected redirect */ }
}

type Receipt = { status?: string; pricePaid?: number; stripeSessionId?: string };
export async function confirmedHosting(session: string | null, billing?: Receipt) {
    try {
        if (!analyticsAllowed()) return;
        if (!session || !/^cs_live_[a-zA-Z0-9]{20,}$/.test(session) ||
            session !== billing?.stripeSessionId || billing.status !== 'active') return;
        const value = billing.pricePaid;
        if (!value || !Number.isFinite(value) || value <= 0) return;
        const raw = sessionStorage.getItem(pending);
        if (!raw) return;
        const record = JSON.parse(raw);
        const age = Date.now() - record.started;
        if (record.tail !== session.slice(-16) || record.cents !== Math.round(value * 100) ||
            !Number.isFinite(age) || age < 0 || age > 86400000) return;
        // Claim synchronously before yielding, including React StrictMode replays.
        sessionStorage.removeItem(pending);
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session));
        const transaction = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
        tag('event', 'purchase', {
            send_to: GA_ID, transaction_id: transaction, currency: 'USD', value,
            items: [{ item_id: 'pool_hosting', item_name: 'Pool hosting', price: value, quantity: 1 }],
            page_location: 'https://www.marchmeleepools.com/checkout-return', page_referrer: '', page_title: 'Checkout return',
        });
    } catch { /* telemetry is optional and never affects entitlement */ }
}
