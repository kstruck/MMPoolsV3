import * as functions from "firebase-functions/v2";
import { maskEmail, maskPhone } from "./lib/maskPii";
import { takeQuota, DAY_MS } from "./lib/callerQuota";
import * as admin from "firebase-admin";
import { renderEmailHtml, escapeHtml } from "./emailStyles";
import { courierAuthToken, sendCourierSMS } from "./notifications/smsService";
import { sendEmail } from "./reminders";
import { writeAdminAudit } from "./lib/adminAudit";
import { validated } from "./lib/validated";
import {
    deleteUserAccountSchema,
    sendAdminPasswordResetSchema,
    sendSecuritySMSAlertSchema,
    sendUserEmailSchema,
} from "./schemas/userManagement";
import { searchUsersByEmailSchema } from "./schemas/userManagement";
import { rethrowOrInternal } from "./lib/safeError";
import { confirmedSuperAdminHttp } from "./lib/confirmedRole";



/**
 * Completely delete a user account (Auth + Firestore)
 * Callable by SUPER_ADMIN only.
 */
export const deleteUserAccount = validated(
    // Wrapper upgrades the old claim-only check to claim+doc agreement (C5).
    { schema: deleteUserAccountSchema, label: "deleteUserAccount", role: "SUPER_ADMIN", appCheck: "monitor" },
    async (input, request) => {
    const db = admin.firestore();
    const auth = admin.auth();
    const callerUid = request.auth!.uid;
    const { targetUid } = input;

    try {
        console.log(`[DeleteUser] Starting deletion for ${targetUid} by ${callerUid}`);

        // 2. Delete from Firebase Auth
        await auth.deleteUser(targetUid);
        console.log(`[DeleteUser] Auth account deleted.`);

        // 3. Delete User Document
        await db.collection("users").doc(targetUid).delete();
        console.log(`[DeleteUser] User profile deleted.`);

        // 4. (Optional) Cleanup detailed data?
        // Ideally we'd remove them from pools too, but that's expensive. 
        // We'll leave pool references for now, as they might be needed for history.
        // If "Delete Pools" logic exists, it handles pool deletion separately.

        await writeAdminAudit({
            actorUid: callerUid,
            actorEmail: request.auth!.token.email as string | undefined,
            action: "USER_DELETED",
            targetType: "user",
            targetId: targetUid,
            status: "success",
        });
        return { success: true, message: "User account and profile deleted." };
    } catch (error: any) {
        console.error(`[DeleteUser] Failed:`, error);
        await writeAdminAudit({
            actorUid: callerUid,
            actorEmail: request.auth!.token.email as string | undefined,
            action: "USER_DELETED",
            targetType: "user",
            targetId: targetUid,
            status: "error",
            error: error?.message,
        });
        // The audit row above keeps the real message; the client gets the
        // stable generic (PLAN-API-TRUST-BOUNDARY-REMEDIATION Phase 1).
        rethrowOrInternal("deleteUserAccount", error);
    }
    },
);

/**
 * Generate a password reset link server-side and send it via custom email transport.
 * Callable by SUPER_ADMIN only.
 */
export const sendAdminPasswordReset = validated(
    // Wrapper upgrades the old claim-only check to claim+doc agreement (C5).
    { schema: sendAdminPasswordResetSchema, label: "sendAdminPasswordReset", role: "SUPER_ADMIN", appCheck: "monitor" },
    async (input, request) => {
    const db = admin.firestore();
    const auth = admin.auth();
    const { email } = input;

    try {
        console.log(`[PasswordReset] Generating link for ${maskEmail(email)}`);

        // 2. Generate Link
        const link = await auth.generatePasswordResetLink(email);

        // 3. Construct Email
        const subject = "Reset your March Melee Pools Password";
        const bodyText = `A password reset was requested for your account.\n\nClick here to reset: ${link}\n\nIf you didn't ask for this, ignore this email.`;

        const bodyHtml = `
            <div style="font-family: sans-serif; padding: 20px;">
                <h2 style="color: #191915;">Password Reset Request</h2>
                <p>An administrator has triggered a password reset for your account.</p>
                <div style="margin: 30px 0;">
                    <a href="${link}" style="background-color: #ff510e; color: #191915; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Reset Password</a>
                </div>
                <p style="font-size: 14px; color: #666;">Or copy this link:</p>
                <p style="font-size: 12px; font-family: monospace; word-break: break-all;">${link}</p>
            </div>
        `;

        const fullHtml = renderEmailHtml("Password Reset", bodyHtml, link, "Reset Password");

        // 4. Queue Email (Write to 'mail' collection)
        await sendEmail(db, email, subject, fullHtml, { type: "PASSWORD_RESET", transactional: true });

        // 4b. Activity Log dual-write (CONTEXT.md): record PASSWORD_RESET_SENT on the
        // target user's own activity subcollection, not just the actor-side admin_audit.
        try {
            const targetUser = await auth.getUserByEmail(email);
            await db.collection("users").doc(targetUser.uid).collection("activity").add({
                type: "PASSWORD_RESET_SENT",
                at: admin.firestore.FieldValue.serverTimestamp(),
                actorUid: request.auth!.uid,
            });
        } catch (e) {
            // Non-fatal: the reset email already went out; the actor-side audit still records it.
            console.warn("[PasswordReset] activity-log write failed (non-fatal):", e);
        }

        await writeAdminAudit({
            actorUid: request.auth!.uid,
            actorEmail: request.auth!.token.email as string | undefined,
            action: "PASSWORD_RESET_SENT",
            targetType: "user",
            metadata: { email },
            status: "success",
        });
        return { success: true, message: "Reset email queued." };

    } catch (error: any) {
        console.error(`[PasswordReset] Failed:`, error);
        await writeAdminAudit({
            actorUid: request.auth!.uid,
            actorEmail: request.auth!.token.email as string | undefined,
            action: "PASSWORD_RESET_SENT",
            targetType: "user",
            metadata: { email },
            status: "error",
            error: error?.message,
        });
        rethrowOrInternal("sendAdminPasswordReset", error);
    }
    },
);

