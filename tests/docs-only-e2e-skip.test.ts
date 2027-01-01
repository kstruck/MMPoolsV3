import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error — plain .mjs script, no type declarations
import { changedFiles, isDocsOnly } from '../scripts/docsOnly.mjs';

describe('isDocsOnly', () => {
    it.each([
        ['only Markdown', ['AGENTS.md', 'docs/agent/gates.md'], true],
        ['Markdown plus code', ['AGENTS.md', 'src/App.tsx'], false],
        ['a non-Markdown file under docs/', ['docs/data.json'], false],
        ['a name that only contains .md', ['src/readme.md.ts'], false],
        ['no files at all', [], false],
    ])('%s', (_name, files, expected) => {
        expect(isDocsOnly(files)).toBe(expected);
    });
});

describe('changedFiles, against a real git repository', () => {
    let repo: string;
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
            cwd: repo,
            stdio: 'pipe',
        });
    const commit = () => {
        git('add', '-A');
        git('commit', '-q', '--no-verify', '-m', 'c');
    };

    beforeEach(() => {
        repo = mkdtempSync(path.join(tmpdir(), 'docs-only-'));
        git('init', '-q');
        writeFileSync(path.join(repo, 'app.ts'), 'export const a = 1;\n');
        writeFileSync(path.join(repo, 'notes.md'), 'one\n');
        commit();
    });
    afterEach(() => rmSync(repo, { recursive: true, force: true }));

    it('sees a Markdown-only change as docs only', () => {
        writeFileSync(path.join(repo, 'notes.md'), 'two\n');
        commit();
        expect(changedFiles(repo)).toEqual(['notes.md']);
        expect(isDocsOnly(changedFiles(repo))).toBe(true);
    });

    it('does not let code renamed to .md pass as docs only', () => {
        renameSync(path.join(repo, 'app.ts'), path.join(repo, 'app.md'));
        commit();
        expect(changedFiles(repo).sort()).toEqual(['app.md', 'app.ts']);
        expect(isDocsOnly(changedFiles(repo))).toBe(false);
    });
});

describe('ci.yml wiring', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8').replace(/\r\n/g, '\n');
    const job = (name: string) => {
        const found = ci.split(/\n(?= {2}[\w-]+:\n)/).find((b) => b.startsWith(`  ${name}:\n`));
        expect(found, `CI must define a job "${name}"`).toBeDefined();
        return found!;
    };

    it('detects docs-only pull requests from the merge commit and its base', () => {
        const changes = job('changes');
        expect(changes).toContain('fetch-depth: 2');
        expect(changes).toContain("if: github.event_name == 'pull_request'");
        expect(changes).toContain('node scripts/docsOnly.mjs >> "$GITHUB_OUTPUT"');
        expect(changes).toContain('docs_only: ${{ steps.docs.outputs.docs_only }}');
    });

    const SKIP_IF = "    if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}\n";

    it('skips Playwright only on an explicit docs_only=true, and runs it if detection fails', () => {
        const shards = job('e2e-shard');
        expect(shards).toContain('    needs: changes\n');
        // Without !cancelled(), a failed `changes` job would silently skip Playwright.
        expect(shards).toContain(SKIP_IF);
    });

    // The suite runs as four jobs side by side (audit F2, 2026-12-31).
    it('runs the suite as four shards that do not cancel each other', () => {
        const shards = job('e2e-shard');
        expect(shards).toContain('      fail-fast: false\n');
        expect(shards).toContain('        shard: [1, 2, 3, 4]\n');
        // The total in the command must equal the length of the matrix list, or
        // a quarter of the spec files never runs and the check stays green.
        expect(shards).toContain('        run: npx playwright test --shard=${{ matrix.shard }}/4\n');
        // One test command only: a second, unsharded one would run the whole suite again.
        expect(shards.match(/run: npx playwright test/g)).toHaveLength(1);
    });

    it('keeps one trace artifact per shard', () => {
        expect(job('e2e-shard')).toContain(
            '          name: playwright-traces-${{ github.run_id }}-${{ github.run_attempt }}-shard-${{ matrix.shard }}\n',
        );
    });

    it('e2e-playwright is the one check, and it fails unless every shard passed', () => {
        const e2e = job('e2e-playwright');
        expect(e2e).toContain('    needs: [changes, e2e-shard]\n');
        // By default a job is SKIPPED when a needed job failed, and a skipped job
        // reports success to a required check. !cancelled() makes it run and fail.
        expect(e2e).toContain(SKIP_IF);
        expect(e2e).toContain('          SHARDS_RESULT: ${{ needs.e2e-shard.result }}\n');
        expect(e2e).toContain('if [ "$SHARDS_RESULT" != "success" ]; then');
        expect(e2e).toContain('            exit 1\n');
        // It runs no browser itself.
        expect(e2e).not.toContain('playwright test');
    });

    it('never masks a red browser run', () => {
        const uncommented = ci
            .split('\n')
            .filter((l) => !l.trimStart().startsWith('#'))
            .join('\n');
        expect(uncommented).not.toContain('continue-on-error');
    });

    it('playwright.config.ts still runs one worker, file by file', () => {
        const config = readFileSync('playwright.config.ts', 'utf8');
        expect(config).toMatch(/^\s*workers: 1,$/m);
        expect(config).toMatch(/^\s*fullyParallel: false,$/m);
    });

    it.each(['build-and-test', 'emulator-tests', 'nginx-validate', 'www-image', 'lint'])(
        '%s still runs on every pull request',
        (name) => {
            expect(job(name)).not.toMatch(/^ {4}(needs|if):/m);
        },
    );
});

// A newer push to a pull request cancels the older run (audit F3, 2026-12-31).
describe('workflow concurrency', () => {
    const GROUP = '  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}\n';
    // Only a pull_request run may be cancelled. A push to `main` groups on its
    // own commit SHA and is never cancelled: each merge keeps its full run.
    const CANCEL = "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n";

    it.each(['.github/workflows/ci.yml', '.github/workflows/security-scan.yml'])(
        '%s cancels a superseded pull request run and never a push to main',
        (file) => {
            const wf = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
            expect(wf).toContain(`\nconcurrency:\n${GROUP}${CANCEL}`);
            expect(wf.match(/^concurrency:/gm)).toHaveLength(1);
            // A literal `true` would cancel a run on main when the next merge lands.
            expect(wf).not.toMatch(/cancel-in-progress:\s*true/);
        },
    );

    it('the stale-PR loop is left alone', () => {
        const wf = readFileSync('.github/workflows/loop-pr-pruner.yml', 'utf8');
        expect(wf).not.toMatch(/cancel-in-progress:\s*\$\{\{ github\.event_name/);
    });
});
