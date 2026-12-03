import React from 'react';
import { ArrowRight } from 'lucide-react';
import { SUPER_BOWL_MS, SUPER_BOWL_TITLE, milestoneLabel } from '../../config/season';

/**
 * Homepage hero visual (Kevin, 2026-12-02): Gameday Squares beside the Playoff
 * Challenge, replacing the Pick'em / Survivor / Margin dashboard image.
 *
 * Drawn in markup so the words are real text. The boards are EXAMPLES and say
 * so: no real players, teams or scores. The Playoff Challenge is still locked
 * on "Choose Your Game", so its half says "coming soon" and has no button.
 */
const COLS = [7, 3, 0, 4, 9, 1];
const ROWS = [1, 7, 4, 0, 6];
const TAKEN = new Set([1, 4, 8, 9, 13, 16, 18, 22, 25, 29]);
const WINNER = 8;

const RANKS: ReadonlyArray<readonly [number, string]> = [
    [14, 'Your Super Bowl champion'],
    [13, 'Your runner-up'],
    [12, 'Your dark horse'],
    [11, 'Your upset special'],
];
const ROUNDS: ReadonlyArray<readonly [string, string]> = [
    ['Wild Card', '1x'], ['Divisional', '2x'], ['Conference', '4x'], ['Super Bowl', '8x'],
];

const panel = 'rounded-2xl bg-navy-900 border border-[rgba(230,206,150,0.16)] p-6 md:p-8 text-left shadow-panel flex flex-col';
const eyebrow = 'font-display font-bold uppercase text-xs tracking-[0.16em]';
const title = 'font-display font-extrabold uppercase text-white text-3xl leading-[0.95] mt-2';
const copy = 'font-body text-[#9FB0CC] mt-3 mb-6';

export const HeroGameShowcase: React.FC<{ onHostSquares?: () => void }> = ({ onHostSquares }) => (
    <div>
        <div className="grid md:grid-cols-2 gap-5">
            <article className={panel}>
                <p className={`${eyebrow} text-brandred-500`}>Gameday Squares</p>
                <h2 className={title}>One square can win the night</h2>
                <p className={copy}>Grab a square. The numbers are drawn. Then every score change has the whole room checking the grid. No football knowledge needed.</p>

                <div aria-hidden="true" className="grid grid-cols-7 gap-1 mb-3 mt-auto">
                    <span />
                    {COLS.map((d) => <span key={`c${d}`} className="h-8 flex items-center justify-center font-display font-bold text-gold-400 num">{d}</span>)}
                    {ROWS.map((d, r) => (
                        <React.Fragment key={`r${d}`}>
                            <span className="h-8 flex items-center justify-center font-display font-bold text-brandred-500 num">{d}</span>
                            {COLS.map((_, c) => {
                                const i = r * COLS.length + c;
                                const look = i === WINNER
                                    ? 'bg-gold-500 shadow-[0_0_16px_rgba(230,206,150,0.75)] motion-safe:animate-live-pulse'
                                    : TAKEN.has(i) ? 'bg-navy-600/60 border border-white/10' : 'bg-white/[0.05] border border-white/10';
                                return <span key={c} className={`h-8 rounded-[5px] ${look}`} />;
                            })}
                        </React.Fragment>
                    ))}
                </div>
                <p className="font-body text-xs text-[#9FB0CC] mb-5">Example board. The lit square is a winner.</p>

                {onHostSquares && (
                    <button
                        type="button"
                        onClick={onHostSquares}
                        className="inline-flex items-center gap-2 self-start font-display font-bold uppercase tracking-[0.05em] text-gold-400 hover:text-gold-300"
                    >
                        Start your grid <ArrowRight size={16} aria-hidden="true" />
                    </button>
                )}
            </article>

            <article className={panel}>
                <p className={`${eyebrow} text-gold-400`}>Playoff Challenge · coming soon</p>
                <h2 className={title}>Rank 14 teams. Ride them to February.</h2>
                <p className={copy}>Put your most points on the team you trust. Every win pays its rank, and each round pays bigger than the last.</p>

                <ol aria-label="Example ranking" className="space-y-2 mb-3 mt-auto">
                    {RANKS.map(([points, label]) => (
                        <li key={points} className="flex items-center gap-3 rounded-lg bg-white/[0.05] border border-white/10 px-3 py-2">
                            <span className="w-8 font-display font-extrabold text-xl text-gold-400 num">{points}</span>
                            <span className="font-body text-sm text-white">{label}</span>
                        </li>
                    ))}
                </ol>
                <p className="font-body text-xs text-[#9FB0CC] mb-5">Example ranking, top 4 of 14.</p>

                <dl className="grid grid-cols-4 gap-2 text-center">
                    {ROUNDS.map(([round, mult]) => (
                        <div key={round} className="rounded-lg bg-gold-500/10 py-2">
                            <dt className="font-display font-bold uppercase text-[10px] tracking-[0.06em] text-[#9FB0CC]">{round}</dt>
                            <dd className="font-display font-extrabold text-xl text-gold-400 num">{mult}</dd>
                        </div>
                    ))}
                </dl>
            </article>
        </div>

        <p className="mt-6 inline-block rounded-full bg-navy-900 border border-[rgba(230,206,150,0.16)] px-6 py-3 font-display font-bold uppercase tracking-[0.08em] text-sm text-white">
            {SUPER_BOWL_TITLE} · <span className="text-gold-400 num">{milestoneLabel(SUPER_BOWL_MS)}</span>
        </p>
    </div>
);
