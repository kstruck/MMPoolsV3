import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

/**
 * 2026-08-23 perf audit: the header crest was a 935KB PNG on every page and
 * 6.7MB of PNG shipped in dist. These pins keep the fixed surfaces fixed.
 */
const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');

// Legacy heavyweights that must never be referenced from src again — each has
// a .webp replacement. (The PNGs themselves stay in public/ so nothing
// external 404s; the delete decision is Kevin's. He took it for the old LOGO
// files on 2026-12-13, so `mmp-crest.png` is gone; it stays in this list so a
// reference to it cannot come back.)
const LEGACY = [
    'mmp-crest.png', 'nfl-pools-hero.png', 'hero-ui.png', 'feature-live-grid.png',
    'feature-scoreboard.png', 'feature-scenarios.png', 'feature-setup-wizard.png',
    'squares-digit-frequency.png',
];

/** Intrinsic pixel size of a PNG (IHDR) or a VP8X-container WebP, header-only
 *  so no image dependency is needed. */
function imageSize(file: string): { w: number; h: number } {
    const b = fs.readFileSync(file);
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        if (b.subarray(12, 16).toString('ascii') !== 'IHDR') throw new Error(`${file}: PNG without leading IHDR`);
        return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    }
    if (b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') {
        if (b.subarray(12, 16).toString('ascii') !== 'VP8X') throw new Error(`${file}: WebP is not a VP8X container`);
        // VP8X canvas size is stored as (dimension - 1), 24-bit little-endian.
        return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
    }
    throw new Error(`${file}: not a PNG or WebP`);
}

function walk(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? walk(p) : /\.(tsx?|html)$/.test(e.name) ? [p] : [];
    });
}

