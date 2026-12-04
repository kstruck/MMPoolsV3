// @vitest-environment jsdom
//
// WHY jsdom: the three defects this guards were all in what the commissioner
// could TYPE and CLICK on the Props wizard's setup step (Kevin, 2026-12-04):
// a comma could not be typed in an Options box, the question library was not
// on the step, and the teams and lock time had to be typed by hand.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor, act } from '@testing-library/react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import type { ScheduleGame, ScheduleLeague } from '../../../services/espnSchedule';
import type { PropSeed } from '../../../types';

const fetchGamesOn = vi.fn<(league: ScheduleLeague, date: string) => Promise<ScheduleGame[]>>();
vi.mock('../../../services/espnSchedule', async (original) => ({
  ...(await original<typeof import('../../../services/espnSchedule')>()),
  fetchGamesOn: (league: ScheduleLeague, date: string) => fetchGamesOn(league, date),
}));
const NOW = new Date(2026, 11, 4, 9, 0).getTime();
vi.mock('../../../utils/serverClock', () => ({ now: () => NOW }));
const getPropSeeds = vi.fn<() => Promise<PropSeed[]>>();
vi.mock('../../../services/dbService', () => ({ dbService: { getPropSeeds: () => getPropSeeds() } }));
// The `?` beside a label opens the help panel, which needs its own providers.
vi.mock('../../ui/HelpTip', () => ({ HelpTip: () => null }));
// The step lives in the wizard's file. The shell, the launch step and the
// type gate beside it reach for Firebase and are not under test here.
vi.mock('../index', () => ({
  WizardShell: () => null, StepBasics: () => null, StepFeeAndPayment: () => null,
  StepBranding: () => null, LaunchStep: () => null,
}));
vi.mock('../../PoolTypeGate', () => ({ PoolTypeGate: (p: { children: unknown }) => p.children }));
vi.mock('./StepPropsPayouts', () => ({ StepPropsPayouts: () => null }));

import { StepPropsSetup } from './CreatePropsPool';
import { toLocalInputValue } from './propsSetup';

afterEach(cleanup);
beforeEach(() => { fetchGamesOn.mockReset(); getPropSeeds.mockReset(); getPropSeeds.mockResolvedValue([]); });

let form: UseFormReturn<Record<string, unknown>>;
function Harness(props: { questions?: unknown[] }) {
  form = useForm<Record<string, unknown>>({
    defaultValues: {
      homeTeam: '', awayTeam: '', lockDate: '', pickedGame: null, lockChoice: '5',
      props: { cost: 0, maxCards: 1, payouts: [100], questions: props.questions ?? [] },
    },
  });
  return <FormProvider {...form}><StepPropsSetup /></FormProvider>;
}

const KICKOFF = new Date(2026, 11, 6, 13, 0).getTime();
const game = (over: Partial<ScheduleGame> = {}): ScheduleGame => ({
  id: '401', league: 'nfl', kickoff: KICKOFF, homeTeam: 'Detroit Lions', awayTeam: 'Green Bay Packers',
  homeAbbr: 'DET', awayAbbr: 'GB', homeLogo: '', awayLogo: '', state: 'pre', ...over,
});
const seed = (id: string, text: string, options: string[], category = 'Game'): PropSeed =>
  ({ id, text, options, category, createdAt: 1 });

