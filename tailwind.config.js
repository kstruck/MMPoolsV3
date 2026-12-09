import tailwindcssAnimate from 'tailwindcss-animate';

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#0B1526', 900: '#0E1C34', 800: '#142A4C', 700: '#1A3B62', 600: '#24507F' },
        gold: { 700: '#8C6D33', 600: '#B78F4A', 500: '#C9A867', 400: '#D9BC80', 300: '#E6CE96' },
        brandred: { 700: '#9E241F', 600: '#C4342E', 500: '#DA463F' },
        cream: '#F7F4EE',
        ink: '#131B2B',
        // Themed surfaces driven by CSS vars (see index.css / tokens)
        page: 'var(--page)',
        surface: 'var(--surface)',
        card: 'var(--card)',
        line: 'var(--line)',
        muted: 'var(--text-muted)',
        faint: 'var(--faint)',
      },
      fontFamily: {
        display: ["'Saira Condensed'", 'system-ui', 'sans-serif'],
        body: ["'Barlow'", 'system-ui', 'sans-serif'],
      },
      borderRadius: { sm: '6px', md: '10px', lg: '12px', xl: '16px', '2xl': '18px', '3xl': '24px' },
      boxShadow: {
        card: '0 2px 4px rgba(19,27,43,0.04)',
        'card-hover': '0 14px 34px rgba(19,27,43,0.14)',
        'red-cta': '0 10px 26px rgba(196,52,46,0.40)',
        panel: '0 18px 46px rgba(19,27,43,0.10)',
      },
      backgroundImage: {
        'gold-foil': 'linear-gradient(180deg, #EBD49B 0%, #C9A867 45%, #A98038 100%)',
      },
      animation: {
        'ticker-slow': 'ticker 60s linear infinite',
        ticker: 'ticker 32s linear infinite',
        'live-pulse': 'live-pulse 1.5s ease-in-out infinite',
        // Finite attention-getters. An infinite bounce on a board people stare
        // at for hours is noise, not signal.
        'bounce-3': 'bounce 1s ease-in-out 3',
        'spin-slow': 'spin 3s linear infinite',
        // The FREE tag's light sweep: a few passes, then still (finite, like bounce-3).
        sheen: 'sheen 2.4s ease-in-out 1s 4',
        // Holiday promo snowfall: slow, dim, and `motion-safe:` only. Per-flake
        // duration/delay come from inline style so the flakes stay staggered.
        snow: 'snowfall 12s linear infinite',
      },
      // Bounded replacement for `transition-all`: everything a hover/press/
      // state change legitimately animates, nothing that triggers layout.
      transitionProperty: {
        ui: [
          'color', 'background-color', 'border-color', 'text-decoration-color',
          'fill', 'stroke', 'opacity', 'box-shadow', 'transform', 'filter', 'backdrop-filter',
        ].join(', '),
        // The two sanctioned layout transitions, named so they can be found and
        // so reduced-motion CSS can target them: a max-height collapser, and the
        // stacked split bar whose side-by-side segments cannot use scaleX.
        collapse: 'max-height, margin-bottom, opacity',
        width: 'width',
      },
      // Built-in CSS easings are too weak for entrances. Strong ease-out for
      // anything entering/exiting; drawer curve for slide-in panels.
      transitionDuration: {
        250: '250ms',
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.23, 1, 0.32, 1)',
        drawer: 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
      keyframes: {
        ticker: {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-100%)' },
        },
        'live-pulse': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.35' },
        },
        sheen: {
          '0%': { transform: 'translateX(-120%) skewX(-20deg)' },
          '60%, 100%': { transform: 'translateX(220%) skewX(-20deg)' },
        },
        // Falls the height of the card with a gentle side-to-side drift; fades
        // in at the top edge and out before the bottom so no flake pops.
        snowfall: {
          '0%': { transform: 'translate3d(0, 0, 0)', opacity: '0' },
          '10%': { opacity: 'var(--flake-opacity, 0.8)' },
          '50%': { transform: 'translate3d(10px, 210px, 0)' },
          '90%': { opacity: 'var(--flake-opacity, 0.8)' },
          // 420px covers the stacked (mobile) card; on desktop the card's
          // overflow clip takes the flake off the bottom edge first.
          '100%': { transform: 'translate3d(-6px, 420px, 0)', opacity: '0' },
        },
      }
    },
  },
  plugins: [
    // Provides animate-in / fade-in / zoom-in-* / slide-in-from-* used across
    // src/components. Without it those classes were silent no-ops.
    tailwindcssAnimate,
    // `fine:` — hover motion only where hover is real (mouse, not touch) and
    // the user has not asked for reduced motion. Touch fires false :hover on
    // tap; a card that lifts and sticks lifted on a phone is a bug.
    function ({ addVariant }) {
      addVariant('fine', '@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    },
  ],
}
