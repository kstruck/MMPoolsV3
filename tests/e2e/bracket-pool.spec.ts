import { test, expect as baseExpect, type Browser, type Page } from '@playwright/test';
import {
  registerFreshUser, promoteToSuperAdmin, advanceToReview, submitAndExpectPoolCreated,
  readDoc, patchDoc, listDocs, deleteDoc, eventually as eventuallyIn,
} from './helpers';

/**
 * A MARCH MADNESS POOL, FROM THE WIZARD TO THE LAST GAME — in a real browser,
 * against the auth, functions and Firestore emulators.
 *
 * The first test is the whole life of one pool. The commissioner in it is a
 * SUPER ADMIN, because today only a super admin can run a bracket pool to the
 * end. The tests under "known bugs" say why. Each of those is marked
 * `test.fail()`: it states the RIGHT behaviour and is expected to fail. When a
 * fix lands, Playwright reports "expected to fail, but passed", and the fixer
 * must delete that line.
 *
 * Results are written to the tournament document, which is what the ESPN sync
 * does; no test calls ESPN. Expected scores are written out by hand, not
 * worked out with the app's own scoring code.
 */

// The emulator starts a new process for the first call to each cloud function.
// That took 30 seconds on a busy machine, so every wait allows for it.
const COLD_START = 90_000;
const expect = baseExpect.configure({ timeout: COLD_START });
const eventually = <T,>(read: () => Promise<T>, ok: (v: T) => boolean, what: string) => eventuallyIn(read, ok, what, COLD_START);

const RUN_ID = `${Date.now()}`;
const PASSWORD = 'TestPass123!'; // what registerFreshUser signs up with
const DAY = 86_400_000;

// The next tournament: this year's until the end of April, then next year's.
const today = new Date();
const SEASON = today.getMonth() < 4 ? today.getFullYear() : today.getFullYear() + 1;
const TOURNAMENT = `tournaments/mens-${SEASON}`;

// ---------------------------------------------------------------------------
// The bracket. Ids and shape are those of `initializeTournament` in
// functions/src/espnBracket.ts. A team id is its display name.
// ---------------------------------------------------------------------------

const REGIONS = ['East', 'West', 'South', 'Midwest'] as const;
type Region = (typeof REGIONS)[number];
const SEED_PAIRS = [[1, 16], [8, 9], [5, 12], [4, 13], [6, 11], [3, 14], [7, 10], [2, 15]] as const;
const team = (region: Region, seed: number) => `${region} Team ${seed}`;

type Game = {
  id: string; round: number; region: string; homeTeamId: string; awayTeamId: string;
  homeScore: number; awayScore: number; status: string; winnerTeamId: string | null; startTime: string;
};

function newTournament() {
  const games: Record<string, Game> = {};
  const slots: Record<string, { id: string; gameId: string; nextSlotId: string | null }> = {};
  const importedTeams: Record<string, unknown> = {};
  const add = (id: string, round: number, region: string, nextSlotId: string | null, home = '', away = '') => {
    games[id] = {
      id, round, region, homeTeamId: home, awayTeamId: away, homeScore: 0, awayScore: 0,
      status: 'SCHEDULED', winnerTeamId: null, startTime: new Date(Date.now() + 10 * DAY).toISOString(),
    };
    slots[id] = { id, gameId: id, nextSlotId };
  };
  for (const r of REGIONS) {
    SEED_PAIRS.forEach(([high, low], i) => {
      for (const seed of [high, low]) importedTeams[team(r, seed)] = { id: team(r, seed), name: team(r, seed), seed, region: r };
      add(`R1-${r}-${i + 1}`, 1, r, `R2-${r}-${Math.floor(i / 2) + 1}`, team(r, high), team(r, low));
    });
    for (let i = 1; i <= 4; i++) add(`R2-${r}-${i}`, 2, r, `R3-${r}-${Math.ceil(i / 2)}`);
    for (let i = 1; i <= 2; i++) add(`R3-${r}-${i}`, 3, r, `R4-${r}-1`);
    add(`R4-${r}-1`, 4, r, r === 'East' || r === 'West' ? 'R5-FF-1' : 'R5-FF-2');
  }
  add('R5-FF-1', 5, 'Final Four', 'R6-CHAMP-1');
  add('R5-FF-2', 5, 'Final Four', 'R6-CHAMP-1');
  add('R6-CHAMP-1', 6, 'Final Four', null);
  return {
    id: `mens-${SEASON}`, seasonYear: SEASON, gender: 'mens', isFinalized: false, status: 'ACTIVE', madeBy: MADE_BY,
    lockAt: Date.now() + 9 * DAY, games, slots, importedTeams,
  };
}

