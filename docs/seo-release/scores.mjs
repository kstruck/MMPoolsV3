// Optional manual refresh. Build reads the reviewed local data without networking.
import assert from 'node:assert/strict'
const games=[]
for(const date of ['20160207','20170205','20180204','20190203','20200202','20210207','20220213','20230212','20240211','20250209']){
  const res=await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates='+date)
  assert(res.ok)
  const {events}=await res.json()
  assert.equal(events.length,1)
  const {id,competitions,status}=events[0]
  assert(status.type.completed)
  const teams=['away','home'].map(side=>{
    const c=competitions[0].competitors.find(c=>c.homeAway===side)
    const points=c.linescores.map(l=>l.value)
    assert(points.length>=4 && points.every(Number.isInteger))
    assert.equal(points.reduce((a,b)=>a+b),Number(c.score))
    return {name:c.team.abbreviation,points}
  })
  games.push({date,id,teams})
}
console.log(JSON.stringify(games,null,2))
