/**
 * Size and format limits for the free-text fields of a pool.
 *
 * The create schemas check the shape of the game (counts, weeks, payouts). These
 * are the fields a commissioner types and everybody else reads: on the page, in
 * emails, in link previews. Nothing bounded them on the server, so one pool name
 * could fill the document.
 *
 * Used by every server write path: `validateCreateInput` (three create
 * callables) and `buildPoolSettingsUpdate`. `firestore.rules`
 * (`poolTextFieldsValid`) repeats the top-level limits for direct writes.
 *
 * Limits are well above anything the forms produce. They stop abuse, they are
 * not a style guide. Pure and dependency-free.
 */
import { safeHttpUrl } from './safeUrl';

export const POOL_TEXT_LIMITS: Readonly<Record<string, number>> = {
    name: 200,
    managerName: 200,
    contactEmail: 254,
    contactPhone: 60,
    paymentInstructions: 5000,
    description: 5000,
    venmo: 200,
    zelle: 200,
    cashapp: 200,
    paypal: 200,
    googlePay: 200,
    'paymentHandles.venmo': 200,
    'paymentHandles.zelle': 200,
    'paymentHandles.cashapp': 200,
    'paymentHandles.paypal': 200,
    'paymentHandles.googlePay': 200,
    'charity.name': 200,
    'settings.paymentInstructions': 5000,
};

/** Must be a web address or empty: the value becomes a link. */
export const POOL_URL_FIELDS = ['charity.url'] as const;
/** Web address, or an inline raster image from the logo upload. */
export const POOL_IMAGE_FIELDS = ['branding.logoUrl', 'branding.logo'] as const;

export const POOL_URL_MAX = 2048;
export const POOL_SLUG_MAX = 120;
const SLUG = /^[A-Za-z0-9_-]*$/;
// eslint-disable-next-line no-control-regex
const LINE_BREAK_OR_CONTROL = /[\x00-\x1F\x7F]/;

/** Read `path` from a nested object, or from its dotted-key form (`updateDoc`). */
function read(data: Record<string, unknown>, path: string): unknown {
    if (Object.prototype.hasOwnProperty.call(data, path)) return data[path];
    const dot = path.indexOf('.');
    if (dot < 0) return undefined;
    const parent = data[path.slice(0, dot)];
    if (parent === null || typeof parent !== 'object' || Array.isArray(parent)) return undefined;
    return (parent as Record<string, unknown>)[path.slice(dot + 1)];
}

const blank = (v: unknown): boolean => v === undefined || v === null || v === '';

/**
 * The first problem as "field: reason", or null. Absent and empty values pass.
 *
 * On an update, pass the `stored` pool: a value that has not changed is accepted
 * whatever it is, so an older pool can still be saved.
 */
export function poolFieldProblem(data: unknown, stored?: unknown): string | null {
    if (data === null || typeof data !== 'object') return null;
    const d = data as Record<string, unknown>;
    const was = (stored !== null && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
    const skip = (path: string, v: unknown): boolean => blank(v) || v === read(was, path);

    for (const [path, max] of Object.entries(POOL_TEXT_LIMITS)) {
        const v = read(d, path);
        if (skip(path, v)) continue;
        if (typeof v !== 'string') return `${path}: must be text`;
        if (v.length > max) return `${path}: must be ${max} characters or fewer`;
    }
    const name = read(d, 'name');
    if (typeof name === 'string' && !skip('name', name) && LINE_BREAK_OR_CONTROL.test(name)) return 'name: must be a single line';

    for (const key of ['slug', 'urlSlug']) {
        const v = read(d, key);
        if (skip(key, v)) continue;
        if (typeof v !== 'string' || v.length > POOL_SLUG_MAX || !SLUG.test(v)) {
            return `${key}: use letters, numbers and hyphens only`;
        }
    }
    for (const path of POOL_URL_FIELDS) {
        const v = read(d, path);
        if (skip(path, v)) continue;
        if (typeof v !== 'string' || v.length > POOL_URL_MAX || !safeHttpUrl(v)) return `${path}: must be a web address`;
    }
    for (const path of POOL_IMAGE_FIELDS) {
        const v = read(d, path);
        if (skip(path, v)) continue;
        const ok = typeof v === 'string'
            && (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(v) || (v.length <= POOL_URL_MAX && safeHttpUrl(v) !== null));
        if (!ok) return `${path}: must be an image`;
    }
    return null;
}
