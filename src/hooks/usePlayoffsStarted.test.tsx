// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

const clock = vi.hoisted(() => ({ offsetMs: 0, sync: vi.fn(() => Promise.resolve()) }));
vi.mock('../utils/serverClock', () => ({ now: () => Date.now() + clock.offsetMs, syncServerClock: clock.sync }));

import { usePlayoffsStarted } from './usePlayoffsStarted';
import { FIRST_PLAYOFF_KICKOFF_MS } from '../config/playoffSchedule';

const MINUTE = 60_000;
const at = (ms: number) => vi.useFakeTimers({ now: FIRST_PLAYOFF_KICKOFF_MS + ms });

beforeEach(() => { clock.offsetMs = 0; clock.sync.mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('usePlayoffsStarted', () => {
  it('turns true on a page left open past the kickoff', () => {
    at(-MINUTE);
    const { result } = renderHook(() => usePlayoffsStarted());
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(90_000); });
    expect(result.current).toBe(true);
  });

  it('corrects a fast device once the server clock has answered', async () => {
    at(5 * MINUTE);
    const { result } = renderHook(() => usePlayoffsStarted());
    expect(result.current).toBe(true);
    clock.offsetMs = -10 * MINUTE;
    await act(async () => { await Promise.resolve(); });
    expect(result.current).toBe(false);
  });

  it('does not ask the server while the kickoff is far away', () => {
    at(-3 * 24 * 60 * MINUTE);
    expect(renderHook(() => usePlayoffsStarted()).result.current).toBe(false);
    expect(clock.sync).not.toHaveBeenCalled();
  });
});
