import React from 'react';
import type { User } from '../types';
import { Trophy, Shield, CheckCircle2, Heart } from 'lucide-react';
import { Header } from './Header';
import { Footer } from './Footer';
import { LandingActions } from './landing/LandingActions';

interface MarchMadnessLandingProps {
    user?: User | null;
    isManager?: boolean;
    onLogin: () => void;
    onSignup: () => void;
    onLogout?: () => void;
    onCreatePool?: () => void;
    isLoggedIn: boolean;
}

/* Nav / hero / footer stay navy chrome in both themes; the content sections
   between them flip cream <-> navy via CSS-var surfaces (bg-page/surface/card). */

/* BRACKET CREATION IS CLOSED IN THE OFFSEASON, AND THIS PAGE SAYS SO. There is
   no season switch for brackets: the bracket card on `/create-pool`
   (`CreatePoolSelection`) is a fixed, locked card that reads "Closed — Opens
   March 2027". A live "Create" button here would send a visitor to that locked
   card. So the button is disabled and carries the same words;
   `tests/landing-page-actions.test.ts` fails if the two ever disagree. When
   brackets reopen, change both. */
const BRACKET_CREATION_OPEN = false;
const BRACKET_CLOSED_LABEL = 'Closed — Opens March 2027';

export const MarchMadnessLanding: React.FC<MarchMadnessLandingProps> = ({ user, isManager = false, onLogin, onSignup, onLogout, onCreatePool }) => {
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
                        <span className="font-display font-bold uppercase text-xs tracking-[0.16em] text-gold-400">March Madness Brackets</span>
                    </div>

                    <h1 className="font-poster font-extrabold uppercase text-4xl md:text-7xl text-white tracking-tight mb-6 md:mb-8 leading-[0.9] animate-in fade-in slide-in-from-bottom-8 duration-500">
                        The Ultimate <br />
                        <span className="text-gold-400">Tournament Experience</span>
                    </h1>

                    <p className="font-body text-[#c9c4b5] text-lg md:text-xl max-w-2xl mx-auto mb-8 md:mb-10 leading-relaxed animate-in fade-in slide-in-from-bottom-12 duration-500 delay-50">
                        Host your own March Madness pool with automated scoring, live updates, and custom payout rules. Engage your office, friends, or raise money for charity with our professional platform.
                    </p>

                    <LandingActions
                        createLabel="Create a Bracket Pool"
                        closedLabel={BRACKET_CLOSED_LABEL}
                        canCreate={BRACKET_CREATION_OPEN}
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
                            { icon: Trophy, title: "Automated Scoring", desc: "Brackets update automatically after every game, saving you hours of manual work." },
                            { icon: Shield, title: "Secure Platform", desc: "Private groups with shareable links and secure entry management." },
                            { icon: CheckCircle2, title: "Custom Rules", desc: "Set your own scoring system, upset bonuses, and payout structures." },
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

            <section data-guide="P14" className="mx-auto my-6 w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 text-[color:var(--text)]">
                <h2 className="font-display font-bold uppercase text-xl">Two rounds, 460 points</h2>
                <p className="mt-3 leading-relaxed">With 10 points per first-round win, 24 correct picks earn 240. Eleven correct second-round picks at 20 each add 220. A correct 40-point pick next round would bring the total to 500.</p>
                <p className="mt-3 leading-relaxed">Check the scoring system and play-in rules, finish any tiebreaker and confirm your submission before tipoff.</p>
            </section>
            <Footer />
        </div>
    );
};
