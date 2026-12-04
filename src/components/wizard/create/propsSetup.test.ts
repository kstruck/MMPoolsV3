import { describe, it, expect } from 'vitest';
import {
  parseOptionsText, optionsText, lockMillisFor, LOCK_CHOICES, LOCK_CUSTOM, LOCK_DEFAULT,
  seedCategories, filterSeeds, seedIsAdded, seedToQuestion, toLocalInputValue,
} from './propsSetup';
import { propOptionsProblem } from '@shared/propsRules';
import type { PropSeed } from '../../../types';

const seed = (id: string, text: string, options: string[], category?: string, categories?: string[]): PropSeed =>
  ({ id, text, options, category, categories, createdAt: 1 });

describe('parseOptionsText', () => {
  it('splits on commas, trims, and drops blanks', () => {
    expect(parseOptionsText('Heads, Tails')).toEqual(['Heads', 'Tails']);
    expect(parseOptionsText(' Jahmyr Gibbs ,Josh Jacobs,, ')).toEqual(['Jahmyr Gibbs', 'Josh Jacobs']);
    expect(parseOptionsText('')).toEqual([]);
    expect(parseOptionsText(',')).toEqual([]);
  });

  it('a half-typed list is one answer, which the shared rule refuses', () => {
    expect(parseOptionsText('Heads,')).toEqual(['Heads']);
    expect(propOptionsProblem(parseOptionsText('Heads,'))).not.toBeNull();
    expect(propOptionsProblem(parseOptionsText('Heads, Tails'))).toBeNull();
  });
});

describe('optionsText', () => {
  it('joins stored answers and leaves out blanks', () => {
    expect(optionsText(['Heads', 'Tails'])).toBe('Heads, Tails');
    expect(optionsText(['', ''])).toBe('');
    expect(optionsText(undefined)).toBe('');
  });
});

describe('lockMillisFor', () => {
  const kickoff = Date.UTC(2026, 11, 6, 18, 0);

  it('is kickoff less the minutes of the choice', () => {
    expect(lockMillisFor(kickoff, '0')).toBe(kickoff);
    expect(lockMillisFor(kickoff, '1')).toBe(kickoff - 60_000);
    expect(lockMillisFor(kickoff, '5')).toBe(kickoff - 5 * 60_000);
    expect(lockMillisFor(kickoff, '60')).toBe(kickoff - 3_600_000);
  });

  it('is null for a typed time, an unknown choice and a kickoff that is not a time', () => {
    expect(lockMillisFor(kickoff, LOCK_CUSTOM)).toBeNull();
    expect(lockMillisFor(kickoff, '7')).toBeNull();
    expect(lockMillisFor(kickoff, undefined)).toBeNull();
    expect(lockMillisFor(undefined, '5')).toBeNull();
    expect(lockMillisFor(NaN, '5')).toBeNull();
    expect(lockMillisFor(0, '5')).toBeNull();
  });

  it('every choice on the list but the typed one gives a time, and the default is on the list', () => {
    for (const c of LOCK_CHOICES) {
      expect(lockMillisFor(kickoff, c.value) === null, c.value).toBe(c.value === LOCK_CUSTOM);
    }
    expect(LOCK_CHOICES.some((c) => c.value === LOCK_DEFAULT)).toBe(true);
    // Never AFTER kickoff: a card could be changed while the game is played.
    for (const c of LOCK_CHOICES) {
      const at = lockMillisFor(kickoff, c.value);
      if (at !== null) expect(at).toBeLessThanOrEqual(kickoff);
    }
  });
});

describe('toLocalInputValue', () => {
  it('is the local date and time to the minute', () => {
    expect(toLocalInputValue(new Date(2026, 11, 6, 9, 5))).toBe('2026-12-06T09:05');
  });
});

describe('the library', () => {
  const seeds = [
    seed('a', 'Who wins the coin toss?', ['Heads', 'Tails'], 'Game'),
    seed('b', 'Total field goals?', ['0-1', '2-3'], undefined, ['Kicking', 'Game']),
    seed('c', 'Anthem length?', ['Over', 'Under'], 'Fun'),
  ];

  it('lists every category one time, sorted, after All', () => {
    expect(seedCategories(seeds)).toEqual(['All', 'Fun', 'Game', 'Kicking']);
    expect(seedCategories([])).toEqual(['All']);
  });

  it('filters by category (either field) and by search text', () => {
    expect(filterSeeds(seeds, '', 'All').map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(filterSeeds(seeds, '', 'Game').map((s) => s.id)).toEqual(['a', 'b']);
    expect(filterSeeds(seeds, '', 'Kicking').map((s) => s.id)).toEqual(['b']);
    expect(filterSeeds(seeds, '  COIN ', 'All').map((s) => s.id)).toEqual(['a']);
    expect(filterSeeds(seeds, 'coin', 'Fun')).toEqual([]);
  });

  it('a seed is added when a question has the same prompt, whatever the case', () => {
    expect(seedIsAdded([{ text: ' who wins the coin toss? ' }], seeds[0])).toBe(true);
    expect(seedIsAdded([{ text: 'Other' }, null], seeds[0])).toBe(false);
    expect(seedIsAdded(undefined, seeds[0])).toBe(false);
  });

  it('a seed becomes a question with a copy of its answers', () => {
    const q = seedToQuestion(seeds[0]);
    expect(q).toEqual({ text: 'Who wins the coin toss?', options: ['Heads', 'Tails'] });
    expect(q.options).not.toBe(seeds[0].options);
    expect(seedToQuestion({ text: ' Q ', options: [' A ', '', 'B'] })).toEqual({ text: 'Q', options: ['A', 'B'] });
  });
});
