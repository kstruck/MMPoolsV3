import React, { useState } from 'react';
import { Link } from 'react-router';
import { checkpoints, gamesByYear, pairCounts, scoresCsv } from './superBowlScores';

const heading = 'font-poster uppercase text-3xl text-[color:var(--text)]';
const link = 'underline underline-offset-4 font-semibold text-[color:var(--text)]';
const csvHref = 'data:text/csv;charset=utf-8,' + encodeURIComponent(scoresCsv);

function PairResults({ period }: { period: number }) {
    const pairs = pairCounts(period);
    const total = gamesByYear.length;
    return (
        <div className="p-5 bg-surface rounded-2xl border border-line">
            <p aria-live="polite" className="mb-4 font-bold">{checkpoints[period]} · {pairs.length} distinct pairs in {total} games</p>
            <ul className="space-y-3">
                {pairs.map(([digits, count]) => (
                    <li key={digits} className="flex gap-3 items-center">
                        <strong className="w-12 text-xl tabular-nums text-[color:var(--text)]">{digits}</strong>
                        <div aria-hidden="true" className="flex-1 bg-page rounded-full overflow-hidden h-3">
                            <div className="h-full bg-gold-500 rounded-full" style={{width: count / total * 100 + '%'}} />
                        </div>
                        <span className="text-sm tabular-nums">{count} of {total} · {count / total * 100}%</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function SuperBowlOddsArticle({ staticView = false }: { staticView?: boolean } = {}) {
    const [period, setPeriod] = useState(0);
    React.useEffect(() => { window.scrollTo(0, 0); }, []);

    return (
        <main className="bg-page text-muted font-body">
            <div className="bg-surface border-b border-line">
                <div className="max-w-4xl mx-auto px-5 py-12 md:py-16">
                    <p className="font-display text-sm uppercase font-bold tracking-widest">Super Bowls 50–59 · 2016–2025</p>
                    <h1 className="mt-4 mb-5 text-5xl md:text-7xl font-poster uppercase text-[color:var(--text)] leading-none">
                        Super Bowl squares odds by quarter
                    </h1>
                    <p className="text-lg leading-relaxed max-w-2xl">
                        Does it matter which square you pick? Before two fair, independent shuffles, every square has a
                        1 in 100 chance of receiving any specific pair of digits. After the draw, the score decides who wins.
                    </p>
                </div>
            </div>
            <div className="max-w-4xl mx-auto px-5 py-10">
                <article className="space-y-10 leading-relaxed">
                    <section aria-labelledby="pair-heading">
                        <h2 id="pair-heading" className={heading}>Which pairs came up most often?</h2>
                        <p className="my-3">At the end of the first quarter, 0–0 won four times in these ten games.
                            That includes 2016, when Carolina trailed Denver 0–10. Only the last digit of each score counts.</p>
                        {staticView ? checkpoints.map((label, index) => (
                            <details key={label} open={index === 0} className="mb-3">
                                <summary className="cursor-pointer font-bold py-2">{label}</summary>
                                <PairResults period={index} />
                            </details>
                        )) : <>
                            <label className="block font-display font-bold mb-2" htmlFor="checkpoint">Compare scores at</label>
                            <select id="checkpoint" className="w-full sm:w-auto rounded-lg border border-line bg-surface text-[color:var(--text)] px-3 py-3 mb-4"
                                value={period} onChange={event => setPeriod(Number(event.target.value))}>
                                {checkpoints.map((label, i) => <option key={label} value={i}>{label}</option>)}
                            </select>
                            <PairResults period={period} />
                        </>}
                        <p className="mt-3">Read each pair in away / home order. At halftime in 2025, Kansas City trailed Philadelphia
                            0–24, giving 0–4. If your board puts Philadelphia first, look for 4–0.</p>
                    </section>
                    <section aria-labelledby="results-heading">
                        <h2 id="results-heading" className={heading}>Check the ten games</h2>
                        <p className="my-3">Select a year for the ESPN game summary. Each column shows the running score.
                            The final includes overtime in 2017 and 2024. Check whether your pool pays on regulation or the final.</p>
                        {/* Keyboard users need a focus target to scroll all columns on narrow screens. */}
                        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
                        <div className="overflow-x-auto rounded-xl border border-line focus-visible:outline focus-visible:outline-2" tabIndex={0} role="region" aria-label="Scores by year, scroll for all periods">
                            <table className="w-full text-sm tabular-nums whitespace-nowrap text-left">
                                <caption className="sr-only">Super Bowl scores from 2016 to 2025, away team first</caption>
                                <thead className="bg-surface"><tr>
                                    {['Year','Away / home','Q1','Half','Q3','Regulation','Final'].map(name =>
                                        <th className="px-3 py-3" key={name} scope="col">{name}</th>)}
                                </tr></thead>
                                <tbody>{gamesByYear.map(game => (
                                    <tr key={game.year} className="border-t border-line">
                                        <th className="p-3" scope="row"><a className={link} href={game.source}>{game.year}</a></th>
                                        <td className="px-3">{game.teams}</td>
                                        {game.scores.map((score, i) => <td className="px-3" key={checkpoints[i]}>{score.join('–')}</td>)}
                                    </tr>
                                ))}</tbody>
                            </table>
                        </div>
                        <a className={link+' inline-block mt-4'} href={csvHref} download="super-bowl-squares-2016-2025.csv">Download scores and sources (CSV)</a>
                    </section>
                    <section className="space-y-3">
                        <h2 className={heading}>How to reproduce the counts</h2>
                        <p>Add each team’s points through the selected period. Take the last digit of each total, keeping the teams
                            in order. Count each pair once per game and divide its count by ten.</p>
                        <p>Each game changes a pair’s share by ten percentage points. These frequencies describe a fixed sample.
                            A pair that never appeared can still win the next game.</p>
                        <details className="border-y border-line py-4">
                            <summary className="cursor-pointer font-bold">Earlier illustrations of NFL scoring patterns</summary>
                            <p className="my-4">The original charts have no documented sample period. Use the table above to check the ten-game results.</p>
                            <img src="/images/squares-digit-frequency.webp" loading="lazy" width={1024} height={558}
                                alt="Earlier illustration comparing NFL score digits" className="w-full h-auto rounded-xl" />
                            <img src="/images/squares-heatmap.jpg" loading="lazy" width={1024} height={1024}
                                alt="Earlier illustration of digit pairs on a squares grid" className="w-full h-auto rounded-xl mt-4" />
                        </details>
                    </section>
                    <nav aria-label="More squares tools" className="flex flex-wrap gap-4">
                        <a className={link} href="/gameday-squares/how-to-play/">How to play</a>
                        <a className={link} href="/printable-football-squares/">Print a grid</a>
                        <a className={link} href="/football-squares-generator/">Customize a grid</a>
                        <a className={link} href="/football-squares-payout-calculator/">Estimate payouts</a>
                    </nav>
                </article>
                {/* Call to Action Box */}
                <div className="mt-16 bg-surface border border-line rounded-2xl p-8 text-center relative overflow-hidden group">
                    <h2 className="text-2xl font-poster font-extrabold uppercase text-[color:var(--text)] mb-4 relative z-10">Host Your Own Super Bowl Pool</h2>
                    <p className="text-muted mb-8 max-w-lg mx-auto relative z-10">
                        Choose your game, set the rules and invite your group.
                    </p>
                    <Link
                        to="/create-pool"
                        className="relative z-10 inline-flex items-center gap-2 bg-gold-foil text-navy-900 hover:brightness-105 px-8 py-4 rounded-xl font-display font-bold uppercase tracking-[0.05em] text-lg transition-ui transform fine:hover:scale-105 shadow-[0_6px_16px_rgba(25,25,21,0.28)]"
                    >
                        Create Your Pool Now
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-arrow-right"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>
                    </Link>
                </div>
            </div>
        </main>
    );
}
