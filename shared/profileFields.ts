/**
 * Profile field formats: the browser half of the `users/{uid}` validation.
 *
 * `firestore.rules` (match /users/{userId}) is the boundary that matters, since
 * the browser writes that document directly. This module exists so a person sees
 * WHICH field is wrong, instead of a bare permission error, and so ordinary
 * input (stray spaces, `http://`, a bare domain) is tidied before the rules see
 * it rather than refused.
 *
 * The regexes here and in the rules must accept the same values. Both suites
 * run tests/fixtures/profile-field-cases.json, so a change to one side alone
 * fails a test:
 *   - tests/profile-fields.test.ts                       (this file)
 *   - functions/scripts/userProfileFields.rules.test.mjs (the rules)
 *
 * Pure and dependency-free: `shared/` is copied into `functions/src/shared`.
 */

export const PROFILE_NAME_MAX = 100;
export const PROFILE_HANDLE_MAX = 100;
export const PROFILE_LINK_MAX = 300;
export const PROFILE_PICTURE_MAX = 2048;

export const SOCIAL_LINK_KEYS = ['twitter', 'instagram', 'facebook', 'linkedin', 'other'] as const;
export const PAYMENT_HANDLE_KEYS = ['venmo', 'zelle', 'cashapp', 'paypal', 'googlePay'] as const;
export type SocialLinkKey = (typeof SOCIAL_LINK_KEYS)[number];
export type PaymentHandleKey = (typeof PAYMENT_HANDLE_KEYS)[number];

// RE2's [:cntrl:] and [:space:], spelled out so both engines agree.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1F\x7F]/;
const PATH = '(/[^\\t\\n\\v\\f\\r \\x00-\\x1F\\x7F<>]*)?';
const link = (host: string): RegExp => new RegExp(`^https://([a-z0-9-]+[.])*${host}${PATH}$`);

const LINK_PATTERNS: Record<SocialLinkKey, RegExp> = {
    twitter: link('(twitter|x)[.]com'),
    instagram: link('instagram[.]com'),
    facebook: link('(facebook[.]com|fb[.]com|fb[.]me)'),
    linkedin: link('linkedin[.]com'),
    other: link('[a-z0-9-]+[.][a-z0-9-]+(:[0-9]{1,5})?'),
};

const LINK_LABELS: Record<SocialLinkKey, string> = {
    twitter: 'X / Twitter link must be a twitter.com or x.com address.',
    instagram: 'Instagram link must be an instagram.com address.',
    facebook: 'Facebook link must be a facebook.com address.',
    linkedin: 'LinkedIn link must be a linkedin.com address.',
    other: 'Website link must be a full web address, like https://example.com.',
};

const HANDLE_LABELS: Record<PaymentHandleKey, string> = {
    venmo: 'Venmo',
    zelle: 'Zelle',
    cashapp: 'Cash App',
    paypal: 'PayPal',
    googlePay: 'Google Pay',
};

const PHONE = /^[+]?[0-9 ()./-]{7,30}( ?(x|ext[.]?) ?[0-9]{1,6})?$/;
const PICTURE = /^https:\/\/([a-z0-9-]+[.])*googleusercontent[.]com\/[^\t\n\v\f\r \x00-\x1F\x7F<>]*$/; // eslint-disable-line no-control-regex

/** True when `v` may be stored as a display name. Any script is allowed. */
export function isValidProfileName(v: unknown): v is string {
    return typeof v === 'string' && v.length <= PROFILE_NAME_MAX && v.trim().length > 0 && !CONTROL.test(v);
}

export function isValidProfilePhone(v: unknown): v is string {
    return v === '' || (typeof v === 'string' && PHONE.test(v) && v.replace(/[^0-9]/g, '').length >= 7);
}

export function isValidProfilePicture(v: unknown): v is string | null {
    return v === null || (typeof v === 'string' && v.length <= PROFILE_PICTURE_MAX && PICTURE.test(v));
}

export function isValidSocialLink(key: SocialLinkKey, v: unknown): v is string {
    return v === '' || (typeof v === 'string' && v.length <= PROFILE_LINK_MAX && LINK_PATTERNS[key].test(v));
}

