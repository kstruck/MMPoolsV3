// Pre-deploy check: does any file a functions deploy would UPLOAD hold a private key?
//
// `firebase deploy --only functions` packs the `functions/` folder into a source
// archive that Google stores. It decides what goes in from the `ignore` list in
// `firebase.json`, and it never reads `.gitignore` (firebase-tools 15.33.0,
// lib/deploy/functions/prepareFunctionsUpload.js). So a service-account key that
// git ignores is still uploaded, unless `firebase.json` names it.
//
// `firebase.json` ignores `*service-account*.json`. That is a NAME rule, and a key
// saved as `credentials.json` passes it. This script is the CONTENT rule: it walks
// the folder with the same firebase-tools function and the same ignore list the
// deploy uses, and reads every file that would be uploaded.
//
// Usage (PowerShell or bash, any folder):
//   node D:\march-melee-pools\scripts\checkFunctionsUpload.mjs
// Exit 0: no private key in the upload set. Exit 1: at least one; do not deploy.
// Exit 2: the check could not run; treat as "do not deploy".

import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);

/** A PEM private key block, or the `private_key` field of a service-account JSON file. */
const KEY_MARKERS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /"private_key"\s*:/];

/** Files larger than this are not read. A key file is a few kilobytes. */
export const MAX_SCAN_BYTES = 5 * 1024 * 1024;

/** True when the text holds a private key marker. */
export function holdsPrivateKey(text) {
  return KEY_MARKERS.some((re) => re.test(text));
}

/** The ignore list the deploy builds: `functions.ignore` plus the CLI's own two log patterns. */
export function deployIgnoreList(firebaseJson, source = 'functions') {
  const entries = Array.isArray(firebaseJson.functions) ? firebaseJson.functions : [firebaseJson.functions];
  const config = entries.find((f) => f && f.source === source);
  if (!config) throw new Error(`firebase.json has no functions entry with source "${source}"`);
  return [...(config.ignore ?? ['node_modules', '.git']), 'firebase-debug.log', 'firebase-debug.*.log'];
}

/**
 * Walks `sourceDir` the way a functions deploy does and returns
 * `{ scanned, skipped, hits }`: the count of files read, the files too large to
 * read, and the files that hold a private key (paths relative to `sourceDir`).
 */
export async function scanFunctionsUpload(sourceDir, ignoreStrings) {
  const { readdirRecursive } = require_('firebase-tools/lib/fsAsync');
  const files = await readdirRecursive({ path: sourceDir, ignoreStrings });
  const hits = [];
  const skipped = [];
  let scanned = 0;
  for (const file of files) {
    const rel = path.relative(sourceDir, file.name).split(path.sep).join('/');
    if (statSync(file.name).size > MAX_SCAN_BYTES) {
      skipped.push(rel);
      continue;
    }
    scanned += 1;
    if (holdsPrivateKey(readFileSync(file.name, 'latin1'))) hits.push(rel);
  }
  return { scanned, skipped: skipped.sort(), hits: hits.sort() };
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const firebaseJson = JSON.parse(readFileSync(path.join(repoRoot, 'firebase.json'), 'utf8'));
  const sourceDir = path.join(repoRoot, 'functions');
  const { scanned, skipped, hits } = await scanFunctionsUpload(sourceDir, deployIgnoreList(firebaseJson));

  for (const rel of skipped) console.log(`NOT READ (over ${MAX_SCAN_BYTES} bytes): functions/${rel}`);
  if (hits.length > 0) {
    console.error(`STOP: ${hits.length} file(s) in the functions upload hold a private key. Do not deploy.`);
    for (const rel of hits) console.error(`  functions/${rel}`);
    console.error('Move each file out of the checkout, then run this check again.');
    process.exit(1);
  }
  console.log(`OK: ${scanned} file(s) would be uploaded from ${sourceDir}; none holds a private key.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`CHECK FAILED TO RUN, do not deploy: ${err.message}`);
    process.exit(2);
  });
}
