// @vitest-environment jsdom
// The instructions at the top of the entry card follow what the card shows
// (codex r5): the list of cards, a new card, a change to a card, a viewed card.
// Each state is drawn here with the real card form and the real instructions.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';

vi.mock('../../services/dbService', () => ({
    dbService: {
        subscribeToPropCards: vi.fn(() => () => {}),
        purchasePropCard: vi.fn(),
        updatePropCard: vi.fn(),
    },
}));
vi.mock('../ui/OverlayRoot', () => ({ OverlayRoot: ({ children }: { children: unknown }) => children }));

import { PropCardForm } from './PropCardForm';
import { PropHowToPlayCard } from './PropsOverviewParts';
import type { PropCard, PropsPool, User } from '../../types';

afterEach(cleanup);

const config = {
    enabled: true,
    cost: 0,
    maxCards: 2,
    payouts: [100],
    questions: [{ id: 'q1', text: 'Who wins the coin toss?', options: ['Heads', 'Tails'], points: 1, type: 'standard' }],
} as unknown as PropsPool['props'];
const user = { id: 'u1', name: 'Kevin', email: 'k@example.com' } as unknown as User;
const card = { id: 'c1', userId: 'u1', cardName: 'Card #1', answers: { q1: 0 }, tiebreakerVal: 44 } as unknown as PropCard;

function draw(userCards: PropCard[]) {
    render(
        <PropCardForm
            poolId="p1"
            config={config}
            isLocked={false}
            currentUser={user}
            userCards={userCards}
            guide={(mode) => (
                <PropHowToPlayCard
                    mode={mode}
                    picksClosed={false}
                    signedIn
                    isFree
                    costLabel="Free"
                    maxCards={2}
                    ownCards={userCards.length}
                    hasQuestions
                />
            )}
        />,
    );
    return within(screen.getByTestId('props-how-to-play'));
}

describe('the instructions follow the entry card', () => {
    it("a player at the card limit, when their cards load after the page: no new-card form stays", () => {
        const one = { ...config, maxCards: 1 } as PropsPool['props'];
        const view = (userCards: PropCard[]) => (
            <PropCardForm
                poolId="p1"
                config={one}
                isLocked={false}
                currentUser={user}
                userCards={userCards}
                guide={(mode) => (
                    <PropHowToPlayCard mode={mode} picksClosed={false} signedIn isFree costLabel="Free" maxCards={1} ownCards={userCards.length} hasQuestions />
                )}
            />
        );
        // The page starts with no cards: the new-card form is open.
        const { rerender } = render(view([]));
        expect(screen.getByRole('button', { name: /Submit card/ })).toBeTruthy();
        // The player's card arrives.
        rerender(view([card]));
        expect(screen.queryByRole('button', { name: /Submit card/ })).toBeNull();
        expect(screen.getByRole('heading', { name: 'You are in' })).toBeTruthy();
        expect(screen.getByText(/Maximum entries reached/)).toBeTruthy();
        // A change to the card still opens.
        fireEvent.click(screen.getByTitle('Edit Picks'));
        expect(screen.getByRole('button', { name: /Save Changes/ })).toBeTruthy();
    });

    it('a pool with no questions: the guide says to come back, and no card can be started', () => {
        const none = { ...config, questions: [] } as PropsPool['props'];
        render(
            <PropCardForm
                poolId="p1"
                config={none}
                isLocked={false}
                currentUser={user}
                userCards={[]}
                guide={(mode) => (
                    <PropHowToPlayCard mode={mode} picksClosed={false} signedIn isFree costLabel="Free" maxCards={2} ownCards={0} hasQuestions={false} />
                )}
            />,
        );
        expect(screen.getByText('The commissioner has not added questions yet. Come back later.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Submit card|Purchase card|another card/ })).toBeNull();
    });

    it('no card yet: the new-card steps, and the Submit card button is on the page', () => {
        const guide = draw([]);
        expect(guide.getByRole('heading', { name: 'How to make a card' })).toBeTruthy();
        expect(guide.getByText('Press "Submit card".')).toBeTruthy();
        expect(screen.getByRole('button', { name: /Submit card/ })).toBeTruthy();
    });

    it('the list: the another-card button is named, and it is on the page', () => {
        const guide = draw([card]);
        expect(guide.getByRole('heading', { name: 'Your cards' })).toBeTruthy();
        expect(guide.getByText(/press "Add another card"/)).toBeTruthy();
        expect(screen.getByRole('button', { name: /Add another card/ })).toBeTruthy();
    });

    it('after Add another card: the new-card steps, and the another-card button is not named', () => {
        const guide = draw([card]);
        fireEvent.click(screen.getByRole('button', { name: /Add another card/ }));
        expect(guide.getByRole('heading', { name: 'How to make a card' })).toBeTruthy();
        expect(guide.queryByText(/Add another card/)).toBeNull();
        expect(screen.queryByRole('button', { name: /Add another card/ })).toBeNull();
        expect(guide.getByText(/press "Cancel"/)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    });

    it('after the pencil: Save Changes is named and on the page; the submit buttons are not named', () => {
        const guide = draw([card]);
        fireEvent.click(screen.getByTitle('Edit Picks'));
        expect(guide.getByRole('heading', { name: 'Change your card' })).toBeTruthy();
        expect(guide.getByText('Press "Save Changes".')).toBeTruthy();
        expect(screen.getByRole('button', { name: /Save Changes/ })).toBeTruthy();
        expect(guide.queryByText(/Submit card|another card/)).toBeNull();
    });

    it('a viewed card: Edit Picks and Close View are named and on the page', () => {
        const guide = draw([card]);
        fireEvent.click(screen.getByText('Card #1'));
        expect(guide.getByRole('heading', { name: 'You are looking at a card' })).toBeTruthy();
        // The banner's own button (the pencil in the list has the same name as a title).
        expect(screen.getByText('Edit Picks')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Close View' })).toBeTruthy();
        expect(guide.getByText('To change it, press "Edit Picks". To close it, press "Close View".')).toBeTruthy();
    });

    it('a card viewed from a new card in progress: Close View shows the new card again, and its steps', () => {
        const guide = draw([card]);
        fireEvent.click(screen.getByRole('button', { name: /Add another card/ }));
        fireEvent.click(screen.getByText('Card #1'));
        expect(guide.getByRole('heading', { name: 'You are looking at a card' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Close View' }));
        expect(guide.getByRole('heading', { name: 'How to make a card' })).toBeTruthy();
        expect(screen.getByRole('button', { name: /Submit card/ })).toBeTruthy();
    });
});
