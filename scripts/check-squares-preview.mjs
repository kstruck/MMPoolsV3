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
  async function page(javaScriptEnabled, destination = url) {
    const p = await browser.newPage({javaScriptEnabled, serviceWorkers:'block'});
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await p.route('**/*', route => {
      const target = new URL(route.request().url());
      const file = resolve(root, '.' + target.pathname + (target.pathname.endsWith('/') ? 'index.html' : ''));
      const type = route.request().resourceType();
      const icon = type === 'other' && target.pathname === '/brand/captain.svg';
      if ((!icon && !['document','stylesheet','script','image','font'].includes(type)) ||
          route.request().method() !== 'GET' || target.origin !== origin || !file.startsWith(root + sep) || !existsSync(file)) {
        errors.push(target.href);
        return route.abort();
      }
      return route.fulfill({path:file});
    });
    p.setDefaultTimeout(6000);
    await p.goto(destination);
    if (javaScriptEnabled) {
      await p.locator('header button[aria-label="Open menu"]').waitFor({state:'attached'});
    }
    return p;
  }

  async function checkChrome(view) {
    assert.equal(await view.locator('header').count(),1);
    assert.equal(await view.locator('footer').count(),1);
    assert.equal(await view.locator('footer h4').count(),4);
    assert(await view.locator('footer a[href="/pricing"]').isVisible());
    for (const path of await view.locator('header a, footer a').evaluateAll(links=>links.map(a=>a.href))) {
      const dest = new URL(path);
      if (['https://twitter.com/marchmeleepools','https://facebook.com/marchmeleepools'].includes(path)) continue;
      assert.equal(dest.origin,origin);
      assert(existsSync(resolve(root,'.'+dest.pathname,'index.html')),path);
    }
    if (await view.locator('.squares-fallback').count()) return;
    await view.getByRole('button',{name:'How it Works'}).click();
    assert(await view.locator('header a[href="/features"]').first().isVisible());
    await view.keyboard.press('Escape');
    await view.locator('header button[data-help-trigger]:visible').click();
    await view.getByLabel('Close help').click();
    await view.getByRole('button',{name:'Log In',exact:true}).click();
    await view.getByRole('dialog').waitFor();
    await view.keyboard.press('Escape');
    await view.setViewportSize({width:390,height:844});
    await view.getByLabel('Open menu').click();
    assert(await view.locator('#mobile-nav-drawer a[href="/browse"]').isVisible());
    await view.locator('#mobile-nav-drawer').getByRole('button',{name:'Get Started'}).click();
    await view.getByRole('dialog').waitFor();
    await view.keyboard.press('Escape');
    await view.setViewportSize({width:1280,height:900});
  }
  async function setTheme(view, theme) {
    await view.emulateMedia({colorScheme:theme});
    if (await view.locator('html.dark').count() !== Number(theme === 'dark')) {
      await view.getByRole('button',{name:'Switch to '+theme+' theme'}).click();
    }
    await view.waitForFunction(t=>document.documentElement.classList.contains('dark')===(t==='dark'),theme);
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
  await checkChrome(plain);
  await checkChrome(p);
  for (const href of await p.locator('main a').evaluateAll(list => list.map(a => a.getAttribute('href')))) {
    const dest = new URL(href, url);
    assert.equal(dest.origin, origin);
    if (dest.hash) assert.equal(await p.locator(dest.hash).count(), 1);
    assert(existsSync(resolve(root, '.' + dest.pathname, 'index.html')), href);
  }
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(readFileSync('node_modules/axe-core/axe.min.js','utf8'));
  for (const colorScheme of ['light','dark']) {
    await setTheme(p,colorScheme);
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
  assert.equal(await p.locator('header:visible,footer:visible').count(),0);
  assert.equal(await p.locator('.grid-cols-11 > div:visible').count(),121);
  assert.equal(await p.locator('.hit').evaluate(el => getComputedStyle(el).fontSize),'0px');
  for (const format of ['Letter','A4']) {
    const pdf = await p.pdf({format,landscape:true});
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
  }
  await p.emulateMedia({media:'screen'});
  assert.equal(await p.locator('.hit').innerText(), 'JD');
  const sheetUrl = origin + '/printable-football-squares/';
  const canonical = 'https://www.marchmeleepools.com/printable-football-squares/';
  assert.equal(sitemap.split('<loc>' + canonical + '</loc>').length, 2);
  assert.equal(await p.locator('main a[href="/printable-football-squares/"]').count(), 1);
  await plain.goto(sheetUrl + 'preview/');
  await plain.waitForURL(sheetUrl);
  const sheet = await page(true, sheetUrl);
  const noScript = await page(false, sheetUrl);
  for (const view of [sheet, noScript]) {
    assert.equal(await view.locator('meta[name=robots]').getAttribute('content'), 'index,follow');
    assert.equal(await view.locator('link[rel=canonical]').getAttribute('href'), canonical);
    assert.equal(await view.locator('meta[property="og:url"]').getAttribute('content'), canonical);
    assert.equal(await view.locator('h1').count(), 1);
    assert.equal(await view.locator('.grid-cols-11 > div:not([class])').count(), 100);
    assert.equal(await view.locator('.axis').count(), 20);
    assert.equal(await view.locator('.teams span').count(), 2);
    await checkChrome(view);
    assert.equal(await view.locator('main button:visible').count(), view === sheet ? 1 : 0);
    for (const link of await view.locator('main a').evaluateAll(links => links.map(a => a.href))) {
      const dest = new URL(link);
      assert.equal(dest.origin, origin);
      assert(existsSync(resolve(root, '.' + dest.pathname, 'index.html')), link);
    }
  }
  await sheet.evaluate(() => document.fonts.ready);
  await sheet.evaluate(readFileSync('node_modules/axe-core/axe.min.js','utf8'));
  for (const colorScheme of ['light','dark']) {
    await setTheme(sheet,colorScheme);
    for (const width of [320,390,768,1440]) {
      await sheet.setViewportSize({width,height:700});
      assert.equal(await sheet.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      const button = await sheet.locator('#print').boundingBox();
      assert(button.y + button.height <= 700);
      if (process.env.P01_SCREENSHOTS && [390,1440].includes(width)) {
        await sheet.screenshot({path:resolve(process.env.P01_SCREENSHOTS, 'sheet-'+colorScheme+width+'.png')});
      }
    }
    const issues = await sheet.evaluate(async () => (await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}
    })).violations.map(v => [v.id,v.nodes[0].target]));
    assert.deepEqual(issues, []);
  }
  await sheet.evaluate(() => { window.calls = 0; window.print = () => window.calls++; });
  for (const width of [390,1440]) {
    await sheet.setViewportSize({width,height:850});
    await sheet.locator('#print').focus();
    await sheet.keyboard.press('Enter');
    await sheet.emulateMedia({media:'print'});
    const bounds = await sheet.locator('#printable-grid').boundingBox();
    assert(bounds.height < 7.76 * 96 && bounds.height > 7 * 96, JSON.stringify(bounds));
    assert.equal(await sheet.locator('.grid-cols-11 > div:visible').count(), 121);
    assert.equal(await sheet.locator('header:visible,footer:visible,button:visible,h1:visible,p:visible,li:visible').count(),0);
    for (const team of ['Across','Down']) assert(await sheet.getByText(team, {exact:true}).isVisible());
    for (const format of ['Letter','A4']) {
      const path = process.env.P01_SCREENSHOTS && resolve(process.env.P01_SCREENSHOTS, 'sheet-'+width+format+'.pdf');
      const pdf = await sheet.pdf({format,landscape:true,printBackground:true,path});
      assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
    }
    await sheet.emulateMedia({media:'screen'});
    assert(await sheet.locator('#print').isVisible());
  }
  assert.equal(await sheet.evaluate(() => window.calls),2);
  const generatorUrl = origin + '/football-squares-generator/';
  const generatorCanonical = 'https://www.marchmeleepools.com/football-squares-generator/';
  assert.equal(sitemap.split('<loc>' + generatorCanonical + '</loc>').length, 2);
  assert.equal(await sheet.locator('main a[href="/football-squares-generator/"]').count(), 1);
  await plain.goto(generatorUrl + 'preview/');
  await plain.waitForURL(generatorUrl);
  const generator = await page(true, generatorUrl);
  const blank = await page(false, generatorUrl);
  for (const view of [generator, blank]) {
    await checkChrome(view);
    assert.equal(await view.locator('meta[name=robots]').getAttribute('content'), 'index,follow');
    assert.equal(await view.locator('link[rel=canonical]').getAttribute('href'), generatorCanonical);
    assert.equal(await view.locator('meta[property="og:url"]').getAttribute('content'), generatorCanonical);
    assert.equal(await view.locator('.grid-cols-11').innerHTML(), await sheet.locator('.grid-cols-11').innerHTML());
    assert.equal(await view.locator('#print').isVisible(), view === generator);
  }
  await generator.fill('#title', '<b>Office</b>');
  assert.equal(await generator.locator('#title-text').innerText(), '<b>Office</b>');
  await generator.evaluate(() => { window.calls = 0; window.print = () => window.calls++; });
  for (const [id, length] of [['title',34],['across',20],['down',20]]) {
    await generator.fill('#'+id, 'W'.repeat(length));
    assert.equal(await generator.locator('#'+id+'-text').innerText(), 'W'.repeat(length));
  }
  for (const width of [390,1440]) {
    await generator.setViewportSize({width,height:850});
    assert.equal(await generator.evaluate(() => document.documentElement.scrollWidth-innerWidth),0);
    await generator.locator('#print').press('Enter');
    await generator.emulateMedia({media:'print'});
    assert.equal(await generator.locator('header:visible, footer:visible, button:visible').count(),0);
    assert.equal(await generator.locator('.grid-cols-11 > div:visible').count(),121);
    for (const format of ['Letter','A4']) {
      const pdf = await generator.pdf({format, landscape:true, printBackground:true});
      assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
    }
    await generator.emulateMedia({media:'screen'});
  }
  assert.equal(await generator.evaluate(() => window.calls),2);
  await generator.getByText('Clear labels',{exact:true}).click();
  await generator.waitForFunction(() => document.querySelector('#title-text').textContent === 'Football Squares');
  console.log('P03 passed shared layout, no-JS, grid parity, custom labels, reset and four PDF checks.');
  const payoutPath = '/football-squares-payout-calculator/';
  const payoutCanonical = 'https://www.marchmeleepools.com/football-squares-payout-calculator/';
  assert.equal(sitemap.split('<loc>'+payoutCanonical+'</loc>').length,2);
  assert(!sitemap.includes(payoutPath+'preview/'));
  assert.equal(await generator.locator('main a[href="/football-squares-payout-calculator/"]').count(),1);
  await plain.goto(origin+payoutPath+'preview/');
  await plain.waitForURL(origin+payoutPath);
  const noTool = await page(false,origin+payoutPath);
  await checkChrome(noTool);
  assert(await noTool.locator('#fallback').isVisible());
  assert(await noTool.locator('#pot').isHidden());
  assert.match(await noTool.locator('.lead').innerText(),/\$42\.50/);
  const calc = await page(true,origin+payoutPath);
  await checkChrome(calc);
  for (const view of [calc,noTool]) {
    assert.equal(await view.locator('meta[name=robots]').getAttribute('content'),'index,follow');
    assert.equal(await view.locator('link[rel=canonical]').getAttribute('href'),payoutCanonical);
    assert.equal(await view.locator('meta[property="og:url"]').getAttribute('content'),payoutCanonical);
  }
  for (const path of await calc.locator('main a').evaluateAll(a=>a.map(e=>e.getAttribute('href')))) {
    assert(path.startsWith('/') && existsSync(resolve(root,'.'+path,'index.html')),path);
  }
  const output = calc.locator('#breakdown');
  const prizes = calc.locator('[data-prize]');
  const edit = async (id, value) => calc.fill('#'+id,String(value));
  await calc.evaluate(()=>document.fonts.ready);
  const requests = [];
  calc.on('request',r=>requests.push(r.url()));
  assert.deepEqual(await prizes.allInnerTexts(),['$17.00','$42.50','$25.50','$85.00']);
  await edit('sold',100);
  await edit('price',1);
  for (const pct of [29,57,58]) {
    await edit('share',pct);
    const message = await output.innerText();
    assert(message.includes('Charity $'+pct+'.00') && message.includes('Prize pool $'+(100-pct)+'.00'));
    assert.match(message,/estimate differs/);
  }
  await edit('share',0);
  await edit('sold',1);
  await edit('price',0.05);
  assert.match(await output.innerText(),/Over budget after rounding \$0\.01/);
  for (const [key,v] of [['sold',''],['sold',101],['price',0.001],['share',-1],['q1',11]]) {
    await edit(key,v);
    assert.deepEqual(await prizes.allInnerTexts(),['—','—','—','—']);
    await calc.getByRole('button',{name:'Reset example'}).press('Enter');
    await calc.waitForFunction(()=>document.querySelector('#breakdown').textContent.includes('Prize pool $170.00'));
  }
  assert.deepEqual(requests,[]);
  await calc.evaluate(readFileSync('node_modules/axe-core/axe.min.js','utf8'));
  for (const theme of ['light','dark']) {
    await setTheme(calc,theme);
    for (const width of [320,390,768,1440]) {
      await calc.setViewportSize({width,height:900});
      assert.equal(await calc.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    }
    const issues = await calc.evaluate(async () => (await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}
    })).violations.map(v=>[v.id,v.nodes[0].target]));
    assert.deepEqual(issues,[]);
  }
  console.log('P04 passed canonical, indexing, forwarding, controls, no-JS, rounding, keyboard, isolation, mobile and accessibility checks.');
  // A click must load a new document. BrowserRouter history alone would
  // leave the Squares document on screen at the destination's URL.
  for (const view of [p, sheet]) {
    await view.setViewportSize({width:1440,height:900});
    if (process.env.P01_SCREENSHOTS) {
      const name = view === p ? 'guide' : 'sheet';
      await view.locator('footer').screenshot({path:resolve(process.env.P01_SCREENSHOTS, name+'-footer.png')});
      await view.setViewportSize({width:390,height:844});
      await view.getByLabel('Open menu').click();
      await view.screenshot({path:resolve(process.env.P01_SCREENSHOTS, name+'-menu.png')});
      await view.getByLabel('Close menu').first().click();
      await view.setViewportSize({width:1440,height:900});
    }
    // Stub just the destination so no SPA subscriptions or analytics can start.
    await view.route(origin + '/pricing', route => route.fulfill({
      contentType:'text/html', body:'<h1>Pricing destination</h1>'
    }));
    await view.locator((view === p ? 'header' : 'footer')+' a[href="/pricing"]:visible').click();
    await view.getByText('Pricing destination').waitFor();
  }
  assert.deepEqual(errors, []);
  console.log('P02 passed blank grid, both headers, no-JS, repeated print, accessibility, 8 layouts and 4 PDF checks.');
  console.log('P01 passed offline checks for links, scripts off, keyboard, 8 layouts, accessibility and 2 one-page PDFs.');
} finally {
  await browser.close();
}
