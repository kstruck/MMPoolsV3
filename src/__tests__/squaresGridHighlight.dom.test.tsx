// @vitest-environment jsdom
//
// On the squares grid an ORANGE outline means "yours", and nothing else.
//
// Players reported (2026-12-25) that the live grid highlighted squares that were
// not theirs. The row and column of the current score were outlined in the same
// orange as the player's own squares, that branch ran before the "mine" check so
// it also hid the player's own mark, and a pool with no score yet was treated as
// 0-0, so the marks appeared before kickoff.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { GameState, Scores, User, Winner } from '../types';

vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {}, storage: {} }));
vi.mock('../services/dbService', () => ({ dbService: {} }));
vi.mock('../components/StatusCard', () => ({ StatusCard: () => null }));
vi.mock('../components/PayoutSummaryCard', () => ({ PayoutSummaryCard: () => null }));

import { Grid } from '../components/Grid';
import { currentScoreDigits, setInPlay } from '../components/squares/squaresPageRules';

afterEach(() => { cleanup(); localStorage.clear(); });

const HOME = [0, 3, 9, 1, 4, 6, 5, 2, 8, 7];
const AWAY = [5, 2, 6, 1, 4, 0, 8, 9, 7, 3];

// Mine: 5 and 11 are away from the score; 52 is in the 0-0 row, 20 in the 0-0
// column; 97 is reserved but not paid. 33 is open and unsold.
const MINE = [5, 11, 20, 52, 97];
const UNPAID = [96, 97, 53];
const EMPTY = 33;

const noScores: Scores = { current: null, q1: null, half: null, q3: null, final: null };
const live = (home: number, away: number, more: Partial<Scores> = {}): Scores =>
  ({ ...noScores, gameStatus: 'in', period: 1, current: { home, away }, ...more });

const me = { id: 'u1', name: 'Me', email: 'me@example.com' } as User;

function renderGrid(scores: Scores, opts: { winners?: Winner[]; mine?: number[]; pool?: Partial<GameState>; user?: User | null } = {}) {
  const mine = opts.mine ?? MINE;
  const squares = Array.from({ length: 100 }, (_, id) => (id === EMPTY
    ? { id, owner: null }
    : {
      id,
      owner: mine.includes(id) ? 'Me' : 'Someone Else',
      isPaid: !UNPAID.includes(id),
      reservedByUid: mine.includes(id) ? 'u1' : 'u2',
    }));
  const gameState = {
    id: 'p', type: 'SQUARES', ownerId: 'host', homeTeam: 'Denver Broncos', awayTeam: 'Buffalo Bills',
    isLocked: true, numberSets: 1, costPerSquare: 5, maxSquaresPerPlayer: 10, squares,
    axisNumbers: { home: HOME, away: AWAY }, scores, payouts: {}, ruleVariations: {}, props: { enabled: false },
    ...opts.pool,
  } as unknown as GameState;
  render(
    <MemoryRouter>
      <Grid gameState={gameState} winners={opts.winners ?? []} currentUser={opts.user === undefined ? me : opts.user} onClaimSquares={() => ({ success: true })} />
    </MemoryRouter>,
  );
}

/** Classes that paint an orange outline at rest (hover states do not count). */
const hasOrangeOutline = (id: number) =>
  screen.getByTestId(`square-${id}`).className.split(/\s+/).some((c) => /^(border|ring|outline)-gold-/.test(c));
const orangeOutlined = () => Array.from({ length: 100 }, (_, id) => id).filter(hasOrangeOutline);
const tagged = () => screen.queryAllByTestId('current-score-tag')
  .map((el) => el.closest('[data-testid^="square-"]')!.getAttribute('data-testid'));

const winner = (squareId: number, period: string) => ({ squareId, period, owner: 'x', amount: 1 }) as unknown as Winner;

