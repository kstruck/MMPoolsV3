// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { PlayoffTeam } from '../../types';
import { playoffSeasonFor } from '@shared/playoffRules';

const save = vi.fn();
const getDoc = vi.fn();
vi.mock('../../firebase', () => ({ functions: {}, db: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => save }));
vi.mock('firebase/firestore', () => ({ doc: () => ({}), getDoc: () => getDoc() }));
vi.mock('../ui/Toast', () => ({ useToast: () => ({ confirm: async () => true }) }));
vi.mock('../../utils/logger', () => ({ logger: { error: vi.fn() } }));

import { PlayoffResultsManager } from './PlayoffResultsManager';

const teams = [{ id: 'SEA', name: 'Seahawks' }, { id: 'NE', name: 'Patriots' }] as unknown as PlayoffTeam[];
const RESULTS = { WILD_CARD: ['SEA'], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: ['SEA'] };
const stored = (extra: object) => {
  const data = { season: playoffSeasonFor(Date.now()), results: RESULTS, ...extra };
  getDoc.mockResolvedValue({ exists: () => true, data: () => data });
};
const open = async () => {
  render(<PlayoffResultsManager teams={teams} onClose={() => {}} />);
  return (await screen.findByLabelText('Super Bowl total points')) as HTMLInputElement;
};
const press = () => fireEvent.click(screen.getByRole('button', { name: /Update All Pools/ }));

describe('PlayoffResultsManager: the Super Bowl total', () => {
  beforeEach(() => { save.mockReset().mockResolvedValue({}); getDoc.mockReset(); });
  afterEach(cleanup);

  it('sends a typed total with the winners', async () => {
    stored({});
    const box = await open();
    expect(box.value).toBe('');
    fireEvent.change(box, { target: { value: '44' } });
    press();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ results: RESULTS, superBowlTotal: 44 }));
  });

  it('does not send a total the admin did not change, so a newer one from the feed stays', async () => {
    stored({ superBowlTotal: 42 });
    expect((await open()).value).toBe('42');
    press();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ results: RESULTS }));
  });

  it('saves the winners with no total while none is known', async () => {
    stored({ superBowlTotal: null });
    await open();
    press();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ results: RESULTS }));
  });

  it.each(['501', '4.5', '-3', '4e1', 'abc'])('refuses %s', async (typed) => {
    stored({});
    fireEvent.change(await open(), { target: { value: typed } });
    press();
    expect((await screen.findByRole('alert')).textContent).toContain('whole number from 0 to 500');
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses an emptied box, because the server would keep the saved total', async () => {
    stored({ superBowlTotal: 42 });
    fireEvent.change(await open(), { target: { value: '' } });
    press();
    expect((await screen.findByRole('alert')).textContent).toContain('A total of 42 may already be saved');
    expect(save).not.toHaveBeenCalled();
  });

  it('is off without a Super Bowl winner, and then never blocks the save', async () => {
    stored({ superBowlTotal: 42 });
    const box = await open();
    fireEvent.change(box, { target: { value: '' } });
    const seahawks = screen.getAllByRole('button', { name: 'Seahawks' });
    fireEvent.click(seahawks[seahawks.length - 1]);
    expect(box.disabled).toBe(true);
    press();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ results: { ...RESULTS, SUPER_BOWL: [] } }));
  });

  it('ignores the total of another season', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ season: '2001', results: RESULTS, superBowlTotal: 42 }) });
    expect((await open()).value).toBe('');
  });

  it('says so when the save fails', async () => {
    stored({});
    save.mockRejectedValue(new Error('x'));
    await open();
    press();
    expect((await screen.findByRole('alert')).textContent).toContain('did not finish');
  });

  it('after a failed save, sends the total even when it is back at the loaded one: the server may hold the other', async () => {
    stored({ superBowlTotal: 42 });
    save.mockRejectedValueOnce(new Error('one pool failed'));
    const box = await open();
    fireEvent.change(box, { target: { value: '44' } });
    press();
    await screen.findByText(/did not finish/);
    fireEvent.change(box, { target: { value: '42' } });
    press();
    await waitFor(() => expect(save).toHaveBeenLastCalledWith({ results: RESULTS, superBowlTotal: 42 }));
  });

  it('after a failed save, an emptied box is refused: that total may be stored', async () => {
    stored({});
    save.mockRejectedValueOnce(new Error('one pool failed'));
    const box = await open();
    fireEvent.change(box, { target: { value: '44' } });
    press();
    await screen.findByText(/did not finish/);
    fireEvent.change(box, { target: { value: '' } });
    press();
    await screen.findByText(/A total of 44 may already be saved/);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('offers no form when the stored results did not load: a save would remove them', async () => {
    getDoc.mockRejectedValue(new Error('offline'));
    render(<PlayoffResultsManager teams={teams} onClose={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toContain('did not load');
    expect(screen.queryByRole('button', { name: /Update All Pools/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reset All Results/ })).toBeNull();
  });
});
