/**
 * One finished game from the score feed, whole, for the prop-grade helper
 * (PLAN-PROPS-AI-GRADE-SUGGEST §2.1 step B and step D).
 *
 * `squaresFeedGame.ts` reads the same endpoint but needs a league and keeps
 * only a small normalized game: it drops the plays, the box score and the
 * `completed` flag. A props pool stores no league, and the helper needs all
 * three, so this is its own adapter.
 */
import { ESPN_SITE_API } from "./espnHost";

/** What a fetch must give back: enough of `Response` to stream the body. */
export interface SummaryResponse {
    ok: boolean;
    status: number;
    body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> } } | null;
}
export type SummaryFetch = (url: string, init: { signal: AbortSignal }) => Promise<SummaryResponse>;

export type GameSummaryOutcome =
    | { kind: "found"; summary: Record<string, unknown>; final: boolean }
    | { kind: "not-found" }
    | { kind: "too-large" }
    | { kind: "unreachable" };

export const SUMMARY_TIMEOUT_MS = 8000;
/** A real summary is well under this. Past it, the body is not parsed. */
export const SUMMARY_MAX_BYTES = 8 * 1024 * 1024;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The body as text, or `'too-large'` once it passes the limit. Throws on a read failure. */
async function readBody(resp: SummaryResponse, maxBytes: number): Promise<string | "too-large"> {
    if (!resp.body) return "";
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return "too-large";
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
}

type OneLeague = { kind: "json"; json: unknown } | { kind: "miss" } | { kind: "too-large" } | { kind: "unreachable" };

/**
 * One league's answer. `miss` = the feed answered, but not with a usable
 * body (4xx, or text that is not JSON). `unreachable` = it could not be asked
 * (timeout, network failure, 5xx), after one retry. The time limit stays
 * armed until the body is fully read, so a body that stalls is a timeout.
 */
async function fetchOne(url: string, fetchImpl: SummaryFetch, timeoutMs: number, maxBytes: number, retryWaitMs: number): Promise<OneLeague> {
    for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const resp = await fetchImpl(url, { signal: controller.signal });
            if (resp.ok) {
                // A read that outlives the limit must fail even when the
                // fetch double ignores the signal.
                const text = await Promise.race([
                    readBody(resp, maxBytes),
                    new Promise<never>((_, reject) => {
                        controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
                    }),
                ]);
                if (text === "too-large") return { kind: "too-large" };
                try {
                    return { kind: "json", json: JSON.parse(text) };
                } catch {
                    return { kind: "miss" };
                }
            }
            if (resp.status < 500) return { kind: "miss" };
        } catch {
            // network failure or timeout: retry once, then give up
        } finally {
            clearTimeout(timer);
            // Done with this request on every path. An error answer's body
            // is never read: abort so its stream does not stay open (codex r7).
            controller.abort();
        }
        if (attempt === 0 && retryWaitMs > 0) await new Promise((r) => setTimeout(r, retryWaitMs));
    }
    return { kind: "unreachable" };
}

/** The feed's own id for the game in a summary body, or null. */
export function summaryGameId(json: unknown): string | null {
    if (!isObject(json) || !isObject(json.header)) return null;
    const id = json.header.id;
    return typeof id === "string" || typeof id === "number" ? String(id) : null;
}

/** Is the game over, by the feed's own flag? Anything else is "not final". */
export function summaryIsFinal(json: unknown): boolean {
    if (!isObject(json) || !isObject(json.header)) return false;
    const comps = json.header.competitions;
    const comp = Array.isArray(comps) ? comps[0] : null;
    if (!isObject(comp) || !isObject(comp.status) || !isObject(comp.status.type)) return false;
    return comp.status.type.completed === true;
}

export interface FetchGameSummaryOptions {
    fetchImpl?: SummaryFetch;
    timeoutMs?: number;
    maxBytes?: number;
    retryWaitMs?: number;
}

/**
 * Read one game by its feed id. NFL first, then college.
 *
 * `unreachable` on the first league stops there: a second league's "not
 * found" would then be reported for a game that may well exist. A body whose
 * own id is not `gameId` is not this game. Never throws.
 */
export async function fetchGameSummary(gameId: string, options: FetchGameSummaryOptions = {}): Promise<GameSummaryOutcome> {
    if (!/^\d{1,15}$/.test(gameId)) return { kind: "not-found" };
    const fetchImpl = options.fetchImpl ?? (fetch as unknown as SummaryFetch);
    const timeoutMs = options.timeoutMs ?? SUMMARY_TIMEOUT_MS;
    const maxBytes = options.maxBytes ?? SUMMARY_MAX_BYTES;
    const retryWaitMs = options.retryWaitMs ?? 500;
    for (const leaguePath of ["nfl", "college-football"]) {
        const url = `${ESPN_SITE_API}/football/${leaguePath}/summary?event=${gameId}`;
        const one = await fetchOne(url, fetchImpl, timeoutMs, maxBytes, retryWaitMs);
        if (one.kind === "unreachable") return { kind: "unreachable" };
        if (one.kind === "too-large") return { kind: "too-large" };
        if (one.kind === "json" && isObject(one.json) && summaryGameId(one.json) === gameId) {
            return { kind: "found", summary: one.json, final: summaryIsFinal(one.json) };
        }
    }
    return { kind: "not-found" };
}
