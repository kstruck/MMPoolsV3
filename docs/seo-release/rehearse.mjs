// Exercise the repository's real prerenderer with a private route list in a scratch directory.
// The normal source tree and both real build directories stay untouched.
import {cpSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {selectCandidates} from './prepare.mjs'
const dir='docs/seo-release/'
const read=file=>readFileSync(file,'utf8')
const routes=selectCandidates(JSON.parse(read(dir+'dist/review/manifest.json')))
const base=mkdtempSync(resolve(dir+'candidates/test-'))
try{
 const paths=[]
 for(const p of routes){
  const folder=dir+'candidates/'+p.id
  const path=read(folder+'/route.txt').trim()
  assert.equal(path,new URL(p.url).pathname+'/preview/')
  paths.push(path)
  for(const root of ['/public','/dist'])cpSync(folder+'/public'+path,base+root+path,{recursive:true})
 }
 mkdirSync(base+'/scripts')
 for(const file of ['dist/index.html','scripts/squares-header.tsx']){
   if(file.startsWith('scripts/')){
     writeFileSync(base+'/'+file,read(file).replaceAll("from '../src/","from '../../../../../src/"))
   }else cpSync(file,base+'/'+file)
 }
 const source=read('scripts/squares-shell.tsx')
 const patched=source.replace(/for \(const route of \[.*?\]\)/,'for (const route of '+JSON.stringify(paths)+')')
 assert.notEqual(patched,source)
 writeFileSync(base+'/scripts/test.tsx',patched.replace("resolve(dist, '../shared')","resolve('shared')").replaceAll("from '../src/","from '../../../../../src/")+
   "\nawait renderSquaresShell(resolve(import.meta.dirname,'../dist'),readFileSync(resolve(import.meta.dirname,'../dist/index.html'),'utf8'))")
 execFileSync(process.execPath,['--import','tsx',base+'/scripts/test.tsx'],{env:{...process.env,VITE_FIREBASE_API_KEY:'demo-local-squares',VITE_FIREBASE_PROJECT_ID:'demo-mmp',VITE_FIREBASE_AUTH_DOMAIN:'demo-mmp.firebaseapp.com',VITE_FIREBASE_APP_ID:'1:123456:web:demo'}})
 for(const path of paths){
   const html=read(base+'/dist'+path+'index.html')
   assert(html.includes('noindex,nofollow')&&html.includes('<footer')&&html.includes('/assets/squares/'))
   assert(!html.includes('/scripts/')&&!html.includes('/src/'))
   cpSync(base+'/dist'+path,dir+'dist'+path,{recursive:true})
 }
 cpSync(base+'/dist/assets/squares',dir+'dist/assets/squares',{recursive:true})
 console.log('Rehearsed '+paths.length+' unpublished preview paths')
}finally{
 if(base.startsWith(resolve(dir+'candidates/test-')))rmSync(base,{recursive:true,force:true})
}
