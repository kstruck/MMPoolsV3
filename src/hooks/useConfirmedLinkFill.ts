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
 * The caller keeps the pick sheet off the page while this says `checking`, so
 * nobody can edit a sheet that is about to be replaced.
 *
 * `confirmEntries` only READS. It resolves to a function that puts the server's
 * entry on the page, and that function runs just before the link is let through.
 * It never runs for a link that has left the page meanwhile: the member may have
 * saved newer picks since, and a late answer would put the old ones back on the
 * sheet. When the read fails, for example offline, the link stays unused, the sheet
 * comes back without it, and `onFailed` tells the member.
 */
export type LinkFillState = { status: 'none' | 'checking' | 'ready'; fill: string | null };

export function useConfirmedLinkFill(
  fill: string | null,
  poolId: string,
  uid: string | undefined,
  confirmEntries: (poolId: string, uid: string) => Promise<() => void>,
  onFailed: () => void,
): LinkFillState {
  const key = fill && uid ? `${poolId}|${uid}|${fill}` : null;
  const [answer, setAnswer] = useState<{ key: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (!key || !uid) return;
    let live = true;
    confirmEntries(poolId, uid).then(
      (showEntries) => { if (live) { showEntries(); setAnswer({ key, ok: true }); } },
      () => { if (live) { setAnswer({ key, ok: false }); onFailed(); } },
    );
    // Forgotten with the link: opening the same link again must ask again.
    return () => { live = false; setAnswer(null); };
    // The callbacks are not dependencies: a new function on every render is not a new link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (key === null) return { status: 'none', fill: null };
  if (answer?.key !== key) return { status: 'checking', fill: null };
  return answer.ok ? { status: 'ready', fill } : { status: 'none', fill: null };
}
