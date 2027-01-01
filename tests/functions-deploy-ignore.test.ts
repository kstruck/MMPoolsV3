import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

/**
 * A service-account key under `functions/` must never reach a functions deploy.
 *
 * `.gitignore` keeps `*service-account*.json` out of git. It does nothing for a
 * deploy: `firebase-tools` builds the functions source archive from the `ignore`
 * list in `firebase.json` and never reads `.gitignore`
 * (`lib/deploy/functions/prepareFunctionsUpload.js`, which calls
 * `fsAsync.readdirRecursive` without `supportGitIgnore`). Three ops scripts still
 * look for a key at `functions/service-account.json`, so one can be on the disk
 * at deploy time (audit finding F37, 2026-12-31).
 *
 * This test runs the REAL `firebase-tools` file walk, with the REAL `ignore`
 * list from `firebase.json`, over a throw-away folder. A test that only read
 * the JSON would pass on a pattern that the CLI does not match.
 */

const root = resolve(__dirname, '..');
const require_ = createRequire(import.meta.url);

type WalkedFile = { name: string };
type ReaddirRecursive = (opts: { path: string; ignoreStrings: string[] }) => Promise<WalkedFile[]>;

const firebaseJson = JSON.parse(readFileSync(resolve(root, 'firebase.json'), 'utf8')) as {
  functions: Array<{ source: string; ignore?: string[] }>;
};
const functionsConfig = firebaseJson.functions.find((f) => f.source === 'functions');

/** The same list `prepareFunctionsUpload.js` builds: config.ignore + its own two log patterns. */
const deployIgnore = (): string[] => [
  ...(functionsConfig?.ignore ?? ['node_modules', '.git']),
  'firebase-debug.log',
  'firebase-debug.*.log',
];

let dir: string;