/** A plain value -> Firestore's REST wire format. */
function wire(v: unknown): Record<string, unknown> {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  return { mapValue: { fields: wireFields(v as Record<string, unknown>) } };
}
const wireFields = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, wire(v)]));

const MADE_BY = 'bracket-pool.spec.ts';

/**
 * Remove this file's tournament. A local run can reuse an emulator that somebody
 * else is using, so a tournament this file did not make is never touched.
 */
async function clearTournament(): Promise<void> {
  const old = await readDoc(TOURNAMENT);
  if (old && old.madeBy !== MADE_BY) throw new Error(`${TOURNAMENT} exists and this test did not make it. Use a clean emulator.`);
  await deleteDoc(TOURNAMENT);
}

const saveTournament = (doc: Record<string, unknown>) => patchDoc(TOURNAMENT, wireFields(doc), Object.keys(doc));

// ---------------------------------------------------------------------------
// Picks, as the order in which a person clicks them.
// ---------------------------------------------------------------------------

type Round = { slot: string; winner: string }[];

/** Every lower seed number wins its region. `nine` = the 9 seed beats the 8 in the East. */
function regionRounds(region: Region, nine: boolean): Round[] {
  const t = (seed: number) => team(region, seed);
  const second = nine && region === 'East' ? 9 : 8;
  return [
    [1, second, 5, 4, 6, 3, 7, 2].map((s, i) => ({ slot: `R1-${region}-${i + 1}`, winner: t(s) })),
    [1, 4, 3, 2].map((s, i) => ({ slot: `R2-${region}-${i + 1}`, winner: t(s) })),
    [1, 2].map((s, i) => ({ slot: `R3-${region}-${i + 1}`, winner: t(s) })),
    [{ slot: `R4-${region}-1`, winner: t(1) }],
  ];
}
const finalRounds = (champion: Region): Round[] => [
  [{ slot: 'R5-FF-1', winner: team('East', 1) }, { slot: 'R5-FF-2', winner: team(champion === 'Midwest' ? 'Midwest' : 'South', 1) }],
  [{ slot: 'R6-CHAMP-1', winner: team(champion, 1) }],
];
const toPicks = (rounds: Round[]) => Object.fromEntries(rounds.flat().map((g) => [g.slot, g.winner]));
const fullBracket = (nine: boolean, champion: Region) =>
  toPicks([...REGIONS.flatMap((r) => regionRounds(r, nine)), ...finalRounds(champion)]);

// What really happens: the 9 beats the 8 in the East, the South 1 seed wins it all, 70 to 64.
const RESULT = fullBracket(true, 'South');
const FINAL_TOTAL = 134;

/**
 * Click one team in the desktop bracket. A team shows once in each round it has
 * reached, and only its newest place has no "picked" mark, so that is the one.
 */
const clickTeam = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^\\d+\\s*${name}$`) })
    .filter({ hasNot: page.locator('span.rounded-full') }).click();

const tapTeam = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^${name}( —|$)`), pressed: false }).click();

async function fillDesktop(page: Page, nine: boolean, champion: Region): Promise<void> {
  for (const r of REGIONS) for (const g of regionRounds(r, nine).flat()) await clickTeam(page, g.winner);
  for (const g of finalRounds(champion).flat()) await clickTeam(page, g.winner);
}

