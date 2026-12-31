// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { PlayoffTeam } from '../../types';
import { playoffSeasonFor } from '@shared/playoffRules';

const save = vi.fn();
const getDoc = vi.fn();
const onClose = vi.fn();
vi.mock('../../firebase', () => ({ functions: {}, db: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => save }));
vi.mock('firebase/firestore', () => ({ doc: () => ({}), getDocFromServer: () => getDoc() }));
vi.mock('../ui/Toast', () => ({ useToast: () => ({ confirm: async () => true, success: vi.fn() }) }));
vi.mock('../../utils/logger', () => ({ logger: { error: vi.fn() } }));

import { PlayoffResultsManager } from './PlayoffResultsManager';

const teams = [{ id: 'SEA', name: 'Seahawks' }, { id: 'NE', name: 'Patriots' }] as unknown as PlayoffTeam[];
const RESULTS = { WILD_CARD: ['SEA'], DIVISIONAL: [], CONF_CHAMP: [], SUPER_BOWL: ['SEA'] };
const stored = (extra: object) => {
  const data = { season: playoffSeasonFor(Date.now()), results: RESULTS, ...extra };
  getDoc.mockResolvedValue({ exists: () => true, data: () => data });
};
const open = async () => {
  render(<PlayoffResultsManager teams={teams} onClose={onClose} />);
  return (await screen.findByLabelText('Super Bowl total points')) as HTMLInputElement;
};
const press = () => fireEvent.click(screen.getByRole('button', { name: /Update All Pools/ }));

describe('PlayoffResultsManager: the Super Bowl total', () => {
  beforeEach(() => { save.mockReset().mockResolvedValue({}); getDoc.mockReset(); onClose.mockReset(); });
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
    expect((await screen.findByRole('alert')).textContent).toContain('The saved total is 42');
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

  it('closes at once after a save, so a second save cannot start from the old total', async () => {
    stored({ superBowlTotal: 42 });
    fireEvent.change(await open(), { target: { value: '44' } });
    press();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('a save that fails takes the form away: the server may have stored it, so the results must be read again', async () => {
    stored({ superBowlTotal: 42 });
    save.mockRejectedValue(new Error('one pool failed'));
    fireEvent.change(await open(), { target: { value: '44' } });
    press();
    expect((await screen.findByRole('alert')).textContent).toContain('did not finish');
    expect(screen.queryByRole('button', { name: /Update All Pools/ })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([/Update All Pools/, /Reset All Results/])('cannot be closed or changed while a save runs (%s), so a failed one is always reported', async (button) => {
    stored({ superBowlTotal: 42 });
    let fail!: (e: Error) => void;
    save.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: button }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));

    fireEvent.keyDown(document, { key: 'Escape' });
    for (const name of ['Close', 'Cancel']) fireEvent.click(screen.getByRole('button', { name }));
    expect(onClose).not.toHaveBeenCalled();
    for (const team of screen.getAllByRole('button', { name: 'Seahawks' })) expect((team as HTMLButtonElement).disabled).toBe(true);

    fail(new Error('one pool failed'));
    expect((await screen.findByRole('alert')).textContent).toContain('did not finish');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers no form when the stored results did not load: a save would remove them', async () => {
    getDoc.mockRejectedValue(new Error('offline'));
    render(<PlayoffResultsManager teams={teams} onClose={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toContain('did not load');
    expect(screen.queryByRole('button', { name: /Update All Pools/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reset All Results/ })).toBeNull();
  });
});
