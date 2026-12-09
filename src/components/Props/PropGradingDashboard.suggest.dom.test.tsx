// @vitest-environment jsdom
// AI grading help on the Grading tab (PLAN-PROPS-AI-GRADE-SUGGEST §2.3 and §3).
//
// THE HUMAN-CLICK BOUNDARY is the point of this file: when suggestions arrive,
// after a rerender and after a remount, `gradeProp` has been called ZERO
// times. One press of Accept calls it exactly once, for that one question.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';

const db = vi.hoisted(() => ({
    subscribeToAllPropCards: vi.fn(() => () => {}),
    gradeProp: vi.fn(async () => undefined),
    setPropQuestionState: vi.fn(async () => undefined),
    setPropTiebreakerResult: vi.fn(async () => undefined),
    suggestPropGrades: vi.fn(),
}));
const toast = vi.hoisted(() => ({ confirm: vi.fn(async () => true), error: vi.fn(), success: vi.fn(), info: vi.fn() }));
const search = vi.hoisted(() => ({
    games: null as null | { id: string; homeTeam: string; awayTeam: string }[],
    initialDate: undefined as string | null | undefined,
    find: vi.fn(async () => undefined),
    clear: vi.fn(),
}));

vi.mock('../../services/dbService', () => ({ dbService: db }));
vi.mock('../ui/Toast', () => ({ useToast: () => toast }));
vi.mock('../../hooks/useScheduleSearch', () => ({
    useScheduleSearch: (_league: string, _now: unknown, initialDate?: string | null) => {
        search.initialDate = initialDate;
        return { league: 'nfl', setLeague: vi.fn(), date: initialDate || '2027-02-14', setDate: vi.fn(), games: search.games, loading: false, error: null, find: search.find, clear: search.clear, hasStarted: () => true };
    },
}));

import { PropGradingDashboard } from './PropGradingDashboard';
import type { GameState } from '../../types';

afterEach(cleanup);
beforeEach(() => {
    vi.clearAllMocks();
    search.games = null;
    db.gradeProp.mockResolvedValue(undefined);
});

const FP = (c: string) => c.repeat(64);
const QUESTIONS = [
    { id: 'q_win', text: 'Who wins?', options: ['Chiefs', 'Eagles'], points: 1 },
    { id: 'q_first', text: 'First score?', options: ['TD', 'FG', 'Safety'], points: 3 },
    { id: 'q_toss', text: 'Coin toss?', options: ['Heads', 'Tails'], points: 1 },
];
const poolWith = (questions: unknown[] = QUESTIONS, over: Record<string, unknown> = {}) => ({
    id: 'pool1', type: 'PROPS', isLocked: true, gameId: '401772988', homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles',
    props: { enabled: true, cost: 0, maxCards: 1, questions },
    ...over,
}) as unknown as GameState;

const RESULT = {
    game: { id: '401772988', linked: true, away: 'Philadelphia Eagles', home: 'Kansas City Chiefs', awayScore: '24', homeScore: '27' },
    teamsMatch: true,
    tooLong: [],
    runsLeft: 4,
    suggestions: [
        { questionId: 'q_win', optionIndex: 0, confidence: 'high', reason: 'Final score 27-24.', fingerprint: FP('a'), text: QUESTIONS[0].text, options: QUESTIONS[0].options },
        { questionId: 'q_first', optionIndex: 1, confidence: 'low', reason: 'First scoring play looks like a field goal.', fingerprint: FP('b'), text: QUESTIONS[1].text, options: QUESTIONS[1].options },
        { questionId: 'q_toss', optionIndex: null, confidence: 'low', reason: 'Not in the facts.', fingerprint: FP('c'), text: QUESTIONS[2].text, options: QUESTIONS[2].options },
    ],
};

const pressSuggest = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Suggest answers with AI' }));
    await waitFor(() => expect(screen.getByTestId('prop-grade-game-read')).toBeTruthy());
};

