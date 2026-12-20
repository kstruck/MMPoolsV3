// Tells CI whether a pull request changes only Markdown files, so the slow,
// non-required `e2e-playwright` job can be skipped when nothing it runs changed.
//
// Prints `docs_only=true` or `docs_only=false` (the GITHUB_OUTPUT format).
// Anything uncertain is `false`, or a non-zero exit: both make Playwright RUN.
//
// Usage (CI, on the pull request's merge commit, checked out with fetch-depth 2):
//   node scripts/docsOnly.mjs >> "$GITHUB_OUTPUT"

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** True only when there is at least one changed file and every one is a .md file. */
export function isDocsOnly(files) {
  return files.length > 0 && files.every((f) => f.endsWith('.md'));
}

/**
 * Files the merge commit changes against its first parent (the base branch).
 * --no-renames lists both sides of a rename, so `app.ts` -> `app.md` is not docs.
 * -z keeps unusual file names unquoted.
 */
export function changedFiles(cwd = process.cwd()) {
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'], {
    cwd,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`docs_only=${isDocsOnly(changedFiles())}`);
}
