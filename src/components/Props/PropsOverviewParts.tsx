// Parts of the Side Hustle Overview tab (Kevin, 2026-12-05).
//
// Players said they did not know what to do on the page. The entry card is now
// the first thing on it: these parts are the instructions above the card, and
// the scoreboard as a bar that opens.
import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ListChecks } from 'lucide-react';
import { playoffMillis } from '@shared/playoffRules';
import { propHowToPlay, propScoreboardStartsOpen, propScoreboardTitle } from './propsBoard';
import type { PropCardMode } from './propsBoard';

interface PropScoreboardPanelProps {
    pool: { homeTeam?: unknown; awayTeam?: unknown };
    picksClosed: boolean;
    /** The scoreboard itself. It is on the page only while the panel is open. */
    children: React.ReactNode;
}

/**
 * The scoreboard as a bar the reader opens and closes. It starts closed while
 * picks are open and open after they close. Once the reader presses the bar,
 * their choice stays.
 */
export const PropScoreboardPanel: React.FC<PropScoreboardPanelProps> = ({ pool, picksClosed, children }) => {
    const [chosen, setChosen] = useState<boolean | null>(null);
    const open = chosen ?? propScoreboardStartsOpen(picksClosed);
    return (
        <section className="rounded-xl border border-line bg-card shadow-card" data-testid="props-scoreboard-panel">
            <button
                type="button"
                onClick={() => setChosen(!open)}
                aria-expanded={open}
                aria-controls="props-scoreboard-body"
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left rounded-xl hover:bg-surface transition-colors duration-150"
            >
                <span className="font-display font-bold uppercase tracking-[0.05em] text-sm text-[color:var(--text)] truncate">
                    {propScoreboardTitle(pool)}
                </span>
                <span className="flex items-center gap-1 text-xs font-display font-bold uppercase tracking-[0.08em] text-navy-700 dark:text-gold-400 whitespace-nowrap">
                    {open ? 'Hide' : 'Show'}
                    {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                </span>
            </button>
            {/* The wrapper stays on the page, hidden, so `aria-controls` always
                names an element that exists (codex r4). The scoreboard itself
                is on the page only while the panel is open. */}
            <div id="props-scoreboard-body" hidden={!open} className={open ? 'p-2 pt-0' : undefined}>
                {open && children}
            </div>
        </section>
    );
};

interface PropHowToPlayCardProps {
    /** What the entry card shows now. The card gives it (`PropCardForm` `guide`). */
    mode: PropCardMode;
    picksClosed: boolean;
    signedIn: boolean;
    isFree: boolean;
    costLabel: string;
    maxCards: number;
    ownCards: number;
    hasQuestions: boolean;
    /** The pool's lock time, when it has one: epoch ms or a Firestore timestamp. */
    lockDate?: unknown;
}

/** The instructions at the top of the entry card. */
export const PropHowToPlayCard: React.FC<PropHowToPlayCardProps> = ({ lockDate, ...input }) => {
    const { title, steps, note } = propHowToPlay(input);
    // The same conversion the lock rule uses (`propPicksClosed`), so the time
    // shown is the time that closes picks, whatever shape it is stored in
    // (codex r1).
    const lockAt = playoffMillis(lockDate);
    const closesAt = !input.picksClosed && lockAt !== null && Number.isFinite(lockAt)
        ? new Date(lockAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
        : '';
    return (
        <section aria-labelledby="props-how-to-play-title" data-testid="props-how-to-play">
            <div className="rounded-xl border border-gold-500/60 bg-card p-4 shadow-card">
                <h2 id="props-how-to-play-title" className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] flex items-center gap-2 mb-2">
                    <ListChecks size={18} className="text-gold-500" aria-hidden="true" /> {title}
                </h2>
                {steps.length > 0 && (
                    <ol className="list-decimal pl-5 space-y-1 text-sm text-[color:var(--text)] mb-2">
                        {steps.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                )}
                <p className="text-sm text-muted">{note}</p>
                {closesAt && (
                    <p className="text-sm text-muted mt-1">Picks close: <span className="font-bold text-[color:var(--text)] num">{closesAt}</span></p>
                )}
            </div>
        </section>
    );
};
