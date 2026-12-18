import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import cases from './fixtures/profile-field-cases.json';
import {
    PAYMENT_HANDLE_KEYS, SOCIAL_LINK_KEYS, PROFILE_NAME_MAX,
    cleanProfileName, cleanProfilePicture,
    isValidPaymentHandle, isValidProfileName, isValidProfilePhone, isValidProfilePicture, isValidSocialLink,
    normalizeProfileEdit, normalizeProfileLink, normalizeProfilePhone,
    type SocialLinkKey,
} from '@shared/profileFields';

function accepts(field: string, value: unknown): boolean {
    const [top, key] = field.split('.');
    if (top === 'name') return isValidProfileName(value);
    if (top === 'phone') return isValidProfilePhone(value);
    if (top === 'smsOptIn') return typeof value === 'boolean';
    if (top === 'picture') return isValidProfilePicture(value);
    if (top === 'socialLinks') {
        return (SOCIAL_LINK_KEYS as readonly string[]).includes(key) && isValidSocialLink(key as SocialLinkKey, value);
    }
    if (top === 'paymentHandles') return (PAYMENT_HANDLE_KEYS as readonly string[]).includes(key) && isValidPaymentHandle(value);
    throw new Error(`no validator for ${field}`);
}

describe('profile field formats (the same cases run against firestore.rules)', () => {
    it.each(cases)('$field: $why -> $ok', ({ field, value, ok }) => {
        expect(accepts(field, value)).toBe(ok);
    });
});

describe('normalizeProfileEdit', () => {
    const base = { name: 'Kevin', phone: '', smsOptIn: false, socialLinks: {}, paymentHandles: {} };

    it('tidies ordinary input instead of refusing it', () => {
        const r = normalizeProfileEdit({
            ...base, name: '  José \t  Ñuñez ', phone: ' +1 (555)–123‑4567 ',
            socialLinks: { twitter: 'http://X.com/kevin', other: 'example.com' },
            paymentHandles: { venmo: ' @kevin ' },
        });
        expect(r).toMatchObject({
            ok: true,
            value: {
                name: 'José Ñuñez', phone: '+1 (555)-123-4567',
                socialLinks: { twitter: 'https://x.com/kevin', other: 'https://example.com/' },
                paymentHandles: { venmo: '@kevin' },
            },
        });
    });

    it('names the field that is wrong', () => {
        expect(normalizeProfileEdit({ ...base, phone: 'call me' })).toEqual({ ok: false, error: expect.stringContaining('phone') });
        expect(normalizeProfileEdit({ ...base, socialLinks: { linkedin: 'https://evil.example' } })).toEqual({ ok: false, error: expect.stringContaining('LinkedIn') });
        expect(normalizeProfileEdit({ ...base, name: 'x'.repeat(PROFILE_NAME_MAX + 1) }).ok).toBe(false);
        expect(normalizeProfileEdit({ ...base, name: '   ' }).ok).toBe(false);
    });

    it.each(['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', ' JaVaScRiPt:alert(1)'])('refuses %s as a website', (url) => {
        expect(normalizeProfileEdit({ ...base, socialLinks: { other: url } }).ok).toBe(false);
    });

    it('keeps an unchanged old value so the rest of the profile stays editable', () => {
        const stored = { ...base, phone: 'ask my wife', socialLinks: { twitter: '@kevin' } };
        const r = normalizeProfileEdit({ ...stored, paymentHandles: { venmo: '@new' } }, stored);
        expect(r).toMatchObject({ ok: true, value: { phone: 'ask my wife', socialLinks: { twitter: '@kevin' }, paymentHandles: { venmo: '@new' } } });
    });

    it('returns only editable fields, never account or server fields', () => {
        const r = normalizeProfileEdit({ ...base, role: 'SUPER_ADMIN', freePoolsAvailable: 9 } as never);
        expect(r.ok && Object.keys(r.value).sort()).toEqual(['name', 'paymentHandles', 'phone', 'smsOptIn', 'socialLinks']);
    });
});

describe('identity-provider values never block a sign-in', () => {
    it('shortens a long name without cutting a character in half', () => {
        const out = cleanProfileName('😀'.repeat(80));
        expect(out).toBe('😀'.repeat(50));
        expect(isValidProfileName(out)).toBe(true);
    });
    it('drops control characters and tolerates junk', () => {
        expect(cleanProfileName('A\u0000B\n')).toBe('A B');
        expect(cleanProfileName(undefined)).toBe('');
    });
    it('drops a photo from an unexpected host', () => {
        expect(cleanProfilePicture('https://evil.example/a.png')).toBeNull();
        expect(cleanProfilePicture(undefined)).toBeNull();
        expect(cleanProfilePicture('https://lh3.googleusercontent.com/a')).toBe('https://lh3.googleusercontent.com/a');
    });
    it('normalizes full-width digits and leaves a host:port address alone', () => {
        expect(normalizeProfilePhone('＋１５５５１２３４５６７')).toBe('+15551234567');
        expect(normalizeProfileLink('example.com:8443/a')).toBe('https://example.com:8443/a');
    });
});

describe('profile page: the save result shows beside the Save button (Kevin, 2026-12-18)', () => {
    // The form is long. The banner at the top of the page is out of view when
    // the user clicks "Save Changes" at the bottom, so a save looked like nothing.
    const src = readFileSync(join(__dirname, '..', 'src', 'components', 'UserProfile.tsx'), 'utf8');
    const formStart = src.indexOf('<form onSubmit={handleSubmit}');
    const form = src.slice(formStart, src.indexOf('</form>', formStart));
    const submit = src.slice(src.indexOf('const handleSubmit'), src.indexOf('const handleEmailUpdate'));

    it('renders the result inside the profile form, above the submit button', () => {
        const result = form.indexOf('data-testid="profile-save-result"');
        expect(result).toBeGreaterThan(-1);
        expect(result).toBeLessThan(form.indexOf('type="submit"'));
        // ...and close to it: nothing but the button row sits between them.
        expect(form.indexOf('type="submit"') - result).toBeLessThan(1500);
    });

    it('announces it: status for success, alert for an error', () => {
        expect(form).toContain("role={saveResult.type === 'success' ? 'status' : 'alert'}");
    });

    it('sends every outcome of a save there, not to the top banner', () => {
        expect(submit).toContain("setSaveResult({ type: 'success', text: 'Profile updated successfully!' })");
        expect(submit).toContain("setSaveResult({ type: 'error', text: edit.error })");
        expect(submit).toContain("setSaveResult({ type: 'error', text: 'Failed to save changes. Please try again.' })");
        expect(submit).not.toMatch(/setMessage\(\{/);
    });

    it('clears the old result when a new save starts', () => {
        expect(submit).toContain('setSaveResult(null)');
    });
});
