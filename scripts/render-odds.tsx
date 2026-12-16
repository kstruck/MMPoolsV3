import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { Footer } from '../src/components/Footer';
import { Logo } from '../src/components/Logo';
import { SuperBowlOddsArticle } from '../src/components/articles/SuperBowlOddsArticle';

export const oddsPath = '/odds/super-bowl-squares';

// createRoot replaces this tree when the interactive app starts. Plain links
// and native disclosures keep the full page usable without the app bundle.
export function renderOddsPage(template: string) {
    const root = '<div id="root"></div>';
    const fallback = /<noscript>[\s\S]*?<\/noscript>/i;
    if (!template.includes(root) || !fallback.test(template)) {
        throw new Error('Expected the SPA root and generic noscript fallback');
    }
    const body = renderToStaticMarkup(
        <StaticRouter location={oddsPath}>
            <header className="bg-navy-900 text-white">
                <nav className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap gap-5 items-center" aria-label="Main">
                    <a href="/" aria-label="March Melee Pools home"><Logo /></a>
                    <a href="/gameday-squares/how-to-play/">How to play</a>
                    <a href="/printable-football-squares/">Print a grid</a>
                    <a href="/football-squares-payout-calculator/">Estimate payouts</a>
                </nav>
            </header>
            <SuperBowlOddsArticle staticView />
            <Footer />
        </StaticRouter>,
    );
    return template.replace(fallback, '').replace(root, () => '<div id="root">' + body + '</div>');
}
