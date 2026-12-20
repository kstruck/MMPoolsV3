import * as admin from "firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

import { sendEmail } from "./reminders";
import { renderEmailHtml, escapeHtml } from "./emailStyles";
import { validated } from "./lib/validated";
import { requireQuota, callerIp, HOUR_MS, DAY_MS } from "./lib/callerQuota";
import { contactMessageSchema } from "./schemas/contact";

export const SUPPORT_EMAIL = "support@marchmeleepools.com";
export const CONTACT_MESSAGES = "contact_messages";
export const CONTACT_MAX_PER_HOUR = 5;
/** All senders together. Protects the mail quota that pool emails also use. */
export const CONTACT_MAX_PER_DAY_TOTAL = 200;

/**
 * The Contact page and the Help Center form.
 *
 * The browser used to write these to `mail` itself. The rules refuse that write,
 * the error was swallowed, and the page said "Message sent!" for a message that
 * reached nobody. So: the message is SAVED first, and the caller gets an error
 * unless the email to support was queued as well.
 */
export const sendContactMessage = validated(
    // PUBLIC: a visitor with no account must be able to ask for help.
    { schema: contactMessageSchema, label: "sendContactMessage", auth: "public", appCheck: "monitor" },
    async (input, request) => {
        const db = admin.firestore();
        const { source, name, email, topic, message, sendCopy } = input;

        await requireQuota(db, [
            { bucket: "contact:ip", key: callerIp(request), max: CONTACT_MAX_PER_HOUR, windowMs: HOUR_MS },
            { bucket: "contact:all", key: "all", max: CONTACT_MAX_PER_DAY_TOTAL, windowMs: DAY_MS },
        ], "Too many messages. Try again later.");

        const saved = await db.collection(CONTACT_MESSAGES).add({
            source, name, email, topic, message,
            userId: request.auth?.uid ?? null,
            createdAt: FieldValue.serverTimestamp(),
        });

        const details = `
            <p><strong>Name:</strong> ${escapeHtml(name)}<br/>
            <strong>Email:</strong> ${escapeHtml(email)}<br/>
            <strong>Topic:</strong> ${escapeHtml(topic)}</p>
            <p>${escapeHtml(message).replace(/\r?\n/g, "<br/>")}</p>
        `;
        const label = source === "contact" ? "Contact" : "Help Center";
        const outcome = await sendEmail(
            db, SUPPORT_EMAIL, `${label}: ${topic}`, renderEmailHtml(`${label} message`, details),
            // `replyTo` is read by the mail extension: a reply goes to the sender.
            { transactional: true, reason: "CONTACT_MESSAGE", replyTo: email, contactMessageId: saved.id },
        );
        if (outcome !== "queued") {
            console.error(`[contact] message ${saved.id} is saved but support was not emailed`);
            throw new HttpsError("unavailable", "Your message could not be sent.");
        }

        // The copy goes ONLY to the signed-in caller's own verified address. Sent
        // to the typed one, it would let anybody mail any text to any inbox.
        const token = request.auth?.token;
        const ownAddress = token?.email_verified === true ? token.email : undefined;
        if (sendCopy && ownAddress) {
            await sendEmail(
                db, ownAddress, `Copy of your message: ${topic}`,
                renderEmailHtml("We got your message", `<p>Here is a copy of what you sent us.</p>${details}`),
                { transactional: true, reason: "CONTACT_COPY" },
            );
        }
        return { success: true };
    },
);
