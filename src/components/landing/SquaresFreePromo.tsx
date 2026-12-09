import React from 'react';
import { Snowflake } from 'lucide-react';

/**
 * Homepage promo: squares pools are FREE to host through the end of the year
 * (Kevin, 2026-11-19; extended past Thanksgiving to 2026-12-31 on 2026-12-02).
 * It took the countdown's place at the top of the hero.
 *
 * Shown only while `SQUARES_FREE_PROMO` (src/config/season.ts) is on — that
 * flag documents why it must go off when squares prices return.
 *
 * Dressing: the Thanksgiving card became a holiday card on 2026-12-02 — an
 * ice-and-gold frame, frost in the corners, snow caps on the top edge, and a
 * slow snowfall over the card. Every piece is `aria-hidden`: the words carry
 * the offer, the weather is decoration.
 *
 * Motion: the FREE tag sweeps a light across itself a few times and stops
 * (`animate-sheen` is finite). The snow falls slowly and keeps falling; it is
 * dim and small so it reads as weather, not a notification. Both are
 * `motion-safe:` only, so anyone who asked for reduced motion gets a still
 * card with the snow parked where it rendered.
 */

// A 4x4 corner of a squares board. Gold digits on the edges, one "winning"
// square lit — decoration only, so it is hidden from screen readers.
const DIGITS_TOP = ['7', '3', '0', '4'];
const DIGITS_SIDE = ['1', '7', '4', '0'];
const WIN = { row: 1, col: 0 };

const MiniBoard: React.FC = () => (
    <div aria-hidden="true" className="grid grid-cols-5 gap-1 w-[132px] sm:w-[148px] shrink-0">
        <span />
        {DIGITS_TOP.map((d, i) => (
            <span key={`t${i}`} className="h-6 flex items-center justify-center font-display font-bold text-sm text-gold-400 num">{d}</span>
        ))}
        {DIGITS_SIDE.map((d, r) => (
            <React.Fragment key={`r${r}`}>
                <span className="h-6 flex items-center justify-center font-display font-bold text-sm text-brandred-500 num">{d}</span>
                {DIGITS_TOP.map((_, c) => {
                    const win = r === WIN.row && c === WIN.col;
                    return (
                        <span
                            key={`c${r}-${c}`}
                            className={
                                win
                                    ? 'h-6 rounded-[4px] bg-gold-500 shadow-[0_0_14px_rgba(230,206,150,0.75)] motion-safe:animate-live-pulse'
                                    : 'h-6 rounded-[4px] bg-white/[0.07] border border-white/10'
                            }
                        />
                    );
                })}
            </React.Fragment>
        ))}
    </div>
);

/** The FREE tag: a tilted gold stamp with a light sweep. */
export const FreeTag: React.FC<{ className?: string }> = ({ className = '' }) => (
    <span
        className={`relative inline-flex items-center overflow-hidden rounded-md bg-gold-400 text-navy-950 font-display font-extrabold uppercase tracking-[0.12em] leading-none px-2 py-1 text-xs ${className}`}
    >
        Free
        <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent -translate-x-[120%] motion-safe:animate-sheen"
        />
    </span>
);

// Snowflakes: fixed positions and timings (not random) so a render is the
// same every time — tests and visual diffs stay stable. Each is [left %,
// size px, fall seconds, delay seconds, opacity]. Durations and delays are
// staggered so the flakes never line up into a curtain.
const FLAKES: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [3, 6, 11, 0, 0.95], [9, 4, 14, 3, 0.7], [16, 5, 12, 6, 0.85], [22, 7, 10, 1, 0.8],
    [29, 4, 15, 8, 0.6], [36, 6, 12, 4, 0.95], [43, 5, 13, 9, 0.7], [50, 4, 16, 2, 0.6],
    [57, 7, 11, 7, 0.85], [64, 5, 14, 0, 0.8], [71, 4, 12, 5, 0.7], [78, 6, 13, 10, 0.95],
    [85, 5, 15, 3, 0.6], [92, 7, 11, 8, 0.85], [97, 4, 14, 6, 0.7],
];

/** Slow snowfall across the card. Decoration only; still under reduced motion. */
export const Snowfall: React.FC = () => (
    <div aria-hidden="true" data-testid="promo-snowfall" className="pointer-events-none absolute inset-0 overflow-hidden">
        {FLAKES.map(([left, size, fall, delay, opacity], i) => (
            <span
                key={i}
                className="absolute -top-3 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)] motion-safe:animate-snow"
                style={{
                    left: `${left}%`,
                    width: size,
                    height: size,
                    // `opacity` is what a still (reduced-motion) flake shows;
                    // `--flake-opacity` is what the `snowfall` keyframes fade
                    // up to, because an animated opacity overrides the inline one.
                    opacity,
                    ['--flake-opacity' as string]: opacity,
                    animationDuration: `${fall}s`,
                    animationDelay: `${delay}s`,
                } as React.CSSProperties}
            />
        ))}
    </div>
);

