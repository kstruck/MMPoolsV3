import React from 'react';
import { playoffDayLabel, playoffScheduleFor, playoffTimeLabel } from '../../config/playoffSchedule';

interface PlayoffCalendarProps {
    /** The pool's season. Another season's pool shows nothing. */
    season: unknown;
    className?: string;
}

/** The dates, kickoff times and channels of every playoff round. */
export const PlayoffCalendar: React.FC<PlayoffCalendarProps> = ({ season, className = '' }) => {
    const schedule = playoffScheduleFor(season);
    if (!schedule) return null;

    return (
        <section aria-label="NFL playoff schedule" className={`bg-card p-6 rounded-xl border border-line shadow-card text-[color:var(--text)] ${className}`}>
            <h3 className="font-display font-bold uppercase tracking-[0.05em] text-center text-lg mb-4 border-b border-line pb-2">NFL playoff schedule</h3>
            <div className="space-y-5">
                {schedule.rounds.map((round) => (
                    <div key={round.round}>
                        <h4 className="font-display font-bold uppercase tracking-[0.08em] text-sm mb-1">{round.label}</h4>
                        <ul className="divide-y divide-line font-body text-sm">
                            {round.games.map((game) => (
                                <li key={game.kickoffMs} className="py-1.5 flex flex-wrap justify-between gap-x-4">
                                    <span className="num">
                                        {playoffDayLabel(game.kickoffMs)}, {playoffTimeLabel(game.kickoffMs)}
                                        {game.title ? ` · ${game.title}` : ''}
                                    </span>
                                    <span className="text-muted">{[game.place, game.tv ?? 'TV to be announced'].filter(Boolean).join(' · ')}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
            <p className="mt-4 text-xs font-body text-muted">All times are Eastern. The NFL can change them.</p>
        </section>
    );
};
