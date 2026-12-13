import React from 'react';

interface LogoProps {
  className?: string;
  /** Tailwind height class applied to the logo mark */
  height?: string;
  /** Render the live-text wordmark next to the mark */
  withWordmark?: boolean;
}

/* THE ONE PLACE THE PLATFORM MARK IS RENDERED (Melee Kit redesign, 2026-12).

   To change the logo, replace public/brand/captain.svg (and the PNG exports
   beside it, which index.html and the web manifest point at). Nothing else
   names the mark: every header, footer, auth screen and loading screen goes
   through this component.

   The mark is "Captain": orange outline and star, ink field, two cream M's.
   Its colours are baked into the file on purpose, so it reads the same on the
   cream canvas, on charcoal dark mode and on the ink footer. Do not recolour
   it with CSS filters or `currentColor`.

   The wordmark stays REAL TEXT, in the poster face, and takes its colour from
   the surrounding text colour: ink on cream, cream on ink. It is one phrase,
   "March Melee Pools", so a screen reader reads the name once.

   With the wordmark, the image is decorative (empty alt): the text beside it
   already names the brand. Alone, in a compact placement, the image carries
   the name itself.

   Renders a SPAN, not an <a>: the call sites (Header, Footer) wrap it in their
   own link, and nested anchors are invalid HTML. */
export const LOGO_MARK_SRC = '/brand/captain.svg';

export const Logo: React.FC<LogoProps> = ({ className = "", height = "h-10", withWordmark = true }) => (
  <span className={`flex items-center gap-2.5 ${className}`}>
    <img
      src={LOGO_MARK_SRC}
      alt={withWordmark ? '' : 'March Melee Pools'}
      width={64}
      height={64}
      decoding="async"
      className={`${height} w-auto shrink-0`}
    />
    {withWordmark && (
      <span className="font-poster whitespace-nowrap text-[19px] leading-none sm:text-[23px]">March Melee Pools</span>
    )}
  </span>
);
