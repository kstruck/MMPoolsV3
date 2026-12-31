import { useCallback, useEffect, useRef } from 'react';

/**
 * Is the sheet that STARTED a save still the one on screen when it ends?
 *
 * A save can take 10 seconds, and the week strip and the entry switcher stay
 * usable meanwhile. Without this check the result of a Week 5 save would show as
 * "picks submitted" on the Week 6 sheet. When the answer is no, the caller says
 * the result in a toast that names the week instead.
 *
 * `key` names the sheet: pool, week and entry. After an unmount nothing is on screen.
 */
export function useSheetOnScreen(key: string): (savedKey: string) => boolean {
  const current = useRef<string | null>(null);
  useEffect(() => {
    current.current = key;
    return () => { current.current = null; };
  }, [key]);
  return useCallback((savedKey: string) => current.current === savedKey, []);
}
