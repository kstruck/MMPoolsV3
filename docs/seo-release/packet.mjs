// Emit independent, inert patches against the checked-out commit. Never stage or apply them.
import { readFileSync, writeFileSync, mkdirSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { addition } from './integrations.mjs'
const dir='docs/seo-release/', out=dir+'evidence/packet/'
const read=f=>readFileSync(f,'utf8').replaceAll('\r','')
const write=(f,v)=>{mkdirSync(dirname(f),{recursive:true});writeFileSync(f,v)}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const base=git('rev-parse','HEAD')
const pages=JSON.parse(read(dir+'dist/review/manifest.json')).slice(3)
assert.deepEqual(pages.map(p=>p.id),Array.from({length:21},(_,i)=>'P'+String(i+6).padStart(2,'0')))
const esc=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const seo='src/seoConfig.ts', shell='scripts/squares-shell.tsx'
const update=(s,p)=>{
 const path=new URL(p.url).pathname
 const key="    '"+path+"': {"
 assert.equal(s.split(key).length,2,path)
 const pos=s.indexOf(key), end=s.indexOf('\n    },',pos)
 assert(end>pos)
 const block=s.slice(pos,end)
 const updated=block.replace(/^( +)(title|description): .+,$/gm,(_,indent,k)=>indent+k+': '+JSON.stringify(p[k])+',')
 for(const field of ['title','description'])assert(updated.includes(JSON.stringify(p[field])),field+' '+path)
 return s.slice(0,pos)+updated+s.slice(end)
}
const addRoute=(s,path)=>{
 assert(!s.includes("'"+path+"'"))
 const result=s.replace(/(for \(const route of \[.*?)(\]\))/g,(_,a,b)=>a+", '"+path+"'"+b)
 assert.notEqual(result,s)
 return result
}
const sandbox=mkdtempSync(resolve(dir+'candidates/assembly-'))
const app=sandbox+'/app/'
try{
 for(const file of ['index.html','package.json','tsconfig.json','tsconfig.app.json','tsconfig.node.json','tailwind.config.js','postcss.config.js','vite.config.ts','public','src','shared','scripts']){
   cpSync(file,app+file,{recursive:true,filter:path=>!/(^|[\\/])(node_modules|\.env.*|\.git)([\\/]|$)/.test(path)})
 }
 for(const p of pages){
  const n=Number(p.id.slice(1)), guide=addition(n)
  const root=sandbox+'/'+p.id+'/'
  const files=[]
  function emit(file,change){
   assert(/^(public\/[-\w./]+|scripts\/squares-shell\.tsx|src\/(seoConfig\.ts|components\/\w+\.tsx)|index\.html)$/.test(file)&&!file.includes('..'))
   mkdirSync(root+'a',{recursive:true})
   if(typeof change==='string'){
    assert(file.startsWith('public/'))
    write(root+'b/'+file,change)
    write(app+file,change)
   }else{
    const original=read(file)
    assert.equal(git('show','HEAD:'+file).replaceAll('\r',''),original.trim(),file+' has local edits')
    write(root+'a/'+file,original)
    write(root+'b/'+file,change(original))
    write(app+file,change(read(app+file)))
   }
   files.push(file)
  }
  if(p.status==='Proposed'){
   const folder=dir+'candidates/'+p.id+'/'
   const preview=read(folder+'route.txt').trim()
   assert.equal(preview,new URL(p.url).pathname+'/preview/')
   const path='public'+preview
   const html=read(folder+path+'index.html')
   assert(html.includes('noindex,nofollow')&&!html.includes('/review/'))
   for(const name of ['index.html',...Array.from(html.matchAll(/(?:href|src)="\.\/([-a-z0-9]+\.(?:js|css))"/g),m=>m[1])]){
    emit(path+name,read(folder+path+name))
   }
   assert(files.some(file=>file.endsWith('.css')))
   emit(shell,s=>addRoute(s,preview))
   p.preview=preview
  }else{
   emit(seo,s=>update(s,p))
   if(n===6)emit('index.html',s=>s.replace(/<title>.*?<\/title>/,()=>'<title>'+esc(p.title)+'</title>')
    .replace(/(<meta (?:name|property)="(description|(?:twitter|og):(?:title|description))"\s+content=")[^"]*"/g,(_,prefix,k)=>prefix+esc(k.endsWith('title')?p.title:p.description)+'"'))
   if(guide)emit(guide.file,guide.apply)
   else assert([6,25,26].includes(n))
  }
  const diff=spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-prefix','--','a','b'],{cwd:root,encoding:'utf8',maxBuffer:10_000_000})
  assert.equal(diff.status,1,diff.stderr)
  const patch=out+p.id+'.patch'
  write(patch,diff.stdout)
  git('apply','--check','--whitespace=error',patch)
  p.files=files
  p.sha256=createHash('sha256').update(diff.stdout).digest('hex')
  p.headingChange=guide?.heading
  p.copy=guide?.paragraphs
  console.log(p.id,files.length,'files checked')
 }
 write(out+'plan.json',JSON.stringify({base,pages},null,2))
 const env={...process.env,VITE_FIREBASE_API_KEY:'demo-local-squares',VITE_FIREBASE_PROJECT_ID:'demo-mmp',VITE_FIREBASE_AUTH_DOMAIN:'demo-mmp.firebaseapp.com',VITE_FIREBASE_APP_ID:'1:123456:web:demo'}
 for(const k of Object.keys(env))if(k.startsWith('VITE_')&&!['VITE_FIREBASE_API_KEY','VITE_FIREBASE_PROJECT_ID','VITE_FIREBASE_AUTH_DOMAIN','VITE_FIREBASE_APP_ID'].includes(k))delete env[k]
 for(const args of [['node_modules/typescript/bin/tsc','-b'],['node_modules/vite/bin/vite.js','build'],['node_modules/tsx/dist/cli.mjs','scripts/prerender.ts']]){
  execFileSync(process.execPath,[resolve(args[0]),...args.slice(1)],{cwd:app,env,stdio:'inherit'})
 }
 const {checkPacket}=await import('./check-packet.mjs')
 await checkPacket(app+'dist',pages,out)
}finally{rmSync(sandbox,{recursive:true,force:true})}
