import { describe, it, expect } from 'vitest';
import {
    buildPropLeaderboard,
    propAllGraded,
    propCorrectCount,
    propCostLabel,
    propEntryFeeLine,
    propPayoutPlaces,
    propPayoutShares,
    propPayoutsProblem,
    propCardFormMode,
    propHowToPlay,
    propPoolHasGame,
    propScoreboardStartsOpen,
    propScoreboardTitle,
    propTiebreakerPrompt,
    propTotalPoints,
} from './propsBoard';

const QUESTIONS = [
    { id: 'a', text: 'A?', options: ['x', 'y'], points: 2, correctOption: 0 },
    { id: 'b', text: 'B?', options: ['x', 'y', 'z'], points: 3, correctOption: 2 },
    { id: 'c', text: 'C?', options: ['x', 'y'], points: 5, correctOption: 1, void: true },
    { id: 'd', text: 'D?', options: ['x', 'y'] },
];

describe('cost labels', () => {
    it('a pool with no fee is "Free", never "$0" and never a made-up $5', () => {
        expect(propCostLabel(0)).toBe('Free');
        expect(propCostLabel(undefined)).toBe('Free');
        expect(propEntryFeeLine(0)).toBe('Free');
    });
    it('a paid pool shows its own fee', () => {
        expect(propCostLabel(5)).toBe('$5');
        expect(propEntryFeeLine(20)).toBe('$20 per card');
    });
});

describe('points', () => {
    it('the total leaves out a void question and defaults missing points to 1', () => {
        expect(propTotalPoints(QUESTIONS)).toBe(2 + 3 + 1);
    });
    it('counts correct answers on graded questions only; void counts for nobody', () => {
        expect(propCorrectCount({ a: 0, b: 2, c: 1, d: 0 }, QUESTIONS)).toBe(2);
        expect(propCorrectCount(undefined, QUESTIONS)).toBe(0);
    });
    it('all graded: every question graded or void, and at least one question', () => {
        expect(propAllGraded(QUESTIONS)).toBe(false);
        expect(propAllGraded(QUESTIONS.slice(0, 3))).toBe(true);
        expect(propAllGraded([])).toBe(false);
    });
});

describe('buildPropLeaderboard', () => {
    const cards = [
        { id: 'low', answers: { a: 1, b: 2, c: 1, d: 0 }, tiebreakerVal: 10 },   // 3
        { id: 'far', answers: { a: 0, b: 2, c: 0, d: 0 }, tiebreakerVal: 10 },   // 5, 30 off
        { id: 'near', answers: { a: 0, b: 2, c: 0, d: 0 }, tiebreakerVal: 44 },  // 5, 4 off
    ];

    it('scores with points and void, not one point a question', () => {
        const rows = buildPropLeaderboard(cards, QUESTIONS, undefined);
        expect(rows.map((r) => [r.card.id, r.score, r.correctCount])).toEqual([
            ['far', 5, 2], ['near', 5, 2], ['low', 3, 1],
        ]);
    });

    it('with no actual tiebreaker, level cards share a rank and the next rank skips', () => {
        const rows = buildPropLeaderboard(cards, QUESTIONS, undefined);
        expect(rows.map((r) => r.rank)).toEqual([1, 1, 3]);
    });

    it('with the actual tiebreaker, the closest guess wins the tie (not the lowest)', () => {
        const rows = buildPropLeaderboard(cards, QUESTIONS, 40);
        expect(rows.map((r) => [r.card.id, r.rank, r.tiebreakerDiff])).toEqual([
            ['near', 1, 4], ['far', 2, 30], ['low', 3, 30],
        ]);
    });

    it('cards level on score and on distance still share a rank', () => {
        const rows = buildPropLeaderboard([
            { id: 'one', answers: { a: 0 }, tiebreakerVal: 38 },
            { id: 'two', answers: { a: 0 }, tiebreakerVal: 42 },
        ], QUESTIONS, 40);
        expect(rows.map((r) => r.rank)).toEqual([1, 1]);
    });
});

