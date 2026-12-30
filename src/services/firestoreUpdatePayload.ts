import { deleteField } from 'firebase/firestore';

/**
 * Make an update payload that `updateDoc()` accepts.
 *
 * Firestore refuses `undefined` anywhere in a write: "Function updateDoc()
 * called with invalid data. Unsupported field value: undefined". The app is
 * initialized without `ignoreUndefinedProperties`, and several admin controls
 * send `undefined` on purpose to mean "clear this":
 *
 *   - Default theme:        `{ themeId: undefined }`
 *   - Remove logo:          `{ branding: { ...branding, logoUrl: undefined } }`
 *   - Auto-lock to Manual:  `{ reminders: { ...r, lock: { ...lock, lockAt: undefined } } }`
 *
 * Each of those threw, the save was lost, and the commissioner saw a failed
 * update (production, 2026-12-11).
 *
 * The meaning of "clear this" is kept, in the two forms Firestore has for it:
 *
 *   - A TOP-LEVEL key (a dotted path such as `'branding.logoUrl'` included)
 *     whose value is `undefined` becomes `deleteField()`: the field is removed
 *     from the document.
 *   - Inside a NESTED plain object the key is dropped. `updateDoc` replaces a
 *     map field as a whole, so a key that is absent from the new map is gone
 *     from the document. (`deleteField()` is not allowed there: Firestore
 *     accepts it at the top level of an update only.)
 *
 * Only plain objects are walked. A `Timestamp`, a `Date`, a `FieldValue`
 * sentinel and any other class instance pass through untouched. An `undefined`
 * ARRAY ELEMENT is left as it is: there is no safe meaning to give it, so that
 * write still fails loudly, as it did before.
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
    if (value === null || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
};

const withoutUndefinedKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(withoutUndefinedKeys);
    if (!isPlainObject(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
        if (inner === undefined) continue;
        out[key] = withoutUndefinedKeys(inner);
    }
    return out;
};

export const prepareUpdatePayload = (updates: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updates)) {
        out[key] = value === undefined ? deleteField() : withoutUndefinedKeys(value);
    }
    return out;
};
