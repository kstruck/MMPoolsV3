import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const dir='docs/seo-release/evidence/packet/'
const {base,pages}=JSON.parse(readFileSync(dir+'plan.json'))
const checks=JSON.parse(readFileSync(dir+'checks.json'))
assert.equal(pages.length,21)
assert.deepEqual(checks.map(r=>r.id),pages.map(p=>p.id))
assert(checks.every(r=>!r.issues.length))
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const notes={
 P06:'Compare the search title and description. The homepage itself is unchanged.',
 P07:'Group-size guidance appears inside the estimator. Confirm live rates and offers just before release.',
 P12:'Try rank 14 and a divisional win. The example earns 28 points.',
 P14:'The two-round scoring example is illustrative. The bracket wizard stays in place.',
 P16:'The example uses money collected. It does not promise a transfer or tax treatment.',
 P22:'Only an empty result shows the tip. There are no mock listings in the proposed code.',
 P23:'The reading guide sits below the existing scoreboard. Live data is disconnected in this capture.',
 P24:'The support tip precedes the existing form. No messages were sent.'
}
const cards=pages.map((p,i)=>{
 assert.equal(createHash('sha256').update(readFileSync(dir+p.id+'.patch')).digest('hex'),p.sha256)
 const kind=p.preview?'New preview':p.copy?'Existing page':'Metadata only'
 const review=notes[p.id]||(['P17','P18','P19'].includes(p.id)?'Recheck each source, price, billing unit and region on release day. Hold publication until reviewed.':p.preview?'Check the example against the rules before approving the unlisted preview.':p.copy?'Review the addition in context.':'Review the search snippet only. The policy text is unchanged.')
 const shot=w=>p.id+'-'+w+'.png'
 for(const width of [1440,390])assert(readFileSync(dir+shot(width)).length>1000)
 return `<article id="${p.id}" data-kind="${kind}">
 <div class="copy"><div class="label">${p.id} &nbsp; / &nbsp; ${kind}</div>
 <h2>${esc(p.headingChange||p.heading)}</h2>
 <p>${esc(review)}</p>
 <div class="snippet"><small>${esc(new URL(p.url).pathname)}</small><strong>${esc(p.title)}</strong>${esc(p.description)}</div>
 ${p.copy?'<details><summary>Read added text</summary>'+p.copy.map(s=>'<p>'+esc(s)+'</p>').join('')+'</details>':''}
 <div class="actions"><a href="${shot(1440)}">Desktop</a><a href="${shot(390)}">Mobile</a><a href="${p.id}.patch" download>Patch</a></div>
 <label><input type="checkbox" value="${p.id}"> Reviewed locally</label>
 <a href="#${pages[i+1]?.id||'top'}">${i===20?'Back to top':'Next page'}</a>
 </div>
 <div class="shots"><a href="${shot(1440)}"><img loading="lazy" src="${shot(1440)}" alt="${p.id} desktop"></a>
 <a href="${shot(390)}"><img loading="lazy" src="${shot(390)}" alt="${p.id} phone"></a></div></article>`
}).join('')
writeFileSync(dir+'Review.html',`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>March Melee Pools • Release review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f2e9;color:#191915;font:16px/1.48 system-ui}header{background:#191915;color:#faf5e9;border-bottom:6px solid #ff581c}header div,main,nav{max-width:1320px;margin:auto;padding:24px 4%}header div{padding-block:44px}h1,h2{line-height:1.02;letter-spacing:-.045em;margin:12px 0}h1{font-size:clamp(34px,5vw,70px)}h2{font-size:30px}header p{max-width:76ch;color:#ddd8cb}b,.label{font-size:13px;text-transform:uppercase;font-weight:850;letter-spacing:.09em;color:#a93206}b{color:#ff935c}nav{display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:#f5f2e9;position:sticky;top:0;z-index:1;border-bottom:1px solid #ccc4b5}select,button{padding:10px;font:inherit;max-width:100%;border:1px solid #888477;border-radius:8px;background:white}article{display:grid;grid-template-columns:minmax(270px,35%) 1fr;gap:28px;border-bottom:1px solid #c4bbab;padding:32px 0;scroll-margin-top:112px}.shots{display:grid;grid-template-columns:3fr 1fr;gap:12px;min-width:0}.shots a{height:490px;overflow:auto;border:1px solid #c4bbab;border-radius:12px;background:#e7e2d6}img{width:100%;display:block}.snippet{background:white;border-radius:12px;padding:16px;font-size:14px;overflow-wrap:anywhere}.snippet strong{display:block;color:#1846a5;font-size:18px;margin-block:6px}a,summary{color:#843214;font-weight:700;cursor:pointer}label{display:block;margin:14px 0}input{accent-color:#a93206}.actions{display:flex;gap:18px;flex-wrap:wrap;margin:16px 0}details{margin:16px 0}output{font-weight:bold}main{padding-top:0}@media(max-width:830px){article{grid-template-columns:1fr;scroll-margin-top:150px}.shots a{height:350px}nav{padding:12px 4%}}
</style></head>
<body id="top"><header><div><b>March Melee Pools &nbsp; / &nbsp; Prompt 09</b>
<h1>21 pages to review</h1><p>8 new previews · 10 additions · 3 metadata updates</p>
<p>Local build ${base.slice(0,9)}. No live accounts, games or checkout. Screenshots show the layout with external data disconnected. Scroll inside an image or open it at full size. Checking a box records your place on this device only. Nothing here publishes a page.</p></div></header>
<nav><select aria-label="Jump to page"><option value="top">Jump to a page</option>${pages.map(p=>'<option value="'+p.id+'">'+p.id+' · '+esc(p.heading)+'</option>').join('')}</select><output>0 / 21 reviewed</output><a href="checks.json">Checks</a><a href="progress.md">Checklist</a></nav>
<main>${cards}</main>
<script>
const boxes=[...document.querySelectorAll('input')]
function count(){document.querySelector('output').value=boxes.filter(b=>b.checked).length+' / 21 reviewed'}
for(const box of boxes){const key='review-${base}-'+box.value;try{box.checked=localStorage.getItem(key)==='yes'}catch{}box.onchange=()=>{count();try{localStorage.setItem(key,box.checked?'yes':'no')}catch{}}}
document.querySelector('select').onchange=e=>location.hash=e.target.value
count()
</script></body></html>`)
