/**
 * Look for secrets and development switches in the built site (`dist/`).
 *
 *   npm run build:static
 *   node scripts/scanBundle.mjs [dir]
 *
 * gitleaks reads the source tree. This reads what visitors actually download,
 * which also holds whatever the build environment put there. It prints the file
 * and the kind of problem, never the value.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const FORBIDDEN = [
    ['private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
    ['Google service account', /["']?private_key_id["']?\s*:\s*["'][0-9a-f]{20,}/],
    ['Stripe secret key', /\b[sr]k_(?:live|test)_[0-9A-Za-z]{10,}/],
    ['Stripe webhook secret', /\bwhsec_[0-9A-Za-z]{16,}/],
    ['Anthropic or OpenAI key', /\bsk-(?:ant|proj|svcacct)-[0-9A-Za-z_-]{16,}/],
    ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
    ['GitHub token', /\b(?:gh[pousr]_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{30,})/],
    ['SendGrid key', /\bSG\.[\w-]{16,}\.[\w-]{16,}/],
    ['Slack token', /\bxox[baprs]-[0-9A-Za-z-]{10,}/],
    // Reading the flag is the Firebase SDK. ASSIGNING it is our dev-only line.
    ['App Check debug token', /FIREBASE_APPCHECK_DEBUG_TOKEN["']?\]?\s*=(?!=)/],
    ['Firebase emulator address', /http:\/\/127\.0\.0\.1:9099/],
];
/** The Firebase web key is public and expected. A second Google key is not. */
const GOOGLE_KEY = /AIza[0-9A-Za-z_-]{35}/g;

/** @param {Record<string, string>} files name -> content */
export function scanFiles(files) {
    const problems = [];
    const googleKeys = new Set();
    for (const [name, text] of Object.entries(files)) {
        if (name.endsWith('.map')) problems.push(`${name}: source map published`);
        for (const [kind, pattern] of FORBIDDEN) if (pattern.test(text)) problems.push(`${name}: ${kind}`);
        for (const [key] of text.matchAll(GOOGLE_KEY)) googleKeys.add(key);
    }
    if (googleKeys.size > 1) problems.push(`${googleKeys.size} different Google API keys (only the Firebase web key belongs here)`);
    return problems;
}

export function readDist(dir) {
    const files = {};
    for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!e.isFile() || !/\.(?:js|mjs|css|html|json|map|txt|md|webmanifest)$|api-catalog$/.test(e.name)) continue;
        const path = join(e.parentPath, e.name);
        files[relative(dir, path)] = readFileSync(path, 'utf8');
    }
    return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const dir = resolve(process.argv[2] ?? 'dist');
    const files = readDist(dir);
    const scripts = Object.keys(files).filter((f) => f.endsWith('.js')).length;
    // A scan of an empty folder must not look like a clean one.
    if (scripts === 0) { console.error(`No JavaScript in ${dir}. Build first.`); process.exit(2); }
    const problems = scanFiles(files);
    for (const p of problems) console.error(`FAIL  ${p}`);
    if (problems.length) process.exit(1);
    console.log(`Bundle scan passed: ${Object.keys(files).length} files, ${scripts} scripts.`);
}
