// 2026 NFL pool creation is OPEN. Flipped for the Monday 2026-08-25 invites
// (PLAN-WIZARD-BUYFLOW-FIXES G1 / D6). This is a BUILD-TIME constant: changing
// it needs a Coolify `www` rebuild to take effect, and rolling back is another
// commit plus another rebuild. Prerequisite, already merged: T6a's G2 fix, or a
// logged-out visitor clicking the now-enabled create CTA hits a silent bounce.
export const POOLS_OPEN = true;

/**
 * 🟢 SQUARES POOL CREATION IS OPEN AGAIN (PLAN-SQUARES-REOPEN PR-D, 2026-11).
 *
 * It was closed on 2026-08-28 (Kevin: *"do not allow any Squares pools from
 * being purchased or setup for now. Add a COMING SOON to those."*) because a
 * pool left on the wizard's default refused every non-owner's first square.
 * `docs/plans/PLAN-SQUARES-REOPEN.md` fixed that and what the audit behind it
 * found — the claim path, winner amounts, lock integrity, and a wizard that
 * links the pool to its game — in PRs A, B and C. This flip is PR-D.
 *
 * TO CLOSE SQUARES AGAIN, fastest first:
 *   1. No deploy: Super-Admin → System → pool types, switch SQUARES off
 *      (`system/config.poolTypeFlags.SQUARES = false`). The callable refuses
 *      the type at once and the wizard shows "temporarily unavailable".
 *   2. In code: set this back to `false` AND put 'SQUARES' back in
 *      `HARD_CLOSED_POOL_TYPES` (both copies), deploy functions, rebuild `www`.
 *      That is the closure no config document can out-vote.
 *
 * It is still its OWN switch, apart from `POOLS_OPEN`: closing it does not
 * touch any other pool type. While `false` it exempts nobody, super admins
 * included — the owner is the one player a broken claim path lets through, so
 * a bypass is exactly how a broken pool gets created by the one account that
 * never sees the failure.
 *
 * This is a BUILD-TIME constant: a change needs a Coolify `www` rebuild.
 */
export const SQUARES_CREATION_OPEN = true;

/**
 * PLAYOFF CHALLENGE POOL CREATION (PLAN-PLAYOFF-CHALLENGE-READY C2).
 *
 * `true` opens it to every member who can create a pool. Before this switch
 * the pool picker showed a
 * card that was a plain `<div>` reading "Opens December 2026", while the
 * `/create/playoff` route behind it was open to anyone who typed the address.
 * Now the card and the route read this one switch.
 *
 * IT NEEDS, while it is `true`:
 *   1. The server half (PR #828) deployed: functions, then rules.
 *   2. `system/config.poolTypeFlags.NFL_PLAYOFFS` not `false`.
 *
 * It closes for members by itself at the first Wild Card kickoff
 * (`usePlayoffsStarted`, `playoffWizardSchema`).
 *
 * It does NOT need the playoff field. A pool made before Super-Admin saves the
 * Playoff Challenge Configuration gets no teams and takes no picks; its page
 * says so. Saving the configuration sends the teams to every pool of the
 * season (`onPlayoffConfigUpdate`; `tests/e2e/playoff-pool.spec.ts`).
 * A pool created in the same seconds as that save can miss it, so press
 * "Force Sync" in Super-Admin after saving (codex, PR #832).
 *
 * While `false`, a SUPER_ADMIN can still create one (`canAccessPlayoffCreation`
 * in `utils/auth.ts`), so the whole flow can be tested before it is sold.
 *
 * It is its OWN switch, apart from `POOLS_OPEN`: opening or closing it touches
 * no other pool type. Once the playoffs start the server refuses a new pool
 * for the season whatever this says.
 *
 * BUILD-TIME constant: a change needs a Coolify `www` rebuild.
 */
export const PLAYOFF_CREATION_OPEN = true;

/**
 * The homepage "Squares are FREE" promo (Kevin, 2026-11-19). It opened as a
 * Thanksgiving special; on 2026-12-02 Kevin extended it through the end of
 * the year. On 2026-12-22 he extended it through 2027-01-31, and the card now
 * reads "Squares special · free through Jan 31". Nothing in code ends
 * this card on that date: the price and this switch are both changed by hand.
 * Only the scoreboard link hides itself (`ScoreboardPoolInvite`, 2027-02-01).
 *
 * It is a CLAIM about price, and the price lives somewhere else: Super-Admin's
 * squares tier is one band, 11-9999 at $0, through 2027-01-31 (plan K10,
 * extended), and a $0 squares pool launches free at any size since #786. When
 * Kevin sets the 2027 prices (PLAN-SQUARES-PRICING option B), set this to
 * `false` IN THE SAME SITTING, or the homepage promises a price that is gone.
 *
 * Off, the hero falls back to the "Create an NFL Pool" button. It also needs
 * `SQUARES_CREATION_OPEN`: a promo for a closed pool type is never shown.
 *
 * BUILD-TIME constant: a change needs a Coolify `www` rebuild.
 */
