import React from 'react';
import type { User } from '../types';
import { Trophy, Shield, CheckCircle2, Heart } from 'lucide-react';
import { Header } from './Header';
import { Footer } from './Footer';
import { LandingActions } from './landing/LandingActions';
import { canAccessPlayoffCreation, isSuperAdmin } from '../utils/auth';
import { usePlayoffsStarted } from '../hooks/usePlayoffsStarted';
import { PlayoffCalendar } from './PlayoffPool/PlayoffCalendar';
import { PLAYOFF_SCHEDULE } from '../config/playoffSchedule';

interface NFLPlayoffsLandingProps {
    user?: User | null;
    isManager?: boolean;
    onLogin: () => void;
    onSignup: () => void;
    onLogout?: () => void;
    onCreatePool?: () => void;
    isLoggedIn: boolean;
}

/* Nav / hero / footer stay navy chrome in both themes; the content sections
   between them flip cream <-> navy via CSS-var surfaces (bg-page/surface/card).

   THIS PAGE DESCRIBES THE PLAYOFF CHALLENGE, THE ONE PLAYOFF FORMAT THE APP HAS
   (Kevin, 2026-12-13). It used to promise "payout calculations for every
   quarter or half", which is how Squares pays, and its title sold "bracket and
   confidence pools", which do not exist here. The wording now follows the
   guide (`HowItWorksPage`, sport `playoffs`): rank all 14 teams once, points
   per win, round multipliers the commissioner sets.

   The create button reads `canAccessPlayoffCreation`, the same function the
   `/create-pool` card and the `/create/playoff` route read, so it opens and
   closes with `PLAYOFF_CREATION_OPEN` and never offers a closed format. Both
   also close for members at the first kickoff (`usePlayoffsStarted`). */

export const NFLPlayoffsLanding: React.FC<NFLPlayoffsLandingProps> = ({ user, isManager = false, onLogin, onSignup, onLogout, onCreatePool }) => {
    const playoffsStarted = usePlayoffsStarted() && !isSuperAdmin(user);
    return (
        <div className="min-h-screen bg-page text-[color:var(--text)] font-body">
            <Header
                user={user || null}
                isManager={isManager}
                onOpenAuth={(mode) => (mode === 'register' ? onSignup : onLogin)()}
                onLogout={onLogout || (() => { })}
                onCreatePool={onCreatePool}
            />

            {/* Hero Section — navy chrome (always dark) */}
            <section className="relative overflow-hidden bg-navy-950 text-white pt-12 md:pt-20 pb-20 md:pb-32">
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-full pointer-events-none">
                </div>

                <div className="max-w-7xl mx-auto px-6 relative z-10 text-center">
                    <div className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 mb-6 md:mb-8 bg-gold-500/10 border border-gold-500/25 animate-in fade-in slide-in-from-bottom-4 duration-500">
                        <span className="flex h-2 w-2 rounded-full bg-gold-400 animate-live-pulse"></span>
                        <span className="font-display font-bold uppercase text-xs tracking-[0.16em] text-gold-400">NFL Playoff Challenge</span>
                    </div>

                    <h1 className="font-poster font-extrabold uppercase text-4xl md:text-7xl text-white tracking-tight mb-6 md:mb-8 leading-[0.9] animate-in fade-in slide-in-from-bottom-8 duration-500">
                        The Road to <br />
                        <span className="text-gold-400">The Championship</span>
                    </h1>

                    <p className="font-body text-[#c9c4b5] text-lg md:text-xl max-w-2xl mx-auto mb-8 md:mb-10 leading-relaxed animate-in fade-in slide-in-from-bottom-12 duration-500 delay-50">
                        Rank all 14 playoff teams before Wild Card weekend. Every win earns points from your ranking and the round, from the Wild Card games to the Super Bowl.
                    </p>

                    <LandingActions
                        createLabel="Create a Playoff Challenge"
                        closedLabel={playoffsStarted ? 'The playoffs have started' : 'Playoff Challenge: Coming Soon'}
                        canCreate={canAccessPlayoffCreation(user) && !playoffsStarted}
                        onCreate={onCreatePool}
                    />
                </div>
            </section>

            {/* Features Grid — flips */}
            <section id="features" className="py-24 border-y border-line bg-surface">
                <div className="max-w-7xl mx-auto px-6">
                    <div className="text-center mb-16">
                        <h2 className="font-poster font-extrabold uppercase text-3xl md:text-4xl leading-[0.95] text-[color:var(--text)] mb-4">Why Host With Us?</h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-8">
                        {[
                            { icon: Trophy, title: "Automated Scoring", desc: "Standings update on their own after every playoff game. No spreadsheet to keep." },
                            { icon: Shield, title: "Secure Platform", desc: "Private groups with shareable links and secure entry management." },
                            { icon: CheckCircle2, title: "Custom Rules", desc: "Set the round multipliers and the lock time when you make the pool." },
                            { icon: Heart, title: "Charity Focus", desc: "Built-in tools to allocate a portion of the pot directly to a chosen charity." }
                        ].map((feature, i) => (
                            <div key={i} className="p-8 rounded-2xl bg-card border border-line transition-colors group flex flex-col h-full hover:border-gold-500/50">
                                <div className="w-14 h-14 rounded-xl flex items-center justify-center mb-6 fine:group-hover:scale-110 transition-transform duration-300 bg-gold-500/15 border border-gold-500/25">
                                    <feature.icon size={28} className="text-gold-600 dark:text-gold-400" />
                                </div>
                                <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-3">{feature.title}</h3>
                                <p className="font-body text-muted leading-relaxed flex-grow">{feature.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <section data-guide="P12" className="mx-auto my-6 w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 text-[color:var(--text)]">
                <h2 className="font-display font-bold uppercase text-xl">What is a playoff win worth?</h2>
                <p className="mt-3 leading-relaxed">Try a team rank from 1 to 14. A rank of 12 earns 12 in a wild card win and another 24 in a divisional win. A conference loss adds nothing, leaving 36 points.</p>
                <p className="mt-3 leading-relaxed">These are sample multipliers. Check your pool rules before assigning each rank once.</p>
                <PlayoffExample />
            </section>
            <PlayoffCalendar season={PLAYOFF_SCHEDULE.season} className="mx-auto my-6 w-full max-w-4xl" />
            <Footer />
        </div>
    );
};

function PlayoffExample() {
    const [rank, setRank] = React.useState(12);
    const [factor, setFactor] = React.useState(2);
    return <div className="flex flex-wrap items-center gap-4 mt-4">
        <label>Team rank <select className="bg-surface p-2 rounded-lg border border-line" value={rank} onChange={event => setRank(Number(event.target.value))}>
            {Array.from({ length: 14 }, (_, i) => <option key={i} value={i+1}>{i+1}</option>)}
        </select></label>
        <label>Round <select className="bg-surface p-2 rounded-lg border border-line" value={factor} onChange={event => setFactor(Number(event.target.value))}>
            {['Wild card', 'Divisional', 'Conference', 'Final'].map((name, i) => <option key={name} value={i+1}>{name} × {i+1}</option>)}
        </select></label>
        <output className="font-bold">{rank * factor} points for a win</output>
    </div>;
}
