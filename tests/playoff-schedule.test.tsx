// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FIRST_PLAYOFF_KICKOFF_MS, PLAYOFF_SCHEDULE, playoffDayLabel, playoffScheduleFor, playoffTimeLabel,
} from '../src/config/playoffSchedule';
import { PLAYOFF_ROUNDS } from '@shared/playoffRules';
import { CURRENT_SEASON } from '../src/components/wizard/create/currentSeason';
import { playoffWizardSchema, toLocalInputValue } from '../src/components/wizard/create/playoffLock';
import { PlayoffCalendar } from '../src/components/PlayoffPool/PlayoffCalendar';

// The server's clock, as an offset from this machine's.
const clock = vi.hoisted(() => ({ offsetMs: 0 }));
vi.mock('../src/utils/serverClock', () => ({ now: () => Date.now() + clock.offsetMs }));

const HOUR = 3_600_000;
const labels = PLAYOFF_SCHEDULE.rounds.map((r) => r.games.map((g) => `${playoffDayLabel(g.kickoffMs)} ${playoffTimeLabel(g.kickoffMs)}`));

describe('the playoff schedule', () => {
  it('holds the published dates and Eastern times', () => {
    expect(PLAYOFF_SCHEDULE.rounds.map((r) => r.round)).toEqual([...PLAYOFF_ROUNDS]);
    expect(labels).toEqual([
      ['Sat, Jan 16 4:30 PM ET', 'Sat, Jan 16 8:00 PM ET', 'Sun, Jan 17 1:00 PM ET', 'Sun, Jan 17 4:30 PM ET', 'Sun, Jan 17 8:15 PM ET', 'Mon, Jan 18 8:15 PM ET'],
      ['Sat, Jan 23 4:30 PM ET', 'Sat, Jan 23 8:15 PM ET', 'Sun, Jan 24 3:00 PM ET', 'Sun, Jan 24 6:30 PM ET'],
      ['Sun, Jan 31 3:00 PM ET', 'Sun, Jan 31 6:30 PM ET'],
      ['Sun, Feb 14 6:30 PM ET'],
    ]);
    expect(new Date(FIRST_PLAYOFF_KICKOFF_MS).toISOString()).toBe('2027-01-16T21:30:00.000Z');
  });

  it('is the schedule of the season the wizard creates, and of no other', () => {
    expect(PLAYOFF_SCHEDULE.season).toBe(CURRENT_SEASON);
    expect(playoffScheduleFor(2026)).toBe(PLAYOFF_SCHEDULE);
    for (const other of ['2025', '2027', undefined, null]) expect(playoffScheduleFor(other)).toBeNull();
  });
});