/**
 * Snow caps: soft white drifts resting on the top edge of the frame, with a
 * faint ice-blue underside and shadow. Drawn as an SVG so they can hang
 * OUTSIDE the rounded frame (the card itself clips its contents). The SVG
 * sits mostly above the frame; only its bottom few pixels overlap the gold
 * line, so the drifts read as snow ON the card, not a bar across it.
 */
const SnowCaps: React.FC = () => (
    <svg
        aria-hidden="true"
        data-testid="promo-snow-caps"
        className="pointer-events-none absolute -top-[11px] left-4 w-[calc(100%-2rem)] h-4 drop-shadow-[0_2px_3px_rgba(140,185,235,0.45)]"
        viewBox="0 0 600 16"
        preserveAspectRatio="none"
        fill="none"
    >
        <defs>
            <linearGradient id="promo-snow-cap" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#FFFFFF" />
                <stop offset="0.7" stopColor="#F2F8FF" />
                <stop offset="1" stopColor="#CFE4FA" />
            </linearGradient>
        </defs>
        {/* Left drift: one tall mound, a dip, a smaller mound */}
        <path
            d="M0 16 L0 12 C 10 10, 18 3, 34 2 C 50 1, 60 7, 72 9 C 84 11, 92 5, 108 4 C 124 3, 134 9, 146 12 C 152 13, 156 14, 160 16 Z"
            fill="url(#promo-snow-cap)"
        />
        {/* Middle drift: low and wide */}
        <path
            d="M210 16 C 216 13, 226 8, 246 7 C 262 6, 274 10, 290 9 C 306 8, 318 4, 338 5 C 356 6, 368 11, 384 13 C 390 14, 394 15, 398 16 Z"
            fill="url(#promo-snow-cap)"
            opacity="0.92"
        />
        {/* Right drift: builds into the corner */}
        <path
            d="M444 16 C 450 13, 458 9, 474 8 C 490 7, 500 12, 512 11 C 526 10, 536 3, 554 2 C 572 1, 584 6, 594 9 C 598 10, 600 11, 600 12 L600 16 Z"
            fill="url(#promo-snow-cap)"
        />
    </svg>
);

export const SquaresFreePromo: React.FC = () => (
    <section
        aria-labelledby="squares-free-promo-title"
        data-testid="squares-free-promo"
        className="relative w-full max-w-3xl mx-auto rounded-2xl p-[2px] bg-gradient-to-r from-[#CFE8FF] via-gold-300 to-[#CFE8FF] shadow-[0_0_44px_rgba(190,222,255,0.28),0_0_24px_rgba(230,206,150,0.22)]"
    >
        <div className="relative rounded-[14px] bg-navy-900 px-5 py-5 sm:px-8 sm:py-6 flex flex-col sm:flex-row items-center gap-5 sm:gap-8 text-center sm:text-left overflow-hidden shadow-[inset_0_0_48px_rgba(205,230,255,0.10)]">
            {/* Frost: an icy glow in each corner, heaviest top-left and bottom-right */}
            <div aria-hidden="true" className="absolute -top-14 -left-14 w-52 h-52 rounded-full blur-[40px] bg-[#DCEEFF]/25" />
            <div aria-hidden="true" className="absolute -bottom-16 -right-14 w-56 h-56 rounded-full blur-[44px] bg-[#DCEEFF]/20" />
            <div aria-hidden="true" className="absolute -top-16 -right-16 w-48 h-48 rounded-full blur-[70px] bg-gold-500/20" />
            <div aria-hidden="true" className="absolute -bottom-14 -left-10 w-40 h-40 rounded-full blur-[50px] bg-[#DCEEFF]/10" />
            {/* Frost rim: a thin icy haze hugging the inside edge */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[14px] bg-[radial-gradient(ellipse_at_top_left,rgba(255,255,255,0.14),transparent_45%),radial-gradient(ellipse_at_bottom_right,rgba(214,235,255,0.12),transparent_45%)]" />

            <Snowfall />

            {/* The stamp, tilted off the corner */}
            <span className="absolute top-3 right-3 sm:top-4 sm:right-4 -rotate-[8deg]">
                <FreeTag className="text-sm sm:text-base px-3 py-1.5 shadow-[0_4px_18px_rgba(230,206,150,0.45)]" />
            </span>

            <MiniBoard />

            <div className="relative min-w-0">
                <p className="inline-flex items-center gap-1.5 font-display font-bold uppercase text-xs tracking-[0.16em] text-[#CFE8FF] mb-2">
                    <Snowflake size={14} aria-hidden="true" className="text-white" /> Holiday special · free through Dec 31
                </p>
                <h2
                    id="squares-free-promo-title"
                    className="font-display font-extrabold uppercase text-white text-3xl sm:text-4xl leading-[0.95] tracking-tight sm:pr-16"
                >
                    Squares pools are <span className="text-gold-400">free</span>
                </h2>
                <p className="mt-2 font-body text-[#C9D4E6] text-base sm:text-lg leading-snug">
                    Host a 100-square football grid for your family, office or league. <strong className="text-white">$0 to host, any number of players, through New Year&rsquo;s Eve.</strong>
                </p>
            </div>
        </div>

        <SnowCaps />
    </section>
);
