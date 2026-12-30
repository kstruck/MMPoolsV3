// Read-only examples. Keep input entirely inside the current page.
(() => {
  const byId=id=>document.getElementById(id)
  const value=id=>byId(id).valueAsNumber
  const onForm=(id,render)=>{
    const form=byId(id)
    if (!form) return
    form.addEventListener('input',render)
    form.addEventListener('reset',()=>setTimeout(render,0))
    form.addEventListener('submit',event=>event.preventDefault())
    render()
  }
  onForm('confidence',()=>{
    const ranks=[1,2,3].map(i=>value('weight'+i))
    byId('points').textContent=new Set(ranks).size===3&&byId('confidence').checkValidity()
      ?(ranks[0]+ranks[2])+' of 6 points. The second pick lost.'
      :'Use each weight once, from 1 to 3.'
  })
  onForm('party',()=>{
    byId('card').textContent=byId('party').checkValidity()?'Sample ready. A real entry still needs a server confirmation.':'Choose three answers and a tiebreaker. Nothing is saved.'
  })
})()
