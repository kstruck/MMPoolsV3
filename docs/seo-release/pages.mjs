export {scoreData}

const table=(headers,rows)=>'<div class="table-scroll" tabindex="0" role="region" aria-label="Scrollable data table"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const section=(title,html)=>'<section><h2>'+title+'</h2>'+html+'</section>'
const note=text=>'<p class="hint">'+text+'</p>'
const text=(title,body)=>section(title,'<p>'+body+'</p>')
const num=(key,name,val,max=100,min=0,step=1)=>`<label>${name}<input id="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${val}" required></label>`
const select=(id,label,values)=>`<label>${label}<select id="${id}" required>${values.map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>`
import {readFileSync} from 'node:fs'
const games=JSON.parse(readFileSync(new URL('./games.json',import.meta.url),'utf8'))
const scoreData=games.map(({date,id,teams})=>{
 const at=n=>teams.map(t=>t.points.slice(0,n).reduce((a,b)=>a+b,0))
 return {date,id,away:teams[0].name,home:teams[1].name,first:at(1),half:at(2),third:at(3),regulation:at(4),final:at()}
})

export function buildPages({link,tiles,examples,legal,comparison}){
 const pages={}
 const page=(n,answer,content)=>{pages[n]={answer,content}}
 page(4,'For example, with 34 squares sold at $5, the gross pot is $170. A 10%, 25%, 15%, 50% split pays $17, $42.50, $25.50 and $85 before deductions.',
 section('Estimate the quarter prizes',`<form id="pot"><div class="fields">${num('sold','Squares sold',34)}${num('price','Price per square ($)',5,10000,0,.01)}${num('share','Charity (%)',0)}</div>
 ${table(['Scoring break','Share (%)','Prize'],[10,25,15,50].map((v,i)=>{
   const period=['First quarter','Halftime','Third quarter','Final'][i]
   return [period,'<input aria-label="'+period+' percent" id="q'+(i+1)+'" type="number" min="0" max="100" step="1" value="'+v+'" required>','<span data-prize>—</span>']
 }))}
 <output id="breakdown"></output><button class="alt" type="reset">Reset example</button></form>`)+
 text('If a winning square is empty','Unsold squares add nothing to this estimate. If your written rules roll an empty first-quarter prize into halftime, the $17 above joins $42.50 for $59.50. A different policy changes the result. Decide before lock. No payments are issued here.')+
 text('How the estimate works','Multiply the sold count by the price. This example rounds the charity deduction down to a whole dollar, then rounds each period to the nearest cent. Check for any shortfall or surplus before setting prizes. With 100 squares at $5 and 20% for charity, $400 remains. Your commissioner’s actual rules govern.'))
 page(5,'Before the draw, two independent shuffles give each square a 1 in 100 chance of getting a specific pair. After the draw, the score matters. Try a different period to see how often each pair appeared.',
 section('Ten Super Bowls, five checkpoints',`<p>Super Bowls 50 through 59, played in 2016–2025. Read the designated away team first. At halftime in 2025, Kansas City trailed Philadelphia 0–24, so the winning digits were 0 and 4.</p>
 <form id="frequency">${select('period','Compare scores at',[['first','First quarter'],['half','Halftime'],['third','Third quarter'],['regulation','End of regulation'],['final','Final including overtime']])}<ul id="pairs" aria-live="polite"></ul></form>
 <script type="application/json" id="scores">${JSON.stringify(scoreData)}</script>
 <a href="/review/scores.csv" download>Download the ten games and all five scores (CSV)</a>`)+
 section('Check each result',table(['ESPN','Away / home','Q1','Half','Q3','Reg.','Final'],scoreData.map(g=>['<a href="https://www.espn.com/nfl/game/_/gameId/'+g.id+'">'+g.date.slice(0,4)+'</a>',g.away+' / '+g.home,...['first','half','third','regulation','final'].map(k=>g[k].join('–'))])))+
 text('How we counted','For each game, add the quarter points through the chosen break. Take the last digit of each total and count each ordered pair once per game. Divide by ten. The final includes overtime in 2017 and 2024. Switching the board axes reverses the pair. Check which score your rules use.')+
 text('What can ten games tell you?','This fixed sample covers Super Bowls 50–59 only. A single result changes the percentage by ten points. A pair that never appeared can still win. These counts describe past games and cannot predict your next winner.'))
 const quote=(k,n)=>'$'+examples[k][n-1]
 page(7,'In this illustrative season schedule the 51st player changes the base quote from '+quote('NFL_PICKEM',50)+' to '+quote('NFL_PICKEM',51)+'. The live quote determines the actual charge.',
 section('Example fees for a single pool',`<p><strong>Local examples only.</strong> These figures come from the app’s fallback tiers, not current offers. An online quote is required. Squares pricing and promotional terms are excluded.</p>
 ${table(['Players','Season','Bracket','Props'],[10,25,50,100,250].map(n=>[n,...Object.keys(examples).map(k=>quote(k,n))]))}
 <form id="quote"><div class="fields">${select('format','Pool type',[['NFL_PICKEM','Season Pick’em'],['BRACKET','Bracket'],['PROPS','Props']])}${num('people','Estimated players',50,250,1)}</div><output id="estimate"></output></form>
 <script type="application/json" id="examples">${JSON.stringify(examples)}</script>`)+
 text('Before choosing a plan','The calculator uses estimated players. A person may submit several entries. Check your plan’s counting rule and cap before accepting extras. Compare the base charge plus selected upgrades against eligible credits or a pass. Check size limits, remaining credits, expiry and the cost after any trial. A free promotion for one format does not set another format’s price.')+
 text('Who pays whom?','The commissioner pays the hosting charge. Player buy-ins and prizes stay with the commissioner. Check the specific offer for the date that determines eligibility and what happens when a trial ends.'))
 page(12,'A team earns its assigned rank times the round multiplier for each win. You rank the field once. This is different from predicting a bracket or matching score digits.',
 section('What is a win worth?',`<p>The sample uses 14 teams with unique ranks from 1 to 14. Put your highest number on the team you expect to earn the most. Wait until the playoff field is set to finalize real picks.</p>
 <form id="forecast"><div class="fields">${num('rank','Team rank',12,14,1)}${select('factor','Round multiplier',[[2,'Divisional · 2×'],[1,'Wild card · 1×'],[3,'Conference · 3×'],[4,'Final · 4×']])}</div><output id="score">24 points for a divisional win.</output></form>
 ${table(['Rank 12 example','Earned','Running score'],[['Wild card win','12 × 1','12'],['Divisional win','12 × 2','36'],['Conference loss','0','36']])}`)+
 text('Before kickoff','Eliminated teams stop earning points. Check the multiplier for each round, the deadline and its time zone. Make sure your full ranking is saved before lock. The sample uses default multipliers. The organizer can choose different ones.'))
 page(13,'Yes. A commissioner can write questions, set the deadline and grade the results. Choose an outcome that everyone can verify from the same source.',
 section('Try a three-question party card',`<form id="party">${['Will the first quarter end tied?','Will either team score 20 by halftime?','Will the two teams combine for 45 or more at the final whistle?'].map((q,i)=>select('prop'+i,q,[['','Choose an answer'],['yes','Yes'],['no','No']])).join('')}
 ${num('tie','Tiebreaker · combined final points',45,300)}<output id="card"></output></form>`)+
 text('What counts as a result?','Use the official quarter scores for the first two questions and the final including overtime for the third. A 24–20 final totals 44, so the third answer is no. In this example the closest tiebreaker wins. A commissioner can void an undecidable question, which gives nobody points for it.')+
 text('From draft to entry','This sample is a standalone Props sheet. On a real card, confirm the lock time and zone, submit and complete the confirmation step. Wait for the named saved card before leaving. Check any edits before the deadline.'))
 page(14,'Complete every required pick and tiebreaker, submit and check your saved entry before the posted tipoff deadline. Your commissioner’s rules determine what counts.',
 section('A two-round example',table(['Classic scoring','Correct','Points'],[['Round of 64','24 × 10','240'],['Round of 32','11 × 20','220'],['Total earned','35 picks','460']]))+
 text('Start with the field','For a 64-team bracket, follow each winner into the next round. A complete single-elimination tree has 63 games. Check how play-in slots are resolved, the pool time zone and how many entries you may submit. An incomplete draft is not a receipt.')+
 text('Who should I root for?','If your team survives into the next round, a correct 40-point pick could take this example to 500. An eliminated team removes that path. Possible points are estimates. Look for the tiebreak rule and whether scenario tools are included in your plan.'))
 page(15,'Use the original invitation and sign in with the same account. Guests should return on the same browser and device. Private pools may never appear in public search.',
 section('Start with your role',table(['Player','Commissioner'],[['Open your invitation and check the deadline.','Confirm format, schedule and time zone.'],['Review the fee and submit your entry.','Explain payment and unfilled-entry rules.'],['Check the saved card or marked reservation.','Reconcile entries before locking.']]))+
 section('Common questions',[
 ['My link expired','Ask the organizer for a new link. Do not post a private invitation in a public directory.'],
 ['I can’t see a pick','Confirm the correct entry and week. Other players’ choices can stay hidden until lock. If your own receipt is missing, keep the time of the attempt and contact the organizer.'],
 ['Can I change an answer?','Check whether that game, week or card is still open. Save again and confirm the new selection.'],
 ['Who collects my entry fee?','Contact your commissioner directly. Hosting fees cover the platform.']].map(([q,a])=>'<details><summary>'+q+'</summary>'+a+'</details>').join('')))
 page(16,'Multiply the number sold by the price per square, then apply the fundraiser’s published share. Count received money separately from reservations.',
 section('A 20% fundraiser at $5 per square',table(['Sold','Gross','Charity','Prize pool'],[['100','$500','$100','$400'],['60','$300','$60','$240'],['34','$170','$34','$136']]))+
 text('Before sending a link','State the cause, percentage, deadline and time zone, what happens to empty winners and who collects money. For example, “Our group will direct 20% of the amount collected to the selected cause. The organizer will post a receipt after transfer.”')+
 text('Close the ledger','Record pledged, received and transferred totals separately. Match deposits against payments, decide unpaid reservations under the published rules and retain the transfer receipt. A tracker does not transfer funds. Verify eligibility with the organization before offering the fundraiser.'))
 for(const n of [17,18,19])pages[n]=comparison(n)
 page(8,'In a standard one-strike example a loss or tie eliminates the entry. A pool can change tie treatment, strikes or team reuse. Check its rules before picking.',
 section('Follow a Survivor week',table(['Week','Choice','What happens'],[['1','Owls win','Advance. Owls are used.'],['2','Owls again','Blocked in a no-repeat pool. Choose Bears before lock.'],['3','Hawks lose','A strike ends this example.']]))+
 text('Check the sheet before lock','Look at used teams and the scheduled deadline. A missed pick can cost a strike. Check the pool’s policy for ties, multiple lives and whether a rebuy is offered for that week. Never assume automatic re-entry.')+
 text('How to confirm a pick','Review the team and week under your own entry after saving. If it still shows a pending choice, do not rely on the draft.'))
 page(9,'In a per-game pool you can edit games that have not locked. In a weekly pool the entire sheet can close before the first kickoff.',
 section('Three straight picks',table(['Game','Your pick','Outcome'],[['Thursday','Owls','Win · 1'],['Sunday','Bears','Loss · 0'],['Monday','Hawks','Win · 1']]))+
 text('Two points this week','A straight pick rewards the correct winner. This sheet scores two of three. A weekly contest starts fresh next week, while season standings keep the two points. Use the posted rule for ties and skipped games. If the pool uses a spread, check the listed line before choosing.')+
 text('Change Sunday’s pick','If Thursday has started under per-game locking, leave it alone. Change Sunday before its deadline, save and confirm the updated pick count. Other entries may remain hidden until kickoff. For weighted games, try '+link(10,'confidence scoring')+'.'))
 page(10,'Confidence is a Pick’em scoring option. Use each weight once. A correct high-weight pick earns more than a correct low-weight pick.',
 section('Try ranking three games',`<form id="confidence"><div class="fields">${['Owls · won','Bears · lost','Hawks · won'].map((s,i)=>num('weight'+(i+1),s,3-i,3,1)).join('')}</div>
 <output id="points">4 of 6 points. The second pick lost.</output><button type="reset" class="alt">Restore weights</button></form>`)+
 text('Why the order matters','At 3, 2 and 1, the first and third picks earn four points. Move the 3 to the losing team and put 2 on the first game. The same two wins now earn three points.')+
 text('What locks?','Weekly mode locks the sheet together. With per-game locking the pick and its weight freeze together. A missed game can forfeit the largest unused weight. You cannot reassign a locked weight. Check tie treatment in your pool.'))
 page(11,'Yes. A loss by four subtracts four points. Choose one team and use its actual scoring margin, with no confidence weight.',
 section('Two weeks of results',table(['Week','Result','Margin','Total'],[['1','27–17','+10','10'],['2','20–24','−4','6']]))+
 text('Check your available teams','A tie contributes zero. Check used teams before saving and follow the posted deadline. A missing pick in a playable week carries a −14 penalty under the current scorer. An entirely canceled week scores zero.')+
 text('When totals match','The season sorter compares total margin, then lower combined losses, more winning weeks, biggest single win and finally the entry identifier for stable ordering. At +6 overall, a player with four points of losses ranks before a player with eight. Check the pool’s prize rules separately.'))
 page(20,'Your commissioner runs your group. March Melee Pools provides the tools for setting up games, recording entries and following results.',
 section('Who can help?',table(['Question','Start here'],[['Where do I send my buy-in?','Your commissioner'],['Why did this entry win?','Check the pool rules and recorded result with your organizer.'],['Why can’t I sign in?','Contact site support.']]))+
 text('A clearer record','The goal is to replace a shared spreadsheet with one place for invitations, rules and results. If a guide disagrees with the game you see, tell support which format and step need a correction.'))
 page(21,'Check the deadline, review saved entries and follow up on what is missing. Keep the payment record separate from the pick record.',
 section('A commissioner’s checklist',table(['Example','Organizer action','Player view'],[['Missing pick','Check lock time and submission state before a reminder.','Confirm the saved team and week.'],['Disputed score','Compare the final score to the rules for that period.','17–10 means look for 7 and 0.'],['Prize owed','Reconcile the entry ledger and record payment after settling.','Check the recorded winner.']]))+
 text('Read the timeline','Illustrative board · 4:15 PM MT, claim recorded. 4:28 PM, board locked. 4:30 PM, game starts. A question about the claim should be checked against the original record, regardless of when someone viewed the page.')+
 section('Tools to look for',table(['Format','Example','Access'],[['Squares','Print a grid','Try the public sample'],['Pick’em','Saved pick count','Signed-in player'],['Brackets','What-if scenarios','Check the hosting plan']])) )
 page(22,'Private invitations do not appear in the public directory. Reopen the original link or ask the commissioner to resend it.',
 section('Try the directory',`<p>Fictional listings only. No active pools are shown.</p><form id="searchForm">${select('filter','Game',['All','Squares','Props','Survivor'].map(v=>[v,v]))}
 <output id="result-count"></output><p data-game="Squares"><strong>Sunday office board</strong> · Squares · 66 available</p><p data-game="Props"><strong>Family game night</strong> · Props · Open</p><button type="reset" class="alt">Reset filters</button></form>`)+
 text('If you cannot find a game','Clear filters and check the spelling. A loading error does not mean the directory is empty. Wait for listings to load and retry before requesting another invitation.'))
 page(23,'Use the result inside your pool for the official standings. The public scoreboard is a reference.',
 text('Reading a score','Check the sport, event date, game status and last update. A scheduled game and a completed game with a score are different. For a discrepancy, record the period and time and ask your commissioner to check the result.')+
 note('Look for the update time before using a score to check a square.'))
 page(24,'Ask your commissioner about buy-ins or prizes. For account access and site problems, contact March Melee Pools support.',
 section('Find the right help',table(['Issue','What to include'],[['Missing invite','Ask your organizer to check the intended recipient.'],['Entry locked','Tell the commissioner the game, deadline and time zone.'],['Site error','Share the page name, device, error message and time with support.']]))+
 text('Account support','Use the contact form to reach the support team. If a deadline is close, contact the commissioner too. Never send passwords, full invitation links, payment details or private screenshots. '))
 for(const n of [25,26])page(n,'',legal(n))
 return pages
}

