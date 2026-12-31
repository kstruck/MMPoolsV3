// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { FormatExamples, type FormatExamplesProps } from '../components/landing/FormatExamples';

afterEach(cleanup);

const setup = (over: Partial<FormatExamplesProps> = {}) => {
    const props: FormatExamplesProps = {
        squaresOpen: true,
        propsOpen: true,
        playoffOpen: true,
        onHostSquares: vi.fn(),
        onCreatePool: vi.fn(),
        onBrowse: vi.fn(),
        ...over,
    };
    render(<FormatExamples {...props} />);
    return props;
};

/* Homepage "Pick your pool." cards (Melee Kit redesign, 2026-12). The cards
   read the REAL creation switches; the examples are fixed sample data. */
describe('FormatExamples (homepage pool cards)', () => {
    it('shows the three formats on offer, and none of the closed season-long ones', () => {
        setup();
        expect(screen.getByTestId('format-card-squares').textContent).toMatch(/squares/i);
        expect(screen.getByTestId('format-card-props').textContent).toMatch(/props/i);
        expect(screen.getByTestId('format-card-playoff').textContent).toMatch(/playoff/i);
        expect(document.body.textContent).not.toMatch(/Survivor|Pick'em|Margin pool/i);
    });

    it('an open squares card is Featured; a closed format says Coming soon', () => {
        setup({ playoffOpen: false });
        expect(screen.getByTestId('format-card-squares').textContent).toMatch(/featured/i);
        expect(screen.getByTestId('format-card-squares').textContent).not.toMatch(/coming soon/i);
        expect(screen.getByTestId('format-card-playoff').textContent).toMatch(/coming soon/i);
    });

    it('once the playoffs have started, the card and its example say closed, not coming soon', () => {
        setup({ playoffOpen: false, playoffsStarted: true });
        const card = screen.getByTestId('format-card-playoff');
        expect(card.textContent).toContain('Closed');
        fireEvent.click(card);
        expect(screen.getByRole('dialog').textContent).toContain('New pools are closed for this season.');
        expect(document.body.textContent).not.toMatch(/coming soon/i);
    });

    it('with squares closed, the card says Coming soon and is not Featured', () => {
        setup({ squaresOpen: false });
        const card = screen.getByTestId('format-card-squares');
        expect(card.textContent).toMatch(/coming soon/i);
        expect(card.textContent).not.toMatch(/featured/i);
    });

    it('opens a labelled dialog whose data is marked as a sample', () => {
        setup();
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(screen.getByTestId('format-card-squares'));
        const dialog = screen.getByRole('dialog');
        expect(dialog.getAttribute('aria-label') ?? dialog.getAttribute('aria-labelledby')).toBeTruthy();
        expect(dialog.textContent).toMatch(/sample/i);
    });

    it.each(['squares', 'props', 'playoff'] as const)('the %s example is labelled as a sample', (id) => {
        setup();
        fireEvent.click(screen.getByTestId(`format-card-${id}`));
        expect(screen.getByRole('dialog').textContent).toMatch(/sample/i);
    });

    it('the squares example hosts a SQUARES pool through the real callback', () => {
        const props = setup();
        fireEvent.click(screen.getByTestId('format-card-squares'));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /host a squares pool/i }));
        expect(props.onHostSquares).toHaveBeenCalledTimes(1);
        expect(props.onCreatePool).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('another open format creates a pool through the general callback', () => {
        const props = setup();
        fireEvent.click(screen.getByTestId('format-card-props'));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /create a pool/i }));
        expect(props.onCreatePool).toHaveBeenCalledTimes(1);
        expect(props.onHostSquares).not.toHaveBeenCalled();
    });

    it('a closed format offers no way to start one: only Browse', () => {
        const props = setup({ squaresOpen: false });
        fireEvent.click(screen.getByTestId('format-card-squares'));
        const dialog = within(screen.getByRole('dialog'));
        expect(dialog.queryByRole('button', { name: /host a squares pool/i })).toBeNull();
        expect(dialog.queryByRole('button', { name: /create a pool/i })).toBeNull();
        fireEvent.click(dialog.getByRole('button', { name: /browse public pools/i }));
        expect(props.onBrowse).toHaveBeenCalledTimes(1);
        expect(props.onHostSquares).not.toHaveBeenCalled();
    });

    it('a visitor who cannot create gets no host button, even on an open format', () => {
        setup({ onHostSquares: undefined, onCreatePool: undefined });
        fireEvent.click(screen.getByTestId('format-card-squares'));
        const dialog = within(screen.getByRole('dialog'));
        expect(dialog.queryByRole('button', { name: /host a squares pool/i })).toBeNull();
        expect(dialog.queryByRole('button', { name: /create a pool/i })).toBeNull();
    });

    it('the Close button closes the dialog', () => {
        setup();
        fireEvent.click(screen.getByTestId('format-card-playoff'));
        fireEvent.click(screen.getByRole('button', { name: /^close$/i }));
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
