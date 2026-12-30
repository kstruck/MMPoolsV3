import games from './superBowlScores.json';

export const checkpoints = ['First quarter', 'Halftime', 'Third quarter', 'End of regulation', 'Final including overtime'] as const;

export const gamesByYear = games.map(({ date, id, teams }) => ({
    year: date.slice(0, 4),
    teams: teams.map(team => team.name).join(' / '),
    source: 'https://www.espn.com/nfl/game/_/gameId/' + id,
    scores: [1, 2, 3, 4, undefined].map(end =>
        teams.map(team => team.points.slice(0, end).reduce((sum, points) => sum + points, 0))),
}));

export function pairCounts(index: number) {
    const counts = new Map<string, number>();
    for (const game of gamesByYear) {
        const digits = game.scores[index].map(score => score % 10).join('–');
        counts.set(digits, (counts.get(digits) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
}

// Separate numeric columns avoid spreadsheet auto-conversion of scores to dates.
export const scoresCsv = [
    ['Year', 'Away / home', ...checkpoints.flatMap(label => [label + ' away', label + ' home']), 'Source'],
    ...gamesByYear.map(game => [game.year, game.teams, ...game.scores.flat(), game.source]),
].map(row => row.join(',')).join('\r\n') + '\r\n';
