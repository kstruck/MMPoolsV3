import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

/**
 * PLAN-COST-CONTROLS Phase 1 EXIT GATE, as an executable guard:
 * "every external paid call produces an attributable usage event."
 *
 * Prose in a plan does not fail a build. This does. It is the same shape as the
 * Phase 7.2 sweep — match the PROVIDER ENDPOINTS and SDK entry points, not just
 * the wrapper function names, because `sendOpsSMS` already proves a call site
 * can reach a paid provider without going through the wrapper
 * (`lib/opsAlertDispatcher.ts` fetches api.courier.com itself).
 *
 * ⚠️ This guard reads SOURCE, so it is only as good as its scoping. An earlier
 * version of a structural guard in this repo searched a whole file and matched
 * a line belonging to a DIFFERENT function — passing while the bug it existed
 * to catch was live (#516 review, round 6). Each check below therefore names
 * the exact file and the exact construct.
 */

const SRC = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

/** Strip comments so prose mentioning an endpoint cannot satisfy or trip a check. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/**
 * Returns the source of exactly one function, from its declaration to the brace
 * that closes it. Naive but sufficient here: these files contain no braces
 * inside string literals or regexes within the scanned bodies, and comments are
 * stripped before this runs.
 */
function extractFunctionBody(src: string, declStart: number): string {
  const open = src.indexOf('{', declStart);
  if (open === -1) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(declStart, i + 1);
    }
  }
  return src.slice(declStart);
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

