// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

/**
 * PLAN-PROPS-AI-GRADE-ASSIST, client half. Claude's proposals are shown; NO
 * grade is written until the commissioner presses "Use this answer" AND
 * confirms. Cancelling the confirm writes nothing. There is no "accept all".
 */

const h = vi.hoisted(() => ({
    gradeProp: vi.fn(async () => undefined),
    setPropQuestionState: vi.fn(async () => undefined),
    setPropTiebreakerResult: vi.fn(async () => undefined),
    suggestPropGrades: vi.fn(),
    confirm: vi.fn(async () => true),
}));

vi.mock('../../services/dbService', () => ({
    dbService: {
        subscribeToAllPropCards: (_id: string, cb: (cards: unknown[]) => void) => { cb([]); return () => undefined; },
        gradeProp: h.gradeProp,
        setPropQuestionState: h.setPropQuestionState,
        setPropTiebreakerResult: h.setPropTiebreakerResult,
        suggestPropGrades: h.suggestPropGrades,
    },
}));
vi.mock('../ui/Toast', () => ({
    useToast: () => ({ confirm: h.confirm, success: vi.fn(), error: vi.fn() }),
}));

import { PropGradingDashboard } from './PropGradingDashboard';

const pool = {
    id: 'p1',
    type: 'SQUARES',
    isLocked: true,
    props: {
        enabled: true,
        cost: 5,
        questions: [
            { id: 'q1', text: 'Who wins?', options: ['Chiefs', 'Eagles'], points: 1 },
            { id: 'q2', text: 'Sacks over 4.5?', options: ['Over', 'Under'], points: 1 },
        ],
    },
} as any;

beforeEach(() => {
    vi.clearAllMocks();
    h.confirm.mockResolvedValue(true);
    h.suggestPropGrades.mockResolvedValue({
        gameStatus: 'Final',
        suggestions: [
            { questionId: 'q1', optionIndex: 0, confidence: 'high', reason: 'Chiefs 24, Eagles 17.' },
            { questionId: 'q2', optionIndex: null, confidence: 'low', reason: 'Sacks are not in the box score.' },
        ],
    });
});
afterEach(cleanup);

async function askClaude() {
    render(<PropGradingDashboard gameState={pool} picksClosed={true} />);
    fireEvent.click(screen.getByRole('button', { name: /Suggest answers with Claude/ }));
    await screen.findByTestId('suggestion-q1');
}

describe('AI grading help on the grading screen', () => {
    it('showing suggestions writes no grade', async () => {
        await askClaude();
        expect(h.suggestPropGrades).toHaveBeenCalledWith('p1');
        expect(screen.getByTestId('suggestion-q1').textContent).toContain('Chiefs');
        expect(screen.getByTestId('suggestion-q2').textContent).toContain('could not tell');
        expect(h.gradeProp).not.toHaveBeenCalled();
        expect(h.setPropQuestionState).not.toHaveBeenCalled();
        expect(h.confirm).not.toHaveBeenCalled();
    });

    it('offers no button for a question Claude could not settle, and no accept-all', async () => {
        await askClaude();
        expect(screen.getAllByRole('button', { name: 'Use this answer' })).toHaveLength(1);
        expect(screen.queryByRole('button', { name: /all/i })).toBeNull();
    });

    it('"Use this answer" grades only after the commissioner confirms', async () => {
        await askClaude();
        fireEvent.click(screen.getByRole('button', { name: 'Use this answer' }));
        await waitFor(() => expect(h.gradeProp).toHaveBeenCalledTimes(1));
        expect(h.confirm).toHaveBeenCalledTimes(1);
        expect(h.gradeProp).toHaveBeenCalledWith('p1', 'q1', 0);
    });

    it('cancelling the confirm writes nothing', async () => {
        h.confirm.mockResolvedValue(false);
        await askClaude();
        fireEvent.click(screen.getByRole('button', { name: 'Use this answer' }));
        await waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1));
        expect(h.gradeProp).not.toHaveBeenCalled();
    });

    it('the ask button is off while picks are open', () => {
        render(<PropGradingDashboard gameState={pool} picksClosed={false} />);
        const btn = screen.getByRole('button', { name: /Suggest answers with Claude/ }) as HTMLButtonElement;
        expect(btn.disabled).toBe(true);
    });
});
