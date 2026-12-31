/**
 * Ask the browser to confirm before the tab closes, while a save is running.
 *
 * `submitNFLPicks` can take 10 seconds or more, and members closed the tab
 * before the answer came. Call `holdTab()` when the save starts and call the
 * function it returns when the save ends, on success AND on failure.
 *
 * The browser owns the wording of the prompt; a page cannot change it. Phones
 * mostly show no prompt at all (iOS Safari never fires `beforeunload`), so the
 * save bar's own "keep this tab open" line is the warning there. This only adds
 * to it.
 *
 * Module-level on purpose: a member who moves to another page of the site
 * unmounts the pick sheet, but the save is still in flight.
 */
let holds = 0;

const warn = (e: BeforeUnloadEvent): void => {
  e.preventDefault();
  // Older Chromium shows the prompt only when `returnValue` is set.
  e.returnValue = true;
};

export function holdTab(): () => void {
  if (holds === 0) window.addEventListener('beforeunload', warn);
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    // A listener left behind would keep the page out of the back/forward cache.
    if (holds === 0) window.removeEventListener('beforeunload', warn);
  };
}
