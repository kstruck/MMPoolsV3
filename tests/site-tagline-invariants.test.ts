/**
 * Site tagline (Kevin, 2026-12-02): "Less Math. More Trash Talk." is the hero
 * line, and "Run the pool. Skip the spreadsheet." is the sub-line. The same
 * pair must appear in every place a visitor or crawler reads a title: the
 * landing hero, the runtime SEO entry for '/', and the static index.html
 * <title>/og/twitter tags that non-JS social crawlers see.
 *
 * Read from source because `LandingPage` mounts the shared Header
 * (auth, Firebase) and index.html is not a module.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SEO_CONFIG } from '../src/seoConfig';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

const TAGLINE = 'Less Math. More Trash Talk.';
const SUBLINE = 'Run the pool. Skip the spreadsheet.';

describe('site tagline', () => {
    it('is the landing hero h1, with the second half in gold', () => {
        const landing = read('src/components/LandingPage.tsx');
        expect(landing).toMatch(/<h1[^>]*>\s*Less Math\. <br \/>\s*<span className="text-gold-400">More Trash Talk\.<\/span>\s*<\/h1>/);
        expect(landing).not.toContain('The Ultimate Platform for');
    });

    it('the hero sub-line opens with the commissioner line', () => {
        const landing = read('src/components/LandingPage.tsx');
        expect(landing).toContain(`<strong className="text-white">${SUBLINE}</strong>`);
    });

    it("the runtime SEO entry for '/' carries both lines", () => {
        const home = SEO_CONFIG['/'];
        expect(home.title).toBe(`March Melee Pools - ${TAGLINE}`);
        expect(home.description.startsWith(SUBLINE)).toBe(true);
    });

    it('the static index.html title, og and twitter tags match the runtime entry', () => {
        const html = read('index.html');
        expect(html).toContain(`<title>March Melee Pools - ${TAGLINE}</title>`);
        expect(html).toContain(`<meta property="og:title" content="March Melee Pools - ${TAGLINE}" />`);
        expect(html).toContain(`<meta name="twitter:title" content="March Melee Pools - ${TAGLINE}" />`);
        // Each description tag (name=description, og:description, twitter:description) opens with the sub-line.
        const descriptions = html.match(/(?:name="description"|property="og:description"|name="twitter:description")\s*content="([^"]*)"/g) ?? [];
        expect(descriptions).toHaveLength(3);
        for (const tag of descriptions) expect(tag).toContain(`content="${SUBLINE}`);
    });
});
