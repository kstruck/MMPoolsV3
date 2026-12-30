import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {once} from 'node:events'
process.env.REVIEW_PORT='0'
const {server}=await import('./serve.mjs')
if(!server.listening)await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const candidates=process.argv.includes('--candidates')
const dir='docs/seo-release/evidence/'+(candidates?'candidates/':'')
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const errors=new Set(),links=new Set(),checked=[]
try{
const page=await browser.newPage({serviceWorkers:'block'})
page.setDefaultTimeout(5000)
page.on('pageerror',e=>errors.add(e.message))
page.on('response',r=>{if(r.status()>=400)errors.add(r.status()+' '+r.url())})
page.on('console',m=>{if(m.type()==='error')errors.add(m.text().slice(0,140))})
await page.route('**/*',r=>r.request().url().startsWith(origin+'/')&&r.request().method()==='GET'?r.continue():r.abort())
const manifest=await (await fetch(origin+'/review/manifest.json')).json()
assert.equal(manifest.length,24)
let baseline
const selection=process.argv.find(arg=>arg.startsWith('--page='))?.split('=')[1]
const reviewList=candidates?manifest.filter(p=>p.status==='Guide'&&(selection===undefined||p.id===selection)).map(p=>({id:p.id,review:new URL(p.url).pathname})):[{id:'map',review:'/review/'},...manifest]
assert.equal(reviewList.length,candidates?(selection===undefined?8:1):25)
for(const {id,review} of reviewList){
 const res=await page.goto(origin+review)
 assert.equal(res.status(),200)
 assert.match(res.headers()['x-robots-tag'],/noindex/)
 await page.waitForSelector('header button[aria-label="Open menu"]',{state:'attached'})
 assert.equal(await page.locator('header').count(),1)
 assert.equal(await page.locator('h1').count(),1)
 assert.equal(await page.locator('footer a').count(),17)
 assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),candidates?'index,follow':'noindex,nofollow')
 const chrome=await page.locator('header a,footer a').evaluateAll(a=>a.map(e=>[e.textContent,e.getAttribute('href')]))
 baseline??=chrome
 assert.deepEqual(chrome,baseline)
 for(const url of await page.locator('a').evaluateAll(a=>a.map(e=>e.href)))if(url.startsWith(origin))links.add(url)
 await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js','utf8'))
 for(const [width,theme] of [[1440,'light'],[390,'dark'],[320,'light'],[768,'dark']]){
   await page.setViewportSize({width,height:900})
   if(await page.locator('html.dark').count()!==Number(theme==='dark'))await page.getByRole('button',{name:'Switch to '+theme+' theme'}).first().click()
   await page.waitForFunction(t=>document.documentElement.classList.contains('dark')===(t==='dark'),theme)
   await page.mouse.move(1,1)
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await Promise.allSettled(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))})
   if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))errors.add(id+' overflow '+width)
   if(width===1440||width===390){
     const issues=await page.evaluate(async()=> (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.nodes[0].target[0],v.nodes[0].failureSummary]))
     if(issues.length)errors.add(id+' '+width+' '+JSON.stringify(issues))
     await page.screenshot({path:dir+id+'-'+width+'.png',fullPage:true})
   }
   if(width===390){
     await page.getByLabel('Open menu').click()
     assert(await page.locator('#mobile-nav-drawer a[href="/browse"]').isVisible())
     await page.getByLabel('Close menu').first().click()
   }
 }
 const output=async selector=>page.locator('#'+selector).innerText()
 if(candidates)assert.equal(await page.locator('.controls,main a[href^="/review/"]').count(),0)
 if(id==='P03'){
   await page.fill('#title','<b>Friends & family</b>')
   assert.equal(await output('title-text'),'<b>Friends & family</b>')
   assert.equal(await page.locator('#printable-grid .grid-cols-11 > div:not([class])').count(),100)
   await page.fill('#title','W'.repeat(34))
   await page.fill('#across','A'.repeat(20))
   await page.fill('#down','B'.repeat(20))
   await page.evaluate(()=>{window.calls=0;window.print=()=>window.calls++})
   for(const width of [390,1440]){
     await page.setViewportSize({width,height:900})
     await page.click('#print')
     await page.emulateMedia({media:'print'})
     assert.equal(await page.locator('header:visible,footer:visible,button:visible').count(),0)
     assert.equal(await page.locator('.grid-cols-11 > div:visible').count(),121)
     for(const format of ['Letter','A4']){
       const pdf=await page.pdf({path:dir+id+width+format+'.pdf',landscape:true,format,printBackground:true})
       if(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length!==1)errors.add('PDF '+width+' '+format)
     }
     await page.emulateMedia({media:'screen'})
   }
   assert.equal(await page.evaluate(()=>window.calls),2)
   await page.click('button[type=reset]')
   await page.waitForFunction(()=>document.querySelector('#title-text').textContent==='Football Squares')
 }
 if(id==='P04'){
   assert.deepEqual(await page.locator('[data-prize]').allInnerTexts(),['$17.00','$42.50','$25.50','$85.00'])
   await page.fill('#q1','11');assert.match(await output('breakdown'),/100%/)
   await page.fill('#q1','10');await page.fill('#sold','100');await page.fill('#share','20')
   assert.match(await output('breakdown'),/400.00/)
   await page.fill('#sold','101');assert.match(await output('breakdown'),/whole/)
 }
 if(id==='P05'){
   for(const key of ['first','half','third','regulation','final']){
     await page.selectOption('#period',key)
     const sum=[...(await output('pairs')).matchAll(/appeared (\d+) of 10/g)].reduce((a,m)=>a+Number(m[1]),0)
     assert.equal(sum,10)
   }
 }
 if(id==='P07'){await page.fill('#people','251');assert.match(await output('estimate'),/250/)}
 if(id==='P10'){await page.fill('#weight1','2');assert.match(await output('points'),/once/)}
 if(id==='P12'){await page.fill('#rank','14');assert.match(await output('score'),/28/)}
 if(id==='P13'){for(let i=0;i<3;i++)await page.selectOption('#prop'+i,'yes');assert.match(await output('card'),/ready/)}
 if(id==='P22'){await page.selectOption('#filter','Survivor');assert.match(await output('result-count'),/No matches/)}
 checked.push(id)
 console.log(id,errors.size)
}
for(const url of links){
 const res=await fetch(url)
 if(!res.ok)errors.add(res.status+' '+url)
 await res.arrayBuffer()
}
console.log(checked.length,links.size,[...errors])
writeFileSync(dir+'report.json',JSON.stringify({checked,links:[...links],errors:[...errors]},null,2))
assert.equal(errors.size,0)
}finally{await browser.close();server.close()}
