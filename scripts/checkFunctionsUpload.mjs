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
// It runs by itself as the LAST `predeploy` hook of the functions entry in
// `firebase.json`, after the build. The build copies `shared/` into
// `functions/src/shared/`, so only a scan after it sees the real upload set. A
// non-zero exit there stops the deploy before anything is uploaded.
//
// By hand (PowerShell or bash, any folder); this sees the folder as it is now,
// which is before the build's copy of `shared/`:
//   node D:\march-melee-pools\scripts\checkFunctionsUpload.mjs
// Exit 0: every uploaded file was read and none holds a private key.
// Exit 1: a file holds a private key, or a file was too large to read. Do not deploy.
// Exit 2: the check could not run; treat as "do not deploy".

import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);

/** A PEM private key block, or the `private_key` field of a service-account JSON file. */
const KEY_MARKERS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /"private_key"\s*:/];

/**
 * Files larger than this are not read, and an unread file FAILS the check: it
 * never reports OK for a file it did not read. The largest file in the upload
 * set today is far below this.
 */
export const MAX_SCAN_BYTES = 64 * 1024 * 1024;

/**
 * What `prepareFunctionsUpload.js` adds to `functions.ignore` before it walks
 * the folder (firebase-tools 15.33.0, line 78). The last entry is the CLI's
 * `CONFIG_DEST_FILE`. `tests/functions-deploy-ignore.test.ts` reads the
 * installed CLI and fails when this list and that line disagree.
 */
export const CLI_EXTRA_IGNORES = ['firebase-debug.log', 'firebase-debug.*.log', '.runtimeconfig.json'];

/**
 * True when the text holds a private key marker.
 *
 * The file is read byte-for-byte (latin1), and NUL bytes are dropped first. A
 * UTF-16 file has a NUL beside every ASCII character, so without this a key
 * that Windows PowerShell 5.1 wrote (`>` and `Out-File` default to UTF-16LE)
 * would not match. Dropping NULs covers UTF-16LE and UTF-16BE, with or
 * without a byte-order mark.
 */
export function holdsPrivateKey(text) {
  const plain = text.includes('\0') ? text.replaceAll('\0', '') : text;
  return KEY_MARKERS.some((re) => re.test(plain));
}

/** The ignore list the deploy builds: `functions.ignore` plus the CLI's own entries. */
export function deployIgnoreList(firebaseJson, source = 'functions') {
  const entries = Array.isArray(firebaseJson.functions) ? firebaseJson.functions : [firebaseJson.functions];
  const config = entries.find((f) => f && f.source === source);
  if (!config) throw new Error(`firebase.json has no functions entry with source "${source}"`);
  return [...(config.ignore ?? ['node_modules', '.git']), ...CLI_EXTRA_IGNORES];
}

/**
 * Walks `sourceDir` the way a functions deploy does and returns
 * `{ scanned, skipped, hits }`: the count of files read, the files too large to
 * read, and the files that hold a private key (paths relative to `sourceDir`).
 */
export async function scanFunctionsUpload(sourceDir, ignoreStrings, maxBytes = MAX_SCAN_BYTES) {
  const { readdirRecursive } = require_('firebase-tools/lib/fsAsync');
  const files = await readdirRecursive({ path: sourceDir, ignoreStrings });
  const hits = [];
  const skipped = [];
  let scanned = 0;
  for (const file of files) {
    const rel = path.relative(sourceDir, file.name).split(path.sep).join('/');
    if (statSync(file.name).size > maxBytes) {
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

  if (hits.length > 0) {
    console.error(`STOP: ${hits.length} file(s) in the functions upload hold a private key. Do not deploy.`);
    for (const rel of hits) console.error(`  functions/${rel}`);
    console.error('Move each file out of the checkout, then run this check again.');
  }
  if (skipped.length > 0) {
    console.error(`STOP: ${skipped.length} file(s) in the functions upload are over ${MAX_SCAN_BYTES} bytes and were NOT read. Do not deploy.`);
    for (const rel of skipped) console.error(`  functions/${rel}`);
    console.error('Remove each file from the upload, or check it by hand and raise MAX_SCAN_BYTES.');
  }
  if (hits.length > 0 || skipped.length > 0) process.exit(1);
  console.log(`OK: ${scanned} file(s) would be uploaded from ${sourceDir}; none holds a private key.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`CHECK FAILED TO RUN, do not deploy: ${err.message}`);
    process.exit(2);
  });
}
