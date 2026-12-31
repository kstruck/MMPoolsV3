// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

// What the page hands to the shell and to the launch step, caught here so the
// test can leave the launch step and come back, as a commissioner does.
const seen = vi.hoisted(() => ({ shell: null as any, launch: null as any, create: vi.fn() }));
vi.mock('../../../services/dbService', () => ({ dbService: { createPool: seen.create } }));
vi.mock('../../../utils/serverClock', () => ({ now: () => Date.now() }));
vi.mock('../../PoolTypeGate', () => ({ PoolTypeGate: (p: { children: unknown }) => p.children }));
vi.mock('./buildPlayoffPayload', () => ({ buildPlayoffPayload: (v: unknown) => v }));
vi.mock('../index', () => ({
  WizardShell: (p: unknown) => { seen.shell = p; return null; },
  LaunchStep: (p: unknown) => { seen.launch = p; return null; },
  StepBasics: () => null, StepFeeAndPayment: () => null, StepBrandingThemed: () => null,
}));
vi.mock('../steps/StepPayouts', () => ({ StepPayouts: () => null }));
vi.mock('./MultiEntryFields', () => ({ MultiEntryFields: () => null }));

import { CreatePlayoffPool } from './CreatePlayoffPool';
import { FIRST_PLAYOFF_KICKOFF_MS } from '../../../config/playoffSchedule';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const openLaunchStep = () => {
  const Launch = seen.shell.steps.find((s: { id: string }) => s.id === 'launch').Component;
  return render(<Launch />);
};

it('a commissioner who leaves the launch step and returns retries the same pool, not a second one', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS - 60_000);
  seen.create.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('pool-1').mockResolvedValue('pool-2');
  render(<CreatePlayoffPool user={{ id: 'u1', role: 'MEMBER' } as never} onComplete={() => {}} onCancel={() => {}} />);
  const lockOk = () => seen.shell.schema.shape.lockDate.safeParse(FIRST_PLAYOFF_KICKOFF_MS).success;

  const first = openLaunchStep();
  await expect(seen.launch.createPool({})).rejects.toThrow('offline');
  clock.mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS);
  expect(lockOk()).toBe(false); // nothing was created, so the kickoff still closes it
  clock.mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS - 60_000);
  expect(await seen.launch.createPool({})).toBe('pool-1');
  first.unmount();

  clock.mockReturnValue(FIRST_PLAYOFF_KICKOFF_MS + 60_000);
  openLaunchStep();
  expect(lockOk()).toBe(true);
  expect(await seen.launch.createPool({})).toBe('pool-1');
  expect(seen.create).toHaveBeenCalledTimes(2);
});
