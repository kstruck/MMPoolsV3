import React from 'react';
import { Link } from 'react-router';
import { ArrowRight, Globe } from 'lucide-react';

/* THE TWO BUTTONS EVERY PRODUCT LANDING PAGE ENDS IN (Kevin, 2026-12-13).

   /march-madness, /nfl-playoffs and /charity were reachable from the footer and
   had no way forward: a visitor read four cards and hit the footer. Each page
   now offers the same pair, in the same order: make a pool, or join one.

   THE CREATE BUTTON NEVER LIES ABOUT WHAT IS OPEN. The caller passes `canCreate`
   from the same access function the create flow itself reads
   (`src/utils/auth.ts`), and `closedLabel` says why it is closed. A closed
   format renders a disabled button, never a live one that dead-ends on
   `/create-pool`.

   "Join a Public Pool" is a router link, so it works for a signed-out visitor
   and does not reload the app. */

const btn =
    'w-full sm:w-auto inline-flex items-center justify-center gap-2 font-display font-bold uppercase tracking-[0.05em] text-[15px] px-7 py-3.5 rounded-lg transition-ui duration-150 fine:hover:-translate-y-px';

interface LandingActionsProps {
    /** Label while the format can be created, e.g. "Create a Playoff Challenge". */
    createLabel: string;
    /** Label while it cannot, e.g. "Playoff Challenge: Coming Soon". */
    closedLabel: string;
    canCreate: boolean;
    onCreate?: () => void;
    /** `hero` sits on the fixed ink band; `page` sits on a theme surface. */
    tone?: 'hero' | 'page';
    className?: string;
}

export const LandingActions: React.FC<LandingActionsProps> = ({ createLabel, closedLabel, canCreate, onCreate, tone = 'hero', className = '' }) => {
    const open = canCreate && !!onCreate;
    const joinTone = tone === 'hero'
        ? 'border-[1.5px] border-white/30 text-white hover:border-gold-500 hover:text-gold-300 bg-transparent'
        : 'border-[1.5px] border-line text-[color:var(--text)] hover:border-gold-500 bg-transparent';
    return (
        <div className={`flex flex-col sm:flex-row items-center justify-center gap-4 ${className}`}>
            <button
                type="button"
                onClick={open ? onCreate : undefined}
                disabled={!open}
                className={`${btn} bg-gold-500 text-navy-900 hover:bg-gold-400 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:bg-gold-500`}
            >
                {open ? <>{createLabel} <ArrowRight size={18} aria-hidden="true" /></> : closedLabel}
            </button>
            <Link to="/browse" className={`${btn} ${joinTone}`}>
                <Globe size={18} aria-hidden="true" /> Join a Public Pool
            </Link>
        </div>
    );
};
