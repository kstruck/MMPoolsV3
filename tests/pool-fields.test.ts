import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { poolFieldProblem, POOL_TEXT_LIMITS } from '../shared/poolFields';
import { safeHttpUrl, venmoProfileUrl } from '../shared/safeUrl';

describe('safeHttpUrl', () => {
    it.each([
        ['https://redcross.org/give?a=1', 'https://redcross.org/give?a=1'],
        ['redcross.org', 'https://redcross.org/'],
        ['  http://example.com  ', 'http://example.com/'],
        ['example.com:8080/x', 'https://example.com:8080/x'],
    ])('accepts %s', (raw, out) => expect(safeHttpUrl(raw)).toBe(out));

    it.each([
        'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x',
        'file:///etc/passwd', 'https://bank.com@evil.example/', 'mailto:a@b.co', 'localhost', '', '   ', null, undefined, 5, {},
    ])('refuses %s', (raw) => expect(safeHttpUrl(raw)).toBeNull());

    it('a venmo handle cannot leave its path segment', () => {
        expect(venmoProfileUrl('@bob-1')).toBe('https://venmo.com/u/bob-1');
        expect(venmoProfileUrl('../../evil?x=1#y')).toBe('https://venmo.com/u/..%2F..%2Fevil%3Fx%3D1%23y');
    });
});

describe('poolFieldProblem', () => {
    it('accepts an ordinary pool, international names and markup kept as text', () => {
        expect(poolFieldProblem({
            name: "Café <3 & O'Brien 楽しい", contactEmail: 'a@example.com', urlSlug: 'cafe-1', paymentInstructions: 'a\nb',
            paymentHandles: { venmo: '@a' }, charity: { name: 'Red Cross', url: 'redcross.org' },
            branding: { logoUrl: 'data:image/png;base64,AAAA' }, settings: { paymentInstructions: 'x' },
        })).toBeNull();
        expect(poolFieldProblem({ name: '', slug: null, charity: undefined })).toBeNull();
    });

    it.each(Object.entries(POOL_TEXT_LIMITS))('bounds %s, nested or as a dotted key', (path, max) => {
        const long = 'x'.repeat(max + 1);
        expect(poolFieldProblem({ [path]: long })).toContain(path);
        expect(poolFieldProblem({ [path]: 'x'.repeat(max) })).toBeNull();
        expect(poolFieldProblem({ [path]: { a: 1 } })).toContain('must be text');
        const [a, b] = path.split('.');
        if (b) expect(poolFieldProblem({ [a]: { [b]: long } })).toContain(path);
    });

    it.each([
        { name: 'a\nb' }, { urlSlug: 'x" onclick="' }, { slug: '../admin' }, { charity: { url: 'javascript:alert(1)' } },
        { 'charity.url': 'data:text/html,x' }, { branding: { logoUrl: 'javascript:alert(1)' } }, { 'branding.logoUrl': 'data:text/html;base64,AA' },
    ])('refuses %j', (data) => expect(poolFieldProblem(data)).not.toBeNull());

    it('lets an older pool keep a value it already has, but not change it to another bad one', () => {
        const old = { name: 'x'.repeat(500), charity: { url: 'javascript:1' } };
        expect(poolFieldProblem(old, old)).toBeNull();
        expect(poolFieldProblem({ name: 'y'.repeat(500) }, old)).not.toBeNull();
    });

    it('every server write path uses it, and the rules repeat its limits', () => {
        for (const f of ['functions/src/lib/poolCreation.ts', 'functions/src/lib/poolUpdate.ts']) {
            expect(readFileSync(f, 'utf8'), f).toMatch(/poolFieldProblem\(/);
        }
        const rules = readFileSync('firestore.rules', 'utf8');
        for (const key of ['contactEmail', 'contactPhone', 'managerName', 'venmo', 'zelle', 'cashapp', 'paypal', 'paymentInstructions', 'description', 'name']) {
            expect(rules, key).toContain(`changedTextWithin(d, changed, '${key}', ${POOL_TEXT_LIMITS[key]})`);
        }
    });
});