describe('image perf budget', () => {
    it('no source file references the legacy heavyweight PNGs', () => {
        const offenders: string[] = [];
        for (const f of [...walk(path.join(ROOT, 'src')), path.join(ROOT, 'index.html')]) {
            const text = fs.readFileSync(f, 'utf8');
            for (const img of LEGACY) if (text.includes(img)) offenders.push(`${f} -> ${img}`);
        }
        expect(offenders).toEqual([]);
    });

    it('the webp replacements exist and stay small', () => {
        const caps: Array<[string, number]> = [
            ['fonts/dm-sans.woff2', 60_000],        // body font, preloaded on every page
            ['fonts/anton.woff2', 40_000],          // heading font, preloaded on every page
            ['images/hero/football-1024.webp', 150_000],
            ['images/hero/football-1280.avif', 150_000],
            ['nfl-pools-hero.webp', 150_000],
            ['hero-ui.webp', 100_000],
            ['placeholder-team.png', 50_000],       // scoreboard fallback, shrunk in place
            ['email-logo.png', 40_000],             // fetched by every email client that opens a template
        ];
        for (const [f, cap] of caps) {
            expect(fs.statSync(path.join(PUB, f)).size, `${f} exceeds its ${cap}B budget`).toBeLessThan(cap);
        }
    });

    /* Melee Kit (2026-12): the site mark is public/brand/captain.svg, and the
       email logo and link-preview card are drawn from it by
       scripts/generate-brand-images.mjs. public/mmp-logo-full.png is the
       FORMER crest artwork; nothing may load it. These pin what a regeneration
       could silently break: the intrinsic sizes Logo.tsx declares (a mismatch
       is a layout shift on every page) and the email URL contract. */
    it('nothing serves the 1.3MB master artwork to a browser', () => {
        // Naming it in a comment is fine and useful; loading it is not. Only
        // quoted URL-shaped references count.
        const offenders: string[] = [];
        for (const f of [...walk(path.join(ROOT, 'src')), path.join(ROOT, 'index.html')]) {
            if (/["'`]\/?mmp-logo-full\.png["'`]/.test(fs.readFileSync(f, 'utf8'))) offenders.push(f);
        }
        expect(offenders).toEqual([]);
    });

    it('the site logo mark is the Captain SVG, at the size Logo.tsx declares (Melee Kit, 2026-12)', () => {
        // One vector file, loaded on every page: keep it tiny.
        const mark = path.join(PUB, 'brand/captain.svg');
        expect(fs.statSync(mark).size, 'captain.svg exceeds its 4000B budget').toBeLessThan(4_000);
        const svg = fs.readFileSync(mark, 'utf8');
        expect(svg).toMatch(/viewBox="0 0 64 64"/);
        // The design reference shipped inline scripts and data URIs. The mark must not.
        expect(svg).not.toMatch(/<script|data:|href=/i);

        const logo = fs.readFileSync(path.join(ROOT, 'src/components/Logo.tsx'), 'utf8');
        expect(logo).toContain("export const LOGO_MARK_SRC = '/brand/captain.svg';");
        expect(logo).toContain('src={LOGO_MARK_SRC}');
        expect(logo).toContain('width={64}');
        expect(logo).toContain('height={64}');
        // The former crest must not come back through the component.
        expect(logo).not.toMatch(/mmp-logo-mark|mmp-crest|logo\.png/);
        // The live-text wordmark is load-bearing: the mark carries no name.
        // Match the RENDERED span, not the prop name or the alt text — both of
        // those survive deleting the wordmark, which would make this pass on a
        // component that no longer has one.
        expect(logo).toMatch(/\{withWordmark\s*&&\s*\(/);
        expect(logo).toMatch(/>March Melee Pools<\/span>/);
    });

    it('the icons index.html and the manifest point at exist, at their declared sizes', () => {
        for (const n of [16, 32, 96, 180, 192, 512]) {
            expect(imageSize(path.join(PUB, `brand/captain-${n}.png`))).toEqual({ w: n, h: n });
        }
        const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        const manifest = fs.readFileSync(path.join(PUB, 'manifest.webmanifest'), 'utf8');
        expect(html).toContain('/brand/captain-32.png');
        expect(html).toContain('/brand/captain-180.png');
        expect(manifest).toContain('/brand/captain-192.png');
        expect(manifest).toContain('/brand/captain-512.png');
        expect(html + manifest).not.toMatch(/icon-192\.png|icon-512\.png|mmp-logo-mark/);
    });

    it('the former crest and logo files are gone from public/ (Kevin, 2026-12-13)', () => {
        // "Clean up leftover logo files." Nothing in the repo loaded these after
        // the Melee Kit redesign, and no email template ever did.
        for (const f of [
            'logo.png', 'icon-192.png', 'icon-512.png', 'mmp-logo-mark.webp',
            'mmp-crest.png', 'mmp-crest-small.webp', 'mmp_logo.png', 'mmp_logo_500x150_trans3.png',
        ]) {
            expect(fs.existsSync(path.join(PUB, f)), `${f} is back in public/`).toBe(false);
        }
        // KEPT ON PURPOSE: the Thanksgiving reminder email, already sent, loads
        // this file from the site. Deleting it breaks the picture in inboxes.
        expect(fs.existsSync(path.join(PUB, 'mmp-logo-full.png'))).toBe(true);
        const sent = fs.readFileSync(path.join(ROOT, 'thanksgiving-squares-final-reminder.html'), 'utf8');
        expect(sent).toContain('https://www.marchmeleepools.com/mmp-logo-full.png');
    });

    it('the email logo keeps its path and 589x150 size class', () => {
        expect(imageSize(path.join(PUB, 'email-logo.png'))).toEqual({ w: 589, h: 150 });
        // functions/src/emailStyles.ts LOGO_URL and every already-delivered
        // email point at this exact path — the file may be regenerated, never
        // renamed or moved.
        const styles = fs.readFileSync(path.join(ROOT, 'functions/src/emailStyles.ts'), 'utf8');
        expect(styles).toContain('/email-logo.png');
        expect(fs.existsSync(path.join(PUB, 'email-logo.png'))).toBe(true);
    });

    it('the generator for the email logo and share card is committed, and cannot bring the old crest back', () => {
        const gen = fs.readFileSync(path.join(ROOT, 'scripts/generate-brand-images.mjs'), 'utf8');
        expect(gen).toContain("'email-logo.png'");
        expect(gen).toContain("'og-image.png'");
        // Every input is a file the site itself ships.
        const inputs = [...gen.matchAll(/b64\('([^']+)'\)/g)].map((m) => m[1]).sort();
        expect(inputs).toEqual(['brand/captain.svg', 'fonts/anton.woff2', 'fonts/dm-sans.woff2']);
        for (const f of inputs) expect(fs.existsSync(path.join(PUB, f)), f).toBe(true);
        // The only file reads go through b64(): no path to the former artwork.
        expect(gen.match(/readFileSync\(/g)).toHaveLength(1);
        // The former generator cut both images from the old crest. It is gone.
        expect(fs.existsSync(path.join(ROOT, 'scripts/generate-logo-assets.py'))).toBe(false);
    });

    it('vendor-charts stays out of manualChunks (recharts must not preload on landing)', () => {
        const text = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
        expect(text).not.toMatch(/'vendor-charts':/);
    });
});
