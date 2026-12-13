// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { SquaresFreePromo } from '../components/landing/SquaresFreePromo';

afterEach(cleanup);

/* Melee Kit redesign (2026-12): the framed holiday card (FREE stamp, mini
   board, snow, frost) became one slim ink line under the hero. The tests for
   that decoration went with it. What the strip must still do is below. */
describe('SquaresFreePromo (homepage strip; Melee Kit 2026-12)', () => {
    it('says squares pools are free, as a labelled region', () => {
        render(<SquaresFreePromo />);
        const region = screen.getByRole('region', { name: /squares pools are free/i });
        expect(region).toBeTruthy();
        expect(region.textContent).toMatch(/host a squares pool free/i);
        expect(region.textContent).toMatch(/through dec 31/i);
        expect(region.textContent).not.toMatch(/thanksgiving/i);
    });

    it('offers no start button to a visitor who cannot create a squares pool', () => {
        render(<SquaresFreePromo />);
        expect(screen.queryByTestId('hero-host-squares')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('the start button keeps the hero-host-squares selector and starts a squares pool', () => {
        const onStart = vi.fn();
        render(<SquaresFreePromo onStart={onStart} />);
        const button = screen.getByTestId('hero-host-squares');
        expect(button.tagName).toBe('BUTTON');
        expect(button.textContent).toMatch(/start now/i);
        fireEvent.click(button);
        expect(onStart).toHaveBeenCalledTimes(1);
    });

    it('nothing in the strip moves, so reduced motion needs no special case', () => {
        const { container } = render(<SquaresFreePromo onStart={() => {}} />);
        for (const el of [container.firstElementChild!, ...container.querySelectorAll('*')]) {
            expect(el.getAttribute('class') ?? '').not.toMatch(/animate-/);
        }
    });

    it('the bolt icon is decoration: hidden from screen readers', () => {
        const { container } = render(<SquaresFreePromo />);
        expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    });
});
