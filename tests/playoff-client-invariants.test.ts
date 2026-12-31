import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * THE PLAYOFF CHALLENGE CLIENT READS THE SERVER'S RULES
 * (PLAN-PLAYOFF-CHALLENGE-READY C3 to C9).
 *
 * Each block names a thing the pool page or the wizard used to work out for
 * itself, and got wrong. The behaviour is tested where the logic lives
 * (`shared/playoffRules`, `playoffBoard.test.ts`, `buildPlayoffPayload.test.ts`);
 * this file holds the screens to USING that logic.
 */

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

const DASHBOARD = 'src/components/PlayoffPool/PlayoffDashboard.tsx';
const FORM = 'src/components/PlayoffPool/RankingForm.tsx';
const WIZARD = 'src/components/wizard/create/CreatePlayoffPool.tsx';

describe('the pool page', () => {
  const page = read(DASHBOARD);

  it('ranks and scores with the shared board, not its own sort', () => {
    expect(page).toContain('buildPlayoffLeaderboard(pool)');
    expect(page).toContain('<RankChip rank={entry.rank} />');
    expect(page).not.toContain('RankChip rank={index + 1}');
    expect(page).not.toContain('getRoundScore');
    expect(page).not.toContain('localeCompare');
  });

  it('closes picks by the server rule, and has no check on isLocked alone for add, edit or view', () => {
    expect(page).toContain('const picksClosed = playoffPicksClosed(pool, now);');
    // PR 3: a commissioner sees no picks before the lock. Picks are shown only
    // when they are closed AND the entry has them on the pool document.
    expect(page).toContain('const canViewPicks = picksClosed;');
    expect(page).not.toContain('picksClosed || isManager');
    expect(page.match(/\{canViewPicks && entryPicksShown\(entry\) && \(/g)?.length).toBe(2);
    expect(page).not.toMatch(/\{canViewPicks && \(/);
    expect(page).not.toContain('!pool.isLocked &&');
    expect(page).not.toContain('{!pool.isLocked ? (');
    expect(page).toContain('{!picksClosed && entriesLeft > 0 && (');
    // Closed with no entry: a message, never a form that cannot be sent (codex r1).
    expect(page).toContain(') : (picksClosed && myEntries.length === 0) ? (');
    expect(page).toContain(') : (!picksClosed && (isAddingNew || editingEntryId || myEntries.length === 0)) ? (');
  });

  it('waits for a delete and reports a failure', () => {
    expect(page).not.toContain('TODO: Implement delete');
    expect(page.match(/await deleteEntry\(/g)?.length).toBe(2);
    // The only un-awaited call left would be a bare statement.
    expect(page).not.toMatch(/^\s*dbService\.managePlayoffEntry\(/m);
  });

  it('shows every payment handle the wizard collects', () => {
    expect(page).toContain('const handles = readPaymentHandles(pool);');
    for (const key of ['venmo', 'zelle', 'cashapp', 'paypal', 'googlePay']) {
      expect(page, key).toContain(`handles.${key}`);
    }
    expect(page).not.toContain('pool.venmo');
    expect(page).not.toContain('pool.zelle');
  });

  it('paints with the pool branding through the one helper', () => {
    expect(page).toContain('const brand = brandingStyles(pool.branding);');
    expect(page).toContain('style={brand.page}');
    expect(page).not.toContain('pool.branding?.bgColor');
  });

  it('names an entry in the picks window by the entry, not only by the player', () => {
    expect(page).toContain('{viewingEntry.entryName || viewingEntry.userName}</h3>');
  });
});

describe('the ranking form', () => {
  const form = read(FORM);

  it('counts ranks from the number of teams, with no fixed 14', () => {
    expect(form).not.toMatch(/\b14 - /);
    expect(form).not.toContain('length: 14');
    expect(form).toContain('const topRank = rankedTeams.length;');
  });

  it('closes by the server rule and says so when the field is not set', () => {
    expect(form).toContain('const closed = playoffPicksClosed(pool, now);');
    expect(form).not.toContain('pool.isLocked');
    expect(form).toContain('if (!playoffFieldReady(pool.teams)) {');
    expect(form).toContain('Picks open when the playoff field is set');
  });
});

describe('the wizard', () => {
  const wizard = read(WIZARD);

  it('has no Reminders step: the server reads none of those switches for this pool', () => {
    expect(wizard).not.toContain('StepReminders');
    expect(wizard).not.toContain("id: 'reminders'");
    expect(wizard).not.toMatch(/auto24h|announceWinner/);
    expect(existsSync(resolve(root, 'src/components/wizard/steps/StepReminders.tsx'))).toBe(false);
  });

  it('says what the lock time does, and asks about more than one entry', () => {
    expect(wizard).toContain('The pool locks itself at this time');
    expect(wizard).toContain('min={latest && latest < earliest ? latest : earliest}');
    expect(wizard).toContain('<MultiEntryFields />');
    expect(wizard).toContain('multiEntry: false,');
    expect(wizard).toContain('Create a Playoff Challenge pool</h1>');
  });

  it('the help page lists the same steps as the wizard', () => {
    const ids = [...wizard.matchAll(/\{\s*id: '(\w+)', title:/g)].map((m) => m[1]);
    expect(ids).toEqual(['basics', 'details', 'fee', 'payouts', 'branding', 'launch']);
    const pages = read('src/help/content/wizard-pages.ts');
    const from = pages.indexOf("id: 'wizard.playoff',");
    expect(from).toBeGreaterThan(-1);
    expect(pages.slice(from, from + 900)).toContain(
      "steps: ['basics', 'details', 'fee', 'payouts', 'branding', 'launch'],",
    );
  });
});

describe('copy and admin tools that were not true', () => {
  it('How It Works states the real default multipliers and no seed bonus', () => {
    const how = read('src/components/HowItWorksPage.tsx');
    expect(how).toContain('Wild Card = 1x, Divisional = 2x, Conference = 3x, Super Bowl = 4x');
    expect(how).not.toContain('Super Bowl = 8x');
    expect(how).not.toContain('Underdog Seed Bonuses');
  });

  it('the admin screen has no button that loads an old, wrong team list', () => {
    const admin = read('src/components/SuperAdmin.tsx');
    expect(admin).not.toContain('Reset Default Teams');
    expect(admin).not.toContain("id: 'WAS'");
    expect(admin).not.toContain('Reset to defaults or add teams manually');
  });

  it('the schedule panel is built from the saved field, with no fixed matchups', () => {
    const schedule = read('src/components/PlayoffPool/ScheduleDisplay.tsx');
    expect(schedule).toContain('wildCardMatchups(teams)');
    expect(schedule).not.toContain('DEMO_SCHEDULE');
  });
});

// PR 3 (C8): picks are private until they close.
describe('picks are private until they close', () => {
  const page = read(DASHBOARD);
  const form = read(FORM);
  const service = read('src/services/dbService.ts');

  it('the page reads the player\'s own picks from their picks documents', () => {
    expect(page).toContain('dbService.subscribeToMyPlayoffPicks(pool.id, userId, (picks) => setLoadedPicks({ uid: userId, picks }), () => setPicksFailedFor(userId))');
    expect(page).toContain('loadedPicks.uid === userId ? loadedPicks.picks : {}');
    expect(page).toContain('ownEntriesWithPicks(pool, userId, myPicks, savedMarks)');
    // The reply of a save marks the entry, so an edit waits for that save.
    expect(page).toContain('if (saved) setSavedMarks((marks) => ({ ...marks, [saved.entryId]: saved.savedAt }));');
    expect(form).toContain('{ entryId: data.entryId, savedAt: data.savedAt }');
    expect(page).toContain('ownEntry={editingEntryId ? myEntries.find(e => e.id === editingEntryId) : undefined}');
    // A query on the player's own uid: a read by id of a missing document is refused.
    expect(service).toContain("query(collection(db, 'pools', poolId, 'playoffPicks'), where('userId', '==', userId))");
  });

  it('the form takes the picks it edits from the page, and no screen reads rankings unguarded', () => {
    expect(form).toContain('ownEntry ?? pool.entries?.[entryId]');
    expect(page).not.toMatch(/\.rankings\[/);
    expect(form).not.toMatch(/\.rankings\[/);
  });

  // codex PR 3 r1: with the picks not read yet (slow) or not readable
  // (failed), the form would start from the default order and a save would
  // replace the saved picks.
  it('an entry cannot be edited until its picks are loaded, and a failed read is not "no picks"', () => {
    expect(page).toContain('disabled={!entryPicksShown(entry)}');
    expect(page).toContain('Your picks did not load. Reload the page to edit this entry.');
    expect(page).toContain("picksFailedFor === userId");
    // The service reports a failed read apart from an empty one.
    const fn = service.slice(service.indexOf('subscribeToMyPlayoffPicks:'));
    const body = fn.slice(0, fn.indexOf('subscribeToAllPropCards'));
    expect(body).toContain('onError();');
    expect(body).not.toContain('callback({})');
  });

  // codex PR 3 r2: the pool and the picks arrive by listener, and each
  // snapshot gives new objects. The form fills its draft one time per edit.
  it('the form does not put saved values back over a draft on a new snapshot', () => {
    expect(form).toContain("const draftKey = `${entryId ?? 'new'}|${user?.id ?? ''}|${(pool?.teams ?? []).map((t) => t.id).join(',')}`;");
    expect(form).toContain('if (draftFor.current === draftKey) return;');
  });

  it('the Unlock button is off once the picks are revealed, and the Lock prompt says it is final', () => {
    expect(page).toContain('disabled={pool.isLocked && pool.picksRevealed === true}');
    expect(page).toContain('You cannot undo this.');
  });
});
