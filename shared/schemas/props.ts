// CreatePoolInput — PROPS. Goes through createPool with type='PROPS'
// (PropsWizard.tsx:136-162). props{cost,maxCards,questions} is the core config.
import { z } from 'zod';
import { contactFieldsSchema, brandingSchema, optionalDateMillis } from './common';
import {
  propOptionsProblem,
  propPayoutsProblem,
  PROP_MAX_CARDS_PER_PLAYER,
  PROP_MAX_POINTS,
  PROP_MAX_QUESTIONS,
} from '../propsRules';

// ONE option-count rule (PLAN-SIDE-HUSTLE-READY item 9): 2 to 10 answers, each
// with text, no two the same. It lives in `shared/propsRules.ts`
// (`propOptionsProblem`) so the wizard, this schema and the server's question
// guard all give the same verdict. This schema said `.min(2).max(4)` and did
// not look at the text at all, so two blank answers passed.
export const propOptionsSchema = z.array(z.string()).superRefine((options, ctx) => {
  const problem = propOptionsProblem(options);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

export const propQuestionSchema = z.object({
  id: z.string().optional(),
  text: z.string().trim().min(1),
  options: propOptionsSchema,
  points: z.number().int().min(1).max(PROP_MAX_POINTS).optional(),
  type: z.enum(['standard', 'tiebreaker']).optional(),
});

const lockDateRequired = 'Lock date and time is required.';

export const propsCreateInputSchema = contactFieldsSchema.extend({
  type: z.literal('PROPS'),
  name: z.string().trim().min(1, 'Pool name is required.'),
  props: z.object({
    cost: z.number().min(0),
    maxCards: z.number().int().min(1).max(PROP_MAX_CARDS_PER_PLAYER),
    // Percent of the pot by place. The places add up to 100 (`propPayoutsProblem`,
    // the same rule the wizard shows). The server ran no check, so a pool
    // could store 50/30 and the page paid out 80% of the pot.
    payouts: z.array(z.number()).optional().superRefine((payouts, ctx) => {
      const problem = propPayoutsProblem(payouts);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
    questions: z.array(propQuestionSchema).max(PROP_MAX_QUESTIONS).default([]),
  }),
  theme: z.string().optional(),
  branding: brandingSchema.optional(),
  gameId: z.string().optional(),
  // The picked game's league, for the AI grading helper's box-score read.
  league: z.enum(['nfl', 'college']).optional(),
  homeTeam: z.string().optional(),
  awayTeam: z.string().optional(),
  seasonType: z.enum(['1', '2', '3']).optional(),
  week: z.number().int().optional(),
  date: z.number().optional(),
  gameTime: z.number().optional(),
  // REQUIRED, like the Playoff Challenge (`shared/schemas/playoff.ts`). The
  // lock time is what closes cards: the server refuses a purchase or an edit
  // at or after it, and the auto-lock job locks the pool at it. A stand-alone
  // props pool had no lock time at all, so it stayed open until the
  // commissioner remembered the Lock button. That it is in the FUTURE is
  // checked by createPool, which knows the time.
  //
  // The object-level check below is what makes it required. A `.refine` on
  // the field alone is NOT run when the key is absent: zod skips an optional
  // key that is not in the input, so a payload with no `lockDate` passed
  // (measured, 2026-12-03, by the test in `tests/props-rules.test.ts`).
  lockDate: optionalDateMillis,
}).superRefine((value, ctx) => {
  if (typeof value.lockDate !== 'number' || !Number.isFinite(value.lockDate)) {
    ctx.addIssue({ code: 'custom', path: ['lockDate'], message: lockDateRequired });
  }
});

export type PropsCreateInput = z.infer<typeof propsCreateInputSchema>;
