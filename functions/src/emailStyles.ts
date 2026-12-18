
// Shared email styles matching the frontend Service (Light Theme)
// Based on src/services/emailService.ts

import { activeEmailPromo, renderEmailPromoHtml } from "./shared/emailPromo";

import { SITE_ORIGIN } from "./lib/siteConfig";

// Per-environment since PLAN-AUTO-DEPLOY Phase 1a; production's value is unchanged.
export const BASE_URL = SITE_ORIGIN;
export const LOGO_URL = `${BASE_URL}/email-logo.png`;

export const escapeHtml = (unsafe: unknown): string => {
    if (!unsafe) return "";
    // String(): pool and profile fields reach this untyped, and a number or a
    // list there must not throw away the whole email.
    return String(unsafe)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
};

export const STYLES = {
    container: "font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #334155; line-height: 1.6;",
    header: "text-align: center; margin-bottom: 30px; padding: 20px; background-color: #0f172a; border-radius: 0 0 12px 12px;",
    logo: "height: 50px; width: auto;",
    h1: "color: #0f172a; font-size: 24px; margin-bottom: 10px;",
    p: "font-size: 16px; margin-bottom: 20px;",
    footer: "margin-top: 30px; font-size: 14px; color: #94a3b8; text-align: center;",
    button: "background-color: #ff510e; color: #191915; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px; display: inline-block;",
    buttonContainer: "margin-top: 30px; text-align: center;"
};

/**
 * `title`, `ctaLink` and `ctaText` are PLAIN TEXT and are escaped here, once, so
 * a caller cannot forget: pool names reach `title` in a dozen places. Do not
 * escape them before the call, or the reader sees `&#039;`.
 *
 * ⚠️ `bodyContent` is HTML. Every user-supplied value in it must go through
 * `escapeHtml` at the call site.
 */
export const renderEmailHtml = (title: string, bodyContent: string, ctaLink?: string, ctaText?: string) => {
    const buttonHtml = ctaLink ? `
        <div style="${STYLES.buttonContainer}">
            <a href="${escapeHtml(ctaLink)}" style="${STYLES.button}">${escapeHtml(ctaText || 'View Pool')}</a>
        </div>
    ` : '';

    return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; background-color: #ffffff;">
    <div style="${STYLES.container}">
        <div style="${STYLES.header}">
            <img src="${LOGO_URL}" alt="March Melee Pools" style="${STYLES.logo}" />
        </div>
        
        <div style="padding: 0 20px;">
            <h1 style="${STYLES.h1}">${escapeHtml(title)}</h1>
            
            ${bodyContent}
            
            ${buttonHtml}
            
            <p style="${STYLES.footer}">
                Good luck!<br>
                <a href="${BASE_URL}" style="color: #94a3b8; text-decoration: none; font-size: 12px; margin-top: 10px; display: inline-block;">Sent by March Melee Pools</a>
            </p>
            
            ${renderEmailPromoHtml(activeEmailPromo(Date.now()))}
            <p style="font-size: 11px; color: #999999; text-align: center; margin-top: 12px;">
                Don't want these emails? <a href="{{UNSUB_URL}}" style="color: #999999;">Unsubscribe</a>
            </p>
        </div>
    </div>
</body>
</html>
    `.trim();
};
