// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { SquaresFreePromo } from '../components/landing/SquaresFreePromo';

afterEach(cleanup);

/* Melee Kit redesign (2026-12). Kevin, 2026-12-13: "add a CTA that mentions
   the Free Squares", with the old holiday card as the guide. The band keeps
   that card's parts (mini board, kicker, headline, $0 line, FREE stamp) and
   drops its decoration (snow, frost, glow, sheen), so the tests for moving
   decoration became one test that nothing moves. */
describe('SquaresFreePromo (homepage call-to-action; Melee Kit 2026-12)', () => {
    it('says squares pools are free, as a region labelled by its headline', () => {
        render(<SquaresFreePromo />);
        const region = screen.getByRole('region', { name: /squares pools are free/i });
        expect(region).toBeTruthy();
        expect(screen.getByRole('heading', { level: 2, name: /squares pools are free/i })).toBeTruthy();
        expect(region.textContent).toMatch(/squares special/i);
        expect(region.textContent).toMatch(/through jan 31/i);
        // One card, one end date.
        expect(region.textContent).toMatch(/through january 31, 2027/i);
        expect(region.textContent).not.toMatch(/dec(ember)? 31|new year/i);
        expect(region.textContent).not.toMatch(/thanksgiving/i);
        expect(region.textContent).toMatch(/\$0 to host/);
    });

    it('carries the FREE stamp', () => {
        render(<SquaresFreePromo />);
        expect(screen.getByTestId('promo-free-tag').textContent).toMatch(/^free$/i);
    });

    it('hides the decorative board from screen readers', () => {
        render(<SquaresFreePromo />);
        const board = screen.getByTestId('promo-mini-board');
        expect(board.getAttribute('aria-hidden')).toBe('true');
        expect(board.className).toContain('grid-cols-5');
    });

    it('offers no start button to a visitor who cannot create a squares pool', () => {
        render(<SquaresFreePromo />);
        expect(screen.queryByTestId('hero-host-squares')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('the button keeps the hero-host-squares selector and starts a squares pool', () => {
        const onStart = vi.fn();
        render(<SquaresFreePromo onStart={onStart} />);
        const button = screen.getByTestId('hero-host-squares');
        expect(button.tagName).toBe('BUTTON');
        expect(button.textContent).toMatch(/host a free squares pool/i);
        fireEvent.click(button);
        expect(onStart).toHaveBeenCalledTimes(1);
    });

    it('nothing in the band animates, so reduced motion needs no special case', () => {
        const { container } = render(<SquaresFreePromo onStart={() => {}} />);
        const all = [container.firstElementChild!, ...container.querySelectorAll('*')];
        expect(all.length).toBeGreaterThan(20);
        for (const el of all) {
            expect(el.getAttribute('class') ?? '').not.toMatch(/(^|\s)(motion-safe:)?animate-/);
        }
    });

    it('the button label is ink on orange, never white (white on #ff510e is 3.2:1)', () => {
        render(<SquaresFreePromo onStart={() => {}} />);
        const cls = screen.getByTestId('hero-host-squares').className;
        expect(cls).toContain('bg-[#ff510e]');
        expect(cls).toContain('text-[#191915]');
        expect(cls).not.toMatch(/text-white/);
    });
});