describe('Phase 1 exit gate — every paid provider call is attributed', () => {
  it('the ONLY files reaching a paid provider endpoint are the known wrappers', () => {
    // If this list grows, the new file either needs to route through a wrapper
    // or to be added here WITH its own usage-event recording. Silence is what
    // this test exists to prevent.
    const ALLOWED = new Set([
      'claude.ts',                    // Claude wrapper — records usage events
      'notifications/smsService.ts',  // Courier member/security/test wrapper — records
      'lib/opsAlertDispatcher.ts',    // ops paging: own Courier path, D4-exempt from the
                                      // kill-switch but ATTRIBUTED like everything else
    ]);

    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      const c = code(fs.readFileSync(file, 'utf8'));
      // The Claude SDK by import, by constructor and by host; the two older
      // AI hosts too, so a provider that was removed cannot come back unseen.
      const hitsProvider =
        /from\s+["']@anthropic-ai\/sdk["']/.test(c) ||
        /new\s+Anthropic\s*\(/.test(c) ||
        c.includes('api.anthropic.com') ||
        c.includes('generativelanguage.googleapis.com') ||
        /new\s+GoogleGenAI\s*\(/.test(c) ||
        c.includes('api.courier.com');
      if (hitsProvider && !ALLOWED.has(rel)) offenders.push(rel);
    }
    expect(offenders, 'new paid-provider call site outside the wrappers').toEqual([]);
  });

  it('the provider scan sees the Claude wrapper, so it is not passing on nothing', () => {
    // A scan that matches no file passes the test above for any codebase.
    const c = code(read('claude.ts'));
    expect(/from\s+["']@anthropic-ai\/sdk["']/.test(c)).toBe(true);
    expect(/new\s+Anthropic\s*\(/.test(c)).toBe(true);
  });

  it('every generateAIResponse call site passes an attribution context', () => {
    // The context is the 3rd positional argument. A call site that omits it is
    // a TypeScript error today — this guard is what keeps that true if the
    // parameter is ever made optional "for convenience".
    const callers: { rel: string; call: string }[] = [];
    for (const file of walk(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel === 'claude.ts') continue; // the definition, not a call
      // Forwards a context it is handed: pinned by its own test below.
      if (rel === 'propGradeSuggest.ts') continue;
      const c = code(fs.readFileSync(file, 'utf8'));
      // Match each invocation and its argument list, across newlines.
      for (const m of c.matchAll(/generateAIResponse\s*\(([\s\S]*?)\)\s*;/g)) {
        callers.push({ rel, call: m[1] });
      }
    }
    // 4 in aiCommissioner.ts + 3 in aiTesting.ts. The 8th call site,
    // propGradeSuggest.ts, is skipped above.
    expect(callers.length, 'expected the known AI call sites to be found').toBe(7);
    for (const { rel, call } of callers) {
      // Check the THIRD positional argument specifically, not "feature:
      // appears somewhere in the argument list" — the loose version would be
      // satisfied by a `feature` key nested in the facts object and would pass
      // while attribution was actually missing (codex round 2, finding 5).
      //
      // NOTE ON WEIGHT: the primary enforcement is the TYPE SYSTEM —
      // usageContext is a required parameter, so an omitted context is a
      // compile error, and CI typechecks. This test is a tripwire for the day
      // someone makes it optional "for convenience". An AST pass was proposed
      // and is deliberately not taken: same call this repo made on #516's
      // ordering guard — not worth its weight against a compiler-enforced
      // invariant.
      const args = splitTopLevelArgs(call);
      expect(args.length, `${rel}: generateAIResponse called with ${args.length} args`).toBeGreaterThanOrEqual(3);
      expect(args[2], `${rel}: 3rd argument is not an attribution context`).toMatch(/feature\s*:/);
    }
  });

  it('no file calls generateAIResponse outside the call sites this guard knows', () => {
    // The count above cannot see a call written in a shape its pattern does
    // not match. This one counts every use of the name, in any shape.
    const KNOWN: Record<string, number> = {
      'aiCommissioner.ts': 4,
      'aiTesting.ts': 3,
      'propGradeSuggest.ts': 1,
    };
    const found: Record<string, number> = {};
    for (const file of walk(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel === 'claude.ts') continue;
      const calls = (code(fs.readFileSync(file, 'utf8')).match(/generateAIResponse\s*\(/g) || []).length;
      if (calls > 0) found[rel] = calls;
    }
    expect(found, 'a new AI call site: give it an attribution context, then add it here').toEqual(KNOWN);
  });

  it('onAIRequest records an insight and a dispute as two features, from two fixed labels', () => {
    // Both categories reach the model through one call (Aikido on #856). The
    // label is chosen from two literals: `category` is client-written text.
    const c = code(read('aiCommissioner.ts'));
    expect(c).toMatch(/const aiFeature = String\(requestData\.category\) === "INSIGHT" \? "ai\.insight" : "ai\.dispute";/);
    expect(c).toMatch(/generateAIResponse\(COMMISSIONER_SYSTEM_PROMPT, facts, \{ feature: aiFeature, poolId, userId: requestData\.userId \?\? null \}\)/);
    // No call site builds a label out of the category itself.
    expect(c).not.toMatch(/feature:\s*(`[^`]*\$\{|[^,}]*requestData\.category)/);
  });

  it('suggestPropGrades says which pool and which caller its paid call is for', () => {
    // This call site reaches the model through an injected `ask`, so its
    // context is built in one place and forwarded in another. Both are pinned.
    const c = code(read('propGradeSuggest.ts'));
    const ask = c.match(/deps\.ask\s*\(([\s\S]*?)\)\s*;/);
    expect(ask, 'deps.ask call not found').not.toBeNull();
    const askArgs = splitTopLevelArgs(ask![1]);
    expect(askArgs.length).toBe(2);
    expect(askArgs[1]).toMatch(/feature\s*:\s*"ai\.propGrade"/);
    expect(askArgs[1]).toMatch(/poolId\s*:\s*input\.poolId/);
    expect(askArgs[1]).toMatch(/userId\s*:\s*uid/);

    const forward = c.match(/ask:\s*\(request,\s*usage\)\s*=>\s*generateAIResponse\s*\(([\s\S]*?)\)\s*,/);
    expect(forward, 'the default ask must forward the context it is handed').not.toBeNull();
    expect(splitTopLevelArgs(forward![1])[2]).toBe('usage');
  });

  it('claude.ts records an event on the skipped, the success and the failure path', () => {
    const c = code(read('claude.ts'));
    expect((c.match(/recordUsageEvent\s*\(/g) || []).length,
      'expected one recordUsageEvent each for skipped, success and error').toBe(3);
    expect(c).toMatch(/outcome:\s*"skipped"/);
    expect(c).toMatch(/outcome:\s*"success"/);
    expect(c).toMatch(/outcome:\s*"error"/);
  });

  it('sendOpsSMS records an event on EVERY return path too', () => {
    // The ops dispatcher reaches Courier directly rather than through
    // sendCourierSMS. It is D4-exempt from the kill-switch, which is NOT the
    // same as being exempt from costing money — it bills the same account.
    // Leaving it un-recorded made the Phase 1 exit gate false (codex round 2,
    // finding 2), so it is guarded the same way.
    const c = code(read('lib/opsAlertDispatcher.ts'));
    const start = c.indexOf('async function sendOpsSMS');
    expect(start, 'sendOpsSMS not found').toBeGreaterThan(-1);
    const body = extractFunctionBody(c, start);

    const returns = (body.match(/return\s+(true|false)\s*;/g) || []).length;
    const records = (body.match(/recordUsageEvent\s*\(/g) || []).length;
    expect(returns, 'expected the known ops return paths').toBeGreaterThanOrEqual(4);
    expect(records,
      `sendOpsSMS has ${returns} outcome returns but only ${records} usage events`
    ).toBe(returns);
  });

  it('each member SMS send in reminders.ts names its own kind, its pool and its member', () => {
    // One audience, two features. With no `kind` both record as `sms.member`
    // and sum into one daily document per pool (codex r4 on the Claude re-cut).
    const c = code(read('reminders.ts'));
    const contexts = [...c.matchAll(/sendCourierSMS\s*\(([\s\S]*?)\)\s*\)\s*;/g)]
      .map((m) => splitTopLevelArgs(m[1])[3] ?? '');
    expect(contexts.length).toBe(2);
    const kinds = contexts.map((ctx) => ctx.match(/kind\s*:\s*'([A-Za-z]+)'/)?.[1]);
    expect(kinds.sort()).toEqual(['lockReminder', 'paymentReminder']);
    for (const ctx of contexts) {
      expect(ctx).toMatch(/poolId\s*:\s*pool\.id/);
      expect(ctx).toMatch(/userId\s*:/);
    }
  });

  it('sendCourierSMS puts the kind into the feature label, after the audience', () => {
    const c = code(read('notifications/smsService.ts'));
    expect(c).toMatch(/const feature = context\.kind \? `sms\.\$\{audience\}\.\$\{context\.kind\}` : `sms\.\$\{audience\}`;/);
  });

  it('sendCourierSMS logs neither a whole phone number nor a raw provider answer', () => {
    // #888 masked both. This branch rewrote the same lines, so the merge of the
    // two was a conflict, and taking this branch's side would undo the masking.
    const c = code(read('notifications/smsService.ts'));
    const logs = c.split('\n').filter((line) => /console\.(log|warn|error)\(/.test(line));
    const phoneLogs = logs.filter((line) => line.includes('e164Phone'));
    expect(phoneLogs.length).toBe(2);
    for (const line of phoneLogs) expect(line).toContain('maskPhone(e164Phone)');
    const bodyLogs = logs.filter((line) => line.includes('responseBody'));
    expect(bodyLogs.length).toBe(1);
    expect(bodyLogs[0]).toContain('redactFreeText(responseBody)');
  });

  it('sendCourierSMS records an event on EVERY return path', () => {
    // Scope to the function body only — matching the whole file is how a
    // structural guard ends up asserting against unrelated code.
    //
    // Bounded by BRACE MATCHING, not by slicing to end-of-file (codex round 2,
    // finding 5). sendCourierSMS happens to be the last function in this file
    // today, so slice-to-EOF was accidentally correct — and would have silently
    // started counting a NEIGHBOUR's returns the moment anyone appended a
    // function below it. That is the exact "guard matched a different function"
    // failure this repo already paid for once.
    const c = code(read('notifications/smsService.ts'));
    const start = c.indexOf('export async function sendCourierSMS');
    expect(start, 'sendCourierSMS not found').toBeGreaterThan(-1);
    const body = extractFunctionBody(c, start);

    const returns = (body.match(/return\s+'(skipped|failed|queued)'/g) || []).length;
    const records = (body.match(/recordUsageEvent\s*\(/g) || []).length;
    expect(returns, 'expected the known return paths').toBeGreaterThanOrEqual(5);
    expect(records,
      `sendCourierSMS has ${returns} outcome returns but only ${records} usage events`
    ).toBe(returns);
  });
});
