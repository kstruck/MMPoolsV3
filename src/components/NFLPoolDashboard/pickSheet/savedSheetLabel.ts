import { effectiveMaxEntriesPerUser } from '@shared/multiEntry';
import { nflWeekLabel } from '../../../utils/nflWeekLabel';
import { poolSeasonType } from '../../../utils/nflPending';
import type { Pool } from '../../../types';

/**
 * Names the sheet a save belongs to, for a toast shown on ANOTHER sheet:
 * "Week 5", or "Week 5 (entry #2)" in a pool that allows more than one entry.
 * Without the entry, a member who switched from entry #1 to entry #2 would read
 * the message as being about the entry on screen.
 */
export function savedSheetLabel(pool: Pool, week: number, entryIndex?: number): string {
  const label = nflWeekLabel(poolSeasonType(pool), week);
  const { settings } = pool as { settings?: { maxEntriesPerUser?: unknown } };
  return effectiveMaxEntriesPerUser(settings) > 1 ? `${label} (entry #${entryIndex ?? 1})` : label;
}
