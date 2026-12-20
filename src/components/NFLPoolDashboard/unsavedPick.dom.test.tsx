// @vitest-environment jsdom
//
// An unsaved Survivor or Margin pick must survive a refresh of the entry.
//
// Both sheets loaded the saved pick in an effect keyed on the `entry` OBJECT.
// Live scoring rewrites every entry on each pass, and each snapshot is a new
// object, so a team the member had tapped but not saved went back to the old
// pick while games were on.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('../../services/dbService', () => ({ dbService: { submitNFLPicks: vi.fn() } }));
vi.mock('../../utils/serverClock', () => ({ now: () => 1_000 }));
vi.mock('./pickSheet/useSiteConsensus', () => ({ useSiteConsensus: () => ({}) }));
vi.mock('../ui/Toast', () => ({ useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }) }));

import { SurvivorPickEntry } from './SurvivorPickEntry';
import { MarginPickEntry } from './MarginPickEntry';
import type { NFLGame, Pool, User } from '../../types';

const team = (abbreviation: string) => ({ id: abbreviation, name: `Team ${abbreviation}`, abbreviation, logoUrl: '' });
const game = (id: string, week: number, away: string, home: string) =>
  ({
    id, week, season: 2026, seasonType: 2, status: 'SCHEDULED', startTime: 9_000_000_000_000,
    awayTeam: team(away), homeTeam: team(home),
  }) as unknown as NFLGame;

const GAMES: Record<number, NFLGame[]> = {
  5: [game('g1', 5, 'KC', 'BUF'), game('g2', 5, 'DAL', 'PHI')],
  6: [game('g3', 6, 'KC', 'DAL')],
};
const USER = { id: 'u1', name: 'Member' } as User;

// A NEW object every time, as a Firestore snapshot gives.
const entry = (picks: Record<number, string>, resultsVersion = 1) =>
  ({ id: 'u1', ownerUid: 'u1', status: 'ALIVE', usedTeams: [], strikesUsed: 0, picks: { ...picks }, resultsVersion });

describe.each([
  ['Survivor', SurvivorPickEntry, 'NFL_SURVIVOR'],
  ['Margin', MarginPickEntry, 'NFL_MARGIN'],
] as const)('%s pick sheet', (_name, Sheet, type) => {
  afterEach(cleanup);

  const pool = { id: 'p1', type, season: 2026, settings: {} } as unknown as Pool;
  const sheet = (e: unknown, week = 5, entryIndex = 1) => (
    <Sheet pool={pool} user={USER} week={week} games={GAMES[week]} entry={e} entryIndex={entryIndex} isWeekLocked={false} />
  );
  const button = (c: HTMLElement, abbr: string) =>
    [...c.querySelectorAll('button[aria-pressed]')].find((b) => b.textContent?.includes(`Team ${abbr}`)) as HTMLButtonElement;
  const selected = (c: HTMLElement) =>
    [...c.querySelectorAll('button[aria-pressed="true"]')].map((b) => /Team (\w{2,3}?)(?=\1)/.exec(b.textContent ?? '')?.[1]);

  it('keeps a tapped, unsaved team when live scoring refreshes the entry', () => {
    const { container, rerender } = render(sheet(entry({ 5: 'KC' })));
    expect(selected(container)).toEqual(['KC']);
    fireEvent.click(button(container, 'PHI'));
    expect(selected(container)).toEqual(['PHI']);

    rerender(sheet(entry({ 5: 'KC' }, 2)));

    expect(selected(container)).toEqual(['PHI']);
  });

  it('keeps a first pick that is not saved yet', () => {
    const { container, rerender } = render(sheet(entry({})));
    fireEvent.click(button(container, 'PHI'));
    rerender(sheet(entry({}, 2)));
    expect(selected(container)).toEqual(['PHI']);
  });

  it('shows the new pick when the SAVED pick changes', () => {
    const { container, rerender } = render(sheet(entry({ 5: 'KC' })));
    fireEvent.click(button(container, 'PHI'));
    rerender(sheet(entry({ 5: 'DAL' }, 2)));
    expect(selected(container)).toEqual(['DAL']);
  });

  it('loads the saved pick of another week, and of another entry with the same pick', () => {
    const e = entry({ 5: 'KC', 6: 'DAL' });
    const { container, rerender } = render(sheet(e));
    fireEvent.click(button(container, 'PHI'));
    rerender(sheet(e, 6));
    expect(selected(container)).toEqual(['DAL']);

    rerender(sheet(e, 5));
    fireEvent.click(button(container, 'PHI'));
    rerender(sheet(entry({ 5: 'KC' }), 5, 2));
    expect(selected(container)).toEqual(['KC']);
  });
});
