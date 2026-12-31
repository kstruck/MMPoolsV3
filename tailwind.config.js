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
        // --- Melee Kit palette (2026-12 redesign) ---------------------------------
        // `accent` is the brand orange. 500 is the fill (always with an INK label,
        // never white: white on #ff510e is 3.2:1). 600/700 are the darker oranges
        // for small text on cream (4.7:1 and 6.1:1 on #faf5e9). 400/300 are for
        // text and rules on ink / charcoal surfaces.
        accent: { 700: '#a33a04', 600: '#c24208', 500: '#ff510e', 400: '#ff783e', 300: '#ffa27a', 100: '#ffe1cc' },
        // `ink` is the warm charcoal scale: dark bands, dark-mode surfaces, labels.
        ink: { 950: '#0f0f0c', 900: '#191915', 800: '#23231e', 700: '#33332c', 600: '#4a4a41', DEFAULT: '#191915' },
        // LEGACY ALIASES. The v3 design named its palette `navy` (dark chrome) and
        // `gold` (accent); ~3,700 class names across src/ still use those names.
        // They now resolve to the Melee Kit values above so the whole app moves
        // together. New code uses `ink-*` and `accent-*`.
        navy: { 950: '#0f0f0c', 900: '#191915', 800: '#23231e', 700: '#33332c', 600: '#4a4a41' },
        gold: { 700: '#a33a04', 600: '#c24208', 500: '#ff510e', 400: '#ff783e', 300: '#ffa27a' },
        // The creation wizards and the admin Operations panel were written against
        // Tailwind's stock `slate` (cool grey) and `indigo` (their action colour).
        // Same lightness steps, Melee Kit hues: slate is the warm charcoal scale,
        // indigo is the accent. An indigo FILL takes an ink label, like `accent`.
        slate: { 50: '#faf5e9', 100: '#f1ecdf', 200: '#d6d1c2', 300: '#bbb6a7', 400: '#979385', 500: '#6d6b62', 600: '#4a4a41', 700: '#33332c', 800: '#23231e', 900: '#191915', 950: '#0f0f0c' },
        indigo: { 200: '#ffc7a5', 300: '#ffa27a', 400: '#ff783e', 500: '#ff692f', 600: '#ff510e', 700: '#c24208' },
        // Red stays red: errors, destructive actions and the LIVE marker only.
        // Primary actions are `accent` now, not `brandred`.
        brandred: { 700: '#9E241F', 600: '#C4342E', 500: '#DA463F' },
        cream: 'var(--cream)',
        // Themed surfaces driven by CSS vars (see index.css / tokens)
        page: 'var(--page)',
        surface: 'var(--surface)',
        card: 'var(--card)',
        line: 'var(--line)',
        muted: 'var(--text-muted)',
        faint: 'var(--faint)',
      },
      fontFamily: {
        // Anton is the poster face: page titles and campaign headlines only.
        poster: ['Anton', 'Impact', "'Arial Narrow Bold'", "'Arial Narrow'", 'sans-serif'],
        // `display` is the LABEL face (short uppercase labels, buttons, table
        // heads). It was Saira Condensed; it is DM Sans now, so dense results,
        // tables and forms stay in one readable family.
        display: ["'DM Sans'", 'system-ui', '-apple-system', "'Segoe UI'", 'Arial', 'sans-serif'],
        body: ["'DM Sans'", 'system-ui', '-apple-system', "'Segoe UI'", 'Arial', 'sans-serif'],
      },
      // Modest corners (the kit uses 4px tags, 7px buttons, 13px cards).
      borderRadius: { sm: '4px', md: '7px', lg: '9px', xl: '11px', '2xl': '13px', '3xl': '16px' },
      // Flat, warm and quiet: panels are separated by a fine rule, not a glow.
      // `red-cta` keeps its name for the call sites; it is no longer a glow.
      boxShadow: {
        card: '0 1px 0 rgba(25,25,21,0.03)',
        'card-hover': '0 10px 24px rgba(25,25,21,0.10)',
        'red-cta': '0 1px 0 rgba(25,25,21,0.06)',
        panel: '0 14px 36px rgba(25,25,21,0.12)',
      },
      // `gold-foil` was a metallic gradient. The kit has no decorative
      // gradients, so it is a flat accent fill now (ink label on top).
      backgroundImage: {
        'gold-foil': 'linear-gradient(#ff510e, #ff510e)',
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
        // Pick save bar: runs for as long as the save does.
        'save-sweep': 'save-sweep 1.4s ease-in-out infinite',
        // The save is confirmed: three pulses, then still.
        'confirm-pulse': 'confirm-pulse 0.9s ease-out 3',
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
        'save-sweep': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(300%)' },
        },
        'confirm-pulse': {
          '0%': { boxShadow: '0 0 0 0 rgba(5, 150, 105, 0.6)' },
          '100%': { boxShadow: '0 0 0 14px rgba(5, 150, 105, 0)' },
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
