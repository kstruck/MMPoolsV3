import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

/**
 * PLAN-COST-CONTROLS Phase 1 EXIT GATE, as an executable guard:
 * "every external paid call produces an attributable usage event."
 *
 * Prose in a plan does not fail a build. This does. It matches the PROVIDER
 * ENDPOINTS and SDK entry points, not just the wrapper function names, because
 * `sendOpsSMS` already proves a call site can reach a paid provider without
 * going through the wrapper (`lib/opsAlertDispatcher.ts` fetches
 * api.courier.com itself).
 *
 * Re-cut of #820 for Claude (#842 replaced Gemini): the AI wrapper is
 * `claude.ts`, and the prop-grading suggester (`propGradeSuggest.ts`, also new
 * on main since #820) is a sixth-and-seventh AI caller that passes its context
 * through an injected `ask`.
 *
 * ⚠️ This guard reads SOURCE, so it is only as good as its scoping. An earlier
 * structural guard in this repo searched a whole file and matched a line
 * belonging to a DIFFERENT function — passing while the bug it existed to catch
 * was live (#516 review, round 6). Each check below names the exact file and
 * the exact construct.
 */

const SRC = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

/** Strip comments so prose mentioning an endpoint cannot satisfy or trip a check. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Source from `start` to the bracket that closes the first `open` after it. */
function balanced(src: string, start: number, open = '{', close = '}'): string {
  const first = src.indexOf(open, start);
  if (first === -1) return '';
  let depth = 0;
  for (let i = first; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close) {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return src.slice(start);
}

/** Split an argument list on top-level commas (ignoring nested (), {}, []). */
function splitTopLevelArgs(argList: string): string[] {
  const args: string[] = [];
  let depth = 0, current = '';
  for (const ch of argList) {
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { args.push(current.trim()); current = ''; continue; }
    current += ch;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/** Every call `name(...)` in `src`, as its argument list. */
function callArgs(src: string, name: string): string[][] {
  const out: string[][] = [];
  const re = new RegExp(`\\b${name}\\s*\\(`, 'g');
  for (const m of src.matchAll(re)) {
    const call = balanced(src, m.index! + m[0].length - 1, '(', ')');
    out.push(splitTopLevelArgs(call.slice(1, -1)));
  }
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(full, out);
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

const rel = (file: string) => path.relative(SRC, file).split(path.sep).join('/');

describe('Phase 1 exit gate — every paid provider call is attributed', () => {
  it('the ONLY files reaching a paid provider endpoint are the known wrappers', () => {
    // If this list grows, the new file either needs to route through a wrapper
    // or to be added here WITH its own usage-event recording.
    const ALLOWED = new Set([
      'claude.ts',                    // Claude wrapper — records usage events
      'notifications/smsService.ts',  // Courier member/security/test wrapper — records
      'lib/opsAlertDispatcher.ts',    // ops paging: own Courier path, D4-exempt from the
                                      // kill-switch but ATTRIBUTED like everything else
    ]);

    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const c = code(fs.readFileSync(file, 'utf8'));
      const hitsProvider =
        c.includes('api.anthropic.com') ||
        c.includes('@anthropic-ai/sdk') ||
        /new\s+Anthropic\s*\(/.test(c) ||
        c.includes('api.courier.com') ||
        // A returning Gemini path is a paid call too (claudeProvider.test also
        // guards the SDK's absence; this catches a raw REST call).
        c.includes('generativelanguage.googleapis.com');
      if (hitsProvider && !ALLOWED.has(rel(file))) offenders.push(rel(file));
    }
    expect(offenders, 'new paid-provider call site outside the wrappers').toEqual([]);
  });

  it('every generateAIResponse call site passes an attribution context as its 3rd argument', () => {
    // NOTE ON WEIGHT: the primary enforcement is the TYPE SYSTEM —
    // usageContext is a required parameter, so an omitted context is a compile
    // error, and CI typechecks. This test is the tripwire for the day someone
    // makes it optional "for convenience".
    const calls: { file: string; args: string[] }[] = [];
    for (const file of walk(SRC)) {
      if (rel(file) === 'claude.ts') continue; // the definition, not a call
      const c = code(fs.readFileSync(file, 'utf8'));
      for (const args of callArgs(c, 'generateAIResponse')) calls.push({ file: rel(file), args });
    }
    // 4 in aiCommissioner, 3 in aiTesting, 1 in propGradeSuggest.
    expect(calls.length, 'expected the known AI call sites to be found').toBeGreaterThanOrEqual(8);
    for (const { file, args } of calls) {
      expect(args.length, `${file}: generateAIResponse called with ${args.length} args`).toBeGreaterThanOrEqual(3);
      // The THIRD argument specifically, not "feature: appears somewhere" — a
      // `feature` key nested in the facts would otherwise satisfy it (codex
      // round 2, finding 5, on #820). propGradeSuggest forwards the context it
      // was handed; that hand-off is checked in the next test.
      if (file === 'propGradeSuggest.ts') expect(args[2]).toBe('usage');
      else expect(args[2], `${file}: 3rd argument is not an attribution context`).toMatch(/^\{[\s\S]*feature\s*:/);
    }
  });

  it('the prop-grading suggester hands its injected ask a full context', () => {
    const c = code(read('propGradeSuggest.ts'));
    const start = c.indexOf('export async function runSuggestPropGrades');
    expect(start, 'runSuggestPropGrades not found').toBeGreaterThan(-1);
    // The body starts after the return type: the parameter list has its own
    // braces (`input: { poolId: string; ... }`) that would end the scan early.
    const bodyStart = c.indexOf('): Promise<', start);
    expect(bodyStart, 'runSuggestPropGrades return type not found').toBeGreaterThan(-1);
    const asks = callArgs(balanced(c, bodyStart), 'deps\\.ask');
    expect(asks.length).toBe(1);
    expect(asks[0][1]).toMatch(/feature:\s*"ai\.propGrade"/);
    expect(asks[0][1]).toMatch(/poolId:/);
    expect(asks[0][1]).toMatch(/userId:/);
  });

  it('claude.ts records an event on the success, failure and missing-key paths', () => {
    const c = code(read('claude.ts'));
    const start = c.indexOf('export const generateAIResponse');
    const body = balanced(c, c.indexOf('=>', start));
    expect(body).toMatch(/outcome:\s*"success"/);
    expect(body).toMatch(/outcome:\s*"error"/);
    expect(body).toMatch(/outcome:\s*"skipped"/);
    expect((body.match(/recordUsageEvent\s*\(/g) || []).length).toBe(3);
  });

  it('sendOpsSMS records an event on EVERY return path too', () => {
    // D4-exempt from the kill-switch is NOT exempt from costing money — it
    // bills the same Courier account (codex round 2, finding 2, on #820).
    const c = code(read('lib/opsAlertDispatcher.ts'));
    const start = c.indexOf('async function sendOpsSMS');
    expect(start, 'sendOpsSMS not found').toBeGreaterThan(-1);
    const body = balanced(c, start);

    const returns = (body.match(/return\s+(true|false)\s*;/g) || []).length;
    const records = (body.match(/recordUsageEvent\s*\(/g) || []).length;
    expect(returns, 'expected the known ops return paths').toBeGreaterThanOrEqual(4);
    expect(records, `sendOpsSMS has ${returns} outcome returns but only ${records} usage events`).toBe(returns);
  });

  it('sendCourierSMS records an event on EVERY return path', () => {
    // Bounded by BRACE MATCHING, not by slicing to end-of-file (codex round 2,
    // finding 5, on #820), so a function appended below cannot be counted.
    const c = code(read('notifications/smsService.ts'));
    const start = c.indexOf('export async function sendCourierSMS');
    expect(start, 'sendCourierSMS not found').toBeGreaterThan(-1);
    const body = balanced(c, start);

    const returns = (body.match(/return\s+'(skipped|failed|queued)'/g) || []).length;
    const records = (body.match(/recordUsageEvent\s*\(/g) || []).length;
    expect(returns, 'expected the known return paths').toBeGreaterThanOrEqual(5);
    expect(records, `sendCourierSMS has ${returns} outcome returns but only ${records} usage events`).toBe(returns);
  });
});
