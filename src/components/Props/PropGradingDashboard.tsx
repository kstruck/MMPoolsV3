import { logger } from '../../utils/logger';
import React, { useState, useEffect } from 'react';
import type { GameState, PropCard } from '../../types';
import { Check, Trophy, Target, Lock, Sparkles } from 'lucide-react';
import { dbService, type PropGradeSuggestion } from '../../services/dbService';
import { RankChip, StatTile } from '../ui';
import { useToast } from '../ui/Toast';
import { getUserMessage } from '../../utils/errorMessages';
import { propPicksClosed, propPoints, propTiebreakerValue } from '@shared/propsRules';
import { buildPropLeaderboard, propTiebreakerPrompt, propTotalPoints } from './propsBoard';

interface PropGradingDashboardProps {
    gameState: GameState;
    /** Are picks closed (the server's rule)? Defaults to the pool's own state. */
    picksClosed?: boolean;
}

/**
 * The commissioner's grading screen. Every action is a callable (`gradeProp`,
 * `setPropTiebreakerResult`); the server refuses all of them while picks are
 * open, so the controls are off until then and say why.
 */
export const PropGradingDashboard: React.FC<PropGradingDashboardProps> = ({ gameState, picksClosed }) => {
    const toast = useToast();
    const [propCards, setPropCards] = useState<(PropCard & { id: string })[]>([]);
    const [isGrading, setIsGrading] = useState<string | null>(null);
    const [tiebreakerInput, setTiebreakerInput] = useState('');
    const [savingTiebreaker, setSavingTiebreaker] = useState(false);
    // AI grading help (PLAN-PROPS-AI-GRADE-ASSIST). Proposals live in this
    // screen's state only: nothing is graded until the commissioner clicks
    // "Use this answer" and confirms, which is the same gradeProp call as a
    // hand grade.
    const [suggestions, setSuggestions] = useState<Record<string, PropGradeSuggestion>>({});
    const [asking, setAsking] = useState(false);

    const questions = gameState.props?.questions || [];
    const closed = picksClosed ?? propPicksClosed(gameState, Date.now());
    const actualTiebreaker = propTiebreakerValue((gameState as { propTiebreakerActual?: unknown }).propTiebreakerActual);

    useEffect(() => {
        if (!gameState.id) return;
        const unsub = dbService.subscribeToAllPropCards(gameState.id, (cards) => {
            setPropCards(cards as (PropCard & { id: string })[]);
        });
        return () => unsub();
    }, [gameState.id]);

    const run = async (qId: string, work: () => Promise<void>) => {
        setIsGrading(qId);
        try {
            await work();
        } catch (e) {
            logger.error('Grading failed:', e);
            toast.error(getUserMessage(e, 'That did not save. Try again.'));
        } finally {
            setIsGrading(null);
        }
    };

    const handleGrade = async (qId: string, optIdx: number) => {
        const question = questions.find((q) => q.id === qId);
        if (!question || !closed) return;
        if (question.void !== true && question.correctOption === optIdx) return; // already this answer
        const regrade = question.void === true || question.correctOption !== undefined;
        const ok = await toast.confirm({
            title: regrade ? 'Change this grade?' : 'Grade this question?',
            message: `"${question.text}" — correct answer: ${question.options[optIdx]}. Every card is scored again.`,
            confirmLabel: regrade ? 'Change grade' : 'Grade',
        });
        if (!ok) return;
        await run(qId, () => dbService.gradeProp(gameState.id, qId, optIdx));
    };

    const handleClear = async (qId: string) => {
        const ok = await toast.confirm({
            title: 'Clear this grade?',
            message: 'The question goes back to "not graded". Every card is scored again.',
            confirmLabel: 'Clear grade',
        });
        if (!ok) return;
        await run(qId, () => dbService.setPropQuestionState(gameState.id, qId, 'clear'));
    };

    const handleVoid = async (qId: string) => {
        const ok = await toast.confirm({
            title: 'Void this question?',
            message: 'A void question scores for nobody. Use it when the question cannot be decided. You can clear it later.',
            confirmLabel: 'Void question',
            danger: true,
        });
        if (!ok) return;
        await run(qId, () => dbService.setPropQuestionState(gameState.id, qId, 'void'));
    };

    const askForSuggestions = async () => {
        if (!closed || asking) return;
        setAsking(true);
        try {
            const result = await dbService.suggestPropGrades(gameState.id);
            const byId: Record<string, PropGradeSuggestion> = {};
            for (const s of result.suggestions || []) byId[s.questionId] = s;
            setSuggestions(byId);
            const usable = Object.values(byId).filter((s) => s.optionIndex !== null).length;
            toast.success(`Claude suggested ${usable} of ${questions.length} answers. Nothing is graded until you use one.`);
        } catch (e) {
            toast.error(getUserMessage(e, 'Claude could not suggest answers. Grade by hand, or try again.'));
        } finally {
            setAsking(false);
        }
    };

    const saveTiebreaker = async (value: number | null) => {
        setSavingTiebreaker(true);
        try {
            await dbService.setPropTiebreakerResult(gameState.id, value);
            setTiebreakerInput('');
            toast.success(value === null ? 'Tiebreaker result cleared.' : 'Tiebreaker result saved.');
        } catch (e) {
            toast.error(getUserMessage(e, 'The tiebreaker result did not save. Try again.'));
        } finally {
            setSavingTiebreaker(false);
        }
    };

    const leaderboard = buildPropLeaderboard(propCards, questions, actualTiebreaker);
    const totalPossiblePoints = propTotalPoints(questions);
    const gradedCount = questions.filter(q => q.void === true || q.correctOption !== undefined).length;
    const tiebreakerNumber = tiebreakerInput.trim() === '' ? null : Number(tiebreakerInput);
    const tiebreakerValid = tiebreakerNumber !== null && Number.isFinite(tiebreakerNumber);

    return (
        <div className="space-y-6 font-body">
            {/* Stats Header */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatTile label="Questions" value={questions.length} className="text-center" />
                <StatTile label="Graded" value={gradedCount} accent="gold" className="text-center" />
                <StatTile label="Total Pts" value={totalPossiblePoints} accent="gold" className="text-center" />
                <StatTile label="Entries" value={propCards.length} className="text-center" />
            </div>

            {!closed && (
                <div className="bg-card border border-gold-500/40 rounded-xl p-4 flex items-start gap-3" role="status">
                    <Lock size={18} className="text-gold-600 mt-0.5 shrink-0" />
                    <p className="text-sm text-[color:var(--text)]">
                        Picks are still open. Grading and the tiebreaker result start after the pool locks, so no player can change a card toward a known answer.
                    </p>
                </div>
            )}

            {/* Tiebreaker result */}
            <div className="bg-card p-4 rounded-xl border border-line shadow-card">
                <h3 className="text-lg font-display font-bold uppercase text-[color:var(--text)] mb-1">Tiebreaker result</h3>
                <p className="text-sm text-muted mb-3">
                    {propTiebreakerPrompt(gameState)} Enter the real number. A tie on points goes to the closest guess; cards still level share the place.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-[color:var(--text)] num">
                        Current: <strong>{actualTiebreaker === null ? 'not set' : actualTiebreaker}</strong>
                    </span>
                    <input
                        type="number"
                        aria-label="Tiebreaker result"
                        placeholder="Real number"
                        value={tiebreakerInput}
                        onChange={(e) => setTiebreakerInput(e.target.value)}
                        disabled={!closed || savingTiebreaker}
                        className="w-36 bg-page border-[1.5px] border-line text-[color:var(--text)] px-3 py-2 rounded-md num disabled:opacity-50"
                    />
                    <button
                        type="button"
                        onClick={() => tiebreakerValid && saveTiebreaker(tiebreakerNumber)}
                        disabled={!closed || savingTiebreaker || !tiebreakerValid}
                        className="bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-white px-4 py-2 rounded font-display font-bold uppercase tracking-[0.05em] text-sm"
                    >
                        Save
                    </button>
                    {actualTiebreaker !== null && (
                        <button
                            type="button"
                            onClick={() => saveTiebreaker(null)}
                            disabled={!closed || savingTiebreaker}
                            className="text-sm text-muted hover:text-[color:var(--text)] underline disabled:opacity-50"
                        >
                            Clear
                        </button>
                    )}
                </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
                {/* Grading Panel */}
                <div className="space-y-4">
                    <h3 className="text-lg font-display font-bold uppercase text-[color:var(--text)] flex items-center gap-2">
                        <Target className="text-navy-700 dark:text-gold-400" size={20} /> Grade Questions
                    </h3>
                    <div className="bg-card p-4 rounded-xl border border-line">
                        <p className="text-sm text-muted mb-3">
                            After the game is final, Claude can read the box score and suggest an answer for each question. Nothing is graded until you press "Use this answer" and confirm. Check each one.
                        </p>
                        <button
                            type="button"
                            onClick={askForSuggestions}
                            disabled={!closed || asking}
                            className="bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-white px-4 py-2 rounded font-display font-bold uppercase tracking-[0.05em] text-sm inline-flex items-center gap-2"
                        >
                            <Sparkles size={16} /> {asking ? 'Asking Claude…' : 'Suggest answers with Claude'}
                        </button>
                    </div>
                    <div className="space-y-3 max-h-[600px] overflow-y-auto pr-2">
                        {questions.map((q, idx) => {
                            const isVoid = q.void === true;
                            const isGraded = !isVoid && q.correctOption !== undefined;
                            const isLoading = isGrading === q.id;
                            const suggestion = suggestions[q.id];
                            // Re-checked here against the pool's CURRENT options: a
                            // suggestion is only offered if its index still exists.
                            const suggestedOption = suggestion && typeof suggestion.optionIndex === 'number'
                                && suggestion.optionIndex >= 0 && suggestion.optionIndex < q.options.length
                                ? suggestion.optionIndex : null;
                            const suggestionApplied = isGraded && suggestedOption !== null && q.correctOption === suggestedOption;
                            return (
                                <div key={q.id} className={`bg-card p-4 rounded-xl border ${isGraded ? 'border-[#0F7B4A]/50' : isVoid ? 'border-brandred-600/40' : 'border-line'}`}>
                                    <div className="flex items-start justify-between mb-3">
                                        <div className="flex items-center gap-2">
                                            <span className="bg-navy-600/15 text-navy-700 dark:text-gold-400 px-2 py-0.5 rounded text-xs font-display font-bold num">#{idx + 1}</span>
                                            <span className="text-[color:var(--text)] font-medium">{q.text}</span>
                                        </div>
                                        <span className="text-gold-700 dark:text-gold-400 text-xs font-display font-bold num">
                                            {isVoid ? 'VOID' : `${propPoints(q.points)} pts`}
                                        </span>
                                    </div>
                                    <div className="grid gap-2 grid-cols-2">
                                        {q.options.map((opt, optIdx) => {
                                            const isCorrect = isGraded && q.correctOption === optIdx;
                                            return (
                                                <button
                                                    key={optIdx}
                                                    onClick={() => handleGrade(q.id, optIdx)}
                                                    disabled={isLoading || !closed}
                                                    className={`px-3 py-2 text-sm rounded-lg border flex items-center justify-between transition-ui duration-150
                                                        ${isCorrect
                                                            ? 'bg-[#E4F5EC] border-[#0F7B4A] text-[#0F7B4A]'
                                                            : 'bg-surface border-line text-muted hover:border-navy-600 hover:text-[color:var(--text)]'}
                                                        ${isLoading ? 'opacity-50 cursor-wait' : ''} ${!closed ? 'opacity-50 cursor-not-allowed' : ''}
                                                    `}
                                                >
                                                    <span className="truncate">{opt}</span>
                                                    {isCorrect && <Check size={14} className="flex-shrink-0 ml-1" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {suggestion && (
                                        <div className="mt-3 rounded-lg border border-dashed border-line bg-surface p-3 text-sm" data-testid={`suggestion-${q.id}`}>
                                            {suggestedOption !== null ? (
                                                <>
                                                    <div className="text-[color:var(--text)]">
                                                        Claude suggests: <strong>{q.options[suggestedOption]}</strong>
                                                        <span className="text-muted"> ({suggestion.confidence} confidence)</span>
                                                    </div>
                                                    {suggestion.reason && <div className="text-muted mt-1">{suggestion.reason}</div>}
                                                    {!suggestionApplied && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleGrade(q.id, suggestedOption)}
                                                            disabled={isLoading || !closed}
                                                            className="mt-2 text-navy-700 dark:text-gold-400 font-bold underline disabled:opacity-50"
                                                        >
                                                            Use this answer
                                                        </button>
                                                    )}
                                                </>
                                            ) : (
                                                <div className="text-muted">Claude could not tell from the box score. {suggestion.reason}</div>
                                            )}
                                        </div>
                                    )}
                                    <div className="flex gap-4 mt-3 text-xs">
                                        {(isGraded || isVoid) && (
                                            <button type="button" onClick={() => handleClear(q.id)} disabled={isLoading || !closed} className="text-muted hover:text-[color:var(--text)] underline disabled:opacity-50">
                                                {isVoid ? 'Undo void' : 'Clear grade'}
                                            </button>
                                        )}
                                        {!isVoid && (
                                            <button type="button" onClick={() => handleVoid(q.id)} disabled={isLoading || !closed} className="text-brandred-600 hover:underline disabled:opacity-50">
                                                Void question
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Live Leaderboard */}
                <div className="space-y-4">
                    <h3 className="text-lg font-display font-bold uppercase text-[color:var(--text)] flex items-center gap-2">
                        <Trophy className="text-gold-500" size={20} /> Live Leaderboard
                    </h3>
                    <div className="bg-card rounded-xl border border-line shadow-card overflow-hidden">
                        <div className="grid grid-cols-12 gap-2 p-3 font-display font-bold uppercase text-[12px] tracking-[0.08em] text-muted border-b border-line bg-surface">
                            <div className="col-span-1">Rank</div>
                            <div className="col-span-5">Player</div>
                            <div className="col-span-2 text-center">Score</div>
                            <div className="col-span-2 text-center">Correct</div>
                            <div className="col-span-2 text-center">TB</div>
                        </div>
                        <div className="divide-y divide-[color:var(--line)] max-h-[550px] overflow-y-auto">
                            {leaderboard.length === 0 ? (
                                <div className="p-8 text-center text-muted">No entries yet</div>
                            ) : (
                                leaderboard.map((row) => (
                                    <div key={row.card.id} className={`grid grid-cols-12 gap-2 p-3 items-center hover:bg-[color:var(--page)] transition-colors ${row.rank <= 3 ? 'bg-gold-500/5' : ''}`}>
                                        <div className="col-span-1">
                                            <RankChip rank={row.rank} />
                                        </div>
                                        <div className="col-span-5">
                                            <div className="text-[color:var(--text)] font-medium truncate">{row.card.userName || 'Anonymous'}</div>
                                        </div>
                                        <div className="col-span-2 text-center num">
                                            <span className="text-gold-600 dark:text-gold-400 font-bold">{row.score}</span>
                                            <span className="text-faint">/{totalPossiblePoints}</span>
                                        </div>
                                        <div className="col-span-2 text-center num">
                                            <span className="text-[color:var(--text)]">{row.correctCount}</span>
                                            <span className="text-faint">/{questions.length}</span>
                                        </div>
                                        <div className="col-span-2 text-center text-muted num">
                                            {row.card.tiebreakerVal ?? '-'}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