export function comparisons(n){
 const sources={
   MMP:['March Melee Pools','https://www.marchmeleepools.com/pricing/'],
   OFP:['OfficeFootballPool','https://www.officefootballpool.com/help.cfm?p=1'],
   RYP:['RunYourPool','https://www.runyourpool.com/ncaa-bracket-pool.cfm'],
   SSW:['Simply Sportsware','https://www.simplysportsware.com/pricing'],
   PH:['PoolHost','https://www.poolhost.com/faq/faqs'],
   OPS:['OfficePoolStop','https://www.officepoolstop.com/pricing'],
   OPJ:['Office Pool Junkie','https://www.officepooljunkie.com/'],
   SS:['Splash Sports','https://splashsports.com/blog/contest-vault'],
   OP:['OfficePools','https://www.officepools.com/fantasy-hockey-plan?type=Box']
 }
 const cite=k=>'<a href="'+sources[k][1]+'" rel="noreferrer">'+sources[k][0]+'</a>'
 const disclosure=note('Prepared by March Melee Pools. Public pages checked December 13, 2026. Dollar signs follow the provider, without currency conversion. Confirm season, region and final charges before buying. The RunYourPool page describes a unified brand with Splash Sports and OfficeFootballPool.')
 if(n===17)return {answer:'For a 50-person bracket, Simply Sportsware lists $29.95 under its member schedule and OfficeFootballPool lists $62.50 at one entry per person. Start by checking whether your host charges by member, board or entry.',content:disclosure+
 section('College basketball · one entry each',table(['Source','Billing basis','50','100'],[
 [cite('MMP'),'Live quote required. Check the live quote.','Check','Check'],
 [cite('SSW'),'$9.95 for ten, then $0.50 each','$29.95','$54.95'],
 [cite('OFP'),'$1.25 per entry','$62.50','$125'],
 [cite('RYP'),'No upfront fee. Final rate unverified.','Unknown','Unknown']
 ])+note('At 50 members, $9.95 + 40 × $0.50 = $29.95. Excludes buy-ins and extras.'))+
 section('Different services and costs',table(['Provider','What to compare'],[
 [cite('PH'),'Free hosting with optional donations. Check format and ad preferences.'],
 [cite('OPJ'),'Choose a contribution, including zero.'],
 [cite('OPS'),'Premium Survivor example at $1.10 each for the first 100 with $25 minimum. $55 at 50 or $110 at 100.'],
 [cite('SS'),'Contest Vault lists 3% processing. That adds $0.60 to $20 paid online, separate from hosting.'],
 [cite('OP'),'Hockey Box has team caps. A different sport and an older season page, excluded from bracket totals.']
 ]))+text('Choose by task','Compare a sample entry and the organizer’s report before deciding. Confirm advertising, guest access, exports, reminders, multiple entries and which extras cost more. Test the next season with a small group first.')}
 if(n===18)return {answer:'You can prepare a separate bracket for next season. Leave the current pool and its history in place. Recreate rules manually after reviewing the new organizer settings.',content:disclosure+
 section('Test a department bracket',table(['Task',cite('RYP'),cite('MMP')],[
 ['Groups','Department divisions described','Division support unverified'],
 ['Before tipoff','Inspect the published sample reports','Try the two-round bracket example'],
 ['During play','Review scenarios','Check access to What If and Who To Root For'],
 ['Fees','No upfront fee. Confirm the final price.','Confirm the quote and add-ons before launch.']
 ]))+text('When to stay','If department standings or historical reports are essential, retain the familiar setup until a replacement demonstrates them. Compare two sample submissions, including an incomplete entry, before switching.')+
 text('A clean start','Write down scoring, play-in treatment, deadline, tiebreaker and entry limits. Recreate those settings in a new draft, review the fee and invite only people who agree. No automatic transfer is assumed.')}
 return {answer:'At $3.75 per Pick’em entry, 50 players with a second entry each cost $375 instead of $187.50 on OfficeFootballPool. Check how the alternative counts entries before comparing.',content:disclosure+
 section('A weekly office pool',table(['Test',cite('OFP'),cite('MMP')],[
 ['50 single entries','50 × $3.75 = $187.50','Check the confirmed quote'],
 ['50 double entries','100 × $3.75 = $375','Verify multi-entry terms before budgeting'],
 ['Squares','Separate $12.95 board fee','Check the current promotion'],
 ['Rules check','Confirm deadlines and best-week settings','Compare weekly or per-game locks and confidence rules']
 ]))+text('Try one Thursday and Sunday slate','Ask whether weights freeze, how many weeks count, and whether reminders and exports are included. Stay with the existing provider if an essential setting is missing. Recreate rules for next season only, without importing active entries or changing payouts.')}
}
