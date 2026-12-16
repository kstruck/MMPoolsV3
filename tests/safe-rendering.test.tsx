// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SEO } from '../src/components/SEO';
import { SEO_CONFIG } from '../src/seoConfig';
import { serializeJsonLd } from '../shared/jsonLd';
import { startAnalytics, GA_ID } from '../src/analytics';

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

describe('analytics start-up', () => {
    beforeEach(() => { delete window.dataLayer; });
    it('queues the same two commands the inline script did, as arguments objects', () => {
        startAnalytics();
        const q = window.dataLayer as IArguments[];
        expect(q.map((a) => Object.prototype.toString.call(a))).toEqual(['[object Arguments]', '[object Arguments]']);
        expect([q[0][0], q[1][0], q[1][1]]).toEqual(['js', 'config', GA_ID]);
        expect(readFileSync('index.html', 'utf8')).toContain(`gtag/js?id=${GA_ID}`);
    });
});
