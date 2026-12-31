// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

vi.mock('../../../services/dbService', () => ({ dbService: {} }));
vi.mock('../index', () => ({}));
vi.mock('../../../utils/serverClock', () => ({ now: () => Date.now() }));
vi.mock('../steps/StepPayouts', () => ({ StepPayouts: () => null }));
vi.mock('./MultiEntryFields', () => ({ MultiEntryFields: () => null }));

import { StepPlayoffDetails } from './CreatePlayoffPool';
import { playoffWizardSchema, toLocalInputValue } from './playoffLock';
import { FIRST_PLAYOFF_KICKOFF_MS } from '../../../config/playoffSchedule';

function Harness({ lockDate }: { lockDate: string }) {
  const methods = useForm({ resolver: zodResolver(playoffWizardSchema() as any), defaultValues: { lockDate } });
  return <FormProvider {...methods}><StepPlayoffDetails /><button onClick={() => void methods.trigger('lockDate')}>Check</button></FormProvider>;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the lock box on the Playoff details step', () => {
  it('tells the commissioner why a time after the first kickoff is refused', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS - 86_400_000);
    render(<Harness lockDate={toLocalInputValue(new Date(FIRST_PLAYOFF_KICKOFF_MS + 60_000))} />);
    expect(screen.queryByText(/Picks must lock by/)).toBeNull();
    fireEvent.click(screen.getByText('Check'));
    expect(await screen.findByText('Picks must lock by the first Wild Card kickoff: Sat, Jan 16 at 4:30 PM ET.')).toBeTruthy();
  });

  it.each([
    ['five minutes before the kickoff: the kickoff', -5, 0],
    ['a day before: ten minutes from now', -1440, -1430],
    ['after it: ten minutes from now', 5, 15],
  ])('the earliest choice, %s', (_when, nowMin, minMin) => {
    vi.spyOn(Date, 'now').mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS + nowMin * 60_000);
    render(<Harness lockDate="" />);
    expect((document.getElementById('lockDate') as HTMLInputElement).min)
      .toBe(toLocalInputValue(new Date(FIRST_PLAYOFF_KICKOFF_MS + minMin * 60_000)));
  });

  it('takes a later time on a form left open past the kickoff', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS - 60_000);
    render(<Harness lockDate={toLocalInputValue(new Date(FIRST_PLAYOFF_KICKOFF_MS + 3_600_000))} />);
    expect((document.getElementById('lockDate') as HTMLInputElement).max).toBe('');
    fireEvent.click(screen.getByText('Check'));
    await screen.findByText(/^Picks must lock by/);
    clock.mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.queryByText(/^Picks must lock by/)).toBeNull());
  });
});
