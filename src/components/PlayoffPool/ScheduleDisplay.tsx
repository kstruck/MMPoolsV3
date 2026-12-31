import React from 'react';
import type { PlayoffTeam } from '../../types';
import { wildCardMatchups } from '@shared/playoffRules';

import { getTeamLogo } from '../../constants';

interface ScheduleDisplayProps {
    teams: PlayoffTeam[];
}

/**
 * The Wild Card round, read from the pool's own teams and seeds.
 *
 * This used to be a hardcoded list of six games from one past season, shown
 * on every pool in every year. Now the matchups come from the seeds (2 v 7,
 * 3 v 6, 4 v 5 in each conference; seed 1 has the bye). The dates are in
 * `PlayoffCalendar`: the NFL does not say yet which matchup gets which slot.
 */
export const ScheduleDisplay: React.FC<ScheduleDisplayProps> = ({ teams }) => {
    const round = wildCardMatchups(teams);

    if (!round) {
        return (
            <div className="bg-card p-6 rounded-xl border border-line shadow-card text-[color:var(--text)]">
                <h3 className="font-display font-bold uppercase tracking-[0.05em] text-center text-lg mb-3 border-b border-line pb-2">Wild Card matchups</h3>
                <p className="text-sm font-body text-muted text-center">The playoff field is not set yet. The matchups show here when all 14 teams and their seeds are in.</p>
            </div>
        );
    }

    return (
        <div className="bg-card p-6 rounded-xl border border-line shadow-card text-[color:var(--text)]">
            <h3 className="font-display font-bold uppercase tracking-[0.05em] text-center text-lg mb-6 border-b border-line pb-2">Wild Card matchups</h3>

            <div className="space-y-6">
                {round.matchups.map((game) => {
                    const awayLogo = getTeamLogo(game.away.name) || getTeamLogo(game.away.id);
                    const homeLogo = getTeamLogo(game.home.name) || getTeamLogo(game.home.id);

                    return (
                        <div key={`${game.away.id}-${game.home.id}`} className="flex items-center justify-between gap-4 font-body">
                            {/* Away */}
                            <div className="flex-1 flex flex-col items-end text-right">
                                <span className="font-bold text-sm md:text-base leading-tight">{game.away.name}</span>
                                <span className="text-xs text-muted num">({game.conference} {game.away.seed} seed)</span>
                            </div>

                            {/* Center */}
                            <div className="flex items-center gap-3 shrink-0">
                                {awayLogo && <img src={awayLogo} alt={game.away.name} className="w-8 h-8 md:w-10 md:h-10 object-contain" />}
                                <span className="font-display font-bold uppercase text-muted text-sm">at</span>
                                {homeLogo && <img src={homeLogo} alt={game.home.name} className="w-8 h-8 md:w-10 md:h-10 object-contain" />}
                            </div>

                            {/* Home */}
                            <div className="flex-1 flex flex-col items-start text-left">
                                <span className="font-bold text-sm md:text-base leading-tight">{game.home.name}</span>
                                <span className="text-xs text-muted num">({game.conference} {game.home.seed} seed)</span>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Byes */}
            <div className="mt-8 pt-4 border-t border-line">
                <h4 className="font-display font-bold uppercase tracking-[0.08em] text-sm mb-2">Teams with byes:</h4>
                <div className="flex flex-col gap-1">
                    {round.byes.map((team) => (
                        <div key={team.id} className="text-sm font-body font-medium text-muted flex items-center gap-2">
                            <span className="w-1.5 h-1.5 bg-gold-500 rounded-full"></span>
                            {team.name}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};
