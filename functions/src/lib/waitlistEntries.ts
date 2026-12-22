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

/**
 * The old public array. Pools keep it until the migration has run
 * (functions/scripts/backfillWaitlistPrivate.mjs). This is the ONLY code that
 * may read it; plan PR 2 deletes this function.
 */
type LegacyWaitlistPool = { waitlist?: unknown };
export function legacyWaitlist(pool: unknown): WaitlistEntry[] {
    const list = (pool as LegacyWaitlistPool | undefined)?.waitlist;
    return Array.isArray(list) ? list.filter((e) => typeof e?.email === "string" && e.email.trim()) : [];
}

/** Everybody waiting for a square: the private entries, plus anyone not moved yet. */
export async function getWaitlist(
    db: admin.firestore.Firestore,
    poolId: string,
    pool: unknown,
): Promise<Map<string, WaitlistEntry>> {
    const people = new Map(legacyWaitlist(pool).map((e) => [waitlistEntryId(e.email), e]));
    const snap = await db.collection("pools").doc(poolId).collection(WAITLIST).get();
    snap.forEach((d) => people.set(d.id, d.data() as WaitlistEntry));
    return people;
}
