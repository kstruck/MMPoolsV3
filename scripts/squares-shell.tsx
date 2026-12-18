import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { Footer } from '../src/components/Footer';

// Build separately so adding navigation to these documents cannot change
// the SPA's chunk graph. Reuse the exact CSS already linked by the app.
export async function renderSquaresShell(dist: string, template: string) {
    const css = template.match(/<link[^>]+href="(\/assets\/index-[^"]+\.css)"/)?.[1];
    if (!css) throw new Error('Missing built site stylesheet');
    const result = await build({
        configFile: false,
        publicDir: false,
        resolve: { alias: { '@shared': resolve(dist, '../shared') } },
        plugins: [react()],
        build: {
            emptyOutDir: false,
            assetsDir: 'assets/squares',
            outDir: dist,
            target: 'es2020',
            rollupOptions: { input: resolve(dist, '../scripts/squares-header.tsx') },
        },
    });
    if (!('output' in result)) throw new Error('Unexpected header build output');
    const entry = result.output.find(chunk => chunk.type === 'chunk' && chunk.isEntry);
    if (!entry) throw new Error('Missing built header');
    const previews = [
        '/nfl-survivor/preview/',
        '/nfl-pickem/preview/',
        '/football-confidence-pools/preview/',
        '/nfl-margin-pools/preview/',
        '/football-prop-pools/preview/',
        '/compare/office-pool-hosting/preview/',
        '/compare/runyourpool-alternative/preview/',
        '/compare/officefootballpool-alternative/preview/',
    ];
    for (const route of [...previews, '/gameday-squares/how-to-play/', '/printable-football-squares/', '/football-squares-generator/', '/football-squares-payout-calculator/']) {
        const path = resolve(dist, '.' + route, 'index.html');
        const footer = renderToStaticMarkup(
            React.createElement(StaticRouter, { location: route }, React.createElement(Footer)),
        );
        const html: string = readFileSync(resolve(dist, '../public', '.' + route, 'index.html'), 'utf8')
            .replace('/src/index.css', css)
            .replace('/scripts/squares-dev.ts', '/' + entry.fileName)
            .replace('<div id="site-footer"></div>', () => '<div id="site-footer">' + footer + '</div>');
        if (!html.includes(entry.fileName) || !html.includes(css) || !html.includes('<footer')) {
            throw new Error('Missing Squares page shell for ' + route);
        }
        writeFileSync(path, html);
    }
}
