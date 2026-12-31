#!/usr/bin/env node
// Which Cloud Functions run code that changed since a commit?
// docs/plans/PLAN-DEPLOY-SCRIPT.md §3.1. Called by scripts/deploy-functions.ps1.
//
//   node scripts/functionsForDiff.mjs --base <sha> [--root <repo>] [--json]
//   node scripts/functionsForDiff.mjs --all [--root <repo>] [--json]
//
// Prints one function name per line, or with --json:
//   { all, reasons, names, changed, unreached }
// Over-deploying is safe; missing a function leaves production on two versions
// of one rule (AGENTS.md §3). Every doubt resolves toward "deploy it".
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const INDEX = 'functions/src/index.ts';
const SRC = 'functions/src/';
const SHARED_COPY = 'functions/src/shared/';

/** A change to any of these rebuilds or reconfigures every function. */
export const ALL_TRIGGERS = [
  'functions/package.json',
  'functions/package-lock.json',
  'functions/tsconfig.json',
  'functions/scripts/copy-shared.mjs',
  INDEX,
];

const posix = (p) => p.split(path.sep).join('/');

/** Remove // and block comments; keeps string contents (specifiers) intact. */
export function stripComments(src) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i += 1; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue; }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      out += ' ';
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** `export { a, b as c } from "./mod"` → [{ name: 'a', spec: './mod' }, { name: 'c', spec: './mod' }]. */
export function parseIndexExports(src) {
  const code = stripComments(src);
  if (/export\s*\*/.test(code)) {
    throw new Error(`${INDEX} uses "export *"; the deployed names cannot be listed. Name the exports.`);
  }
  const out = [];
  const re = /export\s*(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of code.matchAll(re)) {
    if (/^export\s+type\b/.test(m[0])) continue;
    for (const part of m[1].split(',')) {
      const item = part.trim();
      if (!item || item.startsWith('type ')) continue;
      const asMatch = item.match(/^\S+\s+as\s+(\S+)$/);
      out.push({ name: asMatch ? asMatch[1] : item, spec: m[2] });
    }
  }
  return out;
}

