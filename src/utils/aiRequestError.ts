/**
 * The sentence a player sees when an AI Commissioner question failed.
 *
 * Before this, the request card showed the raw status word `ERROR` and nothing
 * else, so "the AI service is out of credit" and "try again in a minute" looked
 * identical. `error` is the stable code the server writes (`onAIRequest`);
 * `errorDetail` is the provider's short reason code (`providerFailureReason`).
 */

const OUT_OF_CREDIT = new Set([
  'RESOURCE_EXHAUSTED',
  'HTTP_429',
  'RATE_LIMIT_EXCEEDED',
  'BILLING_DISABLED',
  'BILLING_NOT_ACTIVE',
  'INSUFFICIENT_QUOTA',
]);

const NOT_SET_UP = new Set([
  'API_KEY_INVALID',
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'API_KEY_SERVICE_BLOCKED',
  'SERVICE_DISABLED',
  'PERMISSION_DENIED',
  'UNAUTHENTICATED',
  'HTTP_401',
  'HTTP_403',
]);

const BUSY = new Set([
  'UNAVAILABLE',
  'DEADLINE_EXCEEDED',
  'INTERNAL',
  'HTTP_500',
  'HTTP_502',
  'HTTP_503',
  'HTTP_504',
]);

export function aiRequestErrorText(error?: string, errorDetail?: string): string {
  if (error === 'AI_NOT_UNLOCKED') {
    return 'The AI Commissioner is not turned on for this pool.';
  }
  if (error === 'POOL_NOT_FOUND') {
    return 'This pool could not be found, so the question was not answered.';
  }
  const detail = errorDetail ?? '';
  if (OUT_OF_CREDIT.has(detail)) {
    return 'The AI service is out of credit or over its limit right now. The site owner has to top it up; try again later.';
  }
  if (NOT_SET_UP.has(detail)) {
    return 'The AI service is not set up correctly. The site owner has to fix it; try again later.';
  }
  if (BUSY.has(detail)) {
    return 'The AI service is busy right now. Try again in a few minutes.';
  }
  return 'The AI Commissioner could not answer this question. Try again later.';
}
