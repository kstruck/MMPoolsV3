import { writePaymentHandles, CLEAR } from '@shared/paymentHandles';
import { readLaunchFields } from './launchFields';

// Maps validated wizard values to the PROPS pool payload for dbService.createPool.
// Fee is props.cost. Questions with empty text are dropped; option lists are
// trimmed of blanks. The callable stamps server-only fields.
//
// Every question carries an `id` and `points` (PLAN-SIDE-HUSTLE-READY item 1).
// A card stores its answers BY question id; this builder sent none, so every
// answer landed under one key. The server gives ids of its own when one is
// missing or repeated — this is so the payload already has the stored shape.
function dropUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

function newQuestionId(): string {
  return `q_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

// The lock time may arrive as a datetime-local string or a millis number.
function toMillis(input: unknown): number | undefined {
  if (input == null || input === '') return undefined;
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined;
  const ms = new Date(input as string).getTime();
  return Number.isFinite(ms) ? ms : undefined;
}

export function buildPropsPayload(values: Record<string, unknown>): Record<string, unknown> {
  const v = values as Record<string, any>;

  const hp = writePaymentHandles(v.paymentHandles);
  const legacyHandles: Record<string, string> = {};
  (['venmo', 'zelle', 'cashapp', 'paypal'] as const).forEach((k) => {
    const val = hp[k];
    if (val && val !== CLEAR) legacyHandles[k] = val as string;
  });

  const rawQuestions: any[] = Array.isArray(v.props?.questions) ? v.props.questions : [];
  const questions = rawQuestions
    .filter((q) => q && typeof q.text === 'string' && q.text.trim() !== '')
    .map((q) => ({
      id: typeof q.id === 'string' && q.id !== '' ? q.id : newQuestionId(),
      text: String(q.text).trim(),
      options: (Array.isArray(q.options) ? q.options : []).map((o: unknown) => String(o).trim()).filter(Boolean),
      points: Number.isInteger(q.points) && q.points >= 1 ? q.points : 1,
    }));

  return dropUndefined({
    ...readLaunchFields(values),
    type: 'PROPS',
    name: v.name,
    props: {
      cost: Number(v.props?.cost ?? 0),
      maxCards: Number(v.props?.maxCards ?? 1),
      // Percent of the pot by place. A place of 0% pays nobody and is dropped.
      payouts: Array.isArray(v.props?.payouts)
        ? v.props.payouts.map((p: unknown) => Number(p)).filter((p: number) => Number.isFinite(p) && p > 0)
        : undefined,
      questions,
    },
    lockDate: toMillis(v.lockDate),
    homeTeam: v.homeTeam || undefined,
    awayTeam: v.awayTeam || undefined,
    gameId: v.gameId || undefined,
    theme: v.theme || 'default',
    managerName: v.managerName || undefined,
    contactEmail: v.contactEmail || undefined,
    ...legacyHandles,
    paymentHandles: hp.paymentHandles,
    paymentInstructions: v.paymentInstructions || undefined,
    branding: v.branding,
    isPublic: v.isPublic ?? true,
  });
}
