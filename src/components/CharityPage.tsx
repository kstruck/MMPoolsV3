import React from 'react';
import type { User } from '../types';
import { Header } from './Header';
import { Footer } from './Footer';
import { LandingActions } from './landing/LandingActions';
import { canAccessPoolCreation } from '../utils/auth';

interface CharityPageProps {
    user?: User | null;
    isManager?: boolean;
    onLogin: () => void;
    onSignup: () => void;
    onLogout?: () => void;
    onCreatePool?: () => void;
    isLoggedIn: boolean;
}

/* Marketing page is navy chrome end-to-end — always dark in both themes. */

export const CharityPage: React.FC<CharityPageProps> = ({ user, isManager = false, onLogin, onSignup, onLogout, onCreatePool }) => {
    return (
        <div className="min-h-screen bg-page text-[color:var(--text)] font-body">
            <Header
                user={user || null}
                isManager={isManager}
                onOpenAuth={(mode) => (mode === 'register' ? onSignup : onLogin)()}
                onLogout={onLogout || (() => { })}
                onCreatePool={onCreatePool}
            />

            {/* Hero band — navy chrome (always dark) */}
            <section className="relative overflow-hidden pt-12 md:pt-20 pb-16 md:pb-20 bg-navy-950 text-white border-b border-[rgba(250,245,233,0.16)]">
                <div className="max-w-7xl mx-auto px-6 relative z-10 text-center">
                    <h1 className="font-poster font-extrabold uppercase text-4xl md:text-6xl text-white tracking-tight mb-6 md:mb-8 leading-[0.9]">
                        Charity & Fundraising
                    </h1>
                    <p className="font-body text-[#c9c4b5] text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
                        Our platform makes it easy to run charity sports pools and fundraising campaigns.
                    </p>
                </div>
            </section>

            {/* Content — flips */}
            <section className="py-16 md:py-24 bg-page">
                <div className="max-w-7xl mx-auto px-6 text-center">
                    <div className="bg-card border border-line p-8 rounded-2xl max-w-3xl mx-auto text-left font-body text-muted">
                        <p className="mb-4">You can optionally deduct a percentage of the total prize pot to be directed to a charitable cause of your choosing.</p>
                        <p>We provide full transparency to pool entrants regarding the charity percentage, keeping your fundraiser honest and clear.</p>
                    </div>

                    <LandingActions
                        tone="page"
                        className="mt-10"
                        createLabel="Create a Pool"
                        closedLabel="Pool Creation Coming Soon"
                        canCreate={canAccessPoolCreation(user)}
                        onCreate={onCreatePool}
                    />
                </div>
            </section>
            <section data-guide="P16" className="mx-auto my-6 w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 text-[color:var(--text)]">
                <h2 className="font-display font-bold uppercase text-xl">What if the board only partly fills?</h2>
                <p className="mt-3 leading-relaxed">Suppose the group sets aside 20% for the cause. At $5 each, 34 paid squares bring in $170. That leaves $34 for the fundraiser and $136 for prizes. With all 100 paid, those amounts become $100 and $400.</p>
                <p className="mt-3 leading-relaxed">Track reservations and payments separately. Explain who collects the money, how unfilled winners are handled and when the organizer will share a receipt.</p>
            </section>
            <Footer />
        </div>
    );
};
