import { playoffCreateInputSchema } from '@shared/schemas';
import { FIRST_PLAYOFF_KICKOFF_MS, playoffDayLabel, playoffTimeLabel } from '../../../config/playoffSchedule';
import { now as serverNow } from '../../../utils/serverClock';

/** A Date as the value a `datetime-local` input takes, in the reader's own time zone. */
export function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * One pool for one set of settings. LaunchStep forgets the pool it made when
 * the commissioner goes Back and returns, so it is kept here. Launching again
 * with the same settings gives the same pool, also while the first request is
 * still running. Changed settings make a new pool, never a payment for one the
 * commissioner did not review, and `create` asks the time rules of it again.
 */
export function oncePerSettings(create: (values: Record<string, unknown>) => Promise<string>) {
  const pools = new Map<string, Promise<string>>();
  const createdLocks = new Set<number>();
  return {
    createPool: (values: Record<string, unknown>): Promise<string> => {
      const settings = JSON.stringify(values);
      const known = pools.get(settings);
      if (known) return known;
      const poolId = create(values);
      pools.set(settings, poolId);
      poolId.then(
        () => createdLocks.add(new Date(values.lockDate as string | number).getTime()),
        () => pools.delete(settings),
      );
      return poolId;
    },
    isRetry: (lockAt: number) => createdLocks.has(lockAt),
  };
}

/** What one launch tells the schema. */
interface PlayoffLaunch {
  /** A pool with this lock time exists: LaunchStep validates again before it retries a failed payment for it. */
  isRetry?: (lockAt: number) => boolean;
  /** Super admins only. The server still refuses once the season has a result. */
  mayCreateAfterKickoff?: boolean;
}

const KICKOFF_LABEL = `${playoffDayLabel(FIRST_PLAYOFF_KICKOFF_MS)} at ${playoffTimeLabel(FIRST_PLAYOFF_KICKOFF_MS)}`;

/**
 * Why a NEW pool may not have this lock time, or null. Reads the server's clock.
 *
 * 1. No new pool after the first kickoff: a player could rank teams while
 *    watching them play.
 * 2. Before it, no lock time later than it, for the same reason.
 * 3. The lock time is in the future.
 *
 * The server checks rule 3 only, and refuses a new pool at the first result.
 */
export function lockTimeProblem(lockAt: number, mayCreateAfterKickoff = false): string | null {
  const now = serverNow();
  const started = now >= FIRST_PLAYOFF_KICKOFF_MS;
  if (started && !mayCreateAfterKickoff) return `The playoffs started on ${KICKOFF_LABEL}. A new Playoff Challenge can no longer be created this season.`;
  if (!started && lockAt > FIRST_PLAYOFF_KICKOFF_MS) return `Picks must lock by the first Wild Card kickoff: ${KICKOFF_LABEL}.`;
  return lockAt <= now ? 'The lock time has passed. Choose a time in the future.' : null;
}

/**
 * The create schema with `lockTimeProblem`, asked when the commissioner moves
 * on and again at launch. It sees only the lock time, so it lets a retry of any
 * pool made with that time through; the create step asks again for a new one.
 */
export const playoffWizardSchema = ({ isRetry, mayCreateAfterKickoff }: PlayoffLaunch = {}) => playoffCreateInputSchema.extend({
  lockDate: playoffCreateInputSchema.shape.lockDate.superRefine((lockAt, ctx) => {
    if (typeof lockAt !== 'number' || isRetry?.(lockAt)) return;
    const message = lockTimeProblem(lockAt, mayCreateAfterKickoff);
    if (message) ctx.addIssue({ code: 'custom', message });
  }),
});
