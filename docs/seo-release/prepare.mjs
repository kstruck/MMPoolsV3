// Generate inert, individually reviewable source files. Never mutate the real site.
import {existsSync, readFileSync, mkdirSync, writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const dir='docs/seo-release/'
const read=path=>readFileSync(path,'utf8').replaceAll('\r','')
const routes=JSON.parse(read(dir+'dist/review/manifest.json'))
const template=existsSync('public/printable-football-squares/index.html')?read('public/printable-football-squares/index.html'):
 read('public/printable-football-squares/preview/index.html').replaceAll('"./','"./preview/')
const shell=template.slice(template.indexOf('  <link rel="icon"'),template.indexOf('  <link rel="stylesheet" href="./preview'))
export function selectCandidates(routes){
 const page=process.argv.find(arg=>arg.startsWith('--page='))?.split('=')[1]
 const choices=routes.filter(p=>p.status==='Proposed'&&(page===undefined||p.id===page))
 assert.equal(choices.length,page===undefined?8:1,'Specify one proposed page ID such as --page=P08')
 return choices
}
const choices=selectCandidates(routes)
const destinations=new Map(routes.map(p=>{
 const path=new URL(p.url).pathname
 return [p.review,p.status==='Proposed'?null:path+(['P03','P04'].includes(p.id)?'/':'')]
}))
const asset=(path,prefix,ext)=>{
 const content=read(path)
 return {file:prefix+'-'+createHash('sha256').update(content).digest('hex').slice(0,10)+'.'+ext,content}
}
const css=asset(dir+'review.css','article','css')
const js=asset(dir+'dist/review/tools.js','examples','js')

for(const p of choices){
 const path=new URL(p.url).pathname+'/'
 const preview=path+'preview/'
 assert(!existsSync('public'+path)&&!existsSync('dist'+path),'Route already exists '+path)
 const target=dir+'candidates/'+p.id+'/public'+preview
 mkdirSync(target,{recursive:true})
 const source=read(dir+'dist'+p.review+'index.html')
 const hasTool=source.includes('src="/review/tools.js"')
 let html=source.replace(/<link rel="icon"[\s\S]*?<\/head>/,shell+
    '<link rel="stylesheet" href="./'+css.file+'">\n'+
    (p.id==='P03'?'<link rel="stylesheet" href="/printable-football-squares/preview/sheet-v1.css">\n':'')+
    (hasTool?'<script defer src="./'+js.file+'"></script>\n':'')+'</head>')
   .replace(/<div id="site-footer">[\s\S]*?<\/body>/,'<div id="site-footer"></div></body>')
   .replace(/<div class="controls">.*?<\/div>/,'')
   .replace(/<a href="(\/review\/p\d+\/)" class="([^"]*)">([\s\S]*?)<\/a>/g,(_,url,style,text)=>{
      assert(destinations.has(url))
      const to=destinations.get(url)
      return to?'<a href="'+to+'" class="'+style+'">'+text+'</a>':style==='tile'?'':text
   })
   .replace('<h2>Explore next</h2><div class="cols"></div>','')
 assert(!/\/review\/|127\.0\.0\.1|localhost|demo-local-squares/.test(html))
 assert(html.includes('noindex,nofollow')&&html.includes('/scripts/squares-dev.ts'))
 for(const [,url] of html.matchAll(/href="(\/[^"]+)"/g)){
   if(url.startsWith('/printable-football-squares/'))assert(existsSync('public'+url+(url.endsWith('/')?'index.html':'')),url)
   assert(url==='/src/index.css'||existsSync('dist'+url+(url.endsWith('/')?'index.html':'')),url)
 }
 writeFileSync(target+'index.html',html)
 writeFileSync(target+css.file,css.content)
 if(hasTool)writeFileSync(target+js.file,js.content)
 writeFileSync(dir+'candidates/'+p.id+'/route.txt',preview+'\n')
 console.log(p.id,preview)
}
