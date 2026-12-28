// @vitest-environment jsdom
//
// The invitation page (`/join/:poolId`) and the pools it does not enroll.
// Before this fix the main button called the NFL join for every pool type.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

const joinNFLPool = vi.fn(async (_poolId: string) => {});
const navigate = vi.fn();
const openAuth = vi.fn();
let poolToServe: unknown = null;

vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../services/dbService', () => ({
  dbService: {
    subscribeToPool: (_id: string, cb: (pool: unknown) => void) => { cb(poolToServe); return () => {}; },
    joinNFLPool: (id: string) => joinNFLPool(id),
  },
}));
vi.mock('../components/Header', () => ({ Header: () => null }));
vi.mock('../components/Footer', () => ({ Footer: () => null }));
vi.mock('../components/PayoutsPanel', () => ({ PayoutsPanel: () => null }));
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock('react-router', async (orig) => ({ ...(await orig<typeof import('react-router')>()), useNavigate: () => navigate }));

import { JoinPool } from '../components/JoinPool';
import { joinsOnJoinPage } from '../utils/joinTarget';
import type { User } from '../types';

const USER = { id: 'u1', name: 'Bob' } as User;
const pool = (type: string | undefined, over: Record<string, unknown> = {}) => ({
  id: 'p1', ...(type ? { type } : {}), name: 'Test pool', managerName: 'Sam', status: 'OPEN',
  participantIds: ['a', 'b'], settings: { entryFee: 25, maxStrikes: 1 }, squares: [], payouts: {}, ruleVariations: {},
  ...over,
});
const show = (user: User | null) =>
  render(
    <MemoryRouter initialEntries={['/join/p1']}>
      <Routes>
        <Route path="/join/:poolId" element={<JoinPool user={user} onOpenAuth={openAuth} onLogout={() => {}} onCreatePool={() => {}} />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => { poolToServe = null; joinNFLPool.mockClear(); navigate.mockClear(); openAuth.mockClear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); });

const NOT_HERE = ['SQUARES', 'BRACKET', 'PROPS', 'NFL_PLAYOFFS'];
const HERE = ['NFL_PICKEM', 'NFL_SURVIVOR', 'NFL_MARGIN'];

describe('joinsOnJoinPage', () => {
  it.each(HERE)('%s is joined on the invitation page', (type) => { expect(joinsOnJoinPage({ type })).toBe(true); });
  it.each(NOT_HERE)('%s is not', (type) => { expect(joinsOnJoinPage({ type })).toBe(false); });
  it('a pool with no type (an old Squares pool), an unknown type, null and undefined are not', () => {
    for (const p of [{}, { type: 'SOMETHING_NEW' }, { type: 7 }, null, undefined]) expect(joinsOnJoinPage(p)).toBe(false);
  });
});

describe('the invitation page for a pool that is not an NFL season pool', () => {
  it.each(NOT_HERE)('%s, signed in: the button opens the pool page and never calls the NFL join', async (type) => {
    poolToServe = pool(type);
    show(USER);
    expect(screen.queryByRole('button', { name: /accept invitation/i })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /open the pool/i })); });
    expect(navigate).toHaveBeenCalledWith('/pool/p1');
    expect(joinNFLPool).not.toHaveBeenCalled();
  });

  it.each(NOT_HERE)('%s, signed out: one button to the pool page, and no sign-in is asked for here', async (type) => {
    poolToServe = pool(type);
    show(null);
    expect(screen.queryByRole('button', { name: /create free account/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /sign in to join/i })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /open the pool/i })); });
    expect(navigate).toHaveBeenCalledWith('/pool/p1');
    expect(openAuth).not.toHaveBeenCalled();
    expect(joinNFLPool).not.toHaveBeenCalled();
  });

  it('an old pool with no type is treated as Squares', async () => {
    poolToServe = pool(undefined);
    show(USER);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /open the pool/i })); });
    expect(joinNFLPool).not.toHaveBeenCalled();
  });

  it('a join remembered from before sign-in does not enroll the player through the NFL join', async () => {
    sessionStorage.setItem('pendingJoin:p1', '1');
    poolToServe = pool('SQUARES');
    await act(async () => { show(USER); });
    expect(joinNFLPool).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/pool/p1');
  });

  it('a member still gets the dashboard button', () => {
    poolToServe = pool('BRACKET', { participantIds: ['u1'] });
    show(USER);
    expect(screen.getByRole('button', { name: /enter pool dashboard/i })).toBeTruthy();
  });
});

describe('the invitation page for an NFL season pool is unchanged', () => {
  it.each(HERE)('%s, signed in: Accept Invitation calls the NFL join, then opens the pool', async (type) => {
    poolToServe = pool(type);
    show(USER);
    expect(screen.queryByRole('button', { name: /open the pool/i })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /accept invitation/i })); });
    expect(joinNFLPool).toHaveBeenCalledWith('p1');
    expect(navigate).toHaveBeenCalledWith('/pool/p1');
  });

  it.each(HERE)('%s, signed out: both doors are shown and the join waits for sign-in', async (type) => {
    poolToServe = pool(type);
    show(null);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /create free account/i })); });
    expect(openAuth).toHaveBeenCalledWith('register');
    expect(sessionStorage.getItem('pendingJoin:p1')).toBe('1');
    expect(joinNFLPool).not.toHaveBeenCalled();
  });

  it('a join remembered from before sign-in is finished', async () => {
    sessionStorage.setItem('pendingJoin:p1', '1');
    poolToServe = pool('NFL_PICKEM');
    await act(async () => { show(USER); });
    expect(joinNFLPool).toHaveBeenCalledWith('p1');
  });
});
