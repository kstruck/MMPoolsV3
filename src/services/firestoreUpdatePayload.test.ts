// A pool save must never hand `undefined` to `updateDoc()` (production,
// 2026-12-11: "Unsupported field value: undefined"). These pin the helper
// against the exact payloads the admin controls send, then pin that both pool
// save paths in dbService use it.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { deleteField, Timestamp } from 'firebase/firestore';

const sent = vi.hoisted(() => ({
    repo: [] as { id: string; data: Record<string, unknown> }[],
    raw: [] as Record<string, unknown>[],
}));

vi.mock('firebase/firestore', async (original) => ({
    ...(await original<typeof import('firebase/firestore')>()),
    doc: () => ({}),
    updateDoc: async (_ref: unknown, data: Record<string, unknown>) => { sent.raw.push(data); },
}));
vi.mock('firebase/functions', () => ({ httpsCallable: () => async () => ({ data: {} }) }));
vi.mock('../firebase', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('./poolRepository', () => ({
    poolRepository: {
        update: async (id: string, data: Record<string, unknown>) => { sent.repo.push({ id, data }); return true; },
    },
}));

import { prepareUpdatePayload } from './firestoreUpdatePayload';
import { dbService } from './dbService';

const isDelete = (value: unknown) => deleteField().isEqual(value as never);

/** True when `undefined` is a value anywhere in the tree, at any depth. */
const hasUndefined = (value: unknown): boolean => {
    if (value === undefined) return true;
    if (Array.isArray(value)) return value.some(hasUndefined);
    if (value === null || typeof value !== 'object') return false;
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    return Object.values(value as object).some(hasUndefined);
};

beforeEach(() => { sent.repo = []; sent.raw = []; });

describe('prepareUpdatePayload', () => {
    it('Default theme: a top-level undefined becomes deleteField()', () => {
        const out = prepareUpdatePayload({ themeId: undefined });
        expect(Object.keys(out)).toEqual(['themeId']);
        expect(isDelete(out.themeId)).toBe(true);
    });

    it('Remove logo: the key is dropped from the nested map and the rest is kept', () => {
        const out = prepareUpdatePayload({ branding: { logoUrl: undefined, accent: '#fff' } });
        expect(out).toEqual({ branding: { accent: '#fff' } });
        expect('logoUrl' in (out.branding as object)).toBe(false);
    });

    it('Auto-lock to Manual: the key is dropped two levels down', () => {
        const out = prepareUpdatePayload({
            reminders: { payment: { enabled: true }, lock: { enabled: true, scheduleMinutes: [60, 30, 15], lockAt: undefined } },
        });
        expect(out).toEqual({ reminders: { payment: { enabled: true }, lock: { enabled: true, scheduleMinutes: [60, 30, 15] } } });
    });

    it('a dotted path with undefined becomes deleteField()', () => {
        expect(isDelete(prepareUpdatePayload({ 'branding.logoUrl': undefined })['branding.logoUrl'])).toBe(true);
    });

    it('drops undefined keys in objects inside an array', () => {
        expect(prepareUpdatePayload({ questions: [{ id: 'q1', note: undefined }] })).toEqual({ questions: [{ id: 'q1' }] });
    });

    it('keeps null, false, 0 and the empty string: only undefined is a clear', () => {
        const values = { a: null, b: false, c: 0, d: '', e: { f: null, g: 0 } };
        expect(prepareUpdatePayload(values)).toEqual(values);
    });

    it('does not walk into a Timestamp, a Date or a FieldValue', () => {
        const stamp = Timestamp.fromMillis(1_700_000_000_000);
        const date = new Date(1_700_000_000_000);
        const sentinel = deleteField();
        const out = prepareUpdatePayload({ stamp, date, sentinel, nested: { stamp } });
        expect(out.stamp).toBe(stamp);
        expect(out.date).toBe(date);
        expect(out.sentinel).toBe(sentinel);
        expect((out.nested as { stamp: unknown }).stamp).toBe(stamp);
    });

    it('does not change the object it was given', () => {
        const input = { themeId: undefined, branding: { logoUrl: undefined, accent: '#fff' } };
        prepareUpdatePayload(input);
        expect(input).toEqual({ themeId: undefined, branding: { logoUrl: undefined, accent: '#fff' } });
        expect('logoUrl' in input.branding).toBe(true);
    });
});

describe('the pool save paths send no undefined', () => {
    const CASES: [string, Record<string, unknown>][] = [
        ['Default theme', { themeId: undefined }],
        ['Remove logo', { branding: { logoUrl: undefined, accent: '#fff' } }],
        ['Auto-lock to Manual', { reminders: { lock: { enabled: true, lockAt: undefined } } }],
    ];

    it.each(CASES)('dbService.updatePool: %s', async (_name, updates) => {
        await dbService.updatePool('pool1', updates);
        expect(sent.repo).toHaveLength(1);
        expect(sent.repo[0].id).toBe('pool1');
        expect(hasUndefined(sent.repo[0].data)).toBe(false);
        expect(sent.repo[0].data.updatedAt).toBeInstanceOf(Timestamp);
    });

    it('dbService.updatePool: the cleared top-level field is sent as a delete, not left out', async () => {
        await dbService.updatePool('pool1', { themeId: undefined });
        expect(isDelete(sent.repo[0].data.themeId)).toBe(true);
    });

    it.each(CASES)('dbService.updateBracketPool: %s', async (_name, updates) => {
        await dbService.updateBracketPool('pool1', updates);
        expect(sent.raw).toHaveLength(1);
        expect(hasUndefined(sent.raw[0])).toBe(false);
        expect(typeof sent.raw[0].updatedAt).toBe('number');
    });
});
