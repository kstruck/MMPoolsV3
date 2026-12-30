import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const dir='docs/seo-release/'
const pages=JSON.parse(readFileSync(dir+'dist/review/manifest.json'))
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')
const cards=pages.map(({id,review,heading,treatment})=>{
 for(const w of [390,1440])assert(readFileSync(dir+'evidence/'+id+'-'+w+'.png').length>1000)
 return '<article><a href="'+id+'-1440.png"><img loading="lazy" src="'+id+'-1440.png" alt="'+id+' desktop preview"></a><div><small>'+id+' · '+esc(treatment)+'</small><h2>'+esc(heading)+'</h2><a href="'+id+'-1440.png">Desktop</a> · <a href="'+id+'-390.png">Mobile</a> · <a href="http://127.0.0.1:4187'+review+'">Interactive</a></div></article>'
})
writeFileSync(dir+'evidence/index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>March Melee Pools • Review captures</title><style>body{background:#faf5e9;color:#191915;font:16px/1.4 system-ui;max-width:1200px;margin:auto;padding:4%}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:22px}article{background:white;border:1px solid #d6d1c2;border-radius:12px;overflow:hidden}img{width:100%;aspect-ratio:1.6;object-fit:cover;object-position:top}div{padding:18px}small{font-weight:750;text-transform:uppercase}a{color:#9c3400}h2{margin:6px 0 18px}</style><h1>March Melee Pools</h1><p>Open a desktop or mobile capture for the full page. Interactive links require the local review server.</p><main>'+cards.join('')+'</main></html>')
