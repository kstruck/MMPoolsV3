// @vitest-environment jsdom
//
// A pool page must not be torn down when the app's public pool list changes.
//
// `PoolRoute` subscribed to its pool in an effect keyed on `[id, pools]`.
// `pools` is the app-wide list of PUBLIC pools and gets a new identity whenever
// any of them changes. A private pool is never in that list, so each change put
// the page back to "Loading Pool...", unmounted the dashboard, and threw away
// whatever the member had typed. `AdminRoute` had the same bug (2026-11-17, see
// adminRouteSubscription.dom.test.tsx).

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';

const subscribe = vi.fn();
const unsubscribe = vi.fn();
let emit: (pool: unknown) => void = () => {};

vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {}, storage: {} }));
vi.mock('../services/dbService', () => ({
  dbService: {
    subscribeToPool: (id: string, cb: (pool: unknown) => void) => {
      subscribe(id);
      emit = cb;
      return () => unsubscribe(id);
    },
    subscribeToWinners: () => () => {},
  },
}));
vi.mock('../services/shareTrackingService', () => ({ shareTrackingService: { recordClick: vi.fn() } }));
vi.mock('../components/NFLPoolDashboard/NFLPoolDashboard', () => ({
  NFLPoolDashboard: ({ pool }: { pool: { name?: string } }) => (
    <div>
      <p data-testid="pool-name">{pool.name}</p>
      <input aria-label="note" defaultValue="" />
    </div>
  ),
}));
vi.mock('../components/BracketPoolDashboard/BracketPoolDashboard', () => ({ BracketPoolDashboard: () => null }));
vi.mock('../components/PropsPoolDashboard/PropsPoolDashboard', () => ({ PropsPoolDashboard: () => null }));
vi.mock('../components/PlayoffPool/PlayoffDashboard', () => ({ PlayoffDashboard: () => null }));
vi.mock('../components/Grid', () => ({ Grid: () => null }));
vi.mock('../components/AICommissioner', () => ({ AICommissioner: () => null }));
vi.mock('../components/AuditLog', () => ({ AuditLog: () => null }));
vi.mock('../components/billing/PaymentSuccessBanner', () => ({ PaymentSuccessBanner: () => null }));
vi.mock('../components/billing/AddonUpgradeButton', () => ({ AddonUpgradeButton: () => null }));
vi.mock('../components/Header', () => ({ Header: () => null }));
vi.mock('../components/Footer', () => ({ Footer: () => null }));
vi.mock('../components/modals', () => ({ ShareModal: () => null, AuthModal: () => null }));
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }) }));

import { PoolRoute } from '../components/routes/PoolRoute';
import type { Pool, User } from '../types';

const MEMBER = { id: 'member-1', name: 'Member' } as User;
const pool = (id: string, name: string, isPublic: boolean) =>
  ({ id, type: 'NFL_PICKEM', name, isPublic, ownerId: 'owner-1', participantIds: ['member-1'], settings: {} }) as unknown as Pool;

const GoTo = ({ to }: { to: string }) => {
  const navigate = useNavigate();
  return <button onClick={() => navigate(to)}>go</button>;
};
const route = (pools: Pool[]) => (
  <MemoryRouter initialEntries={['/pool/private-1']}>
    <GoTo to="/pool/private-2" />
    <Routes>
      <Route
        path="/pool/:id"
        element={<PoolRoute user={MEMBER} pools={pools} isLoading={false} onOpenAuth={() => {}} onLogout={() => {}} onCreatePool={() => {}} />}
      />
    </Routes>
  </MemoryRouter>
);

beforeEach(() => {
  subscribe.mockClear();
  unsubscribe.mockClear();
});
afterEach(cleanup);

describe('PoolRoute — a change to the public pool list does not reload a private pool page', () => {
  it('keeps what the member typed, and one subscription', () => {
    const { rerender, getByLabelText, getByTestId, queryByText } = render(route([]));
    act(() => emit(pool('private-1', 'Private', false)));
    const input = getByLabelText('note') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'half-typed' } });

    rerender(route([pool('public-9', 'Some other pool', true)]));

    expect(queryByText('Loading Pool...')).toBeNull();
    expect(getByLabelText('note')).toBe(input);
    expect(input.value).toBe('half-typed');
    expect(subscribe).toHaveBeenCalledTimes(1);

    // The pool's own changes still arrive, through that same subscription.
    act(() => emit(pool('private-1', 'Renamed', false)));
    expect(getByTestId('pool-name').textContent).toBe('Renamed');
  });

  it('still subscribes again when the member opens a different pool', () => {
    const { getByText, getByTestId } = render(route([]));
    act(() => emit(pool('private-1', 'First', false)));
    fireEvent.click(getByText('go'));
    expect(unsubscribe).toHaveBeenCalledWith('private-1');
    expect(subscribe).toHaveBeenLastCalledWith('private-2');
    act(() => emit(pool('private-2', 'Second', false)));
    expect(getByTestId('pool-name').textContent).toBe('Second');
  });
});
