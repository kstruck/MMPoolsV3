import { describe, it, expect } from "vitest";
import { gradePropSchema, updatePropCardSchema } from "../schemas/propBets";

const okGrade = (d: unknown) => gradePropSchema.safeParse(d).success;
const okUpdate = (d: unknown) => updatePropCardSchema.safeParse(d).success;

describe("gradePropSchema", () => {
    // Exactly what dbService.gradeProp sends.
    it("accepts the real client payload", () => {
        expect(okGrade({ poolId: "p1", questionId: "q1", correctOptionIndex: 2 })).toBe(true);
        expect(okGrade({ poolId: "p1", questionId: "q1", correctOptionIndex: 0 })).toBe(true);
    });

    // questionId is matched with === against props.questions[].id, so it is a
    // lookup key and must survive verbatim.
    it("preserves whitespace in questionId (lookup key)", () => {
        const parsed = gradePropSchema.parse({
            poolId: "p1",
            questionId: " q1 ",
            correctOptionIndex: 1,
        });
        expect(parsed.questionId).toBe(" q1 ");
    });

    it("rejects missing fields, wrong types, and unknown keys", () => {
        expect(okGrade({ poolId: "p1", questionId: "q1" })).toBe(false);
        expect(okGrade({ poolId: "p1", questionId: "q1", correctOptionIndex: -1 })).toBe(false);
        expect(okGrade({ poolId: "p1", questionId: "q1", correctOptionIndex: 1.5 })).toBe(false);
        expect(okGrade({ poolId: "p1", questionId: "q1", correctOptionIndex: "2" })).toBe(false);
        expect(okGrade({ poolId: "p1", questionId: "q1", correctOptionIndex: 1, x: 1 })).toBe(false);
    });
});

describe("updatePropCardSchema", () => {
    it("accepts the shape the handler destructures", () => {
        expect(
            okUpdate({ poolId: "p1", cardId: "c1", answers: { q1: 0, q2: 3 } }),
        ).toBe(true);
        expect(
            okUpdate({
                poolId: "p1",
                cardId: "c1",
                answers: { q1: 1 },
                tiebreakerVal: 42,
                cardName: "My Card",
            }),
        ).toBe(true);
    });

    // The handler coerces with Number(), so a numeric string is legitimate.
    it("accepts a numeric-string tiebreakerVal and explicit nulls", () => {
        expect(okUpdate({ poolId: "p1", cardId: "c1", answers: {}, tiebreakerVal: "42" })).toBe(true);
        expect(
            okUpdate({ poolId: "p1", cardId: "c1", answers: {}, tiebreakerVal: null, cardName: null }),
        ).toBe(true);
    });

    it("rejects missing required fields, bad answers, and unknown keys", () => {
        expect(okUpdate({ poolId: "p1", cardId: "c1" })).toBe(false);
        expect(okUpdate({ poolId: "p1", answers: {} })).toBe(false);
        expect(okUpdate({ poolId: "p1", cardId: "c1", answers: { q1: "0" } })).toBe(false);
        expect(okUpdate({ poolId: "p1", cardId: "c1", answers: {}, evil: 1 })).toBe(false);
    });
});

// PLAN-SIDE-HUSTLE-READY: the new shapes.
describe("gradePropSchema actions", () => {
    it("clear and void need no answer; grade (the default) does", () => {
        expect(okGrade({ poolId: "p1", questionId: "q1", action: "clear" })).toBe(true);
        expect(okGrade({ poolId: "p1", questionId: "q1", action: "void" })).toBe(true);
        expect(okGrade({ poolId: "p1", questionId: "q1", action: "grade" })).toBe(false);
        expect(okGrade({ poolId: "p1", questionId: "q1", action: "grade", correctOptionIndex: 0 })).toBe(true);
        expect(okGrade({ poolId: "p1", questionId: "q1", action: "delete" })).toBe(false);
    });
});

describe("managePropCardSchema", async () => {
    const { managePropCardSchema } = await import("../schemas/propBets");
    const ok = (d: unknown) => managePropCardSchema.safeParse(d).success;

    it("each action needs its own field", () => {
        expect(ok({ poolId: "p1", cardId: "c1", action: "delete" })).toBe(true);
        expect(ok({ poolId: "p1", cardId: "c1", action: "setPaid", isPaid: false })).toBe(true);
        expect(ok({ poolId: "p1", cardId: "c1", action: "setPaid" })).toBe(false);
        expect(ok({ poolId: "p1", cardId: "c1", action: "rename", userName: "Ann" })).toBe(true);
        expect(ok({ poolId: "p1", cardId: "c1", action: "rename", userName: "   " })).toBe(false);
        expect(ok({ poolId: "p1", cardId: "c1", action: "rename" })).toBe(false);
    });

    it("refuses an unknown action and an unknown key (no way to send a score or an email)", () => {
        expect(ok({ poolId: "p1", cardId: "c1", action: "setScore", score: 9 })).toBe(false);
        expect(ok({ poolId: "p1", cardId: "c1", action: "setPaid", isPaid: true, score: 9 })).toBe(false);
        expect(ok({ poolId: "p1", cardId: "c1", action: "rename", userName: "Ann", userEmail: "a@b.c" })).toBe(false);
    });
});

describe("setPropTiebreakerResultSchema and repairPropsPoolsSchema", async () => {
    const { setPropTiebreakerResultSchema, repairPropsPoolsSchema } = await import("../schemas/propBets");

    it("the tiebreaker result is a finite number or null; 0 is a number", () => {
        const ok = (d: unknown) => setPropTiebreakerResultSchema.safeParse(d).success;
        expect(ok({ poolId: "p1", value: 0 })).toBe(true);
        expect(ok({ poolId: "p1", value: 45.5 })).toBe(true);
        expect(ok({ poolId: "p1", value: null })).toBe(true);
        expect(ok({ poolId: "p1" })).toBe(false);
        expect(ok({ poolId: "p1", value: "45" })).toBe(false);
        expect(ok({ poolId: "p1", value: Number.POSITIVE_INFINITY })).toBe(false);
    });

    it("the repair takes no input, or a bounded one", () => {
        const ok = (d: unknown) => repairPropsPoolsSchema.safeParse(d).success;
        expect(ok({})).toBe(true);
        expect(ok({ dryRun: false, limit: 50, poolId: "p1" })).toBe(true);
        expect(ok({ limit: 51 })).toBe(false);
        expect(ok({ dryRun: "false" })).toBe(false);
        expect(ok({ apply: true })).toBe(false);
    });
});
