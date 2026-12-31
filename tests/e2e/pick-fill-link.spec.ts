import { test, expect } from '@playwright/test';
import {
  registerFreshUser,
  promoteToSuperAdmin,
  fillBasicsAndAdvanceToReview,
  submitAndExpectPoolCreated,
  readDoc,
  listDocs,
  patchDoc,
  deleteDoc,
  eventually,
} from './helpers';

/**
 * THE PICK LINK (`?fill=`) in a real browser, signed in, against the emulators.
 *
 * `src/__tests__/pickFillLink.test.tsx` renders the pick sheet alone. This walks
 * the part it cannot see: `NFLPoolDashboard` hands the link over only after the
 * viewer's entry has loaded, and then takes `fill` out of the address, so a
 * refresh does not apply the link again. It also proves the two promises that
 * matter most: opening a link changes nothing until the member accepts it, and
 * accepting it saves nothing until the member presses Submit.
 */

const RUN_ID = `${Date.now()}`;
const WEEK = 18;
const HOUR = 3_600_000;

// ESPN-style ids of six digits or more, unique to this run.
const base = Number(RUN_ID.slice(-8)) + 100_000_000;
const GAMES = [
  { n: base + 1, away: 'SF', home: 'LAC' },
  { n: base + 2, away: 'SEA', home: 'PHI' },
];

const str = (stringValue: string) => ({ stringValue });
const int = (n: number) => ({ integerValue: String(n) });
const team = (t: string) => ({ mapValue: { fields: { id: str(t), name: str(t), abbreviation: str(t) } } });

test.afterAll(async () => {
  for (const g of GAMES) await deleteDoc(`nfl_games/espn_${g.n}`);
});

test('a pick link is offered, fills the sheet on accept, leaves the address, and saves only on submit', async ({ page }) => {
  const email = `e2e-pickfill-${RUN_ID}@example.com`;
  await registerFreshUser(page, email);
  await promoteToSuperAdmin(email);
  await page.goto('/');
  await page.reload();
  await page.getByText('SUPER_ADMIN').first().waitFor({ state: 'visible', timeout: 20_000 });
  await page.goto('/create/pickem');
  await fillBasicsAndAdvanceToReview(page, 'E2E Pick Link');
  const poolId = await submitAndExpectPoolCreated(page, /Launch free pool|Start \d+-day trial/i);

  const pool = (await readDoc(`pools/${poolId}`))!;
  for (const g of GAMES) {
    const fields = {
      id: str(`espn_${g.n}`), espnGameId: str(String(g.n)), week: int(WEEK),
      season: str(String(pool.season)), seasonType: int(Number(pool.seasonType ?? 2)),
      awayTeam: team(g.away), homeTeam: team(g.home),
      startTime: int(Date.now() + 48 * HOUR), status: str('SCHEDULED'),
    };
    await patchDoc(`nfl_games/espn_${g.n}`, fields, Object.keys(fields));
  }

  const entries = () => listDocs(`pools/${poolId}/entries`);
  const pick = (t: string) => page.getByRole('button', { pressed: true }).filter({ hasText: t });

  // `.first()`: the dev server runs React in StrictMode, which runs effects twice, so a message can show twice.
  const message = (text: string) => page.getByText(text).first();
  const openLink = (fill: string) => page.goto(`/pool/${poolId}?tab=picks&week=${WEEK}&fill=${fill}`);
  const offer = page.getByRole('region', { name: 'Picks from a link' });
  const accept = () => offer.getByRole('button', { name: 'Use these picks' }).click();

  // One usable pick, and one game that is not on the slate.
  await openLink(`${GAMES[0].n}.SF_999999999.NE`);
  // Opening the link changes nothing: it is offered, and the sheet stays empty.
  await expect(offer).toContainText('wants to change 1 game: SF.', { timeout: 20_000 });
  await expect(pick('SF')).toHaveCount(0);
  await accept();
  await expect(offer).toHaveCount(0);
  await expect(message('Filled 1 pick from your link. 1 could not be used. Nothing is saved until you submit.')).toBeVisible({ timeout: 20_000 });
  await expect(pick('SF')).toBeVisible();

  // The link leaves the address; the tab and the week stay.
  await expect(page).not.toHaveURL(/fill=/);
  await expect(page).toHaveURL(new RegExp(`tab=picks.*week=${WEEK}`));
  expect(await entries()).toEqual([]);

  // A refresh keeps the draft and does not use the link again.
  await page.reload();
  await expect(pick('SF')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/from your link/)).toHaveCount(0);

  // A second link adds to the unsubmitted picks. It does not replace them.
  await openLink(`${GAMES[1].n}.PHI`);
  await expect(offer).toContainText('1 game: PHI.', { timeout: 20_000 });
  await expect(pick('SF')).toBeVisible();
  await expect(pick('PHI')).toHaveCount(0);
  await accept();
  await expect(message('Filled 1 pick from your link. Nothing is saved until you submit.')).toBeVisible({ timeout: 20_000 });
  await expect(pick('PHI')).toBeVisible();
  await expect(pick('SF')).toBeVisible();
  expect(await entries()).toEqual([]);

  // The member's own press is what saves.
  // The save is held back for 7 seconds, because members reported 10-15 second
  // saves with no sign that one was running.
  await page.route('**/submitNFLPicks', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 7_000));
    await route.continue();
  });
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 }); // most members pick on a phone
  await page.getByRole('button', { name: 'Submit Weekly Picks' }).click();
  await expect(page.getByRole('button', { name: 'Saving...' })).toBeInViewport();
  await expect(message('Keep this tab open until you see the confirmation here.')).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('1-saving.png') });
  await expect(message('Still saving...')).toBeInViewport({ timeout: 10_000 });
  // 60s: the 7 seconds above, plus the emulator's cold start of the function.
  await expect(message('Week 18 picks submitted!')).toBeInViewport({ timeout: 60_000 });
  // The whole bar turns green (emerald-700), not only its words.
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveCSS('background-color', 'rgb(4, 120, 87)');
  await page.screenshot({ path: test.info().outputPath('2-confirmed.png') });
  await page.setViewportSize(desktop);
  // The snapshot lands during the save. It must not call these picks unsubmitted.
  await expect(page.getByText(/Restored your unsubmitted picks/)).toHaveCount(0);
  await page.unroute('**/submitNFLPicks');
  const [entryId] = await eventually(entries, (ids) => ids.length === 1, 'one saved entry');
  const savedPicks = async () => (await readDoc(`pools/${poolId}/entries/${entryId}`))!.picks;
  const both = { [`espn_${GAMES[0].n}`]: 'SF', [`espn_${GAMES[1].n}`]: 'PHI' };
  expect(await savedPicks()).toEqual(both);

  // Over a saved entry, a link that names one game keeps the other pick on the
  // sheet, and the saved entry does not change.
  await openLink(`${GAMES[0].n}.LAC`);
  await expect(offer).toContainText('1 game: SF → LAC.', { timeout: 20_000 });
  await expect(pick('SF')).toBeVisible();
  await accept();
  await expect(message('Filled 1 pick from your link. Nothing is saved until you submit.')).toBeVisible({ timeout: 20_000 });
  await expect(pick('LAC')).toBeVisible();
  await expect(pick('PHI')).toBeVisible();
  expect(await savedPicks()).toEqual(both);
});
