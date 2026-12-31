import { OverlayRoot } from '../ui/OverlayRoot';
import { isPlayoffSeason, playoffSeasonFor } from '@shared/playoffRules';
import { logger } from '../../utils/logger';
import React, { useState, useEffect } from 'react';
import type { PlayoffTeam } from '../../types';
import { httpsCallable } from 'firebase/functions';
import { functions, db } from '../../firebase'; // Adjust import if needed
import { doc, getDocFromServer } from 'firebase/firestore';
import { Save, Trophy } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { Button } from '../ui';

interface PlayoffResultsManagerProps {
    teams: PlayoffTeam[];
    onClose: () => void;
}

/** The server's own limits (`updateGlobalPlayoffResultsSchema`). */
const MAX_TOTAL = 500;

/**
 * What the total box says, checked before a save. `send` is the total to send,
 * or undefined to send none: the server then keeps the stored one, which the
 * score feed may have changed since this screen loaded.
 */
function readTotal(text: string, stored: number | null): { send?: number; error?: string } {
    const typed = text.trim();
    if (typed === '') {
        return stored === null ? {} : { error: `Type the Super Bowl total points. The saved total is ${stored}, and an empty box does not remove it.` };
    }
    if (!/^\d{1,3}$/.test(typed) || Number(typed) > MAX_TOTAL) {
        return { error: `The Super Bowl total points must be a whole number from 0 to ${MAX_TOTAL}.` };
    }
    const total = Number(typed);
    return total === stored ? {} : { send: total };
}