// ---------------------------------------------------------------------------
// People and pages.
// ---------------------------------------------------------------------------

type Entry = {
  name: string; status: string; ownerUid: string; picks: Record<string, string>; paidStatus?: string;
  tieBreakerPrediction?: number; score?: number; rank?: number; maxScore?: number;
  amountWon?: number; isWinner?: boolean;
};

async function readEntries(poolId: string): Promise<Record<string, Entry & { id: string }>> {
  const ids = await listDocs(`pools/${poolId}/entries`);
  const all = await Promise.all(ids.map(async (id) => ({ ...((await readDoc(`pools/${poolId}/entries/${id}`)) as Entry), id })));
  return Object.fromEntries(all.map((e) => [e.name, e]));
}

/** A browser of its own, so each person is really a different device. */
async function newVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.route('**/a.espncdn.com/**', (route) => route.abort());
  return context.newPage();
}

async function becomeSuperAdmin(page: Page, email: string): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await promoteToSuperAdmin(email);
    await page.goto('/');
    await page.reload();
    const seen = await page.getByText('SUPER_ADMIN', { exact: true }).first()
      .waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false);
    if (!seen) continue;
    // The database rules read the role from the sign-in token. The admin page
    // is what puts it there (`useEnsureAdminClaims`), so go there once.
    const newToken = page.waitForResponse(/securetoken.*\/token/, { timeout: COLD_START });
    await page.goto('/super-admin');
    await newToken;
    return;
  }
  throw new Error(`becomeSuperAdmin: the page never showed SUPER_ADMIN for ${email}`);
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first();
const saveDraft = (page: Page) => button(page, 'Save Draft').click();
const submit = (page: Page) => button(page, 'Submit Bracket').click();
const tiebreaker = (page: Page) => page.getByPlaceholder('e.g. 145');

