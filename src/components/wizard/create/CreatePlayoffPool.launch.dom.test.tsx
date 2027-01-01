// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// What the page hands to the shell and to the launch step, caught here so the
// test can leave the launch step and come back, as a commissioner does.
const seen = vi.hoisted(() => ({ shell: null as any, launch: null as any, create: vi.fn(), flags: {} as Record<string, boolean> }));
vi.mock('../../../services/dbService', () => ({ dbService: { createPool: seen.create } }));
vi.mock('../../../utils/serverClock', () => ({ now: () => Date.now() }));
vi.mock('../../../hooks/useFeatureFlags', () => ({ useFeatureFlags: () => ({ poolTypeFlags: seen.flags, loading: false }) }));
vi.mock('./buildPlayoffPayload', () => ({ buildPlayoffPayload: (v: unknown) => v }));
vi.mock('../index', () => ({
  WizardShell: (p: unknown) => { seen.shell = p; return null; },
  LaunchStep: (p: unknown) => { seen.launch = p; return null; },
  StepBasics: () => null, StepFeeAndPayment: () => null, StepBrandingThemed: () => null,
}));
vi.mock('../steps/StepPayouts', () => ({ StepPayouts: () => null }));
vi.mock('./MultiEntryFields', () => ({ MultiEntryFields: () => null }));

import { CreatePlayoffPool } from './CreatePlayoffPool';
import { toLocalInputValue } from './playoffLock';
import { FIRST_PLAYOFF_KICKOFF_MS } from '../../../config/playoffSchedule';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const openLaunchStep = () => {
  const Launch = seen.shell.steps.find((s: { id: string }) => s.id === 'launch').Component;
  return render(<Launch />);
};

const LOCK = FIRST_PLAYOFF_KICKOFF_MS;
const settings = { name: 'Road', lockDate: toLocalInputValue(new Date(LOCK)), settings: { entryFee: 20 } };
const lockOk = (lockAt = LOCK) => seen.shell.schema.shape.lockDate.safeParse(lockAt).success;
let clock: MockInstance;
let page: ReturnType<typeof render>;
const owner = { id: 'u1', role: 'MEMBER' } as never;
const wizard = () => <MemoryRouter><CreatePlayoffPool user={owner} onComplete={() => {}} onCancel={() => {}} /></MemoryRouter>;
const paused = () => screen.queryByText('This pool type is temporarily unavailable');

beforeEach(() => {
  seen.create.mockReset();
  clock = vi.spyOn(Date, 'now').mockReturnValue(LOCK - 60_000);
  seen.flags = {};
  page = render(wizard());
});

it('leaving the launch step and returning retries the same pool, also after the kickoff', async () => {
  seen.create.mockResolvedValueOnce('pool-1').mockResolvedValue('pool-2');
  const first = openLaunchStep();
  expect(await seen.launch.createPool({ ...settings })).toBe('pool-1');
  first.unmount();
  clock.mockReturnValue(LOCK + 60_000);
  openLaunchStep();
  expect(lockOk()).toBe(true);
  expect(await seen.launch.createPool({ ...settings })).toBe('pool-1');
  expect(seen.create).toHaveBeenCalledTimes(1);
});

it('changed settings make a new pool, and the kickoff rule applies to a changed lock time', async () => {
  seen.create.mockResolvedValueOnce('pool-1').mockResolvedValue('pool-2');
  openLaunchStep();
  await seen.launch.createPool({ ...settings });
  expect(await seen.launch.createPool({ ...settings, settings: { entryFee: 50 } })).toBe('pool-2');
  expect(seen.create.mock.calls[1][0].settings.entryFee).toBe(50);
  clock.mockReturnValue(LOCK + 60_000);
  expect(lockOk(LOCK + 3_600_000)).toBe(false);
});

it('a second launch while the first request is running shares it', async () => {
  let answer!: (id: string) => void;
  seen.create.mockReturnValueOnce(new Promise((r) => { answer = r; })).mockResolvedValue('pool-2');
  openLaunchStep();
  const both = [seen.launch.createPool({ ...settings }), seen.launch.createPool({ ...settings })];
  answer('pool-1');
  expect(await Promise.all(both)).toEqual(['pool-1', 'pool-1']);
  expect(seen.create).toHaveBeenCalledTimes(1);
});

it('a failed create can be tried again, and the kickoff still closes it', async () => {
  seen.create.mockRejectedValueOnce(new Error('offline')).mockResolvedValue('pool-1');
  openLaunchStep();
  await expect(seen.launch.createPool({ ...settings })).rejects.toThrow('offline');
  clock.mockReturnValue(LOCK);
  expect(lockOk()).toBe(false);
  clock.mockReturnValue(LOCK - 60_000);
  expect(await seen.launch.createPool({ ...settings })).toBe('pool-1');
});

it('a failed second set of settings does not forget the first pool', async () => {
  seen.create.mockResolvedValueOnce('pool-1').mockRejectedValueOnce(new Error('offline')).mockResolvedValue('pool-3');
  openLaunchStep();
  await seen.launch.createPool({ ...settings });
  await expect(seen.launch.createPool({ ...settings, name: 'Other' })).rejects.toThrow('offline');
  clock.mockReturnValue(LOCK + 60_000);
  expect(lockOk()).toBe(true);
  expect(await seen.launch.createPool({ ...settings })).toBe('pool-1');
  expect(seen.create).toHaveBeenCalledTimes(2);
});

it('pausing new playoff pools closes the wizard, but not on a commissioner whose pool exists', async () => {
  seen.flags = { NFL_PLAYOFFS: false };
  page.rerender(wizard());
  expect(paused()).toBeTruthy();
  seen.flags = {};
  page.rerender(wizard());
  seen.create.mockResolvedValue('pool-1');
  openLaunchStep();
  await act(async () => { await seen.launch.createPool({ ...settings }); });
  seen.flags = { NFL_PLAYOFFS: false };
  page.rerender(wizard());
  expect(paused()).toBeNull();
});

it('after the kickoff, changed settings with the same lock time are refused with the reason', async () => {
  seen.create.mockResolvedValue('pool-1');
  openLaunchStep();
  await seen.launch.createPool({ ...settings });
  clock.mockReturnValue(LOCK + 60_000);
  await expect(seen.launch.createPool({ ...settings, name: 'Other' })).rejects.toThrow(/^The playoffs started on Sat, Jan 16/);
  expect(await seen.launch.createPool({ ...settings })).toBe('pool-1');
  expect(seen.create).toHaveBeenCalledTimes(1);
});
