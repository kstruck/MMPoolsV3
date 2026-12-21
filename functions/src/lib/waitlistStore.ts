/**
 * WAITLIST STORAGE (PLAN-WAITLIST-PRIVACY).
 *
 * Each person on a Squares waitlist is one document:
 *   pools/{poolId}/waitlist/{entryId}
 * `entryId` is the SHA-256 of the trimmed, lower-cased email, so one email
 * holds one place, whoever writes it. Rules: the owner, the `managerUid` and a
 * super admin may read and delete; only the server creates.
 *
 * The list used to be an array on the public pool document, where anyone with
 * a pool id could read every name and email. Until the migration has run and
 * PR 2 has landed, some people are still in that array. `legacyWaitlist` is the
 * ONLY code that reads it — `tests/waitlist-privacy-invariants.test.ts` fails
 * if any other server or client code reads or writes `waitlist` on a pool.
 */
import { emailHash } from "../emailPrefs";
import { WaitlistEntry } from "../types";

export const WAITLIST = "waitlist";

/** The document id for an email. Trim and case do not matter. */
export function waitlistEntryId(email: string): string {
    return emailHash(email);
}

/** The pool document as the old array left it. Read by `legacyWaitlist` only. */
export interface LegacyWaitlistPool {
    waitlist?: unknown;
}

function asEntry(raw: unknown): WaitlistEntry | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.email !== "string" || !r.email.includes("@")) return null;
    return {
        email: r.email.trim(),
        name: typeof r.name === "string" ? r.name : "",
        timestamp: typeof r.timestamp === "number" ? r.timestamp : 0,
        ...(typeof r.userId === "string" ? { userId: r.userId } : {}),
    };
}

/** The entries still in the old public array. Remove with PR 2. */
export function legacyWaitlist(pool: LegacyWaitlistPool | undefined | null): WaitlistEntry[] {
    const raw = pool?.waitlist;
    if (!Array.isArray(raw)) return [];
    return raw.map(asEntry).filter((e): e is WaitlistEntry => e !== null);
}

/** Documents of the private subcollection, as entries. */
export function privateWaitlist(docs: Array<{ data(): unknown }>): WaitlistEntry[] {
    return docs.map((d) => asEntry(d.data())).filter((e): e is WaitlistEntry => e !== null);
}

/**
 * Both places as one list: once per email (trim and case ignored), the earlier
 * join kept, ordered by join time.
 */
export function mergeWaitlists(...lists: WaitlistEntry[][]): WaitlistEntry[] {
    const byId = new Map<string, WaitlistEntry>();
    for (const list of lists) {
        for (const entry of list) {
            const id = waitlistEntryId(entry.email);
            const seen = byId.get(id);
            if (!seen || entry.timestamp < seen.timestamp) byId.set(id, entry);
        }
    }
    return Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp);
}
