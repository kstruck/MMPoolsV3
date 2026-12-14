// P06 is a metadata experiment only. Never render a second public homepage.
export const home = {
 title:'Office Football Pools & Super Bowl Squares | March Melee Pools',
 description:'Run an office football pool with friends, family or coworkers. Explore Super Bowl Squares, playoff picks and custom props, or browse public pools.',
 heading:'Game day. Your way.',
 status:'Redesign retained',
 links:[1,7,15,22]
}
export const website={
 '@context':'https://schema.org','@type':'WebSite',
 url:'https://www.marchmeleepools.com/', name:'March Melee Pools', description:home.description
}
export const brief=tiles=>`<h1>Homepage SEO review</h1>
<p class="lead">Keep the redesigned homepage at <strong>/</strong>. This document is for review only.</p>
<section><h2>Search result draft</h2><p>www.marchmeleepools.com</p><strong>${home.title}</strong><p>${home.description}</p></section>
<section><h2>Keep the design intact</h2><p>Keep “Game day. Your way.” and the existing introduction. Preserve the Captain shield, artwork, account menu, promotion logic, demos, and Create and Browse actions. No new sections.</p>
<p>Use the existing Organization with the Captain logo and one WebSite record. Omit the removed FAQ, unsupported search action and unverified offer markup.</p></section>
<section><h2>Discovery paths</h2><p>Keep Browse, Pricing and Full guide in their current locations. Link from the guide to Squares and its tools as they become available. Use ordinary links for navigation and retain the interactive demo buttons.</p>${tiles(home.links)}</section>
<h2 id="games">Pool format previews</h2>${tiles([1,12,13,9,10,8,11,14])}
<h2 id="tools">Tool previews</h2>${tiles([2,3,4,5])}`
