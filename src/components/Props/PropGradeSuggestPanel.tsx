import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useScheduleSearch } from '../../hooks/useScheduleSearch';
import type { ScheduleLeague } from '../../services/espnSchedule';
import { gameDayText, localDayOf, storedGameId, suggestBlockReason, type PropGradeSuggestResult } from './gradeSuggest';

interface PoolLike {
    id: string;
    gameId?: unknown;
    homeTeam?: unknown;
    awayTeam?: unknown;
    lockDate?: unknown;
}

interface Props {
    pool: PoolLike;
    picksClosed: boolean;
    openQuestions: number;
    /** The last answer, or null before the first run. */
    result: PropGradeSuggestResult | null;
    /**
     * Runs this pool has left, as the last answer said; null before the first
     * run. It is about the POOL, so it stays when the game is changed.
     */
    runsLeft: number | null;
    /** A run is in flight. */
    running: boolean;
    /** The last refusal, in the server's words. */
    error: string | null;
    onSuggest: (gameId: string) => void;
    /** The commissioner picked, or un-picked, a game: the last answer is about another game now. */
    onGameChange: () => void;
}

const boxCls = 'bg-page border-[1.5px] border-line text-[color:var(--text)] px-3 py-2 rounded-md text-sm';

/**
 * "Suggest answers with AI" (PLAN-PROPS-AI-GRADE-SUGGEST §2.3). The
 * commissioner picks the finished game, presses the button, and reads what
 * came back. This panel never grades: it only asks for suggestions.
 *
 * A props pool stores no game id (the create wizard keeps only the team
 * names), so the game is picked here. A pool that does store one uses it.
 */
export const PropGradeSuggestPanel: React.FC<Props> = ({ pool, picksClosed, openQuestions, result, runsLeft, running, error, onSuggest, onGameChange }) => {
    const stored = storedGameId(pool);
    // The game-day box starts on the pool's lock day, which is the game day
    // for a pool locked at kickoff.
    const search = useScheduleSearch('nfl', undefined, localDayOf(pool.lockDate));
    const [picked, setPicked] = useState<{ id: string; label: string } | null>(null);

    const gameId = stored ?? picked?.id ?? null;
    const blocked = suggestBlockReason({ picksClosed, openQuestions, hasGame: gameId !== null, runsLeft });
    const poolGame = typeof pool.awayTeam === 'string' && typeof pool.homeTeam === 'string' && pool.awayTeam && pool.homeTeam
        ? `${pool.awayTeam} at ${pool.homeTeam}` : null;

    return (
        <div className="bg-card p-4 rounded-xl border border-line shadow-card" data-testid="prop-grade-suggest">
            <h3 className="text-lg font-display font-bold uppercase text-[color:var(--text)] mb-1 flex items-center gap-2">
                <Sparkles size={18} className="text-gold-500" /> AI grading help
            </h3>
            <p className="text-sm text-muted mb-3">
                The AI reads the final box score and proposes answers. You decide. Check each one before you accept it.
            </p>

            {!stored && (
                <div className="mb-3">
                    {picked ? (
                        <div className="flex flex-wrap items-center gap-3" data-testid="prop-grade-picked-game">
                            <span className="text-sm text-[color:var(--text)]">Game: <strong>{picked.label}</strong></span>
                            <button type="button" onClick={() => { setPicked(null); onGameChange(); }} disabled={running} className="text-sm text-muted hover:text-[color:var(--text)] underline disabled:opacity-50">
                                Choose a different game
                            </button>
                        </div>
                    ) : (
                        <>
                            <p className="text-sm text-[color:var(--text)] mb-2">
                                Pick the game the questions are about{poolGame ? <> (this pool: <strong>{poolGame}</strong>)</> : null}.
                            </p>
                            <div className="flex flex-wrap items-end gap-3">
                                <label htmlFor="prop-grade-league" className="block text-xs font-display font-bold uppercase tracking-[0.08em] text-muted">
                                    <span className="mb-1 block">League</span>
                                    <select id="prop-grade-league" value={search.league} onChange={(e) => search.setLeague(e.target.value as ScheduleLeague)} className={`${boxCls} normal-case`}>
                                        <option value="nfl">NFL</option>
                                        <option value="college">College football</option>
                                    </select>
                                </label>
                                <label htmlFor="prop-grade-date" className="block text-xs font-display font-bold uppercase tracking-[0.08em] text-muted">
                                    <span className="mb-1 block">Game day</span>
                                    <input id="prop-grade-date" type="date" value={search.date} onChange={(e) => search.setDate(e.target.value)} className={boxCls} />
                                </label>
                                <button type="button" onClick={search.find} disabled={search.loading || !search.date} className="bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-white px-4 py-2 rounded font-display font-bold uppercase tracking-[0.05em] text-sm">
                                    {search.loading ? 'Looking…' : 'Find games'}
                                </button>
                            </div>
                            {search.error && <p role="alert" className="mt-2 text-sm text-brandred-600">{search.error}</p>}
                            {search.games && search.games.length === 0 && <p className="mt-2 text-sm text-muted">No games found on that day. Check the date.</p>}
                            {search.games && search.games.length > 0 && (
                                <ul className="mt-2 space-y-1" data-testid="prop-grade-game-list">
                                    {search.games.map((g) => (
                                        <li key={g.id}>
                                            <button
                                                type="button"
                                                onClick={() => { setPicked({ id: g.id, label: `${g.awayTeam} at ${g.homeTeam}${search.date ? `, ${search.date}` : ''}` }); search.clear(); onGameChange(); }}
                                                className="w-full text-left px-3 py-2 text-sm rounded-lg border border-line bg-surface text-[color:var(--text)] hover:border-navy-600"
                                            >
                                                {g.awayTeam} at {g.homeTeam}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    )}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    onClick={() => gameId && onSuggest(gameId)}
                    disabled={running || blocked !== null}
                    className="bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-white px-4 py-2 rounded font-display font-bold uppercase tracking-[0.05em] text-sm"
                >
                    {running ? 'Reading the game…' : 'Suggest answers with AI'}
                </button>
                {blocked && !running && <span className="text-sm text-muted" data-testid="prop-grade-blocked">{blocked}</span>}
                {runsLeft !== null && <span className="text-sm text-muted num">Runs left for this pool: {runsLeft}</span>}
            </div>

            {error && <p role="alert" className="mt-3 text-sm text-brandred-600" data-testid="prop-grade-error">{error}</p>}

            {result && (
                <div className="mt-3 text-sm text-[color:var(--text)]" data-testid="prop-grade-game-read">
                    <p className="num">
                        Read: <strong>{result.game.away} {result.game.awayScore}, {result.game.home} {result.game.homeScore}</strong> (final){gameDayText(result.game.date) ? `, played ${gameDayText(result.game.date)}` : ''}
                    </p>
                    {result.teamsMatch === false && (
                        <p role="alert" className="mt-1 text-brandred-600">
                            This game&apos;s teams are not this pool&apos;s teams. If it is the wrong game, do not accept these answers. Choose a different game.
                        </p>
                    )}
                    {result.tooLong.length > 0 && (
                        <p className="mt-1 text-muted">{result.tooLong.length} question{result.tooLong.length === 1 ? ' is' : 's are'} too long for the AI. Grade {result.tooLong.length === 1 ? 'it' : 'them'} by hand.</p>
                    )}
                </div>
            )}
        </div>
    );
};
