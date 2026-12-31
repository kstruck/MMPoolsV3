import { test, expect, type Browser, type Page } from '@playwright/test';
import { FIRST_PLAYOFF_KICKOFF_MS } from '../../src/config/playoffSchedule';
import { registerFreshUser, promoteToSuperAdmin, setUserRole, readDoc, listDocs, deleteDoc, eventually } from './helpers';

/**
 * A PLAYOFF CHALLENGE POOL, FROM THE WIZARD TO THE SUPER BOWL — in a real
 * browser, against the auth, functions and Firestore emulators.
 *
 * WHY THIS EXISTS. The emulator suite proves the server's rules one at a time
 * (`playoffChallenge.emulator.test.ts`). Nothing clicked through the pool the
 * way a commissioner and two players do. This walks the real order of a
 * season: the pool is sold BEFORE the NFL field is known, the field arrives
 * later from Super Admin, players rank, picks stay private, the commissioner
 * locks, and the results score the pool.
 *
 * Every step asserts what was WRITTEN, not only what the page showed. The
 * expected scores are written out by hand, not worked out with the app's own
 * scoring code.
 */

const RUN_ID = `${Date.now()}`;

// Seeds 1 to 7 in each conference. The form lists AFC then NFC, by seed, so
// an untouched ranking gives BUF 14, KC 13 ... LAC 8, DET 7, PHI 6 ... GB 1.
const FIELD = {
  AFC: [['BUF', 'Bills'], ['KC', 'Chiefs'], ['BAL', 'Ravens'], ['HOU', 'Texans'], ['PIT', 'Steelers'], ['DEN', 'Broncos'], ['LAC', 'Chargers']],
  NFC: [['DET', 'Lions'], ['PHI', 'Eagles'], ['TB', 'Buccaneers'], ['LAR', 'Rams'], ['MIN', 'Vikings'], ['WSH', 'Commanders'], ['GB', 'Packers']],
} as const;

type Entry = {
  userId: string; entryName?: string; paid?: boolean; totalScore: number;
  rankings?: Record<string, number>; tiebreaker?: number;
};
type Pool = Record<string, unknown> & {
  entries: Record<string, Entry>;
  teams: Array<{ id: string; seed: number; eliminated?: boolean }>;
};
const readPool = async (poolId: string): Promise<Pool> => (await readDoc(`pools/${poolId}`)) as Pool;

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A browser of its own, so each person is really a different device. Team logos are answered locally. */
async function newVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.route('**/a.espncdn.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: ONE_PIXEL_PNG }));
  return context.newPage();
}

/** Make this signed-in user a super admin, and reload until the page knows it. */
async function becomeSuperAdmin(page: Page, email: string): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await promoteToSuperAdmin(email);
    await page.goto('/');
    await page.reload();
    const seen = await page.getByText('SUPER_ADMIN', { exact: true }).first()
      .waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false);
    if (seen) return;
  }
  throw new Error(`becomeSuperAdmin: the page never showed SUPER_ADMIN for ${email}`);
}

const next = (page: Page) => page.getByRole('button', { name: 'Next', exact: true }).click();
const tab = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();

/** Save Picks -> tick the disclaimer -> Confirm & Save. */
async function savePicks(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Save Picks' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Confirm & Save' })).toBeDisabled();
  await dialog.locator('input[type="checkbox"]').check({ force: true });
  await dialog.getByRole('button', { name: 'Confirm & Save' }).click();
  await expect(page.getByRole('heading', { name: 'Your Entries' })).toBeVisible({ timeout: 20_000 });
}

