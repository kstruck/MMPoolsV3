import { useCallback, useEffect, useState } from 'react';
import type { BracketEntry, BracketPool, User } from '../../types';
import { dbService } from '../../services/dbService';
import { isPoolOwner } from '../../utils/auth';
import { logger } from '../../utils/logger';
import { entryScope, type BracketRosterEntry } from './bracketAccess';

interface Loaded<T> { key: string; rows: T[] }

/**
 * The entries this person may see.
 *
 * `entries` have picks: the person's own before the lock, everybody's after it.
 * `roster` is for the commissioner's payment and status lists. Before the lock it
 * comes from the server without picks, and nothing pushes a change. Each read costs
 * one read per entry, so it is read only while a tab that shows it is open
 * (`rosterTab`): when that tab opens, when the entry count changes, and after
 * `refreshRoster()`. Until `rosterReady`, `roster` holds only the person's own
 * entries: do not show totals from it.
 */
export function useBracketEntries(pool: BracketPool, user: User | null, rosterTab: string | null) {
    const uid = user?.id;
    const scope = entryScope(pool, user);
    const key = `${pool.id}|${scope}|${uid ?? ''}`;

    const [loaded, setLoaded] = useState<Loaded<BracketEntry> | null>(null);
    useEffect(() => {
        if (scope === 'none') return;
        return dbService.subscribeToBracketEntries(
            pool.id, (rows) => setLoaded({ key, rows }), scope === 'own' ? uid : undefined,
        );
    }, [pool.id, scope, uid, key]);
    // Rows of another pool, person or scope are never shown.
    const isLoaded = loaded?.key === key;
    const entries = isLoaded ? loaded.rows : NO_ENTRIES;

    const needsRoster = scope === 'own' && isPoolOwner(user, pool);
    const [refresh, setRefresh] = useState(0);
    const refreshRoster = useCallback(() => setRefresh((n) => n + 1), []);
    // One request. The list is current only when the answer to THIS request is here.
    const request = `${key}|${rosterTab ?? ''}|${pool.entryCount ?? ''}|${refresh}`;
    const [roster, setRoster] = useState<(Loaded<BracketRosterEntry> & { request: string }) | null>(null);
    const [failedRequest, setFailedRequest] = useState<string | null>(null);
    useEffect(() => {
        if (!needsRoster || !rosterTab) return;
        let cancelled = false;
        dbService.getBracketRoster(pool.id)
            .then((rows) => { if (!cancelled) setRoster({ key, request, rows }); })
            .catch((err) => {
                logger.error('[useBracketEntries] Could not load the entry list:', err);
                if (!cancelled) setFailedRequest(request);
            });
        return () => {
            cancelled = true;
            // The same request can come again (leave the tab, come back). Its old answer does not count.
            setRoster((r) => (r ? { ...r, request: '' } : r));
            setFailedRequest(null);
        };
    }, [needsRoster, rosterTab, pool.id, key, request]);

    const rosterLoaded = roster?.key === key;
    return {
        entries,
        loading: scope !== 'none' && !isLoaded,
        roster: needsRoster ? (rosterLoaded ? roster.rows : entries) : entries,
        rosterReady: !needsRoster || rosterLoaded,
        /** False while the list is read again, and after that failed: do not act on its payments. */
        rosterCurrent: !needsRoster || roster?.request === request,
        rosterFailed: needsRoster && failedRequest === request,
        /** True when the list comes from the server and does not update by itself. */
        rosterIsStatic: needsRoster,
        refreshRoster,
        seesAll: scope === 'all',
    };
}

const NO_ENTRIES: BracketEntry[] = [];
