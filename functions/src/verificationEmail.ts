import * as admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";

import { sendEmail } from "./reminders";
import { renderEmailHtml, escapeHtml } from "./emailStyles";
import { validated } from "./lib/validated";
import { requireQuota, HOUR_MS } from "./lib/callerQuota";
import { noInputSchema } from "./lib/zodHelpers";

export const VERIFICATION_EMAILS_PER_HOUR = 5;

/**
 * The "confirm your email address" email, in the site's template.
 *
 * Firebase's own version is plain text, and Firebase does not let a project
 * edit the body of that one email. So the server makes the same link and sends
 * it. The browser falls back to Firebase's version when this answers `unavailable`.
 *
 * It mails ONLY the caller's own address, read from Auth and not from the token:
 * a token can be an hour old and still carry an address that was changed since.
 */
export const sendVerificationEmail = validated(
    { schema: noInputSchema, label: "sendVerificationEmail", appCheck: "monitor" },
    async (_input, request) => {
        const db = admin.firestore();
        const auth = admin.auth();
        const uid = request.auth!.uid;

        const user = await auth.getUser(uid);
        if (!user.email) throw new HttpsError("failed-precondition", "This account has no email address.");
        if (user.emailVerified) return { success: true, alreadyVerified: true };

        await requireQuota(db, [
            { bucket: "verify-email:uid", key: uid, max: VERIFICATION_EMAILS_PER_HOUR, windowMs: HOUR_MS },
        ], "Too many verification emails. Try again later.");

        // `unavailable` tells the browser that nothing was sent, so that it may
        // fall back. An uncaught error would look the same as a lost connection.
        const link = await auth.generateEmailVerificationLink(user.email).catch((err: unknown) => {
            console.error("[verification] could not make the link", err);
            throw new HttpsError("unavailable", "The verification email could not be sent.");
        });
        const html = renderEmailHtml(
            "Confirm your email address",
            `<p>Hi ${escapeHtml(user.displayName) || "there"},</p>
             <p>Use the button below to confirm this email address for your March Melee Pools account.</p>
             <p style="font-size: 12px; color: #64748b; word-break: break-all;">If the button does not work, copy this link into your browser:<br/>${escapeHtml(link)}</p>
             <p style="font-size: 14px; color: #64748b;">If you did not create this account, you can ignore this email.</p>`,
            link,
            "Confirm Email",
        );
        const outcome = await sendEmail(
            db, user.email, "Confirm your email for March Melee Pools", html,
            { transactional: true, reason: "EMAIL_VERIFICATION" },
        );
        if (outcome !== "queued") throw new HttpsError("unavailable", "The verification email could not be sent.");
        return { success: true, alreadyVerified: false };
    },
);