/** Specifiers of side-effect imports: `import "./x"`. */
export function sideEffectImports(src) {
  const code = stripComments(src);
  return [...code.matchAll(/(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

/**
 * Every module specifier a file refers to: static, re-export, side-effect, dynamic, require.
 * Reads the RAW source on purpose: stripComments cannot tell a regex literal
 * such as /'/ from a string, and a confused strip could hide a real import.
 * An import found inside a comment only over-deploys, which is safe.
 */
export function collectImports(src) {
  const code = src;
  const specs = new Set();
  const patterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of code.matchAll(re)) specs.add(m[1]);
  return [...specs];
}

/** Map the generated functions/src/shared copy back to the tracked root shared/. */
export function canonical(rel) {
  return rel.startsWith(SHARED_COPY) ? `shared/${rel.slice(SHARED_COPY.length)}` : rel;
}

const EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'];

/**
 * Resolve a relative specifier from a repo-relative file to a repo-relative,
 * canonical path, or null for a package or an unresolvable path.
 */
export function resolveSpec(root, fromRel, spec) {
  if (!spec.startsWith('.')) return null;
  // Resolve against the path the compiler sees: a shared/ file lives in functions/src/shared/.
  const fromDir = path.posix.dirname(fromRel.startsWith('shared/') ? SHARED_COPY + fromRel.slice(7) : fromRel);
  const target = path.posix.normalize(path.posix.join(fromDir, spec));
  const candidates = [target, ...EXTENSIONS.map((e) => target + e), ...EXTENSIONS.map((e) => `${target}/index${e}`)];
  for (const c of candidates) {
    const rel = canonical(c);
    const abs = path.join(root, rel);
    if (existsSync(abs) && statSync(abs).isFile()) return rel;
  }
  return null;
}

/** Transitive closure of files reachable from the given start files. */
export function closure(root, starts, cache = new Map()) {
  const seen = new Set();
  const stack = [...starts];
  while (stack.length) {
    const rel = stack.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    let deps = cache.get(rel);
    if (!deps) {
      const abs = path.join(root, rel);
      const src = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
      deps = collectImports(src).map((s) => resolveSpec(root, rel, s)).filter(Boolean);
      cache.set(rel, deps);
    }
    for (const d of deps) if (!seen.has(d)) stack.push(d);
  }
  return seen;
}

function isTest(rel) {
  return /(^|\/)__tests__\//.test(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
}

/** A file whose change could alter deployed function code. */
export function isDeployable(rel) {
  if (isTest(rel)) return false;
  if (ALL_TRIGGERS.includes(rel)) return true;
  if (rel.startsWith(SHARED_COPY)) return false; // generated, gitignored
  return rel.startsWith(SRC) || rel.startsWith('shared/');
}

/**
 * The core: given the repo root and the changed files, which functions to deploy.
 * @returns {{ all: boolean, reasons: string[], names: string[], changed: string[], unreached: string[] }}
 */
export function functionsForChanges({ root, changedFiles, all = false }) {
  const indexSrc = readFileSync(path.join(root, INDEX), 'utf8');
  const exportsList = parseIndexExports(indexSrc);
  if (exportsList.length === 0) throw new Error(`no exports found in ${INDEX}`);
  const allNames = [...new Set(exportsList.map((e) => e.name))].sort();

  const changed = [...new Set(changedFiles.map((f) => canonical(posix(f))))].filter(isDeployable).sort();
  const reasons = [];
  if (all) reasons.push('--all was given');

  const cache = new Map();
  const globalFiles = closure(
    root,
    sideEffectImports(indexSrc).map((s) => resolveSpec(root, INDEX, s)).filter(Boolean),
    cache,
  );
  for (const f of changed) {
    if (ALL_TRIGGERS.includes(f)) reasons.push(`${f} changed`);
    else if (globalFiles.has(f)) reasons.push(`${f} changed (imported by ${INDEX} for every function)`);
  }
  if (reasons.length) return { all: true, reasons, names: allNames, changed, unreached: [] };

  const changedSet = new Set(changed);
  const names = new Set();
  const reached = new Set();
  const byModule = new Map();
  for (const e of exportsList) {
    if (!byModule.has(e.spec)) byModule.set(e.spec, []);
    byModule.get(e.spec).push(e.name);
  }
  for (const [spec, fnNames] of byModule) {
    const start = resolveSpec(root, INDEX, spec);
    if (!start) throw new Error(`${INDEX} exports from "${spec}", which does not resolve to a file`);
    const files = closure(root, [start], cache);
    const hits = [...files].filter((f) => changedSet.has(f));
    if (hits.length) {
      fnNames.forEach((n) => names.add(n));
      hits.forEach((h) => reached.add(h));
    }
  }
  return {
    all: false,
    reasons,
    names: [...names].sort(),
    changed,
    unreached: changed.filter((f) => !reached.has(f)),
  };
}

export function changedSince(root, base) {
  const out = execFileSync('git', ['-C', root, 'diff', '--name-only', '--no-renames', base, 'HEAD'], { encoding: 'utf8' });
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}

function parseArgs(argv) {
  const args = { root: process.cwd(), base: null, all: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--all') args.all = true;
    else if (a === '--json') args.json = true;
    else if (a === '--base') args.base = argv[(i += 1)];
    else if (a === '--root') args.root = argv[(i += 1)];
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!args.all && !args.base) throw new Error('give --base <commit> or --all');
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    const root = path.resolve(args.root);
    const changedFiles = args.all ? [] : changedSince(root, args.base);
    const result = functionsForChanges({ root, changedFiles, all: args.all });
    if (args.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else process.stdout.write(result.names.map((n) => `${n}\n`).join(''));
  } catch (err) {
    process.stderr.write(`functionsForDiff: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
