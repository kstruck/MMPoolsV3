import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The browser keeps a cache of what it read. After the lock it may hold only the
 * player's own entries, and a listener gets that cache first. If the page took it
 * for the whole pool, every player would be first and the champion.
 */
const onSnapshot = vi.hoisted(() => vi.fn());
vi.mock('../firebase', () => ({ db: {}, functions: {}, auth: {}, storage: {} }));
vi.mock('firebase/firestore', async (original) => ({
    ...(await original<object>()),
    collection: vi.fn(() => ({})), query: vi.fn(() => ({})), where: vi.fn(), orderBy: vi.fn(), onSnapshot,
}));

import { dbService } from './dbService';

type Emit = (snap: unknown) => void;
const snap = (ids: string[], fromCache: boolean, changed = ids.length) => ({
    docs: ids.map((id) => ({ id, data: () => ({ score: 0 }) })),
    metadata: { fromCache },
    docChanges: () => Array(changed).fill({}),
});
const idsOf = (seen: ReturnType<typeof vi.fn>) => seen.mock.calls.map(([rows]) => rows.map((r: { id: string }) => r.id));

describe('subscribeToBracketEntries', () => {
    beforeEach(() => onSnapshot.mockReset());

    it('for the whole pool, waits for the server and skips the cache', () => {
        const seen = vi.fn();
        dbService.subscribeToBracketEntries('p', seen);
        const emit = onSnapshot.mock.calls[0][2] as Emit;
        emit(snap(['mine'], true));
        expect(seen).not.toHaveBeenCalled();
        emit(snap(['mine', 'theirs'], false, 0)); // the server confirms; also with no change to a document
        emit(snap(['mine', 'theirs'], true, 0)); // offline for a moment: nothing new to show
        emit(snap(['mine', 'theirs', 'late'], false, 1));
        expect(idsOf(seen)).toEqual([['mine', 'theirs'], ['mine', 'theirs', 'late']]);
    });

    it("shows a person's own entries from the cache at once", () => {
        const seen = vi.fn();
        dbService.subscribeToBracketEntries('p', seen, 'me');
        (onSnapshot.mock.calls[0][2] as Emit)(snap(['mine'], true));
        expect(idsOf(seen)).toEqual([['mine']]);
    });
});
