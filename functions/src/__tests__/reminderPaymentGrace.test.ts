import { describe, it, expect, vi, beforeEach } from 'vitest';
import type * as admin from 'firebase-admin';
import type { GameState, Square } from '../types';

// The two stores the payment check reads besides the pool itself. Mocked so the
// test drives `checkPaymentReminders` end to end with no emulator.
const privateEmails = vi.hoisted(() => ({ map: new Map<number, { email: string }>() }));
vi.mock('../squarePrivate', () => ({
    getSquarePrivateMap: async () => privateEmails.map,
    getSquareEmails: async () => [],
}));
vi.mock('../emailPrefs', () => ({
    isOptedOut: async () => false,
    getPrefs: async () => ({ categories: {} }),
    buildUnsubUrl: async () => 'https://example.test/unsub',
}));

import { unpaidSquaresPastGrace, checkPaymentReminders } from '../reminders';

/**
 * The squares payment reminder honours its grace period.
 *
 * `reminders.payment.graceMinutes` was stored and shown in the wizard but never
 * read. A reminder went out on the first run after a claim: on a live pool,
 * six squares claimed at 16:13 and 16:15 UTC drew "6 Unpaid Squares" at 16:21.
 */

const MIN = 60 * 1000;
const NOW = Date.parse('2026-12-25T16:21:03Z');

const sq = (id: number, over: Partial<Square> = {}): Square =>
    ({ id, owner: 'Pat', isPaid: false, claimedAt: NOW - 120 * MIN, reservedAt: null, ...over } as Square);

describe('unpaidSquaresPastGrace', () => {
    it('the live case: squares claimed 6 and 8 minutes ago are not reminded under a 60-minute grace', () => {
        const squares = [
            ...[1, 2, 3, 4, 5].map(id => sq(id, { claimedAt: Date.parse('2026-12-25T16:13:00Z') })),
            sq(6, { claimedAt: Date.parse('2026-12-25T16:15:00Z') }),
        ];
        expect(unpaidSquaresPastGrace(squares, 60, NOW)).toEqual([]);
    });

    it('the same squares are reminded once the grace period is over', () => {
        const squares = [sq(1, { claimedAt: NOW - 61 * MIN }), sq(2, { claimedAt: NOW - 60 * MIN })];
        expect(unpaidSquaresPastGrace(squares, 60, NOW).map(s => s.id)).toEqual([1, 2]);
    });

    it('one minute short of the grace period is still inside it', () => {
        expect(unpaidSquaresPastGrace([sq(1, { claimedAt: NOW - 59 * MIN })], 60, NOW)).toEqual([]);
    });

    it('counts only the squares past grace when a pool has both', () => {
        const squares = [sq(1, { claimedAt: NOW - 5 * MIN }), sq(2, { claimedAt: NOW - 3 * 60 * MIN })];
        expect(unpaidSquaresPastGrace(squares, 60, NOW).map(s => s.id)).toEqual([2]);
    });

    it('never counts a paid square or an unowned one', () => {
        const squares = [sq(1, { isPaid: true }), sq(2, { owner: null }), sq(3, { owner: '' })];
        expect(unpaidSquaresPastGrace(squares, 60, NOW)).toEqual([]);
    });

    it('a square with no timestamp predates claimedAt and stays eligible', () => {
        const squares = [sq(1, { claimedAt: null }), sq(2, { claimedAt: undefined })];
        expect(unpaidSquaresPastGrace(squares, 60, NOW).map(s => s.id)).toEqual([1, 2]);
    });

    it('falls back to reservedAt when claimedAt is absent', () => {
        const squares = [
            sq(1, { claimedAt: null, reservedAt: NOW - 5 * MIN }),
            sq(2, { claimedAt: null, reservedAt: NOW - 90 * MIN }),
        ];
        expect(unpaidSquaresPastGrace(squares, 60, NOW).map(s => s.id)).toEqual([2]);
    });

    it.each([0, -5, undefined, null, 'sixty', NaN, Infinity])(
        'a grace of %s means no grace: every unpaid square is eligible',
        grace => {
            expect(unpaidSquaresPastGrace([sq(1, { claimedAt: NOW - MIN })], grace, NOW).map(s => s.id)).toEqual([1]);
        },
    );

    it('a claim stamped in the future is inside the grace period', () => {
        expect(unpaidSquaresPastGrace([sq(1, { claimedAt: NOW + 10 * MIN })], 60, NOW)).toEqual([]);
    });
});


/**
 * `checkPaymentReminders` itself, against an in-memory database (Greptile on
 * #930: the tests above prove the filter, not that the sender uses it). These
 * fail if the grace list stops being what decides the notifications, the
 * emails or their counts.
 */