describe('the button', () => {
    it('is off with a reason while picks are open, and when every question is graded', () => {
        const { unmount } = render(<PropGradingDashboard gameState={poolWith()} picksClosed={false} />);
        expect((screen.getByRole('button', { name: 'Suggest answers with AI' }) as HTMLButtonElement).disabled).toBe(true);
        expect(screen.getByTestId('prop-grade-blocked').textContent).toMatch(/Picks are still open/);
        unmount();
        render(<PropGradingDashboard gameState={poolWith(QUESTIONS.map((q) => ({ ...q, correctOption: 0 })))} picksClosed />);
        expect(screen.getByTestId('prop-grade-blocked').textContent).toMatch(/Every question is graded/);
    });

    it('a pool with no stored game asks for the game first, then sends the picked game id', async () => {
        search.games = [{ id: '401000777', homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles' }];
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, game: { ...RESULT.game, linked: false } }); // this pool stores no game
        render(<PropGradingDashboard gameState={poolWith(QUESTIONS, { gameId: undefined, lockDate: new Date(2027, 1, 14, 18, 30).getTime() })} picksClosed />);
        expect(search.initialDate).toBe('2027-02-14'); // the date box starts on the pool's lock day
        expect(screen.getByTestId('prop-grade-blocked').textContent).toMatch(/Pick the game first/);
        fireEvent.click(within(screen.getByTestId('prop-grade-game-list')).getByRole('button', { name: 'Philadelphia Eagles at Kansas City Chiefs' }));
        // The day stays with the picked game: two teams can meet twice.
        expect(screen.getByTestId('prop-grade-picked-game').textContent).toMatch(/Philadelphia Eagles at Kansas City Chiefs, 2027-02-14/);
        await pressSuggest();
        expect(db.suggestPropGrades).toHaveBeenCalledWith('pool1', '401000777');
    });

    it('a pool that stores a game id uses it and shows no picker', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        expect(screen.queryByLabelText('Game day')).toBeNull();
        await pressSuggest();
        expect(db.suggestPropGrades).toHaveBeenCalledWith('pool1', '401772988');
    });

    it("shows the server's refusal, with the provider's reason", async () => {
        db.suggestPropGrades.mockRejectedValue({ code: 'functions/unavailable', message: 'The AI service is not available right now. Grade by hand, or try again later.', details: { reason: 'BILLING_ERROR' } });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        fireEvent.click(screen.getByRole('button', { name: 'Suggest answers with AI' }));
        await waitFor(() => expect(screen.getByTestId('prop-grade-error').textContent).toBe('The AI service is not available right now. Grade by hand, or try again later. Reason: BILLING_ERROR'));
        expect(db.gradeProp).not.toHaveBeenCalled();
    });
});

describe('what the commissioner reads', () => {
    it('says which day the game that was read was played', async () => {
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, game: { ...RESULT.game, date: new Date(2027, 1, 14, 18, 30).toISOString() } });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        expect(screen.getByTestId('prop-grade-game-read').textContent).toMatch(/\(final\), played Feb 14, 2027/);
    });

    it('the game that was read, each suggestion with its reason, and "could not tell"', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        expect(screen.getByTestId('prop-grade-game-read').textContent).toMatch(/Read: Philadelphia Eagles 24, Kansas City Chiefs 27 \(final\)/);
        expect(screen.getByText(/Runs left for this pool: 4/)).toBeTruthy();
        const win = screen.getByTestId('ai-suggestion-q_win');
        expect(win.textContent).toMatch(/AI suggests: Chiefs/);
        expect(win.textContent).toMatch(/High/);
        expect(win.textContent).toMatch(/Final score 27-24\./);
        expect(screen.getByTestId('ai-suggestion-q_first').textContent).toMatch(/AI suggests: FG.*Low — check/);
        const toss = screen.getByTestId('ai-suggestion-q_toss');
        expect(toss.textContent).toMatch(/AI could not tell from the box score\. Grade by hand\./);
        expect(within(toss).queryByRole('button')).toBeNull(); // nothing to accept
    });

    it('warns when the game read is not the pool\'s teams, and lists questions that were too long', async () => {
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, teamsMatch: false, tooLong: ['q_long'] });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        const read = screen.getByTestId('prop-grade-game-read');
        expect(within(read).getByRole('alert').textContent).toMatch(/not this pool's teams/);
        expect(read.textContent).toMatch(/1 question is too long for the AI\. Grade it by hand\./);
    });
});

