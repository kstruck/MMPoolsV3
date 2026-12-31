import { playoffCreateInputSchema } from '@shared/schemas';
import { FIRST_PLAYOFF_KICKOFF_MS, playoffDayLabel, playoffTimeLabel } from '../../../config/playoffSchedule';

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
 * The create schema with one more rule: picks lock at the first kickoff at the
 * latest. After it a player could rank teams while watching them play.
 *
 * The rule ends at that kickoff. From then on every future time is later than
 * it, and whether a pool can still be made is the server's decision.
 *
 * A wizard rule. The server checks only that the time is in the future, and it
 * also closes picks at the first result whatever the lock time says.
 */
export const playoffWizardSchema = playoffCreateInputSchema.extend({
  lockDate: playoffCreateInputSchema.shape.lockDate.refine(
    (v) => typeof v !== 'number' || v <= FIRST_PLAYOFF_KICKOFF_MS || Date.now() >= FIRST_PLAYOFF_KICKOFF_MS,
    { message: `Picks must lock by the first Wild Card kickoff: ${playoffDayLabel(FIRST_PLAYOFF_KICKOFF_MS)} at ${playoffTimeLabel(FIRST_PLAYOFF_KICKOFF_MS)}.` },
  ),
});
