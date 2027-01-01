// @vitest-environment jsdom
/**
 * SAVING A PICK SHEET — what the member sees while it runs and when it ends.
 *
 * Kevin, 2026-12-31: a save takes 10-15 seconds, and members did not know it was
 * running. Rendered for all three sheets, because they share one save bar and
 * each wires it separately.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, cleanup, fireEvent, screen } from '@testing-library/react';
import type { NFLGame, Pool, User } from '../types';

const submitNFLPicks = vi.fn();
vi.mock('../services/dbService', () => ({
  dbService: new Proxy({}, {
    get: (_t, name) => (name === 'submitNFLPicks' ? submitNFLPicks : () => () => {}),
  }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('../components/ui/Toast', () => ({ useToast: () => toast }));
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../utils/serverClock', () => ({ now: () => Date.now() }));
vi.mock('../components/NFLPoolDashboard/pickSheet/useSiteConsensus', () => ({ useSiteConsensus: () => ({}) }));

import { PickemPickEntry } from '../components/NFLPoolDashboard/PickemPickEntry';
import { SurvivorPickEntry } from '../components/NFLPoolDashboard/SurvivorPickEntry';
import { MarginPickEntry } from '../components/NFLPoolDashboard/MarginPickEntry';
import { SLOW_SAVE_MS } from '../components/NFLPoolDashboard/pickSheet/StickySaveBar';
import { holdTab } from '../utils/holdTab';

const team = (t: string) => ({ id: t, name: `Team ${t}`, abbreviation: t });
const game = (id: string, week: number, away: string, home: string) => ({
  id, week, season: '2026', seasonType: 2, status: 'SCHEDULED', startTime: Date.now() + 86_400_000,
  awayTeam: team(away), homeTeam: team(home),
}) as unknown as NFLGame;
const GAMES: Record<number, NFLGame[]> = { 5: [game('g1', 5, 'KC', 'BUF')], 6: [game('g2', 6, 'DAL', 'PHI')] };

// jsdom has no layout. A failed Pick'em save scrolls to its message after 50 ms.
Element.prototype.scrollIntoView = () => {};

/** True when the browser would ask "Leave site?". */
const tabIsHeld = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe.each([
  { name: "Pick'em", Sheet: PickemPickEntry, type: 'NFL_PICKEM', save: 'Submit Weekly Picks', done: 'Week 5 picks submitted!', stored: { g1: 'KC' } },
  { name: 'Survivor', Sheet: SurvivorPickEntry, type: 'NFL_SURVIVOR', save: 'Lock In Pick', done: 'Week 5 pick submitted: KC', stored: { 5: 'KC' } },
  { name: 'Margin', Sheet: MarginPickEntry, type: 'NFL_MARGIN', save: 'Lock In Pick', done: 'Week 5 pick submitted: KC', stored: { 5: 'KC' } },
])('$name sheet', ({ Sheet, type, save, done, stored }) => {
  const pool = { id: 'p1', type, season: '2026', seasonType: 2, settings: { weeklyTiebreaker: 'NONE' } } as unknown as Pool;
  const el = (week = 5, entry: unknown = undefined, locked = false, p = pool, entryIndex = 1) => (
    <Sheet pool={p} entryIndex={entryIndex} user={{ id: 'u1' } as User} week={week} games={GAMES[week]} entry={entry} isWeekLocked={locked} />
  );
  const tap = (abbr: string) => fireEvent.click(
    [...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent?.includes(`Team ${abbr}`))!);
  const button = (label: string) => screen.queryByRole('button', { name: label }) as HTMLButtonElement | null;

  let answer: { ok: () => Promise<void>; fail: () => Promise<void> };
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    submitNFLPicks.mockImplementation(() => new Promise<void>((resolve, reject) => {
      answer = {
        ok: () => act(async () => { resolve(); }),
        fail: () => act(async () => { reject(new Error('boom')); }),
      };
    }));
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  const startSave = () => {
    const view = render(el());
    tap('KC');
    expect(tabIsHeld()).toBe(false);
    fireEvent.click(button(save)!);
    return view;
  };

  it('says it is saving, holds the tab, and freezes the sheet until the server answers', async () => {
    startSave();
    expect(button('Saving...')!.disabled).toBe(true);
    expect(screen.getByText(/Keep this tab open until you see the confirmation/)).toBeTruthy();
    expect(tabIsHeld()).toBe(true);
    expect(document.querySelector('button[aria-pressed]')!.closest('[inert]')).toBeTruthy();
    expect(screen.queryByText(done)).toBeNull();

    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
    expect(document.querySelector('.animate-confirm-pulse')).toBeTruthy();
    expect(tabIsHeld()).toBe(false);
    expect(document.querySelector('[inert]')).toBeNull();
    // The entry snapshot has not arrived yet, and the bar must not doubt the save.
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(toast.success).not.toHaveBeenCalled(); // it would cover the bar
  });

  it('says so when the save is slow', async () => {
    vi.useFakeTimers();
    startSave();
    act(() => { vi.advanceTimersByTime(SLOW_SAVE_MS - 1); });
    expect(screen.queryByText('Still saving...')).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText('Still saving...')).toBeTruthy();
    await answer.ok(); // an open save would hold the tab for the next test
  });

  it('does not tell the member to submit when the entry arrives before the answer', async () => {
    const view = startSave();
    // A real snapshot arrives after the draft's 500 ms write.
    window.dispatchEvent(new Event('pagehide'));
    view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], picks: stored, extra: 1 }));
    expect(toast.info).not.toHaveBeenCalled();
    expect(button('Saving...')).toBeTruthy();
    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
  });

  it('confirms when the stored pick arrives, without waiting for the answer', async () => {
    const view = startSave();
    const requestId = submitNFLPicks.mock.calls[0][0].requestId;
    // Another save of this entry (another week) is not this one.
    await act(async () => { view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], picks: {}, lastRequestId: 'other' })); });
    expect(button('Saving...')).toBeTruthy();
    await act(async () => { view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], picks: stored, lastRequestId: requestId })); });
    expect(screen.getByText(done)).toBeTruthy();
    expect(button('Saving...')).toBeNull();
    expect(tabIsHeld()).toBe(false);
    // A connection lost after that does not make the pick unsaved.
    await answer.fail();
    expect(screen.getByText(done)).toBeTruthy();
    expect(screen.queryByText('Not saved')).toBeNull();
  });

  it('confirms at the stored pick for a member who left the page and came back', async () => {
    startSave().unmount();
    const requestId = submitNFLPicks.mock.calls[0][0].requestId;
    const view = render(el());
    expect(button('Saving...')).toBeTruthy();
    await act(async () => { view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], picks: stored, lastRequestId: requestId })); });
    expect(button('Saving...')).toBeNull();
    expect(tabIsHeld()).toBe(false);
    expect(toast.success).toHaveBeenCalledTimes(1);
    await answer.ok();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it.runIf(type === 'NFL_PICKEM').each([['before', 'ok'], ['during', 'ok'], ['during', 'fail']] as const)('near the lock, a pick stored %s the retry stays saved (retry: %s)', async (when, outcome) => {
    vi.useFakeTimers();
    const start = GAMES[5][0].startTime;
    GAMES[5][0].startTime = Date.now() + 9 * 60_000; // inside the 10-minute retry window, before the lock
    try {
      const view = startSave();
      const requestId = submitNFLPicks.mock.calls[0][0].requestId;
      const land = () => act(async () => { view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], picks: stored, lastRequestId: requestId })); });
      await answer.fail();
      if (when === 'before') await land();
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      if (when === 'before') {
        expect(submitNFLPicks).toHaveBeenCalledTimes(1);
      } else {
        expect(submitNFLPicks).toHaveBeenCalledTimes(2);
        await land();
        expect(button('Saving...')).toBeTruthy(); // the retry is still running
        await answer[outcome]();
      }
      expect(screen.queryByText('Not saved')).toBeNull();
      expect(screen.getByText(done)).toBeTruthy();
      expect(button('Saving...')).toBeNull();
    } finally {
      GAMES[5][0].startTime = start;
    }
  });

  it('drops the confirmation as soon as the sheet shows another pick', async () => {
    startSave();
    await answer.ok();
    tap('BUF');
    expect(screen.queryByText(done)).toBeNull();
    expect(screen.queryByText(/submitted at/)).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    // (The receipt used to say that the new, unsaved team was submitted.)
  });

  it('says a failed save is NOT saved, releases the tab, and offers another try', async () => {
    startSave();
    await answer.fail();
    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(screen.queryByText(done)).toBeNull();
    expect(tabIsHeld()).toBe(false);
    fireEvent.click(button('Try again')!);
    expect(submitNFLPicks).toHaveBeenCalledTimes(2);
    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
  });

  it.each(['ok', 'fail'] as const)('reports a save (%s) by toast, never on another week', async (outcome) => {
    const view = startSave();
    view.rerender(el(6));
    await answer[outcome]();
    expect(screen.queryByText(/submitted/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    const said = outcome === 'ok' ? toast.success : toast.error;
    expect(said).toHaveBeenCalledTimes(1);
    expect(said.mock.calls[0][0]).toContain('Week 5');
  });

  it('lets the server overrule an old confirmation: the pick changed on another device', async () => {
    const view = startSave();
    await answer.ok();
    const has = (t: string) => ({ id: 'u1', status: 'ALIVE', usedTeams: [], picks: { [Object.keys(stored)[0]]: t } });
    view.rerender(el(5, has('KC')));
    expect(screen.getByText(done)).toBeTruthy();
    view.rerender(el(5, has('BUF')));
    expect(screen.queryByText(done)).toBeNull();
    tap('KC');
    // KC was confirmed once, but the server holds BUF now: KC must be savable.
    expect(screen.queryByText(done)).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(button('Saved')).toBeNull();
  });

  it('does not confirm a pick that another device replaced before the answer came', async () => {
    const view = startSave();
    const has = (t: string, lastRequestId: string) => ({ id: 'u1', status: 'ALIVE', usedTeams: [], lastRequestId, picks: { [Object.keys(stored)[0]]: t } });
    const mine = submitNFLPicks.mock.calls[0][0].requestId;
    window.dispatchEvent(new Event('pagehide'));
    view.rerender(el(5, has('KC', mine)));
    view.rerender(el(5, has('BUF', 'other-device')));
    await answer.ok();
    expect(screen.queryByText(done)).toBeNull();
    // The sheet shows what the server holds, and KC can be saved again.
    expect(document.querySelector('button[aria-pressed="true"]')!.textContent).toContain('Team BUF');
    tap('KC');
    expect(screen.queryByText(done)).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('confirms this save when only ANOTHER save of the entry has arrived', async () => {
    const view = startSave();
    window.dispatchEvent(new Event('pagehide'));
    view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], submittedAt: 9, lastRequestId: 'week-6-save', picks: {} }));
    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
    expect(document.querySelector('button[aria-pressed="true"]')!.textContent).toContain('Team KC');
  });

  it('does not confirm a pick that was replaced while the member looked at another entry', async () => {
    const view = startSave();
    window.dispatchEvent(new Event('pagehide'));
    view.rerender(el(5, undefined, false, pool, 2));
    view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], lastRequestId: 'other-device', picks: { [Object.keys(stored)[0]]: 'BUF' } }));
    await answer.ok();
    expect(screen.queryByText(done)).toBeNull();
    expect(document.querySelector('button[aria-pressed="true"]')!.textContent).toContain('Team BUF');
  });

  it('does not confirm a removed entry when the answer came before the entry did', async () => {
    const view = render(el(5, null));
    tap('KC');
    fireEvent.click(button(save)!);
    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
    view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], picks: stored }));
    expect(screen.getByText(done)).toBeTruthy();
    view.rerender(el(5, null));
    tap('KC');
    expect(screen.queryByText(done)).toBeNull();
    expect(screen.queryByText(/submitted at/)).toBeNull();
    expect(button('Saved')).toBeNull();
  });

  it('does not confirm a pick after the saved entry is removed', async () => {
    const view = startSave();
    window.dispatchEvent(new Event('pagehide'));
    const mine = submitNFLPicks.mock.calls[0][0].requestId;
    view.rerender(el(5, { id: 'u1', status: 'ALIVE', usedTeams: [], lastRequestId: mine, picks: stored }));
    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
    view.rerender(el(5, null)); // the dashboard passes null for "no entry"
    tap('KC');
    expect(screen.queryByText(done)).toBeNull();
    expect(button('Saved')).toBeNull();
  });

  it.each(['ok', 'fail'] as const)('shows the submitted pick after a quick look at another week (%s)', async (outcome) => {
    const view = startSave();
    // Before the draft's 500 ms write, so nothing on this device holds the pick.
    view.rerender(el(6));
    localStorage.clear();
    view.rerender(el(5));
    await answer[outcome]();
    expect(document.querySelector('button[aria-pressed="true"]')!.textContent).toContain('Team KC');
    expect(screen.getByText(outcome === 'ok' ? done : 'Not saved')).toBeTruthy();
  });

  it('does not blame a new pick for the refusal of the old one', async () => {
    startSave();
    await answer.fail();
    tap('BUF');
    expect(screen.queryByText('Not saved')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(button(save)).toBeTruthy();
  });

  it('is still saving when the member leaves the page and comes back', async () => {
    startSave().unmount();
    render(el());
    expect(button('Saving...')).toBeTruthy();
    expect(document.querySelector('[inert]')).toBeTruthy();
    await answer.ok();
    expect(button('Saving...')).toBeNull();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('still says the save failed when the week locked meanwhile', async () => {
    const view = startSave();
    view.rerender(el(5, undefined, true));
    await answer.fail();
    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(screen.getByText(/Picks are locked for this week\./)).toBeTruthy();
    expect(button('Try again')).toBeNull();
  });

  it('names the entry when the member switched to another one', async () => {
    const multi = { ...pool, settings: { weeklyTiebreaker: 'NONE', maxEntriesPerUser: 2 } } as unknown as Pool;
    const view = render(el(5, undefined, false, multi, 1));
    tap('KC');
    fireEvent.click(button(save)!);
    view.rerender(el(5, undefined, false, multi, 2));
    await answer.ok();
    expect(toast.success.mock.calls[0][0]).toContain('Week 5 (entry #1)');
  });

  it('saves one sheet without freezing another week, and shows the save again on return', async () => {
    const view = startSave();
    view.rerender(el(6));
    expect(button('Saving...')).toBeNull();
    expect(document.querySelector('[inert]')).toBeNull();
    expect(tabIsHeld()).toBe(true);
    window.dispatchEvent(new Event('pagehide')); // the draft's 500 ms write
    view.rerender(el(5));
    expect(button('Saving...')).toBeTruthy();
    await answer.ok();
    expect(screen.getByText(done)).toBeTruthy();
  });

  it('keeps holding the tab, and still reports, after the member leaves the page', async () => {
    startSave().unmount();
    expect(tabIsHeld()).toBe(true);
    await answer.ok();
    expect(tabIsHeld()).toBe(false);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});

it("does not confirm a Pick'em sheet whose tiebreaker another device replaced", async () => {
  submitNFLPicks.mockReset();
  let resolve!: () => void;
  submitNFLPicks.mockImplementation(() => new Promise<void>(r => { resolve = r; }));
  const pool = { id: 'p1', type: 'NFL_PICKEM', season: '2026', seasonType: 2, settings: { weeklyTiebreaker: 'MNF_COMBINED' } } as unknown as Pool;
  const el = (entry?: unknown) => <PickemPickEntry pool={pool} user={{ id: 'u2' } as User} week={5} games={GAMES[5]} entry={entry} isWeekLocked={false} />;
  const view = render(el());
  fireEvent.click(document.querySelector('button[aria-pressed]')!);
  fireEvent.click(screen.getByRole('button', { name: 'Submit Weekly Picks' }));
  const sent = submitNFLPicks.mock.calls[0][0];
  expect(sent.tiebreakerPrediction).toBe(40);
  view.rerender(el({ picks: sent.picks, weeklyTiebreakers: { 5: 40 }, lastRequestId: sent.requestId }));
  view.rerender(el({ picks: sent.picks, weeklyTiebreakers: { 5: 51 }, lastRequestId: 'other-device' }));
  await act(async () => { resolve(); });
  expect(screen.queryByText('Week 5 picks submitted!')).toBeNull();
  expect(screen.queryByText(/picks submitted at/)).toBeNull(); // the banner agrees with the bar
  expect(screen.getByDisplayValue('51')).toBeTruthy();
  cleanup();
});

it('holdTab counts: one finished save does not release another', () => {
  const a = holdTab();
  const b = holdTab();
  a();
  a();
  expect(tabIsHeld()).toBe(true);
  b();
  expect(tabIsHeld()).toBe(false);
});
