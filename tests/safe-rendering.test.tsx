// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SEO } from '../src/components/SEO';
import { SEO_CONFIG } from '../src/seoConfig';
import { serializeJsonLd } from '../shared/jsonLd';
import { startAnalytics, GA_ID, confirmedHosting, hostingCheckout, measure, startGuideAnalytics } from '../src/analytics';

const EVIL = '</script><script>window.__pwned=1</script><!-- & \u2028 "\'';

describe('JSON-LD', () => {
    it('cannot close its own script element, and loses no data', () => {
        const out = serializeJsonLd({ name: EVIL });
        expect(out).not.toMatch(/[<>&\u2028\u2029]/);
        expect(JSON.parse(out)).toEqual({ name: EVIL });
    });

    it('SEO renders hostile text as data', () => {
        const html = renderToStaticMarkup(<SEO title={EVIL} description={EVIL} schemas={[{ name: EVIL }]} />);
        expect(html.match(/<script/g)).toHaveLength(1);
        expect(html).not.toContain('<script>window');
        const { container } = render(<SEO title="t" description="d" schemas={[{ name: EVIL }]} />);
        const script = document.querySelector('script[type="application/ld+json"]') ?? container.querySelector('script');
        expect(JSON.parse(script!.textContent!)).toEqual({ name: EVIL });
    });

    it('every schema the site publishes is unchanged by it', () => {
        const all = Object.values(SEO_CONFIG as Record<string, { schemas?: object[] }>).flatMap((c) => c.schemas ?? []);
        expect(all.length).toBeGreaterThan(0);
        for (const s of all) expect(JSON.parse(serializeJsonLd(s))).toEqual(JSON.parse(JSON.stringify(s)));
    });
});

describe('raw HTML', () => {
    it('SEO.tsx is the only component that writes it', () => {
        const users = (readdirSync('src', { recursive: true }) as string[])
            .map((f) => f.replace(/\\/g, '/'))
            .filter((f) => /\.tsx?$/.test(f) && !/test/i.test(f))
            .filter((f) => /dangerouslySetInnerHTML|\.(?:inner|outer)HTML\s*=|insertAdjacentHTML|document\.write/.test(readFileSync(`src/${f}`, 'utf8')));
        expect(users).toEqual(['components/SEO.tsx']);
    });

    it('a link built from what a commissioner typed goes through the URL check', () => {
        for (const f of ['components/routes/PoolRoute.tsx', 'components/StatusCard.tsx', 'components/SuperAdmin.tsx']) {
            const src = readFileSync(`src/${f}`, 'utf8');
            expect(src, f).not.toMatch(/href=\{[^}]*charity\??\.url\}/);
            expect(src, f).not.toMatch(/venmo\.com\/u\/\$\{(?!encodeURIComponent)/);
        }
    });
});

function productionBrowser() {
    vi.stubEnv('PROD', true);
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_USE_FIREBASE_EMULATOR', 'false');
    vi.stubGlobal('location', new URL('https://www.marchmeleepools.com/'));
    vi.spyOn(document.head, 'append').mockImplementation(() => {});
}

describe('analytics start-up', () => {
    beforeEach(productionBrowser);
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
    beforeEach(() => { delete window.dataLayer; });
    it('queues the same two commands the inline script did, as arguments objects', () => {
        startAnalytics();
        const q = window.dataLayer as IArguments[];
        expect(q.map((a) => Object.prototype.toString.call(a))).toEqual(['[object Arguments]', '[object Arguments]']);
        expect([q[0][0], q[1][0], q[1][1]]).toEqual(['js', 'config', GA_ID]);
        expect(readFileSync('index.html', 'utf8')).not.toContain('googletagmanager.com/gtag');
        expect(vi.mocked(document.head.append).mock.calls[0][0]).toMatchObject({
            src: 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID,
        });
    });
});

