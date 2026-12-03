// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { HeroGameShowcase } from '../components/landing/HeroGameShowcase';

afterEach(cleanup);

describe('HeroGameShowcase (2026-12-02)', () => {
    it('shows both games, marks the boards as examples and the Playoff Challenge as coming soon', () => {
        const { container } = render(<HeroGameShowcase />);
        expect(container.textContent).toMatch(/Gameday Squares/);
        expect(container.textContent).toMatch(/Playoff Challenge · coming soon/);
        expect(container.textContent).toMatch(/Example board/);
        expect(container.textContent).toMatch(/Example ranking/);
    });

    it('offers the squares button only when a handler is given', () => {
        render(<HeroGameShowcase />);
        expect(screen.queryByRole('button')).toBeNull();
        cleanup();
        const host = vi.fn();
        render(<HeroGameShowcase onHostSquares={host} />);
        fireEvent.click(screen.getByRole('button', { name: /start your grid/i }));
        expect(host).toHaveBeenCalledOnce();
    });
});
