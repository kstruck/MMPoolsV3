import { useEffect, useState } from 'react';

/**
 * Holds a pick link (`?fill=`) back until the SERVER has answered for this
 * viewer's saved entry.
 *
 * The entry subscription delivers this device's cached copy first. A link laid
 * over a stale copy becomes a draft, a draft wins over the fresher entry that
 * arrives next, and the member would then submit old picks over newer ones they
 * saved on another device.
 *
 * `confirmEntries` must put the server's entry on the page and only then
 * resolve. When it fails, for example offline, the link stays unused and `onFailed` tells them.
 */
export function useConfirmedLinkFill(
  fill: string | null,
  poolId: string,
  uid: string | undefined,
  confirmEntries: (poolId: string, uid: string) => Promise<unknown>,
  onFailed: () => void,
): string | null {
  const key = fill && uid ? `${poolId}|${uid}|${fill}` : null;
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!key || !uid) return;
    let live = true;
    confirmEntries(poolId, uid).then(
      () => { if (live) setConfirmedKey(key); },
      () => { if (live) onFailed(); },
    );
    // Forgotten with the link: opening the same link again must ask again.
    return () => { live = false; setConfirmedKey(null); };
    // The callbacks are not dependencies: a new function on every render is not a new link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return key !== null && confirmedKey === key ? fill : null;
}