describe('an Options box', () => {
  it('keeps a comma and a space as they are typed, and stores each answer', async () => {
    render(<Harness questions={[{ text: 'Coin toss?', options: [] }]} />);
    const box = screen.getByTestId('q-0-opts-input') as HTMLInputElement;

    fireEvent.change(box, { target: { value: 'Heads' } });
    fireEvent.change(box, { target: { value: 'Heads,' } });
    expect(box.value).toBe('Heads,');
    fireEvent.change(box, { target: { value: 'Heads, ' } });
    expect(box.value).toBe('Heads, ');
    fireEvent.change(box, { target: { value: 'Heads, Tails' } });
    expect(box.value).toBe('Heads, Tails');

    expect(form.getValues('props.questions.0.options')).toEqual(['Heads', 'Tails']);
    expect(screen.getByTestId('q-0-opts-count').textContent).toBe('2 answers: Heads · Tails');
  });

  it('takes an answer of more than one word', () => {
    render(<Harness questions={[{ text: 'First touchdown?', options: [] }]} />);
    const box = screen.getByTestId('q-0-opts-input') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'Jahmyr Gibbs, Josh Jacobs, No touchdown' } });
    expect(box.value).toBe('Jahmyr Gibbs, Josh Jacobs, No touchdown');
    expect(form.getValues('props.questions.0.options')).toEqual(['Jahmyr Gibbs', 'Josh Jacobs', 'No touchdown']);
  });

  it('starts from the stored answers of a question', () => {
    render(<Harness questions={[{ text: 'Coin toss?', options: ['Heads', 'Tails'] }]} />);
    expect((screen.getByTestId('q-0-opts-input') as HTMLInputElement).value).toBe('Heads, Tails');
  });
});

