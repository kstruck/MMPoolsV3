import React, { useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { OverlayRoot } from '../ui/OverlayRoot';
import { cn } from '../ui/cn';

/**
 * "Pick your pool": the three format cards on the homepage, each opening a
 * small worked example (Melee Kit redesign, 2026-12). Replaces the
 * HeroGameShowcase panels.
 *
 * EVERYTHING IN THE EXAMPLES IS MADE UP AND SAYS SO. The scores, the question
 * and the ranking are fixed sample data held in this file. Nothing here reads
 * a pool, a game or a price, and nothing here writes anything. The word
 * "Sample" is on every example so nobody mistakes it for a live board.
 *
 * What is REAL is passed in: whether each format can be hosted today (the
 * caller reads the season switches and the live flags) and the callbacks that
 * start a pool (the caller's, which go through auth and the access gates).
 * A format that is not open shows "Coming soon" and offers no host button.
 *
 * The homepage follows the theme. Surfaces use the theme tokens; an ink fill
 * gets a cream `dark:` fill, because ink on a charcoal card cannot be seen.
 */

export type FormatId = 'squares' | 'props' | 'playoff';

export interface FormatExamplesProps {
    /** Product status: can this format be hosted today? */
    squaresOpen: boolean;
    propsOpen: boolean;
    playoffOpen: boolean;
    /** The season's playoffs have begun: closed for good, not "coming soon". */
    playoffsStarted?: boolean;
    /** Start a squares pool. Left out when this visitor cannot. */
    onHostSquares?: () => void;
    /** Open the pool-type chooser. Left out when this visitor cannot create. */
    onCreatePool?: () => void;
    onBrowse: () => void;
    /** Opens one example at once from outside (the promo strip uses it). */
    openFormat?: FormatId | null;
    onOpenFormatChange?: (id: FormatId | null) => void;
}

const ICONS: Record<FormatId, React.ReactNode> = {
    squares: (
        <>
            <path d="M3 3h30v30H3zM13 3v30M23 3v30M3 13h30M3 23h30" />
            <rect x="13" y="13" width="10" height="10" fill="#ff510e" />
        </>
    ),
    props: (
        <>
            <rect x="6" y="5" width="24" height="29" rx="3" />
            <rect x="12" y="2" width="12" height="6" rx="2" fill="#ff510e" />
            <path d="m10 16 2 2 4-5m3 3h7m-16 9 2 2 4-5m3 3h7" />
        </>
    ),
    playoff: (
        <>
            <path d="M9 7H2q0 12 11 12M27 7h7q0 12-11 12M18 23v7m-9 3h18M13 30h10" />
            <path fill="#ff510e" d="M9 3h18q0 20-9 20T9 3Z" />
        </>
    ),
};

const FORMATS: ReadonlyArray<{ id: FormatId; name: string; desc: string; link: string }> = [
    { id: 'squares', name: 'Super Bowl Squares', desc: 'Claim a square on a 10 × 10 grid. The last digit of each team’s score decides who wins.', link: 'Try the grid' },
    { id: 'props', name: 'Side Hustle Props', desc: 'Write your own game-day questions. Friends predict the answers and compete for the top spot.', link: 'See an example' },
    { id: 'playoff', name: 'Playoff Challenge', desc: 'Rank all 14 playoff teams. Each win earns points based on your rankings and the round.', link: 'Preview scoring' },
];

/* ---- Sample data. Fixed, local, never fetched. ---- */
const SAMPLE_SCORES: ReadonlyArray<readonly [number, number]> = [[7, 3], [14, 10], [17, 10], [24, 17], [27, 24]];
const AXIS_TOP = [7, 3, 0, 4, 9, 1, 2, 8, 5, 6];
const AXIS_SIDE = [1, 7, 4, 0, 9, 3, 6, 5, 8, 2];
const SAMPLE_ROUNDS: ReadonlyArray<readonly [string, number]> = [['Wild Card', 1], ['Divisional', 2], ['Conference', 4], ['Super Bowl', 8]];

const tagCls = 'rounded-sm px-2.5 py-[5px] font-display text-[11px] font-extrabold uppercase leading-none tracking-[0.08em]';
const sampleCls = 'font-display text-[11px] font-extrabold uppercase tracking-[0.12em] text-gold-600';
const hostBtn = 'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md bg-gold-500 px-5 font-body text-[15px] font-bold text-navy-900 transition-ui duration-150 hover:bg-gold-400';

const SquaresExample: React.FC = () => {
    const [step, setStep] = useState(0);
    const [away, home] = SAMPLE_SCORES[step % SAMPLE_SCORES.length];
    return (
        <>
            <p className="mb-4 font-body leading-relaxed text-muted">
                Match the last digit of the away score across the top and the home score down the side.
            </p>
            <div className="flex items-center justify-between gap-3">
                <p aria-live="polite" className="font-body font-bold num text-[color:var(--text)]">
                    <span className={sampleCls}>Sample score</span><br />
                    Away {away} · Home {home}
                </p>
                <button
                    type="button"
                    onClick={() => setStep((s) => s + 1)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border-[1.5px] border-[color:var(--text)] px-3 font-body text-sm font-bold text-[color:var(--text)] hover:bg-cream"
                >
                    Next score <ArrowRight size={15} aria-hidden="true" />
                </button>
            </div>
            <div aria-hidden="true" className="mx-auto my-4 grid w-full max-w-[340px] grid-cols-11 gap-[2px]">
                {Array.from({ length: 11 * 11 }, (_, n) => {
                    const i = Math.floor(n / 11) - 1;
                    const j = (n % 11) - 1;
                    const axis = i < 0 || j < 0;
                    const col = j >= 0 && AXIS_TOP[j] === away % 10;
                    const row = i >= 0 && AXIS_SIDE[i] === home % 10;
                    const lit = (col && row) || (axis && (col || row));
                    const guide = !lit && (col || row);
                    return (
                        <span
                            key={n}
                            className={cn(
                                'grid aspect-square place-items-center rounded-[3px] font-body text-[12px] font-bold num',
                                lit ? 'bg-gold-500 text-navy-900'
                                    : axis ? 'bg-navy-900 text-[#faf5e9] dark:bg-[#f6f0e2] dark:text-[#191915]'
                                        : guide ? 'bg-[#ffc7a5] dark:bg-[#6b2e10]'
                                            : 'bg-cream',
                            )}
                        >
                            {i < 0 ? (j < 0 ? '' : AXIS_TOP[j]) : j < 0 ? AXIS_SIDE[i] : col && row ? '★' : ''}
                        </span>
                    );
                })}
            </div>
            <p className="mb-5 font-body text-sm text-muted">
                The starred square wins for this score. In a real pool the digits are drawn at random after the grid fills.
            </p>
        </>
    );
};

const PropsExample: React.FC = () => {
    const [pick, setPick] = useState<'Home' | 'Away' | null>(null);
    return (
        <>
            <p className={cn(sampleCls, 'mb-1')}>Sample question</p>
            <p className="mb-4 font-body text-lg font-bold text-[color:var(--text)]">Which team will score first?</p>
            <div className="flex gap-3">
                {(['Home', 'Away'] as const).map((side) => (
                    <button
                        key={side}
                        type="button"
                        aria-pressed={pick === side}
                        onClick={() => setPick(side)}
                        className={cn(
                            'min-h-[48px] flex-1 rounded-md border-[1.5px] border-[color:var(--text)] font-body font-bold transition-ui duration-150',
                            pick === side ? 'bg-navy-900 text-[#faf5e9] dark:bg-[#f6f0e2] dark:text-[#191915]' : 'text-[color:var(--text)] hover:bg-cream',
                        )}
                    >
                        {side}
                    </button>
                ))}
            </div>
            <p aria-live="polite" className="my-5 font-body text-muted">
                {pick === null
                    ? 'Choose a prediction to see a sample result.'
                    : `You picked ${pick}. In this sample, Home scored first. ${pick === 'Home' ? 'You earned 1 point.' : 'No point this time.'}`}
            </p>
        </>
    );
};

const PlayoffExample: React.FC = () => (
    <>
        <p className="mb-4 font-body leading-relaxed text-muted">
            Put your strongest team at 14. A win earns the rank you gave the team, times the round.
        </p>
        <p className={cn(sampleCls, 'mb-2')}>Sample · a team you ranked 14</p>
        <dl className="mb-5 grid grid-cols-4 gap-2 text-center">
            {SAMPLE_ROUNDS.map(([round, mult]) => (
                <div key={round} className="rounded-md border border-line bg-cream px-1 py-2.5">
                    <dt className="font-display text-[10px] font-extrabold uppercase tracking-[0.06em] text-muted">{round}</dt>
                    <dd className="font-body text-lg font-bold num text-[color:var(--text)]">{14 * mult}</dd>
                    <dd className="font-body text-[11px] num text-faint">{mult}× a win</dd>
                </div>
            ))}
        </dl>
    </>
);

export const FormatExamples: React.FC<FormatExamplesProps> = ({
    squaresOpen, propsOpen, playoffOpen, playoffsStarted = false, onHostSquares, onCreatePool, onBrowse, openFormat, onOpenFormatChange,
}) => {
    const [localOpen, setLocalOpen] = useState<FormatId | null>(null);
    const controlled = openFormat !== undefined;
    const open = controlled ? openFormat : localOpen;
    const setOpen = (id: FormatId | null) => {
        if (!controlled) setLocalOpen(id);
        onOpenFormatChange?.(id);
    };

    const isOpenFor: Record<FormatId, boolean> = { squares: squaresOpen, props: propsOpen, playoff: playoffOpen };
    const isOver = (id: FormatId) => id === 'playoff' && playoffsStarted;
    const current = FORMATS.find((f) => f.id === open);

    return (
        <>
            <div className="grid gap-3 md:grid-cols-3 md:gap-5">
                {FORMATS.map((f) => (
                    <button
                        key={f.id}
                        type="button"
                        data-testid={`format-card-${f.id}`}
                        onClick={() => setOpen(f.id)}
                        className="group flex flex-col gap-3 rounded-2xl border border-line bg-card p-[22px] text-left transition-ui duration-200 hover:border-[color:var(--text)] fine:hover:-translate-y-[3px] md:p-[26px]"
                    >
                        <span className="mb-1 flex w-full items-center justify-between gap-3">
                            <svg aria-hidden="true" viewBox="0 0 36 36" className="size-11 text-[color:var(--text)]" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
                                {ICONS[f.id]}
                            </svg>
                            {!isOpenFor[f.id] ? (
                                <span className={cn(tagCls, 'bg-cream text-muted')}>{isOver(f.id) ? 'Closed' : 'Coming soon'}</span>
                            ) : f.id === 'squares' ? (
                                <span className={cn(tagCls, 'bg-[#ffe1cc] text-navy-900')}>Featured</span>
                            ) : null}
                        </span>
                        <span className="font-poster text-[28px] uppercase leading-[1.04] text-[color:var(--text)] lg:text-[34px]">{f.name}</span>
                        <span className="font-body leading-normal text-muted">{f.desc}</span>
                        <span className="mt-auto flex items-center gap-2 pt-2.5 font-body font-extrabold text-[color:var(--text)]">
                            {f.link} <ArrowRight size={19} aria-hidden="true" className="text-gold-600" />
                        </span>
                    </button>
                ))}
            </div>

            {current && (
                <OverlayRoot
                    id="landing-format-example"
                    label={`${current.name} example`}
                    onEscape={() => setOpen(null)}
                    onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-[#12120e]/85 p-3 animate-in fade-in duration-200"
                >
                    <div className="relative max-h-[92vh] w-full max-w-[490px] overflow-y-auto rounded-2xl bg-page p-6 text-[color:var(--text)] sm:p-[30px]">
                        <button
                            type="button"
                            onClick={() => setOpen(null)}
                            aria-label="Close"
                            className="absolute right-3 top-3 grid size-10 place-items-center rounded-md text-muted hover:bg-cream hover:text-[color:var(--text)]"
                        >
                            <X size={22} aria-hidden="true" />
                        </button>
                        <h2 className="mb-3.5 mt-3 pr-10 font-poster text-[34px] uppercase leading-none sm:text-[37px]">{current.name}</h2>

                        {current.id === 'squares' && <SquaresExample />}
                        {current.id === 'props' && <PropsExample />}
                        {current.id === 'playoff' && <PlayoffExample />}

                        {!isOpenFor[current.id] ? (
                            <>
                                <p className="mb-4 font-body font-bold text-[color:var(--text)]">
                                    {isOver(current.id)
                                        ? 'The playoffs have started. New pools are closed for this season.'
                                        : `${current.name} is coming soon. It is not open for new pools yet.`}
                                </p>
                                <button type="button" onClick={() => { setOpen(null); onBrowse(); }} className={hostBtn}>
                                    Browse public pools <ArrowRight size={18} aria-hidden="true" />
                                </button>
                            </>
                        ) : current.id === 'squares' && onHostSquares ? (
                            <button type="button" onClick={() => { setOpen(null); onHostSquares(); }} className={hostBtn}>
                                Host a Squares pool <ArrowRight size={18} aria-hidden="true" />
                            </button>
                        ) : onCreatePool ? (
                            <button type="button" onClick={() => { setOpen(null); onCreatePool(); }} className={hostBtn}>
                                Create a pool <ArrowRight size={18} aria-hidden="true" />
                            </button>
                        ) : null}
                    </div>
                </OverlayRoot>
            )}
        </>
    );
};
