import { describe, it, expect } from 'vitest';
import { rankBracketEntries } from '../bracketScoring';

/** The ranking rule moved out of scoreTournamentEntries; these are the results it gave there. */
const tournament = {
  games: {
    g1: { round: 1, homeTeamId: 'W', awayTeamId: 'X', winnerTeamId: 'W', status: 'FINAL' },
    g2: { round: 2, homeTeamId: 'W', awayTeamId: 'Y', winnerTeamId: 'W', status: 'FINAL', homeScore: 70, awayScore: 60 },
  },
  slots: { s1: { gameId: 'g1' }, s2: { gameId: 'g2' } },
};
const right = { s1: 'W', s2: 'W' };
const ranks = (entries: Array<{ id: string; picks?: object; tieBreakerPrediction?: number }>, tieBreakers?: object) =>
  Object.fromEntries(rankBracketEntries(
    entries.map((e) => ({ picks: right, ...e })) as never, tournament as never, { scoringSystem: 'CLASSIC', tieBreakers } as never,
  ).map(({ entry }) => [entry.id, [entry.score, entry.rank]]));

describe('rankBracketEntries', () => {
  it('ranks by score and leaves a gap after a tie', () => {
    expect(ranks([{ id: 'low', picks: {} }, { id: 'a' }, { id: 'b' }])).toEqual({ a: [30, 1], b: [30, 1], low: [0, 3] });
  });

  it('breaks a tie by the closest final total (130)', () => {
    expect(ranks([{ id: 'far', tieBreakerPrediction: 110 }, { id: 'over', tieBreakerPrediction: 135 }, { id: 'under', tieBreakerPrediction: 125 }]))
      .toEqual({ over: [30, 1], under: [30, 1], far: [30, 3] });
  });

  it('prefers a total that is not over, when the pool asks for that', () => {
    expect(ranks([{ id: 'over', tieBreakerPrediction: 131 }, { id: 'under', tieBreakerPrediction: 110 }], { closestUnder: true }))
      .toEqual({ under: [30, 1], over: [30, 2] });
  });

  it('does not change the entries it is given', () => {
    const given = { id: 'a', picks: right, score: 1, rank: 9 };
    rankBracketEntries([given] as never, tournament as never, { scoringSystem: 'CLASSIC' } as never);
    expect(given).toMatchObject({ score: 1, rank: 9 });
  });
});
