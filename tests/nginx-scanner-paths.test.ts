import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Scanner paths get a 404 from nginx, not the app shell.
 *
 * Measured on www 2026-12-19: /.env, /.git/config, /wp-login.php and
 * /xmlrpc.php answered 200, because `location /` falls back to index.html for
 * every unknown address. No secret was served, but a 200 tells a scanner it
 * found something. nginx.conf now has two regex locations that `return 404`.
 *
 * The real behaviour is tested against a real nginx in ci.yml (nginx-validate,
 * "Dot-files and .php paths are 404"). This file guards what that job cannot
 * see from one run: that the two blocks stay first, stay free of add_header,
 * and that their patterns do not catch a route the app uses.
 */

const root = resolve(__dirname, '..');
const NGINX = readFileSync(resolve(root, 'nginx.conf'), 'utf8').replace(/^\s*#.*$/gm, '');
const CI = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');

/** Every regex location in file order: modifier, pattern, body. */
const regexLocations = [...NGINX.matchAll(/location\s+(~\*?)\s+(\S+)\s*\{([^}]*)\}/g)]
  .map(m => ({ modifier: m[1], pattern: m[2], body: m[3] }));

const DOT = regexLocations[0];
const PHP = regexLocations[1];
const toRegExp = (l: { modifier: string; pattern: string }) => new RegExp(l.pattern, l.modifier === '~*' ? 'i' : '');

describe('nginx — scanner paths are refused before any other regex location', () => {
  it('the dot-file and .php blocks are the first two regex locations', () => {
    // nginx answers from the FIRST regex location that matches. Below
    // `\.(js|css)$`, a request for /.env.js would be answered there instead.
    expect(DOT.pattern).toBe('/\\.(?!well-known/)');
    expect(PHP.pattern).toBe('\\.php(/|$)');
    expect(PHP.modifier).toBe('~*');
  });

  it('both blocks only return 404', () => {
    for (const l of [DOT, PHP]) expect(l.body.replace(/\s+/g, ' ').trim()).toBe('return 404;');
  });

  it('neither block declares add_header, so the server-level security headers inherit', () => {
    // One add_header inside a location drops every inherited one. The 404 would
    // then leave with no CSP, no HSTS and no nosniff.
    for (const l of [DOT, PHP]) expect(l.body).not.toContain('add_header');
  });
});

describe('nginx — what the two patterns catch', () => {
  const blocked = (p: string) => toRegExp(DOT).test(p) || toRegExp(PHP).test(p);

  it.each([
    '/.env', '/.env.local', '/.env.save', '/.git/config', '/.vscode/settings.json',
    '/.env.js', '/a/.htaccess', '/.well-known',
    '/wp-login.php', '/xmlrpc.php', '/INDEX.PHP', '/index.php/anything', '/wp-admin/setup-config.php',
  ])('refuses %s', p => {
    expect(blocked(p)).toBe(true);
  });

  it.each([
    '/', '/pricing', '/browse', '/pool/abc123', '/join/abc123', '/create/pickem', '/super-admin',
    '/.well-known/api-catalog', '/.well-known/security.txt',
    '/assets/index-DjIbPl6Q.js', '/assets/index-DjIbPl6Q.css', '/og-image.png', '/sitemap.xml', '/robots.txt',
    '/config.json', '/printable-football-squares/', '/how-it-works',
    // A dot inside a name is not a dot-file, and "php" inside a name is not PHP.
    '/pool/my.pool', '/file.phpx', '/php', '/a.php.js',
  ])('leaves %s alone', p => {
    expect(blocked(p)).toBe(false);
  });

  it('every file shipped in public/.well-known stays reachable', () => {
    expect(blocked('/.well-known/api-catalog')).toBe(false);
  });
});

describe('nginx — the real-nginx test for this exists in CI', () => {
  it('nginx-validate checks a blocked path, an allowed path and the headers', () => {
    expect(CI).toContain('Dot-files and .php paths are 404, real routes are not');
    expect(CI).toContain('expect "$p" 404');
    expect(CI).toContain('/.well-known/api-catalog');
    expect(CI).toContain("'^content-security-policy: '");
  });
});
