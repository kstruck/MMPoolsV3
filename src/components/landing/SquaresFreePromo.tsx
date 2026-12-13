import React from 'react';

/**
 * Homepage promo strip: squares pools are FREE to host through the end of the
 * year (Kevin, 2026-11-19; extended to 2026-12-31 on 2026-12-02).
 *
 * Shown only while `SQUARES_FREE_PROMO` (src/config/season.ts) is on — that
 * flag documents why it must go off when squares prices return. The caller
 * (LandingPage) also checks the live price and the squares switch.
 *
 * Melee Kit redesign (2026-12): one slim ink line under the hero, as in the
 * approved reference. The framed holiday card (snow, frost, glow) is gone.
 */
export const SquaresFreePromo: React.FC<{
    /** Starts a squares pool. Left out when the visitor cannot create one. */
    onStart?: () => void;
}> = ({ onStart }) => (
    <section
        aria-label="Squares pools are free"
        data-testid="squares-free-promo"
        className="flex min-h-[54px] flex-wrap items-center justify-center gap-2 bg-navy-900 px-[5%] py-3 text-center font-body text-[11px] font-extrabold uppercase tracking-[0.5px] text-[#faf5e9] min-[801px]:gap-3.5 min-[801px]:text-xs min-[801px]:tracking-[1.2px]"
    >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-[21px] shrink-0 text-gold-400 max-[380px]:hidden">
            <path d="m14 1-12 13h8L8 23l14-14h-9Z" />
        </svg>
        <span>Host a Squares pool free through Dec 31</span>
        {onStart && (
            <button
                type="button"
                onClick={onStart}
                data-testid="hero-host-squares"
                className="whitespace-nowrap border-b border-current font-extrabold uppercase text-gold-400 hover:text-gold-300"
            >
                Start now ↗
            </button>
        )}
    </section>
);
