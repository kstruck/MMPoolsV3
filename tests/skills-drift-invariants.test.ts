import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Skills and README drift guards (audit 2026-12-31, finding F26).
 *
 * `AGENTS.md` §2 tells every agent to load a `.claude/skills/mmp-*` skill
 * before it debugs, deploys or plans, so a skill is trusted more than a guess.
 * On 2026-12-31 five skills said `POOLS_OPEN = false` (the code said `true`
 * since 2026-08-25), the deploy skill listed 11 of 25 scheduled jobs and said
 * no job scores NFL weeks, two skills gave an install command `AGENTS.md` §3
 * forbids, and the README said "seven gates" and a lint cap of 971.
 *
 * Each `describe` pins one of the facts that kept drifting, against the code.
 *
 * THE KNOWN_* LISTS ARE A RATCHET, NOT AN ALLOWLIST. They record the drift that
 * was already in the skills when this file was written; that session could not
 * edit `.claude/` (the corrections are written out in
 * `docs/backlog/SKILLS-REFRESH-F26.md`). A NEW stale claim fails the test. So
 * does FIXING a listed one, until its entry is deleted here, so the lists only
 * shrink. When a list is empty, delete it and assert zero.
 */

const ROOT = path.resolve(__dirname, '..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

const SKILLS_DIR = '.claude/skills';
const skillFiles = readdirSync(path.join(ROOT, SKILLS_DIR))
    .filter((d) => d.startsWith('mmp-'))
    .map((d) => `${SKILLS_DIR}/${d}/SKILL.md`)
    .filter((p) => existsSync(path.join(ROOT, p)))
    .sort();

/** file → number of matching lines, for every file with at least one. */
function countPerFile(files: string[], isHit: (line: string) => boolean): Record<string, number> {
    const out: Record<string, number> = {};
    for (const f of files) {
        const n = read(f).split('\n').filter(isHit).length;
        if (n > 0) out[f] = n;
    }
    return out;
}

const RATCHET_HINT =
    'If you fixed a skill, delete its entry from the KNOWN_* list in this test. ' +
    'If you added a line, fix the line instead: it contradicts the code.';

// ---------------------------------------------------------------------------
// POOLS_OPEN
// ---------------------------------------------------------------------------

const seasonTs = read('src/config/season.ts');
const poolsOpenMatch = seasonTs.match(/export const POOLS_OPEN\s*=\s*(true|false)\s*;/);

/** "POOLS_OPEN = false", "`POOLS_OPEN` launch gate is false", "POOLS_OPEN is currently true". */
const POOLS_OPEN_CLAIM = /POOLS_OPEN`?(?:\s+launch\s+gate)?\s*(?:=|\bis\b(?:\s+currently)?)\s*`?(true|false)\b/g;

const KNOWN_STALE_POOLS_OPEN: Record<string, number> = {
    '.claude/skills/mmp-architecture-contract/SKILL.md': 1,
    '.claude/skills/mmp-build-and-env/SKILL.md': 1,
    '.claude/skills/mmp-config-and-flags/SKILL.md': 2,
    '.claude/skills/mmp-debugging-playbook/SKILL.md': 1,
    '.claude/skills/mmp-deploy-and-operate/SKILL.md': 1,
    '.claude/skills/mmp-validation-and-qa/SKILL.md': 1,
};

describe('POOLS_OPEN as the skills state it', () => {
    it('reads the real value from src/config/season.ts', () => {
        expect(poolsOpenMatch, 'season.ts must declare `export const POOLS_OPEN = true|false;`').not.toBeNull();
    });

    it('no skill names a value of POOLS_OPEN other than the code’s (beyond the pinned drift)', () => {
        const actual = poolsOpenMatch![1];
        const stale = countPerFile(skillFiles, (line) =>
            [...line.matchAll(POOLS_OPEN_CLAIM)].some((m) => m[1] !== actual),
        );
        expect(stale, RATCHET_HINT).toEqual(KNOWN_STALE_POOLS_OPEN);
    });

    it('the claim pattern catches the phrasings the skills actually use', () => {
        const hits = (s: string) => [...s.matchAll(POOLS_OPEN_CLAIM)].map((m) => m[1]);
        expect(hits('`POOLS_OPEN = false` (src/config/season.ts:2)')).toEqual(['false']);
        expect(hits('export const POOLS_OPEN = true;')).toEqual(['true']);
        expect(hits('- `POOLS_OPEN` launch gate is false, so')).toEqual(['false']);
        expect(hits('POOLS_OPEN is currently true')).toEqual(['true']);
        expect(hits('`grep -n "POOLS_OPEN" src/config/season.ts`')).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// The functions install command
// ---------------------------------------------------------------------------

/**
 * `AGENTS.md` §3: `npm --prefix functions ci`, never `install`, which rewrites
 * the lockfile and dirties the tree `firebase deploy` packages. Matches the
 * command forms only, so a sentence about a missing install is not a hit.
 */
const FUNCTIONS_INSTALL =
    /npm\s+--prefix\s+functions\s+(?:install|i)\b|npm\s+(?:install|i)\s+--prefix\s+functions\b|cd\s+functions\s*(?:&&|;)\s*npm\s+(?:install|i)\b/;

const KNOWN_FUNCTIONS_INSTALL: Record<string, number> = {
    '.claude/skills/mmp-build-and-env/SKILL.md': 4,
    '.claude/skills/mmp-diagnostics-and-tooling/SKILL.md': 2,
    '.claude/skills/mmp-product-frontier/SKILL.md': 1,
};

describe('the functions install command', () => {
    it('AGENTS.md still forbids `install` for functions/ (else this guard is moot)', () => {
        expect(read('AGENTS.md')).toMatch(/npm --prefix functions ci/);
    });

    it('the README never tells anyone to install functions/ with `install`', () => {
        const hits = read('README.md').split('\n').filter((l) => FUNCTIONS_INSTALL.test(l));
        expect(hits).toEqual([]);
    });

    it('no skill does either (beyond the pinned drift)', () => {
        expect(countPerFile(skillFiles, (l) => FUNCTIONS_INSTALL.test(l)), RATCHET_HINT).toEqual(
            KNOWN_FUNCTIONS_INSTALL,
        );
    });

    it('the pattern catches the command and not prose about it', () => {
        expect(FUNCTIONS_INSTALL.test('npm --prefix functions install   # once')).toBe(true);
        expect(FUNCTIONS_INSTALL.test('npm install --prefix functions')).toBe(true);
        expect(FUNCTIONS_INSTALL.test('cd functions && npm install')).toBe(true);
        expect(FUNCTIONS_INSTALL.test('npm --prefix functions ci')).toBe(false);
        expect(FUNCTIONS_INSTALL.test('(a) no functions install produced TS2307')).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// README: lint cap and gate count
// ---------------------------------------------------------------------------

const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
const readme = read('README.md');

describe('README lint cap', () => {
    it('every cap the README quotes is the one package.json enforces', () => {
        const enforced = pkg.scripts['lint:ratchet']?.match(/--max-warnings\s+(\d+)/);
        expect(enforced, 'lint:ratchet must pin --max-warnings').not.toBeNull();
        const quoted = [
            ...readme.matchAll(/--max-warnings\s+(\d+)|capped at (\d+) warnings|lint cap is\s+`?(?:--max-warnings\s+)?(\d+)/g),
        ].map((m) => Number(m[1] ?? m[2] ?? m[3]));
        expect(quoted.length, 'README should state the lint cap').toBeGreaterThan(0);
        for (const n of quoted) expect(n).toBe(Number(enforced![1]));
    });
});

const NUMBER_WORDS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE'];

describe('README gate count', () => {
    /** The gate list is the first code block under `## 2e.` in docs/agent/gates.md. */
    function gateCommands(): string[] {
        const gates = read('docs/agent/gates.md');
        const section = gates.slice(gates.search(/^## 2e\./m));
        const block = section.match(/```[a-z]*\n([\s\S]*?)```/);
        expect(block, 'docs/agent/gates.md §2e must open with the gate list in a code block').not.toBeNull();
        return block![1].split('\n').filter((l) => l.trim().length > 0);
    }

    it('says how many gates there are, in the same number as docs/agent/gates.md', () => {
        const n = gateCommands().length;
        const word = NUMBER_WORDS[n];
        expect(word).toBeDefined();
        const claims = [...readme.matchAll(/one of (\w+) gates/gi)].map((m) => m[1].toUpperCase());
        expect(claims.length, 'README should say "one of N gates"').toBeGreaterThan(0);
        for (const c of claims) expect(c).toBe(word);
    });

    it('lists every gate command docs/agent/gates.md lists', () => {
        for (const line of gateCommands()) {
            const command = line.replace(/#.*$/, '').trim().replace(/\s+/g, ' ');
            const flat = readme.replace(/[ \t]+/g, ' ');
            expect(flat, `README is missing the gate \`${command}\``).toContain(command);
        }
    });
});

// ---------------------------------------------------------------------------
// The scheduled-jobs table in mmp-deploy-and-operate
// ---------------------------------------------------------------------------

function walkTs(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(path.join(ROOT, dir))) {
        const rel = `${dir}/${name}`;
        if (name === '__tests__' || name === 'node_modules' || name === 'shared') continue;
        if (statSync(path.join(ROOT, rel)).isDirectory()) out.push(...walkTs(rel));
        else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(rel);
    }
    return out;
}

const scheduledDefined = new Set(
    walkTs('functions/src').flatMap((f) =>
        [...read(f).matchAll(/export const (\w+)\s*=\s*(?:functions\.scheduler\.)?onSchedule\s*\(/g)].map((m) => m[1]),
    ),
);

const indexExports = new Set(
    [...read('functions/src/index.ts').matchAll(/export\s*\{([^}]*)\}\s*from/g)].flatMap((m) =>
        m[1]
            .replace(/\/\/.*$/gm, '')
            .split(',')
            .map((s) => s.trim().split(/\s+as\s+/).pop()!.trim())
            .filter(Boolean),
    ),
);

const scheduledExported = [...scheduledDefined].filter((n) => indexExports.has(n)).sort();

const DEPLOY_SKILL = '.claude/skills/mmp-deploy-and-operate/SKILL.md';

function jobsTableNames(): string[] {
    const body = read(DEPLOY_SKILL);
    const start = body.search(/^## 3\. Scheduled jobs inventory/m);
    expect(start, `${DEPLOY_SKILL} must keep its "## 3. Scheduled jobs inventory" section`).toBeGreaterThan(-1);
    const rest = body.slice(start + 1);
    const end = rest.search(/^## /m);
    const section = end === -1 ? rest : rest.slice(0, end);
    return [...section.matchAll(/^\|\s*`(\w+)`\s*\|/gm)].map((m) => m[1]);
}

/** Exported scheduled jobs the 2026-07-06 table never listed. */
const KNOWN_MISSING_FROM_JOBS_TABLE = [
    'authBackupJob',
    'consensusRefreshJob',
    'gradeExpertProfilesJob',
    'monetizationAlerts',
    'nflAutoScoreJob',
    'nflDeepScoreSweepJob',
    'nflFinalizeSweepJob',
    'nflLockWatchJob',
    'recomputeGlobalStatsDaily',
    'releaseStaleCouponReservations',
    'siteAveragesJob',
    'syncExpertPicksJob',
    'syncWinProbabilityJob',
    'webhookDurabilitySweep',
];

describe('the scheduled-jobs table in mmp-deploy-and-operate', () => {
    it('finds the scheduled jobs at all (a parser that finds none proves nothing)', () => {
        expect(scheduledExported.length).toBeGreaterThanOrEqual(20);
        expect(scheduledExported).toContain('autoLockPools');
        expect(scheduledExported).toContain('nflAutoScoreJob');
    });

    it('every scheduled function exported from functions/src/index.ts is in the table (beyond the pinned drift)', () => {
        const listed = new Set(jobsTableNames());
        const missing = scheduledExported.filter((n) => !listed.has(n));
        expect(missing, RATCHET_HINT).toEqual(KNOWN_MISSING_FROM_JOBS_TABLE);
    });

    it('the table lists no job that is not a deployed scheduled function', () => {
        const extra = jobsTableNames().filter((n) => !scheduledExported.includes(n));
        expect(extra).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// Claims that a deployed scheduled job does not exist
// ---------------------------------------------------------------------------

/**
 * "`lockNFLSpreadsJob` is written but not exported", "There is NO automated
 * weekly NFL scoring": both were true on 2026-07-06 and false by 2026-08.
 * Counted only while the job they deny is exported.
 */
const NOT_EXPORTED_CLAIM = /`(\w+)`[^\n]{0,120}?\bnot\s+exported\b/gi;
const NO_NFL_SCORER_CLAIM = /\bno\s+(?:automated|scheduled)\s+(?:weekly\s+)?NFL\s+scor/i;

const KNOWN_DENIED_JOBS: Record<string, number> = {
    '.claude/skills/mmp-architecture-contract/SKILL.md': 2,
    '.claude/skills/mmp-debugging-playbook/SKILL.md': 1,
    '.claude/skills/mmp-deploy-and-operate/SKILL.md': 3,
    '.claude/skills/mmp-diagnostics-and-tooling/SKILL.md': 1,
    '.claude/skills/mmp-pools-domain-reference/SKILL.md': 1,
};

describe('skills that deny a deployed scheduled job', () => {
    it('no skill says an exported scheduled job is unexported, or that nothing scores NFL weeks (beyond the pinned drift)', () => {
        const exported = new Set(scheduledExported);
        const nflScorerDeployed = exported.has('nflAutoScoreJob');
        const denied = countPerFile(skillFiles, (line) =>
            [...line.matchAll(NOT_EXPORTED_CLAIM)].some((m) => exported.has(m[1])) ||
            (nflScorerDeployed && NO_NFL_SCORER_CLAIM.test(line)),
        );
        expect(denied, RATCHET_HINT).toEqual(KNOWN_DENIED_JOBS);
    });
});
