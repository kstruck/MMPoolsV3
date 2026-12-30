// The live help registry: the rules in `engine.ts` plus all member content.
//
// THIS FILE IS A LAZY CHUNK. App code must not import it
// statically, or every visitor downloads the copy again. Read it through
// `loader.ts`; take pure helpers from `engine.ts`. Tests may import it directly.
// `tests/help-lazy-content.test.ts` enforces that.

import { buildRegistry, type Registry } from './engine';
import { PAGES } from './pages';
import { GLOSSARY } from './glossary';
import { PLACEMENTS, TOPICS } from './content';

export * from './engine';

/**
 * The live registry.
 *
 * T1 lands the create wizard's copy; the per-pool-type rules are T9–T13 and
 * every schema path they will cover is still declared in
 * `SCHEMA_PATH_ALLOWLIST` with its ticket. A ticket is done when its rows are
 * gone, which is why the allowlist and the content move in opposite directions.
 */
export const helpRegistry: Registry = buildRegistry({
  topics: TOPICS,
  placements: PLACEMENTS,
  pages: PAGES,
  glossary: GLOSSARY,
});
