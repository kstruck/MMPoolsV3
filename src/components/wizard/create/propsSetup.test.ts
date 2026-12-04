import { describe, it, expect } from 'vitest';
import {
  answerRows, cleanAnswers, lockMillisFor, lockChoiceOpen, openLockChoice, lockAsTyped,
  LOCK_CHOICES, LOCK_CUSTOM, LOCK_DEFAULT, seedCategories, filterSeeds, seedIsAdded, seedToQuestion, toLocalInputValue,
} from './propsSetup';
import { propOptionsProblem } from '@shared/propsRules';
import type { PropSeed } from '../../../types';

const seed = (id: string, text: string, options: string[], category?: string, categories?: string[]): PropSeed =>
  ({ id, text, options, category, categories, createdAt: 1 });

describe('the answer boxes', () => {
  it('start with each stored answer as it is, and never fewer than two boxes', () => {
    expect(answerRows(['Heads', 'Tails'])).toEqual(['Heads', 'Tails']);
    expect(answerRows(['Heads'])).toEqual(['Heads', '']);
    expect(answerRows([])).toEqual(['', '']);
    expect(answerRows(['', ''])).toEqual(['', '']);
    expect(answerRows(undefined)).toEqual(['', '']);
    expect(answerRows(['A', 'B', 'C'])).toEqual(['A', 'B', 'C']);
  });

  it('store each answer trimmed, with the empty boxes left out', () => {
    expect(cleanAnswers([' Heads ', '', 'Tails', '  '])).toEqual(['Heads', 'Tails']);
    expect(cleanAnswers(['', ''])).toEqual([]);
  });

  // codex r1: one box split on commas cut this answer in two.
  it('keep an answer that holds a comma whole, there and back', () => {
    const stored = ['1,000 yards or more', 'Under 1,000 yards'];
    expect(cleanAnswers(answerRows(stored))).toEqual(stored);
    expect(propOptionsProblem(cleanAnswers(answerRows(stored)))).toBeNull();
  });

  it('one answer is not enough for the shared rule; two are', () => {
    expect(propOptionsProblem(cleanAnswers(['Heads', '']))).not.toBeNull();
    expect(propOptionsProblem(cleanAnswers(['Heads', 'Tails']))).toBeNull();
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

describe('a lock choice whose time has passed', () => {
  const kickoff = Date.UTC(2026, 11, 6, 18, 0);
  const minutes = (n: number) => kickoff - n * 60_000;

  it('is open only while its time is in the future; a typed time is always open', () => {
    expect(lockChoiceOpen(kickoff, '5', minutes(6))).toBe(true);
    expect(lockChoiceOpen(kickoff, '5', minutes(5))).toBe(false);
    expect(lockChoiceOpen(kickoff, '5', minutes(3))).toBe(false);
    expect(lockChoiceOpen(kickoff, '0', minutes(3))).toBe(true);
    expect(lockChoiceOpen(kickoff, LOCK_CUSTOM, kickoff + 1)).toBe(true);
    expect(lockChoiceOpen(kickoff, '7', minutes(60))).toBe(false);
  });

  it('a picked game gets the wanted choice when it is open', () => {
    expect(openLockChoice(kickoff, '5', minutes(90))).toBe('5');
    expect(openLockChoice(kickoff, '60', minutes(90))).toBe('60');
  });

  it('else the longest notice still open, never one that has passed', () => {
    // 3 minutes to kickoff: 5 minutes before has passed; 1 minute before has not.
    expect(openLockChoice(kickoff, '5', minutes(3))).toBe('1');
    // 40 minutes to kickoff, 1 hour wanted: 30 minutes before is the longest left.
    expect(openLockChoice(kickoff, '60', minutes(40))).toBe('30');
    // 30 seconds to kickoff: only "at kickoff" is left.
    expect(openLockChoice(kickoff, '5', kickoff - 30_000)).toBe('0');
    // Kickoff has passed: nothing is left, so the time is typed.
    expect(openLockChoice(kickoff, '5', kickoff)).toBe(LOCK_CUSTOM);
    for (const now of [minutes(3), minutes(40), kickoff - 30_000]) {
      expect(lockChoiceOpen(kickoff, openLockChoice(kickoff, '60', now), now)).toBe(true);
    }
  });
});

describe('lockAsTyped', () => {
  it('turns a stored instant into the text the typed box takes, and keeps text', () => {
    const at = new Date(2026, 11, 6, 12, 55).getTime();
    expect(lockAsTyped(at)).toBe('2026-12-06T12:55');
    expect(lockAsTyped('2026-12-06T12:55')).toBe('2026-12-06T12:55');
    expect(lockAsTyped('')).toBe('');
    expect(lockAsTyped(undefined)).toBe('');
    expect(lockAsTyped(NaN)).toBe('');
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