describe('GA4 conversion boundaries', () => {
    beforeEach(productionBrowser);
    afterEach(() => vi.unstubAllEnvs());
    beforeEach(() => { delete window.dataLayer; });
    const id = 'cs_live_123456789012345678901234567890';
    const checkout = 'https://checkout.stripe.com/c/pay/' + id + '#fragment';
    const paid = { status: 'active', pricePaid: 21.25, stripeSessionId: id };
    const events = () => (window.dataLayer ?? []).map(a => Array.from(a as IArguments));
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        delete window.dataLayer;
        sessionStorage.clear();
        window.history.replaceState({}, '', '/');
    });
    it.each([
        'http://localhost:5199', 'https://localhost', 'http://127.0.0.1', 'https://[::1]',
        'https://preview.marchmeleepools.com', 'https://marchmeleepools.com.invalid',
        'http://www.marchmeleepools.com', 'https://marchmeleepools.com:5199',
        'emulator', 'development', 'e2e', 'webdriver',
    ])('no scripts, events or checkout storage on %s', async (target) => {
        if (target === 'emulator') vi.stubEnv('VITE_USE_FIREBASE_EMULATOR', 'true');
        else if (target === 'development') vi.stubEnv('PROD', false);
        else if (target === 'e2e') vi.stubEnv('MODE', 'e2e');
        else if (target === 'webdriver') vi.stubGlobal('navigator', { webdriver: true });
        else vi.stubGlobal('location', new URL(target));
        startAnalytics();
        startGuideAnalytics();
        for (const event of ['sign_up', 'pool_created', 'begin_checkout', 'calculator_used', 'grid_customized', 'grid_print_requested'] as const) measure(event);
        hostingCheckout(checkout, 21.25);
        expect(sessionStorage.length).toBe(0);
        sessionStorage.setItem('mmp.analytics.hosting', JSON.stringify({ tail: id.slice(-16), cents: 2125, started: Date.now() }));
        await confirmedHosting(id, paid);
        expect(sessionStorage.length).toBe(1);
        expect(document.head.append).not.toHaveBeenCalled();
        expect(window.dataLayer).toBeUndefined();
    });
    it('allows the production apex', () => {
        vi.stubGlobal('location', new URL('https://marchmeleepools.com'));
        startAnalytics();
        expect(document.head.append).toHaveBeenCalledOnce();
    });
    it('requires same-tab live checkout, matching server session and amount, and counts once', async () => {
        await confirmedHosting(id, paid);
        hostingCheckout(checkout, 21.25);
        await confirmedHosting(null, paid);
        await confirmedHosting(id, { ...paid, status: 'trial' });
        await confirmedHosting(id, { ...paid, pricePaid: 42.50 });
        await confirmedHosting(id, { ...paid, stripeSessionId: 'other' });
        expect(events().map(e => e[1])).toEqual(['begin_checkout']);
        vi.stubGlobal('crypto', (await import('node:crypto')).webcrypto);
        await Promise.all([confirmedHosting(id, paid), confirmedHosting(id, paid)]);
        expect(events()[1]).toEqual(['event', 'purchase', expect.objectContaining({
            currency: 'USD', value: 21.25, transaction_id: expect.stringMatching(/^[a-f0-9]{64}$/),
        })]);
        expect(events()).toHaveLength(2);
        expect(JSON.stringify(events())).not.toContain(id);
    });
    it('ignores free, test, expired and unverified returns', async () => {
        hostingCheckout('/pool/fake?payment=success', 20);
        hostingCheckout(checkout.replace('cs_live_', 'cs_test_'), 21.25);
        hostingCheckout(checkout, undefined);
        hostingCheckout(checkout, 0);
        expect(events()).toHaveLength(0);
        await confirmedHosting(id, paid);
        hostingCheckout(checkout, 21.25);
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86400001);
        await confirmedHosting(id, paid);
        expect(events().some(e => e[1] === 'purchase')).toBe(false);
    });
    it('keeps checkout and private values out of the event payload', () => {
        vi.stubGlobal('location', new URL('https://www.marchmeleepools.com/pool/private?payment=success&session_id=' + id));
        startAnalytics();
        measure('pool_created');
        measure('sign_up');
        expect(JSON.stringify(events())).not.toMatch(/private|session_id|cs_live_/);
        expect(events().slice(2).map(e => e[1])).toEqual(['pool_created', 'sign_up']);
    });
    it('keeps the picks of a pick link out of the page view', () => {
        vi.stubGlobal('location', new URL('https://www.marchmeleepools.com/pool/p1?tab=picks&week=15&fill=401873124.SF.16'));
        startAnalytics();
        expect(events()[1]).toEqual(['config', GA_ID, { page_location: 'https://www.marchmeleepools.com/pool/p1?tab=picks&week=15' }]);
    });
    it('counts each guide interaction once without sending inputs', () => {
        vi.stubGlobal('location', new URL('https://www.marchmeleepools.com/football-squares-generator/'));
        const script = vi.spyOn(document.head, 'append').mockImplementation(() => {});
        const fixture = document.createElement('div');
        fixture.innerHTML = '<form id="labels"><input value="Private label"></form><form id="pot"></form><button id="print"></button>';
        document.body.append(fixture);
        try {
            startGuideAnalytics();
            expect(script).toHaveBeenCalledOnce();
            for (const el of Array.from(fixture.children)) {
                for (let i = 0; i < 2; i++) el.dispatchEvent(new Event(el.id === 'print' ? 'click' : 'input'));
            }
            expect(events().slice(2).map(e => e[1])).toEqual(['grid_customized', 'calculator_used', 'grid_print_requested']);
            expect(JSON.stringify(events())).not.toContain('Private label');
        } finally { fixture.remove(); }
    });
    it('fails open if storage or tag is blocked', async () => {
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw Error('blocked'); });
        window.dataLayer = Object.freeze([]) as unknown as unknown[];
        expect(() => { hostingCheckout(checkout, 21.25); measure('pool_created'); }).not.toThrow();
        await expect(confirmedHosting(id, paid)).resolves.toBeUndefined();
    });
});
