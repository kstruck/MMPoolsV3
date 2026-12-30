/**
 * The one gate for a URL that a person typed and the app turns into a link.
 *
 * Returns an absolute http(s) URL, or null. A bare domain ("redcross.org") gets
 * https, because that is what people type. Everything else is refused:
 * `javascript:`, `data:`, `vbscript:`, and addresses with embedded credentials
 * (`https://bank.com@evil.example`), which exist only to mislead.
 */
export function safeHttpUrl(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const v = raw.trim();
    if (!v) return null;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[a-z0-9.-]+\.[a-z]+:\d/i.test(v);
    try {
        const url = new URL(hasScheme ? v : `https://${v.replace(/^\/+/, '')}`);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        if (url.username || url.password) return null;
        if (!url.hostname.includes('.')) return null;
        return url.href;
    } catch {
        return null;
    }
}

/** A Venmo profile link for a handle somebody typed. The handle cannot leave its path segment. */
export function venmoProfileUrl(handle: string): string {
    return `https://venmo.com/u/${encodeURIComponent(handle.trim().replace(/^@/, ''))}`;
}
