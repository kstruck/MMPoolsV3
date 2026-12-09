import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Aikido SSRF finding (2026-12-08): joinPreview built its SPA-shell URL from
// X-Forwarded-Host / Host. The function URL is public and the fetched HTML is
// cached and served to every visitor of the warm instance for a minute, so one
// request with a forged header could make it serve an attacker's page. These
// tests pin that the shell is fetched from the configured site host only.

type Handler = (req: any, res: any) => Promise<void>;

const captured = vi.hoisted(() => ({ handler: undefined as Handler | undefined }));

vi.mock('firebase-functions/v2/https', () => ({
    onRequest: (_opts: unknown, h: Handler) => {
        captured.handler = h;
        return h;
    },
}));

vi.mock('firebase-admin', () => {
    const firestore: any = () => ({ collection: () => ({}) });
    return { default: { firestore }, firestore };
});

import '../joinPreview';
import { SITE_ORIGIN } from '../lib/siteConfig';

function fakeRes() {
    const res: any = { statusCode: 0, body: undefined as unknown, location: undefined as string | undefined };
    res.set = () => res;
    res.status = (c: number) => { res.statusCode = c; return res; };
    res.send = (b: unknown) => { res.body = b; return res; };
    res.redirect = (c: number, loc: string) => { res.statusCode = c; res.location = loc; return res; };
    return res;
}

const humanReq = (headers: Record<string, string>) => ({
    method: 'GET',
    path: '/pool/abc123',
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', ...headers },
});

describe('joinPreview SPA shell host', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    let clock = Date.now();

    beforeEach(() => {
        // Each test needs a cold cache: advance the clock past the 60 s window.
        clock += 10 * 60_000;
        vi.useFakeTimers();
        vi.setSystemTime(clock);
        fetchMock = vi.fn(async () => new Response('<html>shell</html>', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('ignores a forged X-Forwarded-Host and Host and fetches the configured site', async () => {
        const res = fakeRes();
        await captured.handler!(humanReq({ 'x-forwarded-host': 'evil.example', host: 'evil2.example' }), res);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toBe(`${SITE_ORIGIN}/index.html`);
        expect(res.statusCode).toBe(200);
        expect(res.body).toBe('<html>shell</html>');
    });

    it('does not cache or serve a non-2xx shell; it redirects to the site instead', async () => {
        fetchMock.mockImplementationOnce(async () => new Response('bad gateway', { status: 502 }));
        const res = fakeRes();
        await captured.handler!(humanReq({}), res);
        expect(res.statusCode).toBe(302);
        expect(res.location).toContain('/?pool=abc123');
    });
});

// codex round 1: the fetch must keep the configured scheme, because
// resolveSiteOrigin accepts plain http for a localhost origin.
describe('joinPreview SPA shell on an http loopback origin', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it('fetches http://localhost:5000/index.html, not https', async () => {
        vi.stubEnv('MMP_SITE_ORIGIN', 'http://localhost:5000');
        vi.stubEnv('FUNCTIONS_EMULATOR', 'true');
        vi.resetModules();
        const fetchMock = vi.fn(async (_url: string) => new Response('<html>local</html>', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        await import('../joinPreview');
        const res = fakeRes();
        await captured.handler!(humanReq({ 'x-forwarded-host': 'evil.example' }), res);
        expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:5000/index.html');
        expect(res.statusCode).toBe(200);
    });
});
