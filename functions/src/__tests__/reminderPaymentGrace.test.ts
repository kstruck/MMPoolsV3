import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { unpaidSquaresPastGrace } from '../reminders';
import type { Square } from '../types';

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

describe('checkPaymentReminders uses the grace filter', () => {
    const SRC = readFileSync(resolve(__dirname, '../reminders.ts'), 'utf8');
    const body = SRC.slice(SRC.indexOf('export async function checkPaymentReminders'));
    const fn = body.slice(0, body.indexOf('\nexport ', 10));

    it('the reminder list comes from unpaidSquaresPastGrace with the pool setting', () => {
        expect(fn).toContain('unpaidSquaresPastGrace(pool.squares, settings.graceMinutes, now)');
    });

    it('auto-release keeps its own reservedAt rule and does not read the grace list', () => {
        const release = fn.slice(fn.indexOf('// AUTO-RELEASE LOGIC'));
        expect(release).toContain('if (!s.reservedAt) return false;');
        expect(release).toContain('pool.squares.filter');
    });
});
