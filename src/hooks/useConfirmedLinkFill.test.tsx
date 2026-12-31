// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConfirmedLinkFill } from './useConfirmedLinkFill';

const deferred = () => {
  let resolve!: () => void; let reject!: () => void;
  /** Puts the server's entry on the page. */
  const show = vi.fn();
  const promise = new Promise<() => void>((res, rej) => { resolve = () => res(show); reject = () => rej(new Error('offline')); });
  return { promise, resolve, reject, show };
};

describe('useConfirmedLinkFill', () => {
  it('gives the link out only after the server has answered', async () => {
    const d = deferred(); const failed = vi.fn(); const confirm = vi.fn(() => d.promise);
    const { result } = renderHook(() => useConfirmedLinkFill('401873121.SF', 'p1', 'u1', confirm, failed));
    expect(result.current).toEqual({ status: 'checking', fill: null });
    expect(confirm).toHaveBeenCalledWith('p1', 'u1');
    expect(d.show).not.toHaveBeenCalled();
    await act(async () => { d.resolve(); });
    expect(result.current).toEqual({ status: 'ready', fill: '401873121.SF' });
    expect(d.show).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
  });

  it('keeps the link back and says so when the server cannot be reached', async () => {
    const d = deferred(); const failed = vi.fn();
    const { result } = renderHook(() => useConfirmedLinkFill('401873121.SF', 'p1', 'u1', () => d.promise, failed));
    await act(async () => { d.reject(); });
    expect(result.current).toEqual({ status: 'none', fill: null });
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('asks again for another account, and ignores the answer for the first one', async () => {
    const first = deferred(); const second = deferred();
    const confirm = vi.fn((_p: string, uid: string) => (uid === 'u1' ? first.promise : second.promise));
    const { result, rerender } = renderHook(({ uid }) => useConfirmedLinkFill('401873121.SF', 'p1', uid, confirm, vi.fn()), { initialProps: { uid: 'u1' } });
    rerender({ uid: 'u2' });
    await act(async () => { first.resolve(); });
    expect(result.current).toEqual({ status: 'checking', fill: null });
    expect(first.show).not.toHaveBeenCalled();
    await act(async () => { second.resolve(); });
    expect(second.show).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ status: 'ready', fill: '401873121.SF' });
  });

  it('leaves the sheet alone when the answer comes after the link has left the page', async () => {
    const late = deferred();
    const { result, rerender } = renderHook(({ fill }: { fill: string | null }) => useConfirmedLinkFill(fill, 'p1', 'u1', () => late.promise, vi.fn()),
      { initialProps: { fill: '401873121.SF' as string | null } });
    // The member goes Back, and may save newer picks before the check ends.
    rerender({ fill: null });
    await act(async () => { late.resolve(); });
    expect(late.show).not.toHaveBeenCalled();
    expect(result.current).toEqual({ status: 'none', fill: null });
  });

  it('asks nothing without a link or without a signed-in viewer', () => {
    const confirm = vi.fn(() => Promise.resolve(() => {}));
    renderHook(() => useConfirmedLinkFill(null, 'p1', 'u1', confirm, vi.fn()));
    renderHook(() => useConfirmedLinkFill('401873121.SF', 'p1', undefined, confirm, vi.fn()));
    expect(confirm).not.toHaveBeenCalled();
  });
});
