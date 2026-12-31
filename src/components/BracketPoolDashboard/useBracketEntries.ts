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
 * comes from the server without picks, and nothing pushes a change, so it is read
 * again when `rosterKey` or the entry count changes and after `refreshRoster()`.
 * Until `rosterReady`, `roster` holds only the person's own entries: do not show
 * totals from it.
 */
export function useBracketEntries(pool: BracketPool, user: User | null, rosterKey: string) {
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
    const [roster, setRoster] = useState<Loaded<BracketRosterEntry> | null>(null);
    const [rosterFailed, setRosterFailed] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const refreshRoster = useCallback(() => setRefresh((n) => n + 1), []);
    useEffect(() => {
        if (!needsRoster) return;
        let cancelled = false;
        dbService.getBracketRoster(pool.id)
            .then((rows) => { if (!cancelled) { setRoster({ key, rows }); setRosterFailed(false); } })
            .catch((err) => {
                logger.error('[useBracketEntries] Could not load the entry list:', err);
                if (!cancelled) setRosterFailed(true);
            });
        return () => { cancelled = true; };
    }, [needsRoster, pool.id, pool.entryCount, key, rosterKey, refresh]);

    const rosterLoaded = roster?.key === key;
    return {
        entries,
        loading: scope !== 'none' && !isLoaded,
        roster: needsRoster ? (rosterLoaded ? roster.rows : entries) : entries,
        rosterReady: !needsRoster || rosterLoaded,
        rosterFailed: needsRoster && rosterFailed,
        /** True when the list comes from the server and does not update by itself. */
        rosterIsStatic: needsRoster,
        refreshRoster,
        seesAll: scope === 'all',
    };
}

const NO_ENTRIES: BracketEntry[] = [];