describe('the lock time in the create wizard', () => {
  const lockField = playoffWizardSchema().shape.lockDate;
  afterEach(() => { vi.useRealTimers(); clock.offsetMs = 0; });

  it('the box starts at the first kickoff, whatever the device clock says', () => {
    const typed = toLocalInputValue(new Date(FIRST_PLAYOFF_KICKOFF_MS));
    expect(new Date(typed).getTime()).toBe(FIRST_PLAYOFF_KICKOFF_MS);
  });

  it('takes the kickoff or earlier, and refuses one minute later', () => {
    vi.useFakeTimers({ now: FIRST_PLAYOFF_KICKOFF_MS - 48 * HOUR });
    const typed = (ms: number) => lockField.safeParse(toLocalInputValue(new Date(ms)));
    expect(typed(FIRST_PLAYOFF_KICKOFF_MS).success).toBe(true);
    expect(typed(FIRST_PLAYOFF_KICKOFF_MS - 24 * HOUR).success).toBe(true);
    const late = typed(FIRST_PLAYOFF_KICKOFF_MS + 60_000);
    expect(late.success).toBe(false);
    expect(late.error?.issues[0].message).toBe('Picks must lock by the first Wild Card kickoff: Sat, Jan 16 at 4:30 PM ET.');
    expect(lockField.safeParse('').error?.issues[0].message).toBe('Lock date and time is required.');
  });

  it('refuses a member any new pool from the kickoff on, and says why', () => {
    vi.useFakeTimers({ now: FIRST_PLAYOFF_KICKOFF_MS });
    for (const lockAt of [FIRST_PLAYOFF_KICKOFF_MS, FIRST_PLAYOFF_KICKOFF_MS + HOUR]) {
      expect(lockField.safeParse(lockAt).error?.issues.map((i) => i.message)).toEqual([
        'The playoffs started on Sat, Jan 16 at 4:30 PM ET. A new Playoff Challenge can no longer be created this season.',
      ]);
    }
  });

  it('still lets a super admin through after the kickoff, with a future lock', () => {
    vi.useFakeTimers({ now: FIRST_PLAYOFF_KICKOFF_MS });
    const field = playoffWizardSchema({ mayCreateAfterKickoff: true }).shape.lockDate;
    expect(field.safeParse(FIRST_PLAYOFF_KICKOFF_MS + HOUR).success).toBe(true);
    expect(field.safeParse(FIRST_PLAYOFF_KICKOFF_MS).error?.issues[0].message).toBe('The lock time has passed. Choose a time in the future.');
  });

  it('reads the server clock, so a fast device does not end the limit early', () => {
    vi.useFakeTimers({ now: FIRST_PLAYOFF_KICKOFF_MS + 5 * 60_000 });
    clock.offsetMs = -10 * 60_000;
    expect(lockField.safeParse(FIRST_PLAYOFF_KICKOFF_MS + HOUR).success).toBe(false);
    expect(lockField.safeParse(FIRST_PLAYOFF_KICKOFF_MS).success).toBe(true);
    const wizard = readFileSync(resolve(__dirname, '../src/components/wizard/create/CreatePlayoffPool.tsx'), 'utf8');
    // The page itself reads no clock: only the schema does.
    expect(wizard).not.toMatch(/Date\.now\(\)|serverNow/);
  });

  it('does not block a payment retry for a pool that already exists', () => {
    vi.useFakeTimers({ now: FIRST_PLAYOFF_KICKOFF_MS + HOUR });
    let created: number | null = null;
    const field = playoffWizardSchema({ isRetry: (lockAt) => lockAt === created }).shape.lockDate;
    expect(field.safeParse(FIRST_PLAYOFF_KICKOFF_MS).success).toBe(false);
    created = FIRST_PLAYOFF_KICKOFF_MS;
    expect(field.safeParse(FIRST_PLAYOFF_KICKOFF_MS).success).toBe(true);
    const wizard = readFileSync(resolve(__dirname, '../src/components/wizard/create/CreatePlayoffPool.tsx'), 'utf8');
    expect(wizard).toContain('schema: playoffWizardSchema({ isRetry, mayCreateAfterKickoff: isSuperAdmin(user) })');
    expect(wizard).toContain('createPool={launch.createPool}');
  });

  it('the wizard uses both', () => {
    const wizard = readFileSync(resolve(__dirname, '../src/components/wizard/create/CreatePlayoffPool.tsx'), 'utf8');
    expect(wizard).toContain('lockDate: toLocalInputValue(new Date(FIRST_PLAYOFF_KICKOFF_MS))');
    expect(wizard).toContain('schema={launch.schema}');
  });
});

describe('the calendar on the playoff pages', () => {
  it('shows every round for this season', () => {
    const html = renderToStaticMarkup(<PlayoffCalendar season="2026" />);
    for (const text of ['Wild Card', 'Divisional', 'NFC Championship', 'AFC Championship', 'Super Bowl LXI', 'SoFi Stadium, Inglewood, CA', 'Sat, Jan 16', 'ESPN/ABC/Disney+']) {
      expect(html).toContain(text);
    }
    expect(html.match(/<li/g)?.length).toBe(13);
  });

  it('shows nothing on a pool from another season', () => {
    expect(renderToStaticMarkup(<PlayoffCalendar season="2025" />)).toBe('');
  });

  it.each(['NFLPlayoffsLanding.tsx', 'PlayoffPool/PlayoffDashboard.tsx', 'PlayoffPool/RankingForm.tsx'])('%s shows it', (file) => {
    expect(readFileSync(resolve(__dirname, '../src/components', file), 'utf8')).toContain('<PlayoffCalendar season=');
  });
});
