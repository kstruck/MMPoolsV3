import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { poolLockFacts, squaresLockFacts } from "../lib/aiLockFacts";
import { squaresPicksCloseMs, SQUARES_LOCK_LEAD_MS } from "../shared/squaresDefaults";

// Kickoff of the pool in Kevin's report (2026-12-13): the page read
// "Grid locks Fri, Dec 25, 2:29 PM" in Mountain time, i.e. 30 s before a
// 21:30 UTC lock time.
const LOCK_AT = Date.parse("2026-12-25T21:30:00.000Z");
const BEFORE = LOCK_AT - 86_400_000;
const AFTER = LOCK_AT + 1;

const openPool = {
    isLocked: false,
    reminders: { lock: { enabled: true, lockAt: LOCK_AT } },
    scores: { startTime: "2026-12-25T21:30:00.000Z" },
};

describe("squaresLockFacts", () => {
    it("gives the AI the same moment the pool page shows", () => {
        const facts = squaresLockFacts(openPool, BEFORE);
        expect(facts.picksCloseAtUtc).toBe(new Date(squaresPicksCloseMs(openPool)!).toISOString());
        expect(facts.picksCloseAtUtc).toBe(new Date(LOCK_AT - SQUARES_LOCK_LEAD_MS).toISOString());
        expect(facts.isLocked).toBe(false);
        expect(facts.locksAutomatically).toBe(true);
        expect(facts.rule).toBe("ONE_TIME");
    });

    it("writes the time for a person, in Eastern time with the zone named", () => {
        const facts = squaresLockFacts(openPool, BEFORE);
        expect(facts.picksCloseAtEastern).toContain("Dec 25");
        expect(facts.picksCloseAtEastern).toContain("4:29");
        expect(facts.picksCloseAtEastern).toMatch(/EST|ET/);
        expect(facts.gameStartUtc).toBe("2026-12-25T21:30:00.000Z");
        expect(facts.gameStartEastern).toContain("4:30");
    });

    it("says there is no automatic lock when the lock is off", () => {
        const facts = squaresLockFacts({ ...openPool, reminders: { lock: { enabled: false, lockAt: LOCK_AT } } }, BEFORE);
        expect(facts.picksCloseAtUtc).toBeNull();
        expect(facts.picksCloseAtEastern).toBeNull();
        expect(facts.locksAutomatically).toBe(false);
        expect(facts.note).toMatch(/no automatic lock time/);
    });

    it("says the grid is locked when it is, and does not call the lock automatic", () => {
        const facts = squaresLockFacts({ ...openPool, isLocked: true }, BEFORE);
        expect(facts.isLocked).toBe(true);
        expect(facts.locksAutomatically).toBe(false);
        expect(facts.note).toMatch(/locked now/);
    });

    it("a started game is a closed grid, even with the lock flag not yet written (codex r2)", () => {
        // Kickoff passed, by the scores' start time.
        const late = squaresLockFacts(openPool, AFTER);
        expect(late.isLocked).toBe(true);
        expect(late.locksAutomatically).toBe(false);
        expect(late.note).toMatch(/game has started/);
        // By the server-owned gameTime, with no start time in the scores.
        expect(squaresLockFacts({ isLocked: false, gameTime: LOCK_AT }, AFTER).isLocked).toBe(true);
        // By the feed status, before the stored kickoff.
        expect(squaresLockFacts({ ...openPool, scores: { ...openPool.scores, gameStatus: "in" } }, BEFORE).isLocked).toBe(true);
        // By points on the board.
        expect(squaresLockFacts({ ...openPool, scores: { ...openPool.scores, current: { home: 3, away: 0 } } }, BEFORE).isLocked).toBe(true);
    });

    it("reports kickoff from gameTime when the scores hold no start time (codex r3)", () => {
        const facts = squaresLockFacts({ isLocked: false, gameTime: LOCK_AT }, BEFORE);
        expect(facts.gameStartUtc).toBe("2026-12-25T21:30:00.000Z");
        expect(facts.gameStartEastern).toContain("4:30");
        // The scores' start time wins when both are there.
        const both = squaresLockFacts({ ...openPool, gameTime: LOCK_AT + 3_600_000 }, BEFORE);
        expect(both.gameStartUtc).toBe("2026-12-25T21:30:00.000Z");
    });

    it("does not throw on a pool document with an odd shape", () => {
        for (const odd of [null, undefined, 7, "x", {}, { reminders: null, scores: null }, { scores: { startTime: "not a date" } }]) {
            const facts = squaresLockFacts(odd, BEFORE);
            expect(facts.picksCloseAtUtc).toBeNull();
            expect(facts.gameStartUtc).toBeNull();
        }
    });
});

