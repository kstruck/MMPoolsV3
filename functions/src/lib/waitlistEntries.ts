import { createHash } from "node:crypto";
import type * as admin from "firebase-admin";
import type { WaitlistEntry } from "../types";

// Waitlist names and emails live OUTSIDE the public pool document
// (PLAN-WAITLIST-PRIVACY), one document for each person:
// /pools/{poolId}/waitlist/{entryId}
export const WAITLIST = "waitlist";

/** One id for each email, so one address can be on a list only once. */
export function waitlistEntryId(email: string): string {
    return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** Everybody waiting for a square, by entry id. */
export async function getWaitlist(
    db: admin.firestore.Firestore,
    poolId: string,
): Promise<Map<string, WaitlistEntry>> {
    const snap = await db.collection("pools").doc(poolId).collection(WAITLIST).get();
    return new Map(snap.docs.map((d) => [d.id, d.data() as WaitlistEntry]));
}
