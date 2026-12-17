
import React from 'react';
import { Shield, Brain, Zap, Lock, Mail, Layout, Users, Trophy, MessageCircle, Smartphone } from 'lucide-react';
import { Header } from './Header';
import type { User } from '../types';
import { Footer } from './Footer';
import { canAccessPoolCreation } from '../utils/auth';

interface FeaturesPageProps {
    user: User | null;
    onOpenAuth: () => void;
    onLogout: () => void;
    onCreatePool: () => void;
}

/* Hero stays navy chrome (always dark); content sections below flip light/dark. */

export const FeaturesPage: React.FC<FeaturesPageProps> = ({ user, onOpenAuth, onLogout, onCreatePool }) => {
    const canCreate = canAccessPoolCreation(user);
    return (
        <div className="min-h-screen bg-page text-[color:var(--text)] font-body">
            <Header user={user} onOpenAuth={onOpenAuth} onLogout={onLogout} />

            <main>
                {/* Hero Section — navy chrome (always dark) */}
                <section className="relative overflow-hidden py-20 px-4 text-center bg-navy-950 text-white">
                    <div className="max-w-4xl mx-auto">
                        <span className="inline-block py-1 px-3 rounded-full bg-gold-500/10 border border-gold-500/25 text-gold-400 font-display font-bold uppercase text-sm tracking-[0.16em] mb-6 animate-in fade-in">
                            The Ultimate Super Bowl Squares Platform
                        </span>
                        <h1 className="font-poster font-extrabold uppercase text-5xl md:text-7xl text-white tracking-tight mb-8 leading-[0.9]">
                            Run Your Pool with <br />
                            <span className="text-gold-400">Confidence & Style</span>
                        </h1>
                        <p className="text-xl font-body text-[#c9c4b5] mb-10 max-w-2xl mx-auto leading-relaxed">
                            Experience the most advanced squares platform ever built.
                            Featuring AI-driven dispute resolution, military-grade audit logs, and real-time live scoring.
                        </p>
                        <div className="flex flex-col sm:flex-row justify-center gap-4">
                            <button
                                onClick={canCreate ? onCreatePool : undefined}
                                disabled={!canCreate}
                                className="bg-gold-500 hover:bg-gold-400 text-navy-900 px-8 py-4 rounded-lg font-display font-bold uppercase tracking-[0.05em] text-lg transition-ui duration-150 fine:hover:-translate-y-px shadow-red-cta flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:bg-gold-500"
                                title={canCreate ? "Create Your Pool" : "Pool creation is coming soon"}
                            >
                                <Trophy size={20} /> {canCreate ? 'Create Your Pool' : 'Pool Creation Coming Soon'}
                            </button>
                            <button onClick={() => window.location.href = '/browse'} className="border-[1.5px] border-white/30 text-white hover:border-gold-500 hover:text-gold-300 bg-transparent px-8 py-4 rounded-lg font-display font-bold uppercase tracking-[0.05em] text-lg transition-ui duration-150 fine:hover:-translate-y-px flex items-center justify-center gap-2">
                                <Layout size={20} /> Find a Pool
                            </button>
                        </div>
                    </div>
                </section>

                {/* Audit & Integrity — flips */}
                <section className="py-20 px-4 bg-surface border-y border-line">
                    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
                        <div className="space-y-8">
                            <div className="inline-flex items-center gap-2 text-gold-600 dark:text-gold-400 font-display font-bold uppercase tracking-[0.16em] text-sm">
                                <Shield size={20} /> Integrity First
                            </div>
                            <h2 className="font-poster font-extrabold uppercase text-4xl leading-[0.95] text-[color:var(--text)]">Fully Auditable & <br />Tamper-Proof.</h2>
                            <p className="font-body text-muted text-lg leading-relaxed">
                                Gone are the days of "lost spreadhseets" or questionable number draws.
                                Our platform uses an immutable, append-only Audit Log for every critical action.
                            </p>
                            <ul className="space-y-4">
                                {[
                                    { title: 'Secure Number Generation', desc: 'Axis numbers are generated server-side using cryptographic RNG.', icon: <Lock className="text-gold-600 dark:text-gold-400" size={20} /> },
                                    { title: 'Public Audit Trail', desc: 'Any user can inspect the full timeline of events, ensuring 100% transparency.', icon: <Users className="text-navy-700 dark:text-[#c9c4b5]" size={20} /> },
                                    { title: 'Strict Permissions', desc: 'Even pool managers cannot alter numbers or locked grids once set.', icon: <Shield className="text-gold-600 dark:text-gold-400" size={20} /> }
                                ].map((item, i) => (
                                    <li key={i} className="flex gap-4">
                                        <div className="mt-1 bg-surface p-2 rounded-lg border border-line">{item.icon}</div>
                                        <div>
                                            <h3 className="font-display font-bold uppercase text-[color:var(--text)]">{item.title}</h3>
                                            <p className="font-body text-muted text-sm">{item.desc}</p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="relative">
                            <div className="bg-card border border-line rounded-2xl p-6 shadow-panel rotate-3 hover:rotate-0 transition-transform duration-500">
                                <div className="flex flex-wrap gap-2 items-center justify-between mb-6 border-b border-line pb-4">
                                    <h3 className="font-mono text-sm text-faint">AUDIT_LOG_VIEWER_V1.0</h3>
                                    <span className="font-display font-bold uppercase text-xs tracking-[0.08em] bg-gold-500/15 text-gold-600 dark:text-gold-400 border border-gold-500/25 px-2 py-0.5 rounded">EXAMPLE</span>
                                </div>
                                <div className="space-y-3 font-mono text-xs num">
                                    <div className="flex gap-3 text-muted"><span className="text-faint">14:02:01</span> <span>POOL_CREATED: ID_99281</span></div>
                                    <div className="flex gap-3 text-gold-600 dark:text-gold-400"><span className="text-faint">15:30:10</span> <span>NUMBERS_GENERATED: [0,4,2,1...]</span></div>
                                    <div className="flex gap-3 text-muted"><span className="text-faint">15:30:11</span> <span>POOL_LOCKED_BY_SYSTEM</span></div>
                                    <div className="flex gap-3 text-brandred-500"><span className="text-faint">18:45:22</span> <span>GAME_SCORE_UPDATE: (7-0)</span></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                {/* AI Commissioner — flips */}
                <section className="py-20 px-4 bg-page">
                    <div className="max-w-5xl mx-auto text-center mb-16">
                        <div className="inline-flex items-center gap-2 text-gold-600 dark:text-gold-400 font-display font-bold uppercase tracking-[0.16em] text-sm mb-4">
                            <Brain size={20} /> Powered by Claude AI
                        </div>
                        <h2 className="font-poster font-extrabold uppercase text-4xl md:text-5xl leading-[0.95] text-[color:var(--text)] mb-6">Meet Your New <br />AI Commissioner.</h2>
                        <p className="text-xl font-body text-muted max-w-2xl mx-auto">
                            A neutral, unbiased AI that settles disputes, explains winning squares, and answers player questions instantly.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-6xl mx-auto">
                        <div className="bg-card border border-line p-8 rounded-2xl hover:border-gold-500/40 transition-colors">
                            <MessageCircle className="text-gold-600 dark:text-gold-400 mb-6" size={40} />
                            <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-3">Dispute Resolution</h3>
                            <p className="font-body text-muted">Players can ask "Did the numbers change?" or "Who won Q1?". The AI analyzes the audit log and provides fact-based answers.</p>
                        </div>
                        <div className="bg-card border border-line p-8 rounded-2xl hover:border-gold-500/40 transition-colors">
                            <Trophy className="text-gold-600 dark:text-gold-400 mb-6" size={40} />
                            <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-3">Winner Explanations</h3>
                            <p className="font-body text-muted">Confused by the grid? The AI generates plain-english breakdowns of exactly why a square won (e.g., "Score 7-3 -&gt; Digits 7 & 3").</p>
                        </div>
                        <div className="bg-card border border-line p-8 rounded-2xl hover:border-gold-500/40 transition-colors">
                            <Zap className="text-navy-700 dark:text-[#c9c4b5] mb-6" size={40} />
                            <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-3">Zero Hallucinations</h3>
                            <p className="font-body text-muted">Built with strict "Facts Only" protocols. If the data isn't in the Audit Log, the AI won't make it up.</p>
                        </div>
                    </div>
                </section>

                {/* Feature Deep Dive: Live Grid — flips */}
                <section className="py-20 px-4 bg-surface border-b border-line">
                    <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center gap-12">
                        <div className="md:w-1/2 space-y-6">
                            <div className="inline-flex items-center gap-2 text-brandred-500 font-display font-bold uppercase tracking-[0.16em] text-sm">
                                <Layout size={20} /> The Main Event
                            </div>
                            <h2 className="font-poster font-extrabold uppercase text-4xl leading-[0.95] text-[color:var(--text)]">Live 10x10 Grid. <br />No Refreshing Needed.</h2>
                            <p className="font-body text-muted text-lg leading-relaxed">
                                Experience the action in real-time. As the game clock ticks and points are scored, your grid updates instantly.
                                Watch as winning squares light up and payouts are calculated automatically.
                            </p>
                            <ul className="space-y-3">
                                {[
                                    "Automatic Quarter & Final Winners",
                                    "Player Name & Avatar Integration",
                                    "Mobile-Optimized Touch Interface",
                                    "Printable PDF Export Option"
                                ].map((item, i) => (
                                    <li key={i} className="flex items-center gap-3 font-body text-[color:var(--text)]">
                                        <div className="w-1.5 h-1.5 rounded-full bg-brandred-500"></div>
                                        {item}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="md:w-1/2 relative group">
                            <div className="absolute -inset-4 bg-brandred-600/20 rounded-2xl blur-xl group-hover:bg-brandred-600/30 transition-colors duration-500"></div>
                            <img
                                src="/feature-live-grid.webp"
                                loading="lazy"
                                width={1024}
                                height={591}
                                alt="Live interactive Super Bowl squares grid showing real-time score updates and winning highlights"
                                className="relative rounded-xl shadow-panel border border-line w-full transform fine:group-hover:scale-[1.01] transition-transform duration-500"
                            />
                        </div>
                    </div>
                </section>

                {/* Feature Deep Dive: Scoreboard — flips */}
                <section className="py-20 px-4 bg-page border-b border-line">
                    <div className="max-w-6xl mx-auto flex flex-col md:flex-row-reverse items-center gap-12">
                        <div className="md:w-1/2 space-y-6">
                            <div className="inline-flex items-center gap-2 text-gold-600 dark:text-gold-400 font-display font-bold uppercase tracking-[0.16em] text-sm">
                                <Zap size={20} /> Mission Control
                            </div>
                            <h2 className="font-poster font-extrabold uppercase text-4xl leading-[0.95] text-[color:var(--text)]">Live Scoreboard & <br />Pool Stats.</h2>
                            <p className="font-body text-muted text-lg leading-relaxed">
                                Don't make your players switch apps. We integrate live game data directly into your pool dashboard.
                                Track possession, quarter scores, and game status without missing a beat.
                            </p>
                            <ul className="space-y-3">
                                {[
                                    "Direct ESPN Data Feed (Zero Latency)",
                                    "Quarter-by-Quarter Score Tracking",
                                    "Live 'Current Winner' Indicator",
                                    "Integrated Charity Fundraising Tracker"
                                ].map((item, i) => (
                                    <li key={i} className="flex items-center gap-3 font-body text-[color:var(--text)]">
                                        <div className="w-1.5 h-1.5 rounded-full bg-gold-500"></div>
                                        {item}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="md:w-1/2 relative group">
                            <div className="absolute -inset-4 bg-gold-500/20 rounded-2xl blur-xl group-hover:bg-gold-500/30 transition-colors duration-500"></div>
                            <img
                                src="/feature-scoreboard.webp"
                                loading="lazy"
                                width={1024}
                                height={517}
                                alt="March Melee Pools dashboard with all-in-one view of scoreboard, payouts, and charity tracker"
                                className="relative rounded-xl shadow-panel border border-line w-full transform fine:group-hover:scale-[1.01] transition-transform duration-500"
                            />
                        </div>
                    </div>
                </section>

                {/* Feature Deep Dive: Scenarios — flips */}
                <section className="py-20 px-4 bg-surface border-b border-line">
                    <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center gap-12">
                        <div className="md:w-1/2 space-y-6">
                            <div className="inline-flex items-center gap-2 text-gold-600 dark:text-gold-400 font-display font-bold uppercase tracking-[0.16em] text-sm">
                                <Brain size={20} /> Smart Math
                            </div>
                            <h2 className="font-poster font-extrabold uppercase text-4xl leading-[0.95] text-[color:var(--text)]">Winning Scenarios <br />Calculator.</h2>
                            <p className="font-body text-muted text-lg leading-relaxed">
                                "Who wins if the Chiefs score a TD?" Stop guessing. Our "If Score Next" tool calculates every possible outcome instantly.
                                It's the ultimate second-screen experience for your pool members.
                            </p>
                            <ul className="space-y-3">
                                {[
                                    "Interactive 'What If' Adjusters",
                                    "Instant 'In The Money' Probability",
                                    "Visualize Payouts for Field Goals vs TDs",
                                    "Eliminate Confusion on Close Games"
                                ].map((item, i) => (
                                    <li key={i} className="flex items-center gap-3 font-body text-[color:var(--text)]">
                                        <div className="w-1.5 h-1.5 rounded-full bg-gold-500"></div>
                                        {item}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="md:w-1/2 relative group">
                            <div className="absolute -inset-4 bg-gold-500/20 rounded-2xl blur-xl group-hover:bg-gold-500/30 transition-colors duration-500"></div>
                            <img
                                src="/feature-scenarios.webp"
                                loading="lazy"
                                width={1024}
                                height={541}
                                alt="Super Bowl squares payout examples including quarter breakdowns and back-loaded jackpot"
                                className="relative rounded-xl shadow-panel border border-line w-full transform fine:group-hover:scale-[1.01] transition-transform duration-500"
                            />
                        </div>
                    </div>
                </section>

                {/* Feature Deep Dive: Setup Wizard — flips */}
                <section className="py-20 px-4 bg-page border-b border-line">
                    <div className="max-w-6xl mx-auto flex flex-col md:flex-row-reverse items-center gap-12">
                        <div className="md:w-1/2 space-y-6">
                            <div className="inline-flex items-center gap-2 text-gold-600 dark:text-gold-400 font-display font-bold uppercase tracking-[0.16em] text-sm">
                                <Shield size={20} /> Commissioner Tools
                            </div>
                            <h2 className="font-poster font-extrabold uppercase text-4xl leading-[0.95] text-[color:var(--text)]">Setup in Seconds. <br />Manage with Ease.</h2>
                            <p className="font-body text-muted text-lg leading-relaxed">
                                You don't need a PhD to run a pool. Our guided Setup Wizard handles all the technical details—from
                                assigning random numbers to defining custom payout rules.
                            </p>
                            <ul className="space-y-3">
                                {[
                                    "Customizable Square Costs & Payout Allocation",
                                    "Password Protection for Private Pools",
                                    "Automated Email Invites & Reminder System",
                                    "CSV Export of All Participant Data"
                                ].map((item, i) => (
                                    <li key={i} className="flex items-center gap-3 font-body text-[color:var(--text)]">
                                        <div className="w-1.5 h-1.5 rounded-full bg-gold-500"></div>
                                        {item}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="md:w-1/2 relative group">
                            <div className="absolute -inset-4 bg-gold-500/20 rounded-2xl blur-xl group-hover:bg-gold-500/30 transition-colors duration-500"></div>
                            <img
                                src="/feature-setup-wizard.webp"
                                loading="lazy"
                                width={996}
                                height={986}
                                alt="Easy Pool Setup Wizard for commissioners with customization options"
                                className="relative rounded-xl shadow-panel border border-line w-full transform fine:group-hover:scale-[1.01] transition-transform duration-500"
                            />
                        </div>
                    </div>
                </section>

                {/* More Features Grid — flips */}
                <section className="py-20 px-4 bg-surface">
                    <div className="max-w-6xl mx-auto">
                        <div className="text-center mb-12">
                            <h2 className="font-poster font-extrabold uppercase text-3xl leading-[0.95] text-[color:var(--text)] mb-4">And Much More...</h2>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                            <div className="bg-card p-6 rounded-xl border border-line flex flex-col items-center text-center">
                                <div className="w-12 h-12 rounded-full bg-gold-500/15 flex items-center justify-center text-gold-600 dark:text-gold-400 mb-4">
                                    <Smartphone size={24} />
                                </div>
                                <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] mb-2">Mobile Optimized</h3>
                                <p className="font-body text-muted text-sm">Built for phones first. Checking your squares is as easy as checking your text messages.</p>
                            </div>
                            <div className="bg-card p-6 rounded-xl border border-line flex flex-col items-center text-center">
                                <div className="w-12 h-12 rounded-full bg-navy-600/15 flex items-center justify-center text-navy-700 dark:text-[#c9c4b5] mb-4">
                                    <Mail size={24} />
                                </div>
                                <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] mb-2">Smart Notifications</h3>
                                <p className="font-body text-muted text-sm">Automated email alerts for pool invites, pick confirmations, and winner announcements.</p>
                            </div>
                            <div className="bg-card p-6 rounded-xl border border-line flex flex-col items-center text-center">
                                <div className="w-12 h-12 rounded-full bg-gold-500/15 flex items-center justify-center text-gold-600 dark:text-gold-400 mb-4">
                                    <Lock size={24} />
                                </div>
                                <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] mb-2">Private & Secure</h3>
                                <p className="font-body text-muted text-sm">Password protect your pool and rely on enterprise-grade security for your data.</p>
                            </div>
                        </div>
                    </div>
                </section>
                <section className="py-20 text-center px-4 bg-page">
                    <div className="max-w-3xl mx-auto bg-card border border-gold-500/35 rounded-3xl p-12 relative overflow-hidden">

                        <h2 className="font-poster font-extrabold uppercase text-3xl md:text-5xl leading-[0.95] text-[color:var(--text)] mb-6 relative z-10">Ready to Start?</h2>
                        <p className="font-body text-muted text-lg mb-8 relative z-10">Create your pool in seconds. No spreadsheets, no stress.</p>

                        <button
                            onClick={canCreate ? onCreatePool : undefined}
                            disabled={!canCreate}
                            className="bg-gold-500 text-navy-900 px-8 py-3 rounded-lg font-display font-bold uppercase tracking-[0.05em] text-lg hover:bg-gold-400 transition-ui duration-150 fine:hover:-translate-y-px relative z-10 shadow-red-cta disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:bg-gold-500"
                            title={canCreate ? "Create Your Pool Free" : "Pool creation is coming soon"}
                        >
                            {canCreate ? 'Create Your Pool Free' : 'Pool Creation Coming Soon'}
                        </button>
                    </div>
                </section>

            </main>
            <section data-guide="P21" className="mx-auto my-6 w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 text-[color:var(--text)]">
                <h2 className="font-display font-bold uppercase text-xl">A commissioner’s game-day checklist</h2>
                <p className="mt-3 leading-relaxed">Before lock, follow up on missing picks and check payments separately. A payment record alone cannot confirm a pick.</p>
                <p className="mt-3 leading-relaxed">After the game, use the saved entry, scoring rule and official result to explain the winner. Check which reports and extra tools your format and plan include.</p>
            </section>
            <Footer />
        </div>
    );
};
