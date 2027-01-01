import { describe, it, expect } from 'vitest';
import {
  DEFAULT_ROUND_MULTIPLIERS,
  PLAYOFF_ENTRY_ID_PATTERN,
  eliminatedPlayoffTeams,
  hasAnyPlayoffResult,
  isPlayoffSeason,
  playoffLockAt,
  playoffLockDue,
  playoffPicksClosed,
  playoffSeasonFor,
  rankPlayoffEntries,
  resolveRoundMultipliers,
  wildCardMatchups,
  scorePlayoffEntry,
  validatePlayoffRankings,
  withEliminated,
} from '../shared/playoffRules';
import { playoffKickoffFor } from '../shared/playoffKickoff';

// PLAN-PLAYOFF-CHALLENGE-READY: the rules of the NFL Playoff Challenge, which
// the server scores with and the pool page displays with.

const AFC = ['DEN', 'NE', 'JAX', 'PIT', 'HOU', 'BUF', 'LAC'];
const NFC = ['SEA', 'CHI', 'PHI', 'CAR', 'LAR', 'SF', 'GB'];
const TEAMS = [...AFC, ...NFC].map((id, i) => ({ id, seed: (i % 7) + 1, eliminated: false }));
const IDS = TEAMS.map((t) => t.id);
const fullRanking = () => Object.fromEntries(IDS.map((id, i) => [id, 14 - i]));

describe('resolveRoundMultipliers', () => {
  it('falls back to 1/2/3/4, the values the wizard stamps', () => {
    expect(resolveRoundMultipliers(undefined)).toEqual({ WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 });
    expect(resolveRoundMultipliers(undefined)).toEqual(DEFAULT_ROUND_MULTIPLIERS);
  });
  it('uses a stored value per round, and keeps a stored 0 as 0', () => {
    expect(resolveRoundMultipliers({ WILD_CARD: 5, SUPER_BOWL: 0 })).toEqual({ WILD_CARD: 5, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 0 });
  });
  it('ignores values that are not numbers of 0 or more', () => {
    expect(resolveRoundMultipliers({ WILD_CARD: -1, DIVISIONAL: 'x', CONF_CHAMP: NaN })).toEqual(DEFAULT_ROUND_MULTIPLIERS);
  });
});

describe('scorePlayoffEntry', () => {
  const m = DEFAULT_ROUND_MULTIPLIERS;
  it('a team that keeps winning earns its points again each round', () => {
    const results = { WILD_CARD: ['SEA'], DIVISIONAL: ['SEA'], CONF_CHAMP: ['SEA'], SUPER_BOWL: ['SEA'] };
    expect(scorePlayoffEntry({ SEA: 14 }, results, m)).toBe(14 + 28 + 42 + 56);
  });
  it('sums across teams and ignores teams the entry did not rank', () => {
    expect(scorePlayoffEntry({ SEA: 14, NE: 3 }, { WILD_CARD: ['SEA', 'NE', 'BUF'] }, m)).toBe(17);
  });
  it('a winner listed twice in a round counts once', () => {
    expect(scorePlayoffEntry({ SEA: 14 }, { WILD_CARD: ['SEA', 'SEA'] }, m)).toBe(14);
  });
  it('is 0 with no results, and survives missing rankings', () => {
    expect(scorePlayoffEntry(fullRanking(), {}, m)).toBe(0);
    expect(scorePlayoffEntry(undefined, { WILD_CARD: ['SEA'] }, m)).toBe(0);
  });
  it('a 0 multiplier scores that round as 0', () => {
    expect(scorePlayoffEntry({ SEA: 14 }, { SUPER_BOWL: ['SEA'] }, { ...m, SUPER_BOWL: 0 })).toBe(0);
  });
});

describe('validatePlayoffRankings', () => {
  it('accepts every team ranked once with 1..14', () => {
    expect(validatePlayoffRankings(fullRanking(), IDS)).toBeNull();
  });
  it('refuses the top value on every team (the old hole)', () => {
    const all14 = Object.fromEntries(IDS.map((id) => [id, 14]));
    expect(validatePlayoffRankings(all14, IDS)).toMatch(/used more than once/);
  });
  it('refuses a ranking that leaves teams out', () => {
    expect(validatePlayoffRankings({ SEA: 14 }, IDS)).toMatch(/Rank all 14 teams/);
  });
  it('refuses 0, a fraction, a value over N, and an unknown team', () => {
    expect(validatePlayoffRankings({ ...fullRanking(), GB: 0 }, IDS)).toMatch(/whole number from 1 to 14/);
    expect(validatePlayoffRankings({ ...fullRanking(), GB: 1.5 }, IDS)).toMatch(/whole number/);
    expect(validatePlayoffRankings({ ...fullRanking(), GB: 15 }, IDS)).toMatch(/whole number/);
    const { GB: _gb, ...rest } = fullRanking();
    expect(validatePlayoffRankings({ ...rest, DAL: 1 }, IDS)).toMatch(/Unknown team/);
  });
  it('refuses any ranking while the pool has no teams', () => {
    expect(validatePlayoffRankings(fullRanking(), [])).toMatch(/not set/);
  });
});

