import { describe, it, expect } from 'vitest';
import { buildPlayoffLeaderboard, entriesLeftForPlayer, entryPicksShown, knownSuperBowlTotal, ownEntriesWithPicks, playoffFieldReady } from './playoffBoard';

const entry = (name: string, rankings: Record<string, number>, tiebreaker = 40) =>
  ({ userId: `u-${name}`, userName: name, entryName: name, rankings, tiebreaker });

describe('buildPlayoffLeaderboard', () => {
  it('scores each round with the pool\'s multipliers', () => {
    const [row] = buildPlayoffLeaderboard({
      entries: { a: entry('Ann', { SEA: 14, NE: 9 }) },
      results: { WILD_CARD: ['SEA', 'NE'], DIVISIONAL: ['SEA'] },
      settings: { scoring: { roundMultipliers: { WILD_CARD: 1, DIVISIONAL: 5, CONF_CHAMP: 3, SUPER_BOWL: 4 } } },
    });
    expect(row.roundScores).toEqual({ WILD_CARD: 23, DIVISIONAL: 70, CONF_CHAMP: 0, SUPER_BOWL: 0 });
    expect(row.totalScore).toBe(93);
    expect(row.entryKey).toBe('a');
  });

  it('uses the shared default 1/2/3/4 when the pool stores no multipliers', () => {
    const [row] = buildPlayoffLeaderboard({
      entries: { a: entry('Ann', { SEA: 10 }) },
      results: { WILD_CARD: ['SEA'], DIVISIONAL: ['SEA'], CONF_CHAMP: ['SEA'], SUPER_BOWL: ['SEA'] },
    });
    expect(row.totalScore).toBe(10 * (1 + 2 + 3 + 4));
  });

  it('a stored multiplier of 0 scores 0, not 1', () => {
    const [row] = buildPlayoffLeaderboard({
      entries: { a: entry('Ann', { SEA: 10 }) },
      results: { WILD_CARD: ['SEA'] },
      settings: { scoring: { roundMultipliers: { WILD_CARD: 0, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 } } },
    });
    expect(row.totalScore).toBe(0);
  });

  it('entries tied on the total share a rank while the Super Bowl total is not known', () => {
    const rows = buildPlayoffLeaderboard({
      entries: { z: entry('Zed', { SEA: 5 }, 30), a: entry('Ann', { SEA: 5 }, 60), b: entry('Bob', { SEA: 9 }) },
      results: { WILD_CARD: ['SEA'] },
    });
    expect(rows.map((r) => [r.userName, r.rank])).toEqual([['Bob', 1], ['Ann', 2], ['Zed', 2]]);
    expect(rows[1].tiebreakerOff).toBeNull();
  });

  it('once the total is known, the closest tiebreaker guess wins the tie', () => {
    const rows = buildPlayoffLeaderboard({
      entries: { z: entry('Zed', { SEA: 5 }, 44), a: entry('Ann', { SEA: 5 }, 60) },
      results: { WILD_CARD: ['SEA'] },
      superBowlTotal: 42,
    });
    expect(rows.map((r) => [r.userName, r.rank, r.tiebreakerOff])).toEqual([['Zed', 1, 2], ['Ann', 2, 18]]);
  });

  it('a tie on the total AND on the distance is still a shared rank', () => {
    const rows = buildPlayoffLeaderboard({
      entries: { z: entry('Zed', { SEA: 5 }, 44), a: entry('Ann', { SEA: 5 }, 40) },
      results: { WILD_CARD: ['SEA'] },
      superBowlTotal: 42,
    });
    expect(rows.map((r) => r.rank)).toEqual([1, 1]);
  });

  it('has no rows for a pool with no entries', () => {
    expect(buildPlayoffLeaderboard({})).toEqual([]);
  });
});

describe('knownSuperBowlTotal', () => {
  it('is the number, or null when missing or not a number', () => {
    expect(knownSuperBowlTotal({ superBowlTotal: 42 })).toBe(42);
    expect(knownSuperBowlTotal({ superBowlTotal: null })).toBeNull();
    expect(knownSuperBowlTotal({})).toBeNull();
  });
});

describe('playoffFieldReady', () => {
  it('needs all 14 teams', () => {
    expect(playoffFieldReady(Array.from({ length: 14 }, (_, i) => i))).toBe(true);
    expect(playoffFieldReady(Array.from({ length: 13 }, (_, i) => i))).toBe(false);
    expect(playoffFieldReady([])).toBe(false);
    expect(playoffFieldReady(undefined)).toBe(false);
  });
});

describe('entriesLeftForPlayer', () => {
  const entries = { a: { userId: 'u1' }, b: { userId: 'u1' }, c: { userId: 'u2' } };
  it('counts against the per-player limit', () => {
    expect(entriesLeftForPlayer({ settings: { maxEntriesPerUser: 2 }, entries }, 'u1')).toBe(0);
    expect(entriesLeftForPlayer({ settings: { maxEntriesPerUser: 3 }, entries }, 'u1')).toBe(1);
    expect(entriesLeftForPlayer({ settings: { maxEntriesPerUser: 1 }, entries }, 'u3')).toBe(1);
  });
  it('uses the server default of 50 when the pool stores no limit', () => {
    expect(entriesLeftForPlayer({ entries }, 'u1')).toBe(48);
  });
  it('also counts against the pool-wide limit', () => {
    expect(entriesLeftForPlayer({ settings: { maxEntriesPerUser: 5, maxEntriesTotal: 3 }, entries }, 'u2')).toBe(0);
    expect(entriesLeftForPlayer({ settings: { maxEntriesPerUser: 5, maxEntriesTotal: 4 }, entries }, 'u2')).toBe(1);
  });
  // codex PR 3 r3: the server refuses entry 501 on every pool.
  it('counts against the server limit of 500 entries, whatever the pool says', () => {
    const many = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`e${n}`, { userId: `p${n}` }]));
    expect(entriesLeftForPlayer({ entries: many(500) }, 'u9')).toBe(0);
    expect(entriesLeftForPlayer({ settings: { maxEntriesTotal: 900 }, entries: many(500) }, 'u9')).toBe(0);
    expect(entriesLeftForPlayer({ entries: many(499) }, 'u9')).toBe(1);
  });
});

