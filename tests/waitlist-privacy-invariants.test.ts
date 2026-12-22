import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// PLAN-WAITLIST-PRIVACY: anybody can read a pool document, so waitlist names and
// emails must never be a field on it again.
const files = execFileSync('git', ['ls-files', 'src', 'functions/src', 'shared'], { encoding: 'utf8' })
  .split('\n').filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__') && !/\.test\.tsx?$/.test(f));

it('no code uses a waitlist field of a pool, except the reader of old pools', () => {
  const use = /\.waitlist\b|(?<!["'`])\bwaitlist\??\s*:/;
  expect(use.test('pool.waitlist')).toBe(true);
  expect(use.test('update({ waitlist: [] })')).toBe(true);
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter((f) => use.test(readFileSync(f, 'utf8')))).toEqual(['functions/src/lib/waitlistEntries.ts']);
});

it('a pool cannot be created with the field', () => {
  expect(readFileSync('functions/src/poolOps.ts', 'utf8')).toMatch(/^\s*'waitlist',$/m);
});
