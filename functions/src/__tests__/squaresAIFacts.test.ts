import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { squaresLockFacts } from "../lib/squaresAIFacts";
import { squaresPicksCloseMs, SQUARES_LOCK_LEAD_MS } from "../shared/squaresDefaults";

// Kickoff of the pool in Kevin's report (2026-12-13): the page read
// "Grid locks Fri, Dec 25, 2:29 PM" in Mountain time, i.e. 30 s before a
// 21:30 UTC lock time.
const LOCK_AT = Date.parse("2026-12-25T21:30:00.000Z");

const openPool = {
    isLocked: false,
    reminders: { lock: { enabled: true, lockAt: LOCK_AT } },
    scores: { startTime: "2026-12-25T21:30:00.000Z" },
};

describe("squaresLockFacts", () => {
    it("gives the AI the same moment the pool page shows", () => {
        const facts = squaresLockFacts(openPool);
        expect(facts.picksCloseAtUtc).toBe(new Date(squaresPicksCloseMs(openPool)!).toISOString());
        expect(facts.picksCloseAtUtc).toBe(new Date(LOCK_AT - SQUARES_LOCK_LEAD_MS).toISOString());
        expect(facts.isLocked).toBe(false);
        expect(facts.locksAutomatically).toBe(true);
    });

    it("writes the time for a person, in Eastern time with the zone named", () => {
        const facts = squaresLockFacts(openPool);
        expect(facts.picksCloseAtEastern).toContain("Dec 25");
        expect(facts.picksCloseAtEastern).toContain("4:29");
        expect(facts.picksCloseAtEastern).toMatch(/EST|ET/);
        expect(facts.gameStartUtc).toBe("2026-12-25T21:30:00.000Z");
        expect(facts.gameStartEastern).toContain("4:30");
    });

    it("says there is no automatic lock when the lock is off", () => {
        const facts = squaresLockFacts({ ...openPool, reminders: { lock: { enabled: false, lockAt: LOCK_AT } } });
        expect(facts.picksCloseAtUtc).toBeNull();
        expect(facts.picksCloseAtEastern).toBeNull();
        expect(facts.locksAutomatically).toBe(false);
        expect(facts.note).toMatch(/no automatic lock time/);
    });

    it("says the grid is locked when it is, and does not call the lock automatic", () => {
        const facts = squaresLockFacts({ ...openPool, isLocked: true });
        expect(facts.isLocked).toBe(true);
        expect(facts.locksAutomatically).toBe(false);
        expect(facts.note).toMatch(/locked now/);
    });

    it("does not throw on a pool document with an odd shape", () => {
        for (const odd of [null, undefined, 7, "x", {}, { reminders: null, scores: null }, { scores: { startTime: "not a date" } }]) {
            const facts = squaresLockFacts(odd);
            expect(facts.picksCloseAtUtc).toBeNull();
            expect(facts.gameStartUtc).toBeNull();
        }
    });
});

describe("onAIRequest squares facts", () => {
    // The helper is of no use if the trigger does not send it. The trigger
    // needs firebase-admin, so its source is read: the squares branch must put
    // `gridLock` in the facts it hands the model.
    it("puts the lock facts in what the model is given", () => {
        const src = fs.readFileSync(path.join(__dirname, "..", "aiCommissioner.ts"), "utf8");
        const squaresBranch = src.slice(src.indexOf('context: "DISPUTE_RESOLUTION"'));
        expect(squaresBranch.slice(0, 1200)).toContain("gridLock: squaresLockFacts(pool)");
    });
});
