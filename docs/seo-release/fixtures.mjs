import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import ts from 'typescript'

// The website asks the server for a quote. Run that pure function at build time
// over the UI fallback only. No checkout code or credentials reach the preview.
export async function priceExamples() {
  const source = readFileSync('src/components/PricingPage.tsx','utf8')
  const ast=ts.createSourceFile('PricingPage.tsx',source,ts.ScriptTarget.Latest,true)
  const config=ast.statements.filter(ts.isVariableStatement).flatMap(n=>[...n.declarationList.declarations])
    .find(d=>d.name.getText()==='DEFAULT_BILLING_CONFIG').initializer
  const field=(node,name)=>node.properties.find(p=>p.name.getText()===name).initializer
  const number=n=>{if(!ts.isNumericLiteral(n))throw Error('Nonliteral price');return Number(n.text)}
  const brackets=field(config,'pricing')
  const pricing=Object.fromEntries(['season','bracket','props'].map(key=>[key,field(brackets,key).elements.map(row=>
    Object.fromEntries(['min','max','price'].map(k=>[k, number(field(row,k))]))) ]))
  const compiled=await build({
    stdin:{contents:"export {computeBasePrice} from './functions/src/lib/quoteEngine'; export {DEFAULT_FORMAT_TIER_MAP} from './shared/schemas/billingConfig'",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'node',format:'esm',
    plugins:[{name:'local-shared',setup(b){ b.onResolve({filter:/^\.\.\/shared\/schemas\/quote$/},()=>({path:resolve('shared/schemas/quote.ts')})) }}]
  })
  const {computeBasePrice,DEFAULT_FORMAT_TIER_MAP:formatTierMap}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
  const fixture={pricing,formatTierMap,freePlayerThreshold:number(field(config,'freePlayerThreshold'))}
  return Object.fromEntries(['NFL_PICKEM','BRACKET','PROPS'].map(type=>[type,Array.from({length:250},(_,i)=>computeBasePrice(fixture,type,i+1).basePrice)]))
}
