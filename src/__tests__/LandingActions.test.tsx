// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { LandingActions } from '../components/landing/LandingActions';

afterEach(cleanup);

/* The create / join pair on /march-madness, /nfl-playoffs and /charity
   (Kevin, 2026-12-13). The rule under test: the create button is live only
   when the format can be created, and a closed format says why. */
const mount = (props: Partial<React.ComponentProps<typeof LandingActions>> = {}) =>
    render(
        <MemoryRouter>
            <LandingActions createLabel="Create a Playoff Challenge" closedLabel="Playoff Challenge: Coming Soon" canCreate onCreate={() => {}} {...props} />
        </MemoryRouter>,
    );

describe('LandingActions', () => {
    it('open: the create button carries the create label and calls onCreate', () => {
        const onCreate = vi.fn();
        mount({ onCreate });
        const btn = screen.getByRole('button', { name: /create a playoff challenge/i }) as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
        fireEvent.click(btn);
        expect(onCreate).toHaveBeenCalledTimes(1);
    });

    it('closed: the button is disabled, says why, and does not call onCreate', () => {
        const onCreate = vi.fn();
        mount({ canCreate: false, onCreate });
        const btn = screen.getByRole('button', { name: 'Playoff Challenge: Coming Soon' }) as HTMLButtonElement;
        expect(btn.disabled).toBe(true);
        fireEvent.click(btn);
        expect(onCreate).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: /create a playoff challenge/i })).toBeNull();
    });

    it('no handler: a button with nothing to call is never shown as live', () => {
        mount({ onCreate: undefined });
        expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    });

    it('always offers "Join a Public Pool" as a link to /browse', () => {
        mount({ canCreate: false });
        const link = screen.getByRole('link', { name: /join a public pool/i });
        expect(link.getAttribute('href')).toBe('/browse');
    });
});
