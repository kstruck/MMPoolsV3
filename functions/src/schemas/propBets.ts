/**
 * Input schemas for the propBets.ts SWEEP-LATER callables: gradeProp,
 * updatePropCard. PURE: zod only, no firebase imports.
 */

import { z } from "zod";
import { nullish } from "../lib/zodHelpers";

const poolId = z.string().trim().min(1).max(200);

/**
 * gradeProp — { poolId, questionId, correctOptionIndex }, exactly what
 * dbService.gradeProp sends. questionId is matched with === against
 * pool.props.questions[].id, so it is a LOOKUP KEY and must NOT be trimmed
 * (see PICKUP-CALLABLE-SWEEP.md; a trimmed key silently fails to find the
 * question and throws not-found).
 */
export const gradePropSchema = z
    .strictObject({
        poolId,
        questionId: z.string().min(1).max(100),
        // Required for `grade` (the default). `clear` takes the grade off;
        // `void` marks the question as scoring for nobody
        // (PLAN-SIDE-HUSTLE-READY item 6).
        correctOptionIndex: nullish(z.number().int().min(0).max(1000)),
        action: nullish(z.enum(["grade", "clear", "void"])),
        // Sent only when a commissioner accepts an AI suggestion: the
        // fingerprint of the question they read (SHA-256 hex), the feed id of
        // the game the suggestion was read from, and whether the pool stored
        // that game as its own when it was read.
        expect: nullish(z.strictObject({
            fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
            gameId: z.string().regex(/^\d{1,15}$/),
            linked: z.boolean(),
        })),
    })
    .superRefine((value, ctx) => {
        if ((value.action ?? "grade") === "grade" && typeof value.correctOptionIndex !== "number") {
            ctx.addIssue({ code: "custom", path: ["correctOptionIndex"], message: "Choose the correct answer." });
        }
    });

/**
 * managePropCard: the commissioner's card actions. Before this callable the
 * pool page wrote `propCards` from the browser, and the rules refused it for
 * everyone but a super admin: mark-paid and delete did nothing for a real
 * commissioner. `cardId` is a document id, so it is a lookup key: not trimmed.
 */
// `gameId` is the feed's id of the game the commissioner picked on the
// Grading tab. A props pool stores no game id, so it comes with the request.
export const suggestPropGradesSchema = z.strictObject({ poolId, gameId: z.string().regex(/^\d{1,15}$/) });

export const managePropCardSchema = z
    .strictObject({
        poolId,
        cardId: z.string().min(1).max(200),
        action: z.enum(["setPaid", "delete", "rename"]),
        isPaid: nullish(z.boolean()),
        userName: nullish(z.string().trim().min(1).max(100)),
    })
    .superRefine((value, ctx) => {
        if (value.action === "setPaid" && typeof value.isPaid !== "boolean") {
            ctx.addIssue({ code: "custom", path: ["isPaid"], message: "isPaid is required." });
        }
        if (value.action === "rename" && typeof value.userName !== "string") {
            ctx.addIssue({ code: "custom", path: ["userName"], message: "A name is required." });
        }
    });

/**
 * setPropTiebreakerResult: the actual tiebreaker value, or null to clear it.
 * 0 is a real value (a shutout quarter, zero sacks), so it is not "missing".
 */
export const setPropTiebreakerResultSchema = z.strictObject({
    poolId,
    value: z.union([z.number().finite().min(-1_000_000).max(1_000_000), z.null()]),
});

/**
 * repairPropsPools: SUPER_ADMIN. Dry run unless `dryRun` is exactly false.
 * `limit` caps the pools one run looks at; `poolId` repairs one named pool
 * (the only way to reach a props add-on on another pool type).
 */
export const repairPropsPoolsSchema = z.strictObject({
    dryRun: nullish(z.boolean()),
    limit: nullish(z.number().int().min(1).max(50)),
    poolId: nullish(poolId),
    startAfter: nullish(z.string().min(1).max(200)),
});

/**
 * updatePropCard — { poolId, cardId, answers, tiebreakerVal?, cardName? }.
 *
 * This is what dbService.updatePropCard calls for a player's own edit
 * (PLAN-SIDE-HUSTLE-READY item 2). Until then every FE path wrote
 * pools/{id}/propCards/{cardId} DIRECTLY with updateDoc, which the rules
 * refused for everyone but a super admin.
 *
 * `answers` mirrors purchasePropCardSchema exactly — same field, same doc.
 * `tiebreakerVal` accepts a number or a numeric string because the handler
 * coerces with Number(); both fall back to the stored value when absent.
 */
export const updatePropCardSchema = z.strictObject({
    poolId,
    cardId: z.string().min(1).max(200),
    answers: z
        .record(z.string().min(1).max(100), z.number().int().min(0).max(1000))
        .refine((o) => Object.keys(o).length <= 200, { message: "too many answers" }),
    tiebreakerVal: nullish(z.union([z.number().finite(), z.string().max(50)])),
    cardName: nullish(z.string().max(200)),
});

export type GradePropInput = z.infer<typeof gradePropSchema>;
export type SuggestPropGradesInput = z.infer<typeof suggestPropGradesSchema>;
export type ManagePropCardInput = z.infer<typeof managePropCardSchema>;
export type SetPropTiebreakerResultInput = z.infer<typeof setPropTiebreakerResultSchema>;
export type RepairPropsPoolsInput = z.infer<typeof repairPropsPoolsSchema>;
export type UpdatePropCardInput = z.infer<typeof updatePropCardSchema>;
