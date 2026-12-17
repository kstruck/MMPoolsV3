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
// eight compiled previews and their two dependencies to the offline server.
const script=read('dist/printable-football-squares/index.html').match(/src="(\/assets\/squares\/[^"]+\.js)"/)?.[1]
assert(script && read('dist'+script).includes('demo-local-squares'))
const previews=pages.filter(p=>p.status==='Proposed')
assert.equal(previews.length,8)
for(const p of previews){
 p.preview=new URL(p.url).pathname+'/preview/'
 assert.match(p.preview,/^\/(compare\/)?[a-z0-9-]+\/preview\/$/)
}
for(const path of [...previews.map(p=>p.preview+'index.html'),'/guide-examples-v1.js','/football-squares-payout-calculator/preview/article-f929ce9d55.css']){
 cpSync('dist'+path,dir+'dist'+path)
}
mkdirSync(out,{recursive:true})
await checkPacket('dist',pages,out)
writeFileSync(out+'plan.json',JSON.stringify({base,pages},null,2))
