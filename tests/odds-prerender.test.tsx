// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { Link, MemoryRouter } from 'react-router';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { oddsPath, renderOddsPage } from '../scripts/render-odds';
import { RouteSEO } from '../src/components/RouteSEO';
import { SITE_URL } from '../src/seoConfig';
import { checkpoints, scoresCsv } from '../src/components/articles/superBowlScores';

afterEach(() => {
    cleanup();
    document.head.querySelectorAll('link[rel="canonical"]').forEach(tag => tag.remove());
});

it('ships the complete article without scripts or a duplicate homepage fallback', () => {
    const page = new DOMParser().parseFromString(renderOddsPage(readFileSync('index.html', 'utf8')), 'text/html');
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.querySelector('h1')?.textContent).toContain('Super Bowl squares odds by quarter');
    expect(page.querySelector('noscript, #checkpoint')).toBeNull();
    expect(page.querySelectorAll('#root header, #root footer')).toHaveLength(2);
    expect(page.querySelectorAll('article tbody tr')).toHaveLength(10);
    expect(page.querySelectorAll('article tbody a[href^="https://www.espn.com/"]')).toHaveLength(10);
    expect(page.querySelectorAll('article details ul')).toHaveLength(5);
    for (const label of checkpoints) expect(page.querySelector('main')?.textContent).toContain(label);
    expect(decodeURIComponent(page.querySelector('a[download]')!.getAttribute('href')!.split(',')[1])).toBe(scoresCsv);
    expect(page.querySelector('main a[href="/create-pool"]')).toBeTruthy();
});

it.each([oddsPath, '/'])('keeps one canonical after startup from %s and route changes', (entry) => {
    const initial = document.createElement('link');
    initial.rel = 'canonical';
    initial.href = SITE_URL + entry;
    initial.dataset.prerender = '';
    document.head.append(initial);
    const view = render(<StrictMode><MemoryRouter initialEntries={[entry]}>
        <RouteSEO />
        <Link to="/">Home</Link>
        <Link to={oddsPath + '/?from=test'}>Odds</Link>
        <Link to="/my-pools">Private</Link>
    </MemoryRouter></StrictMode>);
    const check = (path: string) => {
        const links = document.head.querySelectorAll('link[rel="canonical"]');
        expect(links).toHaveLength(1);
        expect(links[0].getAttribute('href')).toBe(SITE_URL + path);
    };
    check(entry);
    fireEvent.click(view.getByText('Private'));
    check('/my-pools');
    expect(document.head.querySelector('meta[name=robots]')?.getAttribute('content')).toContain('noindex');
    fireEvent.click(view.getByText('Home'));
    check('/');
    fireEvent.click(view.getByText('Odds'));
    check(oddsPath);
});
