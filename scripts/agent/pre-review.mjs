// Claude pre-review: a read-only Agent SDK reviewer for the current branch.
//
// Usage (from the repo root, after `npm --prefix scripts/agent ci`):
//   git fetch origin
//   node scripts/agent/pre-review.mjs                       # origin/main...HEAD
//   node scripts/agent/pre-review.mjs --base <ref-or-sha>   # a stacked branch: pass the PARENT'S HEAD SHA
//   node scripts/agent/pre-review.mjs --model claude-opus-5-5 --max-budget-usd 3
//
// Exit codes: 0 = CLEAN, 1 = FINDINGS, 2 = INCONCLUSIVE (the review did not
// complete, or could not start). 2 is never "clean".
//
// 🛑 WHAT THIS IS NOT (CLAUDE.md §2c). It is not a codex round and it does not
// replace codex, nor the second reviewer CLAUDE.md §2b names. A second model
// does not share the first one's blind spots; this reviewer is the SAME model
// family as the author, so it shares them. It runs BEFORE the paid codex round
// to remove the cheap findings, and the stopping rule still needs codex clean,
// that second reviewer reported-and-absorbed, and your own read.
//
// ⚠️ This comment said "qodo clean" until 2026-12-03. qodo was CANCELLED on
// 2026-12-02 and can never report, so that wording described a gate nothing
// could satisfy. Greptile is the trial replacement; §2b is the live answer and
// this comment is not — check there rather than trusting this line.
//
// It reviews COMMITTED work only (HEAD), like `codex exec review --base`.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXIT,
  LOCKFILE_EXCLUDES,
  LOCKFILE_INCLUDES,
  REVIEW_SYSTEM_PROMPT,
  buildChildEnv,
  buildReviewOptions,
  buildReviewPrompt,
  classifyRun,
  costLogPath,
  inheritedSessionVars,
  parseArgs,
  parseBinaryFiles,
  planCoverage,
  resolveApiKey,
  summarizeDenials,
  tryAppendCostRow,
} from './lib.mjs';
import { runQuery } from './run.mjs';
import { withCleanWorktree } from './worktree.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Run git in the repo root; throw with git's own message on a non-zero exit. */
function git(...args) {
  const r = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`git ${args.join(' ')} could not run: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${String(r.stderr).trim()}`);
  return r.stdout;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    base: { default: 'origin/main' },
    model: { default: 'claude-fable-5-2' },
    'max-budget-usd': { default: 5, type: 'number' },
    'max-turns': { default: 80, type: 'number' },
  });
  const key = resolveApiKey(process.env);

  const fullHeadSha = git('rev-parse', 'HEAD').trim();
  const headSha = fullHeadSha.slice(0, 8);
  const mergeBase = git('merge-base', args.base, 'HEAD').trim().slice(0, 8);
  const range = `${args.base}...HEAD`; // THREE dots: what this branch introduces (CLAUDE.md §2c)
  const stat = git('diff', '--stat', range);
  // Lockfiles are diffed SEPARATELY so their size can be bounded on its own: a
  // small lockfile change is shown in full, a huge one is left out and named
  // as a coverage gap. Binary files have no reviewable diff at all. See
  // planCoverage() in lib.mjs for what happens when nothing else changed.
  const diff = git('diff', range, '--', '.', ...LOCKFILE_EXCLUDES);
  const lockfileDiff = git('diff', range, '--', ...LOCKFILE_INCLUDES);
  const binaryFiles = parseBinaryFiles(git('diff', '--numstat', range));
  const { gaps } = planCoverage({ diff, lockfileDiff, binaryFiles });
  const prompt = buildReviewPrompt({ base: args.base, headSha, mergeBase, stat, diff, lockfileDiff, binaryFiles });

  if (git('status', '--porcelain').trim()) {
    console.error('NOTE: the working tree has uncommitted changes. They are NOT reviewed; this reviews HEAD only.');
  }
  console.error(`Pre-review of ${range} (head ${headSha}, merge base ${mergeBase}) with ${args.model}, budget $${args['max-budget-usd']}.`);
  const sessionVars = inheritedSessionVars(process.env);
  if (sessionVars.length) {
    console.error(
      `NOTE: started from inside a Claude Code session. ${sessionVars.length} CLAUDE* variables are NOT passed to the reviewer: ` +
        'with them it is billed as Claude Code, which the API credit does not cover.',
    );
  }

  // The reviewer never sees this checkout. It reads a throwaway worktree of
  // HEAD that holds tracked files only (see worktree.mjs for why).
  const { result, model, refused, error } = await withCleanWorktree(REPO_ROOT, fullHeadSha, (reviewDir) =>
    runQuery({
      prompt,
      options: buildReviewOptions({
        cwd: reviewDir,
        env: buildChildEnv(process.env, key),
        model: args.model,
        maxTurns: args['max-turns'],
        maxBudgetUsd: args['max-budget-usd'],
        systemPrompt: REVIEW_SYSTEM_PROMPT,
      }),
    }),
  );

  const outcome = classifyRun({ result, refused, error });

  // The reply is printed FIRST, and only for a run that completed. First,
  // because nothing after this line may cost the operator a review that was
  // already paid for. Only when complete, because a partial reply from a run
  // that then failed would read as a review.
  if (outcome.exit !== EXIT.INCONCLUSIVE) console.log(result.result);

  const denied = summarizeDenials(result?.permission_denials);
  if (denied) {
    console.error(
      `\nNOTE: the reviewer was denied these tool calls: ${denied}. A read outside the repo is denied on purpose; ` +
        'a denied read INSIDE it means the review saw less than it should have.',
    );
  }

  // Stated next to the verdict, every time: the verdict does not cover these.
  for (const gap of gaps) console.error(`\nNOTE: NOT REVIEWED — ${gap}. The verdict below does not cover it.`);

  const logFailure = tryAppendCostRow(costLogPath(process.env), {
    date: new Date().toISOString(),
    script: 'pre-review',
    model: model ?? args.model,
    head: headSha,
    verdict: outcome.verdict,
    costUsd: result?.total_cost_usd,
    turns: result?.num_turns,
    durationMs: result?.duration_ms,
    note: [
      outcome.exit === EXIT.INCONCLUSIVE ? outcome.reason : `base ${args.base}`,
      denied && `denied: ${denied}`,
      gaps.length && `not reviewed: ${gaps.join('; ')}`,
    ]
      .filter(Boolean)
      .join('; '),
  });
  if (logFailure) console.error(`\nNOTE: ${logFailure}. The outcome below is unaffected.`);

  const cost = Number.isFinite(result?.total_cost_usd) ? ` Estimated cost $${result.total_cost_usd.toFixed(4)}.` : '';
  if (outcome.exit === EXIT.INCONCLUSIVE) {
    console.error(`\nPRE-REVIEW INCONCLUSIVE: ${outcome.reason}.${cost} This is NOT a clean review.`);
  } else {
    console.error(`\nPRE-REVIEW ${outcome.verdict}: ${outcome.reason}.${cost} This is not a codex round (CLAUDE.md §2c).`);
  }
  return outcome.exit;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`PRE-REVIEW INCONCLUSIVE: ${error.message} This is NOT a clean review.`);
    process.exit(EXIT.INCONCLUSIVE);
  },
);
