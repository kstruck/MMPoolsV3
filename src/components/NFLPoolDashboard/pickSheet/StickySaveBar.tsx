import React, { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw, Save } from 'lucide-react';

/**
 * The save control that follows the scroll.
 *
 * Kevin's testers, 2026-08-11, verbatim complaint: the pick page "needs
 * scroll-to-bottom to save". On a sixteen-game slate the button was below every
 * matchup, so saving meant scrolling past the whole sheet — and a member who
 * changed one pick near the top had no way to tell whether the change was in.
 *
 * So: pinned to the bottom of the viewport, greyed until something has actually
 * changed, and it states the current state rather than always saying "Save".
 * `dirty === false` is not just a disabled button — the label switches to a
 * confirmation, which is the answer to "did my pick save?" without scrolling
 * anywhere.
 *
 * A SAVE HAS FOUR VISIBLE STATES (Kevin, 2026-12-31: members waited 10-15 seconds
 * and did not know a save was running). Unsaved, saving, confirmed, failed — each
 * has its own words, colour and icon, so none depends on colour or motion alone.
 */

export interface StickySaveBarProps {
  /** True when the on-screen selection differs from what the server holds. */
  dirty: boolean;
  submitting: boolean;
  /** Short summary of the selection, e.g. "KC" or "12 of 16 picked". */
  summary?: string;
  /** Label for the enabled state, e.g. "Save Pick". */
  saveLabel?: string;
  /** Label when there is nothing to save, e.g. "All picks saved". */
  savedLabel?: string;
  /** Disables the button and explains why (locked week, eliminated, no games). */
  blockedReason?: string | null;
  /**
   * One reassuring line under the summary, for sheets that keep a local draft.
   * OPTIONAL and passed only by the Pick'em sheet: it is the only one of the
   * three that drafts to `localStorage` (`draftStore`), so on Survivor and Margin
   * the same sentence would be false. Whatever a caller passes must be true of
   * THAT sheet — this bar cannot check it.
   */
  hint?: string;
  /**
   * What the server just confirmed, e.g. "Week 5 picks submitted!". Pass it only
   * after the save call SUCCEEDED, and only while the sheet still shows what was
   * saved: it turns the bar green and pulses it. Null at every other time.
   */
  confirmedLabel?: string | null;
  /** Why the last save failed. Shown in the bar, where the member is looking. */
  failedReason?: string | null;
  onSave: () => void;
}

/** A save that passes this is slow enough that silence reads as "stuck". */
export const SLOW_SAVE_MS = 6_000;

/** Mounted only while a save runs, so every save starts its own clock. */
const SavingStatus: React.FC = () => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_SAVE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <p className="font-display font-bold uppercase text-[11px] tracking-[0.08em] text-gold-700 dark:text-gold-400">
        {slow ? 'Still saving...' : 'Saving now...'}
      </p>
      <p className="font-body text-[12px] text-[color:var(--text)] leading-snug mt-0.5">
        {slow
          ? 'This is taking longer than usual. Keep this tab open until you see the confirmation here.'
          : 'Keep this tab open until you see the confirmation here.'}
      </p>
    </>
  );
};