describe('checkPaymentReminders — what is written and sent', () => {
    type Doc = Record<string, unknown>;
    let store: Map<string, Doc>;
    let mail: { to: string; subject: string }[];
    let auto: number;

    const ref = (path: string) => ({
        id: path.split('/').pop() as string,
        path,
        collection: (name: string) => col(`${path}/${name}`),
        set: async (d: Doc) => { store.set(path, d); },
        get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
    });
    const col = (path: string) => ({
        doc: (id?: string) => ref(`${path}/${id ?? `auto${auto++}`}`),
        add: async (d: { to: string; message: { subject: string } }) => {
            if (path === 'mail') mail.push({ to: d.to, subject: d.message.subject });
        },
    });
    const db = {
        collection: col,
        runTransaction: async (fn: (t: unknown) => Promise<void>) => fn({
            get: (r: ReturnType<typeof ref>) => r.get(),
            set: (r: ReturnType<typeof ref>, d: Doc) => { store.set(r.path, d); },
        }),
    } as unknown as admin.firestore.Firestore;

    const notifications = () => [...store.entries()].filter(([k]) => k.startsWith('notifications/'));
    const audits = () => [...store.entries()].filter(([k]) => k.includes('/audit/')).map(([, v]) => v.message);

    const HOST = 'host@example.test';
    const PLAYER = 'player@example.test';
    const pool = (squares: Square[], payment: Record<string, unknown> = {}): GameState => ({
        id: 'pool1',
        name: 'Test Squares',
        type: 'SQUARES',
        managerName: 'Host',
        contactEmail: HOST,
        squares,
        reminders: {
            payment: {
                enabled: true, graceMinutes: 60, repeatEveryHours: 24,
                notifyUsers: true, autoRelease: false, autoReleaseHours: 24, ...payment,
            },
        },
    } as unknown as GameState);

    const liveClaim = (): Square[] => [
        ...[1, 2, 3, 4, 5].map(id => sq(id, { claimedAt: Date.parse('2026-12-25T16:13:00Z') })),
        sq(6, { claimedAt: Date.parse('2026-12-25T16:15:00Z') }),
    ];

    beforeEach(() => {
        store = new Map();
        mail = [];
        auto = 0;
        privateEmails.map = new Map([1, 2, 3, 4, 5, 6, 7, 8, 9].map(id => [id, { email: PLAYER }]));
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    it('the live case: six squares claimed minutes ago write no notification and send no email', async () => {
        await checkPaymentReminders(db, pool(liveClaim()), NOW);
        expect(notifications()).toEqual([]);
        expect(mail).toEqual([]);
        expect(audits()).toEqual([]);
    });

    it('the same six squares, once past grace, notify the host and the player with a count of 6', async () => {
        const later = Date.parse('2026-12-25T17:16:00Z'); // 61 minutes after the last claim
        await checkPaymentReminders(db, pool(liveClaim()), later);

        const bucket = Math.floor(later / (24 * 60 * 60 * 1000));
        expect(store.get(`notifications/PAY_HOST:pool1:${bucket}`)).toMatchObject({
            type: 'PAYMENT_HOST', recipient: HOST, metadata: { count: 6 },
        });
        expect(store.get(`notifications/PAY_USER:pool1:${PLAYER}:${bucket}`)).toMatchObject({
            type: 'PAYMENT_USER', recipient: PLAYER, metadata: { squares: [1, 2, 3, 4, 5, 6] },
        });
        expect(mail).toEqual([
            { to: HOST, subject: 'Action Needed: 6 Unpaid Squares' },
            { to: PLAYER, subject: 'Reminder: 6 Squares Pending Payment' },
        ]);
        expect(audits()).toEqual(['Sent payment reminder to host (6 unpaid)']);
    });

    it('counts only the squares past grace when recent and old claims sit in one pool', async () => {
        const squares = [
            sq(1, { claimedAt: NOW - 5 * MIN }), sq(2, { claimedAt: NOW - 7 * MIN }),
            sq(7, { claimedAt: NOW - 3 * 60 * MIN }), sq(8, { claimedAt: NOW - 4 * 60 * MIN }), sq(9, { claimedAt: NOW - 5 * 60 * MIN }),
            sq(3, { isPaid: true, claimedAt: NOW - 9 * 60 * MIN }),
        ];
        await checkPaymentReminders(db, pool(squares), NOW);
        expect(mail).toEqual([
            { to: HOST, subject: 'Action Needed: 3 Unpaid Squares' },
            { to: PLAYER, subject: 'Reminder: 3 Squares Pending Payment' },
        ]);
        const user = notifications().find(([k]) => k.startsWith('notifications/PAY_USER:'));
        expect(user?.[1]).toMatchObject({ metadata: { squares: [7, 8, 9] } });
    });

    it('with no grace set, a claim from one minute ago is reminded at once (the old behaviour)', async () => {
        await checkPaymentReminders(db, pool([sq(1, { claimedAt: NOW - MIN })], { graceMinutes: 0 }), NOW);
        expect(mail.map(m => m.subject)).toEqual(['Action Needed: 1 Unpaid Squares', 'Reminder: 1 Squares Pending Payment']);
    });

    it('a second run in the same 24-hour bucket sends nothing more', async () => {
        const later = Date.parse('2026-12-25T17:16:00Z');
        await checkPaymentReminders(db, pool(liveClaim()), later);
        await checkPaymentReminders(db, pool(liveClaim()), later + 15 * MIN);
        expect(mail).toHaveLength(2);
        expect(notifications()).toHaveLength(2);
    });

    it('auto-release does not use the grace list: a square past grace with no reservedAt is never released', async () => {
        const update = vi.fn();
        const squares = [sq(1, { claimedAt: NOW - 3 * 24 * 60 * MIN, reservedAt: null })];
        const withRelease = pool(squares, { autoRelease: true, autoReleaseHours: 24 });
        const dbSpy = { ...db, runTransaction: async (fn: (t: unknown) => Promise<void>) => fn({
            get: (r: ReturnType<typeof ref>) => r.get(),
            set: (r: ReturnType<typeof ref>, d: Doc) => { store.set(r.path, d); },
            update,
        }) } as unknown as admin.firestore.Firestore;
        await checkPaymentReminders(dbSpy, withRelease, NOW);
        expect(update).not.toHaveBeenCalled();
        expect(mail.map(m => m.subject)).toContain('Action Needed: 1 Unpaid Squares');
        expect(audits().some(m => /release/i.test(String(m)))).toBe(false);
    });
});
