// Run after npm run build:static. Intercept every request, including assets.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const root = resolve('dist');
const origin = 'https://pilot.invalid';
const guide = '/gameday-squares/how-to-play/';
const url = origin + guide;
const browser = await chromium.launch(process.env.P01_CHROME ? {channel:'chrome'} : {});
const errors = [];
try {
  async function page(javaScriptEnabled) {
    const p = await browser.newPage({javaScriptEnabled, serviceWorkers:'block'});
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await p.route('**/*', route => {
      const target = new URL(route.request().url());
      const file = resolve(root, '.' + target.pathname + (target.pathname.endsWith('/') ? 'index.html' : ''));
      if (target.origin !== origin || !file.startsWith(root + sep) || !existsSync(file)) {
        errors.push(target.href);
        return route.abort();
      }
      return route.fulfill({path:file});
    });
    await p.goto(url);
    return p;
  }

  const sitemap = readFileSync(resolve(root, 'sitemap.xml'), 'utf8');
  assert(sitemap.includes('<loc>https://www.marchmeleepools.com/gameday-squares/how-to-play/</loc>'));
  assert(!sitemap.includes('/preview/'));
  const plain = await page(false);
  await plain.goto(origin + '/gameday-squares/preview/');
  await plain.waitForURL(url);
  assert.equal(await plain.locator('meta[property="og:url"]').getAttribute('content'),'https://www.marchmeleepools.com/gameday-squares/how-to-play/');
  assert.equal(await plain.locator('h1').count(), 1);
  assert.match(await plain.locator('main').innerText(), /Jordan/);
  assert.equal(await plain.locator('button:visible').count(), 0);
  const p = await page(true);
  assert.match(await p.locator('meta[name=robots]').getAttribute('content'), /^index,follow$/);
  assert.equal(await p.locator('link[rel=canonical]').getAttribute('href'), 'https://www.marchmeleepools.com/gameday-squares/how-to-play/');
  for (const href of await p.locator('a').evaluateAll(list => list.map(a => a.getAttribute('href')))) {
    const dest = new URL(href, url);
    assert.equal(dest.origin, origin);
    if (dest.hash) assert.equal(await p.locator(dest.hash).count(), 1);
    assert(existsSync(resolve(root, '.' + dest.pathname, 'index.html')), href);
  }
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(readFileSync('node_modules/axe-core/axe.min.js','utf8'));
  for (const colorScheme of ['light','dark']) {
    await p.emulateMedia({colorScheme});
    for (const width of [320,390,768,1440]) {
      await p.setViewportSize({width,height:900});
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      if (process.env.P01_SCREENSHOTS && (width === 390 || width === 1440)) {
        await p.screenshot({path:resolve(process.env.P01_SCREENSHOTS, 'pilot-'+colorScheme+width+'.png')});
      }
    }
    const issues = await p.evaluate(async () => (await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}
    })).violations.map(v => [v.id,v.nodes[0].target]));
    assert.deepEqual(issues, []);
  }
  assert.equal(await p.locator('.hit').innerText(), 'JD');
  await p.fill('#away','11');
  assert.match(await p.locator('output').innerText(), /Unclaimed/);
  await p.fill('#home','201');
  assert.equal(await p.locator('.hit').count(),0);
  await p.keyboard.press('Tab');
  await p.keyboard.press('Enter');
  assert.match(await p.locator('output').innerText(), /Jordan wins/);
  await p.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await p.click('#print');
  assert(await p.evaluate(() => window.printRequested));
  await p.emulateMedia({media:'print'});
  assert.equal(await p.locator('.grid-cols-11 > div:visible').count(),121);
  assert.equal(await p.locator('.hit').evaluate(el => getComputedStyle(el).fontSize),'0px');
  for (const format of ['Letter','A4']) {
    const pdf = await p.pdf({format,landscape:true});
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
  }
  await p.emulateMedia({media:'screen'});
  assert.equal(await p.locator('.hit').innerText(), 'JD');
  assert.deepEqual(errors, []);
  console.log('P01 passed offline checks for links, scripts off, keyboard, 8 layouts, accessibility and 2 one-page PDFs.');
} finally {
  await browser.close();
}
