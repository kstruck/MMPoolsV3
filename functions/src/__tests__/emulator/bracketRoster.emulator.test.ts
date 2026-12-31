import { beforeAll, describe, expect, it } from 'vitest';
import * as admin from 'firebase-admin';
import ftest from 'firebase-functions-test';
import './setup';
import { getBracketRoster } from '../../bracketRoster';

/**
 * PLAN-BRACKET-LAUNCH-BUGS, bug 2. A commissioner sees who entered and who paid,
 * and never a pick: this callable is their only view of the entries before the lock.
 */
const db = admin.firestore();
const call = ftest().wrap(getBracketRoster);
const POOL = 'roster-bracket';
const NFL = 'roster-nfl';

const ask = (uid: string, poolId = POOL, role = 'MEMBER') =>
    call({ data: { poolId }, auth: { uid, token: { role } } } as never) as Promise<{ entries: Record<string, unknown>[] }>;

beforeAll(async () => {
    const people = { ownerId: 'r-owner', managerUid: 'r-manager', participantIds: ['r-player'] };
    await db.doc(`pools/${POOL}`).set({ type: 'BRACKET', status: 'OPEN', ...people });
    await db.doc(`pools/${NFL}`).set({ type: 'NFL_PICKEM', status: 'OPEN', ...people });
    for (const uid of ['r-owner', 'r-manager', 'r-player', 'r-stranger', 'r-demoted']) await db.doc(`users/${uid}`).set({ role: 'MEMBER' });
    await db.doc('users/r-admin').set({ role: 'SUPER_ADMIN' });
    await db.doc(`pools/${POOL}/entries/e1`).set({
        id: 'e1', poolId: POOL, ownerUid: 'r-player', name: 'Secret Bracket', status: 'SUBMITTED',
        paidStatus: 'PAID', paymentMethod: 'Venmo', score: 0, createdAt: 1, updatedAt: 2,
        picks: { 'R6-CHAMP-1': 'Duke' }, tieBreakerPrediction: 141, somethingNew: 'must not leak',
    });
});

describe('getBracketRoster', () => {
    it.each([['r-owner', 'MEMBER'], ['r-manager', 'MEMBER'], ['r-admin', 'SUPER_ADMIN']])('%s gets names and payments, and no picks', async (uid, role) => {
        expect((await ask(uid, POOL, role)).entries).toEqual([{
            id: 'e1', poolId: POOL, ownerUid: 'r-player', name: 'Secret Bracket', status: 'SUBMITTED',
            paidStatus: 'PAID', paymentMethod: 'Venmo', score: 0, createdAt: 1, updatedAt: 2,
        }]);
    });

    it.each([['r-player', 'MEMBER'], ['r-stranger', 'MEMBER'], ['r-demoted', 'SUPER_ADMIN']])('%s is refused', async (uid, role) => {
        await expect(ask(uid, POOL, role)).rejects.toMatchObject({ code: 'permission-denied' });
    });

    it('refuses an NFL pool and a pool that is not there', async () => {
        await expect(ask('r-owner', NFL)).rejects.toMatchObject({ code: 'failed-precondition' });
        await expect(ask('r-owner', 'no-such-pool')).rejects.toMatchObject({ code: 'not-found' });
    });
});
