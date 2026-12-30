import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * The "Pool Theme" picker was removed from the squares manager on 2026-12-11
 * (Kevin). It saved `themeId` on the pool, and no page read that field to draw
 * anything: `themeToStyleVars` has no caller and no stylesheet uses a
 * `--theme-*` variable.
 *
 * `src/components/admin/WizardStepBrandingAdmin.dom.test.tsx` holds the
 * rendered half. This file holds the source half: the manager must not load
 * the theme list, save a theme document, or write `themeId`, and the summary
 * step must not report on a theme id.
 *
 * When themes are built for real, the last test here is the one that changes:
 * it fails as soon as something applies a theme, which is the signal that the
 * picker may come back.
 */
const source = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');

describe('the squares manager no longer loads or saves themes', () => {
  it('AdminPanel does not fetch the theme list, save a theme, or write themeId', () => {
    const adminPanel = source('src/components/AdminPanel.tsx');
    // A regex that could not match the old code would make this vacuous: these
    // are the three calls the removed code made.
    expect(adminPanel).not.toMatch(/getActiveThemes|saveTheme|themeId\s*:/);
  });

  it('the branding step takes no theme props and writes no themeId', () => {
    const step = source('src/components/admin/WizardStepBrandingAdmin.tsx');
    expect(step).not.toMatch(/availableThemes|handleThemeSelect|themeId\s*:/);
  });

  it('the summary step has no row for a theme id', () => {
    expect(source('src/components/admin/WizardStepSummary.tsx')).not.toContain('themeId');
  });
});

describe('why the picker is hidden: nothing applies a theme yet', () => {
  const files = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as string[])
    .map((f) => `src/${f.replace(/\\/g, '/')}`)
    .filter((f) => /\.(ts|tsx|css)$/.test(f) && !/\.test\.tsx?$/.test(f));

  it('finds the source tree (a scan of nothing would pass vacuously)', () => {
    expect(files).toContain('src/components/admin/WizardStepBrandingAdmin.tsx');
    expect(files.length).toBeGreaterThan(100);
  });

  it('no file names the apply helpers or a --theme-* variable', () => {
    // A tripwire, not a proof. It looks for an import of `themeUtils`, a call
    // to either helper the theme system shipped (the file was unused and was
    // deleted 2026-12-25; restore it from git history), and the CSS variables they
    // produce. A bare mention in a comment does not trip it (the note in
    // `WizardStepBrandingAdmin.tsx` names one). Someone could apply a theme some
    // other way and this would not see it. What it does catch is the obvious
    // wiring, and when it trips, that is the moment the picker may come back:
    // restore it in the same change and delete this file's first describe.
    const users = files
      .filter((f) => /\b(themeToStyleVars|getPoolBackground)\s*\(|from\s+['"][^'"]*themeUtils['"]|var\(\s*--theme-/.test(source(f)));
    expect(users).toEqual([]);
  });
});
