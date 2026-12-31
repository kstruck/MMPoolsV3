import { playoffCreateInputSchema } from '@shared/schemas';
import { FIRST_PLAYOFF_KICKOFF_MS, playoffDayLabel, playoffTimeLabel } from '../../../config/playoffSchedule';
import { now as serverNow } from '../../../utils/serverClock';

/** A Date as the value a `datetime-local` input takes, in the reader's own time zone. */
export function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The lock time a new pool starts with: the first Wild Card kickoff, in the
 * reader's own time zone. Empty once that has passed, because the server
 * refuses a lock time in the past.
 */
export function defaultPlayoffLock(nowMs: number): string {
  return nowMs < FIRST_PLAYOFF_KICKOFF_MS ? toLocalInputValue(new Date(FIRST_PLAYOFF_KICKOFF_MS)) : '';
}

/**
 * The create schema with two more rules for the lock time. Both read the
 * server's clock: a fast device clock would end rule 1 before the kickoff.
 *
 * 1. Not after the first kickoff: a player could rank teams while watching them
 *    play. This rule ends at that kickoff, when every future time is later than
 *    it, and whether a pool can still be made is the server's decision. The
 *    server does not check this rule; it closes picks at the first result
 *    whatever the lock time says.
 * 2. In the future. The server refuses a past time too, but only at the last
 *    step, and a form left open past the kickoff still holds it as its value.
 *    Not asked once the pool exists (`poolCreated`): LaunchStep validates the
 *    form again before it retries a failed payment for that same pool.
 */
export const playoffWizardSchema = (poolCreated: () => boolean = () => false) => playoffCreateInputSchema.extend({
  lockDate: playoffCreateInputSchema.shape.lockDate.refine(
    (v) => typeof v !== 'number' || v <= FIRST_PLAYOFF_KICKOFF_MS || serverNow() >= FIRST_PLAYOFF_KICKOFF_MS,
    { message: `Picks must lock by the first Wild Card kickoff: ${playoffDayLabel(FIRST_PLAYOFF_KICKOFF_MS)} at ${playoffTimeLabel(FIRST_PLAYOFF_KICKOFF_MS)}.` },
  ).refine(
    (v) => typeof v !== 'number' || v > serverNow() || poolCreated(),
    { message: 'The lock time has passed. Choose a time in the future.' },
  ),
});