export function isValidPaymentHandle(v: unknown): v is string {
    return typeof v === 'string' && v.length <= PROFILE_HANDLE_MAX && !CONTROL.test(v) && !/[<>"`]/.test(v);
}

/** Control characters become spaces, runs of white space collapse, ends trim. */
function tidy(v: string): string {
    return v.replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

/**
 * A name that arrives from an identity provider, made storable. Shortened rather
 * than refused: a sign-in must never fail because of a Google display name.
 */
export function cleanProfileName(v: unknown): string {
    if (typeof v !== 'string') return '';
    let out = '';
    for (const ch of tidy(v)) {
        if (out.length + ch.length > PROFILE_NAME_MAX) break;
        out += ch;
    }
    return out.trim();
}

/** A provider photo URL, or null when it is not one the rules accept. */
export function cleanProfilePicture(v: unknown): string | null {
    return isValidProfilePicture(v) ? v : null;
}

export function normalizeProfilePhone(v: string): string {
    // NFKC turns full-width digits and no-break spaces into plain ones.
    return tidy(v.normalize('NFKC').replace(/[‐-―−]/g, '-'));
}

/** Tidy a typed address: add a missing scheme, upgrade http, lower-case the host. */
export function normalizeProfileLink(v: string): string {
    const raw = v.trim();
    if (!raw) return '';
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[a-z0-9.-]+\.[a-z]+:\d/i.test(raw) ? raw : `https://${raw}`;
    try {
        const url = new URL(withScheme);
        if (url.protocol === 'http:') url.protocol = 'https:';
        return url.href;
    } catch {
        return raw; // the validator refuses it and names the field
    }
}

export interface ProfileEdit {
    name: string;
    phone: string;
    smsOptIn: boolean;
    socialLinks: Partial<Record<SocialLinkKey, string>>;
    paymentHandles: Partial<Record<PaymentHandleKey, string>>;
}

export interface ProfileEditInput {
    name?: string | null;
    phone?: string | null;
    smsOptIn?: boolean;
    socialLinks?: Partial<Record<SocialLinkKey, string>> | null;
    paymentHandles?: Partial<Record<PaymentHandleKey, string>> | null;
}

export type ProfileEditResult = { ok: true; value: ProfileEdit } | { ok: false; error: string };

/**
 * Tidy and check the editable part of a profile.
 *
 * A value that equals what is already stored is kept as it is, valid or not.
 * The rules do the same, so an old profile with an odd phone number can still
 * change its Venmo handle.
 */
export function normalizeProfileEdit(input: ProfileEditInput, stored: ProfileEditInput = {}): ProfileEditResult {
    const keep = (next: string | null | undefined, was: string | null | undefined) => next === was && typeof was === 'string';
    const fail = (error: string): ProfileEditResult => ({ ok: false, error });

    let name = input.name ?? '';
    if (!keep(input.name, stored.name)) {
        name = tidy(name);
        if (!name) return fail('Enter your display name.');
        if (!isValidProfileName(name)) return fail(`Display name must be ${PROFILE_NAME_MAX} characters or fewer.`);
    }

    let phone = input.phone ?? '';
    if (!keep(input.phone, stored.phone)) {
        phone = normalizeProfilePhone(phone);
        if (!isValidProfilePhone(phone)) return fail('Enter a valid phone number, like +1 (555) 000-0000.');
    }

    const socialLinks: ProfileEdit['socialLinks'] = {};
    for (const key of SOCIAL_LINK_KEYS) {
        const next = input.socialLinks?.[key] ?? '';
        if (keep(next, stored.socialLinks?.[key])) {
            socialLinks[key] = next;
            continue;
        }
        const value = normalizeProfileLink(next);
        if (!isValidSocialLink(key, value)) return fail(LINK_LABELS[key]);
        socialLinks[key] = value;
    }

    const paymentHandles: ProfileEdit['paymentHandles'] = {};
    for (const key of PAYMENT_HANDLE_KEYS) {
        const next = input.paymentHandles?.[key] ?? '';
        if (keep(next, stored.paymentHandles?.[key])) {
            paymentHandles[key] = next;
            continue;
        }
        const value = tidy(next);
        if (!isValidPaymentHandle(value)) {
            return fail(`${HANDLE_LABELS[key]} handle must be ${PROFILE_HANDLE_MAX} characters or fewer, without < > " or \`.`);
        }
        paymentHandles[key] = value;
    }

    return { ok: true, value: { name, phone, smsOptIn: input.smsOptIn === true, socialLinks, paymentHandles } };
}