export const SQUARES_FREE_PROMO = true;

/**
 * Pick'em, Survivor and Margin creation (Kevin, 2026-12-02): closed because
 * the NFL season is past halfway. `/create/pickem|survivor|margin` redirect
 * home and the "Choose Your Game" cards sit locked under Offseason. Super
 * admins still get through. Set `true` next season AND move the three cards
 * back. A UI gate only: the server rules are unchanged. BUILD-TIME constant.
 */
export const NFL_SEASON_POOLS_OPEN = false;

/**
 * 🛑 THE SEASON'S MILESTONE DATES — ONE SOURCE, BECAUSE FIVE COPIES DISAGREED.
 *
 * Kevin, 2026-08-26, on the pool-home footer: *"The dates are incorrect.
 * Kickoff is Sept 9. Superbowl is Feb 14, 2027."*
 *
 * What the audit found was not one wrong string but **five hardcoded copies of
 * the season start, in three different formats, that did not agree with each
 * other**:
 *
 * | Where | Was | What it drove |
 * |---|---|---|
 * | `Countdown.tsx:6` | `2026-09-09T18:20:00-06:00` | the landing countdown — **the only one that was right** |
 * | `LandingPage.tsx:156` | the literal `Sep 10` | the hero milestone strip |
 * | `NFLUserBentoDashboard.tsx:1292` | the literal `Sep 10` | the pool-home footer strip |
 * | `NFLPoolDashboard.tsx:167` | `2026-09-10T00:00:00` | the fallback week estimator |
 * | `NFLManagerView.tsx:298` | `2026-09-10T00:00:00-06:00` | whether a manager may still edit settings |
 *
 * So the site told a visitor "Sep 10" in two places while its own countdown
 * ticked down to Sep 9. Fixing the two strings Kevin saw would have left three
 * more copies to drift again next season, which is why this constant exists
 * instead.
 *
 * ⚠️ **`Super Bowl LX` was wrong in a way the date alone does not explain.**
 * Super Bowl **LX** really was Feb 8 2026 — the 2025 season. The numeral and
 * the date were a matched pair carried over from last year, so changing only
 * the date would have produced "Super Bowl LX — Feb 14", a NEW false statement.
 * The 2026 season ends at Super Bowl **LXI**.
 */

/**
 * The timezone every milestone label is formatted in.
 *
 * 🛑 NOT THE VIEWER'S. Kickoff is 18:20 MDT, which is 00:20 UTC on the TENTH —
 * so formatting the instant in the viewer's own zone would print "Sep 10" for
 * everyone in the UK and eastward, which is the exact wrong string this change
 * exists to remove. Pinning the zone makes the label the same for every viewer.
 */
export const SEASON_TIMEZONE = 'America/Denver';

/** NFL Kickoff Game — Wed 2026-09-09, 6:20pm MDT. The instant, not a label. */
export const NFL_KICKOFF_MS = new Date('2026-09-09T18:20:00-06:00').getTime();

/**
 * Super Bowl LXI — Sun 2027-02-14.
 *
 * 16:30 MST is 6:30pm ET, the kickoff on the published schedule Kevin gave on
 * 2026-12-31. The rest of the playoffs are in `playoffSchedule.ts`.
 */
export const SUPER_BOWL_MS = new Date('2027-02-14T16:30:00-07:00').getTime();

/** The Super Bowl's roman numeral, for the milestone strips. */
export const SUPER_BOWL_NUMERAL = 'LXI';

/** `"Super Bowl LXI"` — one string, so the two strips cannot disagree. */
export const SUPER_BOWL_TITLE = `Super Bowl ${SUPER_BOWL_NUMERAL}`;

/**
 * A milestone's short display label (`"Sep 9"`), derived from the INSTANT
 * rather than stored beside it.
 *
 * That derivation is the whole point: a literal label sitting next to a
 * timestamp is free to drift from it, and that is precisely how the site came
 * to show `Sep 10` while its countdown ran to Sep 9. There is now nothing to
 * drift — change the instant and every surface follows.
 */
export function milestoneLabel(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', timeZone: SEASON_TIMEZONE,
  }).format(new Date(ms));
}

/** The year of the next college tournament: this year's until the end of April, then next year's. */
export const nextTournamentYear = (now: Date): number =>
    now.getMonth() < 4 ? now.getFullYear() : now.getFullYear() + 1;
