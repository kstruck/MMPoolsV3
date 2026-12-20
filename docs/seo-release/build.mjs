import {existsSync,readFileSync,writeFileSync,mkdirSync,cpSync} from 'node:fs'
import {buildSync} from 'esbuild'
import assert from 'node:assert/strict'
import {home,brief} from './home.mjs'
import {buildPages,comparisons,scoreData} from './pages.mjs'
import {priceExamples} from './fixtures.mjs'

// This is intentionally outside the production build. Never write to public/ or dist/.
const dir='docs/seo-release/',out=dir+'dist/'
const read=file=>readFileSync(file,'utf8').replaceAll('\r','')
const save=(file,value)=>writeFileSync(out+file,value)
const routes=JSON.parse(read(dir+'routes.json'))
// Already shipped destinations remain available to new articles.
for(const n of [3,4]) if(existsSync('public'+new URL(routes[n].url).pathname+'/index.html')) routes[n].status='Existing'
Object.assign(routes[6],home)
Object.assign(routes[5],{heading:'Super Bowl squares odds by quarter',description:'Explore ten Super Bowls from 2016 to 2025. Count the winning score digits at each break and download the data.'})
Object.assign(routes[23],{title:'How to read live scores | March Melee Pools',heading:'How to read a live score',description:'Understand the game status, time of the last update and where to confirm your pool result.'})
const publicSheet=existsSync('dist/printable-football-squares/index.html')
const shell=publicSheet?read('dist/printable-football-squares/index.html'):
 read('dist/printable-football-squares/preview/index.html').replaceAll('"./','"./preview/')
const header=shell.slice(shell.indexOf('<div id="site-header"'),shell.indexOf('<main'))
const footer=shell.slice(shell.indexOf('<div id="site-footer"'),shell.indexOf('</body>'))
const assets=shell.slice(shell.indexOf('<link rel="icon"'),shell.indexOf('<link rel="stylesheet" href="./preview'))
assert(header.includes('squares-fallback')&&footer.includes('<footer')&&assets.includes('/assets/squares/'))
mkdirSync(out+'review',{recursive:true})
const script=assets.match(/src="(\/assets\/squares\/[^"]+)"/)[1]
assert(read('dist'+script).includes('demo-local-squares'),'Build with demo Firebase configuration first')
for(const path of ['assets/squares','fonts','brand','gameday-squares','printable-football-squares',assets.match(/href="\/(assets\/index-[^"]+css)"/)[1]]){
 cpSync('dist/'+path,out+path,{recursive:true})
}
cpSync(dir+'review.css',out+'review/review.css')
buildSync({entryPoints:[dir+'tools.js'],bundle:true,format:'iife',outfile:out+'review/tools.js'})
save('review/scores.csv','date,espn_id,away,home,q1_away,q1_home,half_away,half_home,q3_away,q3_home,reg_away,reg_home,final_away,final_home\n'+scoreData.map(g=>[g.date,g.id,g.away,g.home,...g.first,...g.half,...g.third,...g.regulation,...g.final].join(',')).join('\n')+'\n')
const id=n=>'P'+String(n).padStart(2,'0')
const href=n=>n===1?'/gameday-squares/how-to-play/':n===2?(publicSheet?'/printable-football-squares/':'/printable-football-squares/preview/'):'/review/'+id(n).toLowerCase()+'/'
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const link=(n,label,style='')=>`<a href="${href(n)}" class="${style}">${label}</a>`
const tiles=ids=>'<div class="cols">'+ids.map(n=>link(n,esc(routes[n].heading)+'<b aria-hidden="true">↗</b>','tile')).join('')+'</div>'
function legal(n){
 const source=read('src/components/'+(n===25?'Privacy':'Terms')+'Page.tsx')
 const html=source.slice(source.indexOf('<h1'),source.indexOf('<Footer')).trim().replace(/<\/div>$/,'').replace(/ className="[^"]*"/g,'')
 assert(!/[{}]/.test(html)&&html.startsWith('<h1>')&&html.includes('Last Updated'))
 return '<article>'+html+'</article>'
}
const pages=buildPages({link,tiles,examples:await priceExamples(),legal,comparison:comparisons})
const board=shell.match(/<div class="p01-grid grid-cols-11">[\s\S]*?\n      <\/div>/)[0]
assert.equal(board.split('<div></div>').length,101)
pages[3]={answer:'Add a title and team names, then print your grid or save a PDF. You can leave any field blank. No sign-in or pool required.',content:`
<section class="split"><div>
<h2>Label your sheet</h2>
<form id="labels" autocomplete="off">
<label>Sheet title<input id="title" placeholder="Football Squares" maxlength="34"></label>
<label>Team across the top<input id="across" placeholder="Away team" maxlength="20"></label>
<label>Team down the side<input id="down" placeholder="Home team" maxlength="20"></label>
<div class="row"><button type="button" id="print" hidden>Print grid</button><button type="reset" class="alt">Clear labels</button></div>
</form>
<noscript>Use your browser’s Print command for a blank grid. Enable JavaScript for custom labels.</noscript>
<p>Choose landscape and Letter or A4. Turn off browser headers and footers. For a PDF, choose Save as PDF in the print dialog.</p>
<p>${link(2,'Print a blank sheet')} or <a href="/gameday-squares/">explore online hosting</a>.</p></div>
<div id="printable-grid"><div class="sheet-head"><strong id="title-text" data-blank="Football Squares">Football Squares</strong>
<span class="axis-label">Across · <span id="across-text" data-blank="____________">____________</span></span> <span class="axis-label">Down · <span id="down-text" data-blank="____________">____________</span></span></div>
${board}</div></section>
<section><h2>After printing</h2><p>Write player names in the 100 squares first. Shuffle 0 through 9 for the top row and shuffle again for the left column. Leave the corner empty. At each break, follow the last digit of each score to the winning square.</p>
<p>Labels stay in your browser. Printing does not reserve squares or draw numbers online.</p></section>`}
const list=Object.keys(routes).map(Number).filter(n=>n>=3)
const label=n=>n===6?'Metadata only':n>24?'Legal text unchanged':routes[n].status==='Guide'?'Public guide':'Existing page · review separately'
const names=['','','','Squares generator','Payout calculator','Squares odds','Home','Pricing','NFL Survivor','NFL Pick’em','Confidence','Margin','NFL Playoffs','Party props','March Madness','How it works','Charity','Compare hosts','RunYourPool','OfficeFootballPool','About','Features','Public pools','Live Scores','Contact','Privacy','Terms']
const tools=[3,4,5,7,10,12,13,22]
function render(n,body){
 const r=routes[n]||{title:'March Melee Pools | Page review',description:'Private review copies'}
 return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(r.title)}</title><meta name="description" content="${esc(r.description)}">
