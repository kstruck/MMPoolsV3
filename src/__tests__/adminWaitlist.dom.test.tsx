// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// PLAN-WAITLIST-PRIVACY: the commissioner's list comes from the private entries,
// and the buttons remove exactly the people on the screen.
const remove = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
const people = [
  { id: 'e1', name: 'Al', email: 'al@example.com', timestamp: 1 },
  { id: 'e2', name: 'Bo', email: 'bo@example.com', timestamp: 2 },
];
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../components/ui/Toast', () => ({ useToast: () => toast }));
vi.mock('../services/dbService', () => ({
  dbService: new Proxy({
    removeFromWaitlist: remove,
    subscribeToWaitlist: (_id: string, cb: (p: unknown) => void) => { cb(people); return () => undefined; },
  } as Record<string, unknown>, {
    get: (target, name: string) => target[name] ?? (name.startsWith('subscribe') ? () => () => undefined : vi.fn().mockResolvedValue([])),
  }),
}));

import { AdminPanel } from '../components/AdminPanel';

const updateConfig = vi.fn();
beforeEach(() => {
  remove.mockReset().mockResolvedValue(undefined);
  const pool = {
    id: 'p', type: 'SQUARES', name: 'P', costPerSquare: 1, scores: {}, payouts: {}, ruleVariations: {}, branding: {},
    squares: Array.from({ length: 100 }, (_, id) => ({ id, owner: null })),
  };
  render(
    <MemoryRouter initialEntries={['/admin/p?tab=players']}>
      <AdminPanel gameState={pool as never} updateConfig={updateConfig} updateScores={vi.fn()} generateNumbers={vi.fn()} resetGame={vi.fn()}
        onBack={vi.fn()} onShare={vi.fn()} checkSlugAvailable={() => true} checkNameAvailable={() => true} currentUser={null} />
    </MemoryRouter>,
  );
});
afterEach(cleanup);

it('shows the private entries and removes one person, or everybody on the screen', async () => {
  expect(screen.getByText('al@example.com')).toBeTruthy();
  fireEvent.click(screen.getAllByTitle('Remove from waitlist')[1]);
  await waitFor(() => expect(remove).toHaveBeenLastCalledWith('p', ['e2']));
  fireEvent.click(screen.getByText('Clear List'));
  await waitFor(() => expect(remove).toHaveBeenLastCalledWith('p', ['e1', 'e2']));
  expect(updateConfig).not.toHaveBeenCalled();
});

it('says so when nobody was removed', async () => {
  remove.mockRejectedValue(new Error('offline'));
  fireEvent.click(screen.getByText('Clear List'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('was not changed')));
});