describe('tiebreaker prompt', () => {
    it('names the game total only when the pool has a game', () => {
        expect(propPoolHasGame({ homeTeam: 'Chiefs', awayTeam: 'Eagles' })).toBe(true);
        expect(propPoolHasGame({ gameId: '401' })).toBe(true);
        expect(propPoolHasGame({ homeTeam: 'Chiefs' })).toBe(false);
        expect(propPoolHasGame({})).toBe(false);
        expect(propTiebreakerPrompt({ homeTeam: 'Chiefs', awayTeam: 'Eagles' })).toMatch(/Total points scored in the game/);
        expect(propTiebreakerPrompt({})).not.toMatch(/game/i);
    });
});

describe('payouts', () => {
    it('no stored places means winner takes all', () => {
        expect(propPayoutPlaces(undefined)).toEqual([100]);
        expect(propPayoutPlaces([])).toEqual([100]);
        expect(propPayoutPlaces([0, 0])).toEqual([100]);
        expect(propPayoutPlaces([60, 40])).toEqual([60, 40]);
    });

    it('the places must add up to 100', () => {
        expect(propPayoutsProblem(undefined)).toBeNull();
        expect(propPayoutsProblem([])).toBeNull();
        expect(propPayoutsProblem([100])).toBeNull();
        expect(propPayoutsProblem([50, 30, 20])).toBeNull();
        expect(propPayoutsProblem([33.3, 33.3, 33.4])).toBeNull();
        expect(propPayoutsProblem([50, 30])).toMatch(/80%/);
        expect(propPayoutsProblem([70, 40])).toMatch(/110%/);
        expect(propPayoutsProblem([120, -20])).toMatch(/0 to 100/);
        expect(propPayoutsProblem(new Array(11).fill(0))).toMatch(/10 places/);
    });

    const row = (id: string, rank: number) => ({ card: { id }, rank });

    it('pays each place with no tie', () => {
        const shares = propPayoutShares([row('a', 1), row('b', 2), row('c', 3), row('d', 4)], [50, 30, 20], 200);
        expect(shares.map((s) => [s.card.id, s.percent, s.amount])).toEqual([['a', 50, 100], ['b', 30, 60], ['c', 20, 40]]);
    });

    it('two cards level on 1st take 1st and 2nd and split them; the next card is 3rd', () => {
        const shares = propPayoutShares([row('a', 1), row('b', 1), row('c', 3)], [50, 30, 20], 200);
        expect(shares.map((s) => [s.card.id, s.rank, s.percent, s.amount, s.tiedWith])).toEqual([
            ['a', 1, 40, 80, 2], ['b', 1, 40, 80, 2], ['c', 3, 20, 40, 1],
        ]);
    });

    it('a tie that runs past the last place splits only the places that exist', () => {
        const shares = propPayoutShares([row('a', 1), row('b', 2), row('c', 2), row('d', 2)], [60, 40], 90);
        expect(shares.map((s) => [s.card.id, s.amount])).toEqual([['a', 54], ['b', 12], ['c', 12], ['d', 12]]);
    });

    it('winner takes all when no places are stored; a tie splits the pot', () => {
        expect(propPayoutShares([row('a', 1), row('b', 2)], undefined, 50).map((s) => [s.card.id, s.amount])).toEqual([['a', 50]]);
        expect(propPayoutShares([row('a', 1), row('b', 1)], undefined, 25).map((s) => s.amount)).toEqual([12.5, 12.5]);
    });

    it('a free pool has shares of nothing', () => {
        expect(propPayoutShares([row('a', 1)], [100], 0)[0].amount).toBe(0);
    });
});

