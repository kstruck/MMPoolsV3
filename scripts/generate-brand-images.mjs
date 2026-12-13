#!/usr/bin/env node
/**
 * Draws the two brand images that are NOT rendered by the app itself:
 *
 *   public/og-image.png     1200x630  link-preview card (index.html, SEO.tsx,
 *                                     seoConfig.ts, functions/joinPreview.helpers.ts)
 *   public/email-logo.png    589x150  header logo in every email
 *                                     (functions/src/emailStyles.ts LOGO_URL)
 *
 * Melee Kit redesign (Kevin, 2026-12-13: "Replace the old crest in the
 * og-image and email logo"). This replaces scripts/generate-logo-assets.py,
 * which cut both images out of the former crest artwork
 * (public/mmp-logo-full.png). Nothing here reads that file, so a rebuild
 * cannot bring the old crest back.
 *
 * Both images are built from the same sources the site uses:
 *   public/brand/captain.svg   the mark
 *   public/fonts/anton.woff2   headings
 *   public/fonts/dm-sans.woff2 body
 *
 * BOTH FILENAMES AND THE EMAIL SIZE ARE LOAD-BEARING. Already-delivered emails
 * and shared links point at these exact paths; the email template renders the
 * logo 50px tall with width:auto on a dark (#0f172a) band, so the canvas stays
 * 589x150 and the logo sits on its own cream card.
 *
 * Run from the repo root:   node scripts/generate-brand-images.mjs
 * Needs Playwright's Chromium (npx playwright install chromium). It is a
 * one-off generator: the committed PNGs are the artifact.
 */
import { chromium } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public');
const b64 = (p) => readFileSync(join(PUB, p)).toString('base64');

const MARK = `data:image/svg+xml;base64,${b64('brand/captain.svg')}`;
const BASE_CSS = `
  @font-face { font-family: Anton; src: url(data:font/woff2;base64,${b64('fonts/anton.woff2')}) format('woff2'); }
  @font-face { font-family: 'DM Sans'; font-weight: 100 1000; src: url(data:font/woff2;base64,${b64('fonts/dm-sans.woff2')}) format('woff2'); }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { background: transparent; }
  .poster { font-family: Anton, sans-serif; font-weight: 400; text-transform: uppercase; }
  .body { font-family: 'DM Sans', sans-serif; }
`;

/* A corner of a squares board, as on the homepage call-to-action. */
const boardCells = Array.from({ length: 25 }, (_, i) =>
    `<i style="background:${i === 7 ? '#ff510e' : i === 16 ? '#faf5e9' : '#33332c'}"></i>`).join('');

const OG_HTML = `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  body { width: 1200px; height: 630px; background: #faf5e9; color: #191915; position: relative; overflow: hidden; }
  .brand { position: absolute; left: 72px; top: 56px; display: flex; align-items: center; gap: 16px; }
  .brand img { height: 64px; width: 64px; }
  .brand span { font-size: 36px; letter-spacing: -0.3px; text-transform: none; }
  .kicker { position: absolute; left: 72px; top: 176px; font-size: 19px; font-weight: 800; letter-spacing: 3px; text-transform: uppercase; color: #a33a04; }
  h1 { position: absolute; left: 68px; top: 212px; font-size: 148px; line-height: 0.98; letter-spacing: -3px; }
  h1 b { font-weight: 400; color: #ff510e; }
  .sub { position: absolute; left: 72px; top: 520px; font-size: 27px; font-weight: 500; color: #55554f; }
  .disc { position: absolute; right: -90px; top: 55px; width: 520px; height: 520px; border-radius: 50%; background: #ff510e; }
  .board { position: absolute; right: 96px; top: 150px; width: 330px; height: 330px; padding: 20px; border-radius: 22px; background: #191915;
           display: grid; grid-template-columns: repeat(5, 1fr); gap: 9px; transform: rotate(-4deg); }
  .board i { border-radius: 7px; }
  .band { position: absolute; left: 0; right: 0; bottom: 0; height: 14px; background: #191915; }
</style>
<div class="disc"></div>
<div class="board">${boardCells}</div>
<div class="brand"><img src="${MARK}" alt=""><span class="poster">March Melee Pools</span></div>
<p class="kicker body">Football pools</p>
<h1 class="poster">Game day.<br><b>Your way.</b></h1>
<p class="sub body">Squares, props and playoff pools with your crew.</p>
<div class="band"></div>`;

const EMAIL_HTML = `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  body { width: 589px; height: 150px; }
  .card { width: 589px; height: 150px; border-radius: 16px; background: #faf5e9; color: #191915;
          display: flex; align-items: center; justify-content: center; gap: 22px; }
  .card img { height: 100px; width: 100px; }
  .card span { font-size: 52px; letter-spacing: -0.4px; text-transform: none; white-space: nowrap; }
</style>
<div class="card"><img src="${MARK}" alt=""><span class="poster">March Melee Pools</span></div>`;

const JOBS = [
    { out: 'og-image.png', html: OG_HTML, width: 1200, height: 630, omitBackground: false },
    { out: 'email-logo.png', html: EMAIL_HTML, width: 589, height: 150, omitBackground: true },
];

const browser = await chromium.launch();
try {
    for (const job of JOBS) {
        const page = await browser.newPage({ viewport: { width: job.width, height: job.height }, deviceScaleFactor: 1 });
        await page.setContent(job.html, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        const path = join(PUB, job.out);
        await page.screenshot({ path, type: 'png', omitBackground: job.omitBackground, clip: { x: 0, y: 0, width: job.width, height: job.height } });
        await page.close();
        console.log(`${job.out.padEnd(16)} ${job.width}x${job.height} ${statSync(path).size} bytes`);
    }
} finally {
    await browser.close();
}
