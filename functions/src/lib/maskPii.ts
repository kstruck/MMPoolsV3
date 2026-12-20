/**
 * Log-safe forms of contact details. Enough to match a support report to a log
 * line, not enough to contact the person.
 */
export function maskEmail(v: unknown): string {
    const s = String(v ?? "");
    const at = s.lastIndexOf("@");
    return at > 0 ? `${s[0]}***${s.slice(at)}` : "(no email)";
}

export function maskPhone(v: unknown): string {
    const digits = String(v ?? "").replace(/\D/g, "");
    return digits.length >= 4 ? `***${digits.slice(-2)}` : "(no phone)";
}
