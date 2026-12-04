import type { PropSeed } from '../../../types';

/**
 * The logic of the Props wizard's setup step, apart from its screen
 * (`CreatePropsPool.tsx`), so each rule has a test that RUNS it.
 */

/**
 * ONE ANSWER PER BOX (codex r1 on this step). The answers of a question were
 * typed into one box, split on commas. Two defects came from that. The box
 * showed the stored list joined back together, so a comma or a space was
 * removed the moment it was typed and no second answer could be entered
 * (Kevin, 2026-12-04). And an answer that HOLDS a comma ("1,000 yards or
 * more", which the library can have) was cut in two on the first edit.
 *
 * `answerRows` is what the boxes start with; `cleanAnswers` is what is stored.
 */
export const ANSWER_ROWS_MIN = 2;

/** The boxes for a stored list of answers: each answer as it is, and never fewer than two boxes. */
export function answerRows(options: unknown): string[] {
  const rows = Array.isArray(options) ? options.map((o) => String(o ?? '')).filter((o) => o.trim() !== '') : [];
  while (rows.length < ANSWER_ROWS_MIN) rows.push('');
  return rows;
}

/** What is stored for the boxes: each answer trimmed, the empty boxes left out. */
export function cleanAnswers(rows: readonly string[]): string[] {
  return rows.map((r) => r.trim()).filter(Boolean);
}

/** A Date as the value a `datetime-local` input takes, in the reader's own time zone. */
export function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `custom` is a time the commissioner types; every other value is minutes before kickoff. */
export const LOCK_CUSTOM = 'custom';

export const LOCK_CHOICES: readonly { value: string; label: string }[] = [
  { value: '0', label: 'At kickoff' },
  { value: '1', label: '1 minute before kickoff' },
  { value: '5', label: '5 minutes before kickoff' },
  { value: '15', label: '15 minutes before kickoff' },
  { value: '30', label: '30 minutes before kickoff' },
  { value: '60', label: '1 hour before kickoff' },
  { value: LOCK_CUSTOM, label: 'A time I set' },
];

/** The choice a newly picked game starts with, when that time has not passed. */
export const LOCK_DEFAULT = '5';

/**
 * The lock time for a picked game and a choice, as epoch ms. `null` for
 * `custom` (the commissioner types it), for a choice that is not on the list,
 * and for a kickoff that is not a time.
 *
 * It stays a NUMBER on the form (codex r1). As a `datetime-local` string it
 * lost its time zone: in the hour a clock is set back, 1:30 a.m. happens
 * twice, and the string was read as the first one — a lock one hour early.
 */
export function lockMillisFor(kickoffMs: unknown, choice: unknown): number | null {
  if (typeof kickoffMs !== 'number' || !Number.isFinite(kickoffMs) || kickoffMs <= 0) return null;
  if (choice === LOCK_CUSTOM) return null;
  if (!LOCK_CHOICES.some((c) => c.value === choice)) return null;
  const minutes = Number(choice);
  return kickoffMs - minutes * 60_000;
}

/** True when that choice gives a lock time that is still in the future. `custom` is always open. */
export function lockChoiceOpen(kickoffMs: unknown, choice: string, nowMs: number): boolean {
  if (choice === LOCK_CUSTOM) return true;
  const at = lockMillisFor(kickoffMs, choice);
  return at !== null && at > nowMs;
}

/**
 * The choice a picked game gets: the one asked for when its time has not
 * passed, else the longest notice that is still open (a game 3 minutes away
 * cannot lock 5 minutes before kickoff, so it locks 1 minute before), else
 * `custom`. The server refuses a lock time that is not in the future, so a
 * choice that has passed is never the one selected (codex r1).
 */
export function openLockChoice(kickoffMs: unknown, wanted: string, nowMs: number): string {
  if (wanted !== LOCK_CUSTOM && lockChoiceOpen(kickoffMs, wanted, nowMs)) return wanted;
  const open = LOCK_CHOICES
    .filter((c) => c.value !== LOCK_CUSTOM && lockChoiceOpen(kickoffMs, c.value, nowMs))
    .sort((a, b) => Number(b.value) - Number(a.value));
  return open.length > 0 ? open[0].value : LOCK_CUSTOM;
}

/** A lock time on the form (epoch ms from a choice, or typed text) as the text the typed box takes. */
export function lockAsTyped(lockDate: unknown): string {
  if (typeof lockDate === 'number' && Number.isFinite(lockDate)) return toLocalInputValue(new Date(lockDate));
  return typeof lockDate === 'string' ? lockDate : '';
}

/** Every category in the library, sorted, after `All`. */
export function seedCategories(seeds: readonly PropSeed[]): string[] {
  const found = new Set<string>();
  for (const s of seeds) {
    for (const c of s.categories ?? []) if (c) found.add(c);
    if (s.category) found.add(s.category);
  }
  return ['All', ...Array.from(found).sort()];
}

/** The seeds that match the search text and the category. */
export function filterSeeds(seeds: readonly PropSeed[], search: string, category: string): PropSeed[] {
  const term = search.trim().toLowerCase();
  return seeds.filter((s) => {
    const inCategory = category === 'All' || s.category === category || (s.categories ?? []).includes(category);
    return inCategory && (term === '' || String(s.text ?? '').toLowerCase().includes(term));
  });
}

const sameText = (a: unknown, b: unknown): boolean =>
  String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** A seed is "added" when a question with the same prompt is already on the form. */
export function seedIsAdded(questions: readonly unknown[] | undefined, seed: Pick<PropSeed, 'text'>): boolean {
  return (questions ?? []).some((q) => sameText((q as { text?: unknown } | null)?.text, seed.text));
}

/** The question a seed becomes on the form: its prompt and a COPY of its answers. */
export function seedToQuestion(seed: Pick<PropSeed, 'text' | 'options'>): { text: string; options: string[] } {
  return {
    text: String(seed.text ?? '').trim(),
    options: (Array.isArray(seed.options) ? seed.options : []).map((o) => String(o ?? '').trim()).filter(Boolean),
  };
}
