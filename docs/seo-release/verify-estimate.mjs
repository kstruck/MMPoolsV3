import assert from 'node:assert/strict'
import {estimate,charityCents} from './estimate.mjs'
let cases=0, recovered=0
for(let cents=0;cents<=50000;cents++)for(let pct=0;pct<=100;pct++){
 const expected=Number(BigInt(cents)*BigInt(pct)/10000n)*100
 assert.equal(charityCents(cents,pct),expected)
 if(Math.floor(cents/100*(pct/100))*100!==expected)recovered++
 cases++
}
assert.equal(recovered,25)
const split=[10,25,15,50]
assert.deepEqual(estimate(34,5,0,split).prizes,[1700,4250,2550,8500])
assert.equal(estimate(34,5,20,split).net,13600)
assert.equal(estimate(1,.05,0,split).remainder,-1)
assert.equal(estimate(1,.01,0,[25,25,25,25]).remainder,1)
assert.equal(estimate(0,5,50,split).net,0)
assert.equal(estimate(100,10000,100,split).cut,100000000)
assert.equal(estimate(100,10000,0,[100,0,0,0]).prizes[0],100000000)
for(let n=1;n<=1000000;n++)assert.equal(Math.round(n/100*100),n)
console.log({cases,recovered,priceSteps:1000000})
