// What the Side Hustle pages show, as pure functions (PLAN-SIDE-HUSTLE-READY,
// PR 2). The leaderboard, the grading screen and the card form each had their
// own sum, and all three ignored `points` caps and `void`; ties were ordered by
// the LOWEST tiebreaker guess. Everything here goes through the shared rules
// (`shared/propsRules.ts`) the server scores with.
import {
    propPayoutsProblem,
    propPoints,
    propQuestionGraded,
    propQuestionId,
    rankPropCards,
    scorePropCard,
    type PropQuestionLike,
} from '@shared/propsRules';

// The payout rule is the shared one: the create schema uses it too.
export { propPayoutsProblem };

/** "Free" for a pool with no entry fee, else the dollar amount. Never "$0", never a made-up $5. */
export function propCostLabel(cost: unknown): string {
    const value = typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? cost : 0;
    return value === 0 ? 'Free' : `$${value.toLocaleString()}`;
}

/** The entry-fee line: "Free", or "$5 per card". */
export function propEntryFeeLine(cost: unknown): string {
    const label = propCostLabel(cost);
    return label === 'Free' ? label : `${label} per card`;
}

/** The most a card can score: the points of every question that is not void. */
export function propTotalPoints(questions: readonly PropQuestionLike[]): number {
    return questions.reduce((sum, q) => sum + (q.void === true ? 0 : propPoints(q.points)), 0);
}

/** How many graded questions a card got right. A void question counts for nobody. */
export function propCorrectCount(answers: unknown, questions: readonly PropQuestionLike[]): number {
    const given = (answers && typeof answers === 'object' ? answers : {}) as Record<string, unknown>;
    let correct = 0;
    for (const question of questions) {
        const id = propQuestionId(question);
        if (id !== null && propQuestionGraded(question) && given[id] === question.correctOption) correct++;
    }
    return correct;
}

/** Every question is graded or void, and there is at least one question. */
export function propAllGraded(questions: readonly PropQuestionLike[]): boolean {
    return questions.length > 0 && questions.every((q) => q.void === true || typeof q.correctOption === 'number');
}

export interface PropBoardRow<T> {
    card: T;
    rank: number;
    score: number;
    correctCount: number;
    /** Distance from the actual tiebreaker, or null when it is not known or the card has none. */
    tiebreakerDiff: number | null;
}

/**
 * The leaderboard. Each card is scored from the questions as they are now, then
 * ranked by the shared rule: score, then closest to the actual tiebreaker once
 * the commissioner has set it; cards still level share a rank.
 */
export function buildPropLeaderboard<T extends { answers?: unknown; tiebreakerVal?: unknown }>(
    cards: readonly T[],
    questions: readonly PropQuestionLike[],
    actualTiebreaker: unknown,
): PropBoardRow<T>[] {
    const scored = cards.map((card) => ({
        card,
        score: scorePropCard(card.answers, questions),
        tiebreakerVal: card.tiebreakerVal,
    }));
    return rankPropCards(scored, actualTiebreaker).map((row) => ({
        card: row.card.card,
        rank: row.rank,
        score: row.card.score,
        correctCount: propCorrectCount(row.card.card.answers, questions),
        tiebreakerDiff: row.tiebreakerDiff,
    }));
}

/** Does the pool follow a game? Only then is the tiebreaker "total points in the game". */
export function propPoolHasGame(pool: { gameId?: unknown; homeTeam?: unknown; awayTeam?: unknown } | null | undefined): boolean {
    if (!pool) return false;
    const text = (v: unknown) => typeof v === 'string' && v.trim() !== '';
    return text(pool.gameId) || (text(pool.homeTeam) && text(pool.awayTeam));
}

/** What the tiebreaker box asks for. */
export function propTiebreakerPrompt(pool: { gameId?: unknown; homeTeam?: unknown; awayTeam?: unknown } | null | undefined): string {
    return propPoolHasGame(pool)
        ? 'Total points scored in the game (both teams combined).'
        : 'A number to break a tie. Your commissioner tells you what to guess. Closest to the real number wins the tie.';
}

/**
 * The scoreboard on the Overview tab starts CLOSED while picks are open, so the
 * entry card is the first thing on the page (Kevin, 2026-12-05). When picks
 * close the game is what a player looks at, so it starts open.
 */
export function propScoreboardStartsOpen(picksClosed: boolean): boolean {
    return picksClosed === true;
}

