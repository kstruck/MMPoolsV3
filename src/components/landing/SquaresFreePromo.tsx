import React from 'react';
import { ArrowRight } from 'lucide-react';

/**
 * Homepage call-to-action: squares pools are FREE to host through 2027-01-31
 * (Kevin, 2026-11-19; extended on 2026-12-02 and again on 2026-12-22).
 *
 * Shown only while `SQUARES_FREE_PROMO` (src/config/season.ts) is on — that
 * flag documents why it must go off when squares prices return. The caller
 * (LandingPage) also checks the live price and the squares switch.
 *
 * Melee Kit redesign (2026-12). Kevin, 2026-12-13: "add a CTA that mentions
 * the Free Squares" with the old holiday card as the guide, in the new look.
 * So it keeps the old card's parts — the mini board, the kicker, "Squares
 * pools are free", the $0 line and the FREE stamp — as one flat ink band under
 * the hero: cream text, orange accent, no snow, frost, glow or motion.
 */

/** Decorative 4x4 corner of a squares board; one square is "yours". */
const AXIS_TOP = [7, 3, 0, 4] as const;
const AXIS_SIDE = [1, 7, 4, 0] as const;
const MiniBoard: React.FC = () => (
    <div
        aria-hidden="true"
        data-testid="promo-mini-board"
        className="grid shrink-0 grid-cols-5 gap-1 font-body text-[13px] font-extrabold tabular-nums max-[640px]:hidden"
    >
        <span />
        {AXIS_TOP.map((n, i) => (
            <span key={`t${i}`} className="flex size-8 items-center justify-center text-[#ff783e]">{n}</span>
        ))}
        {AXIS_SIDE.map((n, row) => (
            <React.Fragment key={`r${row}`}>
                <span className="flex size-8 items-center justify-center text-[#c9c4b5]">{n}</span>
                {AXIS_TOP.map((_, col) => (
                    <span
                        key={col}
                        className={
                            'size-8 rounded-[5px] border ' +
                            (row === 1 && col === 0 ? 'border-[#ff510e] bg-[#ff510e]' : 'border-[#4a4a41] bg-[#23231e]')
                        }
                    />
                ))}
            </React.Fragment>
        ))}
    </div>
);

export const SquaresFreePromo: React.FC<{
    /** Starts a squares pool. Left out when the visitor cannot create one. */
    onStart?: () => void;
}> = ({ onStart }) => (
    <section
        aria-labelledby="squares-free-promo-title"
        data-testid="squares-free-promo"
        className="border-y border-transparent bg-[#191915] text-[#faf5e9] dark:border-line"
    >
        <div className="relative mx-auto flex w-[min(88%,1340px)] flex-col gap-6 py-8 max-[380px]:w-[92%] min-[641px]:flex-row min-[641px]:items-center min-[641px]:gap-9 min-[801px]:py-10">
            <MiniBoard />

            <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-2 font-body text-[11px] font-extrabold uppercase tracking-[1.6px] text-[#ff783e] min-[801px]:text-xs">
                    <span
                        data-testid="promo-free-tag"
                        className="-rotate-3 rounded-[5px] bg-[#ff510e] px-2.5 py-1 text-[13px] tracking-[1.2px] text-[#191915]"
                    >
                        Free
                    </span>
                    <span>Squares special · free through Jan 31</span>
                </p>
                <h2
                    id="squares-free-promo-title"
                    className="mt-3 font-poster uppercase leading-none tracking-[-0.02em] text-[clamp(34px,4.4vw,58px)] text-[#faf5e9]"
                >
                    Squares pools are <span className="text-[#ff510e]">free</span>
                </h2>
                <p className="mt-3 max-w-[620px] font-body text-base leading-[1.5] text-[#c9c4b5] min-[801px]:text-lg">
                    Host a 100-square football grid for your family, office or league.{' '}
                    <strong className="font-bold text-[#faf5e9]">$0 to host, any number of players, through New Year&rsquo;s Eve.</strong>
                </p>
            </div>

            {onStart && (
                <button
                    type="button"
                    onClick={onStart}
                    data-testid="hero-host-squares"
                    className="inline-flex min-h-[54px] shrink-0 items-center justify-center gap-3 self-start rounded-md bg-[#ff510e] px-6 font-body font-extrabold text-[#191915] transition-ui duration-150 hover:bg-[#ff783e] fine:hover:-translate-y-0.5 min-[641px]:self-center"
                >
                    Host a free Squares pool <ArrowRight size={19} aria-hidden="true" />
                </button>
            )}
        </div>
    </section>
);