${assets}
<link rel="stylesheet" href="/review/review.css">
${n===3?'<link rel="stylesheet" href="/printable-football-squares/preview/sheet-v1.css">':''}
${tools.includes(n)?'<script defer src="/review/tools.js"></script>':''}
</head><body>${header}
<main class="release">
${n?`<div class="controls"><a href="/review/">All previews</a><span>${id(n)} · ${label(n)}</span>${n>3?link(n-1,'Previous'):''}${n<26?link(n+1,'Next'):'<a href="/review/">Finish</a>'}</div>`:''}
${body}
</main>${footer}</body></html>`
}
for(const n of list){
 const r=routes[n]
 const intro=n>24||n===6?'':`<div class="eyebrow">${names[n]}</div><h1>${esc(r.heading)}</h1><p class="lead"><strong>${esc(r.question)}</strong><br>${pages[n].answer}</p>`
 const guide=[8,9,10,11,12,13,14,16].includes(n)?`<section><h2>Before you join</h2><p>Check availability, entry limits, deadlines and the time zone in your invitation. The organizer manages entry money and prizes. Confirm your saved entry before lock.</p><div class="row">${link(26,'Eligibility and terms')} ${link(7,'Hosting fees')} ${link(15,'Player help')}</div></section>`:''
 const related=n>24?'':'<h2>Explore next</h2>'+tiles(r.links)
 const content=n===6?brief(tiles):intro+pages[n].content+guide+related
 mkdirSync(out+href(n),{recursive:true})
 save(href(n)+'index.html',render(n,content))
}
const cards=ids=>'<div class="cols">'+ids.map(n=>link(n,`<span class="eyebrow">${id(n)}</span><strong>${names[n]}</strong><small>${label(n)}</small>`,'tile')).join('')+'</div>'
save('review/index.html',render(0,`<div class="eyebrow">March Melee Pools · Local review</div><h1>Page previews</h1>
<p class="lead">24 drafts. Start with the custom grid, then use Next to move through the set. These copies cannot publish or change a pool. Use sample labels only. Account actions are for display.</p>
<div class="row">${link(3,'Start with P03','button')}${link(2,'Review the approved printable grid')}</div>
<h2>Squares tools and odds</h2>${cards([3,4,5])}
<h2>Hosting and pool formats</h2>${cards(list.slice(3,14))}
<h2>Comparisons</h2>${cards([17,18,19])}
<h2>Company, support and policies</h2>${cards(list.slice(17))}`))
save('review/manifest.json',JSON.stringify(list.map(n=>({id:id(n),review:href(n),treatment:label(n),...routes[n]})),null,2))
console.log('Built all 24 review pages and directory')
