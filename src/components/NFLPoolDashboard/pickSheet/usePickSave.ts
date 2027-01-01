import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { holdTab } from '../../../utils/holdTab';

/**
 * Which pick sheets are being saved.
 *
 * A save can take 10 seconds, and the week strip, the entry switcher and the rest
 * of the site stay usable meanwhile. Each save is therefore tied to the `sheetKey`
 * (pool, week, entry) that started it. A plain "submitting" flag would freeze the
 * Week 6 sheet during a Week 5 save, and show the Week 5 result on Week 6.
 *
 * Module-level: a member who leaves the page and comes back must find the sheet
 * still saving, not an editable sheet whose first save is about to land.
 */
let running: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const setRunning = (next: ReadonlySet<string>) => {
  running = next;
  listeners.forEach(notify => notify());
};
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

type SavedEntry = { lastRequestId?: string } | null | undefined;

/** One save that is running. Call `end` when it finishes, on success AND on failure. */
export interface RunningSave<E> {
  /** Is the sheet that started this save the one on screen now? */
  onScreen: () => boolean;
  /** The entry on screen now, which can be newer than the one at the press. */
  entryNow: () => E;
  /**
   * Has an entry that contains this save arrived? The server writes the entry
   * before it answers, so usually yes. Then the entry decides what is saved: a
   * later change from another device may already be in it. Matched on the request
   * id, because `submittedAt` also moves when another WEEK of the entry is saved.
   */
  landed: () => boolean;
  end: () => void;
}

export function usePickSave<E extends SavedEntry>(sheetKey: string, entry: E): {
  saving: boolean;
  begin: (requestId: string) => RunningSave<E>;
} {
  const saving = useSyncExternalStore(subscribe, () => running.has(sheetKey));

  const currentKey = useRef<string | null>(null);
  useEffect(() => {
    currentKey.current = sheetKey;
    return () => { currentKey.current = null; }; // after an unmount, nothing is on screen
  }, [sheetKey]);

  const currentEntry = useRef(entry);
  const arrived = useRef(new Set<string>());
  useEffect(() => {
    currentEntry.current = entry;
    if (entry?.lastRequestId) arrived.current.add(entry.lastRequestId);
  }, [entry]);

  const begin = useCallback((requestId: string): RunningSave<E> => {
    const releaseTab = holdTab();
    setRunning(new Set(running).add(sheetKey));
    return {
      onScreen: () => currentKey.current === sheetKey,
      entryNow: () => currentEntry.current,
      landed: () => arrived.current.has(requestId),
      end: () => {
        releaseTab();
        setRunning(new Set([...running].filter(key => key !== sheetKey)));
      },
    };
  }, [sheetKey]);

  return { saving, begin };
}
