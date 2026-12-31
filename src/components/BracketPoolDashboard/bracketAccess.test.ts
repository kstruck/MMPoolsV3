import { describe, expect, it } from 'vitest';
import type { User } from '../../types';
import { chosenLockAt, entryScope, publishUpdate, underEntryLimit } from './bracketAccess';
import { nextTournamentYear } from '../../config/season';

const user = (id: string, role = 'MEMBER') => ({ id, role } as unknown as User);
const pool = (status: string) => ({ status, ownerId: 'owner', managerUid: 'manager', participantIds: ['player'] }) as never;

describe('entryScope', () => {
    it.each(['DRAFT', 'OPEN', 'FINAL'])('%s: only a super admin asks for every bracket', (status) => {
        expect(entryScope(pool(status), user('player'))).toBe('own');
        expect(entryScope(pool(status), user('owner'))).toBe('own');
        expect(entryScope(pool(status), user('admin', 'SUPER_ADMIN'))).toBe('all');
    });
    it.each(['LOCKED', 'LIVE', 'COMPLETED'])('%s: the people of the pool see every bracket', (status) => {
        for (const id of ['player', 'owner', 'manager']) expect(entryScope(pool(status), user(id))).toBe('all');
        expect(entryScope(pool(status), user('stranger'))).toBe('own');
    });
    it('a visitor who is not signed in asks for nothing', () => {
        expect(entryScope(pool('LOCKED'), null)).toBe('none');
    });
});

describe('underEntryLimit', () => {
    it.each([-1, 0, undefined, null])('%s is no limit', (limit) => expect(underEntryLimit(40, limit)).toBe(true));
    it('a limit of 2 stops the third bracket', () => {
        expect(underEntryLimit(1, 2)).toBe(true);
        expect(underEntryLimit(2, 2)).toBe(false);
    });
});

describe('chosenLockAt', () => {
    it('a time from the tournament is not a choice, also when another time was saved before', () => {
        expect(chosenLockAt(500, undefined, [500, 900])).toBeUndefined();
        expect(chosenLockAt(500, 300, [undefined, 500])).toBeUndefined();
    });
    it('a time that the commissioner typed or saved is a choice', () => {
        expect(chosenLockAt(300, undefined, [500, 500])).toBe(300);
        expect(chosenLockAt(undefined, 300, [undefined, undefined])).toBe(300);
        expect(chosenLockAt(undefined, 0, [undefined, undefined])).toBeUndefined();
    });
});

describe('publishUpdate', () => {
    it('takes the tournament time when the commissioner set none', () => {
        expect(publishUpdate(0, 500, 100)).toEqual({ status: 'OPEN', lockAt: 500 });
    });
    it("keeps the commissioner's own time", () => {
        expect(publishUpdate(300, 500, 100)).toEqual({ status: 'OPEN', lockAt: 300 });
    });
    it('refuses a time that has passed', () => {
        expect(publishUpdate(undefined, 100, 100)).toBeNull();
    });
    it('still publishes when nobody knows the time yet, and replaces an old time', () => {
        expect(publishUpdate(undefined, undefined, 100)).toEqual({ status: 'OPEN', lockAt: 0 });
    });
});

it('the wizard offers the next tournament', () => {
    expect(nextTournamentYear(new Date(2026, 11, 30))).toBe(2027);
    expect(nextTournamentYear(new Date(2027, 2, 14))).toBe(2027);
    expect(nextTournamentYear(new Date(2027, 4, 1))).toBe(2028);
});
