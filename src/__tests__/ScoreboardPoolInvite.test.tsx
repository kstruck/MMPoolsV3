// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Scoreboard } from '../components/Scoreboard';
import { ScoreboardPoolInvite } from '../components/ScoreboardPoolInvite';

const state = vi.hoisted(() => ({
    free: true, squares: true, open: true,
    scores: vi.fn(async () => ({ events: [], monthsFailed: 0 })),
}));
vi.mock('../hooks/useSquaresFreeOffer', () => ({ useSquaresFreeOffer: () => state.free }));
vi.mock('../config/season', () => ({ SQUARES_FREE_PROMO: true }));
vi.mock('../utils/auth', () => ({
    canAccessPoolCreation: () => state.open,
    canAccessSquaresCreation: () => state.squares,
}));
vi.mock('../components/Header', () => ({ Header: () => null }));
vi.mock('../components/Footer', () => ({ Footer: () => null }));
vi.mock('../help/publish', () => ({ HelpRoutePublisher: () => null }));
vi.mock('../constants', () => ({ getTeamLogo: vi.fn() }));
vi.mock('../services/espnScoreboardWindow', () => ({ fetchScoreboardWindow: state.scores }));

const props = { user: null, onCreatePool: vi.fn(), onCreateSquaresPool: vi.fn() };
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    state.open = state.free = state.squares = true;
});

it('routes each action separately and retires the free offer on an open tab', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T23:59:59-07:00'));
    const invite = <ScoreboardPoolInvite {...props} />;
    const { rerender } = render(invite);
    fireEvent.click(screen.getByText(/Host a Squares pool free/));
    expect(props.onCreateSquaresPool).toHaveBeenCalledOnce();
    expect(props.onCreatePool).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText(/Host a Squares pool free/)).toBeNull();
    fireEvent.click(screen.getByText('Create a football pool'));
    expect(props.onCreatePool).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([
        '/nfl-survivor/', '/nfl-pickem/', '/football-squares-generator/', '/football-squares-payout-calculator/',
    ]);
    state.open = false;
    rerender(<ScoreboardPoolInvite {...props} />);
    expect(screen.queryByText('Create a football pool')).toBeNull();
});

it('requires both live free pricing and Squares access', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21'));
    state.free = false;
    const { rerender } = render(<ScoreboardPoolInvite {...props} />);
    expect(screen.queryByText(/Host a Squares pool free/)).toBeNull();
    state.free = true;
    state.squares = false;
    rerender(<ScoreboardPoolInvite {...props} />);
    expect(screen.queryByText(/Host a Squares pool free/)).toBeNull();
});

it('keeps refresh controls and shows the invitation only on football tabs', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ events: [] }) })));
    await act(async () => { render(<Scoreboard {...props} onOpenAuth={vi.fn()} onLogout={vi.fn()} />); });
    expect(screen.getByText('Create a football pool')).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(state.scores).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(state.scores).toHaveBeenCalledTimes(2);
    const click = async (name: string) => act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
    await click('Refresh');
    expect(state.scores).toHaveBeenCalledTimes(3);
    await click('NCAA Basketball');
    expect(screen.queryByText('Create a football pool')).toBeNull();
    await click('College Football');
    expect(screen.getByText('Create a football pool')).toBeTruthy();
});
