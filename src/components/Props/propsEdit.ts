// Editing a Side Hustle pool, as pure functions (PLAN-SIDE-HUSTLE-READY, PR 2).
//
// The edit screens saved a whole pool object read when the screen opened. A
// grade made after that (grading is a callable, on the server) was written
// over, and so was any other change made elsewhere in between. These helpers
// give the screens what to write: the changed fields only, and questions that
// always carry the grades the pool has NOW.
import { PROP_MAX_POINTS, propOptionsProblem } from '@shared/propsRules';

export interface EditableQuestion {
    id: string;
    correctOption?: number;
    void?: boolean;
}

/** Whole points from 1 to the shared cap. Anything else (blank, negative, a fraction) becomes a value in range. */
export function clampPropPoints(value: unknown): number {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.min(PROP_MAX_POINTS, Math.max(1, Math.trunc(n)));
}

/** Null when a question can be kept, else a message for the person. */
export function questionEditProblem(question: { text?: unknown; options?: unknown }): string | null {
    if (typeof question.text !== 'string' || question.text.trim() === '') return 'The question needs text.';
    return propOptionsProblem(question.options);
}

/**
 * The questions to save: the editor's text, options, points and order, with the
 * GRADE of each question taken from the pool as it is now. The editor never
 * decides a grade (that is `gradeProp`), so its own copy of `correctOption` and
 * `void` is never trusted.
 */
export function mergeQuestionGrades<T extends EditableQuestion>(edited: readonly T[], latest: readonly EditableQuestion[] | undefined): T[] {
    const byId = new Map((latest ?? []).map((q) => [q.id, q]));
    return edited.map((question) => {
        const merged: T = { ...question };
        // NO KEY WITH THE VALUE `undefined` IS SAVED (Kevin, 2026-12-04: "The
        // pool did not save"). Firestore refuses a write that holds one. A
        // question made in the create wizard has no `category`; an edit of its
        // points set `category: undefined`, and the whole save failed.
        for (const key of Object.keys(merged) as (keyof T)[]) {
            if (merged[key] === undefined) delete merged[key];
        }
        delete merged.correctOption;
        delete merged.void;
        const now = byId.get(question.id);
        if (now && typeof now.correctOption === 'number') merged.correctOption = now.correctOption;
        if (now && now.void === true) merged.void = true;
        return merged;
    });
}

/**
 * Are the questions closed to a commissioner? The rules refuse any change to
 * them once a card exists (`propsServerFieldsUnchanged`). A super admin's
 * write is not refused, so the editor stays open for one.
 */
export function propQuestionsFrozen(pool: { propCardCount?: unknown } | null | undefined, isSuperAdmin: boolean): boolean {
    if (isSuperAdmin) return false;
    return typeof pool?.propCardCount === 'number' && pool.propCardCount > 0;
}

/** Fields the server owns, or that an edit screen has no reason to write. */
const NEVER_WRITTEN = new Set([
    'id', 'type', 'ownerId', 'managerUid', 'createdAt', 'updatedAt', 'isLocked', 'status',
    'entryCount', 'propCardCount', 'propTiebreakerActual', 'billing', 'participantIds',
    'scores', 'season', 'simRunId', 'reminders', 'props', 'lockDate',
]);

/** The parts of `props` an edit screen may change. `questions` is handled apart (grades). */
const PROPS_KEYS = ['cost', 'maxCards', 'payouts'] as const;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What an edit must write: ONLY the fields that differ from the pool the screen
 * opened with, as an `updateDoc` payload. Fields inside `props` are written by
 * dotted path, so a save of the entry fee cannot write over the questions. An
 * unchanged screen gives an empty object. `undefined` values are left out.
 */
export function changedPropsPoolFields(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    latestQuestions?: readonly EditableQuestion[],
): Record<string, unknown> {
    const changes: Record<string, unknown> = {};
    for (const key of Object.keys(after)) {
        if (NEVER_WRITTEN.has(key)) continue;
        const value = after[key];
        if (value === undefined || same(before[key], value)) continue;
        changes[key] = value;
    }
    // The lock time is written only when it is a real change to a real time.
    if (typeof after.lockDate === 'number' && Number.isFinite(after.lockDate) && after.lockDate !== before.lockDate) {
        changes.lockDate = after.lockDate;
    }
    const beforeProps = (before.props ?? {}) as Record<string, unknown>;
    const afterProps = (after.props ?? {}) as Record<string, unknown>;
    for (const key of PROPS_KEYS) {
        const value = afterProps[key];
        if (value === undefined || same(beforeProps[key], value)) continue;
        changes[`props.${key}`] = value;
    }
    if (Array.isArray(afterProps.questions) && !same(beforeProps.questions, afterProps.questions)) {
        changes['props.questions'] = mergeQuestionGrades(afterProps.questions as EditableQuestion[], latestQuestions);
    }
    return changes;
}

/** A stored lock time as the value a `datetime-local` input takes, in the reader's own time zone. Empty when none is stored. */
export function lockInputValue(lockDate: unknown): string {
    if (typeof lockDate !== 'number' || !Number.isFinite(lockDate)) return '';
    const d = new Date(lockDate);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The rules let the lock time move only while it is still ahead (or was never set). */
export function propLockEditable(pool: { lockDate?: unknown; isLocked?: unknown } | null | undefined, nowMs: number): boolean {
    if (!pool || pool.isLocked === true) return false;
    const lock = pool.lockDate;
    if (lock === undefined || lock === null) return true;
    return typeof lock === 'number' && nowMs < lock;
}

/** Null when a changed lock time can be saved, else a message. An unchanged lock time is never a problem. */
export function lockChangeProblem(before: unknown, after: unknown, nowMs: number): string | null {
    if ((before ?? null) === (after ?? null)) return null;
    if (typeof after !== 'number' || !Number.isFinite(after)) return 'Set a lock date and time.';
    if (after <= nowMs) return 'The lock time must be in the future.';
    if (typeof before === 'number' && before <= nowMs) return 'Picks are closed. The lock time cannot change now.';
    return null;
}
