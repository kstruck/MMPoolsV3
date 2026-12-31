/**
 * `dbService.fetchMyNFLEntriesFromServer` — the one-off server read a pick link
 * waits for. It is two reads (the `ownerUid` query, then entry #1 by id), and a
 * submit can land between them. The rows it returns REPLACE what the
 * subscription holds, so they must never be older than that.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getDocsFromServer = vi.fn();
const getDocFromServer = vi.fn();
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  collection: () => ({}), doc: () => ({}), query: () => ({}), where: () => ({}),
  getDocsFromServer: () => getDocsFromServer(),
  getDocFromServer: () => getDocFromServer(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn() }));
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));

const rows = (...list: Array<Record<string, unknown> & { id: string }>) => ({
  docs: list.map(({ id, ...data }) => ({ id, data: () => data })),
});
const entry = (data: Record<string, unknown> | null) => ({ exists: () => data !== null, data: () => data });
const read = async () => (await import('../services/dbService')).dbService.fetchMyNFLEntriesFromServer('p1', 'u1');

describe('fetchMyNFLEntriesFromServer', () => {
  beforeEach(() => { getDocsFromServer.mockReset(); getDocFromServer.mockReset(); });

  it('needs one read when the query already holds entry #1', async () => {
    getDocsFromServer.mockResolvedValueOnce(rows({ id: 'u1', ownerUid: 'u1', picks: { g: 'SF' } }));
    expect(await read()).toEqual([{ id: 'u1', ownerUid: 'u1', picks: { g: 'SF' } }]);
    expect(getDocFromServer).not.toHaveBeenCalled();
  });

  it('adds an entry #1 that has no ownerUid', async () => {
    getDocsFromServer.mockResolvedValueOnce(rows({ id: 'u1__e2', ownerUid: 'u1' }));
    getDocFromServer.mockResolvedValueOnce(entry({ picks: { g: 'SF' } }));
    expect(await read()).toEqual([{ id: 'u1', picks: { g: 'SF' } }, { id: 'u1__e2', ownerUid: 'u1' }]);
    expect(getDocsFromServer).toHaveBeenCalledTimes(1);
  });

  it('reads the query again when entry #1 was submitted between the two reads', async () => {
    getDocsFromServer
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows({ id: 'u1', ownerUid: 'u1', picks: { g: 'SF' } }));
    getDocFromServer.mockResolvedValueOnce(entry({ ownerUid: 'u1', picks: { g: 'SF' } }));
    expect(await read()).toEqual([{ id: 'u1', ownerUid: 'u1', picks: { g: 'SF' } }]);
    expect(getDocsFromServer).toHaveBeenCalledTimes(2);
  });

  it('keeps the entry #1 it just read when the second query still lacks it', async () => {
    getDocsFromServer.mockResolvedValue(rows());
    getDocFromServer.mockResolvedValueOnce(entry({ ownerUid: 'u1', picks: { g: 'SF' } }));
    expect(await read()).toEqual([{ id: 'u1', ownerUid: 'u1', picks: { g: 'SF' } }]);
  });

  it('returns no rows for a member with no entry (a refused read), and fails on any other error', async () => {
    getDocsFromServer.mockResolvedValue(rows());
    getDocFromServer.mockRejectedValueOnce({ code: 'permission-denied' });
    expect(await read()).toEqual([]);
    getDocFromServer.mockRejectedValueOnce({ code: 'unavailable' });
    await expect(read()).rejects.toEqual({ code: 'unavailable' });
  });
});
