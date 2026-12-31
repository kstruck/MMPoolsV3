import * as admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";
import { validated } from "./lib/validated";
import { hasConfirmedRole } from "./lib/confirmedRole";
import { getBracketRosterSchema } from "./schemas/bracketPools";

/**
 * What a commissioner may see of an entry before the pool locks: who entered,
 * and who paid. `picks` and `tieBreakerPrediction` are left out on purpose.
 * Kevin, 2026-08-12: "Pool commissioners should not see picks until pool lock."
 * This list is also the read mask, so the picks never leave the database.
 */
const ROSTER_FIELDS = [
    "poolId", "ownerUid", "name", "status", "paidStatus", "paymentMethod",
    "score", "createdAt", "updatedAt",
] as const;

/**
 * getBracketRoster: the entry list of a bracket pool, without the brackets.
 *
 * firestore.rules cannot hide one field of a document, so the pool's owner and
 * manager read this list here instead (PLAN-BRACKET-LAUNCH-BUGS, bug 2). After
 * the lock the rules let them read the entries directly.
 */
export const getBracketRoster = validated(
    { schema: getBracketRosterSchema, label: "getBracketRoster", appCheck: "monitor" },
    async ({ poolId }, request) => {
        const uid = request.auth!.uid;
        const poolRef = admin.firestore().collection("pools").doc(poolId);
        const pool = (await poolRef.get()).data();
        if (!pool) throw new HttpsError("not-found", "Pool not found.");

        const isCommissioner = pool.ownerId === uid || pool.managerUid === uid;
        if (!isCommissioner && !(await hasConfirmedRole(request, "SUPER_ADMIN"))) {
            throw new HttpsError("permission-denied", "Only the commissioner can see this list.");
        }
        if (pool.type !== "BRACKET") {
            throw new HttpsError("failed-precondition", "This is not a bracket pool.");
        }

        const snap = await poolRef.collection("entries").select(...ROSTER_FIELDS).get();
        return { entries: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
    },
);
