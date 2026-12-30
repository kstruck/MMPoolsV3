/**
 * A small fixed-window quota for endpoints that cost money or send mail.
 *
 * `poolAttempts.ts` counts FAILED password guesses. This counts USES, for calls
 * that are legitimate one at a time and harmful in a loop: a paid SMS, an email
 * to an address the caller typed, a public endpoint that creates a document.
 *
 * Keys are hashed, so no email address, phone number or IP becomes a document
 * id. `firestore.rules` closes the collection both ways.
 */
import { createHash } from "crypto";
import * as admin from "firebase-admin";
import { Timestamp } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

export const QUOTA_COLLECTION = "call_quotas";

export interface Quota {
    /** Which limit this is, e.g. "invite:uid". Part of the key. */
    bucket: string;
    /** Who is being limited: a uid, an address, an IP. Hashed before storage. */
    key: string;
    max: number;
    windowMs: number;
    /** How many uses this call takes. Default 1. */
    cost?: number;
}

export interface QuotaState { windowStart: number; count: number }

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Pure decision. A call that does not fit is refused whole and charges nothing. */
export function evaluateQuota(
    prev: Partial<QuotaState> | null | undefined,
    q: Pick<Quota, "max" | "windowMs" | "cost">,
    now: number,
): { allowed: boolean; next: QuotaState } {
    const live = typeof prev?.windowStart === "number" && typeof prev.count === "number"
        && now - prev.windowStart < q.windowMs;
    const state: QuotaState = live
        ? { windowStart: prev!.windowStart!, count: prev!.count! }
        : { windowStart: now, count: 0 };
    const count = state.count + (q.cost ?? 1);
    return count > q.max ? { allowed: false, next: state } : { allowed: true, next: { ...state, count } };
}

export function quotaDocId(bucket: string, key: string): string {
    return createHash("sha256").update(`${bucket}:${key.trim().toLowerCase()}`).digest("hex").slice(0, 40);
}

/**
 * Take from every quota, or from none. One transaction, so a call refused by the
 * second limit does not use up the first.
 */
export async function takeQuota(db: admin.firestore.Firestore, quotas: Quota[], now = Date.now()): Promise<boolean> {
    const refs = quotas.map((q) => db.collection(QUOTA_COLLECTION).doc(quotaDocId(q.bucket, q.key)));
    return db.runTransaction(async (t) => {
        const snaps = await Promise.all(refs.map((r) => t.get(r)));
        const decisions = quotas.map((q, i) => evaluateQuota(snaps[i].data() as Partial<QuotaState> | undefined, q, now));
        if (decisions.some((d) => !d.allowed)) return false;
        decisions.forEach((d, i) => t.set(refs[i], {
            bucket: quotas[i].bucket,
            ...d.next,
            // For an optional Firestore TTL policy. Nothing reads it here.
            expiresAt: Timestamp.fromMillis(d.next.windowStart + quotas[i].windowMs),
        }));
        return true;
    });
}

/** `takeQuota`, or a `resource-exhausted` error with a message for the person. */
export async function requireQuota(db: admin.firestore.Firestore, quotas: Quota[], message: string): Promise<void> {
    if (!(await takeQuota(db, quotas))) throw new HttpsError("resource-exhausted", message);
}

/** The caller's IP, or one shared "unknown" bucket: throttled harder, never not at all. */
export function callerIp(request: { rawRequest?: unknown }): string {
    return (request.rawRequest as { ip?: string } | undefined)?.ip || "unknown";
}
