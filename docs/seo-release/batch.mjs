// Local only. No publish, deploy, push, approval, credential or pool operations.
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const dir='docs/seo-release/'
assert(process.versions.node.split('.')[0]>=22,'Use Node 22+')
assert(existsSync(dir+'batch.mjs'),'Run from the project root')
assert(!['.env','.env.local','.env.production','.env.production.local'].some(f=>existsSync(f)),'Use a checkout without local credentials')
const env={...process.env}
// Protect inputs too, including untracked code, configs, the lockfile and this runner.
const unchanged=()=>assert.equal(execFileSync('git',['status','--porcelain','--untracked-files=all','--ignore-submodules=none'],{encoding:'utf8'}).trim(),'','Use a clean isolated checkout')

unchanged()
for(const name of Object.keys(env))if(name.startsWith('VITE_'))delete env[name]
Object.assign(env,{VITE_FIREBASE_API_KEY:'demo-local-squares',VITE_FIREBASE_PROJECT_ID:'demo-mmp',
 VITE_FIREBASE_AUTH_DOMAIN:'demo-mmp.firebaseapp.com',VITE_FIREBASE_APP_ID:'1:123456:web:demo'})
function run(...args){
 console.log('Checking',args.join(' '))
 execFileSync(process.execPath,args,{env,stdio:'inherit'})
}
const base=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
run('node_modules/typescript/bin/tsc','-b')
run('node_modules/vite/bin/vite.js','build')
run('node_modules/tsx/dist/cli.mjs','scripts/prerender.ts')
for(const step of ['build','verify-estimate','rehearse','verify','verify --candidates','packet','review-packet']){
 const [name,...args]=step.split(' ')
 run(dir+name+'.mjs',...args)
}
const output=dir+'evidence/packet/'
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base,'Base changed during review')
unchanged()
const plan=JSON.parse(readFileSync(output+'plan.json'))
const lines=['# Release review','', 'Base '+base,'',
 'Read-only rehearsal. No analytics events were sent. Confirm live offers, rules and third-party sources again before any public release.',
 'Each patch is independent against the recorded base. Regenerate and retest on a fresh base after each merge. Do not stack patches or release them together.',
 'To roll back a released page, restore the previous www image and revert only its reviewed change. Never alter pool records.',
 '']
for(const p of plan.pages){
 lines.push('## '+p.id+' · '+p.query,'',p.url,'',
  '- [x] Independent patch applies cleanly and passes combined build, desktop and mobile review checks.',
  '- [x] Review evidence in '+p.id+'-1440.png and '+p.id+'-390.png.',
  '- [ ] Confirm copy and intent — '+p.question,
  '- [ ] Recheck claims, destinations, access and seasonal terms on release day.',
  '- [ ] Review and merge separately after gates. Verify production HTML, navigation and canonical after deployment.',
  p.preview?'- [ ] Obtain separate approval after preview verification before linking or indexing.':'- [ ] Confirm original actions and query parameters still work.',
  '- [ ] After release compare aggregate Search Console impressions and clicks for the target query. No user or pool identifiers.',
  '')
}
writeFileSync(output+'progress.md',lines.join('\n'))
console.log('Ready for review at '+output+'Review.html')
