import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * The Help copy must stay out of the main script. One static import of a
 * content file from app code puts all of it back, with nothing to see on
 * screen — so the import graph is the thing to test.
 */
const SRC = resolve(__dirname, '../src');
/** Modules that hold copy, or that import it. */
const CONTENT = /^help\/(registry|admin|pages|glossary|content(\/.*)?)$/;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });

const idOf = (path: string) => relative(SRC, path).replace(/\\/g, '/').replace(/\.tsx?$/, '');

/** Static imports and re-exports that survive compilation (`import type` does not). */
function contentImports(path: string, source: string): string[] {
  const statics = source.matchAll(
    /^[ \t]*(?:import|export)\s+(?!type\b)(?:[\w*{}\s,$]+?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm,
  );
  return [...statics].map((m) => idOf(resolve(dirname(path), m[1]))).filter((id) => CONTENT.test(id));
}

describe('the Help copy is a lazy chunk', () => {
  it('no app file outside the chunk imports it statically', () => {
    const offenders = files(SRC)
      .filter((path) => !CONTENT.test(idOf(path)))
      .flatMap((path) => contentImports(path, readFileSync(path, 'utf8')).map((id) => `${idOf(path)} -> ${id}`));
    expect(offenders).toEqual([]);
  });

  it('would catch one (the scan is not blind)', () => {
    const from = join(SRC, 'components/ui/HelpTip.tsx');
    expect(contentImports(from, "import { helpRegistry } from '../../help/registry';")).toEqual(['help/registry']);
    expect(contentImports(from, "import {\n  a,\n  b,\n} from '../../help/glossary';")).toEqual(['help/glossary']);
    expect(contentImports(from, "export * from '../../help/pages';")).toEqual(['help/pages']);
    expect(contentImports(from, "import '../../help/content';")).toEqual(['help/content']);
    expect(contentImports(from, "import type { Registry } from '../../help/registry';")).toEqual([]);
    expect(contentImports(from, "const m = import('../../help/registry');")).toEqual([]);
    // The registry itself is the known importer, so the graph walk does see real files.
    const registry = join(SRC, 'help/registry.ts');
    expect(contentImports(registry, readFileSync(registry, 'utf8'))).toContain('help/content');
  });
});
