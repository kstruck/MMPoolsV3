import React from 'react';
import { Trophy } from 'lucide-react';
import type { PropCard, PropQuestion } from '../../types';
import { buildPropLeaderboard, propAllGraded, propNetPot, propPayoutShares, propTiebreakerKnown } from './propsBoard';

interface PropWinnersCardProps {
    questions: PropQuestion[];
    cards: PropCard[];
    payouts: number[] | undefined;
    cost: number | undefined;
    /** The card count the server keeps. The pot is this many entry fees. */
    cardCount: number;
    actualTiebreaker: number | null | undefined;
    /** The pool's charity setting: the donation comes off the pot first. */
    charity?: { enabled?: boolean; percentage?: number } | null;
    picksClosed: boolean;
}

const place = (rank: number): string => {
    const tail = rank % 100;
    const suffix = tail >= 11 && tail <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][rank % 10] ?? 'th';
    return `${rank}${suffix}`;
};

const money = (amount: number): string =>
    `$${amount.toLocaleString(undefined, { minimumFractionDigits: amount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;

/**
 * Who won, and each winner's share. Display only: the platform never holds
 * entry fees; the commissioner pays the winners. Shown once picks are closed
 * and every question is graded or void.
 */
export const PropWinnersCard: React.FC<PropWinnersCardProps> = ({ questions, cards, payouts, cost, cardCount, actualTiebreaker, charity, picksClosed }) => {
    if (!picksClosed || !propAllGraded(questions) || cards.length === 0) return null;

    const pot = propNetPot(cost, cardCount, charity);
    const known = propTiebreakerKnown(actualTiebreaker);
    const rows = buildPropLeaderboard(cards, questions, known ? actualTiebreaker : undefined);
    const shares = propPayoutShares(rows, payouts, pot);
    const tieOpen = !known && shares.some((s) => s.tiedWith > 1);

    return (
        <div className="bg-card border border-gold-500/40 rounded-xl shadow-card p-6 font-body" data-testid="props-winners">
            <h3 className="font-display font-bold uppercase text-lg text-[color:var(--text)] flex items-center gap-2 mb-3">
                <Trophy className="text-gold-500" size={20} /> Winners
            </h3>
            <ul className="space-y-2">
                {shares.map((share) => (
                    <li key={share.card.id ?? `${share.card.userId}-${share.card.purchasedAt}`} className="flex justify-between items-center text-sm">
                        <span className="text-[color:var(--text)]">
                            <strong className="num">{place(share.rank)}</strong>{' '}
                            {share.card.cardName || share.card.userName || 'Player'}
                            {share.tiedWith > 1 && <span className="text-faint"> (tie, split {share.tiedWith} ways)</span>}
                        </span>
                        <span className="font-display font-bold text-gold-700 dark:text-gold-400 num">
                            {pot > 0 ? `${money(share.amount)} ` : ''}
                            <span className="text-faint font-normal">({Math.round(share.percent * 100) / 100}%)</span>
                        </span>
                    </li>
                ))}
            </ul>
            {tieOpen && (
                <p className="text-xs text-muted mt-3">There is a tie. It splits as shown until the commissioner enters the tiebreaker result.</p>
            )}
            <p className="text-xs text-faint mt-3">
                {pot > 0 ? 'The commissioner pays the winners. This site does not hold entry fees.' : 'This pool is free. There is no prize pot.'}
            </p>
        </div>
    );
};
