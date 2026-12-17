// Each entry changes only the indicated section of an existing route.
// Keep all access checks, data sources and actions in their owning component.
const guides = {
  7: ['PricingPage', 'Compare two group sizes',
    'Planning for 50 players with one more on the fence? Try 50 and 51 with the same format and extras. If the price changes, check the group size tier before you invite anyone.',
    'The hosting estimate is separate from player buy-ins. Confirm the final quote and any promotion at checkout.'],
  12: ['NFLPlayoffsLanding', 'What is a playoff win worth?',
    'Try a team rank from 1 to 14. A rank of 12 earns 12 in a wild card win and another 24 in a divisional win. A conference loss adds nothing, leaving 36 points.',
    'These are sample multipliers. Check your pool rules before assigning each rank once.'],
  14: ['MarchMadnessLanding','Two rounds, 460 points',
    'With 10 points per first-round win, 24 correct picks earn 240. Eleven correct second-round picks at 20 each add 220. A correct 40-point pick next round would bring the total to 500.',
    'Check the scoring system and play-in rules, finish any tiebreaker and confirm your submission before tipoff.'],
  15: ['HowItWorksPage','Before picks close',
    'Players — Open the original invitation with the account you joined with. Guests should use the same device and browser. Check the deadline, save and reopen the entry to confirm your picks.',
    'Commissioners — Confirm the time zone, entry rules and payment arrangements. Review missing submissions while changes are still allowed.'],
  16: ['CharityPage','What if the board only partly fills?',
    'Suppose the group sets aside 20% for the cause. At $5 each, 34 paid squares bring in $170. That leaves $34 for the fundraiser and $136 for prizes. With all 100 paid, those amounts become $100 and $400.',
    'Track reservations and payments separately. Explain who collects the money, how unfilled winners are handled and when the organizer will share a receipt.'],
  20: ['AboutPage','Who can help with my pool?',
    'Ask the commissioner for your invitation, entry rules, payment arrangements or a prize explanation. Keep the pool name and the week or game handy.',
    'For a sign-in or site issue, use Contact below. Include the device and the time of the problem. Keep passwords and invitation links private.'],
  21: ['FeaturesPage','A commissioner’s game-day checklist',
    'Before lock, follow up on missing picks and check payments separately. A payment record alone cannot confirm a pick.',
    'After the game, use the saved entry, scoring rule and official result to explain the winner. Check which reports and extra tools your format and plan include.'],
  22: ['BrowsePools','No public pools match',
    'Clear the search or broaden your filters. For a private pool, reopen the original invitation or ask the commissioner for a fresh link.'],
  23: ['Scoreboard','Reading the score',
    'Check the sport, game status and last update. A scheduled game has not started. A live score can change. For Squares, use the score at the checkpoint your pool pays on.',
    'Open your pool for standings and any scoring adjustments. If something looks off, note the game, period and update time for the commissioner.'],
  24: ['ContactPage','Where should I send my question?',
    'Ask your commissioner about entry fees, invitations and prizes. For a site issue, include the page, device, time and error message below. Omit passwords, payment details and private links.']
}

const simulator = `
function PlayoffExample() {
    const [rank, setRank] = React.useState(12);
    const [factor, setFactor] = React.useState(2);
    return <div className="flex flex-wrap items-center gap-4 mt-4">
        <label>Team rank <select className="bg-surface p-2 rounded-lg border border-line" value={rank} onChange={event => setRank(Number(event.target.value))}>
            {Array.from({ length: 14 }, (_, i) => <option key={i} value={i+1}>{i+1}</option>)}
        </select></label>
        <label>Round <select className="bg-surface p-2 rounded-lg border border-line" value={factor} onChange={event => setFactor(Number(event.target.value))}>
            {['Wild card', 'Divisional', 'Conference', 'Final'].map((name, i) => <option key={name} value={i+1}>{name} × {i+1}</option>)}
        </select></label>
        <output className="font-bold">{rank * factor} points for a win</output>
    </div>;
}
`

export function addition(n) {
  if (!guides[n]) return null
  const [component, heading, ...paragraphs] = guides[n]
  const section = `<section data-guide="P${String(n).padStart(2,'0')}" className="mx-auto my-6 w-full max-w-4xl rounded-2xl border border-line bg-surface p-5 text-[color:var(--text)]">
    <h2 className="font-display font-bold uppercase text-xl">${heading}</h2>
    ${paragraphs.map(text => '<p className="mt-3 leading-relaxed">'+text+'</p>').join('\n    ')}
    ${n===12?'<PlayoffExample />':''}
</section>`.replace(/\n    \n/g,'\n')
  const anchor = ({7:'{/* Inner background blob */}',22:'<div className="grid grid-cols-1 md:grid-cols-2 gap-4">',24:'<form'})[n] || '<Footer />'
  return {file:'src/components/'+component+'.tsx', heading, paragraphs, section, simulator:n===12?simulator:'',
    apply(source) {
      // Keep controls reachable at 320 px without changing handlers or state.
      const wrap=(before,after)=>{
        if(source.split(before).length!==2)throw Error('Check wrapping anchor in '+component)
        source=source.replace(before,after)
      }
      if(n===15)wrap('flex ${contentCard} p-1.5 rounded-2xl gap-1 mb-8','flex flex-wrap ${contentCard} p-1.5 rounded-2xl gap-1 mb-8')
      if(n===21){
        wrap('flex items-center justify-between mb-6 border-b border-line pb-4','flex flex-wrap gap-2 items-center justify-between mb-6 border-b border-line pb-4')
        wrap('VIFIED_SECURE','EXAMPLE')
      }
      if(n===23){
        wrap('className="flex gap-2 mb-6"','className="flex flex-wrap gap-2 mb-6"')
        wrap('className="flex items-center gap-4">\n                        {lastUpdated','className="flex flex-wrap items-center gap-4">\n                        {lastUpdated')
      }
      const start=source.indexOf(anchor)
      if(start<0 || start!==source.lastIndexOf(anchor) || source.includes('data-guide=')) throw Error('Review insertion point in '+component)
      const indent=source.slice(source.lastIndexOf('\n',start)+1,start)
      if(indent.trim()) throw Error('Unexpected markup before '+anchor)
      const block=n===22?'{filteredPools.length === 0 && (\n    '+section+'\n)}':section
      return source.slice(0,start)+block.replaceAll('\n','\n'+indent)+'\n'+indent+source.slice(start)+(n===12?simulator:'')
    }}
}