const put = (rel: string, body = '{}') => {
  const full = join(dir, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, body);
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mmp-deploy-ignore-'));
  // Files a deploy must upload.
  put('package.json');
  put('lib/index.js', '// code');
  put('lib/deep/account-service.js', '// code, not a key');
  // Key files, at the depths and under the names the repo's scripts and docs use.
  put('service-account.json');
  put('scripts/service-account.json');
  put('lib/deep/service-account.json');
  put('gridiron-service-account-prod.json');
  put('my-service-account.json');
  // Already ignored before this change; here to prove the list still works.
  put('node_modules/x/index.js', '// dep');
  put('firebase-debug.log', 'log');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const walk = async (): Promise<string[]> => {
  const { readdirRecursive } = require_('firebase-tools/lib/fsAsync') as {
    readdirRecursive: ReaddirRecursive;
  };
  const files = await readdirRecursive({ path: dir, ignoreStrings: deployIgnore() });
  return files.map((f) => relative(dir, f.name).split(sep).join('/')).sort();
};

describe('functions deploy upload: key files stay out', () => {
  it('firebase.json has a functions entry with an ignore list', () => {
    expect(functionsConfig).toBeDefined();
    expect(Array.isArray(functionsConfig?.ignore)).toBe(true);
  });

  it('the ignore list names the service-account key pattern', () => {
    expect(functionsConfig?.ignore).toContain('*service-account*.json');
  });

  it('the ignore list keeps the entries it had', () => {
    for (const entry of ['node_modules', '.git', 'firebase-debug.log', 'firebase-debug.*.log', '__tests__']) {
      expect(functionsConfig?.ignore).toContain(entry);
    }
  });

  it('the real firebase-tools walk uploads no service-account key, at any depth', async () => {
    const uploaded = await walk();
    const keys = uploaded.filter((f) => /service-account[^/]*\.json$/.test(f));
    expect(keys).toEqual([]);
  });

  it('the walk still uploads the code, and a file that only looks like a key name', async () => {
    const uploaded = await walk();
    expect(uploaded).toEqual(['lib/deep/account-service.js', 'lib/index.js', 'package.json']);
  });

  it('the ignore list the script builds is the one this test uses', async () => {
    const { deployIgnoreList } = await import('../scripts/checkFunctionsUpload.mjs');
    expect(deployIgnoreList(firebaseJson)).toEqual(deployIgnore());
  });

  it('without the entry the same walk DOES upload the keys (the test can fail)', async () => {
    const { readdirRecursive } = require_('firebase-tools/lib/fsAsync') as {
      readdirRecursive: ReaddirRecursive;
    };
    const without = deployIgnore().filter((g) => g !== '*service-account*.json');
    const files = await readdirRecursive({ path: dir, ignoreStrings: without });
    const names = files.map((f) => relative(dir, f.name).split(sep).join('/'));
    expect(names).toContain('service-account.json');
    expect(names).toContain('lib/deep/service-account.json');
  });
});

/**
 * The CONTENT rule. `firebase.json` ignores a key by NAME, so a key saved under
 * another name is still uploaded. `scripts/checkFunctionsUpload.mjs` reads every
 * file in the upload set; `AGENTS.md` §3 runs it before a functions deploy.
 */
describe('checkFunctionsUpload: a private key under any file name', () => {
  // Built from parts so that this test file holds no key marker of its own.
  const PEM = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');
  const FIELD = '"private' + '_key": "x"';

  let scanDir: string;
  const write = (rel: string, body: string) => {
    const full = join(scanDir, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, body);
  };
  const scan = async () => {
    const { scanFunctionsUpload } = await import('../scripts/checkFunctionsUpload.mjs');
    return scanFunctionsUpload(scanDir, deployIgnore());
  };

  beforeAll(() => {
    scanDir = mkdtempSync(join(tmpdir(), 'mmp-upload-scan-'));
    write('package.json', '{}');
    write('lib/index.js', '// code that mentions a private key in words only');
    // Keys under names the firebase.json pattern does NOT match.
    write('credentials.json', `{ "type": "service_account", ${FIELD} }`);
    write('scripts/admin.key', `${PEM}\nabc\n`);
    write('lib/deep/notes.txt', `${['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ')}\nabc\n`);
    // Keys the deploy does not upload: the scan must not report them.
    write('service-account.json', `{ ${FIELD} }`);
    write('node_modules/x/key.json', `{ ${FIELD} }`);
  });

  afterAll(() => {
    rmSync(scanDir, { recursive: true, force: true });
  });

  it('reports each uploaded file that holds a key, whatever its name', async () => {
    const { hits } = await scan();
    expect(hits).toEqual(['credentials.json', 'lib/deep/notes.txt', 'scripts/admin.key']);
  });

  it('does not report a key that the deploy ignores', async () => {
    const { hits } = await scan();
    expect(hits).not.toContain('service-account.json');
    expect(hits.some((h) => h.startsWith('node_modules/'))).toBe(false);
  });

  it('reads every uploaded file and skips none of this size', async () => {
    const { scanned, skipped } = await scan();
    expect(scanned).toBe(5);
    expect(skipped).toEqual([]);
  });

  it('holdsPrivateKey: the two markers, and plain words are not a hit', async () => {
    const { holdsPrivateKey } = await import('../scripts/checkFunctionsUpload.mjs');
    expect(holdsPrivateKey(PEM)).toBe(true);
    expect(holdsPrivateKey(`{${FIELD}}`)).toBe(true);
    expect(holdsPrivateKey('the private key lives outside the repo')).toBe(false);
    expect(holdsPrivateKey('const private_key = process.env.KEY')).toBe(false);
  });

  it('the real functions/ folder of this checkout holds no key in its upload set', async () => {
    const { scanFunctionsUpload } = await import('../scripts/checkFunctionsUpload.mjs');
    const { hits } = await scanFunctionsUpload(resolve(root, 'functions'), deployIgnore());
    expect(hits).toEqual([]);
  });

  it('AGENTS.md §3 runs the script before a deploy', () => {
    const agents = readFileSync(resolve(root, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('scripts\\checkFunctionsUpload.mjs');
  });
});
