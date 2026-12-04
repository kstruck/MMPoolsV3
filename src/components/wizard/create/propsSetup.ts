import type { PropSeed } from '../../../types';

/**
 * The logic of the Props wizard's setup step, apart from its screen
 * (`CreatePropsPool.tsx`), so each rule has a test that RUNS it.
 */

/**
 * The answers typed into one "Options" box: split on commas, trimmed, blanks
 * dropped. The box keeps the text as typed and stores this list beside it.
 *
 * The box used to show this list joined back together, so a comma or a space
 * was removed the moment it was typed: "Heads" + "," gave ["Heads"], shown
 * again as "Heads". No second answer could be typed at all (Kevin, 2026-12-04).
 */
export function parseOptionsText(raw: string): string[] {
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/** The text an "Options" box starts with for a stored list of answers. */
export function optionsText(options: unknown): string {
  return Array.isArray(options)
    ? options.map((o) => String(o ?? '').trim()).filter(Boolean).join(', ')
    : '';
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

/** The choice a newly picked game starts with. */
export const LOCK_DEFAULT = '5';

/**
 * The lock time for a picked game and a choice, as epoch ms. `null` for
 * `custom` (the commissioner types it), for a choice that is not on the list,
 * and for a kickoff that is not a time.
 */
export function lockMillisFor(kickoffMs: unknown, choice: unknown): number | null {
  if (typeof kickoffMs !== 'number' || !Number.isFinite(kickoffMs) || kickoffMs <= 0) return null;
  if (choice === LOCK_CUSTOM) return null;
  if (!LOCK_CHOICES.some((c) => c.value === choice)) return null;
  const minutes = Number(choice);
  return kickoffMs - minutes * 60_000;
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