export const StickySaveBar: React.FC<StickySaveBarProps> = ({
  dirty,
  submitting,
  summary,
  saveLabel = 'Save Picks',
  savedLabel = 'All picks saved',
  blockedReason,
  hint,
  confirmedLabel,
  failedReason,
  onSave,
}) => {
  const confirmed = !submitting && !!confirmedLabel;
  const showFailed = !submitting && !confirmed && !!failedReason && dirty;
  const disabled = submitting || confirmed || !dirty || !!blockedReason;

  const panelTone = submitting
    ? 'border-gold-500'
    : confirmed
      ? 'border-emerald-600 dark:border-emerald-500'
      : showFailed
        ? 'border-brandred-600'
        : 'border-line';
  const buttonTone = submitting
    ? 'bg-page border border-gold-500 text-[color:var(--text)] cursor-progress'
    : confirmed
      ? 'bg-emerald-700 border border-emerald-700 text-white cursor-default'
      : disabled
        ? 'bg-page border border-line text-faint cursor-not-allowed'
        : 'bg-gold-500 text-navy-900 border border-gold-500 hover:brightness-110 active:scale-95 shadow-card';

  return (
    // `sticky bottom-0` rather than `fixed`: the bar belongs to the sheet, so it
    // scrolls away with it at the end of the page instead of hovering over the
    // footer and the rest of the app. `env(safe-area-inset-bottom)` keeps it
    // clear of the iOS home indicator, which otherwise sits on top of the button.
    <div
      className="sticky bottom-0 z-30 -mx-1 px-1 pt-2"
      style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
    >
      {/* OPAQUE, not `bg-card backdrop-blur` (Kevin, 2026-08-27: "make the
          modal itself a bit less transparent so it sticks out more"). At 95% the
          matchup cards scrolling underneath showed through the bar, and on a
          sixteen-game sheet there is always something under it. A solid panel
          plus the ring reads as a layer ABOVE the sheet rather than part of it —
          which is what a control that follows the scroll has to look like. */}
      <div className={`relative bg-card border ${panelTone} ring-1 ring-black/10 dark:ring-white/10 rounded-xl shadow-card-hover px-4 py-3 flex items-center justify-between gap-4 transition-ui duration-150`}>
        {/* No percentage: the server reports no progress, so a bar that fills
            would be made up. The sweep says "working" and nothing more. */}
        {submitting && (
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 overflow-hidden rounded-t-xl bg-gold-500/25">
            <span className="block h-full w-1/3 bg-gold-500 animate-save-sweep" />
          </span>
        )}
        {/* The pulse is on its own layer, so its glow cannot replace the panel's ring. */}
        {confirmed && (
          <span aria-hidden="true" className="absolute inset-0 rounded-xl pointer-events-none animate-confirm-pulse" />
        )}
        <div className="min-w-0">
          {/* Always mounted: a screen reader announces a CHANGE inside a live
              region, and can miss one that arrives together with its text. */}
          <div role="status">
            {submitting && <SavingStatus />}
            {confirmed && (
              <p className="font-display font-bold uppercase text-[12px] tracking-[0.08em] text-emerald-700 dark:text-emerald-400">
                {confirmedLabel}
              </p>
            )}
          </div>
          {!submitting && !confirmed && (
            <p className={`font-display font-bold uppercase text-[11px] tracking-[0.08em] truncate ${showFailed ? 'text-brandred-600 dark:text-brandred-500' : 'text-muted'}`}>
              {showFailed ? 'Not saved' : blockedReason ? blockedReason : dirty ? 'Unsaved changes' : savedLabel}
            </p>
          )}
          {/* No live region here: the sheet's own `role="alert"` banner says it. */}
          {showFailed && (
            <p className="font-body text-[12px] text-[color:var(--text)] leading-snug mt-0.5">
              {failedReason}{blockedReason ? ` ${blockedReason}.` : ''}
            </p>
          )}
          {summary && (
            <p className="font-body text-[12px] text-[color:var(--text)] truncate num">{summary}</p>
          )}
          {/* NOT `truncate`. The other two lines are short labels a member can
              re-read by widening the window; this one is a sentence, and a
              truncated reassurance reassures nobody. It wraps instead. */}
          {hint && !submitting && !confirmed && (
            <p className="font-body text-[11px] text-faint leading-snug mt-0.5">{hint}</p>
          )}
        </div>

        <button
          type="button"
          onClick={onSave}
          disabled={disabled}
          className={`shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-display font-bold uppercase text-[12px] tracking-[0.08em] transition-ui duration-150 ${buttonTone}`}
        >
          {submitting
            ? (<><Loader2 size={15} className="animate-spin" aria-hidden="true" /> Saving...</>)
            : dirty && !confirmed
              ? showFailed && !blockedReason
                ? (<><RotateCcw size={15} aria-hidden="true" /> Try again</>)
                : (<><Save size={15} aria-hidden="true" /> {saveLabel}</>)
              : (<><Check size={15} aria-hidden="true" /> Saved</>)}
        </button>
      </div>
    </div>
  );
};
