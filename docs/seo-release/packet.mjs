// Inspect the actual integrated build, with no real credentials or external requests.
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { checkPacket } from './check-packet.mjs'
const read=f=>readFileSync(f,'utf8')
const dir='docs/seo-release/', out=dir+'evidence/packet/'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const base=git('rev-parse','HEAD')
const pages=JSON.parse(read(dir+'dist/review/manifest.json')).slice(3)
assert.deepEqual(pages.map(p=>p.id),Array.from({length:21},(_,i)=>'P'+String(i+6).padStart(2,'0')))

// build.mjs validates demo configuration before this step. Only copy the
// eight published guides and their two dependencies to the offline server.
const script=read('dist/printable-football-squares/index.html').match(/src="(\/assets\/squares\/[^"]+\.js)"/)?.[1]
assert(script && read('dist'+script).includes('demo-local-squares'))
const guides=pages.filter(p=>p.status==='Guide')
assert.equal(guides.length,8)
for(const p of guides){
 p.guide=new URL(p.url).pathname
 assert.match(p.guide,/^\/(compare\/)?[a-z0-9-]+\/$/)
}
for(const path of [...guides.map(p=>p.guide+'index.html'),'/guide-examples-v1.js','/football-squares-payout-calculator/preview/article-f929ce9d55.css']){
 cpSync('dist'+path,dir+'dist'+path)
}
// Follow actual links from the existing how-to page. Sitemap-only discovery
// must not mask an orphaned guide or a link back into a preview.
const reachable=new Set(['/gameday-squares/how-to-play/'])
for(const path of reachable){
 const html=read('dist'+path+'index.html')
 assert(!/<a [^>]*href="[^"]*\/preview\//.test(html))
 for(const {guide} of guides){
  if(html.includes('href="'+guide+'"'))reachable.add(guide)
 }
}
assert.equal(reachable.size,guides.length+1)
mkdirSync(out,{recursive:true})
await checkPacket('dist',pages,out)
writeFileSync(out+'plan.json',JSON.stringify({base,pages},null,2))
