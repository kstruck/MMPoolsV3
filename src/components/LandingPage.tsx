import React, { useState } from 'react';
import { Header } from './Header';
import { useNavigate } from 'react-router';
import type { User } from '../types';
import { ArrowRight } from 'lucide-react';
import { Logo } from './Logo';
import { SquaresFreePromo } from './landing/SquaresFreePromo';
import { FormatExamples, type FormatId } from './landing/FormatExamples';
import { useFeatureFlags } from '../hooks/useFeatureFlags';
import { useSquaresFreeOffer } from '../hooks/useSquaresFreeOffer';
import { canAccessPoolCreation, canAccessSquaresCreation, POOL_CREATION_ENABLED } from '../utils/auth';
import { SQUARES_FREE_PROMO, SQUARES_CREATION_OPEN, PLAYOFF_CREATION_OPEN } from '../config/season';

interface LandingPageProps {
  user?: User | null;
  isManager?: boolean;
  onLogin: () => void;
  onSignup: () => void;
  onLogout?: () => void;
  onCreatePool?: () => void;
  /** Straight to the squares wizard (the promo strip's "Start now"). */
  onCreateSquaresPool?: () => void;
  onBrowse: () => void;
  onGoToDashboard?: () => void;
  isLoggedIn: boolean;
  totalDonated?: number;
  totalPrizes?: number;
}

/* THE HOMEPAGE IS THE APPROVED MELEE KIT REFERENCE, AND NOTHING ELSE
   (Kevin, 2026-12-12: "Build exactly what I gave you, ignore what is currently
   on the homepage. We will add what I decide later.").

   So this page has exactly: the site header, the text-first hero with the
   player art, one slim strip, "Pick your pool", "How it works" and the short
   ink footer. The old sections (trust counters, pool-type list, pricing bento,
   FAQ, feature showcase, closing banner) are removed on purpose. Pricing, the
   full guide, live scores and public pools are one click away in the header
   and footer. Do not add a section here without Kevin asking for it.

   THE HEADER IS THE SHARED Header COMPONENT (Kevin, 2026-12-13: "Add the current
   menus to the new design ... Include the login/get started buttons"). The
   reference's own four-link header had no Log In, no Get Started and no
   account menu, so a signed-in member could not log out from `/`. It sits
   OUTSIDE the paper wrapper on purpose: the header follows the theme like on
   every other page, and its `dark:` classes would be wrong on fixed cream.

   The page is a paper poster in BOTH themes: the player art is drawn on cream
   and laid over the band with `multiply`. The colours below are therefore
   fixed (ink on cream), not theme variables.

   What is real, not sample: every button calls the app's own callbacks (auth,
   access gates, router), and the strip and the tags read the season switches
   and the live flags. */

const wrap = 'mx-auto w-[min(88%,1340px)] max-[380px]:w-[92%]';
const h2Cls = 'font-poster uppercase leading-[1.04] tracking-[-0.02em] text-[clamp(38px,4vw,58px)] text-[color:var(--text)]';
const accent = 'text-[#ed490a] dark:text-[#ff510e]';

const STEPS: ReadonlyArray<readonly [string, string, string]> = [
  ['01', 'Set the rules', 'Pick a format and decide how your group will play. For Squares, choose which quarters count.'],
  ['02', 'Invite your crew', 'Drop your pool link in the group chat. Everyone can join from their phone.'],
  ['03', 'Follow the action', 'Watch the Squares grid update as scores change. For custom props, mark the answers to update the standings.'],
];

