import { describe, it, expect, vi } from "vitest";
import { fetchGameSummary, summaryGameId, summaryIsFinal, type SummaryFetch, type SummaryResponse } from "../lib/espnGameSummary";

const ID = "401772988";
const body = (text: string): SummaryResponse["body"] => new Response(text).body as unknown as SummaryResponse["body"];
const ok = (json: unknown): SummaryResponse => ({ ok: true, status: 200, body: body(JSON.stringify(json)) });
const status = (code: number): SummaryResponse => ({ ok: false, status: code, body: null });
const game = (id: string, completed: boolean) => ({ header: { id, competitions: [{ status: { type: { completed } } }] } });
const fast = { retryWaitMs: 0 };

describe("fetchGameSummary", () => {
    it("finds an NFL game on the first request", async () => {
        const f = vi.fn<SummaryFetch>().mockResolvedValue(ok(game(ID, true)));
        const res = await fetchGameSummary(ID, { fetchImpl: f, ...fast });
        expect(res).toMatchObject({ kind: "found", final: true });
        expect(f).toHaveBeenCalledTimes(1);
        expect(f.mock.calls[0][0]).toBe(`https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${ID}`);
    });

    it("asks the college feed when the NFL feed does not have the game", async () => {
        const f = vi.fn<SummaryFetch>().mockResolvedValueOnce(status(404)).mockResolvedValueOnce(ok(game(ID, false)));
        const res = await fetchGameSummary(ID, { fetchImpl: f, ...fast });
        expect(res).toMatchObject({ kind: "found", final: false });
        expect(f.mock.calls[1][0]).toContain("/football/college-football/summary?event=");
    });

    it("does not take a body that is another game", async () => {
        const f = vi.fn<SummaryFetch>().mockImplementation(async () => ok(game("999", true)));
        expect(await fetchGameSummary(ID, { fetchImpl: f, ...fast })).toEqual({ kind: "not-found" });
        expect(f).toHaveBeenCalledTimes(2); // both leagues were asked
    });

    it("is unreachable after two 5xx answers, and does NOT try the other league", async () => {
        const f = vi.fn<SummaryFetch>().mockImplementation(async () => status(503));
        expect(await fetchGameSummary(ID, { fetchImpl: f, ...fast })).toEqual({ kind: "unreachable" });
        expect(f).toHaveBeenCalledTimes(2);
        expect(f.mock.calls.every((c) => c[0].includes("/football/nfl/"))).toBe(true);
    });

    it("lets go of every request it leaves, so an unread error body does not stay open", async () => {
        const signals: AbortSignal[] = [];
        const fetchImpl = vi.fn(async (_url: string, init: { signal: AbortSignal }) => {
            signals.push(init.signal);
            return { ok: false, status: signals.length <= 2 ? 503 : 404, body: null } as SummaryResponse;
        });
        expect((await fetchGameSummary("401772988", { fetchImpl, retryWaitMs: 0 })).kind).toBe("unreachable");
        expect(signals).toHaveLength(2);
        expect(signals.every((s) => s.aborted)).toBe(true);
        expect((await fetchGameSummary("401772988", { fetchImpl, retryWaitMs: 0 })).kind).toBe("not-found"); // 404 on both leagues
        expect(signals).toHaveLength(4);
        expect(signals.every((s) => s.aborted)).toBe(true);
    });

    it("is unreachable when the network fails twice", async () => {
        const f = vi.fn<SummaryFetch>().mockRejectedValue(new Error("ECONNRESET"));
        expect(await fetchGameSummary(ID, { fetchImpl: f, ...fast })).toEqual({ kind: "unreachable" });
    });

    it("stops reading a body past the byte limit and does not parse it", async () => {
        const parse = vi.spyOn(JSON, "parse");
        const f = vi.fn<SummaryFetch>().mockImplementation(async () => ({ ok: true, status: 200, body: body("x".repeat(5000)) }));
        expect(await fetchGameSummary(ID, { fetchImpl: f, maxBytes: 1000, ...fast })).toEqual({ kind: "too-large" });
        expect(parse).not.toHaveBeenCalled();
        expect(f).toHaveBeenCalledTimes(1);
        parse.mockRestore();
    });

    it("counts a body that stalls past the time limit as unreachable", async () => {
        const stalled: SummaryResponse = {
            ok: true,
            status: 200,
            body: { getReader: () => ({ read: () => new Promise(() => undefined), cancel: async () => undefined }) },
        };
        const f = vi.fn<SummaryFetch>().mockImplementation(async () => stalled);
        expect(await fetchGameSummary(ID, { fetchImpl: f, timeoutMs: 20, ...fast })).toEqual({ kind: "unreachable" });
    });

    it("treats text that is not JSON as not found, without throwing", async () => {
        const f = vi.fn<SummaryFetch>().mockImplementation(async () => ({ ok: true, status: 200, body: body("<html>") }));
        expect(await fetchGameSummary(ID, { fetchImpl: f, ...fast })).toEqual({ kind: "not-found" });
    });

    it("makes no request for an id that is not a feed id", async () => {
        const f = vi.fn<SummaryFetch>();
        expect(await fetchGameSummary("abc; drop", { fetchImpl: f })).toEqual({ kind: "not-found" });
        expect(await fetchGameSummary("", { fetchImpl: f })).toEqual({ kind: "not-found" });
        expect(f).not.toHaveBeenCalled();
    });
});

describe("summary readers", () => {
    it("read the id and the final flag, and say no on junk", () => {
        expect(summaryGameId(game("12", true))).toBe("12");
        expect(summaryGameId({ header: { id: 12 } })).toBe("12");
        expect(summaryIsFinal(game("12", true))).toBe(true);
        expect(summaryIsFinal(game("12", false))).toBe(false);
        for (const junk of [null, undefined, 7, "x", [], {}, { header: null }, { header: { competitions: "no" } }, { header: { competitions: [{ status: { type: { completed: "true" } } }] } }]) {
            expect(summaryGameId(junk)).toBeNull();
            expect(summaryIsFinal(junk)).toBe(false);
        }
    });
});
