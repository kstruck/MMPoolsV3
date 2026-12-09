import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * The `www` container runs as a non-root user (Aikido scan 2026-12-08, ACP #79).
 *
 * This file reads the Dockerfile; it cannot start a container. The proof that
 * the image STARTS and serves as that user is `tests/docker/www-image.sh`,
 * which CI's `www-image` job runs on the image built from the Dockerfile.
 * The last block here fails if that job, or its script, goes away: without it
 * these assertions would pass on an image that cannot start.
 */

const REPO_ROOT = path.resolve(__dirname, '..');
const read = (p: string) => readFileSync(path.join(REPO_ROOT, p), 'utf8');

/** Instructions of the last stage: no comments, continued lines joined. */
function lastStageInstructions(source: string): string[] {
    const out: string[] = [];
    let pending = '';
    for (const raw of source.split(/\r?\n/)) {
        const line = raw.trim();
        if (pending === '' && (line === '' || line.startsWith('#'))) continue;
        if (line.startsWith('#')) continue;
        const continues = line.endsWith('\\');
        pending = `${pending} ${continues ? line.slice(0, -1) : line}`.trim();
        if (!continues) {
            out.push(pending.replace(/\s+/g, ' '));
            pending = '';
        }
    }
    const lastFrom = out.map((i) => /^FROM\s/i.test(i)).lastIndexOf(true);
    return out.slice(lastFrom);
}

const stage = lastStageInstructions(read('Dockerfile'));
const keyword = (i: string) => i.split(' ')[0].toUpperCase();

describe('the www image runs as a non-root user', () => {
    it('the serving stage is the nginx stage', () => {
        expect(stage[0]).toMatch(/^FROM nginx:alpine$/);
    });

    it('sets exactly one USER, and it is not root', () => {
        const users = stage.filter((i) => keyword(i) === 'USER');
        expect(users).toEqual(['USER nginx']);
    });

    it('nothing that needs root comes after USER', () => {
        const after = stage.slice(stage.indexOf('USER nginx') + 1).map(keyword);
        // A RUN, COPY or ADD after USER would run, or land, as the non-root
        // user; a second USER could switch back to root.
        expect(after).toEqual(['EXPOSE', 'CMD']);
    });

    it('gives the non-root user what nginx needs to start', () => {
        const setup = stage.find((i) => keyword(i) === 'RUN' && i.includes('chown'));
        expect(setup, 'a RUN that hands over ownership').toBeDefined();
        // The pid file: the stock config puts it where only root can write.
        expect(setup).toContain('s#^pid[[:space:]].*#pid /tmp/nginx.pid;#');
        // The `user` directive works only for root.
        expect(setup).toContain("'/^user[[:space:]]/d'");
        // Both edits are checked in the build, so a base image that words the
        // lines another way fails the build and not the container start.
        expect(setup).toContain("grep -q '^pid /tmp/nginx.pid;$' /etc/nginx/nginx.conf");
        expect(setup).toContain("! grep -q '^user[[:space:]]' /etc/nginx/nginx.conf");
    });

    it('owns only the places the start script and nginx write, never /etc/nginx itself', () => {
        const setup = stage.find((i) => keyword(i) === 'RUN' && i.includes('chown'))!;
        const owned = setup.slice(setup.indexOf('chown -R nginx:nginx') + 'chown -R nginx:nginx'.length).trim().split(' ');
        expect(owned.sort()).toEqual(['/etc/nginx/conf.d', '/etc/nginx/mmp-env', '/usr/share/nginx/html', '/var/cache/nginx']);
        // The start script does `mkdir -p` on this; a non-root user cannot make
        // it inside root's /etc/nginx, so the image makes it.
        expect(setup).toContain('mkdir -p /etc/nginx/mmp-env');
    });

    it('the start script writes only inside those places', () => {
        const script = read('scripts/docker/40-mmp-environment.sh');
        expect(script).toContain('CONF="${MMP_NGINX_CONF:-/etc/nginx/conf.d/default.conf}"');
        expect(script).toContain('HTML_ROOT="${MMP_HTML_ROOT:-/usr/share/nginx/html}"');
        expect(script).toContain('ENV_DIR="${MMP_ENV_DIR:-/etc/nginx/mmp-env}"');
        // Every write in the script, by its target.
        const writes = script.split('\n').filter((l) => /^\s*(sed -i|mkdir|printf .*>|rm )/.test(l)).map((l) => l.trim());
        expect(writes).toEqual([
            'sed -i "s/$PROD_PROJECT_ID/$project/g" "$CONF"',
            'mkdir -p "$ENV_DIR"',
            `printf 'add_header X-Robots-Tag "noindex, nofollow" always;\\n' > "$ENV_DIR/noindex.conf"`,
            `printf 'User-agent: *\\nDisallow: /\\n' > "$HTML_ROOT/robots.txt"`,
            'rm -f "$HTML_ROOT/sitemap.xml"',
        ]);
    });

    it('keeps port 80, so the Coolify port setting does not change', () => {
        expect(stage).toContain('EXPOSE 80');
        expect(read('nginx.conf')).toMatch(/^\s*listen 80 default_server;$/m);
    });
});

describe('the image itself is run by CI', () => {
    const ci = read('.github/workflows/ci.yml');
    const job = ci.slice(ci.indexOf('\n  www-image:'), ci.indexOf('\n  lint:'));

    it('a job builds the tracked Dockerfile for production and runs the container check', () => {
        expect(ci).toContain('\n  www-image:');
        expect(job).toContain('docker build --build-arg VITE_FIREBASE_PROJECT_ID=gridiron-gamble-uzuqo -t mmp-www:ci .');
        expect(job).toContain('bash tests/docker/www-image.sh mmp-www:ci');
    });

    it('the container check asserts the non-root facts', () => {
        const script = read('tests/docker/www-image.sh');
        for (const fact of [
            'the container runs as uid 0',
            'process(es) in the container run as uid 0',
            'GET / is not 200',
            'the start script did not finish its staging rewrite',
            'nginx exited $code on stop',
        ]) {
            expect(script, fact).toContain(fact);
        }
    });
});
