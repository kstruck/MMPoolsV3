import { describe, it, expect } from "vitest";
import {
    scoreBracketEntriesSchema,
    finalizeTournamentPayoutsSchema,
    correctBracketAwardsSchema,
} from "../schemas/bracketScoring";

const okScore = (d: unknown) => scoreBracketEntriesSchema.safeParse(d).success;
const okFinalize = (d: unknown) => finalizeTournamentPayoutsSchema.safeParse(d).success;

describe("scoreBracketEntriesSchema", () => {
    // Omitting tournamentId is the GLOBAL form (score every pool-linked
    // tournament) — the OperationsPanel button relies on it, so it must parse.
    it("accepts both the targeted and the global form", () => {
        expect(okScore({ tournamentId: "t1" })).toBe(true);
        expect(okScore({})).toBe(true);
    });

    it("accepts a no-arg call (null/undefined) — the httpsCallable(fn)() quirk", () => {
        expect(okScore(null)).toBe(true);
        expect(okScore(undefined)).toBe(true);
    });

    it("rejects an empty-string tournamentId and unknown fields", () => {
        expect(okScore({ tournamentId: "" })).toBe(false);
        expect(okScore({ tournamentId: "t1", force: true })).toBe(false);
    });
});

describe("finalizeTournamentPayoutsSchema", () => {
    // Required here, unlike scoreBracketEntries — the old hand check threw
    // invalid-argument on a missing id.
    it("accepts a tournamentId", () => {
        expect(okFinalize({ tournamentId: "t1" })).toBe(true);
    });

    it("rejects a missing/empty tournamentId and unknown fields", () => {
        expect(okFinalize({})).toBe(false);
        expect(okFinalize({ tournamentId: "" })).toBe(false);
        expect(okFinalize({ tournamentId: "t1", dryRun: true })).toBe(false);
    });
});

describe("correctBracketAwardsSchema", () => {
    const ok = (d: unknown) => correctBracketAwardsSchema.safeParse(d).success;
    const previewId = "a".repeat(64);

    it("takes a preview, or a confirm with its preview id and a reason", () => {
        expect(ok({ poolId: "p" })).toBe(true);
        expect(ok({ poolId: "p", previewId, reason: "Game 63 was corrected" })).toBe(true);
    });

    it("never reads a half-made confirm as either one", () => {
        expect(ok({ poolId: "p", previewId })).toBe(false);
        expect(ok({ poolId: "p", reason: "Game 63 was corrected" })).toBe(false);
        expect(ok({ poolId: "p", previewId: "short", reason: "Game 63 was corrected" })).toBe(false);
        expect(ok({ poolId: "p", previewId, reason: "   " })).toBe(false);
        expect(ok({})).toBe(false);
    });
});
