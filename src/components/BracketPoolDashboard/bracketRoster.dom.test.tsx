// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BracketPool, User } from '../../types';

/**
 * Before the lock a commissioner's payment list is a copy that nothing updates.
 * A payment made on an old copy can undo another manager's payment, so the
 * controls work only while the copy is the answer to the latest request.
 */
const db = vi.hoisted(() => ({ getBracketRoster: vi.fn(), subscribeToBracketEntries: vi.fn(), getAllUsers: vi.fn() }));
vi.mock('../../services/dbService', () => ({ dbService: db }));

import { PaymentLedger } from './PaymentLedger';
import { useBracketEntries } from './useBracketEntries';

const owner = { id: 'owner', role: 'MEMBER' } as unknown as User;
const pool = { id: 'p', status: 'OPEN', ownerId: 'owner', name: 'P', entryCount: 1, settings: { entryFee: 20 } } as unknown as BracketPool;
const row = { id: 'e1', poolId: 'p', ownerUid: 'u1', name: 'Hoops', status: 'SUBMITTED', paidStatus: 'UNPAID', score: 0, createdAt: 1, updatedAt: 1 } as never;

beforeEach(() => {
    vi.clearAllMocks();
    db.subscribeToBracketEntries.mockImplementation((_id: string, cb: (rows: unknown[]) => void) => { cb([]); return () => {}; });
});
afterEach(cleanup);

describe('the commissioner list', () => {
    const open = (tab: string | null) => renderHook(({ tab }) => useBracketEntries(pool, owner, tab), { initialProps: { tab } });

    it('is not read on a tab that does not show it', () => {
        open(null);
        expect(db.getBracketRoster).not.toHaveBeenCalled();
    });

    it('is old again when the tab is opened a second time, until the new answer is here', async () => {
        db.getBracketRoster.mockResolvedValueOnce([row]);
        const { result, rerender } = open('ledger');
        await waitFor(() => expect(result.current.rosterCurrent).toBe(true));

        let answer: (rows: unknown[]) => void = () => {};
        db.getBracketRoster.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
        rerender({ tab: null });
        rerender({ tab: 'ledger' });
        expect(result.current.rosterCurrent).toBe(false);
        expect(result.current.roster).toHaveLength(1); // still shown
        await act(async () => answer([row]));
        expect(result.current.rosterCurrent).toBe(true);
    });

    it('stays old after a failed read, and "try again" can fix it', async () => {
        db.getBracketRoster.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([row]);
        const { result } = open('ledger');
        await waitFor(() => expect(result.current.rosterFailed).toBe(true));
        expect(result.current.rosterCurrent).toBe(false);
        act(() => result.current.refreshRoster());
        await waitFor(() => expect(result.current.rosterCurrent).toBe(true));
        expect(result.current.rosterFailed).toBe(false);
    });
});

describe('PaymentLedger on an old list', () => {
    const ledger = (isCurrent: boolean) => (
        <PaymentLedger pool={pool} entries={[row]} userNames={{ u1: 'Pat' }} canReadUsers={false} onChanged={() => {}} isCurrent={isCurrent} />
    );

    it('turns payments off, and Cancel in an open delete dialog still works', () => {
        const { rerender } = render(ledger(true));
        fireEvent.click(screen.getByTitle('Delete entry'));
        rerender(ledger(false));
        const off = (name: string) => screen.getByRole('button', { name }).matches(':disabled');
        expect(off('Mark Paid')).toBe(true);
        expect(off('Mark All Paid')).toBe(true);
        expect(off('Delete')).toBe(true);
        expect(off('Cancel')).toBe(false);
        expect(db.getAllUsers).not.toHaveBeenCalled(); // a commissioner may not read `users`
    });
});
