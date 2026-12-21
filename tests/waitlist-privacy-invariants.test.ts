/**
 * PLAN-WAITLIST-PRIVACY: names and emails on a waitlist must never go back on
 * the pool document, which any visitor can read.
 *
 * The list lives in pools/{poolId}/waitlist. Until PR 2 removes it, ONE reader
 * of the old array exists: functions/src/lib/waitlistStore.ts
 * `legacyWaitlist()`. This test fails when any other server or client code
 * reads or writes a `waitlist` field — the regression that would put the
 * addresses back in public.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEGACY_READER = 'functions/src/lib/waitlistStore.ts';

function sources(): string[] {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'src', 'functions/src'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\n').filter((f) =>
    /\.(ts|tsx)$/.test(f)
    && !f.startsWith('functions/src/shared/')      // a generated mirror of shared/
    && !f.includes('__tests__/')
    && !/\.test\.(ts|tsx)$/.test(f));
}

/** The code with comments and string contents blanked, so only code is matched. */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => m[0] + ' '.repeat(Math.max(0, m.length - 2)) + m[0]);
}

describe('waitlist privacy invariants', () => {
  const files = sources();

  it('finds the source tree (guards an empty pass)', () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files).toContain(LEGACY_READER);
  });

  it('no code outside the legacy reader reads or writes a `waitlist` field', () => {
    const hits: string[] = [];
    for (const f of files) {
      if (f === LEGACY_READER) continue;
      codeOnly(readFileSync(path.join(ROOT, f), 'utf8')).split('\n').forEach((line, i) => {
        // `.waitlist`, `waitlist:` / `waitlist?:`, the shorthand `{ waitlist }`
        // (write or destructure), and the computed key `[WAITLIST]`.
        if (/\.waitlist\b|\bwaitlist\s*\??\s*:|[{,]\s*waitlist\s*[,}]|\[\s*WAITLIST\s*\]/.test(line)) hits.push(`${f}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("the string 'waitlist' appears only as the subcollection path, the constant, or create's refused-field list", () => {
    const allowed: Array<[string, RegExp]> = [
      [LEGACY_READER, /export const WAITLIST = "waitlist";/],
      ['functions/src/poolOps.ts', /^\s*'waitlist',\s*$/],
      ['src/services/dbService.ts', /\b(?:collection|doc)\(db, 'pools', poolId, 'waitlist'/],
    ];
    const hits: string[] = [];
    for (const f of files) {
      readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
        if (!/['"`]waitlist['"`]/.test(line)) return;
        if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
        if (allowed.some(([file, re]) => file === f && re.test(line))) return;
        hits.push(`${f}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('the pool types carry no `waitlist` field', () => {
    for (const f of ['src/types/index.ts', 'functions/src/types.ts']) {
      expect(codeOnly(readFileSync(path.join(ROOT, f), 'utf8'))).not.toMatch(/\bwaitlist\s*\??\s*:/);
    }
  });
});