// codex r1: the winners card and the payout summary must show the same pot.
describe('the pot the winners share', () => {
  it('is every entry fee when there is no charity', async () => {
    const { propNetPot } = await import('./propsBoard');
    expect(propNetPot(5, 10)).toBe(50);
    expect(propNetPot(5, 10, { enabled: false, percentage: 20 })).toBe(50);
    expect(propNetPot(0, 10)).toBe(0);
    expect(propNetPot(undefined, 10)).toBe(0);
  });
  it('is less the donation, rounded down to whole dollars, when charity is on', async () => {
    const { propNetPot } = await import('./propsBoard');
    expect(propNetPot(5, 10, { enabled: true, percentage: 20 })).toBe(40);
    expect(propNetPot(5, 3, { enabled: true, percentage: 10 })).toBe(14); // 15 less floor(1.5)
  });
  it('a cleared tiebreaker result is not a result', async () => {
    const { propTiebreakerKnown } = await import('./propsBoard');
    expect(propTiebreakerKnown(41)).toBe(true);
    expect(propTiebreakerKnown(0)).toBe(true);
    expect(propTiebreakerKnown(null)).toBe(false);
    expect(propTiebreakerKnown(undefined)).toBe(false);
  });
});

// codex r3: the shares never add up to more than the pot.
describe('payout shares in whole cents', () => {
  const rows = (ranks: number[]) => ranks.map((rank, i) => ({ card: { id: `c${i}` }, rank }));
  const total = (shares: { amount: number }[]) => Math.round(shares.reduce((sum, s) => sum + s.amount, 0) * 100);
  it('$5 at 33.3 / 33.3 / 33.4 pays exactly $5.00', async () => {
    const { propPayoutShares } = await import('./propsBoard');
    const shares = propPayoutShares(rows([1, 2, 3]), [33.3, 33.3, 33.4], 5);
    expect(total(shares)).toBe(500);
    expect(shares.map((s) => s.amount)).toEqual([1.67, 1.66, 1.67]); // the spare cent goes to first place
  });
  it('a three-way tie for a $10 pot pays exactly $10.00', async () => {
    const { propPayoutShares } = await import('./propsBoard');
    const shares = propPayoutShares(rows([1, 1, 1]), [100], 10);
    expect(total(shares)).toBe(1000);
  });
  it('places a hair under 100% still pay the whole pot', async () => {
    const { propPayoutShares } = await import('./propsBoard');
    expect(total(propPayoutShares(rows([1, 2, 3]), [33.3331, 33.3331, 33.3331], 100))).toBe(10000);
  });
  // codex r6: the payout summary shows the same cents as the Winners card.
  it('the amounts by place are the winners’ amounts, and a 0% place pays 0', async () => {
    const { propPlaceAmounts } = await import('./propsBoard');
    expect(propPlaceAmounts([33.3, 33.3, 33.4], 5)).toEqual([1.67, 1.66, 1.67]);
    expect(propPlaceAmounts([0, 100], 40)).toEqual([0, 40]);
    expect(propPlaceAmounts([60, 40], 50)).toEqual([30, 20]);
  });
  it('whole-dollar splits are not changed', async () => {
    const { propPayoutShares } = await import('./propsBoard');
    expect(propPayoutShares(rows([1, 2]), [60, 40], 50).map((s) => s.amount)).toEqual([30, 20]);
  });
});