/**
 * Send a security SMS alert to the authenticated user.
 */
export const sendSecuritySMSAlert = validated(
    {
        schema: sendSecuritySMSAlertSchema,
        label: "sendSecuritySMSAlert",
        appCheck: "monitor",
        options: { secrets: [courierAuthToken] },
    },
    async (_input, request) => {
    const uid = request.auth!.uid;
    const db = admin.firestore();
    const userSnap = await db.collection("users").doc(uid).get();
    const userData = userSnap.data();

    if (!userData || !userData.phone || !userData.smsOptIn) {
        return { success: true, message: "No SMS sent, user not opted in or no phone number." };
    }

    // The number is whatever the caller put on their own profile, and this text
    // is exempt from the member-SMS switch. Without a limit a free account could
    // flood somebody else's phone at our cost.
    if (!(await takeQuota(db, [
        { bucket: "security-sms:uid", key: uid, max: 3, windowMs: DAY_MS },
        { bucket: "security-sms:phone", key: String(userData.phone).replace(/\D/g, ""), max: 3, windowMs: DAY_MS },
        { bucket: "security-sms:all", key: "all", max: 100, windowMs: DAY_MS },
    ]))) {
        return { success: false, message: "SMS limit reached." };
    }

    try {
        const message = "Security Alert: A request to change your account email has been initiated.";
        // 'skipped' = Courier not configured; not an error, but nothing was sent.
        const outcome = await sendCourierSMS(userData.phone, message, 'security', { userId: uid });
        const success = outcome === 'queued';
        return { success, message: success ? "Alert sent" : outcome === 'skipped' ? "SMS not configured" : "Failed to send SMS" };
    } catch (error: any) {
        // This one reaches ORDINARY users — the raw provider message must not.
        rethrowOrInternal("sendSecuritySMSAlert", error);
    }
    },
);

/**
 * Test Endpoint for SMS
 */
export const testSmsHttp = functions.https.onRequest({ secrets: [courierAuthToken] }, async (req, res) => {
    // Hand-run admin test tool, historically driven by curl GET with query
    // params (PLAN-SECURITY-OBSERVABILITY-SWEEPS #108) — keep GET alongside
    // POST rather than breaking that muscle memory; reject everything else.
    if (req.method !== "GET" && req.method !== "POST") {
        res.status(405).send("Method Not Allowed");
        return;
    }
    // Security: Require Firebase Auth Bearer token with SUPER_ADMIN role
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        res.status(401).send("Unauthorized: Missing Bearer token");
        return;
    }
    // Token verification stays its own 401 boundary; role confirmation is the
    // separate 403 below (Phase 3 — claim AND users/{uid}.role must agree, so a
    // demoted admin's un-expired token no longer opens this endpoint).
    let decoded: { uid: string; role?: unknown };
    try {
        const token = authHeader.split('Bearer ')[1];
        decoded = await admin.auth().verifyIdToken(token);
    } catch {
        res.status(401).send("Unauthorized: Invalid token");
        return;
    }
    if (!(await confirmedSuperAdminHttp(decoded))) {
        res.status(403).send("Forbidden: Super Admin access required");
        return;
    }

    const phone = req.query.phone as string;
    if (!phone) {
        res.status(400).send("Provide ?phone=1234567890");
        return;
    }

    // Normalize to E.164 for debug output
    const digits = phone.replace(/\D/g, "");
    const e164 = digits.length === 10 ? `+1${digits}` : (digits.startsWith("1") && digits.length === 11 ? `+${digits}` : `+${digits}`);

    console.log(`[TestSMS] Phone: ${maskPhone(phone)}`);
    console.log(`[TestSMS] Token present: ${!!courierAuthToken.value()}`);

    // The verified admin's uid, not an empty context: a `sms.test` event with
    // no user attached cannot be traced to whoever asked for the paid send,
    // which is the gap this whole phase exists to close. The AI test endpoints
    // in aiTesting.ts already attribute the same way. (Greptile on the re-cut.)
    const outcome = await sendCourierSMS(phone, "This is a test message from March Melee Pools 🏀", 'test', { userId: decoded.uid });
    const success = outcome === 'queued';
    res.send({ success, outcome, phone_raw: phone, phone_e164: e164, token_present: !!courierAuthToken.value() });
});

