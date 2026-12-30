import {chromium} from 'playwright'
import {readFileSync,existsSync,statSync,writeFileSync} from 'node:fs'
import {resolve,sep} from 'node:path'
import assert from 'node:assert/strict'

export async function checkPacket(dist,pages,out){
 const browser=await chromium.launch({channel:'chrome'})
 const root=resolve(dist), origin='http://127.0.0.1:4798'
 const report=[]
 try{
 for(const item of pages){
  const route=new URL(item.url).pathname
  const html=readFileSync(resolve(root,'.'+route,'index.html'),'utf8')
  const issues=[]
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:900}})
  page.setDefaultTimeout(12000)
  page.on('pageerror',err=>issues.push(err.message.slice(0,110)))
  const serveLocal=r=>{
   const url=new URL(r.request().url())
   if(url.origin!==origin||r.request().method()!=='GET')return r.fulfill({status:204})
   const path=resolve(root,'.'+url.pathname)
   if(!path.startsWith(root+sep)&&path!==root)return r.abort()
   const file=existsSync(path)&&statSync(path).isDirectory()?resolve(path,'index.html'):path
   if(!existsSync(file)){issues.push('missing '+url.pathname);return r.fulfill({status:404})}
   return r.fulfill({path:file})
  }
  await page.route('**/*',serveLocal)
  try{
   await page.goto(origin+route,{waitUntil:'domcontentloaded'})
   await page.locator('footer').first().waitFor({state:'attached'})
   await page.locator('header').first().waitFor({state:'attached'})
   if(item.guide){
    assert(html.includes('/assets/squares/') && html.includes('<h1>'))
    assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'index,follow')
    assert.deepEqual(await page.locator('link[rel=canonical]').evaluateAll(es=>es.map(e=>e.href)),[item.url])
    for(const [name,value] of Object.entries({url:item.url,title:item.title,description:item.description})){
     assert.equal(await page.locator('meta[property="og:'+name+'"]').getAttribute('content'),value)
    }
    const sitemap=readFileSync(root+'/sitemap.xml','utf8')
    assert.equal(sitemap.split('<loc>'+item.url+'</loc>').length,2)
    assert(!sitemap.includes('/preview/'))
    assert(!html.includes('/review/'))
    const legacy=readFileSync(resolve(root,'.'+route,'preview/index.html'),'utf8')
    assert(legacy.includes('noindex,nofollow') && legacy.includes('content="0;url='+route+'"'))
    const plain=await browser.newPage({javaScriptEnabled:false,serviceWorkers:'block'})
    try{
     await plain.route('**/*',serveLocal)
     await plain.goto(origin+route+'preview/')
     await plain.waitForURL(origin+route,{timeout:5000})
     await plain.locator('h1').waitFor({timeout:5000})
     assert.equal(await plain.locator('footer a').count(),17)
    }finally{await plain.close()}
   }else{
    assert.equal(html.match(/rel="canonical"/g)?.length,1)
    await page.locator('link[rel=canonical]:not([data-prerender])').waitFor({state:'attached'})
    assert.deepEqual(await page.locator('link[rel=canonical]').evaluateAll(es=>es.map(e=>e.href)),[item.url])
   }
   assert.equal(await page.title(),item.title)
   assert.equal(await page.locator('header').count(),1)
   assert.equal(await page.locator('footer').count(),1)
   assert.equal(await page.locator('meta[name=description]').first().getAttribute('content'),item.description)
   if(!item.guide && !['P06','P25','P26'].includes(item.id)){
    const guide=page.locator('[data-guide="'+item.id+'"]')
    await guide.waitFor({state:'attached'})
    item.copy=[await guide.innerText()]
    assert(item.copy[0].trim())
   }
   await page.evaluate(()=>document.fonts.ready)
   for(const width of [1440,390,320,768]){
    await page.setViewportSize({width,height:900})
    const dark=[390,768].includes(width)
    if(await page.locator('html.dark').count()!==Number(dark)){
     const btn=page.getByRole('button',{name:'Switch to '+(dark?'dark':'light')+' theme'}).first()
     if(await btn.isVisible())await btn.click()
    }
    await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await Promise.allSettled(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))})
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))issues.push('overflow '+width)
    if([1440,390].includes(width))await page.screenshot({path:out+item.id+'-'+width+'.png',fullPage:true,animations:'disabled'})
   }
   if(item.id==='P12'){
    await page.locator('[data-guide] select').first().selectOption('14')
    assert.match(await page.locator('[data-guide] output').innerText(),/28 points/)
   }
   if(item.id==='P24')assert(await page.locator('form').count()>0)
  }catch(e){issues.push(e.message.slice(0,180))}
  finally{await page.close()}
  console.log(item.id,route,issues)
  report.push({id:item.id,route,issues})
  writeFileSync(out+'checks.json',JSON.stringify(report,null,2))
 }
 }finally{await browser.close()}
 assert.equal(report.filter(r=>r.issues.length).length,0,'Check packet report')
}
