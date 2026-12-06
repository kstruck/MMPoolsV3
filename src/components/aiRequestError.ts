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

/** `null` for a request that did not fail. */
export function aiRequestErrorText(req: AIRequestFailure): AIRequestErrorText | null {
    if (req.status !== 'ERROR') return null;
    const detail = typeof req.errorDetail === 'string' && req.errorDetail !== 'UNKNOWN' ? req.errorDetail : '';
    if (req.error === 'AI_NOT_UNLOCKED') {
        return { message: 'This pool does not have the AI Commissioner.', reason: '' };
    }
    // The provider refuses for quota or billing with this code. The member can
    // do nothing about it, so say that it is not their fault.
    if (detail === 'RESOURCE_EXHAUSTED') {
        return {
            message: 'The AI service is not available now. The problem is on our side, not yours. Try again later.',
            reason: detail,
        };
    }
    return { message: 'The AI Commissioner could not answer. Try again later.', reason: detail };
}