describe('season', () => {
  it('January and February belong to the season of the year before', () => {
    expect(playoffSeasonFor(Date.UTC(2026, 11, 2))).toBe('2026');
    expect(playoffSeasonFor(Date.UTC(2027, 0, 10))).toBe('2026');
    expect(playoffSeasonFor(Date.UTC(2027, 1, 14))).toBe('2026');
    expect(playoffSeasonFor(Date.UTC(2027, 8, 10))).toBe('2027');
  });
  it('a pool with no season is no season', () => {
    expect(isPlayoffSeason('2026', '2026')).toBe(true);
    expect(isPlayoffSeason(2026, '2026')).toBe(true);
    expect(isPlayoffSeason('2025', '2026')).toBe(false);
    expect(isPlayoffSeason(undefined, '2026')).toBe(false);
  });
});

describe('playoffPicksClosed', () => {
  const now = 1_800_000_000_000;
  it('open before the lock time, closed from the lock time on', () => {
    expect(playoffPicksClosed({ isLocked: false, lockDate: now + 1 }, now)).toBe(false);
    expect(playoffPicksClosed({ isLocked: false, lockDate: now }, now)).toBe(true);
  });
  it('closed when the commissioner locked it', () => {
    expect(playoffPicksClosed({ isLocked: true, lockDate: now + 1 }, now)).toBe(true);
  });
  it('closed once any result exists, even unlocked with no lock time', () => {
    expect(playoffPicksClosed({ isLocked: false, results: { WILD_CARD: ['SEA'] } }, now)).toBe(true);
    expect(hasAnyPlayoffResult({ WILD_CARD: [] })).toBe(false);
  });
  it('reads a Firestore Timestamp lock time', () => {
    expect(playoffPicksClosed({ lockDate: { toMillis: () => now - 1 } }, now)).toBe(true);
  });
});

describe('playoffLockAt: the first kickoff closes every pool of the season', () => {
  const KICKOFF = playoffKickoffFor('2026')!;
  const pool = (over: object) => ({ season: '2026', createdAt: KICKOFF - 1, lockDate: KICKOFF - 60_000, ...over });

  it('is the earlier of the stored lock time and the kickoff', () => {
    expect(playoffLockAt(pool({}))).toBe(KICKOFF - 60_000);
    expect(playoffLockAt(pool({ lockDate: KICKOFF + 1 }))).toBe(KICKOFF);
    expect(playoffLockAt(pool({ lockDate: { toMillis: () => KICKOFF + 1 } }))).toBe(KICKOFF);
  });
  it('is the kickoff when the stored lock time is missing or cannot be read', () => {
    for (const lockDate of [undefined, null, 'soon', NaN, {}, { seconds: NaN }, { _seconds: Infinity }, { toMillis: () => NaN }]) {
      expect(playoffLockAt(pool({ lockDate }))).toBe(KICKOFF);
      expect(playoffPicksClosed(pool({ lockDate }), KICKOFF)).toBe(true);
    }
  });
  it('a pool from before createdAt was stored closes at the kickoff too', () => {
    expect(playoffLockAt(pool({ createdAt: undefined, lockDate: KICKOFF + 1 }))).toBe(KICKOFF);
  });
  it('a pool made at or after the kickoff keeps its own lock time', () => {
    const late = KICKOFF + 86_400_000;
    for (const createdAt of [KICKOFF, { toMillis: () => KICKOFF + 1 }, { seconds: KICKOFF / 1000 }]) {
      expect(playoffLockAt(pool({ createdAt, lockDate: late }))).toBe(late);
    }
  });
  it('a season with no kickoff on file keeps the stored lock time', () => {
    for (const season of ['2025', '2027', undefined, null, {}]) {
      expect(playoffKickoffFor(season)).toBeNull();
      expect(playoffLockAt(pool({ season, lockDate: KICKOFF + 1 }))).toBe(KICKOFF + 1);
      expect(playoffLockAt(pool({ season, lockDate: undefined }))).toBeNull();
    }
  });
  it('closes picks at the kickoff itself, not a moment before', () => {
    const late = pool({ lockDate: KICKOFF + 86_400_000, isLocked: false });
    expect(playoffPicksClosed(late, KICKOFF - 1)).toBe(false);
    expect(playoffPicksClosed(late, KICKOFF)).toBe(true);
  });
});

describe('playoffLockDue', () => {
  it('names each case', () => {
    expect(playoffLockDue(undefined, 10)).toBe('none');
    expect(playoffLockDue('soon', 10)).toBe('invalid');
    expect(playoffLockDue(11, 10)).toBe('waiting');
    expect(playoffLockDue(10, 10)).toBe('due');
  });
});

