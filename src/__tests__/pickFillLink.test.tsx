// @vitest-environment jsdom
/**
 * PICK LINK (`?fill=`) — fills the Pick'em sheet, never submits it.
 *
 * The link is how the Android Home screen widget hands its taps to the signed-in
 * site. Anybody can write one, so the three rules pinned here are: opening it
 * changes nothing until the member accepts it, it only ever edits the draft, and
 * it can touch nothing but open games of the week on screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, cleanup, fireEvent, screen } from '@testing-library/react';
import { applyPickFill, parsePickFill } from '../utils/pickFill';
import { clearDraft, flushDrafts, loadDraft, saveDraft } from '../utils/draftStore';
import type { NFLGame, Pool, User } from '../types';

const submitNFLPicks = vi.fn();
const toastInfo = vi.fn();
vi.mock('../services/dbService', () => ({
  dbService: new Proxy({}, {
    get: (_t, name) => (name === 'submitNFLPicks' ? submitNFLPicks : () => () => {}),
  }),
}));
const toast = { success: vi.fn(), error: vi.fn(), info: (m: string) => toastInfo(m) };
vi.mock('../components/ui/Toast', () => ({ useToast: () => toast }));
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../utils/serverClock', () => ({ now: () => Date.now() }));
vi.mock('../components/NFLPoolDashboard/pickSheet/useSiteConsensus', () => ({ useSiteConsensus: () => ({}) }));

const HOUR = 3_600_000;
const game = (n: number, away: string, home: string, startsIn = 24 * HOUR): NFLGame => ({
  id: `espn_40187312${n}`, espnGameId: `40187312${n}`, week: 15, season: '2026', seasonType: 2,
  homeTeam: { id: home, name: home, abbreviation: home },
  awayTeam: { id: away, name: away, abbreviation: away },
  startTime: Date.now() + startsIn, status: 'SCHEDULED',
} as NFLGame);

describe('parsePickFill', () => {
  it('reads teams, with and without a weight', () => {
    expect(parsePickFill('401873124.SF.16_401873125.PHI')).toEqual([
      { gameId: 'espn_401873124', team: 'SF', weight: 16 },
      { gameId: 'espn_401873125', team: 'PHI' },
    ]);
  });

  it('refuses the whole link when any part is malformed or it is too long', () => {
    for (const bad of [null, '', 'x', '401873124.SF.16_', '401873124.sf', '401873124.SF.1.2', '401873124.<b>', '__proto__.SF']) {
      expect(parsePickFill(bad)).toEqual([]);
    }
    expect(parsePickFill(Array(17).fill('401873124.SF').join('_'))).toEqual([]);
  });
});

describe('applyPickFill', () => {
  const games = [game(1, 'SF', 'LAC'), game(2, 'SEA', 'PHI'), game(3, 'CHI', 'BUF')];
  const all = () => true;

  it('keeps picks the link does not name, and other weeks', () => {
    const r = applyPickFill(games, parsePickFill('401873121.SF.16'), {
      picks: { [games[1].id]: 'SEA', espn_1: 'NE' }, confidence: { [games[1].id]: 15, espn_1: 16 },
    }, all, [16, 15, 14]);
    expect(r.picks).toEqual({ [games[0].id]: 'SF', [games[1].id]: 'SEA', espn_1: 'NE' });
    // espn_1 is another week, so its 16 is not a duplicate of this week's 16.
    expect(r.confidence).toEqual({ [games[0].id]: 16, [games[1].id]: 15, espn_1: 16 });
  });

  it('moves a weight instead of duplicating it', () => {
    const r = applyPickFill(games, parsePickFill('401873121.SF.16'), {
      picks: { [games[1].id]: 'SEA' }, confidence: { [games[1].id]: 16 },
    }, all, [16, 15, 14]);
    expect(r.confidence).toEqual({ [games[0].id]: 16 });
  });

  it('never touches a locked game, an unknown game, or a team that is not playing', () => {
    const r = applyPickFill(games, parsePickFill('401873121.SF.16_409999999.SF.15_401873122.NE.14'), {
      picks: { [games[0].id]: 'LAC' }, confidence: { [games[0].id]: 14 },
    }, g => g.id !== games[0].id, [16, 15]);
    expect(r).toMatchObject({ picks: { [games[0].id]: 'LAC' }, confidence: { [games[0].id]: 14 }, filled: 0, skipped: 3 });
  });

  it('takes the pick but not a weight this entry can no longer use, nor one used twice', () => {
    const r = applyPickFill(games, parsePickFill('401873121.SF.16_401873122.PHI.15_401873123.BUF.15'),
      { picks: {}, confidence: {} }, all, [15, 14]);
    expect(r.filled).toBe(3);
    expect(r.confidence).toEqual({ [games[1].id]: 15 });
  });
});

describe('the Pick\'em sheet', () => {
  const pool = {
    id: 'p1', type: 'NFL_PICKEM', season: '2026', seasonType: 2,
    settings: { confidenceMode: true, lockMode: 'PER_GAME', lockRuleVersion: 2, lockBufferMinutes: 5, pickMode: 'STRAIGHT' },
  } as unknown as Pool;
  const games = [game(1, 'SF', 'LAC'), game(2, 'SEA', 'PHI'), game(3, 'CHI', 'BUF', -HOUR)];
  const SHARED_KEY = 'pickem:p1:15'; // how drafts were stored before they named the account
  const KEY = `${SHARED_KEY}:u:u1`;

  beforeEach(() => { clearDraft(KEY); clearDraft(SHARED_KEY); localStorage.clear(); submitNFLPicks.mockClear(); toastInfo.mockClear(); });
  afterEach(cleanup);

  const offer = () => screen.queryByRole('button', { name: 'Use these picks' });
  const acceptOffer = () => { const b = offer(); if (b) fireEvent.click(b); };
  const sheet = async (linkFill: string | null, entry: unknown, onUsed = vi.fn(), sheetPool = pool, sheetGames = games, accept = true) => {
    const { PickemPickEntry } = await import('../components/NFLPoolDashboard/PickemPickEntry');
    const el = (e: unknown, fill: string | null, gamesNow = sheetGames) => (
      <PickemPickEntry pool={sheetPool} user={{ id: 'u1' } as User} week={15} games={gamesNow} entry={e}
        isWeekLocked={false} linkFill={fill} onLinkFillUsed={onUsed} />
    );
    const view = render(el(entry, linkFill));
    // The member's own tap. Without it a link changes nothing (see the offer tests).
    if (accept) acceptOffer();
    return { onUsed, rerender: (e: unknown, fill: string | null, gamesNow?: NFLGame[]) => view.rerender(el(e, fill, gamesNow)) };
  };

  it('drafts the link over the saved entry, skips the locked game, and submits nothing', async () => {
    const entry = { picks: { [games[1].id]: 'SEA' }, confidence: { [games[1].id]: 15 } };
    const { onUsed } = await sheet('401873121.SF.16_401873123.CHI.14', entry);
    expect(loadDraft(KEY)).toMatchObject({
      picks: { [games[0].id]: 'SF', [games[1].id]: 'SEA' },
      confidence: { [games[1].id]: 15 },
    });
    expect(onUsed).toHaveBeenCalledTimes(1);
    expect(toastInfo).toHaveBeenLastCalledWith('Filled 1 pick from your link. 1 could not be used. Nothing is saved until you submit.');
    expect(submitNFLPicks).not.toHaveBeenCalled();
  });

  it('changes nothing when the link is opened: the picks wait for the member', async () => {
    const entry = { picks: { [games[1].id]: 'SEA' }, confidence: { [games[1].id]: 15 } };
    const { onUsed } = await sheet('401873121.SF.16_401873122.PHI.15', entry, vi.fn(), pool, games, false);
    flushDrafts();
    expect(onUsed).toHaveBeenCalledTimes(1); // the picks leave the address at once
    expect(loadDraft(KEY)).toBeNull();
    expect(screen.getByRole('region', { name: 'Picks from a link' }).textContent).toContain('2 games: SF, SEA (15) → PHI (15).');
    expect(toastInfo).not.toHaveBeenCalledWith(expect.stringContaining('Filled'));
    acceptOffer();
    expect(loadDraft(KEY)).toMatchObject({ picks: { [games[0].id]: 'SF', [games[1].id]: 'PHI' } });
    expect(offer()).toBeNull();
    expect(submitNFLPicks).not.toHaveBeenCalled();
  });

  it('keeps an edit made between opening the link and accepting it', async () => {
    await sheet('401873121.SF', null, vi.fn(), pool, games, false);
    // Tapped a moment before the accept: the stored draft does not hold it yet.
    const sea = screen.getAllByRole('button').find(b => b.hasAttribute('aria-pressed') && b.textContent?.includes('SEA'))!;
    fireEvent.click(sea);
    expect(loadDraft(KEY)).toBeNull();
    acceptOffer();
    expect(loadDraft(KEY)).toMatchObject({ picks: { [games[0].id]: 'SF', [games[1].id]: 'SEA' } });
  });

  it('names every change before the member accepts, old to new, with a weight taken from another game', async () => {
    const entry = { picks: { [games[0].id]: 'LAC', [games[1].id]: 'SEA' }, confidence: { [games[0].id]: 14, [games[1].id]: 15 } };
    await sheet('401873121.SF.15_401873123.CHI.14', entry, vi.fn(), pool, games, false);
    // The third game has locked, so the link cannot change it and the offer does not claim it will.
    expect(screen.getByRole('region', { name: 'Picks from a link' }).textContent)
      .toContain('wants to change 2 games: LAC (14) → SF (15), SEA (15) → SEA.');
  });

  it('says so when the link would change nothing', async () => {
    await sheet('401873121.SF', { picks: { [games[0].id]: 'SF' }, confidence: {} }, vi.fn(), pool, games, false);
    expect(screen.getByRole('region', { name: 'Picks from a link' }).textContent).toContain('they would change nothing on this sheet');
  });

  it('asks again, with a new list, when a game locks while the offer is on screen', async () => {
    const clock = vi.spyOn(Date, 'now');
    try {
      const start = new Date(games[0].startTime as unknown as string).getTime();
      clock.mockReturnValue(start - HOUR);
      const entry = { picks: { [games[1].id]: 'SEA' }, confidence: {} };
      await sheet('401873121.SF_401873122.PHI', entry, vi.fn(), pool, games, false);
      const text = () => screen.getByRole('region', { name: 'Picks from a link' }).textContent;
      expect(text()).toContain('SF');
      clock.mockReturnValue(start + 60_000);
      acceptOffer();
      expect(toastInfo).toHaveBeenLastCalledWith(expect.stringContaining('A game just locked'));
      expect(loadDraft(KEY)).toBeNull();
      expect(text()).not.toContain('SF');
    } finally {
      clock.mockRestore();
    }
  });

  it('cannot be accepted while a submit is in flight', async () => {
    let finish!: (v: unknown) => void;
    submitNFLPicks.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    const entry = { picks: { [games[0].id]: 'LAC', [games[1].id]: 'SEA' }, confidence: { [games[0].id]: 15, [games[1].id]: 14 } };
    saveDraft(KEY, { ...entry, tiebreakerPrediction: 40 });
    flushDrafts();
    await sheet('401873121.SF', { picks: {}, confidence: {} }, vi.fn(), pool, games, false);
    fireEvent.click(screen.getByRole('button', { name: /^(Submit Weekly|Save Edited) Picks$/ }));
    expect(submitNFLPicks).toHaveBeenCalledTimes(1);
    expect((offer() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { finish({ data: {} }); });
  });

  it('drops the link for good when the member ignores it', async () => {
    const entry = { picks: { [games[1].id]: 'SEA' }, confidence: {} };
    const { rerender } = await sheet('401873121.SF_401873122.PHI', entry, vi.fn(), pool, games, false);
    fireEvent.click(screen.getByRole('button', { name: 'Ignore' }));
    rerender(entry, null);
    flushDrafts();
    expect(offer()).toBeNull();
    expect(loadDraft(KEY)).toBeNull();
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it('survives a second entry snapshot that lands straight after the fill', async () => {
    const { rerender } = await sheet('401873121.SF', { picks: {}, confidence: {} });
    rerender({ picks: {}, confidence: {} }, null);
    expect(toastInfo).toHaveBeenLastCalledWith('Restored your unsubmitted picks from last time — submit to lock them in.');
    expect(loadDraft(KEY)).toMatchObject({ picks: { [games[0].id]: 'SF' } });
  });

  it('keeps the unsubmitted picks already on the sheet when another link is opened', async () => {
    saveDraft(KEY, { picks: { [games[1].id]: 'SEA' }, confidence: { [games[1].id]: 15 }, tiebreakerPrediction: 51 });
    flushDrafts();
    await sheet('401873121.SF.14', null);
    expect(loadDraft(KEY)).toEqual({
      picks: { [games[0].id]: 'SF', [games[1].id]: 'SEA' },
      confidence: { [games[0].id]: 14, [games[1].id]: 15 },
      tiebreakerPrediction: 51,
    });
  });

  it('never opens, fills over or removes a draft of another account in this browser', async () => {
    const other = { picks: { [games[1].id]: 'SEA' }, confidence: {}, tiebreakerPrediction: 51 };
    saveDraft(`${SHARED_KEY}:u:u2`, other);
    flushDrafts();
    await sheet('401873121.SF', { picks: { [games[1].id]: 'PHI' }, confidence: {} });
    expect(loadDraft(KEY)).toEqual({ picks: { [games[0].id]: 'SF', [games[1].id]: 'PHI' }, confidence: {}, tiebreakerPrediction: 40 });
    expect(loadDraft(`${SHARED_KEY}:u:u2`)).toEqual(other);
  });

  it('still finds a draft stored before drafts named the account', async () => {
    saveDraft(SHARED_KEY, { picks: { [games[1].id]: 'SEA' }, confidence: {}, tiebreakerPrediction: 40 });
    flushDrafts();
    await sheet('401873121.SF', null);
    expect(loadDraft(KEY)).toMatchObject({ picks: { [games[0].id]: 'SF', [games[1].id]: 'SEA' } });
  });

  it('stores no draft when the link only repeats saved picks', async () => {
    const { onUsed } = await sheet('401873121.SF', { picks: { [games[0].id]: 'SF' }, confidence: { [games[0].id]: 15 } });
    flushDrafts();
    expect(loadDraft(KEY)).toBeNull();
    expect(onUsed).toHaveBeenCalledTimes(1);
    expect(toastInfo).toHaveBeenLastCalledWith('The picks in that link are already saved.');
  });

  it('clears the draft when the link puts the saved picks back', async () => {
    saveDraft(KEY, { picks: { [games[0].id]: 'LAC' }, confidence: {}, tiebreakerPrediction: 40 });
    flushDrafts();
    await sheet('401873121.SF', { picks: { [games[0].id]: 'SF' }, confidence: {} });
    flushDrafts();
    expect(loadDraft(KEY)).toBeNull();
  });

  it('clears the draft when this week is back to the saved picks, whatever another week holds', async () => {
    // Week 16 was saved on another device after this week-15 draft was stored.
    saveDraft(KEY, { picks: { [games[0].id]: 'LAC' }, confidence: {}, tiebreakerPrediction: 40 });
    flushDrafts();
    await sheet('401873121.SF', { picks: { [games[0].id]: 'SF', espn_16: 'NE' }, confidence: { espn_16: 16 } });
    flushDrafts();
    expect(loadDraft(KEY)).toBeNull();
    expect(toastInfo).toHaveBeenLastCalledWith('The picks in that link are already saved.');
  });

  it('never offers a weight that a game which just locked has taken away', async () => {
    const clock = vi.spyOn(Date, 'now');
    try {
      const start = new Date(games[0].startTime as unknown as string).getTime();
      const slate = [games[0], { ...games[1], startTime: start + 10 * HOUR } as NFLGame, { ...games[2], startTime: start + 10 * HOUR } as NFLGame];
      clock.mockReturnValue(start - HOUR);
      const { rerender } = await sheet('401873122.PHI.16', null, vi.fn(), pool, slate, false);
      const text = () => screen.getByRole('region', { name: 'Picks from a link' }).textContent;
      expect(text()).toContain('PHI (16)');
      // Game 1 locks with no pick, so 16 is gone. The 30-second tick has not run; something else redraws the sheet.
      clock.mockReturnValue(start + 60_000);
      rerender(null, null);
      expect(text()).toContain('PHI');
      expect(text()).not.toContain('(16)');
      acceptOffer();
      expect(loadDraft(KEY)).toMatchObject({ picks: { [games[1].id]: 'PHI' }, confidence: {} });
    } finally {
      clock.mockRestore();
    }
  });

  it('waits while an ATS week has no final spreads, then fills', async () => {
    const ats = { ...pool, settings: { ...(pool as any).settings, pickMode: 'ATS', confidenceMode: false } } as unknown as Pool;
    const spread = (locked: boolean) => games.map(g => ({ ...g, spread: { value: -3, locked } }) as unknown as NFLGame);
    const { onUsed, rerender } = await sheet('401873121.SF', null, vi.fn(), ats, spread(false));
    expect(loadDraft(KEY)).toBeNull();
    expect(onUsed).not.toHaveBeenCalled();
    rerender(null, '401873121.SF', spread(true));
    expect(onUsed).toHaveBeenCalledTimes(1);
    acceptOffer();
    expect(loadDraft(KEY)).toMatchObject({ picks: { [games[0].id]: 'SF' } });
  });

  it('changes nothing for a broken link, and nothing without one', async () => {
    const { onUsed } = await sheet('rubbish', null);
    expect(loadDraft(KEY)).toBeNull();
    expect(onUsed).toHaveBeenCalledTimes(1);
    cleanup();
    expect((await sheet(null, null)).onUsed).not.toHaveBeenCalled();
  });
});
