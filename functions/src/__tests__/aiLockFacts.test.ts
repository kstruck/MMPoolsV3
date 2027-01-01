import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import {
    poolLockFacts, squaresLockFacts, nflSeasonWeekFacts, isNFLSeasonPoolType, aiCurrentWeek, AI_WEEK_HOLD_LOOKBACK_MS,
} from "../lib/aiLockFacts";
import { weekLockAtFor, nextLockAtFor, gameLockAtFor } from "../shared/nflLockMode";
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

    it("NFL_PLAYOFFS: a stored lock time after the first kickoff is told as the kickoff", () => {
        const late = { season: "2026", isLocked: false, lockDate: Date.parse("2027-01-20T00:00:00.000Z") };
        expect(poolLockFacts("NFL_PLAYOFFS", late, BEFORE).picksCloseAtUtc).toBe("2027-01-16T21:30:00.000Z");
        expect(poolLockFacts("NFL_PLAYOFFS", late, Date.parse("2027-01-16T21:30:00.000Z")).isLocked).toBe(true);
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

describe("nflSeasonWeekFacts", () => {
    const MIN = 60_000;
    const THU = Date.parse("2026-12-18T01:15:00.000Z"); // Thu 8:15 PM ET
    const SUN1 = Date.parse("2026-12-20T18:00:00.000Z"); // Sun 1:00 PM ET
    const SUN2 = Date.parse("2026-12-20T21:25:00.000Z"); // Sun 4:25 PM ET
    const MON = Date.parse("2026-12-22T01:15:00.000Z"); // Mon 8:15 PM ET
    const WEEK = 16;
    const games = [
        { id: "sun1", startTime: SUN1, status: "SCHEDULED", spread: -3 },
        { id: "thu", startTime: THU, status: "SCHEDULED", spread: 1.5 },
        { id: "mon", startTime: MON, status: "SCHEDULED" },
        { id: "sun2", startTime: SUN2, status: "SCHEDULED" },
    ];
    const starts = games.map((g) => g.startTime);
    const EARLY = THU - 86_400_000;

    it("Survivor: the week locks once, 5 minutes before the first kickoff", () => {
        const pool = { settings: {} };
        const { lock, games: out } = nflSeasonWeekFacts("NFL_SURVIVOR", pool, WEEK, games, EARLY);
        const at = new Date(THU - 5 * MIN).toISOString();
        expect(lock.rule).toBe("PER_WEEK");
        expect(lock.week).toBe(WEEK);
        expect(lock.isLocked).toBe(false);
        expect(lock.picksCloseAtUtc).toBe(at);
        expect(lock.weekClosesAtUtc).toBe(at);
        expect(lock.picksCloseAtEastern).toContain("8:10");
        expect(lock.picksCloseAtEastern).toMatch(/EST|ET/);
        // Every game closes at the week deadline, the Monday game included.
        for (const g of out) {
            expect(g.pickLocksAtUtc, String(g.id)).toBe(at);
            expect(g.pickIsLocked, String(g.id)).toBe(false);
        }
        // It is the server's own number, not a second calculation.
        expect(lock.picksCloseAtUtc).toBe(new Date(weekLockAtFor({ type: "NFL_SURVIVOR", ...pool }, WEEK, starts)!).toISOString());
    });

    it("Survivor: a 60-minute buffer moves the deadline, and a frozen earlier one wins", () => {
        const sixty = nflSeasonWeekFacts("NFL_SURVIVOR", { settings: { lockBufferMinutes: 60 } }, WEEK, games, EARLY);
        expect(sixty.lock.picksCloseAtUtc).toBe(new Date(THU - 60 * MIN).toISOString());
        expect(sixty.lock.lockBufferMinutes).toBe(60);

        // The week was frozen at the 60-minute deadline; the buffer was then set to 5.
        const frozenAt = THU - 60 * MIN;
        const frozen = nflSeasonWeekFacts(
            "NFL_MARGIN", { settings: { lockBufferMinutes: 5 }, hardLockByWeek: { [WEEK]: frozenAt } }, WEEK, games, EARLY,
        );
        expect(frozen.lock.picksCloseAtUtc).toBe(new Date(frozenAt).toISOString());
    });

    it("Survivor: after the deadline the week is locked and every game says so", () => {
        const { lock, games: out } = nflSeasonWeekFacts("NFL_SURVIVOR", { settings: {} }, WEEK, games, THU - 4 * MIN);
        expect(lock.isLocked).toBe(true);
        expect(lock.locksAutomatically).toBe(false);
        expect(lock.picksCloseAtUtc).toBeNull();
        expect(lock.weekClosesAtUtc).toBe(new Date(THU - 5 * MIN).toISOString());
        expect(lock.note).toMatch(/Week 16 is locked/);
        expect(out.every((g) => g.pickIsLocked === true)).toBe(true);
    });

    const perGame = { settings: { lockMode: "PER_GAME", lockRuleVersion: 2 } };

    it("Pick'em per game: each game has its own lock, and picksCloseAt is the NEXT one", () => {
        const { lock, games: out } = nflSeasonWeekFacts("NFL_PICKEM", perGame, WEEK, games, EARLY);
        expect(lock.rule).toBe("PER_GAME");
        expect(lock.picksCloseAtUtc).toBe(new Date(THU - 5 * MIN).toISOString());
        // The week is not over until the LAST game locks.
        expect(lock.weekClosesAtUtc).toBe(new Date(MON - 5 * MIN).toISOString());
        const byId = Object.fromEntries(out.map((g) => [g.id, g]));
        expect(byId.thu.pickLocksAtUtc).toBe(new Date(THU - 5 * MIN).toISOString());
        expect(byId.sun1.pickLocksAtUtc).toBe(new Date(SUN1 - 5 * MIN).toISOString());
        expect(byId.mon.pickLocksAtUtc).toBe(new Date(MON - 5 * MIN).toISOString());
        expect(byId.mon.kickoffEastern).toContain("8:15");
        // The stored fields are kept, and the input order.
        expect(byId.sun1.spread).toBe(-3);
        expect(out.map((g) => g.id)).toEqual(["sun1", "thu", "mon", "sun2"]);
    });

    it("Pick'em per game: after Thursday locks, the next lock is Sunday's first game", () => {
        const now = THU + 60 * MIN;
        const { lock, games: out } = nflSeasonWeekFacts("NFL_PICKEM", perGame, WEEK, games, now);
        expect(lock.isLocked).toBe(false);
        expect(lock.picksCloseAtUtc).toBe(new Date(SUN1 - 5 * MIN).toISOString());
        expect(lock.picksCloseAtUtc).toBe(new Date(nextLockAtFor({ type: "NFL_PICKEM", ...perGame }, WEEK, starts, now)!).toISOString());
        const byId = Object.fromEntries(out.map((g) => [g.id, g]));
        expect(byId.thu.pickIsLocked).toBe(true);
        expect(byId.sun1.pickIsLocked).toBe(false);
    });

    it("Pick'em per game: a commissioner's extension moves each earlier lock later", () => {
        const override = SUN1; // extended to Sunday 1 PM
        const pool = { settings: { ...perGame.settings, weekLockOverrides: { [WEEK]: override } } };
        const { games: out } = nflSeasonWeekFacts("NFL_PICKEM", pool, WEEK, games, EARLY);
        const byId = Object.fromEntries(out.map((g) => [g.id, g]));
        expect(byId.thu.pickLocksAtUtc).toBe(new Date(override).toISOString());
        expect(byId.thu.pickLocksAtUtc).toBe(
            new Date(gameLockAtFor({ type: "NFL_PICKEM", ...pool }, WEEK, { startTime: THU, status: "SCHEDULED" })).toISOString(),
        );
        // A later game keeps its own lock: an extension only ever moves a lock later.
        expect(byId.mon.pickLocksAtUtc).toBe(new Date(MON - 5 * MIN).toISOString());
    });

    it("Pick'em weekly: one deadline for the whole week", () => {
        const pool = { settings: { lockMode: "WEEKLY", lockRuleVersion: 2 } };
        const { lock, games: out } = nflSeasonWeekFacts("NFL_PICKEM", pool, WEEK, games, EARLY);
        expect(lock.rule).toBe("PER_WEEK");
        expect(lock.picksCloseAtUtc).toBe(new Date(THU - 5 * MIN).toISOString());
        expect(new Set(out.map((g) => g.pickLocksAtUtc)).size).toBe(1);
    });

    it("gives the rule and no time when there is no usable game", () => {
        for (const none of [[], [{ id: "x" }], [{ id: "x", startTime: "soon" }], [{ id: "x", startTime: 0 }]]) {
            const { lock, games: out } = nflSeasonWeekFacts("NFL_SURVIVOR", { settings: {} }, WEEK, none, EARLY);
            expect(lock.picksCloseAtUtc).toBeNull();
            expect(lock.week).toBeNull();
            expect(lock.rule).toBe("PER_WEEK");
            expect(out.length).toBe(none.length);
            expect(out.every((g) => g.pickLocksAtUtc === null && g.pickIsLocked === null)).toBe(true);
        }
    });

    it("a game with no kickoff is sent with no lock time, and does not move the week's", () => {
        const { lock, games: out } = nflSeasonWeekFacts("NFL_SURVIVOR", { settings: {} }, WEEK, [...games, { id: "tbd" }], EARLY);
        expect(lock.picksCloseAtUtc).toBe(new Date(THU - 5 * MIN).toISOString());
        const tbd = out.find((g) => g.id === "tbd")!;
        expect(tbd.pickLocksAtUtc).toBeNull();
        expect(tbd.kickoffUtc).toBeNull();
    });

    it("never throws on an odd pool document", () => {
        for (const odd of [null, undefined, 7, "x", { settings: null }, { settings: { weekLockOverrides: "x" }, hardLockByWeek: 3 }]) {
            for (const type of ["NFL_PICKEM", "NFL_SURVIVOR", "NFL_MARGIN"]) {
                const { lock } = nflSeasonWeekFacts(type, odd, WEEK, games, EARLY);
                expect(typeof lock.note).toBe("string");
            }
        }
    });

    it("isNFLSeasonPoolType: the three season types, not the Playoff Challenge", () => {
        expect(["NFL_PICKEM", "NFL_SURVIVOR", "NFL_MARGIN"].every(isNFLSeasonPoolType)).toBe(true);
        expect(["NFL_PLAYOFFS", "SQUARES", "BRACKET", "PROPS", undefined, null].some(isNFLSeasonPoolType)).toBe(false);
    });
});

// The limit recorded on #871: from the last kickoff of a week until that game
// ends, "the earliest week with a game still to start" is already NEXT week.
describe("aiCurrentWeek", () => {
    const HOUR = 3_600_000;
    const MNF = Date.parse("2026-12-22T01:15:00.000Z"); // week 16's last kickoff
    const g = (over: Record<string, unknown>) => ({ seasonType: 2, week: 16, startTime: MNF, status: "IN_PROGRESS", ...over });

    it("holds the week while its last game is in progress", () => {
        expect(aiCurrentWeek(17, [g({})], 2, MNF + HOUR)).toBe(16);
    });

    it("moves to the next week when that game is FINAL", () => {
        expect(aiCurrentWeek(17, [g({ status: "FINAL" })], 2, MNF + 4 * HOUR)).toBe(17);
    });

    it("a game the feed still calls SCHEDULED after kickoff holds the week", () => {
        expect(aiCurrentWeek(17, [g({ status: "SCHEDULED" })], 2, MNF + 60_000)).toBe(16);
        expect(aiCurrentWeek(17, [g({ status: undefined })], 2, MNF + 60_000)).toBe(16);
    });

    it("a CANCELLED game does not hold the week", () => {
        expect(aiCurrentWeek(17, [g({ status: "CANCELLED" })], 2, MNF + HOUR)).toBe(17);
    });

    it("no game held: the reminders' week, unchanged", () => {
        expect(aiCurrentWeek(16, [], 2, MNF - HOUR)).toBe(16);
        expect(aiCurrentWeek(null, [], 2, MNF)).toBeNull();
        // Mid-week: Thursday is final, Sunday is still to start.
        expect(aiCurrentWeek(16, [g({ status: "FINAL", startTime: MNF - 96 * HOUR })], 2, MNF - 72 * HOUR)).toBe(16);
    });

    it("the last game of the season: held with no next week, then null", () => {
        expect(aiCurrentWeek(null, [g({ week: 18 })], 2, MNF + HOUR)).toBe(18);
        expect(aiCurrentWeek(null, [g({ week: 18, status: "FINAL" })], 2, MNF + 4 * HOUR)).toBeNull();
    });

    it("ignores a different season type, a future game and a stale game", () => {
        expect(aiCurrentWeek(17, [g({ seasonType: 3 })], 2, MNF + HOUR)).toBe(17);
        expect(aiCurrentWeek(17, [g({})], 2, MNF - 1)).toBe(17);
        // A postponed game left SCHEDULED must not hold an old week for ever.
        expect(aiCurrentWeek(17, [g({ status: "SCHEDULED" })], 2, MNF + AI_WEEK_HOLD_LOOKBACK_MS)).toBe(17);
        expect(aiCurrentWeek(17, [g({ status: "SCHEDULED" })], 2, MNF + AI_WEEK_HOLD_LOOKBACK_MS - 1)).toBe(16);
    });

    it("takes the earliest held week and never a week later than the reminders'", () => {
        expect(aiCurrentWeek(17, [g({ week: 16 }), g({ week: 15 })], 2, MNF + HOUR)).toBe(15);
        expect(aiCurrentWeek(16, [g({ week: 17 })], 2, MNF + HOUR)).toBe(16);
    });

    it("skips a game with no usable week or kickoff, and never throws", () => {
        for (const bad of [{ week: "x" }, { week: 0 }, { week: 1.5 }, { startTime: "soon" }, { startTime: 0 }]) {
            expect(aiCurrentWeek(17, [g(bad)], 2, MNF + HOUR), JSON.stringify(bad)).toBe(17);
        }
        expect(aiCurrentWeek(17, [{}], 2, MNF)).toBe(17);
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
            const want = context === "NFL_POOL_INSIGHT"
                ? /\n {12}lock: weekFacts \? weekFacts\.lock : poolLockFacts\(poolType, poolRaw, now\),/
                : /\n {12}lock: poolLockFacts\(poolType, (pool|poolRaw), Date\.now\(\)\),/;
            expect(literal, context).toMatch(want);
        }
    });

    // 2026-12-13: the NFL branch sent `limit(32)` games of the season in no
    // order, so no lock time could be worked out and the AI got the rule alone.
    it("NFL pools: the games are the reminders job's current week, in full", () => {
        const src = fs.readFileSync(path.join(__dirname, "..", "aiCommissioner.ts"), "utf8");
        const start = src.indexOf("} else if (poolType.startsWith('NFL_')) {");
        const branch = src.slice(start, src.indexOf("} else if (poolType === 'PROPS') {"));
        expect(start).toBeGreaterThan(-1);
        // The week comes from the one loader the reminders use.
        expect(branch).toContain("await loadWeekContext(db, poolRaw.season, seasonType, now)");
        // The week query has no limit; only the no-week fallback keeps one.
        expect(branch).toMatch(/currentWeek !== null\s*\?\s*await gamesQuery\.where\('week', '==', currentWeek\)\.get\(\)\s*:\s*await gamesQuery\.limit\(32\)\.get\(\)/);
        expect(branch.match(/\.limit\(32\)/g)?.length).toBe(1);
        // The week is held until its last game is FINAL, off the (season, startTime) index.
        expect(branch).toContain("currentWeek = aiCurrentWeek(nextWeek, startedSnap.docs.map(d => d.data()), seasonType, now);");
        expect(branch).toMatch(/\.where\('season', '==', poolRaw\.season\)\s*\.where\('startTime', '>', now - AI_WEEK_HOLD_LOOKBACK_MS\)\s*\.where\('startTime', '<=', now\)\s*\.get\(\)/);
        // Spreads are still resolved before the model sees a game.
        expect(branch).toContain("await resolveGameSpreads(");
        expect(branch).toContain("nflSeasonWeekFacts(poolType, poolRaw, currentWeek, resolvedGames, now)");
        expect(branch).toContain("games: weekFacts ? weekFacts.games : resolvedGames");
        const reminders = fs.readFileSync(path.join(__dirname, "..", "reminders.ts"), "utf8");
        expect(reminders).toContain("export async function loadWeekContext(");
    });
});