describe('eliminatedPlayoffTeams', () => {
  it('uses the losers the feed reported', () => {
    expect([...eliminatedPlayoffTeams(TEAMS, {}, ['GB', 'XXX'])]).toEqual(['GB']);
  });
  it('a complete Wild Card round puts out every non-winner except the two top seeds', () => {
    const wc = ['NE', 'JAX', 'HOU', 'CHI', 'PHI', 'LAR'];
    const out = eliminatedPlayoffTeams(TEAMS, { WILD_CARD: wc });
    expect([...out].sort()).toEqual(['BUF', 'CAR', 'GB', 'LAC', 'PIT', 'SF'].sort());
    expect(out.has('DEN')).toBe(false);
    expect(out.has('SEA')).toBe(false);
  });
  it('an incomplete round proves nothing', () => {
    expect(eliminatedPlayoffTeams(TEAMS, { WILD_CARD: ['NE'] }).size).toBe(0);
  });
  it('after the Super Bowl only the champion is left', () => {
    const out = eliminatedPlayoffTeams(TEAMS, { SUPER_BOWL: ['SEA'] });
    expect(out.size).toBe(13);
    expect(out.has('SEA')).toBe(false);
  });
  it('withEliminated returns the same array when nothing changes', () => {
    expect(withEliminated(TEAMS, new Set())).toBe(TEAMS);
    const next = withEliminated(TEAMS, new Set(['GB']));
    expect(next).not.toBe(TEAMS);
    expect(next.find((t) => t.id === 'GB')?.eliminated).toBe(true);
  });
});

describe('rankPlayoffEntries', () => {
  const e = (name: string, totalScore: number, tiebreaker: number) => ({ name, totalScore, tiebreaker });
  it('before the Super Bowl total is known, tied scores share a rank', () => {
    const ranked = rankPlayoffEntries([e('a', 50, 40), e('b', 60, 10), e('c', 50, 45)], null);
    expect(ranked.map((r) => [r.name, r.rank])).toEqual([['b', 1], ['a', 2], ['c', 2]]);
  });
  it('once it is known, the closest guess wins the tie, over or under', () => {
    const ranked = rankPlayoffEntries([e('a', 50, 30), e('b', 50, 44), e('c', 50, 60)], 42);
    expect(ranked.map((r) => [r.name, r.rank])).toEqual([['b', 1], ['a', 2], ['c', 3]]);
  });
  it('entries tied on score and on distance still share a rank', () => {
    const ranked = rankPlayoffEntries([e('a', 50, 40), e('b', 50, 44), e('c', 10, 42)], 42);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
});

describe('PLAYOFF_ENTRY_ID_PATTERN', () => {
  it('accepts a generated id and refuses a field-path id', () => {
    expect(PLAYOFF_ENTRY_ID_PATTERN.test('uid123_1767034800000')).toBe(true);
    expect(PLAYOFF_ENTRY_ID_PATTERN.test('a.b')).toBe(false);
    expect(PLAYOFF_ENTRY_ID_PATTERN.test('a/b')).toBe(false);
    expect(PLAYOFF_ENTRY_ID_PATTERN.test('')).toBe(false);
  });
});

describe('wildCardMatchups', () => {
  const field = () => (['AFC', 'NFC'] as const).flatMap((conference) =>
    [1, 2, 3, 4, 5, 6, 7].map((seed) => ({ id: `${conference}${seed}`, conference, seed })));

  it('pairs 2 v 7, 3 v 6 and 4 v 5 in each conference, the higher seed at home, and gives seed 1 the bye', () => {
    const got = wildCardMatchups(field());
    expect(got?.matchups.map((m) => `${m.away.id}@${m.home.id}`)).toEqual([
      'AFC7@AFC2', 'AFC6@AFC3', 'AFC5@AFC4', 'NFC7@NFC2', 'NFC6@NFC3', 'NFC5@NFC4',
    ]);
    expect(got?.byes.map((t) => t.id)).toEqual(['AFC1', 'NFC1']);
  });

  it('does not depend on the order the teams are stored in', () => {
    expect(wildCardMatchups([...field()].reverse())).toEqual(wildCardMatchups(field()));
  });

  it('is null while the field is not complete', () => {
    expect(wildCardMatchups([])).toBeNull();
    expect(wildCardMatchups(null)).toBeNull();
    expect(wildCardMatchups(field().slice(0, 13))).toBeNull();
    const twoSevens = field().map((t) => (t.id === 'AFC6' ? { ...t, seed: 7 } : t));
    expect(wildCardMatchups(twoSevens)).toBeNull();
    const noSeed = field().map((t) => (t.id === 'NFC3' ? { ...t, seed: 0 } : t));
    expect(wildCardMatchups(noSeed)).toBeNull();
    const oneConference = field().map((t) => ({ ...t, conference: 'AFC' }));
    expect(wildCardMatchups(oneConference)).toBeNull();
  });
});