/** The super admin opens the results screen, marks these winners, and saves. */
async function enterWinners(admin: Page, round: string, names: string[]): Promise<void> {
  await admin.getByRole('button', { name: /Manage Results/ }).click();
  const dialog = admin.getByRole('dialog', { name: 'Manage global playoff results' });
  const section = dialog.locator('div.space-y-4').filter({ has: admin.getByRole('heading', { name: `${round} Winners` }) });
  for (const name of names) await section.getByRole('button', { name, exact: true }).click();
  await dialog.getByRole('button', { name: 'Update All Pools' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

/** Both documents belong to the whole season, so a stored one changes every other pool on this emulator. */
async function clearSeason(): Promise<void> {
  await deleteDoc('system/playoff_results');
  await deleteDoc('config/playoffs');
}

test.describe('a playoff pool, from the wizard to the Super Bowl', () => {
  test.beforeAll(clearSeason);
  test.afterAll(clearSeason);

  test('create before the field is known → field arrives → rank → private → pay → lock → score', async ({ browser }) => {
    test.setTimeout(360_000);

    // ---- The commissioner. Creation is closed to members until
    //      PLAYOFF_CREATION_OPEN is true, so they create as a super admin and
    //      are then put back to a plain member: every commissioner step below
    //      is done with the rights a real commissioner has.
    const ownerEmail = `e2e-po-owner-${RUN_ID}@example.com`;
    const owner = await newVisitor(browser);
    await registerFreshUser(owner, ownerEmail);
    await becomeSuperAdmin(owner, ownerEmail);
    await owner.goto('/create/playoff');
    await owner.locator('#name').fill('Road to the Super Bowl');
    await next(owner);

    // Until the first Wild Card kickoff the wizard starts the lock time there
    // and refuses a later one. After it (an hour early here, so the test
    // cannot run into it) any future time is taken.
    const beforeKickoff = Date.now() < FIRST_PLAYOFF_KICKOFF_MS - 3600 * 1000;
    const lock = new Date(beforeKickoff ? FIRST_PLAYOFF_KICKOFF_MS : Date.now() + 7 * 24 * 3600 * 1000);
    lock.setSeconds(0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    const typed = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (beforeKickoff) {
      await expect(owner.locator('#lockDate')).toHaveValue(typed(lock));
      await owner.locator('#lockDate').fill(typed(new Date(lock.getTime() + 60_000)));
      await next(owner);
      await expect(owner.getByText('Picks must lock by the first Wild Card kickoff')).toBeVisible();
    }
    await owner.locator('#lockDate').fill(typed(lock));
    await next(owner);
    await owner.locator('[id="settings.entryFee"]').fill('20');
    for (let i = 0; i < 4; i++) {
      if (await owner.getByRole('spinbutton', { name: /Expected number of players/i }).isVisible().catch(() => false)) break;
      await next(owner);
    }
    await owner.getByRole('spinbutton', { name: /Expected number of players/i }).fill('10');
    await owner.locator('label', { hasText: /Terms of Service/i }).locator('input[type="checkbox"]').check();
    await owner.getByRole('button', { name: 'Launch free pool', exact: true }).click();
    await owner.waitForURL(/\/pool\/[a-zA-Z0-9]+/, { timeout: 30_000 });
    const poolId = owner.url().match(/\/pool\/([a-zA-Z0-9]+)/)![1];

    let pool = await readPool(poolId);
    expect(pool.type).toBe('NFL_PLAYOFFS');
    expect(pool.teams).toEqual([]);
    expect(pool.lockDate).toBe(lock.getTime());
    expect((pool.settings as { entryFee: number }).entryFee).toBe(20);
    expect((pool.settings as { scoring: { roundMultipliers: unknown } }).scoring.roundMultipliers)
      .toEqual({ WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 });
    expect(pool.picksRevealed).toBe(false);

    await setUserRole(ownerEmail, 'MEMBER');
    await owner.goto(`/pool/${poolId}`);
    await owner.reload();

    // ---- A pool sold before the field is known says so, and offers no form.
    await expect(owner.getByText('Picks open when the playoff field is set')).toBeVisible({ timeout: 20_000 });
    await expect(owner.getByRole('button', { name: 'Save Picks' })).toHaveCount(0);

    // ---- The super admin enters the 14 teams. They reach the pool that
    //      already exists; nobody touches the pool.
    const adminEmail = `e2e-po-admin-${RUN_ID}@example.com`;
    const admin = await newVisitor(browser);
    await registerFreshUser(admin, adminEmail);
    await becomeSuperAdmin(admin, adminEmail);
    await admin.goto('/super-admin');
    await expect(admin.getByRole('heading', { name: /Super Admin Dashboard/i })).toBeVisible({ timeout: 30_000 });
    await openPlayoffsTab(admin);
    const cards = admin.locator('div.p-4.rounded-xl');
    for (const conference of ['AFC', 'NFC'] as const) {
      const column = admin.locator('div.space-y-6').filter({ has: admin.getByRole('heading', { name: `${conference} CONFERENCE` }) }).last();
      for (const [index, [abbr]] of FIELD[conference].entries()) {
        await column.getByRole('button', { name: 'ADD TEAM' }).click();
        // The new card is the one with no logo yet.
        await cards.filter({ hasNot: admin.locator('img') }).locator('select').selectOption(abbr);
        await cards.filter({ has: admin.locator(`img[alt="${abbr}"]`) }).locator('input[type="number"]').fill(String(index + 1));
      }
    }
    await admin.getByRole('button', { name: 'Save Global Config' }).click();
    pool = await eventually(() => readPool(poolId), (p) => p.teams.length === 14, 'the 14 teams to reach the pool', 30_000);
    for (const conference of ['AFC', 'NFC'] as const) {
      for (const [index, [abbr]] of FIELD[conference].entries()) {
        expect(pool.teams.find((t) => t.id === abbr)).toMatchObject({ conference, seed: index + 1 });
      }
    }

    // ---- A visitor with no account is asked to sign in.
    const guest = await newVisitor(browser);
    await guest.goto(`/pool/${poolId}`);
    await expect(guest.getByText('Login Required')).toBeVisible({ timeout: 20_000 });

    // ---- Player A puts the Lions on top. No tiebreaker, no save.
    const alice = await newVisitor(browser);
    await registerFreshUser(alice, `e2e-po-alice-${RUN_ID}@example.com`);
    await alice.goto(`/pool/${poolId}`);
    await alice.getByLabel('Entry Name').fill('Alice Entry');
    const lions = alice.locator('div[draggable="true"]').filter({ hasText: 'Lions' });
    await expect(lions.locator('select')).toHaveValue('7');
    await lions.locator('select').selectOption('14');
    await expect(lions.locator('select')).toHaveValue('14');
    await alice.getByRole('button', { name: 'Save Picks' }).click();
    await expect(alice.getByText(/enter a valid tiebreaker/i)).toBeVisible();
    await alice.locator('input[placeholder="e.g. 45"]').fill('45');
    await savePicks(alice);

    // ---- Player B, on a phone, keeps the starting order.
    const bob = await newVisitor(browser);
    await registerFreshUser(bob, `e2e-po-bob-${RUN_ID}@example.com`);
    await bob.setViewportSize({ width: 390, height: 844 });
    await bob.goto(`/pool/${poolId}`);
    await bob.getByLabel('Entry Name').fill('Bob Entry');
    await bob.locator('input[placeholder="e.g. 45"]').fill('51');
    await savePicks(bob);

    // ---- Player C makes the same picks as Bob with another tiebreaker, so the
    //      two finish level and only the Super Bowl total can part them.
    const carol = await newVisitor(browser);
    await registerFreshUser(carol, `e2e-po-carol-${RUN_ID}@example.com`);
    await carol.goto(`/pool/${poolId}`);
    await carol.getByLabel('Entry Name').fill('Carol Entry');
    await carol.locator('input[placeholder="e.g. 45"]').fill('40');
    await savePicks(carol);

    // ---- What was written: names on the public pool document, NO picks.
    pool = await eventually(() => readPool(poolId), (p) => Object.keys(p.entries).length === 3, 'all three entries');
    const idOf = (name: string) => Object.entries(pool.entries).find(([, e]) => e.entryName === name)![0];
    const aliceId = idOf('Alice Entry');
    const bobId = idOf('Bob Entry');
    const carolId = idOf('Carol Entry');
    for (const entry of Object.values(pool.entries)) {
      expect(entry.rankings).toBeUndefined();
      expect(entry.tiebreaker).toBeUndefined();
    }
    const alicePicks = {
      DET: 14, BUF: 13, KC: 12, BAL: 11, HOU: 10, PIT: 9, DEN: 8, LAC: 7,
      PHI: 6, TB: 5, LAR: 4, MIN: 3, WSH: 2, GB: 1,
    };
    const bobPicks = {
      BUF: 14, KC: 13, BAL: 12, HOU: 11, PIT: 10, DEN: 9, LAC: 8,
      DET: 7, PHI: 6, TB: 5, LAR: 4, MIN: 3, WSH: 2, GB: 1,
    };
    expect(await readDoc(`pools/${poolId}/playoffPicks/${aliceId}`)).toMatchObject({ rankings: alicePicks, tiebreaker: 45 });
    expect(await readDoc(`pools/${poolId}/playoffPicks/${bobId}`)).toMatchObject({ rankings: bobPicks, tiebreaker: 51 });
    expect(await listDocs(`pools/${poolId}/playoffPicks`)).toHaveLength(3);

    // ---- An edit opens on the saved order, and replaces the entry.
    await alice.reload();
    await alice.getByTitle('Edit Entry').click();
    await expect(lions.locator('select')).toHaveValue('14');
    await expect(alice.locator('input[placeholder="e.g. 45"]')).toHaveValue('45');
    await alice.locator('input[placeholder="e.g. 45"]').fill('47');
    await savePicks(alice);
    expect(await readDoc(`pools/${poolId}/playoffPicks/${aliceId}`)).toMatchObject({ rankings: alicePicks, tiebreaker: 47 });
    expect(Object.keys((await readPool(poolId)).entries)).toHaveLength(3);

    // ---- Before the lock nobody can open another player's picks: not a
    //      player, not the commissioner.
    for (const page of [bob, owner]) {
      await page.goto(`/pool/${poolId}?tab=leaderboard`);
      await expect(page.getByRole('row').filter({ hasText: 'Alice Entry' })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTitle('View Picks')).toHaveCount(0);
    }

    // ---- The commissioner, a plain member, marks Alice paid.
    await owner.getByRole('row').filter({ hasText: 'Alice Entry' }).getByTitle('Mark Paid').click();
    await owner.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    pool = await eventually(() => readPool(poolId), (p) => p.entries[aliceId].paid === true, 'Alice to be paid');
    expect(pool.entries[bobId].paid ?? false).toBe(false);

    // ---- Lock. It asks first, and the lock is what shows the picks.
    await tab(owner, /^Commissioner$/);
    await owner.getByRole('button', { name: 'Lock Pool' }).click();
    expect((await readPool(poolId)).isLocked ?? false).toBe(false);
    await owner.getByRole('dialog').getByRole('button', { name: 'Lock Pool' }).click();
    pool = await eventually(() => readPool(poolId), (p) => p.isLocked === true && p.picksRevealed === true, 'the lock and the reveal', 30_000);
    expect(pool.entries[aliceId]).toMatchObject({ rankings: alicePicks, tiebreaker: 47, paid: true });
    expect(pool.entries[bobId]).toMatchObject({ rankings: bobPicks, tiebreaker: 51 });
    await expect(owner.getByRole('button', { name: 'Unlock Pool' })).toBeDisabled({ timeout: 20_000 });

    // ---- Bob can no longer edit, and can now see what Alice picked.
    await bob.goto(`/pool/${poolId}`);
    await expect(bob.getByRole('heading', { name: 'Your Entries' })).toBeVisible({ timeout: 20_000 });
    await expect(bob.getByTitle('Edit Entry')).toHaveCount(0);
    await expect(bob.getByRole('button', { name: 'Add Entry' })).toHaveCount(0);
    await tab(bob, /Leaderboard/);
    await bob.getByRole('row').filter({ hasText: 'Alice Entry' }).getByTitle('View Picks').click();
    const picksDialog = bob.getByRole('dialog', { name: 'Player picks' });
    await expect(picksDialog).toContainText('Tiebreaker Prediction: 47');
    await expect(picksDialog.locator('.space-y-4 > div').first()).toContainText('Lions');
    await picksDialog.getByRole('button', { name: 'Close' }).click();

    // ---- Wild Card, x1. Alice 12+11+10+6+5+4 = 48. Bob 13+12+11+6+5+4 = 51.
    await enterWinners(admin, 'Wild Card', ['Chiefs', 'Ravens', 'Texans', 'Eagles', 'Buccaneers', 'Rams']);
    await expectScores(poolId, { [aliceId]: 48, [bobId]: 51, [carolId]: 51 });
    await expect(bob.locator('tbody tr').last()).toContainText('Alice Entry', { timeout: 20_000 });
    await expect(bob.locator('tbody tr').last().locator('td').last()).toHaveText('48');
    pool = await readPool(poolId);
    // The six Wild Card losers are out. The two top seeds did not play.
    expect(pool.teams.filter((t) => t.eliminated).map((t) => t.id).sort())
      .toEqual(['DEN', 'GB', 'LAC', 'MIN', 'PIT', 'WSH']);

    // ---- Divisional, x2. Alice (13+12+14+6)*2 = 90. Bob (14+13+7+6)*2 = 80.
    await enterWinners(admin, 'Divisional', ['Bills', 'Chiefs', 'Lions', 'Eagles']);
    await expectScores(poolId, { [aliceId]: 138, [bobId]: 131 });

    // ---- Conference, x3. Alice (13+14)*3 = 81. Bob (14+7)*3 = 63.
    await enterWinners(admin, 'Conf. Champ', ['Bills', 'Lions']);
    await expectScores(poolId, { [aliceId]: 219, [bobId]: 194 });

    // ---- Super Bowl, x4. Alice 14*4 = 56. Bob 7*4 = 28.
    await enterWinners(admin, 'Super Bowl', ['Lions']);
    await expectScores(poolId, { [aliceId]: 275, [bobId]: 222, [carolId]: 222 });
    await expect(bob.locator('tbody tr').first()).toContainText('Alice Entry', { timeout: 20_000 });
    // No total yet, so nothing has parted Bob and Carol.
    expect((await readPool(poolId)).superBowlTotal ?? null).toBeNull();
    await expect(bob.getByText(/off by/)).toHaveCount(0);

    // ---- The super admin types the total by hand: 44. Carol said 40 (off by
    //      4) and Bob said 51 (off by 7), so Carol takes second place.
    await admin.getByRole('button', { name: /Manage Results/ }).click();
    const results = admin.getByRole('dialog', { name: 'Manage global playoff results' });
    await results.getByLabel('Super Bowl total points').fill('44');
    await results.getByRole('button', { name: 'Update All Pools' }).click();
    await expect(results).toHaveCount(0, { timeout: 30_000 });
    await eventually(() => readPool(poolId), (p) => p.superBowlTotal === 44, 'the total to reach the pool', 30_000);
    await expectBoard(bob, [['Alice Entry', '275'], ['Carol Entry', '222'], ['Bob Entry', '222']]);
    await expect(bob.getByRole('row').filter({ hasText: 'Carol Entry' })).toContainText('off by 4');
    await expectScores(poolId, { [aliceId]: 275, [bobId]: 222, [carolId]: 222 });

    // Nothing on the way lost the payment mark.
    pool = await readPool(poolId);
    expect(pool.entries[aliceId].paid).toBe(true);
    expect(pool.teams.filter((t) => !t.eliminated).map((t) => t.id)).toEqual(['DET']);
  });
});

/** Super Admin's tabs sit in groups: Playoffs is in the Pools group. */
async function openPlayoffsTab(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pools', exact: true }).last().click();
  await page.getByRole('button', { name: 'Playoffs', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Playoff Challenge Configuration/ })).toBeVisible();
}

/** The scores the SERVER stored. */
async function expectScores(poolId: string, want: Record<string, number>): Promise<void> {
  await eventually(
    () => readPool(poolId),
    (p) => Object.entries(want).every(([id, score]) => p.entries[id]?.totalScore === score),
    `scores ${JSON.stringify(want)}`,
    30_000,
  );
}

/** The leaderboard a player sees, top row first: entry name and total. */
async function expectBoard(page: Page, rows: Array<[string, string]>): Promise<void> {
  const body = page.locator('tbody tr');
  await expect(body).toHaveCount(rows.length);
  for (const [index, [name, total]] of rows.entries()) {
    await expect(body.nth(index)).toContainText(name, { timeout: 20_000 });
    await expect(body.nth(index).locator('td').last()).toHaveText(total, { timeout: 20_000 });
  }
}
