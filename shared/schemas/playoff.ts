// CreatePoolInput — NFL_PLAYOFFS. Goes through createPool with the payload
// built in PlayoffWizard.tsx:355-406. season is not required at create
// (createPool doesn't enforce it; only createNFLPool does).
import { z } from 'zod';
import { contactFieldsSchema, brandingSchema, payoutsSchema, optionalDateMillis } from './common';
import { MAX_ENTRIES_PER_USER_CAP } from '../multiEntry';

// A multiplier is a whole number from 1 to 100. Zero, fractions and negative
// numbers were accepted before; a 0 scored a round as nothing.
const roundMultiplier = z.number().int().min(1).max(100);

export const roundMultipliersSchema = z.object({
  WILD_CARD: roundMultiplier,
  DIVISIONAL: roundMultiplier,
  CONF_CHAMP: roundMultiplier,
  SUPER_BOWL: roundMultiplier,
});

export const playoffCreateInputSchema = contactFieldsSchema.extend({
  type: z.literal('NFL_PLAYOFFS'),
  name: z.string().trim().min(1, 'Pool name is required.'),
  season: z.union([z.string().trim().min(1), z.number()]).optional(),
  settings: z.object({
    entryFee: z.number().min(0),
    paymentInstructions: z.string().optional(),
    isListedPublic: z.boolean().optional(),
    maxEntriesTotal: z.number().int().min(1).optional(),
    // Bounded like the NFL pools (`shared/schemas/nfl.ts`). The server uses
    // the stored number as the limit, so with no upper bound a direct call
    // could store 100 where the wizard offers 10 at most (codex, PR 2 r2).
    maxEntriesPerUser: z.number().int().min(1).max(MAX_ENTRIES_PER_USER_CAP).optional(),
    payouts: payoutsSchema,
    scoring: z.object({ roundMultipliers: roundMultipliersSchema }),
  }),
  branding: brandingSchema.optional(),
  isPublic: z.boolean().optional(),
  // <input type="datetime-local"> gives a raw ISO-ish string client-side and
  // an already-converted millis number server-side (via buildPlayoffPayload).
  //
  // REQUIRED. The lock time is what closes picks (the server refuses a pick
  // after it, and the auto-lock job locks the pool at it). A pool created
  // without one stayed open until the commissioner remembered a button.
  // That it is in the FUTURE is checked by createPool, which knows the time.
  lockDate: optionalDateMillis.refine((v) => typeof v === 'number' && Number.isFinite(v), {
    message: 'Lock date and time is required.',
  }),
});

export type PlayoffCreateInput = z.infer<typeof playoffCreateInputSchema>;
