// @vitest-environment jsdom
//
// WHY jsdom: the three defects this guards were all in what the commissioner
// could TYPE and CLICK on the Props wizard's setup step (Kevin, 2026-12-04):
// a second answer could not be typed for a question, the question library was
// not on the step, and the teams and lock time had to be typed by hand.

import { useEffect } from 'react';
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
// The server-corrected clock. A test moves it forward with `clock.ms`.
const clock = vi.hoisted(() => ({ ms: 0 }));
vi.mock('../../../utils/serverClock', () => ({ now: () => clock.ms }));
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

afterEach(() => { cleanup(); vi.useRealTimers(); });
beforeEach(() => { clock.ms = NOW; fetchGamesOn.mockReset(); getPropSeeds.mockReset(); getPropSeeds.mockResolvedValue([]); });

let form: UseFormReturn<Record<string, unknown>>;
function Harness(props: { questions?: unknown[] }) {
  const made = useForm<Record<string, unknown>>({
    defaultValues: {
      homeTeam: '', awayTeam: '', lockDate: '', pickedGame: null, lockChoice: '5',
      props: { cost: 0, maxCards: 1, payouts: [100], questions: props.questions ?? [] },
    },
  });
  useEffect(() => { form = made; }, [made]);
  return <FormProvider {...made}><StepPropsSetup /></FormProvider>;
}

const KICKOFF = new Date(2026, 11, 6, 13, 0).getTime();
const game = (over: Partial<ScheduleGame> = {}): ScheduleGame => ({
  id: '401', league: 'nfl', kickoff: KICKOFF, homeTeam: 'Detroit Lions', awayTeam: 'Green Bay Packers',
  homeAbbr: 'DET', awayAbbr: 'GB', homeLogo: '', awayLogo: '', state: 'pre', ...over,
});
const seed = (id: string, text: string, options: string[], category = 'Game'): PropSeed =>
  ({ id, text, options, category, createdAt: 1 });

describe('the answers of a question', () => {
  const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

  it('have one box each, two to start, and each box keeps what is typed', () => {
    render(<Harness questions={[{ text: 'Coin toss?', options: [] }]} />);
    expect(screen.getAllByLabelText(/^Answer \d+$/).length).toBe(2);

    fireEvent.change(box('Answer 1'), { target: { value: 'Heads' } });
    fireEvent.change(box('Answer 2'), { target: { value: 'Tails ' } });
    expect(box('Answer 1').value).toBe('Heads');
    expect(box('Answer 2').value).toBe('Tails ');
    expect(form.getValues('props.questions.0.options')).toEqual(['Heads', 'Tails']);
  });

  it('take a comma, a space and more than one word in an answer', () => {
    render(<Harness questions={[{ text: 'Rushing yards?', options: [] }]} />);
    fireEvent.change(box('Answer 1'), { target: { value: '1,000 yards or more' } });
    fireEvent.change(box('Answer 2'), { target: { value: 'Under 1,000 yards' } });
    expect(box('Answer 1').value).toBe('1,000 yards or more');
    expect(form.getValues('props.questions.0.options')).toEqual(['1,000 yards or more', 'Under 1,000 yards']);
  });

  it('"+ Add answer" gives a third box, up to ten; Remove takes one away, down to two', () => {
    render(<Harness questions={[{ text: 'Q?', options: ['A', 'B'] }]} />);
    expect(box('Answer 1').value).toBe('A');
    expect((screen.getByRole('button', { name: 'Remove answer 1' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '+ Add answer' }));
    fireEvent.change(box('Answer 3'), { target: { value: 'C' } });
    expect(form.getValues('props.questions.0.options')).toEqual(['A', 'B', 'C']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove answer 2' }));
    expect(form.getValues('props.questions.0.options')).toEqual(['A', 'C']);
    expect(box('Answer 2').value).toBe('C');

    for (let n = 3; n <= 10; n++) fireEvent.click(screen.getByRole('button', { name: '+ Add answer' }));
    expect(screen.getAllByLabelText(/^Answer \d+$/).length).toBe(10);
    expect((screen.getByRole('button', { name: '+ Add answer' }) as HTMLButtonElement).disabled).toBe(true);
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
    expect(screen.getAllByLabelText(/^Answer \d+$/).map((el) => (el as HTMLInputElement).value)).toEqual(['0-1', '2-3', '4 or more']);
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
    expect(form.getValues('pickedGame')).toEqual({ id: '401', kickoff: KICKOFF , league: 'nfl' });
    // The exact instant, as a number: text has no time zone (codex r1).
    expect(form.getValues('lockDate')).toBe(KICKOFF - 5 * 60_000);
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
    expect(form.getValues('lockDate')).toBe(KICKOFF - 60 * 60_000);
    await act(async () => { fireEvent.change(choice, { target: { value: '1' } }); });
    expect(form.getValues('lockDate')).toBe(KICKOFF - 60_000);
    await act(async () => { fireEvent.change(choice, { target: { value: '0' } }); });
    expect(form.getValues('lockDate')).toBe(KICKOFF);

    await act(async () => { fireEvent.change(choice, { target: { value: 'custom' } }); });
    // The typed box takes text: the time the choice had set, as text.
    expect((document.getElementById('lockDate') as HTMLInputElement).value).toBe(toLocalInputValue(new Date(KICKOFF)));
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
    expect((document.getElementById('lockDate') as HTMLInputElement).value).toBe(toLocalInputValue(new Date(KICKOFF - 5 * 60_000)));
  });

  // codex r1: a game 3 minutes away defaulted to "5 minutes before", a time
  // that had passed. The warning was only text, and Next still went on.
  it('a game minutes away gets a choice that is still open, and the passed ones are off', async () => {
    render(<Harness />);
    await findAndPick(game({ kickoff: NOW + 3 * 60_000 }));
    expect(form.getValues('lockChoice')).toBe('1');
    expect(form.getValues('lockDate')).toBe(NOW + 2 * 60_000);
    const choice = document.getElementById('props-lock-choice') as HTMLSelectElement;
    const off = [...choice.options].filter((o) => o.disabled).map((o) => o.value);
    expect(off).toEqual(['5', '15', '30', '60']);
    expect(screen.getByTestId('props-lock-at').textContent).not.toContain('has passed');
  });

  it('a chosen time that has passed stores no lock time, so the step cannot be left with it', async () => {
    render(<Harness />);
    await findAndPick(game({ kickoff: NOW + 3 * 60_000 }));
    const choice = document.getElementById('props-lock-choice') as HTMLSelectElement;
    await act(async () => { fireEvent.change(choice, { target: { value: '15' } }); });
    expect(form.getValues('lockDate')).toBe('');
    expect(screen.getByTestId('props-lock-at').textContent).toContain('has passed');
  });

  // codex r2: with no key pressed the step did not draw again, so a lock time
  // that passed while the screen sat open stayed on the form and Next went on.
  it('a lock time that passes while the screen sits open is taken off the form', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    render(<Harness />);
    await findAndPick(game({ kickoff: NOW + 3 * 60_000 }));
    expect(form.getValues('lockDate')).toBe(NOW + 2 * 60_000);

    clock.ms = NOW + 2 * 60_000 + 1;
    await act(async () => { vi.advanceTimersByTime(15_000); });

    expect(form.getValues('lockDate')).toBe('');
    expect(screen.getByTestId('props-lock-at').textContent).toContain('has passed');
  });
});
