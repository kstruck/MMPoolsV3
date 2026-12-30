// The Super Admin seed-question form, as pure functions (PLAN-SIDE-HUSTLE-READY,
// PR 2). The form used two fixed answer boxes: a question could not have a
// third answer, and editing a seed that had three cut it to two.
import { PROP_MAX_OPTIONS, PROP_MIN_OPTIONS, propOptionsProblem } from '@shared/propsRules';

export interface SeedLike {
    text?: string;
    options?: unknown;
    category?: string;
    categories?: string[];
}

/** The answer boxes the form starts with: every stored answer, and never fewer than two boxes. */
export function seedFormOptions(seed: SeedLike | null | undefined): string[] {
    const stored = Array.isArray(seed?.options)
        ? (seed.options as unknown[]).filter((o): o is string => typeof o === 'string')
        : [];
    const options = stored.slice(0, PROP_MAX_OPTIONS);
    while (options.length < PROP_MIN_OPTIONS) options.push('');
    return options;
}

export const canAddSeedOption = (options: readonly string[]): boolean => options.length < PROP_MAX_OPTIONS;
export const canRemoveSeedOption = (options: readonly string[]): boolean => options.length > PROP_MIN_OPTIONS;

/** Null when the form can be saved, else a message for the person. */
export function seedFormProblem(text: string, options: readonly string[]): string | null {
    if (text.trim() === '') return 'The question needs text.';
    return propOptionsProblem(options.map((o) => o.trim()));
}

/** What is saved. Call only when `seedFormProblem` is null. */
export function buildSeedPayload(text: string, options: readonly string[], categories: readonly string[]) {
    return {
        text: text.trim(),
        options: options.map((o) => o.trim()),
        category: categories[0] || 'General', // legacy single field
        categories: [...categories],
    };
}
