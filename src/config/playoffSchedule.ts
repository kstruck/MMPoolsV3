import { SUPER_BOWL_MS, SUPER_BOWL_TITLE } from './season';
import type { PlayoffRound } from '@shared/playoffRules';

/**
 * THE NFL PLAYOFF SCHEDULE, one source (Kevin, 2026-12-31, from the published
 * schedule for the 2026 season).
 *
 * It does two jobs: the create wizard offers the first kickoff as the lock
 * time and refuses a later one, and the playoff pages show the dates.
 *
 * It belongs to ONE season. Every reader goes through `playoffScheduleFor`, so
 * a pool from another season shows no dates instead of wrong ones. Next year:
 * replace the list, and `season`, together.
 *
 * Every time is written with its own offset (-05:00, Eastern Standard Time).
 * The Super Bowl instant stays in `season.ts`, where the other pages read it.
 *
 * BUILD-TIME data: a change needs a Coolify `www` rebuild.
 */
export interface PlayoffGameSlot {
  /** Kickoff, as an instant. */
  kickoffMs: number;
  /** Where to watch. Left out while the NFL has not said. */
  tv?: string;
  /** Set when the round's games have names of their own. */
  title?: string;
  place?: string;
}

export interface PlayoffRoundSchedule {
  round: PlayoffRound;
  label: string;
  games: readonly PlayoffGameSlot[];
}

export interface PlayoffSchedule {
  season: string;
  rounds: readonly PlayoffRoundSchedule[];
}

const at = (iso: string) => new Date(iso).getTime();

export const PLAYOFF_SCHEDULE: PlayoffSchedule = {
  season: '2026',
  rounds: [
    {
      round: 'WILD_CARD',
      label: 'Wild Card',
      games: [
        { kickoffMs: at('2027-01-16T16:30:00-05:00'), tv: 'Prime, CBS, FOX or NBC' },
        { kickoffMs: at('2027-01-16T20:00:00-05:00'), tv: 'Prime, CBS, FOX or NBC' },
        { kickoffMs: at('2027-01-17T13:00:00-05:00'), tv: 'Prime, CBS or FOX' },
        { kickoffMs: at('2027-01-17T16:30:00-05:00'), tv: 'Prime, CBS or FOX' },
        { kickoffMs: at('2027-01-17T20:15:00-05:00'), tv: 'NBC/Peacock' },
        { kickoffMs: at('2027-01-18T20:15:00-05:00'), tv: 'ESPN/ABC' },
      ],
    },
    {
      round: 'DIVISIONAL',
      label: 'Divisional',
      games: [
        { kickoffMs: at('2027-01-23T16:30:00-05:00') },
        { kickoffMs: at('2027-01-23T20:15:00-05:00') },
        { kickoffMs: at('2027-01-24T15:00:00-05:00') },
        { kickoffMs: at('2027-01-24T18:30:00-05:00') },
      ],
    },
    {
      round: 'CONF_CHAMP',
      label: 'Conference Championships',
      games: [
        { kickoffMs: at('2027-01-31T15:00:00-05:00'), title: 'NFC Championship', tv: 'FOX' },
        { kickoffMs: at('2027-01-31T18:30:00-05:00'), title: 'AFC Championship', tv: 'CBS/Paramount+' },
      ],
    },
    {
      round: 'SUPER_BOWL',
      label: SUPER_BOWL_TITLE,
      games: [
        { kickoffMs: SUPER_BOWL_MS, tv: 'ESPN/ABC/Disney+', place: 'SoFi Stadium, Inglewood, CA' },
      ],
    },
  ],
};

/** The schedule for a pool's season, or null when this file does not hold that season. */
export function playoffScheduleFor(season: unknown): PlayoffSchedule | null {
  return season !== undefined && season !== null && String(season) === PLAYOFF_SCHEDULE.season
    ? PLAYOFF_SCHEDULE
    : null;
}

/** The first Wild Card kickoff: the latest fair time for picks to lock. */
export const FIRST_PLAYOFF_KICKOFF_MS = PLAYOFF_SCHEDULE.rounds[0].games[0].kickoffMs;

/** Kickoffs are published in Eastern time, so every reader sees the same text. */
const TIMEZONE = 'America/New_York';

/** `"Sat, Jan 16"` */
export function playoffDayLabel(ms: number): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TIMEZONE }).format(new Date(ms));
}

/** `"4:30 PM ET"` */
export function playoffTimeLabel(ms: number): string {
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TIMEZONE }).format(new Date(ms));
  return `${time.replace(/\s/g, ' ')} ET`;
}
