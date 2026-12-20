/**
 * Which week a Survivor rebuy may be for.
 *
 * The week comes from the browser, and two rules hang on it: the rebuy deadline,
 * and `lastRebuyWeek`, at or before which the scorer records no strike. Trusted
 * as sent, "week 1" passed a deadline that closed months ago, and "week 8" in
 * week 3 was five weeks in which the player could not get a strike. So the week
 * is checked against what the server knows: when the player went out, and which
 * week has kicked off.
 */
import type * as admin from "firebase-admin";

/** Longer than any gap between two weeks of one season type. */
const STARTED_LOOKBACK_MS = 10 * 24 * 60 * 60 * 1000;

export interface RebuyWeekFacts {
    week: number;
    eliminatedWeek: number | null | undefined;
    rebuyDeadlineWeek: number | undefined;
    /** Highest week with a game that has kicked off, or null when unknown. */
    latestStartedWeek: number | null;
}

/** The refusal message, or null when the rebuy may go ahead. */
export function rebuyWeekProblem(f: RebuyWeekFacts): string | null {
    const deadline = Number(f.rebuyDeadlineWeek);
    if (Math.max(f.week, f.latestStartedWeek ?? f.week) > deadline) {
        return `PAST_DEADLINE: Rebuys are blocked after week ${f.rebuyDeadlineWeek}.`;
    }
    const out = f.eliminatedWeek ?? 0;
    if (f.week < out) return `WRONG_WEEK: You were eliminated in week ${out}. Rebuy for that week or the next one.`;
    if (f.latestStartedWeek !== null && f.week > Math.max(f.latestStartedWeek, out) + 1) {
        return "WRONG_WEEK: You cannot rebuy for a week that is not open yet.";
    }
    return null;
}

/** Same (season, startTime) index as the reminders; seasonType filtered here. */
export async function latestStartedWeek(
    db: admin.firestore.Firestore,
    season: unknown,
    seasonType: number,
    now: number,
): Promise<number | null> {
    // Firestore refuses `undefined` in a query, and some old pools have no season.
    if (season === undefined || season === null) return null;
    const snap = await db.collection("nfl_games")
        .where("season", "==", season)
        .where("startTime", ">", now - STARTED_LOOKBACK_MS)
        .where("startTime", "<=", now)
        .get();
    const weeks = snap.docs.map((d) => d.data())
        .filter((g) => Number(g.seasonType ?? 2) === seasonType)
        .map((g) => Number(g.week))
        .filter(Number.isFinite);
    return weeks.length ? Math.max(...weeks) : null;
}
