// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { PropHowToPlayCard, PropScoreboardPanel } from './PropsOverviewParts';

afterEach(cleanup);

const pool = { awayTeam: 'New York Giants', homeTeam: 'San Francisco 49ers' };
const Board = () => <div data-testid="board">the scoreboard</div>;

describe('PropScoreboardPanel', () => {
    it('is closed while picks are open: the bar shows, the scoreboard does not', () => {
        render(<PropScoreboardPanel pool={pool} picksClosed={false}><Board /></PropScoreboardPanel>);
        const bar = screen.getByRole('button', { name: /Game scoreboard: New York Giants at San Francisco 49ers/ });
        expect(bar.getAttribute('aria-expanded')).toBe('false');
        expect(screen.queryByTestId('board')).toBeNull();
        // The element the bar controls is on the page, hidden.
        const body = document.getElementById(bar.getAttribute('aria-controls') ?? '');
        expect(body).not.toBeNull();
        expect(body?.hidden).toBe(true);
    });

    it('a press opens it, and a second press closes it', () => {
        render(<PropScoreboardPanel pool={pool} picksClosed={false}><Board /></PropScoreboardPanel>);
        const bar = screen.getByRole('button');
        fireEvent.click(bar);
        expect(screen.getByTestId('board')).toBeTruthy();
        expect(bar.getAttribute('aria-expanded')).toBe('true');
        fireEvent.click(bar);
        expect(screen.queryByTestId('board')).toBeNull();
    });

    it('is open after picks close, and the reader can still close it', () => {
        render(<PropScoreboardPanel pool={pool} picksClosed={true}><Board /></PropScoreboardPanel>);
        expect(screen.getByTestId('board')).toBeTruthy();
        fireEvent.click(screen.getByRole('button'));
        expect(screen.queryByTestId('board')).toBeNull();
    });

    it("the reader's choice stays when picks close", () => {
        const { rerender } = render(<PropScoreboardPanel pool={pool} picksClosed={false}><Board /></PropScoreboardPanel>);
        fireEvent.click(screen.getByRole('button'));
        fireEvent.click(screen.getByRole('button'));
        rerender(<PropScoreboardPanel pool={pool} picksClosed={true}><Board /></PropScoreboardPanel>);
        expect(screen.queryByTestId('board')).toBeNull();
    });
});

describe('PropHowToPlayCard', () => {
    const base = { mode: 'new' as const, picksClosed: false, signedIn: true, isFree: true, costLabel: 'Free', maxCards: 1, ownCards: 0, hasQuestions: true };

    it('shows the numbered steps and when picks close', () => {
        render(<PropHowToPlayCard {...base} lockDate={Date.UTC(2035, 1, 11, 23, 30)} />);
        expect(screen.getByRole('heading', { name: 'How to make a card' })).toBeTruthy();
        expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            'Pick one answer for each question.', 'Enter your tiebreaker number.', 'Press "Submit card".', 'Check the box, then press "Submit Prop Card".',
        ]);
        expect(screen.getByText(/Picks close:/)).toBeTruthy();
    });

    it('shows when picks close for a lock time stored as a Firestore timestamp', () => {
        render(<PropHowToPlayCard {...base} lockDate={{ seconds: Date.UTC(2035, 1, 11, 23, 30) / 1000 }} />);
        expect(screen.getByText(/Picks close:/)).toBeTruthy();
    });

    it('shows no close time when the pool has none', () => {
        render(<PropHowToPlayCard {...base} />);
        expect(screen.queryByText(/Picks close:/)).toBeNull();
    });

    it('closed picks: no steps and no close time', () => {
        render(<PropHowToPlayCard {...base} picksClosed={true} lockDate={Date.UTC(2020, 1, 1)} />);
        expect(screen.getByRole('heading', { name: 'Picks are closed' })).toBeTruthy();
        expect(screen.queryAllByRole('listitem')).toEqual([]);
        expect(screen.queryByText(/Picks close:/)).toBeNull();
    });
});