// PR 3: while picks are open the pool document holds no rankings.
describe('ownEntriesWithPicks', () => {
  const bare = (userId: string, name: string) => ({ userId, userName: name, entryName: name });
  const open = { entries: { a1: bare('ann', 'Ann 1'), a2: bare('ann', 'Ann 2'), b1: bare('bob', 'Bob') }, picksRevealed: false };
  const picks = { a1: { rankings: { SEA: 14 }, tiebreaker: 41 }, a2: { rankings: { SEA: 3 }, tiebreaker: 52 } };

  it('gives each of the player\'s entries its own picks while the pool is open', () => {
    const mine = ownEntriesWithPicks(open, 'ann', picks);
    expect(mine.map((e) => e.id)).toEqual(['a1', 'a2']);
    expect(mine[0]).toMatchObject({ rankings: { SEA: 14 }, tiebreaker: 41 });
    expect(mine[1]).toMatchObject({ rankings: { SEA: 3 }, tiebreaker: 52 });
  });

  it('never gives another player\'s entry, with or without picks for its id', () => {
    const mine = ownEntriesWithPicks(open, 'ann', { ...picks, b1: { rankings: { SEA: 1 }, tiebreaker: 9 } });
    expect(mine.some((e) => e.userId !== 'ann')).toBe(false);
    expect(ownEntriesWithPicks(open, undefined, picks)).toEqual([]);
  });

  it('keeps the pool document\'s rankings on an old pool with no picks document', () => {
    const old = { entries: { a1: { ...bare('ann', 'Ann'), rankings: { SEA: 7 }, tiebreaker: 33 } } };
    expect(ownEntriesWithPicks(old, 'ann', {})[0]).toMatchObject({ rankings: { SEA: 7 }, tiebreaker: 33 });
  });

  // codex PR 3 r3. The entry and its picks come by two listeners; a save
  // writes one time to both.
  describe('the entry and its picks are not in step', () => {
    const at = (submittedAt: number) => ({
      entries: { a1: { ...bare('ann', 'Ann'), submittedAt, rankings: undefined as Record<string, number> | undefined } },
      picksRevealed: false,
    });
    const saved = (updatedAt: number) => ({ a1: { rankings: { SEA: 14 }, tiebreaker: 41, updatedAt } });

    it('gives the picks when both have the time of the same save', () => {
      expect(ownEntriesWithPicks(at(100), 'ann', saved(100))[0]).toMatchObject({ rankings: { SEA: 14 }, tiebreaker: 41 });
    });

    it('gives NO picks when one of the two is from an older save', () => {
      expect(ownEntriesWithPicks(at(200), 'ann', saved(100))[0].rankings).toBeUndefined();
      expect(ownEntriesWithPicks(at(100), 'ann', saved(200))[0].rankings).toBeUndefined();
    });

    it('gives NO picks while neither has this page\'s own last save yet', () => {
      // Both are in step with each other (100), but the page saved at 200.
      expect(ownEntriesWithPicks(at(100), 'ann', saved(100), { a1: 200 })[0].rankings).toBeUndefined();
      expect(ownEntriesWithPicks(at(200), 'ann', saved(200), { a1: 200 })[0]).toMatchObject({ rankings: { SEA: 14 } });
      // A later save from another tab is newer than this page's own: in step.
      expect(ownEntriesWithPicks(at(300), 'ann', saved(300), { a1: 200 })[0]).toMatchObject({ rankings: { SEA: 14 } });
    });

    it('does not fall back to old public rankings when the picks are behind', () => {
      const legacy = { entries: { a1: { ...bare('ann', 'Ann'), submittedAt: 100, rankings: { SEA: 1 }, tiebreaker: 9 } } };
      expect(ownEntriesWithPicks(legacy, 'ann', saved(200))[0].rankings).toBeUndefined();
    });
  });

  it('uses the pool document once the picks are revealed', () => {
    const revealed = { entries: { a1: { ...bare('ann', 'Ann'), rankings: { SEA: 7 }, tiebreaker: 33 } }, picksRevealed: true };
    expect(ownEntriesWithPicks(revealed, 'ann', { a1: { rankings: { SEA: 1 }, tiebreaker: 1 } })[0])
      .toMatchObject({ rankings: { SEA: 7 }, tiebreaker: 33 });
  });
});

describe('entryPicksShown', () => {
  it('is false for an entry with no rankings, and true once it has them', () => {
    expect(entryPicksShown({})).toBe(false);
    expect(entryPicksShown({ rankings: {} })).toBe(false);
    expect(entryPicksShown({ rankings: { SEA: 14 } })).toBe(true);
  });
});
