// Fetches the member help copy when something first needs it.
//
// The copy used to sit in the main script, so every visitor downloaded it. Two
// things need it: an open Help panel, and a screen with a `?` icon on it (the
// icon's name is the topic's title). Both read it from here, so it is fetched
// once per visit and never on a page that has neither.

import { useEffect, useSyncExternalStore } from 'react';
import type { Registry } from './engine';

export interface HelpLoad {
  registry: Registry | null;
  /** The last attempt failed. Cleared when the next one starts. */
  failed: boolean;
}

type Fetch = () => Promise<{ helpRegistry: Registry }>;
const fetchChunk: Fetch = () => import('./registry');

const INITIAL: HelpLoad = { registry: null, failed: false };
let fetchRegistry = fetchChunk;
let state = INITIAL;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setState(next: HelpLoad): void {
  state = next;
  listeners.forEach((notify) => notify());
}

/**
 * Start the fetch, or join the one in flight. NEVER REJECTS: a missing help
 * chunk must not reach the error boundary and take the page with it. A failure
 * is recorded, and the next call tries again.
 */
export function loadHelpRegistry(): Promise<void> {
  if (state.registry) return Promise.resolve();
  if (!inFlight) {
    if (state.failed) setState(INITIAL);
    inFlight = fetchRegistry()
      .then(
        (mod) => setState({ registry: mod.helpRegistry, failed: false }),
        () => setState({ registry: null, failed: true }),
      )
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};
const getState = () => state;

/** Read the copy, and fetch it once `wanted` is true. */
export function useHelpLoad(wanted: boolean): HelpLoad {
  const current = useSyncExternalStore(subscribe, getState, getState);
  useEffect(() => {
    if (wanted) void loadHelpRegistry();
  }, [wanted]);
  return current;
}

/** For a component that needs the copy as soon as it is on screen. */
export function useHelpRegistry(): Registry | null {
  return useHelpLoad(true).registry;
}

/** Test-only: forget the copy, so a spec can observe a cold load or a failed one. */
export function __resetHelpLoad(fetch: Fetch = fetchChunk): void {
  fetchRegistry = fetch;
  inFlight = null;
  setState(INITIAL);
}
