import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * EVERY `uses:` IN .github/workflows/ IS PINNED TO A FULL COMMIT SHA — audit F10.
 *
 * WHY, MEASURED 2026-12-31. Of 26 `uses:` lines, 25 named a tag
 * (`actions/checkout@v4` and others). A tag can be moved to new code by whoever
 * controls the action's repository, and the next run executes it with this
 * repository's token — `loop-pr-pruner.yml` also holds `MMP_AGENT_API_KEY`. The
 * repository had already accepted that reason for gitleaks (Aikido, 2026-12-08)
 * and pinned that one action alone.
 *
 * The pins are kept current by the `github-actions` entry in
 * `.github/dependabot.yml`, which this file also checks: a pin nobody updates is
 * a different risk, not a smaller one.
 *
 * A line-level read, not a YAML parse, for the same reason as
 * `tests/dependabot-scope.test.ts`: `yaml` is not a dependency here.
 */

const REPO_ROOT = resolve(__dirname, '..');
const WORKFLOWS = resolve(REPO_ROOT, '.github/workflows');

/** A `uses:` key (as a step's first key or a later one), not prose in a comment. */
const USES = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/;

/** owner/repo[/path]@<40 hex>, then a comment naming the version. */
const PINNED = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/;

type UsesLine = { file: string; line: number; ref: string; rest: string };

export function usesLines(text: string, file = '<inline>'): UsesLine[] {
  const out: UsesLine[] = [];
  text.split('\n').forEach((l, i) => {
    const m = USES.exec(l);
    if (m) out.push({ file, line: i + 1, ref: m[1], rest: m[2] });
  });
  return out;
}

/** Why a `uses:` line is not acceptable, or null when it is. */
export function pinProblem(u: Pick<UsesLine, 'ref' | 'rest'>): string | null {
  // Local actions (./path) and docker:// images are not tags on someone else's repo.
  if (u.ref.startsWith('./')) return null;
  if (!PINNED.test(u.ref)) return `"${u.ref}" is not pinned to a 40-character commit SHA`;
  if (!/#\s*v?\d/.test(u.rest)) return `"${u.ref}" has no trailing "# vX.Y.Z" comment naming the version`;
  return null;
}

const workflowFiles = () =>
  readdirSync(WORKFLOWS)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .map((f) => join(WORKFLOWS, f));

describe('workflow actions are pinned to commit SHAs', () => {
  const all = workflowFiles().flatMap((f) => usesLines(readFileSync(f, 'utf8'), f.slice(REPO_ROOT.length + 1)));

  it('finds the workflows and their uses: lines — the reader is live', () => {
    // A guard that reads nothing passes for the wrong reason.
    expect(workflowFiles().length).toBeGreaterThanOrEqual(3);
    expect(all.length).toBeGreaterThanOrEqual(20);
  });

  it('🛑 every uses: line names a full commit SHA with the version in a comment', () => {
    const bad = all
      .map((u) => ({ u, why: pinProblem(u) }))
      .filter((x) => x.why)
      .map((x) => `${x.u.file}:${x.u.line} ${x.why}`);
    expect(
      bad,
      'Pin it the way the others are: `uses: owner/action@<full sha> # vX.Y.Z`. ' +
        'Resolve the SHA from the tag (follow an annotated tag to its commit).',
    ).toEqual([]);
  });

  it('one action version maps to one SHA across all workflows', () => {
    // Two different SHAs under the same "# v4.4.0" means one of them is wrong.
    const seen = new Map<string, Set<string>>();
    for (const u of all) {
      const [action, sha] = u.ref.split('@');
      const version = /#\s*(\S+)/.exec(u.rest)?.[1] ?? '';
      const key = `${action} ${version}`;
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key)!.add(sha);
    }
    const split = [...seen].filter(([, shas]) => shas.size > 1).map(([k]) => k);
    expect(split).toEqual([]);
  });

  it('dependabot opens update PRs for the pins (a github-actions entry exists)', () => {
    const cfg = readFileSync(resolve(REPO_ROOT, '.github/dependabot.yml'), 'utf8');
    expect(cfg).toMatch(/^\s*-\s+package-ecosystem:\s*"?github-actions"?\s*$/m);
  });

  it('the check discriminates — it rejects the shapes it exists to stop', () => {
    const sha = '11d5960a326750d5838078e36cf38b85af677262';
    expect(pinProblem({ ref: 'actions/checkout@v4', rest: '' })).toMatch(/not pinned/);
    expect(pinProblem({ ref: 'actions/checkout@main', rest: '' })).toMatch(/not pinned/);
    expect(pinProblem({ ref: `actions/checkout@${sha.slice(0, 7)}`, rest: ' # v4.4.0' })).toMatch(/not pinned/);
    expect(pinProblem({ ref: `actions/checkout@${sha}`, rest: '' })).toMatch(/no trailing/);
    expect(pinProblem({ ref: `actions/checkout@${sha}`, rest: ' # v4.4.0' })).toBeNull();
    expect(pinProblem({ ref: `github/codeql-action/init@${sha}`, rest: ' # v3.1.0' })).toBeNull();
    expect(pinProblem({ ref: './.github/actions/local', rest: '' })).toBeNull();
    // Prose is not a key; both step shapes are.
    expect(usesLines('# uses: actions/checkout@v4')).toEqual([]);
    expect(usesLines('      - uses: a/b@v1\n        uses: c/d@v2').map((u) => u.ref)).toEqual(['a/b@v1', 'c/d@v2']);
  });
});