/** Name a new bracket and press Continue. The button has a second label for a player who already has one. */
async function nameBracket(page: Page, poolId: string, name: string, password?: string): Promise<void> {
  await page.goto(`/pool/${poolId}`);
  await button(page, /^(Create Your Bracket|Add Another Entry)$/).click();
  await page.getByPlaceholder('Enter a bracket name...').fill(name);
  if (password) await page.getByPlaceholder('Ask the pool manager').fill(password);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

/** The same, and wait for the editor. A click waits 15 seconds at most, which a cold start can pass. */
async function startBracket(page: Page, poolId: string, name: string, password?: string): Promise<void> {
  await nameBracket(page, poolId, name, password);
  await expect(button(page, 'Save Draft')).toBeVisible();
}

/** Create a pool in the wizard. */
async function createPool(page: Page, name: string, fee?: number): Promise<string> {
  await page.goto('/create/bracket');
  await page.locator('#name').fill(name);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByLabel('Season year').fill(String(SEASON));
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  if (fee) await page.getByRole('spinbutton', { name: /entry fee/i }).fill(String(fee));
  await advanceToReview(page);
  return submitAndExpectPoolCreated(page, /Launch free pool|Start \d+-day trial/i);
}

/** Settings: allow this many brackets each, and maybe set a password. Then publish. */
async function setUpAndPublish(page: Page, poolId: string, password?: string): Promise<void> {
  await page.goto(`/pool/${poolId}?tab=manager`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const limit = page.locator('#bracketpooldashboard-max-per-user-1600');
  await limit.fill('3');
  if (password) {
    const box = page.locator('#bracket-pool-password');
    if (!(await box.isVisible())) await page.getByRole('button', { name: /access/i }).last().click();
    await box.fill(password);
  }
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await eventually(() => readDoc(`pools/${poolId}`),
    (p) => (p?.settings as { maxEntriesPerUser?: number })?.maxEntriesPerUser === 3 && (!password || p?.hasPoolPassword === true),
    'the settings are saved');
  await page.reload();
  await button(page, /Publish Pool/).click();
  await eventually(() => readDoc(`pools/${poolId}`), (p) => p?.status === 'OPEN', 'the pool is published');
}

async function lockPool(page: Page, poolId: string): Promise<void> {
  await page.goto(`/pool/${poolId}?tab=manager`);
  await button(page, 'Lock Pool Now').click();
  await page.getByRole('button', { name: 'Lock pool', exact: true }).click();
  await eventually(() => readDoc(`pools/${poolId}`), (p) => p?.status === 'LOCKED', 'the pool is locked');
}

/** One row of the standings. Its text ends with the points and the most possible. */
const standingsRow = (page: Page, name: string) => page.locator('div.grid.grid-cols-12').filter({ hasText: name });

/** Put real results into every game up to and including this round, then press the admin's score button. */
async function playThrough(admin: Page, round: number, tournament: ReturnType<typeof newTournament>): Promise<void> {
  const feeders = (id: string) => Object.values(tournament.slots).filter((s) => s.nextSlotId === id).map((s) => RESULT[s.id]);
  for (const g of Object.values(tournament.games)) {
    if (g.round > round) continue;
    if (g.round > 1) [g.homeTeamId, g.awayTeamId] = feeders(g.id);
    const homeWon = RESULT[g.id] === g.homeTeamId;
    Object.assign(g, { status: 'FINAL', winnerTeamId: RESULT[g.id], homeScore: homeWon ? 70 : 64, awayScore: homeWon ? 64 : 70 });
  }
  await saveTournament({ games: tournament.games });

  await admin.goto('/super-admin');
  await button(admin, 'Operations').click();
  await admin.locator('div.rounded-xl').filter({ hasText: 'Score Bracket Entries (global)' }).last()
    .getByRole('button', { name: 'Run', exact: true }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.locator('input').fill('RUN');
  await dialog.getByRole('button', { name: 'Run operation' }).click();
}

/** Call a cloud function as this user. For a job that has no button anywhere in the app. */
async function callAs(email: string, name: string, data: unknown): Promise<{ status: number; body: string }> {
  const signIn = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const { idToken } = (await signIn.json()) as { idToken: string };
  const res = await fetch(`http://127.0.0.1:5001/demo-mmp/us-central1/${name}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ data }),
  });
  return { status: res.status, body: await res.text() };
}

/** [points, most possible, rank] for each player, as the server saved them. */
const scoresOf = async (poolId: string) => {
  const e = await readEntries(poolId);
  return Object.fromEntries(['Alice Bracket', 'Bob Bracket', 'Carol Bracket'].map((n) =>
    [n.split(' ')[0], [e[n].score, e[n].maxScore, e[n].rank]]));
};

test.describe('a March Madness pool', () => {
  test.beforeEach(async () => { await clearTournament(); });
  test.afterAll(async () => { await clearTournament(); });

  test('from the wizard to the last game', async ({ browser }) => {
    test.setTimeout(900_000);
    const tournament = newTournament();
    await saveTournament(tournament);

    // ---- The commissioner makes the pool, sets it up, and publishes it.
    const ownerEmail = `e2e-mm-owner-${RUN_ID}@example.com`;
    const owner = await newVisitor(browser);
    await registerFreshUser(owner, ownerEmail);
    await becomeSuperAdmin(owner, ownerEmail);
    const poolId = await createPool(owner, 'Office Madness', 20);
    const draft = await readDoc(`pools/${poolId}`);
    expect(draft).toMatchObject({ type: 'BRACKET', status: 'DRAFT', tournamentId: `mens-${SEASON}` });
    expect(draft?.settings).toMatchObject({ entryFee: 20, scoringSystem: 'CLASSIC' });
    await setUpAndPublish(owner, poolId, 'hoops');
    expect(JSON.stringify(await readDoc(`pools/${poolId}`))).not.toContain('hoops');

    // ---- Alice: the wrong password is refused, the right one lets her in.
    const alice = await newVisitor(browser);
    await registerFreshUser(alice, `e2e-mm-alice-${RUN_ID}@example.com`);
    await nameBracket(alice, poolId, 'Alice Bracket', 'wrong');
    await expect(alice.getByText(/password/i).first()).toBeVisible();
    await expect(button(alice, 'Submit Bracket')).toHaveCount(0);
    expect(await listDocs(`pools/${poolId}/entries`)).toHaveLength(0);
    await startBracket(alice, poolId, 'Alice Bracket', 'hoops');

    // ---- She picks one region and saves a draft. A part bracket cannot be submitted.
    for (const g of regionRounds('East', false).flat()) await clickTeam(alice, g.winner);
    await expect(alice.getByText('15/63 picks').first()).toBeVisible();
    await saveDraft(alice);
    const saved = await eventually(async () => (await readEntries(poolId))['Alice Bracket'],
      (e) => Object.keys(e?.picks ?? {}).length === 15, 'the draft is saved');
    expect(saved).toMatchObject({ status: 'DRAFT', picks: toPicks(regionRounds('East', false)) });
    await submit(alice);
    await expect(alice.getByText('You have made 15 of 63 picks.').last()).toBeVisible();

    // ---- She fills the rest. The tiebreaker is needed too. Then it goes in.
    for (const r of ['West', 'South', 'Midwest'] as const) {
      for (const g of regionRounds(r, false).flat()) await clickTeam(alice, g.winner);
    }
    for (const g of finalRounds('South').flat()) await clickTeam(alice, g.winner);
    await submit(alice);
    await expect(alice.getByText('Please enter a tie-breaker prediction before submitting.').last()).toBeVisible();
    expect((await readEntries(poolId))['Alice Bracket'].status).toBe('DRAFT');
    await tiebreaker(alice).fill('140');
    await submit(alice);
    const aliceIn = await eventually(async () => (await readEntries(poolId))['Alice Bracket'], (e) => e.status === 'SUBMITTED', 'Alice is in');
    expect(aliceIn).toMatchObject({ picks: fullBracket(false, 'South'), tieBreakerPrediction: 140 });

    // ---- Bob does it on a phone, one region at a time. He has the upset right and the champion wrong.
    const bob = await newVisitor(browser);
    await registerFreshUser(bob, `e2e-mm-bob-${RUN_ID}@example.com`);
    await bob.setViewportSize({ width: 390, height: 844 });
    await startBracket(bob, poolId, 'Bob Bracket', 'hoops');
    for (const r of REGIONS) {
      await button(bob, new RegExp(`^${r}\\b`)).click();
      for (const g of regionRounds(r, true).flat()) await tapTeam(bob, g.winner);
    }
    await button(bob, /^Final Four/).click();
    for (const g of finalRounds('Midwest').flat()) await tapTeam(bob, g.winner);
    await tiebreaker(bob).fill('130');
    await submit(bob);
    const bobIn = await eventually(async () => (await readEntries(poolId))['Bob Bracket'], (e) => e.status === 'SUBMITTED', 'Bob is in');
    expect(bobIn.picks).toEqual(fullBracket(true, 'Midwest'));

    // ---- Carol picks the same as Alice, with a closer tiebreaker.
    const carol = await newVisitor(browser);
    await registerFreshUser(carol, `e2e-mm-carol-${RUN_ID}@example.com`);
    await startBracket(carol, poolId, 'Carol Bracket', 'hoops');
    await fillDesktop(carol, false, 'South');
    await tiebreaker(carol).fill('135');
    await submit(carol);
    await eventually(async () => (await readEntries(poolId))['Carol Bracket'], (e) => e.status === 'SUBMITTED', 'Carol is in');

    // ---- Before the lock, no player sees another player's bracket.
    await bob.goto(`/pool/${poolId}?tab=entries`);
    await expect(bob.getByText('Brackets will be visible after pool locks')).toBeVisible();
    await expect(bob.getByText('Alice Bracket')).toHaveCount(0);

    // ---- Alice and Bob pay. Carol does not.
    for (const name of ['Alice Bracket', 'Bob Bracket']) {
      await owner.goto(`/pool/${poolId}?tab=ledger`);
      await owner.getByRole('row').filter({ has: owner.getByText(name, { exact: true }) })
        .getByRole('button', { name: 'Mark Paid', exact: true }).click();
      await eventually(async () => (await readEntries(poolId))[name], (e) => e.paidStatus === 'PAID', `${name} is paid`);
    }

    // ---- Dave has the editor open when the pool locks. His late change is refused.
    const dave = await newVisitor(browser);
    await registerFreshUser(dave, `e2e-mm-dave-${RUN_ID}@example.com`);
    await startBracket(dave, poolId, 'Dave Bracket', 'hoops');
    await lockPool(owner, poolId);
    await clickTeam(dave, team('East', 1));
    await saveDraft(dave);
    await expect(dave.getByText(/locked/i).first()).toBeVisible();
    expect(Object.keys((await readEntries(poolId))['Dave Bracket'].picks ?? {})).toHaveLength(0);

    // ---- After the lock, everyone sees every bracket.
    await bob.goto(`/pool/${poolId}?tab=entries`);
    await expect(bob.getByText('Alice Bracket')).toBeVisible();
    await expect(bob.getByText('Carol Bracket')).toBeVisible();

    // ---- Round 1. 31 of 32 right is 310 points; Bob has the upset too, so 320.
    //      Most possible: Alice lost 10 of 1920. [points, most possible, rank]
    await playThrough(owner, 1, tournament);
    await eventually(() => scoresOf(poolId), (s) => s.Bob[0] === 320, 'round 1 is scored');
    expect(await scoresOf(poolId)).toEqual({ Alice: [310, 1910, 2], Bob: [320, 1920, 1], Carol: [310, 1910, 2] });
    await alice.goto(`/pool/${poolId}?tab=standings`);
    await expect(standingsRow(alice, 'Bob Bracket')).toContainText(/320\s*1920/);
    await expect(standingsRow(alice, 'Alice Bracket')).toContainText(/310\s*1910/);

    // ---- Up to the final. Bob's champion, Midwest 1, is out in round 5, so the
    //      320 points for his last pick are gone too: 320 x 4 + 160 = 1440, and
    //      no more is possible. Alice and Carol: 310 + 320 x 4 = 1590.
    await playThrough(owner, 5, tournament);
    await eventually(() => scoresOf(poolId), (s) => s.Alice[0] === 1590, 'round 5 is scored');
    expect(await scoresOf(poolId)).toEqual({ Alice: [1590, 1910, 1], Bob: [1440, 1440, 3], Carol: [1590, 1910, 1] });

    // ---- The final: 1590 + 320 = 1910. It was 70 to 64, 134 in all. Carol
    //      said 135 and Alice said 140, so Carol is first.
    await playThrough(owner, 6, tournament);
    await eventually(() => scoresOf(poolId), (s) => s.Alice[0] === 1910, 'the last game is scored');
    expect(tournament.games['R6-CHAMP-1'].homeScore + tournament.games['R6-CHAMP-1'].awayScore).toBe(FINAL_TOTAL);
    expect(await scoresOf(poolId)).toEqual({ Alice: [1910, 1910, 2], Bob: [1440, 1440, 3], Carol: [1910, 1910, 1] });
    await carol.goto(`/pool/${poolId}?tab=standings`);
    await expect(carol.getByText('🏆 Champion', { exact: true })).toBeVisible();
    await expect(carol.getByRole('heading', { name: 'Carol Bracket' })).toBeVisible();

    // ---- Prizes. Only paid brackets put money in, and only they can win it:
    //      two paid $20, so Alice gets $40 and Carol, the champion, gets none.
    //      No screen in the app has a button for this job.
    const paidOut = await callAs(ownerEmail, 'finalizeTournamentPayouts', { tournamentId: `mens-${SEASON}` });
    expect(paidOut.status, paidOut.body).toBe(200);
    const end = await readEntries(poolId);
    expect(end['Alice Bracket']).toMatchObject({ amountWon: 40, isWinner: true });
    expect(end['Bob Bracket'].amountWon ?? 0).toBe(0);
    expect(end['Carol Bracket'].amountWon ?? 0).toBe(0);
  });
});

/**
 * A pool with the standard settings, run by an ordinary member.
 *
 * Two of these tests are KNOWN BUGS: they say what SHOULD happen and are
 * expected to fail. `test.fail()` is called just before the last check, never at the top. A
 * failure in the steps before it is then a real failure, so these tests cannot
 * go green because a button was renamed.
 *
 * One pool serves them all. The last test locks it.
 */
test.describe('a bracket pool with the standard settings', () => {
  let owner: Page;
  let alice: Page;
  let poolId: string;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(480_000);
    await clearTournament();
    await saveTournament(newTournament());
    owner = await newVisitor(browser);
    await registerFreshUser(owner, `e2e-mm-bugs-owner-${RUN_ID}@example.com`);
    poolId = await createPool(owner, 'Known Bugs');
    await owner.goto(`/pool/${poolId}?tab=manager`);
    await expect(button(owner, /Publish Pool/)).toBeVisible();
    // Save on the lock box while it shows the tournament's time, and open the page again.
    // That is not a choice of the commissioner, so the draft still follows the tournament.
    await expect(owner.getByText('Synced with tournament lock date')).toBeVisible();
    await owner.getByText('Synced with tournament lock date').locator('xpath=..').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(owner.getByText('Saved!').first()).toBeVisible();
    await owner.reload();
    await expect(owner.getByText('Synced with tournament lock date')).toBeVisible();
    // The tournament's time moves while the page is open. Publish must save the new time.
    const { lockAt } = (await readDoc(TOURNAMENT)) as { lockAt: number };
    await patchDoc(TOURNAMENT, { lockAt: wire(lockAt + 3_600_000) }, ['lockAt']);
    await button(owner, /Publish Pool/).click();
    await eventually(() => readDoc(`pools/${poolId}`), (p) => p?.status === 'OPEN', 'the pool is published');
    alice = await newVisitor(browser);
    await registerFreshUser(alice, `e2e-mm-bugs-alice-${RUN_ID}@example.com`);
  });
  test.afterAll(async () => { await clearTournament(); });

  test('the wizard offers the next tournament, not the last one', async () => {
    await owner.goto('/create/bracket');
    await owner.locator('#name').fill('Season Check');
    await owner.getByRole('button', { name: 'Next', exact: true }).click();
    const year = owner.getByLabel('Season year');
    await expect(year).toBeVisible();
    await expect(year).toHaveValue(String(SEASON));
  });

  test('publishing copies the tournament lock time to the pool', async () => {
    const tournament = await readDoc(TOURNAMENT);
    const pool = await readDoc(`pools/${poolId}`);
    expect(tournament?.lockAt).toBeGreaterThan(Date.now());
    expect(pool?.lockAt).toBe(tournament?.lockAt);
  });

  test('a player can start a bracket in a pool with the standard settings', async () => {
    await alice.goto(`/pool/${poolId}`);
    await expect(alice.getByRole('heading', { name: 'Known Bugs' }).first()).toBeVisible();
    await expect(button(alice, 'Standings')).toBeVisible();
    await expect(button(alice, 'Create Your Bracket')).toBeVisible();
  });

  test('a visitor who is not signed in is asked to sign in first', async ({ browser }) => {
    const visitor = await newVisitor(browser);
    await visitor.goto(`/pool/${poolId}`);
    await button(visitor, 'Sign In to Create Your Bracket').click();
    await expect(visitor.locator('input[type="password"]').first()).toBeVisible();
    await visitor.context().close();
  });

  test('"Favorites" picks the better seed in every round', async () => {
    await startBracket(alice, poolId, 'Favorites Bracket');
    await alice.getByTitle('Fill bracket with top seeds').click();
    await expect(alice.getByText('63/63 picks').first()).toBeVisible();
    await saveDraft(alice);
    const entry = await eventually(async () => (await readEntries(poolId))['Favorites Bracket'],
      (e) => Object.keys(e?.picks ?? {}).length === 63, 'the draft is saved');
    test.fail(true, 'it cannot read the seeds, so it takes the top line: a 5 seed over a 4 seed');
    expect(entry.picks['R2-East-2']).toBe(team('East', 4));
  });

  test('changing an early pick removes the later picks of the team that is now out', async () => {
    await startBracket(alice, poolId, 'Upset Bracket');
    await fillDesktop(alice, false, 'East');
    await clickTeam(alice, team('East', 16)); // East 1 was her champion
    await saveDraft(alice);
    const entry = await eventually(async () => (await readEntries(poolId))['Upset Bracket'],
      (e) => e?.picks?.['R1-East-1'] === team('East', 16), 'the change is saved');
    test.fail(true, 'East 1 is out in round 1 and is still the champion; this bracket can be submitted');
    expect(entry.picks['R6-CHAMP-1']).toBeUndefined();
  });

  test('a player comes back, sees the bracket they made, and changes it', async () => {
    await startBracket(alice, poolId, 'Second Look');
    await fillDesktop(alice, false, 'East');
    await saveDraft(alice);
    await alice.goto(`/pool/${poolId}`);
    const card = alice.getByText('Second Look', { exact: true }).locator('xpath=ancestor::div[.//button][1]');
    await expect(card).toContainText('Draft — 63/63 picks');
    await card.getByRole('button', { name: /Edit Picks/ }).click();
    await expect(alice.getByText('63/63 picks').first()).toBeVisible();
    await clickTeam(alice, team('East', 16));
    await saveDraft(alice);
    await eventually(async () => (await readEntries(poolId))['Second Look'],
      (e) => e?.picks?.['R1-East-1'] === team('East', 16), 'the change is saved');
  });

  test('a commissioner who is not a super admin takes payments, and sees no picks before the lock', async () => {
    await startBracket(alice, poolId, 'Owes Money');
    await fillDesktop(alice, false, 'South');
    await saveDraft(alice);

    await owner.goto(`/pool/${poolId}?tab=ledger`);
    const row = owner.getByRole('row').filter({ hasText: 'Owes Money' });
    await expect(row).toBeVisible();
    await expect(owner.getByText('Unknown User')).toHaveCount(0);
    // Somebody else marks it paid. That does not push to this page: Refresh list gets it.
    const entryPath = `pools/${poolId}/entries/${(await readEntries(poolId))['Owes Money'].id}`;
    await patchDoc(entryPath, { paidStatus: wire('PAID') }, ['paidStatus']);
    await button(owner, 'Refresh list').click();
    await row.getByRole('button', { name: 'Mark Unpaid', exact: true }).click();
    await row.getByRole('button', { name: 'Mark Paid', exact: true }).click();
    await expect(row.getByRole('button', { name: 'Mark Unpaid', exact: true })).toBeVisible(); // no reload
    expect((await readEntries(poolId))['Owes Money'].paidStatus).toBe('PAID');

    // Before the lock there are no standings to export. The empty master bracket still prints.
    await owner.evaluate(() => { window.print = () => {}; });
    await button(owner, 'Export').click();
    await expect(button(owner, /Export Standings/)).toBeDisabled();
    await button(owner, /Print Master Bracket/).click();
    const viewer = owner.getByRole('dialog', { name: 'Entry details' });
    await expect(viewer.getByText(team('East', 1)).first()).toBeVisible();
    await owner.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);

    await button(owner, 'All Entries').click();
    const card = owner.getByText('Owes Money', { exact: true });
    await card.click();
    await expect(owner.getByText('This bracket is hidden until the pool is locked.')).toBeVisible();
    await expect(owner.getByRole('dialog', { name: 'Entry details' })).toHaveCount(0);

    // The page is still open when the pool locks. It must show the bracket without a reload.
    await patchDoc(`pools/${poolId}`, { status: wire('LOCKED') }, ['status']);
    await expect(owner.getByText('Click to view →').first()).toBeVisible();
    await card.click();
    await expect(owner.getByRole('dialog', { name: 'Entry details' })).toBeVisible();
  });
});