/** The title of the scoreboard bar: the two teams when both are known. */
export function propScoreboardTitle(pool: { homeTeam?: unknown; awayTeam?: unknown } | null | undefined): string {
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const away = text(pool?.awayTeam);
    const home = text(pool?.homeTeam);
    return away && home ? `Game scoreboard: ${away} at ${home}` : 'Game scoreboard';
}

/**
 * What the entry card shows now. The instructions follow it, so they name
 * only a button that is on the page (codex r1 to r5).
 *   list: the player's cards, no questions.
 *   new:  the questions of a card that is not entered yet.
 *   edit: the questions of a card the player changes.
 *   view: one card, read only.
 */
export type PropCardMode = 'list' | 'new' | 'edit' | 'view';

/** The card form's mode from its own state. */
export function propCardFormMode(state: { viewingCardId: string | null; editingCardId: string | null; showNewCardForm: boolean }): PropCardMode {
    if (state.viewingCardId) return 'view';
    if (!state.showNewCardForm) return 'list';
    return state.editingCardId ? 'edit' : 'new';
}

export interface PropHowToPlay {
    title: string;
    /** Numbered steps. Empty when there is nothing to do in order. */
    steps: string[];
    /** One line below the steps. */
    note: string;
}

/**
 * The instructions above the entry card. Players said they did not know what
 * to do on this page (Kevin, 2026-12-05). Each button named here is one the
 * card shows in that `mode`, so `isFree` and `costLabel` must come from the
 * same pool as the card.
 */
export function propHowToPlay(input: {
    mode: PropCardMode;
    picksClosed: boolean;
    signedIn: boolean;
    isFree: boolean;
    costLabel: string;
    maxCards: number;
    ownCards: number;
    hasQuestions: boolean;
}): PropHowToPlay {
    if (input.picksClosed) {
        return { title: 'Picks are closed', steps: [], note: 'No card can be added or changed now. The scores are in the leaderboard below.' };
    }
    if (!input.hasQuestions) {
        return { title: 'How to play', steps: [], note: 'The commissioner has not added questions yet. Come back later.' };
    }
    const maxCards = Number.isFinite(input.maxCards) && input.maxCards >= 1 ? Math.trunc(input.maxCards) : 1;
    const ownCards = input.signedIn ? Math.max(0, input.ownCards) : 0;
    const cards = maxCards === 1 ? 'You can make 1 card.' : `You can make up to ${maxCards} cards.`;

    if (input.mode === 'edit') {
        return {
            title: 'Change your card',
            steps: ['Change any answer.', 'Press "Save Changes".'],
            note: 'To keep the card as it was, press "Cancel". You can change a card until picks close.',
        };
    }
    if (input.mode === 'view') {
        return {
            title: 'You are looking at a card',
            steps: [],
            // "Close View" shows what was there before: the list, or a card
            // the player was in the middle of (codex r6). So no place is named.
            note: 'To change it, press "Edit Picks". To close it, press "Close View".',
        };
    }
    // A player with every card they can have is never told to make one, in
    // any mode but a change or a view (handled above).
    if (ownCards >= maxCards || (input.mode === 'list' && ownCards > 0)) {
        if (ownCards >= maxCards) {
            return {
                title: 'You are in',
                steps: [],
                note: `You have ${maxCards === 1 ? 'your card' : `all ${maxCards} of your cards`}. To change an answer, press the pencil on a card. You can do this until picks close.`,
            };
        }
        const another = input.isFree ? 'Add another card' : `Buy another card (${input.costLabel})`;
        return {
            title: 'Your cards',
            steps: [],
            note: `${cards} To make one more, press "${another}". To change a card, press the pencil on it. You can do both until picks close.`,
        };
    }
    // A new card. (`list` with no card is the same: the card form opens the
    // questions by itself when the player has no card.)
    const button = input.isFree ? 'Submit card' : `Purchase card (${input.costLabel})`;
    const steps = [
        ...(input.signedIn ? [] : ['Sign in, or make a free account.']),
        'Pick one answer for each question.',
        'Enter your tiebreaker number.',
        `Press "${button}".`,
        // That button opens a dialog; the card is entered only by the dialog's
        // own button, after the box is checked (codex r3).
        'Check the box, then press "Submit Prop Card".',
    ];
    const back = ownCards > 0 ? ' To go back to your cards, press "Cancel".' : '';
    return { title: 'How to make a card', steps, note: `${cards} You can change a card until picks close.${back}` };
}

/** The payout places as stored (`props.payouts`): percent of the pot by place. None stored means winner takes all. */
export function propPayoutPlaces(payouts: unknown): number[] {
    const list = Array.isArray(payouts)
        ? payouts.filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0)
        : [];
    return list.length > 0 && list.some((p) => p > 0) ? list : [100];
}

