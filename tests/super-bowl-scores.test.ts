import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkpoints, gamesByYear, pairCounts, scoresCsv } from '../src/components/articles/superBowlScores';
import games from '../src/components/articles/superBowlScores.json';

it('keeps the deployed sample equal to the ten reviewed game records', () => {
    expect(games).toEqual(JSON.parse(readFileSync(resolve('docs/seo-release/games.json'), 'utf8')));
    expect(gamesByYear.map(game => game.year)).toEqual(Array.from({length:10}, (_, i) => String(2016+i)));
    expect(new Set(gamesByYear.map(game => game.source)).size).toBe(10);
});

it('keeps the away team first and includes overtime only in the final', () => {
    expect(gamesByYear[1].scores).toEqual([[0,0],[3,21],[9,28],[28,28],[34,28]]);
    expect(gamesByYear[8].scores).toEqual([[0,0],[10,3],[10,13],[19,19],[22,25]]);
    expect(gamesByYear[9].scores[1]).toEqual([0,24]);
    expect(pairCounts(0)[0]).toEqual(['0–0',4]);
    for (const [index] of checkpoints.entries()) {
        expect(pairCounts(index).reduce((sum,[,count])=>sum+count,0)).toBe(10);
    }
});

it('exports one game per row and separate numeric scores for every checkpoint', () => {
    const lines = scoresCsv.trim().split('\r\n');
    expect(lines).toHaveLength(11);
    for (const line of lines) expect(line.split(',')).toHaveLength(13);
    expect(lines[9]).toBe('2024,SF / KC,0,0,10,3,10,13,19,19,22,25,https://www.espn.com/nfl/game/_/gameId/401547378');
});
