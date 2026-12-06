// What a member reads under a request the AI Commissioner could not answer.
//
// The request history showed the bare word "ERROR" (Kevin, 2026-12-06). The
// cause that day was the AI provider's account being out of credit, and
// finding it took a production log pull. `onAIRequest` now writes a short
// reason code on the request; this turns the code into a sentence.

export interface AIRequestFailure {
    status?: string;
    error?: string;
    errorDetail?: string;
}

export interface AIRequestErrorText {
    /** One plain sentence or two. */
    message: string;
    /** The provider's short code, when there is one worth reading out. */
    reason: string;
}

/**
 * Reason codes that mean the AI service itself is not available: no credit,
 * a spend cap, a rate limit, an overload, a bad or missing key, a timeout. The member can
 * do nothing about any of them. The codes are the Claude API's error types,
 * upper-cased by `providerFailureReason`, plus the two `claude.ts` names for a
 * failure with no HTTP status.
 */
const SERVICE_NOT_AVAILABLE = new Set([
    'BILLING_ERROR',
    'ENFORCED_SPEND_LIMIT_REACHED',
    'RATE_LIMIT_ERROR',
    'OVERLOADED_ERROR',
    'AUTHENTICATION_ERROR',
    'NO_API_KEY',
    'PERMISSION_ERROR',
    'API_ERROR',
    'TIMEOUT_ERROR',
    'TIMEOUT',
    'CONNECTION_ERROR',
]);

/** `null` for a request that did not fail. */
export function aiRequestErrorText(req: AIRequestFailure): AIRequestErrorText | null {
    if (req.status !== 'ERROR') return null;
    const detail = typeof req.errorDetail === 'string' && req.errorDetail !== 'UNKNOWN' ? req.errorDetail : '';
    if (req.error === 'AI_NOT_UNLOCKED') {
        return { message: 'This pool does not have the AI Commissioner.', reason: '' };
    }
    if (SERVICE_NOT_AVAILABLE.has(detail)) {
        return {
            message: 'The AI service is not available now. The problem is on our side, not yours. Try again later.',
            reason: detail,
        };
    }
    if (detail === 'REFUSAL') {
        return { message: 'The AI Commissioner did not answer this question. Ask it in a different way.', reason: detail };
    }
    return { message: 'The AI Commissioner could not answer. Try again later.', reason: detail };
}
