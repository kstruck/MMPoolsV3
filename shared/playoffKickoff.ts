/**
 * THE FIRST WILD CARD KICKOFF OF EACH SEASON, for the server and the website.
 *
 * Nobody may create a Playoff Challenge pool, or change a pick, from this time
 * on: they would be watching the teams they rank (PLAN-PLAYOFF-KICKOFF-CUTOFF).
 *
 * NEXT SEASON: add its date together with the new games in
 * `src/config/playoffSchedule.ts`; `tests/playoff-schedule.test.tsx` fails when
 * the two differ. A season with no date here has no cutoff: its pools close at
 * their own lock time and at the first result.
 *
 * A CHANGED KICKOFF needs a functions deploy and a `www` rebuild, both before
 * the earlier of the two times. At this time every player's picks become public,
 * and that cannot be undone.
 */
const FIRST_KICKOFF: Readonly<Record<string, string>> = {
  '2026': '2027-01-16T16:30:00-05:00',
};

/** The first kickoff of a pool's season in milliseconds, or null when it is not on file. */
export function playoffKickoffFor(season: unknown): number | null {
  const iso = typeof season === 'string' || typeof season === 'number' ? FIRST_KICKOFF[String(season)] : undefined;
  return iso ? Date.parse(iso) : null;
}