describe('THE HUMAN-CLICK BOUNDARY', () => {
    it('suggestions arriving, a rerender and a remount grade nothing', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        const first = render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        expect(db.gradeProp).not.toHaveBeenCalled();
        first.rerender(<PropGradingDashboard gameState={poolWith([...QUESTIONS])} picksClosed />);
        first.rerender(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        expect(db.gradeProp).not.toHaveBeenCalled();
        first.unmount();
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        expect(db.gradeProp).not.toHaveBeenCalled();
        expect(db.setPropQuestionState).not.toHaveBeenCalled();
        // A remount starts with no suggestions: they are never stored.
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
    });

    it('one press of Accept grades that one question, with that answer and that fingerprint', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_first')).getByRole('button', { name: 'Accept: FG' }));
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(1));
        expect(db.gradeProp).toHaveBeenCalledWith('pool1', 'q_first', 1, { fingerprint: FP('b'), gameId: '401772988', linked: true });
        // The accepted row is spent; the others are untouched and ungraded.
        await waitFor(() => expect(screen.queryByTestId('ai-suggestion-q_first')).toBeNull());
        expect(screen.getByTestId('ai-suggestion-q_win')).toBeTruthy();
        expect(db.gradeProp).toHaveBeenCalledTimes(1);
        expect(toast.confirm).not.toHaveBeenCalled();
    });

    it('a refused Accept shows the server\'s words and removes the row', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        db.gradeProp.mockRejectedValueOnce({ code: 'functions/failed-precondition', message: 'This question changed. Check it again.' });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_win')).getByRole('button', { name: 'Accept: Chiefs' }));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This question changed. Check it again.'));
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
    });

    it('a manual grade still asks first and sends no fingerprint', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(screen.getByRole('button', { name: 'Eagles' })); // overrule the AI on "Who wins?"
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(1));
        expect(toast.confirm).toHaveBeenCalledTimes(1);
        expect(db.gradeProp).toHaveBeenCalledWith('pool1', 'q_win', 1);
    });
});

