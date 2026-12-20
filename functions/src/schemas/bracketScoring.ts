/**
 * Input schemas for the bracketScoring.ts SWEEP-LATER callables:
 * scoreBracketEntries, finalizeTournamentPayouts, correctBracketAwards.
 * PURE: zod only, no firebase imports.
 */

import { z } from "zod";

const tournamentId = z.string().trim().min(1).max(200);

/**
 * scoreBracketEntries (SUPER_ADMIN) — tournamentId is OPTIONAL and the omission
 * is meaningful, not a mistake: with an id it scores that tournament, without
 * one it scores every tournament linked to a BRACKET pool. The OperationsPanel
 * "Score Bracket Entries" button deliberately calls it with no id (the global
 * form). Keeps the null->{} preprocess so a bare no-arg call still parses.
 */
export const scoreBracketEntriesSchema = z.preprocess(
    (v) => v ?? {},
    z.strictObject({
        tournamentId: tournamentId.optional(),
    }),
);

/** finalizeTournamentPayouts (SUPER_ADMIN) — { tournamentId }, required. */
export const finalizeTournamentPayoutsSchema = z.strictObject({
    tournamentId,
});

/**
 * correctBracketAwards (SUPER_ADMIN) — `{ poolId }` previews and writes nothing.
 * Adding the `previewId` it returned, with a reason, applies that exact preview.
 */
export const correctBracketAwardsSchema = z.union([
    z.strictObject({ poolId: z.string().trim().min(1).max(200) }),
    z.strictObject({
        poolId: z.string().trim().min(1).max(200),
        previewId: z.string().regex(/^[0-9a-f]{64}$/),
        reason: z.string().trim().min(5).max(500),
    }),
]);

export type ScoreBracketEntriesInput = z.infer<typeof scoreBracketEntriesSchema>;
export type FinalizeTournamentPayoutsInput = z.infer<typeof finalizeTournamentPayoutsSchema>;
