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

    it('skips Playwright only on an explicit docs_only=true, and runs it if detection fails', () => {
        const e2e = job('e2e-playwright');
        expect(e2e).toContain('    needs: changes\n');
        // Without !cancelled(), a failed `changes` job would silently skip Playwright.
        expect(e2e).toContain("    if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}\n");
    });

    it.each(['build-and-test', 'emulator-tests', 'nginx-validate', 'www-image', 'lint'])(
        '%s still runs on every pull request',
        (name) => {
            expect(job(name)).not.toMatch(/^ {4}(needs|if):/m);
        },
    );
});