describe('a suggestion is about one game and one wording', () => {
    const noGame = () => poolWith(QUESTIONS, { gameId: undefined });
    const pickGame = (name: string) => fireEvent.click(within(screen.getByTestId('prop-grade-game-list')).getByRole('button', { name }));

    it('choosing a different game takes every suggestion off the screen', async () => {
        search.games = [{ id: '401000777', homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles' }, { id: '401000888', homeTeam: 'Dallas Cowboys', awayTeam: 'New York Giants' }];
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, game: { ...RESULT.game, linked: false } }); // this pool stores no game
        render(<PropGradingDashboard gameState={noGame()} picksClosed />);
        pickGame('Philadelphia Eagles at Kansas City Chiefs');
        await pressSuggest();
        expect(screen.getByTestId('ai-suggestion-q_win')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Choose a different game' }));
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
        expect(screen.queryByTestId('prop-grade-game-read')).toBeNull();
        expect(screen.queryByRole('button', { name: /^Accept:/ })).toBeNull();
        expect(db.gradeProp).not.toHaveBeenCalled();
    });

    it('an answer for one pool never shows on another pool with the same questions', async () => {
        search.games = [{ id: '401000777', homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles' }];
        let answer: (r: unknown) => void = () => undefined;
        db.suggestPropGrades.mockImplementationOnce(() => new Promise((ok) => { answer = ok; }));
        const view = render(<PropGradingDashboard gameState={noGame()} picksClosed />);
        pickGame('Philadelphia Eagles at Kansas City Chiefs');
        fireEvent.click(screen.getByRole('button', { name: 'Suggest answers with AI' }));
        await waitFor(() => expect(db.suggestPropGrades).toHaveBeenCalledTimes(1));
        view.rerender(<PropGradingDashboard gameState={{ ...noGame(), id: 'pool2' }} picksClosed />);
        await act(async () => { answer({ ...RESULT, game: { ...RESULT.game, linked: false } }); });
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
        expect(screen.queryByTestId('prop-grade-game-read')).toBeNull();
        expect(screen.queryByTestId('prop-grade-picked-game')).toBeNull(); // the picked game was the other pool's
        expect(screen.queryByText(/Runs left for this pool/)).toBeNull();
    });

    it('a run that was charged and then failed shows the new count and blocks at zero', async () => {
        db.suggestPropGrades.mockRejectedValue({ code: 'functions/unavailable', message: 'The AI service is not available right now. Grade by hand, or try again later.', details: { reason: 'OVERLOADED', runsLeft: 0 } });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        fireEvent.click(screen.getByRole('button', { name: 'Suggest answers with AI' }));
        await waitFor(() => expect(screen.getByText(/Runs left for this pool: 0/)).toBeTruthy());
        expect(screen.getByTestId('prop-grade-blocked').textContent).toMatch(/used all its AI grading runs/);
        expect((screen.getByRole('button', { name: 'Suggest answers with AI' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('the last run is spent: a game change does not turn the button back on', async () => {
        search.games = [{ id: '401000777', homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles' }];
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, runsLeft: 0, game: { ...RESULT.game, linked: false } });
        render(<PropGradingDashboard gameState={noGame()} picksClosed />);
        pickGame('Philadelphia Eagles at Kansas City Chiefs');
        await pressSuggest();
        fireEvent.click(screen.getByRole('button', { name: 'Choose a different game' }));
        pickGame('Philadelphia Eagles at Kansas City Chiefs');
        expect(screen.getByTestId('prop-grade-blocked').textContent).toMatch(/used all its AI grading runs/);
        expect(screen.getByText(/Runs left for this pool: 0/)).toBeTruthy();
        expect((screen.getByRole('button', { name: 'Suggest answers with AI' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('a run that fails leaves no answer from the run before it', async () => {
        db.suggestPropGrades.mockResolvedValueOnce(RESULT).mockRejectedValueOnce({ code: 'functions/unavailable', message: 'The score feed did not answer. Try again in a minute.' });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(screen.getByRole('button', { name: 'Suggest answers with AI' }));
        await waitFor(() => expect(screen.getByTestId('prop-grade-error').textContent).toMatch(/did not answer/));
        expect(screen.queryByRole('button', { name: /^Accept:/ })).toBeNull();
        expect(screen.queryByTestId('prop-grade-game-read')).toBeNull();
    });

    it('on a pool that stores its game, a changed link takes every suggestion off', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        const view = render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        expect(screen.getByTestId('ai-suggestion-q_win')).toBeTruthy();
        view.rerender(<PropGradingDashboard gameState={poolWith(QUESTIONS, { gameId: '401000001' })} picksClosed />);
        expect(screen.queryByTestId('prop-grade-game-read')).toBeNull(); // the old game's score line goes too
        expect(screen.getByText(/Runs left for this pool: 4/)).toBeTruthy(); // the pool's count stays
        view.rerender(<PropGradingDashboard gameState={poolWith()} picksClosed />); // the link is put back
        expect(screen.queryByTestId('prop-grade-game-read')).toBeNull(); // the old answer does not come back
        view.rerender(<PropGradingDashboard gameState={poolWith(QUESTIONS, { gameId: '401000001' })} picksClosed />);
        expect(screen.queryByRole('button', { name: /^Accept:/ })).toBeNull();
        expect(screen.queryByTestId('ai-suggestion-q_toss')).toBeNull();
        expect(db.gradeProp).not.toHaveBeenCalled();
    });

    it('a link that is removed after the read takes every suggestion off', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        const view = render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        expect(screen.getByTestId('ai-suggestion-q_win')).toBeTruthy();
        view.rerender(<PropGradingDashboard gameState={poolWith(QUESTIONS, { gameId: undefined })} picksClosed />);
        expect(screen.queryByRole('button', { name: /^Accept:/ })).toBeNull();
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
    });

    it('a link that is added after the read takes every suggestion off', async () => {
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, game: { ...RESULT.game, linked: false } });
        search.games = [{ id: '401772988', homeTeam: 'Kansas City Chiefs', awayTeam: 'Philadelphia Eagles' }];
        const view = render(<PropGradingDashboard gameState={poolWith(QUESTIONS, { gameId: undefined })} picksClosed />);
        fireEvent.click(within(screen.getByTestId('prop-grade-game-list')).getByRole('button', { name: 'Philadelphia Eagles at Kansas City Chiefs' }));
        await pressSuggest();
        expect(screen.getByTestId('ai-suggestion-q_win')).toBeTruthy();
        view.rerender(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
    });

    it('while one Accept is saving, a second Accept sends nothing', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        let done: () => void = () => undefined;
        db.gradeProp.mockImplementationOnce(() => new Promise<undefined>((ok) => { done = () => ok(undefined); }));
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_win')).getByRole('button', { name: /^Accept:/ }));
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(1));
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_first')).getByRole('button', { name: /^Accept:/ }));
        expect(db.gradeProp).toHaveBeenCalledTimes(1);
        await act(async () => { done(); });
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_first')).getByRole('button', { name: /^Accept:/ }));
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(2));
    });

    it('a hand grade confirmed after an Accept finished is saved; one confirmed during it says so', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        let done: () => void = () => undefined;
        db.gradeProp.mockImplementationOnce(() => new Promise<undefined>((ok) => { done = () => ok(undefined); }));
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_win')).getByRole('button', { name: /^Accept:/ }));
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(1));
        // Confirmed while the Accept is still saving: not sent, and it says why.
        fireEvent.click(screen.getByRole('button', { name: 'Tails' }));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Another change is still saving. Try again in a moment.'));
        expect(db.gradeProp).toHaveBeenCalledTimes(1);
        // The confirm box opens during the save, and is answered after it ends.
        let answer: (ok: boolean) => void = () => undefined;
        toast.confirm.mockImplementationOnce(() => new Promise<boolean>((r) => { answer = r; }));
        fireEvent.click(screen.getByRole('button', { name: 'Tails' }));
        await act(async () => { done(); });
        await act(async () => { answer(true); });
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(2));
        expect(db.gradeProp).toHaveBeenLastCalledWith('pool1', 'q_toss', 1);
    });

    it('an old Accept that fails late does not take a newer suggestion off', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        let failOld: (e: Error) => void = () => undefined;
        db.gradeProp.mockImplementationOnce(() => new Promise<undefined>((_ok, no) => { failOld = no; }));
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        fireEvent.click(within(screen.getByTestId('ai-suggestion-q_win')).getByRole('button', { name: /^Accept:/ }));
        await waitFor(() => expect(db.gradeProp).toHaveBeenCalledTimes(1));
        await pressSuggest(); // a new run, while the old Accept is still out
        await waitFor(() => expect(db.suggestPropGrades).toHaveBeenCalledTimes(2));
        await act(async () => { failOld(new Error('late')); });
        expect(screen.getByTestId('ai-suggestion-q_win')).toBeTruthy();
    });

    it('a row is not drawn when the server read another wording than the screen has', async () => {
        const serverSaw = { ...RESULT.suggestions[0], text: 'Who wins the SECOND HALF?' };
        db.suggestPropGrades.mockResolvedValue({ ...RESULT, suggestions: [serverSaw, RESULT.suggestions[1]] });
        render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
        expect(screen.getByTestId('ai-suggestion-q_first')).toBeTruthy();
    });
});

describe('a suggestion follows its question', () => {
    it('goes away when the question is graded or reworded in the pool, and does not come back when the grade is cleared', async () => {
        db.suggestPropGrades.mockResolvedValue(RESULT);
        const view = render(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        await pressSuggest();
        const graded = [{ ...QUESTIONS[0], correctOption: 1 }, { ...QUESTIONS[1], text: 'First score of the second half?' }, QUESTIONS[2]];
        view.rerender(<PropGradingDashboard gameState={poolWith(graded)} picksClosed />);
        await waitFor(() => expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull());
        expect(screen.queryByTestId('ai-suggestion-q_first')).toBeNull();
        expect(screen.getByTestId('ai-suggestion-q_toss')).toBeTruthy();
        // The grade is cleared and the wording put back: the old suggestions stay gone.
        view.rerender(<PropGradingDashboard gameState={poolWith()} picksClosed />);
        expect(screen.queryByTestId('ai-suggestion-q_win')).toBeNull();
        expect(screen.queryByTestId('ai-suggestion-q_first')).toBeNull();
        expect(db.gradeProp).not.toHaveBeenCalled();
    });
});
