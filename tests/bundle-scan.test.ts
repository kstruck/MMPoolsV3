import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
// @ts-expect-error — plain .mjs script, no types
import { scanFiles } from '../scripts/scanBundle.mjs';

// Samples are joined at run time so no scanner sees a key-shaped string here.
const j = (...p: string[]) => p.join('');
const x = (n: number) => 'a1B2c3D4'.repeat(10).slice(0, n);

describe('scanBundle', () => {
    it.each([
        ['private key', j('-----BEGIN ', 'PRIVATE KEY-----')],
        ['Stripe secret key', j('sk_', 'live_', x(24))],
        ['Stripe secret key', j('rk_', 'test_', x(24))],
        ['Stripe webhook secret', j('wh', 'sec_', x(32))],
        ['Anthropic or OpenAI key', j('sk-', 'ant-', x(40))],
        ['AWS access key', j('AK', 'IA', 'ABCDEFGHIJKLMNOP')],
        ['GitHub token', j('gh', 'p_', x(36))],
        ['SendGrid key', j('S', 'G.', x(22), '.', x(43))],
        ['App Check debug token', 'self.FIREBASE_APPCHECK_DEBUG_TOKEN=!0;'],
        ['App Check debug token', 'self["FIREBASE_APPCHECK_DEBUG_TOKEN"] = "x"'],
        ['Firebase emulator address', 'f(auth,"http://127.0.0.1:9099")'],
    ])('finds a %s and does not print it', (kind, sample) => {
        const out: string[] = scanFiles({ 'a.js': `x;${sample};` });
        expect(out).toEqual([`a.js: ${kind}`]);
    });

    it('accepts the one public Firebase key and the SDK reading the debug flag', () => {
        const key = j('AI', 'za', x(35));
        const sdk = 'if(g.FIREBASE_APPCHECK_DEBUG_TOKEN!==!0&&g.FIREBASE_APPCHECK_DEBUG_TOKEN===void 0)return';
        expect(scanFiles({ 'a.js': key + sdk, 'b.js': key })).toEqual([]);
        expect(scanFiles({ 'a.js': key, 'b.js': j('AI', 'za', x(34), 'Z') })).toHaveLength(1);
    });

    it('refuses a published source map', () => {
        expect(scanFiles({ 'a.js.map': '{}' })).toEqual(['a.js.map: source map published']);
    });

    it('CI runs it on the built site', () => {
        const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
        expect(ci.indexOf('node scripts/scanBundle.mjs')).toBeGreaterThan(ci.indexOf('npm run build:static'));
    });
});

describe('environment files', () => {
    it('the template has every browser setting and no value', () => {
        const template = readFileSync('.env.example', 'utf8');
        for (const line of template.split(/\r?\n/).filter((l) => l && !l.startsWith('#'))) expect(line).toMatch(/^VITE_[A-Z_]+=$/);
        const tracked = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' }).split('\n').filter((f) => /\.tsx?$/.test(f));
        const used = new Set(tracked.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/import\.meta\.env\.(VITE_[A-Z_]+)/g)].map((m) => m[1])));
        expect(used.size).toBeGreaterThan(5);
        for (const name of used) expect(template, name).toContain(`${name}=`);
    });

    it('git tracks only the two harmless env files', () => {
        const out = execFileSync('git', ['ls-files', '--', '.env*', '**/.env*'], { encoding: 'utf8' });
        expect(out.split('\n').filter(Boolean).filter((f) => f !== '.env.example')).toEqual(['.env.e2e']);
    });

    it('the App Check debug token is set only under the development flag', () => {
        expect(readFileSync('src/firebase.ts', 'utf8')).toMatch(/if \(import\.meta\.env\.DEV\) \{[^}]*FIREBASE_APPCHECK_DEBUG_TOKEN = true;\s*\}/);
    });
});
