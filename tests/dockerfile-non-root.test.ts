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

    it('a production image hands over the cache directory and nothing else', () => {
        const setup = stage.find((i) => keyword(i) === 'RUN' && i.includes('chown'))!;
        // Split the RUN at the staging condition: what is before it runs for
        // every image, production included.
        const [always, staging] = setup.split('&& if ');
        expect(staging, 'a staging-only branch').toBeDefined();
        expect(always.match(/chown [^&;]*/g)?.map((c) => c.trim())).toEqual(['chown -R nginx:nginx /var/cache/nginx']);
        // The start script does `mkdir -p` on this; a non-root user cannot make
        // it inside root's /etc/nginx, so the image makes it, root-owned.
        expect(always).toContain('mkdir -p /etc/nginx/mmp-env');
        // No chmod that opens a directory to everybody.
        expect(setup).not.toMatch(/chmod[^&;]*(777|a\+w|o\+w)/);
    });

    it('only an image built for a non-production project may write its config and site files', () => {
        const setup = stage.find((i) => keyword(i) === 'RUN' && i.includes('chown'))!;
        const staging = setup.split('&& if ')[1];
        // Unset counts as production, as the start script counts it.
        expect(staging).toContain('[ -n "$built" ] && [ "$built" != "gridiron-gamble-uzuqo" ]; then');
        // `built` is the recorded project, cleaned exactly as the start script
        // cleans it. A raw build argument with a trailing space would be
        // staging here and production at start.
        const clean = `built="$(tr -d ' \\t\\r\\n' < `;
        expect(setup).toContain(`${clean}/etc/nginx/mmp-build-project)"`);
        expect(read('scripts/docker/40-mmp-environment.sh')).toContain(`${clean}"$BUILD_PROJECT_FILE")"`);
        expect(setup).not.toContain('$VITE_FIREBASE_PROJECT_ID');
        const owned = staging.slice(staging.indexOf('chown -R nginx:nginx') + 'chown -R nginx:nginx'.length, staging.indexOf('; fi')).trim().split(' ');
        expect(owned.sort()).toEqual(['/etc/nginx/conf.d', '/etc/nginx/mmp-env', '/usr/share/nginx/html']);
        // The record is written before the RUN that reads it.
        const record = stage.findIndex((i) => i.includes('> /etc/nginx/mmp-build-project'));
        expect(record).toBeGreaterThan(-1);
        expect(record).toBeLessThan(stage.indexOf(setup));
        // The id in the condition is the one the start script calls production.
        expect(read('scripts/docker/40-mmp-environment.sh')).toContain('PROD_PROJECT_ID="gridiron-gamble-uzuqo"');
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

    it('a job builds the tracked Dockerfile for production and for a staging project, and runs both', () => {
        expect(ci).toContain('\n  www-image:');
        expect(job).toContain('docker build --build-arg VITE_FIREBASE_PROJECT_ID=gridiron-gamble-uzuqo -t mmp-www:ci-production .');
        expect(job).toContain('docker build --build-arg VITE_FIREBASE_PROJECT_ID=mmp-staging-check -t mmp-www:ci-staging .');
        expect(job).toContain('bash tests/docker/www-image.sh mmp-www:ci-production mmp-www:ci-staging mmp-staging-check');
    });

    it('the container check asserts the non-root facts', () => {
        const script = read('tests/docker/www-image.sh');
        for (const fact of [
            'container runs as uid 0',
            'container run as uid 0',
            'GET / is not 200',
            'staging GET / is not 200',
            "production's serving user can write $path",
            'the start script did not finish its staging rewrite',
            'a production image started as staging',
            'nginx exited $code on stop',
        ]) {
            expect(script, fact).toContain(fact);
        }
    });
});