describe('squares grid: an orange outline means "yours"', () => {
  const cases: Array<[string, Scores]> = [
    ['before kickoff, no score', { ...noScores, gameStatus: 'pre' }],
    ['before kickoff, the feed says 0-0', { ...noScores, gameStatus: 'pre', current: { home: 0, away: 0 } }],
    ['live at 0-0', live(0, 0)],
    ['live at 13-17', live(13, 17)],
    ['final', { ...live(20, 10), gameStatus: 'post', final: { home: 20, away: 10 } }],
  ];
  it.each(cases)('%s: exactly my squares, paid or not', (_name, scores) => {
    renderGrid(scores);
    expect(orangeOutlined()).toEqual(MINE);
  });

  it('holds for winning squares, mine and other people\'s', () => {
    // 0 and 1 are someone else's; 11 is mine.
    renderGrid(live(0, 0), { winners: [winner(0, 'q1'), winner(1, 'Event'), winner(11, 'half')] });
    expect(orangeOutlined()).toEqual(MINE);
  });

  it('holds when the current-score square is mine', () => {
    renderGrid(live(0, 0), { mine: [50] });
    expect(orangeOutlined()).toEqual([50]);
    expect(tagged()).toEqual(['square-50']);
  });

  it('a guest: squares the host typed under their name are marked, another account\'s are not', () => {
    localStorage.setItem('sbSquaresPlayer', JSON.stringify({
      name: 'pat guest', details: { email: '', phone: '', address: '', notes: '', referral: '' },
    }));
    const squares = Array.from({ length: 100 }, (_, id) => ({
      id,
      owner: id === 5 || id === 6 ? 'Pat Guest' : 'Someone Else',
      isPaid: true,
      ...(id === 6 ? { reservedByUid: 'another-account' } : {}),
    }));
    renderGrid(live(0, 0), { user: null, pool: { squares } as unknown as Partial<GameState> });
    expect(orangeOutlined()).toEqual([5]);
    expect(screen.getByText('Your Squares')).toBeTruthy();
  });

  it('says "yours" to a screen reader, on my squares only', () => {
    renderGrid(live(0, 0));
    expect(screen.getAllByRole('button', { name: /, yours/ })).toHaveLength(MINE.length);
  });
});

describe('squares grid: the current score marks one square', () => {
  it.each([
    ['0-0', live(0, 0), 'square-50'],
    ['13-22', live(13, 22), 'square-11'],
    ['on an unsold square, 1-1', live(1, 1), 'square-33'],
  ] as Array<[string, Scores, string]>)('live at %s', (_name, scores, square) => {
    renderGrid(scores);
    expect(tagged()).toEqual([square]);
    expect(screen.getByText('Current Score')).toBeTruthy();
  });

  it.each([
    ['before kickoff', { ...noScores, gameStatus: 'pre', current: { home: 0, away: 0 } }],
    ['after the final whistle', { ...live(20, 10), gameStatus: 'post', final: { home: 20, away: 10 } }],
  ] as Array<[string, Scores]>)('no mark and no legend entry %s', (_name, scores) => {
    renderGrid(scores);
    expect(tagged()).toEqual([]);
    expect(screen.queryByText('Current Score')).toBeNull();
  });

  it('with four sets of numbers, marks only the set being played', () => {
    const set = { home: HOME, away: AWAY };
    const pool = { numberSets: 4, quarterlyNumbers: { q1: set, q2: set, q3: set, q4: set } } as unknown as Partial<GameState>;
    renderGrid(live(0, 0, { period: 2 }), { pool });
    expect(tagged()).toEqual(['square-50']);
    act(() => screen.getByRole('button', { name: /^Q1 NUMBERS/ }).click());
    expect(tagged()).toEqual([]);
  });
});

describe('currentScoreDigits', () => {
  it('reads the last digit of a live score', () => {
    expect(currentScoreDigits(live(27, 10))).toEqual({ home: 7, away: 0 });
  });
  it('never invents a score', () => {
    expect(currentScoreDigits(undefined)).toBeNull();
    expect(currentScoreDigits({ ...noScores, gameStatus: 'in' })).toBeNull();
  });
  it('works for a hand-scored pool, which has no feed status', () => {
    expect(currentScoreDigits({ ...noScores, current: { home: 0, away: 0 } })).toBeNull();
    expect(currentScoreDigits({ ...noScores, current: { home: 0, away: 3 } })).toEqual({ home: 0, away: 3 });
    expect(currentScoreDigits({ ...noScores, current: { home: 0, away: 0 }, q1: { home: 0, away: 0 } })).toEqual({ home: 0, away: 0 });
    expect(currentScoreDigits({ ...noScores, current: { home: 7, away: 3 }, final: { home: 7, away: 3 } })).toBeNull();
  });
});

describe('setInPlay', () => {
  it('maps the period to the set of numbers in use', () => {
    expect([0, 1, 2, 3, 4, 5].map((period) => setInPlay({ ...noScores, period }))).toEqual(['q1', 'q1', 'q2', 'q3', 'final', 'final']);
    expect(setInPlay({ ...noScores, period: 2, gameStatus: 'post' })).toBe('final');
  });
  it('follows recorded quarter scores in a hand-scored pool, which has no period', () => {
    const s = { home: 0, away: 0 };
    expect(setInPlay({ ...noScores, q1: s })).toBe('q2');
    expect(setInPlay({ ...noScores, q1: s, half: s })).toBe('q3');
    expect(setInPlay({ ...noScores, q1: s, half: s, q3: s })).toBe('final');
  });
});