describe('the Overview tab: scoreboard bar and instructions (Kevin, 2026-12-05)', () => {
    const open = { mode: 'new' as const, picksClosed: false, signedIn: true, isFree: true, costLabel: 'Free', maxCards: 1, ownCards: 0, hasQuestions: true };

    it('the scoreboard starts closed while picks are open, and open after', () => {
        expect(propScoreboardStartsOpen(false)).toBe(false);
        expect(propScoreboardStartsOpen(true)).toBe(true);
    });

    it('the scoreboard bar names the two teams when both are known', () => {
        expect(propScoreboardTitle({ awayTeam: 'New York Giants', homeTeam: 'San Francisco 49ers' }))
            .toBe('Game scoreboard: New York Giants at San Francisco 49ers');
        expect(propScoreboardTitle({ homeTeam: 'San Francisco 49ers' })).toBe('Game scoreboard');
        expect(propScoreboardTitle(null)).toBe('Game scoreboard');
    });

    it("the card form's mode: a viewed card first, then the list, then a change or a new card", () => {
        expect(propCardFormMode({ viewingCardId: 'c1', editingCardId: null, showNewCardForm: true })).toBe('view');
        expect(propCardFormMode({ viewingCardId: null, editingCardId: null, showNewCardForm: false })).toBe('list');
        expect(propCardFormMode({ viewingCardId: null, editingCardId: 'c1', showNewCardForm: true })).toBe('edit');
        expect(propCardFormMode({ viewingCardId: null, editingCardId: null, showNewCardForm: true })).toBe('new');
    });

    it('a new card in a free pool: the steps end at the button that enters the card', () => {
        const h = propHowToPlay(open);
        expect(h.title).toBe('How to make a card');
        expect(h.steps).toEqual([
            'Pick one answer for each question.', 'Enter your tiebreaker number.', 'Press "Submit card".',
            'Check the box, then press "Submit Prop Card".',
        ]);
        expect(h.note).toBe('You can make 1 card. You can change a card until picks close.');
    });

    it('a visitor is told to sign in first; a paid pool names the Purchase button', () => {
        const h = propHowToPlay({ ...open, signedIn: false, isFree: false, costLabel: '$5', maxCards: 3 });
        expect(h.steps[0]).toBe('Sign in, or make a free account.');
        expect(h.steps[3]).toBe('Press "Purchase card ($5)".');
        expect(h.note).toContain('up to 3 cards');
    });

    it('a second new card: the note says how to go back to the cards', () => {
        const h = propHowToPlay({ ...open, maxCards: 2, ownCards: 1 });
        expect(h.title).toBe('How to make a card');
        expect(h.note).toBe('You can make up to 2 cards. You can change a card until picks close. To go back to your cards, press "Cancel".');
    });

    it('the list, with room for one more: the another-card button and the pencil, no numbered steps', () => {
        const h = propHowToPlay({ ...open, mode: 'list', maxCards: 2, ownCards: 1 });
        expect(h.title).toBe('Your cards');
        expect(h.steps).toEqual([]);
        expect(h.note).toBe('You can make up to 2 cards. To make one more, press "Add another card". To change a card, press the pencil on it. You can do both until picks close.');
        expect(propHowToPlay({ ...open, mode: 'list', maxCards: 2, ownCards: 1, isFree: false, costLabel: '$5' }).note)
            .toContain('press "Buy another card ($5)"');
    });

    it('the list, with every card the player can have: no another-card button is named', () => {
        const h = propHowToPlay({ ...open, mode: 'list', ownCards: 1 });
        expect(h.title).toBe('You are in');
        expect(h.steps).toEqual([]);
        expect(h.note).toContain('press the pencil');
        expect(h.note).not.toContain('another card');
        // The same in `new` mode: no step tells them to submit a card.
        expect(propHowToPlay({ ...open, mode: 'new', ownCards: 1 })).toEqual(h);
    });

    it('a change to a card names Save Changes and Cancel, not the submit buttons', () => {
        const h = propHowToPlay({ ...open, mode: 'edit', maxCards: 2, ownCards: 1 });
        expect(h.title).toBe('Change your card');
        expect(h.steps).toEqual(['Change any answer.', 'Press "Save Changes".']);
        expect(h.note).toContain('press "Cancel"');
        expect(JSON.stringify(h)).not.toMatch(/Submit card|another card/);
    });

    it('a viewed card names Edit Picks and Close View only', () => {
        const h = propHowToPlay({ ...open, mode: 'view', maxCards: 2, ownCards: 1 });
        expect(h.steps).toEqual([]);
        expect(h.note).toBe('To change it, press "Edit Picks". To close it, press "Close View".');
    });

    it('closed picks, and a pool with no questions, give no steps in any mode', () => {
        for (const mode of ['list', 'new', 'edit', 'view'] as const) {
            expect(propHowToPlay({ ...open, mode, picksClosed: true })).toEqual({
                title: 'Picks are closed', steps: [],
                note: 'No card can be added or changed now. The scores are in the leaderboard below.',
            });
            expect(propHowToPlay({ ...open, mode, hasQuestions: false }).steps).toEqual([]);
        }
    });
});
