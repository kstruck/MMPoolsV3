import React, { useState } from 'react';
import { Check, Pencil, Trash2, Users, X } from 'lucide-react';
import type { PropCard } from '../../types';
import { dbService } from '../../services/dbService';
import { useToast } from '../ui/Toast';
import { getUserMessage } from '../../utils/errorMessages';
import { propCostLabel, propPaidSummary } from './propsBoard';

interface PropPlayersPanelProps {
    poolId: string;
    cards: PropCard[];
    cost: number | undefined;
}

/**
 * The commissioner's list of cards on a stand-alone Side Hustle pool: who has
 * paid, mark paid or unpaid, rename a player, delete a card. Every change goes
 * through `managePropCard` on the server; the rules refuse a direct write.
 */
export const PropPlayersPanel: React.FC<PropPlayersPanelProps> = ({ poolId, cards, cost }) => {
    const toast = useToast();
    const [busyId, setBusyId] = useState<string | null>(null);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [nameDraft, setNameDraft] = useState('');
    const free = propCostLabel(cost) === 'Free';

    const act = async (cardId: string, work: () => Promise<void>, failed: string) => {
        setBusyId(cardId);
        try {
            await work();
        } catch (e) {
            toast.error(getUserMessage(e, failed));
        } finally {
            setBusyId(null);
        }
    };

    const togglePaid = (card: PropCard) => act(
        card.id!,
        () => dbService.updatePropCard(poolId, card.id!, { isPaid: !card.isPaid }),
        'The paid status did not change. Try again.',
    );

    const remove = async (card: PropCard) => {
        const ok = await toast.confirm({
            title: 'Delete this card?',
            message: `This deletes the card of ${card.userName || 'this player'}. You cannot undo it.`,
            confirmLabel: 'Delete card',
            danger: true,
        });
        if (!ok) return;
        await act(card.id!, () => dbService.deletePropCard(poolId, card.id!), 'The card was not deleted. Try again.');
    };

    const saveName = async (card: PropCard) => {
        const name = nameDraft.trim();
        if (!name) {
            toast.error('Enter a name.');
            return;
        }
        await act(card.id!, () => dbService.updatePropCard(poolId, card.id!, { userName: name }), 'The name did not change. Try again.');
        setRenamingId(null);
    };

    const sorted = [...cards].filter((c) => !!c.id).sort((a, b) => (a.userName || '').localeCompare(b.userName || ''));

    return (
        <div className="bg-card border border-line rounded-xl shadow-card p-6 font-body" data-testid="props-players">
            <h3 className="text-[color:var(--text)] font-display font-bold uppercase text-lg flex items-center gap-2">
                <Users className="text-gold-500" size={20} /> Players
            </h3>
            <p className="text-muted text-sm mt-1 mb-4">
                {cards.length === 0
                    ? 'No cards yet.'
                    : free
                        ? `${cards.length} card(s). This pool is free.`
                        : `${propPaidSummary(cards)} card(s) paid.`}
            </p>
            <ul className="divide-y divide-line">
                {sorted.map((card) => {
                    const busy = busyId === card.id;
                    return (
                        <li key={card.id} className="py-3 flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
                            <div className="flex-1 min-w-0">
                                {renamingId === card.id ? (
                                    <div className="flex gap-2">
                                        <input
                                            aria-label="Player name"
                                            className="flex-1 bg-page border border-line rounded px-2 py-1 text-sm text-[color:var(--text)]"
                                            value={nameDraft}
                                            maxLength={60}
                                            onChange={(e) => setNameDraft(e.target.value)}
                                        />
                                        <button type="button" aria-label="Save name" disabled={busy} onClick={() => saveName(card)} className="p-1 text-[#0F7B4A] disabled:opacity-50"><Check size={16} /></button>
                                        <button type="button" aria-label="Cancel rename" onClick={() => setRenamingId(null)} className="p-1 text-muted"><X size={16} /></button>
                                    </div>
                                ) : (
                                    <p className="text-sm text-[color:var(--text)] truncate">
                                        <strong>{card.userName || 'Player'}</strong>
                                        {card.cardName && <span className="text-faint"> · {card.cardName}</span>}
                                    </p>
                                )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                {!free && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => togglePaid(card)}
                                        className={`px-3 py-1 rounded text-xs font-display font-bold uppercase tracking-[0.05em] border disabled:opacity-50 ${card.isPaid ? 'border-[#0F7B4A] text-[#0F7B4A]' : 'border-brandred-600 text-brandred-600'}`}
                                    >
                                        {card.isPaid ? 'Paid · mark unpaid' : 'Unpaid · mark paid'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    aria-label={`Rename ${card.userName || 'player'}`}
                                    disabled={busy}
                                    onClick={() => { setRenamingId(card.id!); setNameDraft(card.userName || ''); }}
                                    className="p-2 text-muted hover:text-[color:var(--text)] disabled:opacity-50"
                                >
                                    <Pencil size={16} />
                                </button>
                                <button
                                    type="button"
                                    aria-label={`Delete the card of ${card.userName || 'player'}`}
                                    disabled={busy}
                                    onClick={() => remove(card)}
                                    className="p-2 text-muted hover:text-brandred-600 disabled:opacity-50"
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
};