describe("poolLockFacts", () => {
    it("SQUARES and an unknown type read the squares lock", () => {
        expect(poolLockFacts("SQUARES", openPool, BEFORE)).toEqual(squaresLockFacts(openPool, BEFORE));
        expect(poolLockFacts(undefined, openPool, BEFORE)).toEqual(squaresLockFacts(openPool, BEFORE));
    });

    it("BRACKET: the root lockAt, as a number or a Firestore Timestamp", () => {
        const open = poolLockFacts("BRACKET", { status: "OPEN", lockAt: LOCK_AT }, BEFORE);
        expect(open.picksCloseAtUtc).toBe("2026-12-25T21:30:00.000Z");
        expect(open.isLocked).toBe(false);
        expect(open.locksAutomatically).toBe(true);
        const stamp = poolLockFacts("BRACKET", { status: "OPEN", lockAt: { toMillis: () => LOCK_AT } }, BEFORE);
        expect(stamp.picksCloseAtUtc).toBe("2026-12-25T21:30:00.000Z");
    });

    it("BRACKET: lockAt 0 is 'not set', never 1970", () => {
        const facts = poolLockFacts("BRACKET", { status: "DRAFT", lockAt: 0 }, BEFORE);
        expect(facts.picksCloseAtUtc).toBeNull();
        expect(facts.isLocked).toBe(false);
        expect(facts.note).toMatch(/no lock time is set yet/);
    });

    it("BRACKET: locked by status, or by the clock", () => {
        for (const status of ["LOCKED", "LIVE", "COMPLETED", "locked"]) {
            expect(poolLockFacts("BRACKET", { status, lockAt: LOCK_AT }, BEFORE).isLocked, status).toBe(true);
        }
        const past = poolLockFacts("BRACKET", { status: "OPEN", lockAt: LOCK_AT }, AFTER);
        expect(past.isLocked).toBe(true);
        expect(past.locksAutomatically).toBe(false);
    });

    it("PROPS and NFL_PLAYOFFS: the lockDate the server enforces", () => {
        for (const type of ["PROPS", "NFL_PLAYOFFS"]) {
            const open = poolLockFacts(type, { isLocked: false, lockDate: LOCK_AT }, BEFORE);
            expect(open.picksCloseAtUtc, type).toBe("2026-12-25T21:30:00.000Z");
            expect(open.isLocked, type).toBe(false);
            expect(poolLockFacts(type, { isLocked: false, lockDate: LOCK_AT }, AFTER).isLocked, type).toBe(true);
            expect(poolLockFacts(type, { isLocked: true, lockDate: LOCK_AT }, BEFORE).isLocked, type).toBe(true);
            const none = poolLockFacts(type, { isLocked: false }, BEFORE);
            expect(none.picksCloseAtUtc, type).toBeNull();
            expect(none.note, type).toMatch(/no lock time is set/);
        }
    });

    it("NFL_PLAYOFFS: closed once a result exists or the picks are revealed", () => {
        expect(poolLockFacts("NFL_PLAYOFFS", { isLocked: false, picksRevealed: true }, BEFORE).isLocked).toBe(true);
    });

    it("NFL season pools: a rule and a buffer, never a made-up time", () => {
        const survivor = poolLockFacts("NFL_SURVIVOR", { settings: { lockBufferMinutes: 30 } }, BEFORE);
        expect(survivor.rule).toBe("PER_WEEK");
        expect(survivor.lockBufferMinutes).toBe(30);
        expect(survivor.picksCloseAtUtc).toBeNull();
        expect(survivor.note).toMatch(/30 minutes before that week's first kickoff/);

        const pickem = poolLockFacts("NFL_PICKEM", { settings: { lockMode: "PER_GAME", lockRuleVersion: 2 } }, BEFORE);
        expect(pickem.rule).toBe("PER_GAME");
        expect(pickem.lockBufferMinutes).toBe(5);
        expect(pickem.note).toMatch(/Each game locks by itself, 5 minutes/);

        // Survivor is weekly whatever its stored settings say.
        expect(poolLockFacts("NFL_MARGIN", { settings: { lockMode: "PER_GAME" } }, BEFORE).rule).toBe("PER_WEEK");
        // A hard-lock pool with a garbage buffer reports the preset the server enforces.
        expect(poolLockFacts("NFL_SURVIVOR", { settings: { lockBufferMinutes: 9999 } }, BEFORE).lockBufferMinutes).toBe(5);
    });

    it("never throws, whatever the type and the document", () => {
        for (const type of ["SQUARES", "BRACKET", "PROPS", "NFL_PLAYOFFS", "NFL_PICKEM", "NFL_SURVIVOR", "NFL_MARGIN", "NOPE", undefined, null]) {
            for (const odd of [null, undefined, 7, "x", {}, { settings: null, reminders: null, scores: null, lockAt: "x", lockDate: {} }]) {
                const facts = poolLockFacts(type, odd, BEFORE);
                expect(typeof facts.note, String(type)).toBe("string");
                expect(facts.picksCloseAtUtc, String(type)).toBeNull();
            }
        }
    });
});

describe("onAIRequest facts", () => {
    // The helper is of no use if the trigger does not send it. The trigger
    // needs firebase-admin, so its source is read: each of the four branches
    // of onAIRequest must put `lock` in the facts it hands the model.
    it("puts the lock facts in what the model is given, for every pool type", () => {
        const src = fs.readFileSync(path.join(__dirname, "..", "aiCommissioner.ts"), "utf8");
        const start = src.indexOf("export const onAIRequest");
        const end = src.indexOf("export const onWeeklyRecapCreated");
        const trigger = src.slice(start, end);
        for (const context of ["BRACKET_INSIGHT", "NFL_POOL_INSIGHT", "PROPS_INSIGHT", "DISPUTE_RESOLUTION"]) {
            const at = trigger.indexOf(`context: "${context}"`);
            expect(at, context).toBeGreaterThan(-1);
            // Up to the end of that `facts = { ... };` literal.
            const literal = trigger.slice(at, trigger.indexOf("\n        };", at));
            expect(literal, context).toMatch(/\n {12}lock: poolLockFacts\(poolType, (pool|poolRaw), Date\.now\(\)\),/);
        }
    });
});
