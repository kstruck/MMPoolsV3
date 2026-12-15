import {squaresPot,periodBase,PERIODS} from '../../shared/squaresPayouts.ts'
import {estimate} from './estimate.mjs'
// All examples live only in this document. No network, storage or authentication.
const byId=id=>document.getElementById(id)
const value=id=>byId(id).valueAsNumber
const dollars=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100)
const onForm=(id,render)=>{
  const form=byId(id)
  if (!form) return
  form.addEventListener('input',render)
  form.addEventListener('reset',()=>setTimeout(render,0))
  form.addEventListener('submit',event=>event.preventDefault())
  render()
}
if(byId('print')){
  byId('print').hidden=false
  byId('print').addEventListener('click',()=>window.print())
}
onForm('labels',()=>{
  for(const id of ['title','across','down']){
    const label=byId(id+'-text')
    label.textContent=byId(id).value.trim()||label.dataset.blank
  }
})
onForm('pot',()=>{
  const out=byId('breakdown')
  document.querySelectorAll('[data-prize]').forEach(el=>el.textContent='—')
  const split=[1,2,3,4].map(i=>value('q'+i))
  if(!byId('pot').checkValidity()){
    out.textContent='Use 0–100 whole squares, a valid price and whole percentages from 0 to 100.';return
  }
  if(split.reduce((sum,n)=>sum+n,0)!==100){out.textContent='The four percentages must add up to 100%.';return}
  const pool={squares:Array.from({length:value('sold')},()=>({owner:'sample'})),
    costPerSquare:value('price'),charity:{enabled:true,percentage:value('share')},
    payouts:Object.fromEntries(PERIODS.map((period,i)=>[period,split[i]]))}
  const pot=squaresPot(pool)
  const cents=n=>Math.round(n*100)
  const {gross,cut,net,prizes,remainder}=estimate(value('sold'),value('price'),value('share'),split)
  const differs=cut!==cents(pot.charity)||PERIODS.some((period,i)=>prizes[i]!==cents(periodBase(pool,period)))
  const parts=document.querySelectorAll('[data-prize]')
  parts.forEach((cell,i)=>cell.textContent=dollars(prizes[i]))
  out.textContent='Gross '+dollars(gross)+' · Charity '+dollars(cut)+' · Prize pool '+dollars(net)
    +' · '+(remainder<0?'Over budget after rounding ':'Remaining after rounding ')+dollars(Math.abs(remainder))
    +(differs?' — This estimate differs from the current pool calculation. Check your pool’s recorded amounts before paying prizes.':'')
})
onForm('frequency',()=>{
  const key=byId('period').value,rows=JSON.parse(byId('scores').textContent)
  const frequency=new Map()
  for(const row of rows){
    const pair=row[key].map(score=>score%10).join('–')
    frequency.set(pair,(frequency.get(pair)||0)+1)
  }
  byId('pairs').replaceChildren(...Array.from(frequency,([pair,count])=>{
    const li=document.createElement('li')
    li.textContent=pair+' appeared '+count+' of '+rows.length+' times ('+100*count/rows.length+'%).'
    return li
  }))
})
onForm('quote',()=>{
  const people=value('people'),rates=JSON.parse(byId('examples').textContent)
  byId('estimate').textContent=byId('quote').checkValidity()
    ? 'Example base fee for '+people+' players · '+dollars(100*rates[byId('format').value][people-1])
    : 'Choose a whole number from 1 to 250.'
})
onForm('confidence',()=>{
  const ranks=[1,2,3].map(i=>value('weight'+i))
  byId('points').textContent=new Set(ranks).size===3&&byId('confidence').checkValidity()
    ?(ranks[0]+ranks[2])+' of 6 points. The second pick lost.'
    :'Use each weight once, from 1 to 3.'
})
onForm('searchForm',()=>{
  const pool=byId('filter').value
  let found=0
  document.querySelectorAll('[data-game]').forEach(el=>{
    el.hidden=pool!=='All'&&pool!==el.dataset.game
    if(!el.hidden) found++
  })
  byId('result-count').textContent=found?found+' sample listings':'No matches. Reset filters to see all listings.'
})
onForm('forecast',()=>{
  const rank=value('rank')
  byId('score').textContent=byId('forecast').checkValidity()?rank*Number(byId('factor').value)+' points for a win. A loss adds zero.':'Enter a rank from 1 to 14.'
})
onForm('party',()=>{
  byId('card').textContent=byId('party').checkValidity()?'Sample ready. A real entry still needs a server confirmation.':'Choose three answers and a tiebreaker. Nothing is saved.'
})
