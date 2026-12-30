/**
 * Provider failure reporting for the AI Commissioner. PURE — no SDK import, no
 * firebase-admin — so it is unit-testable without `@anthropic-ai/sdk` installed,
 * the same reason every other `lib/` module here is pure.
 *
 * 🛑 WHY THIS EXISTS. The AI Commissioner had never once worked in production.
 * On 2026-08-24 the cause turned out to be an HTTP-referrer restriction on the
 * API key of the provider of that time (Gemini): Cloud Functions call the
 * provider server-to-server and send no `Referer` header, so every request came
 * back `403 API_KEY_HTTP_REFERRER_BLOCKED`. On 2026-12-06 it failed again: that
 * provider's prepaid account was out of credit.
 *
 * Finding each took a production log pull, because every layer above the
 * provider reported the same sentence — "the AI could not write that one" — for
 * a permanent config mistake, a transient network failure and an empty model
 * response alike. A commissioner cannot ACT on `BILLING_ERROR`, but they can
 * read it out, and that is the difference between a screenshot and an hour of
 * log archaeology.
 *
 * The provider is Claude from 2026-12-06 (`../claude.ts`), so the codes below
 * are the Claude API's.
 */

/**
 * A provider failure with the reason kept MACHINE-READABLE.
 *
 * `message` stays full for the logs; `reason` is the short stable code callers
 * persist on the request document.
 */
export class AIProviderError extends Error {
  constructor(public readonly reason: string, message: string) {
    super(message);
    this.name = "AIProviderError";
  }
}

/**
 * Pull a short, stable code out of whatever the provider SDK threw.
 *
 * The Anthropic SDK's `APIError` carries, most specific first:
 *   - `errorCode` — one named cause inside a type, when the API gives one
 *     (e.g. `enforced_spend_limit_reached`, a 429 that is NOT a rate limit);
 *   - `type` — the API error type (`billing_error`, `rate_limit_error`,
 *     `authentication_error`, `overloaded_error`, …);
 *   - `status` — the HTTP status.
 * The code is upper-cased (`BILLING_ERROR`). Falls back to `HTTP_<status>`,
 * then `UNKNOWN`. The provider's message is for a person and can change, so it
 * is never parsed.
 *
 * ⚠️ NEVER THROWS. It runs inside a catch block, so a failure here would
 * replace a diagnosable provider error with a meaningless one — precisely the
 * failure mode it was written to end.
 */
export function providerFailureReason(error: unknown): string {
  try {
    const e = error as { errorCode?: unknown; type?: unknown; status?: unknown } | null | undefined;
    if (typeof e?.errorCode === "string" && e.errorCode) return e.errorCode.toUpperCase();
    if (typeof e?.type === "string" && e.type) return e.type.toUpperCase();
    if (typeof e?.status === "number") return `HTTP_${e.status}`;
  } catch {
    // fall through
  }
  return "UNKNOWN";
}