export const PlayoffResultsManager: React.FC<PlayoffResultsManagerProps> = ({ teams, onClose }) => {
    const toast = useToast();
    // Initialize with empty results
    const [results, setResults] = useState<{
        WILD_CARD: string[];
        DIVISIONAL: string[];
        CONF_CHAMP: string[];
        SUPER_BOWL: string[];
    }>({
        WILD_CARD: [],
        DIVISIONAL: [],
        CONF_CHAMP: [],
        SUPER_BOWL: [],
    });

    // Both Super Bowl scores added together: the answer to the tiebreaker.
    const [storedTotal, setStoredTotal] = useState<number | null>(null);
    const [totalText, setTotalText] = useState('');
    const [error, setError] = useState<string | null>(null);

    const [isLoading, setIsLoading] = useState(true);
    // Set when what this screen holds can no longer be trusted. The form is
    // then replaced by this message, and opening it again reads the stored
    // results. The server stores the results BEFORE it copies them to the
    // pools, so a save that failed may have stored them.
    const [failure, setFailure] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    // Fetch Global Results on Mount
    useEffect(() => {
        const fetchResults = async () => {
            try {
                const docRef = doc(db, 'system', 'playoff_results');
                // From the server, never the browser's cache: a save from an old
                // copy would put old winners back.
                const docSnap = await getDocFromServer(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    // Only THIS season's results are loaded. The stored document
                    // carries its season; one with another season (or none) is
                    // last year's, and loading it here would let a Save write
                    // last year's winners into this year's pools.
                    if (data.results && isPlayoffSeason(data.season, playoffSeasonFor(Date.now()))) {
                        setResults(prev => ({
                            ...prev,
                            ...data.results
                        }));
                        if (typeof data.superBowlTotal === 'number') {
                            setStoredTotal(data.superBowlTotal);
                            setTotalText(String(data.superBowlTotal));
                        }
                    }
                }
            } catch (error) {
                // An empty form here would read as "no results yet", and a
                // save from it would remove every stored winner.
                logger.error("Error fetching global results:", error);
                setFailure('The saved playoff results did not load. Nothing was changed. Close this and open it again.');
            } finally {
                setIsLoading(false);
            }
        };
        fetchResults();
    }, []);

    // Helper to toggle a team in a round
    const toggleTeam = (round: keyof typeof results, teamId: string) => {
        setResults(prev => {
            const current = prev[round];
            if (current.includes(teamId)) {
                return { ...prev, [round]: current.filter(id => id !== teamId) };
            } else {
                return { ...prev, [round]: [...current, teamId] };
            }
        });
    };

    const superBowlPicked = results.SUPER_BOWL.length > 0;

    const handleSave = async () => {
        // With no Super Bowl winner the server stores no total, so none is checked or sent.
        const total = superBowlPicked ? readTotal(totalText, storedTotal) : {};
        if (total.error) {
            setError(total.error);
            return;
        }
        setError(null);
        setIsSaving(true);
        try {
            // Call Global Update Function
            const updateGlobal = httpsCallable(functions, 'updateGlobalPlayoffResults');
            await updateGlobal(total.send === undefined ? { results } : { results, superBowlTotal: total.send });
            toast.success('Playoff results saved.');
            onClose();
        } catch (error) {
            logger.error(error);
            setFailure('The save did not finish. Some pools may not have these results yet. Close this, open it again, check the results, and save again.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleReset = async () => {
        const ok = await toast.confirm({
            title: 'Reset all results?',
            message: 'This will set all scores to 0 for affected rounds.',
            danger: true,
        });
        if (!ok) return;

        setIsSaving(true);
        try {
            const emptyResults = {
                WILD_CARD: [],
                DIVISIONAL: [],
                CONF_CHAMP: [],
                SUPER_BOWL: []
            };

            // Call Global Update with Empty Results
            const updateGlobal = httpsCallable(functions, 'updateGlobalPlayoffResults');
            await updateGlobal({ results: emptyResults });

            toast.success('Playoff results reset.');
            onClose();
        } catch (error) {
            logger.error(error);
            setFailure('The reset did not finish. Some pools may still have the old results. Close this, open it again, and check the results.');
        } finally {
            setIsSaving(false);
        }
    };

    const rounds = [
        { key: 'WILD_CARD', label: 'Wild Card' },
        { key: 'DIVISIONAL', label: 'Divisional' },
        { key: 'CONF_CHAMP', label: 'Conf. Champ' },
        { key: 'SUPER_BOWL', label: 'Super Bowl' },
    ];

    if (isLoading) return <OverlayRoot id="playoff-results-loading" dialog={false} className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50 text-white font-display font-bold uppercase">Loading Global Results...</OverlayRoot>;

    if (failure) return (
        <OverlayRoot id="playoff-results-failed" label="Manage global playoff results" onEscape={onClose} className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
            <div className="bg-card rounded-xl border border-line shadow-panel max-w-md w-full p-6 space-y-4">
                <p role="alert" className="font-body text-[color:var(--text)]">{failure}</p>
                <Button size="sm" onClick={onClose}>Close</Button>
            </div>
        </OverlayRoot>
    );

    return (
        // It stays open while a save runs. Closed early, a save that fails would
        // say nothing, and one that works would close the screen if it had been
        // opened again meanwhile.
        <OverlayRoot id="playoff-results-manager" label="Manage global playoff results" onEscape={isSaving ? undefined : onClose} className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
            <div className="bg-card rounded-xl border border-line shadow-panel max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <div className="p-6 border-b border-line flex justify-between items-center">
                    <h2 className="text-xl font-display font-bold uppercase text-[color:var(--text)] flex items-center gap-2">
                        <Trophy className="w-6 h-6 text-gold-500" />
                        Manage Global Playoff Results
                    </h2>
                    <button onClick={onClose} disabled={isSaving} className="font-display font-bold uppercase text-[13px] tracking-[0.05em] text-muted hover:text-[color:var(--text)] transition-colors duration-150 disabled:opacity-50">Close</button>
                </div>

                <div className="p-6 space-y-8">
                    {rounds.map(round => (
                        <div key={round.key} className="space-y-4">
                            <h3 className="text-lg font-display font-bold uppercase tracking-[0.05em] text-gold-600 dark:text-gold-400 border-b border-line pb-2">
                                {round.label} Winners
                            </h3>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {teams.map(team => {
                                    const isSelected = results[round.key as keyof typeof results]?.includes(team.id);
                                    return (
                                        <button
                                            key={team.id}
                                            onClick={() => toggleTeam(round.key as any, team.id)}
                                            disabled={isSaving}
                                            className={`p-2 rounded-md text-sm font-display font-bold uppercase tracking-[0.02em] transition-colors duration-150 ${isSelected
                                                ? 'bg-navy-800 text-white dark:ring-1 dark:ring-gold-500'
                                                : 'bg-surface border border-line text-muted hover:border-navy-600 hover:text-[color:var(--text)]'
                                                }`}
                                        >
                                            {team.name}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}

                    <div className="space-y-2">
                        <label htmlFor="super-bowl-total" className="block text-lg font-display font-bold uppercase tracking-[0.05em] text-gold-600 dark:text-gold-400">
                            Super Bowl total points
                        </label>
                        <input
                            id="super-bowl-total"
                            type="text"
                            inputMode="numeric"
                            value={totalText}
                            onChange={(e) => setTotalText(e.target.value)}
                            disabled={!superBowlPicked || isSaving}
                            aria-describedby="super-bowl-total-help"
                            className="w-28 p-2 rounded-md bg-surface border border-line text-[color:var(--text)] num disabled:opacity-50"
                        />
                        <p id="super-bowl-total-help" className="text-sm font-body text-muted">
                            {superBowlPicked
                                ? 'Both final scores added together. It breaks ties. When the score feed has the final score, the feed sets this number.'
                                : 'Pick the Super Bowl winner first.'}
                        </p>
                    </div>
                </div>

                <div className="p-6 border-t border-line flex flex-wrap justify-between gap-3 sticky bottom-0 bg-card">
                    {error && <p role="alert" className="w-full text-sm font-body text-brandred-600">{error}</p>}
                    <button
                        onClick={handleReset}
                        disabled={isSaving}
                        className="text-brandred-600 hover:text-brandred-500 px-4 py-2 font-display font-bold uppercase tracking-[0.05em] text-sm transition-colors duration-150"
                    >
                        Reset All Results
                    </button>

                    <div className="flex gap-3">
                        <Button variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>Cancel</Button>
                        <Button
                            size="sm"
                            onClick={handleSave}
                            disabled={isSaving}
                            className="px-6"
                        >
                            {isSaving ? 'Updating All Pools...' : 'Update All Pools'}
                            {!isSaving && <Save size={18} />}
                        </Button>
                    </div>
                </div>
            </div>
        </OverlayRoot>
    );
};