describe('the question library', () => {
  it('lists the seeds, and Add puts the prompt and its answers on the form', async () => {
    getPropSeeds.mockResolvedValue([
      seed('s1', 'Who wins the coin toss?', ['Heads', 'Tails']),
      seed('s2', 'Total field goals?', ['0-1', '2-3', '4 or more'], 'Kicking'),
    ]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('props-seed-list')).toBeTruthy());
    expect(screen.getByText('Who wins the coin toss?')).toBeTruthy();
    expect(screen.getByText('Total field goals?')).toBeTruthy();

    const addButtons = screen.getAllByRole('button', { name: 'Add' });
    expect(addButtons.length).toBe(2);
    await act(async () => { fireEvent.click(addButtons[1]); });

    expect(form.getValues('props.questions')).toEqual([
      { text: 'Total field goals?', options: ['0-1', '2-3', '4 or more'] },
    ]);
    expect((screen.getByTestId('q-0-opts-input') as HTMLInputElement).value).toBe('0-1, 2-3, 4 or more');
    // The same seed cannot be added a second time.
    expect(screen.getAllByRole('button', { name: 'Add' }).length).toBe(1);
    expect(screen.getByRole('button', { name: 'Added' })).toBeTruthy();
  });

  it('filters by category and by search text', async () => {
    getPropSeeds.mockResolvedValue([
      seed('s1', 'Who wins the coin toss?', ['Heads', 'Tails']),
      seed('s2', 'Total field goals?', ['0-1', '2-3'], 'Kicking'),
    ]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('props-seed-list')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Kicking' }));
    expect(screen.queryByText('Who wins the coin toss?')).toBeNull();
    expect(screen.getByText('Total field goals?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByLabelText('Search the question library'), { target: { value: 'coin' } });
    expect(screen.getByText('Who wins the coin toss?')).toBeTruthy();
    expect(screen.queryByText('Total field goals?')).toBeNull();
  });

  it('says so when the library is empty, and when it cannot be read', async () => {
    render(<Harness />);
    await waitFor(() => expect(screen.getByText('The library has no questions yet. Write your own below.')).toBeTruthy());
    cleanup();
    getPropSeeds.mockRejectedValue(new Error('offline'));
    render(<Harness />);
    await waitFor(() => expect(screen.getByText('The library has no questions yet. Write your own below.')).toBeTruthy());
  });
});

describe('the game and the lock time', () => {
  const findAndPick = async (g: ScheduleGame) => {
    fetchGamesOn.mockResolvedValue([g]);
    fireEvent.change(screen.getByLabelText('Game day'), { target: { value: '2026-12-06' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Find games' })); });
    await waitFor(() => expect(screen.getByTestId('props-game-list')).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByText(`${g.awayTeam} at ${g.homeTeam}`)); });
  };

  it('with no game picked, the teams and the lock time are typed', () => {
    render(<Harness />);
    expect(screen.getByLabelText('Home team')).toBeTruthy();
    expect(screen.getByLabelText('Away team')).toBeTruthy();
    expect(document.getElementById('lockDate')).toBeTruthy();
    expect(document.getElementById('props-lock-choice')).toBeNull();
  });

  it('a picked game fills both teams and locks 5 minutes before kickoff', async () => {
    render(<Harness />);
    await findAndPick(game());

    expect(form.getValues('homeTeam')).toBe('Detroit Lions');
    expect(form.getValues('awayTeam')).toBe('Green Bay Packers');
    expect(form.getValues('pickedGame')).toEqual({ id: '401', kickoff: KICKOFF });
    expect(form.getValues('lockDate')).toBe(toLocalInputValue(new Date(KICKOFF - 5 * 60_000)));
    expect(screen.getByTestId('props-picked-game').textContent).toContain('Green Bay Packers at Detroit Lions');
    // The team boxes and the typed time are gone: nothing is left to type.
    expect(screen.queryByLabelText('Home team')).toBeNull();
    expect(document.getElementById('lockDate')).toBeNull();
  });

  it('each lock choice moves the lock time; "A time I set" shows the box and keeps the time', async () => {
    render(<Harness />);
    await findAndPick(game());
    const choice = document.getElementById('props-lock-choice') as HTMLSelectElement;
    expect([...choice.options].map((o) => o.textContent)).toEqual([
      'At kickoff', '1 minute before kickoff', '5 minutes before kickoff', '15 minutes before kickoff',
      '30 minutes before kickoff', '1 hour before kickoff', 'A time I set',
    ]);

    await act(async () => { fireEvent.change(choice, { target: { value: '60' } }); });
    expect(form.getValues('lockDate')).toBe(toLocalInputValue(new Date(KICKOFF - 60 * 60_000)));
    await act(async () => { fireEvent.change(choice, { target: { value: '1' } }); });
    expect(form.getValues('lockDate')).toBe(toLocalInputValue(new Date(KICKOFF - 60_000)));
    await act(async () => { fireEvent.change(choice, { target: { value: '0' } }); });
    expect(form.getValues('lockDate')).toBe(toLocalInputValue(new Date(KICKOFF)));

    await act(async () => { fireEvent.change(choice, { target: { value: 'custom' } }); });
    expect(document.getElementById('lockDate')).toBeTruthy();
    expect(form.getValues('lockDate')).toBe(toLocalInputValue(new Date(KICKOFF)));
  });

  it('a game that has kicked off cannot be picked', async () => {
    render(<Harness />);
    fetchGamesOn.mockResolvedValue([game({ state: 'in' })]);
    fireEvent.change(screen.getByLabelText('Game day'), { target: { value: '2026-12-06' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Find games' })); });
    await waitFor(() => expect(screen.getByTestId('props-game-list')).toBeTruthy());
    const row = screen.getByText('Green Bay Packers at Detroit Lions').closest('button') as HTMLButtonElement;
    expect(row.disabled).toBe(true);
  });

  it('"Choose a different game" brings the search back and keeps what was filled', async () => {
    render(<Harness />);
    await findAndPick(game());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Choose a different game' })); });
    expect(form.getValues('pickedGame')).toBeNull();
    expect(screen.getByRole('button', { name: 'Find games' })).toBeTruthy();
    expect((screen.getByLabelText('Home team') as HTMLInputElement).value).toBe('Detroit Lions');
  });

  it('says so when the chosen lock time has passed', async () => {
    render(<Harness />);
    // Kickoff 3 minutes after "now": 5 minutes before it is in the past.
    await findAndPick(game({ kickoff: NOW + 3 * 60_000 }));
    expect(screen.getByTestId('props-lock-at').textContent).toContain('has passed');
  });
});