/**
 * searchUsersByEmail — paged admin user lookup by email prefix (step 6b).
 * Replaces scanning the full user list for the common "find a user" flow.
 * SUPER_ADMIN or MODERATOR (both view users per CONTEXT.md User Management).
 * Uses the searchEmail (lowercased) field + Firestore's default single-field
 * index, so it stays cheap as the userbase grows.
 */
export const searchUsersByEmail = validated(
    // Role array form: assertCallerRole accepts either, and upgrades this from a
    // claim-only read to claim AND users/{uid}.role agreement (C5).
    { schema: searchUsersByEmailSchema, label: "searchUsersByEmail", role: ["SUPER_ADMIN", "MODERATOR"], appCheck: "monitor" },
    async ({ prefix, limit }, _request) => {
    const p = (prefix || "").trim().toLowerCase();
    if (!p) {
        throw new functions.https.HttpsError("invalid-argument", "A non-empty search prefix is required.");
    }
    const cap = Math.min(typeof limit === "number" && limit > 0 ? limit : 25, 50);

    // Match by email OR name prefix. Firestore cannot OR across fields, so run
    // both prefix queries and merge. searchName is backfilled by syncAllUsers.
    const col = admin.firestore().collection("users");
    const CH = String.fromCharCode(0xF8FF);
    const [emailSnap, nameSnap] = await Promise.all([
        col.orderBy("searchEmail").startAt(p).endAt(p + CH).limit(cap).get(),
        col.orderBy("searchName").startAt(p).endAt(p + CH).limit(cap).get(),
    ]);

    // Allowlist, not `{ ...d.data() }`: the raw user doc carries fields the
    // admin search UI never renders (phone, paymentHandles, socialLinks, ...).
    const pick = (d: FirebaseFirestore.QueryDocumentSnapshot) => {
        const u = d.data();
        return {
            id: d.id,
            email: u.email ?? null,
            name: u.name ?? null,
            role: u.role ?? null,
            provider: u.provider ?? null,
            picture: u.picture ?? null,
            registrationMethod: u.registrationMethod ?? null,
            createdAt: u.createdAt ?? null,
            lastLogin: u.lastLogin ?? null,
            poolCredits: u.poolCredits ?? null,
            freePoolsAvailable: u.freePoolsAvailable ?? null,
            referralCredits: u.referralCredits ?? null,
        };
    };
    const byId = new Map();
    for (const d of [...emailSnap.docs, ...nameSnap.docs]) {
        if (!byId.has(d.id)) byId.set(d.id, pick(d));
    }
    const users = Array.from(byId.values()).slice(0, cap);
    return { users, count: users.length };
});

/**
 * sendUserEmail (step 6c) — admin one-off email to a single user.
 * SUPER_ADMIN or MODERATOR (both may email any user per CONTEXT.md User
 * Management). Dual-writes the CONTEXT.md contract: EMAIL_SENT on the target
 * user's activity subcollection + an actor-side admin_audit entry.
 */
export const sendUserEmail = validated(
    // Wrapper upgrades the old claim-only check to claim+doc agreement (C5).
    { schema: sendUserEmailSchema, label: "sendUserEmail", role: ["SUPER_ADMIN", "MODERATOR"], appCheck: "monitor" },
    async (input, request) => {
    const { targetUid, subject, body } = input;

    const db = admin.firestore();
    const userSnap = await db.doc(`users/${targetUid}`).get();
    const email = userSnap.data()?.email as string | undefined;
    if (!email) {
        throw new functions.https.HttpsError("failed-precondition", "That user has no email on file.");
    }

    // Escape the admin-authored body — it must never be injected as raw HTML.
    const html = renderEmailHtml(subject.trim(), `<p>${escapeHtml(body.trim()).replace(/\n/g, "<br/>")}</p>`);
    await sendEmail(db, email, subject.trim(), html, { type: "ADMIN_ONEOFF", transactional: true });

    try {
        await db.collection("users").doc(targetUid).collection("activity").add({
            type: "EMAIL_SENT",
            at: admin.firestore.FieldValue.serverTimestamp(),
            actorUid: request.auth!.uid,
            subject: subject.trim().slice(0, 200),
        });
    } catch (e) {
        console.warn("[sendUserEmail] activity-log write failed (non-fatal):", e);
    }

    await writeAdminAudit({
        actorUid: request.auth!.uid,
        actorEmail: request.auth!.token.email as string | undefined,
        action: "EMAIL_SENT",
        targetType: "user",
        targetId: targetUid,
        metadata: { subject: subject.trim().slice(0, 200) },
        status: "success",
    });

    return { success: true };
    },
);
