import { useCallback, useEffect, useRef, useState } from 'react';
import { holdTab } from '../../../utils/holdTab';

/** One save that is running. Call `end` when it finishes, on success AND on failure. */
export interface RunningSave {
  /** Is the sheet that started this save the one on screen now? */
  onScreen: () => boolean;
  end: () => void;
}

/**
 * Which pick sheets are being saved.
 *
 * A save can take 10 seconds, and the week strip and the entry switcher stay
 * usable meanwhile. One component instance shows every week and entry in turn, so
 * a plain "submitting" flag would freeze the Week 6 sheet during a Week 5 save,
 * and the Week 5 result would show as "picks submitted" on Week 6. Each save is
 * therefore tied to the `sheetKey` (pool, week, entry) that started it. When that
 * sheet is no longer on screen, the caller reports the result in a toast.
 */
export function usePickSave(sheetKey: string): { saving: boolean; begin: () => RunningSave } {
  // A set, not one key: a member can start a Week 6 save while Week 5 still runs.
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const current = useRef<string | null>(null);
  useEffect(() => {
    current.current = sheetKey;
    return () => { current.current = null; }; // after an unmount, nothing is on screen
  }, [sheetKey]);

  const begin = useCallback((): RunningSave => {
    const releaseTab = holdTab();
    setRunning(prev => new Set(prev).add(sheetKey));
    return {
      onScreen: () => current.current === sheetKey,
      end: () => {
        releaseTab();
        setRunning(prev => {
          const next = new Set(prev);
          next.delete(sheetKey);
          return next;
        });
      },
    };
  }, [sheetKey]);

  return { saving: running.has(sheetKey), begin };
}