export interface PropPayoutShare<T> {
    card: T;
    rank: number;
    /** This card's share of the pot, in percent. */
    percent: number;
    /** This card's share in dollars, to the cent. */
    amount: number;
    /** How many cards share this rank. */
    tiedWith: number;
}

/**
 * Who is owed what. Cards level on a rank take as many places as there are
 * cards (as far as the places go) and split those places evenly: two cards
 * level on 1st with places 50/30/20 get 40% each, and the next card is 3rd.
 * Display only: entry fees move between players and the commissioner, never
 * through the platform.
 */
/**
 * The pot the winners share: every entry fee, less the charity donation when
 * the pool has one. The same sum as `PayoutSummaryCard` (whole dollars of
 * donation, rounded down), so the two cards never show different money
 * (codex r1).
 */
export function propNetPot(
  cost: unknown,
  cardCount: number,
  charity?: { enabled?: boolean; percentage?: number } | null,
): number {
  const fee = typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? cost : 0;
  const total = fee * Math.max(0, cardCount);
  const percent = charity?.enabled && typeof charity.percentage === 'number' && Number.isFinite(charity.percentage)
    ? Math.min(100, Math.max(0, charity.percentage))
    : 0;
  return total - Math.floor(total * (percent / 100));
}

/** True when the commissioner has entered the tiebreaker result. A cleared one (null) is not a result. */
export function propTiebreakerKnown(actual: unknown): actual is number {
  return typeof actual === 'number' && Number.isFinite(actual);
}

export function propPayoutShares<T>(
    rows: readonly { card: T; rank: number }[],
    payouts: unknown,
    pot: number,
): PropPayoutShare<T>[] {
    const places = propPayoutPlaces(payouts);
    const safePot = Number.isFinite(pot) && pot > 0 ? pot : 0;
    const shares: PropPayoutShare<T>[] = [];
    let position = 0;
    while (position < rows.length && position < places.length) {
        const rank = rows[position].rank;
        let end = position;
        while (end < rows.length && rows[end].rank === rank) end++;
        const tied = end - position;
        let percentTotal = 0;
        for (let place = position; place < end && place < places.length; place++) percentTotal += places[place];
        const percent = percentTotal / tied;
        if (percent > 0) {
            for (let i = position; i < end; i++) {
                shares.push({
                    card: rows[i].card,
                    rank,
                    percent,
                    amount: 0, // set below, in whole cents
                    tiedWith: tied,
                });
            }
        }
        position = end;
    }
    // Money in whole cents, and never more than the pot. Each share is
    // rounded DOWN; the cents that leaves are handed out one at a time from
    // the top. Rounding each share on its own could pay out a cent more than
    // the pot holds: $5 at 33.3 / 33.3 / 33.4 gave three shares of $1.67
    // (codex r3).
    const potCents = Math.round(safePot * 100);
    const percentPaid = shares.reduce((sum, share) => sum + share.percent, 0);
    // The total to pay is rounded to the nearest cent (never above the pot):
    // places that total 99.9993% (33.3331 three times, which the 100% check
    // allows) still pay the whole pot, not a cent less (codex r5).
    const toPay = Math.min(potCents, Math.round((potCents * percentPaid) / 100));
    const cents = shares.map((share) => Math.floor((potCents * share.percent) / 100 + 1e-6));
    let left = toPay - cents.reduce((sum, c) => sum + c, 0);
    for (let i = 0; left > 0 && shares.length > 0; i = (i + 1) % shares.length, left--) cents[i]++;
    shares.forEach((share, i) => { share.amount = cents[i] / 100; });
    return shares;
}

/**
 * What each PLACE pays when nobody is tied, by position: the same cents
 * `propPayoutShares` gives the winners, so the payout summary and the Winners
 * card never show different money. A 0% place pays 0.
 */
export function propPlaceAmounts(payouts: unknown, pot: number): number[] {
    const places = propPayoutPlaces(payouts);
    const amounts = places.map(() => 0);
    const rows = places.map((_, index) => ({ card: index, rank: index + 1 }));
    for (const share of propPayoutShares(rows, places, pot)) amounts[share.card] = share.amount;
    return amounts;
}

/** How many cards are paid, as "2 of 5". */
export function propPaidSummary(cards: readonly { isPaid?: boolean }[]): string {
    return `${cards.filter((c) => c.isPaid === true).length} of ${cards.length}`;
}