export const LandingPage: React.FC<LandingPageProps> = ({ user, isManager, onLogin, onSignup, onLogout, onCreatePool, onCreateSquaresPool, onBrowse }) => {
  const navigate = useNavigate();
  const [example, setExample] = useState<FormatId | null>(null);

  const canCreate = canAccessPoolCreation(user);
  // The strip promises FREE squares, so it needs both build switches AND the
  // live state (qodo on #792): squares not paused in system/config, and every
  // squares price tier at $0 in billing_config.
  const squaresLiveFree = useSquaresFreeOffer();
  const squaresPromo = SQUARES_FREE_PROMO && SQUARES_CREATION_OPEN && squaresLiveFree;
  const canCreateSquares = canAccessSquaresCreation(user);
  // Product status for the card tags: a statement about the product, not about
  // the visitor (a super admin must read the same status as everyone).
  const { poolTypeFlags } = useFeatureFlags();
  const squaresOpen = POOL_CREATION_ENABLED && SQUARES_CREATION_OPEN && poolTypeFlags.SQUARES !== false;
  const propsOpen = POOL_CREATION_ENABLED && poolTypeFlags.PROPS !== false;
  const playoffOpen = POOL_CREATION_ENABLED && PLAYOFF_CREATION_OPEN && poolTypeFlags.NFL_PLAYOFFS !== false;

  const go = (to: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };

  return (
    <>
    <Header
      user={user ?? null}
      isManager={isManager}
      onOpenAuth={(mode) => (mode === 'register' ? onSignup() : onLogin())}
      onLogout={onLogout ?? (() => {})}
      onCreatePool={onCreatePool}
    />
    <div className="min-h-screen bg-page font-body text-[color:var(--text)]">
      {/* SEO/meta for '/' is provided centrally by <RouteSEO /> (see src/seoConfig.ts). */}

      <main>
        <div className="overflow-hidden">
          <div className={`${wrap} mk-hero-stage`}>
            <div className="relative py-[35px] pb-[25px] min-[801px]:py-[50px]">
              <div className="flex items-center gap-3 font-body text-xs font-extrabold uppercase tracking-[1.7px]">
                <span aria-hidden="true" className="kicker-mark ml-1" />
                Football pools
              </div>
              <h1 className="my-4 font-poster uppercase leading-none tracking-[-0.028em] text-[clamp(64px,17.5vw,100px)] min-[801px]:my-[22px] min-[801px]:text-[clamp(80px,8.9vw,136px)]">
                Game day.<br />
                <span className={accent}>Your way.</span>
              </h1>
              <p className="mb-5 max-w-[470px] font-body text-[17px] leading-[1.55] text-muted min-[801px]:mb-7 min-[801px]:max-w-[min(37vw,470px)] min-[801px]:text-[clamp(17px,1.35vw,20px)] min-[801px]:max-[980px]:max-w-[44vw]">
                Run a football pool with friends, family or coworkers. You bring the crew. We’ll keep score.
              </p>
              <div className="flex max-w-[430px] items-center gap-2 min-[801px]:max-w-none min-[801px]:gap-3.5">
                <button
                  type="button"
                  onClick={canCreate ? onCreatePool : undefined}
                  disabled={!canCreate}
                  title={canCreate ? 'Create a pool' : 'Pool creation is coming soon'}
                  className="inline-flex min-h-[49px] flex-1 items-center justify-center gap-2 rounded-md border-[1.5px] border-transparent bg-[#ff510e] px-[5px] font-body text-sm font-bold text-[#191915] transition-ui duration-150 hover:bg-[#ff692f] hover:text-black fine:hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 min-[801px]:min-h-[55px] min-[801px]:flex-none min-[801px]:gap-3.5 min-[801px]:px-[25px] min-[801px]:text-base"
                >
                  {canCreate ? 'Create a pool' : 'Pool creation coming soon'}
                  <ArrowRight size={21} strokeWidth={2.2} aria-hidden="true" className="max-[380px]:hidden" />
                </button>
                <button
                  type="button"
                  onClick={onBrowse}
                  className="inline-flex min-h-[49px] flex-1 items-center justify-center rounded-md border-[1.5px] border-[color:var(--text)] px-[5px] font-body text-sm font-bold text-[color:var(--text)] transition-ui duration-150 hover:bg-[color:var(--text)] hover:text-[color:var(--page)] fine:hover:-translate-y-0.5 min-[801px]:min-h-[55px] min-[801px]:flex-none min-[801px]:px-[25px] min-[801px]:text-base"
                >
                  Browse public pools
                </button>
              </div>
            </div>
            {/* Hero Visual */}
            <picture>
              <source
                type="image/avif"
                srcSet="/images/hero/football-640.avif 640w, /images/hero/football-1024.avif 1024w, /images/hero/football-1280.avif 1280w"
                sizes="(max-width: 800px) 114vw, 72vw"
              />
              <source
                type="image/webp"
                srcSet="/images/hero/football-640.webp 640w, /images/hero/football-1024.webp 1024w"
                sizes="(max-width: 800px) 114vw, 72vw"
              />
              <img
                src="/images/hero/football-1024.webp"
                width={1024}
                height={683}
                alt=""
                decoding="async"
                fetchPriority="high"
                className="mk-hero-art"
              />
            </picture>
          </div>
        </div>

        {squaresPromo ? (
          <SquaresFreePromo onStart={canCreateSquares ? onCreateSquaresPool : undefined} />
        ) : (
          <div className="flex min-h-[54px] flex-wrap items-center justify-center gap-2 border-y border-transparent bg-[#191915] px-[5%] dark:border-line py-3 text-center font-body text-[11px] font-extrabold uppercase tracking-[0.5px] text-[#faf5e9] min-[801px]:gap-3.5 min-[801px]:text-xs min-[801px]:tracking-[1.2px]">
            <span>See how a score picks a winner</span>
            <button
              type="button"
              onClick={() => setExample('squares')}
              className="whitespace-nowrap border-b border-current font-extrabold uppercase text-[#ff783e] hover:text-[#ffa27a]"
            >
              Try Squares ↓
            </button>
          </div>
        )}

        <section id="formats" className={`${wrap} scroll-mt-4 py-9 min-[801px]:pb-16 min-[801px]:pt-[54px]`}>
          <h2 className={`${h2Cls} mb-[27px]`}>Pick your pool<span className={accent}>.</span></h2>
          <FormatExamples
            squaresOpen={squaresOpen}
            propsOpen={propsOpen}
            playoffOpen={playoffOpen}
            onHostSquares={canCreateSquares ? onCreateSquaresPool : undefined}
            onCreatePool={canCreate ? onCreatePool : undefined}
            onBrowse={onBrowse}
            openFormat={example}
            onOpenFormatChange={setExample}
          />
        </section>

        <section id="how" className={`${wrap} scroll-mt-4 border-t border-line py-9 min-[801px]:pb-16 min-[801px]:pt-[54px]`}>
          <h2 className={h2Cls}>How it works<span className={accent}>.</span></h2>
          <div className="mt-9 grid gap-6 min-[801px]:grid-cols-3 min-[801px]:gap-[42px]">
            {STEPS.map(([n, title, body]) => (
              <div key={n}>
                <h3 className="font-poster uppercase leading-[1.04] text-[clamp(26px,2.3vw,35px)]">
                  <span className={accent}>{n}</span> &nbsp;{title}
                </h3>
                <p className="mt-2.5 font-body leading-[1.55] text-muted">{body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-transparent bg-[#191915] text-[#faf5e9] dark:border-line dark:bg-[#0f0f0c]">
        <div className={`${wrap} flex min-h-[104px] flex-wrap items-center justify-between gap-5 py-6`}>
          <a href="/" aria-label="March Melee Pools home" onClick={go('/')} className="rounded-sm">
            <Logo height="h-[33px] min-[801px]:h-[41px]" />
          </a>
          <a href="/how-it-works" onClick={go('/how-it-works')} className="font-body font-bold hover:text-[#ff854a]">
            Full guide ↗
          </a>
        </div>
      </footer>
    </div>
    </>
  );
};
