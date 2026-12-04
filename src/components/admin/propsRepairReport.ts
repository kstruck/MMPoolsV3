// The repair report as text. Apart from the panel so a test can load it
// without the Firebase client.
import type { PropsRepairResult } from '../../services/dbService';

/** One line a person can read for one pool of a repair report. */
export function repairPoolLine(pool: PropsRepairResult['pools'][number]): string {
    const parts: string[] = [];
    if (pool.idsAssigned > 0) parts.push(`${pool.idsAssigned} question id(s) to assign`);
    if (pool.cardsRekeyed > 0) parts.push(`${pool.cardsRekeyed} card(s) to move`);
    if (pool.cardsUnmatched > 0) parts.push(`${pool.cardsUnmatched} card(s) that cannot be moved`);
    if (pool.scoresChanged > 0) parts.push(`${pool.scoresChanged} score(s) to correct`);
    if (pool.emailsRemoved > 0) parts.push(`${pool.emailsRemoved} stored email(s) to remove`);
    if (pool.cardCount) parts.push(`card count ${pool.cardCount.stored < 0 ? 'missing' : pool.cardCount.stored}, real ${pool.cardCount.actual}`);
    if (pool.skipped) parts.push(`skipped: ${pool.skipped}`);
    return `${pool.poolId}: ${parts.length > 0 ? parts.join('; ') : 'nothing to change'}`;
}
