// Local review only. Serve generated files from a fixed allowlist without API access.
import {createServer} from 'node:http'
import {readFileSync,readdirSync} from 'node:fs'
import {extname} from 'node:path'
const base=new URL('dist/',import.meta.url)
const read=file=>readFileSync(new URL(file,base))
const manifest=JSON.parse(read('review/manifest.json'))
const aliases=new Map(manifest.map(p=>[new URL(p.url).pathname,p.review]))
aliases.set('/','/review/')
aliases.set('/gameday-squares','/gameday-squares/how-to-play/')
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.webp':'image/webp','.csv':'text/csv','.json':'application/json','.woff':'font/woff'}
const files=new Set(readdirSync(base,{recursive:true}).map(f=>f.replaceAll('\\','/')).filter(f=>types[extname(f)]))
export const server=createServer((req,res)=>{
 const fail=code=>{res.writeHead(code);res.end()}
 if(!['GET','HEAD'].includes(req.method))return fail(405)
 if(req.headers.host!=='127.0.0.1:'+server.address().port)return fail(403)
 const path=req.url.split('?')[0]
 const file=(path.endsWith('/')?path+'index.html':path).slice(1)
 const alias=aliases.get(path.replace(/\/$/,'')||'/')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Robots-Tag','noindex, nofollow')
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
 if(!files.has(file)){
   const target=files.has(file+'/index.html')?'/'+file+'/':alias
   if(!target)return fail(404)
   res.writeHead(302,{Location:target});return res.end()
 }
 res.setHeader('Content-Type',types[extname(file)])
 res.end(read(file))
})
server.listen(Number(process.env.REVIEW_PORT??4187),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/review/'))
