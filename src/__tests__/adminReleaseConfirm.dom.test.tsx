// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// 2026-12-25: one stray tap on a phone released ten squares minutes before
// kickoff. Nothing is taken from a player until the commissioner says yes in
// the REAL confirm dialog, so the dialog is not mocked here.
const db = vi.hoisted(() => ({ releaseSquares: vi.fn(), markSquarePaid: vi.fn(), deletePropCard: vi.fn(), updatePropCard: vi.fn() }));
const cards = [
  { id: 'c1', userId: 'u1', userName: 'Bo', isPaid: false, answers: {} },
  { id: 'c2', userId: 'u1', userName: 'Bo', isPaid: false, answers: {} },
];
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../services/dbService', () => ({
  dbService: new Proxy({
    ...db,
    subscribeToAllPropCards: (_id: string, cb: (c: unknown) => void) => { cb(cards); return () => undefined; },
  } as Record<string, unknown>, {
    get: (target, name: string) => target[name] ?? (name.startsWith('subscribe') ? () => () => undefined : vi.fn().mockResolvedValue([])),
  }),
}));

import { AdminPanel } from '../components/AdminPanel';
import { ToastProvider } from '../components/ui/Toast';

const panel = (owner80: string) => {
  const pool = {
    id: 'p', type: 'SQUARES', name: 'P', costPerSquare: 5, scores: {}, payouts: {}, ruleVariations: {}, branding: {},
    props: { enabled: true, cost: 1, questions: [] },
    squares: Array.from({ length: 100 }, (_, id) => ({ id, owner: id === 7 ? 'Al' : id === 80 ? owner80 : null, isPaid: id === 7 })),
  };
  return (
    <ToastProvider>
      <MemoryRouter initialEntries={['/admin/p?tab=players']}>
        <AdminPanel gameState={pool as never} updateConfig={vi.fn()} updateScores={vi.fn()} generateNumbers={vi.fn()} resetGame={vi.fn()}
          onBack={vi.fn()} onShare={vi.fn()} checkSlugAvailable={() => true} checkNameAvailable={() => true} currentUser={null} />
      </MemoryRouter>
    </ToastProvider>
  );
};
let view: ReturnType<typeof render>;
beforeEach(() => {
  Object.values(db).forEach(fn => fn.mockReset().mockResolvedValue({ success: true }));
  view = render(panel('Al'));
});
afterEach(cleanup);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const openAl = () => fireEvent.click(screen.getByText('Al'));
// The tab bar has a "Side Hustle" too; the player list's own switch is the last one.
const openBo = () => { fireEvent.click(screen.getAllByRole('button', { name: 'Side Hustle' }).at(-1)!); fireEvent.click(screen.getByText('Bo')); };

it('removing a player asks first, and Keep releases nothing', async () => {
  openAl();
  fireEvent.click(button(/Remove Player & Release All Squares/));
  expect(screen.getByRole('dialog').textContent).toMatch(/Remove Al\?.*all 2 of their squares/);
  expect(db.releaseSquares).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(button('Keep')); });
  expect(db.releaseSquares).not.toHaveBeenCalled();

  fireEvent.click(button(/Remove Player & Release All Squares/));
  await act(async () => { fireEvent.click(button('Release all squares')); });
  expect(db.releaseSquares).toHaveBeenCalledExactlyOnceWith('p', { ownerName: 'Al' });
});

it('releasing one square asks first', async () => {
  openAl();
  fireEvent.click(button('Release square #80'));
  expect(db.releaseSquares).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(button('Release square')); });
  expect(db.releaseSquares).toHaveBeenCalledExactlyOnceWith('p', { squareIds: [80], expectedOwner: 'Al' });
});

it('names the player from the question, and says so when the server finds a new owner', async () => {
  db.releaseSquares.mockRejectedValue({ code: 'functions/failed-precondition' });
  openAl();
  fireEvent.click(button('Release square #80'));
  view.rerender(panel('Cy'));
  await act(async () => { fireEvent.click(button('Release square')); });
  expect(db.releaseSquares).toHaveBeenCalledExactlyOnceWith('p', { squareIds: [80], expectedOwner: 'Al' });
  expect(await screen.findByText(/no longer belongs to Al/)).toBeTruthy();
});

it('deleting one card, or a whole Side Hustle player, asks first', async () => {
  openBo();
  fireEvent.click(button('Delete card #1'));
  expect(db.deletePropCard).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(button('Delete card')); });
  expect(db.deletePropCard).toHaveBeenCalledExactlyOnceWith('p', 'c1');

  db.deletePropCard.mockClear();
  // The closing dialog can still be fading out, so wait for it to go.
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(button(/Remove Player & Delete All Cards/));
  expect(db.deletePropCard).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(button('Delete all cards')); });
  expect(db.deletePropCard.mock.calls).toEqual([['p', 'c1'], ['p', 'c2']]);
});

it('a second tap during a slow save does not undo the first', async () => {
  let finish = () => {};
  db.markSquarePaid.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  openAl();
  const paid = button('Mark square #80 paid') as HTMLButtonElement;
  fireEvent.click(paid);
  expect(paid.disabled).toBe(true);
  fireEvent.click(paid);
  expect(db.markSquarePaid).toHaveBeenCalledExactlyOnceWith('p', [80], true);
  await act(async () => finish());
  expect(paid.disabled).toBe(false);
});

it('says so when a payment change was not saved', async () => {
  db.markSquarePaid.mockRejectedValue(new Error('offline'));
  openAl();
  fireEvent.click(button('Mark square #80 paid'));
  expect(await screen.findByText(/payment change was not saved/)).toBeTruthy();
});
