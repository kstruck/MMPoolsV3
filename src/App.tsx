import React, { useState, useEffect, useRef, Suspense } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router';
import { Loader } from 'lucide-react';

// Eagerly loaded components (needed on first paint)
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { LandingPage } from './components/LandingPage';
import { RouteSEO } from './components/RouteSEO';
import { AuthModal } from './components/modals';
import { OfflineBanner } from './components/ui/OfflineBanner';
import { useToast } from './components/ui/Toast';
// PLAN-HELP-SYSTEM T2. Mounted once, here, next to the router and inside the
// providers — so the panel can read the route and the auth state, and every
// surface below it publishes where the reader is (`src/help/publish.tsx`).
import { HelpProvider } from './components/help/HelpPanel';

// Lazy-loaded route components (loaded on demand)
const GamedaySquaresLanding = React.lazy(() => import('./components/GamedaySquaresLanding').then(m => ({ default: m.GamedaySquaresLanding })));
const CreatePoolSelection = React.lazy(() => import('./components/CreatePoolSelection').then(m => ({ default: m.CreatePoolSelection })));
const BrowsePools = React.lazy(() => import('./components/BrowsePools').then(m => ({ default: m.BrowsePools })));
const ParticipantDashboard = React.lazy(() => import('./components/ParticipantDashboard').then(m => ({ default: m.ParticipantDashboard })));
const DevDashboardPreview = React.lazy(() => import('./pages/DevDashboardPreview').then(m => ({ default: m.DevDashboardPreview })));
const DevProfileDemo = React.lazy(() => import('./pages/DevProfileDemo').then(m => ({ default: m.DevProfileDemo })));
const PlayerProfile = React.lazy(() => import('./pages/PlayerProfile').then(m => ({ default: m.PlayerProfile })));
const FeaturesPage = React.lazy(() => import('./components/FeaturesPage').then(m => ({ default: m.FeaturesPage })));
const PrivacyPage = React.lazy(() => import('./components/PrivacyPage').then(m => ({ default: m.PrivacyPage })));
const TermsPage = React.lazy(() => import('./components/TermsPage').then(m => ({ default: m.TermsPage })));
const HowItWorksPage = React.lazy(() => import('./components/HowItWorksPage').then(m => ({ default: m.HowItWorksPage })));
const UserProfile = React.lazy(() => import('./components/UserProfile').then(m => ({ default: m.UserProfile })));
const Scoreboard = React.lazy(() => import('./components/Scoreboard').then(m => ({ default: m.Scoreboard })));
const SuperBowlOddsArticle = React.lazy(() => import('./components/articles/SuperBowlOddsArticle').then(m => ({ default: m.SuperBowlOddsArticle })));
const MarchMadnessLanding = React.lazy(() => import('./components/MarchMadnessLanding').then(m => ({ default: m.MarchMadnessLanding })));
const NFLPlayoffsLanding = React.lazy(() => import('./components/NFLPlayoffsLanding').then(m => ({ default: m.NFLPlayoffsLanding })));
const PricingPage = React.lazy(() => import('./components/PricingPage').then(m => ({ default: m.PricingPage })));
const PaymentSuccess = React.lazy(() => import('./pages/PaymentSuccess').then(m => ({ default: m.PaymentSuccess })));
const AboutPage = React.lazy(() => import('./components/AboutPage').then(m => ({ default: m.AboutPage })));
const CharityPage = React.lazy(() => import('./components/CharityPage').then(m => ({ default: m.CharityPage })));
const AuthActionHandler = React.lazy(() => import('./components/AuthActionHandler').then(m => ({ default: m.AuthActionHandler })));
const ContactPage = React.lazy(() => import('./components/ContactPage').then(m => ({ default: m.ContactPage })));

// Lazy-loaded routes
const PoolRoute = React.lazy(() => import('./components/routes/PoolRoute').then(m => ({ default: m.PoolRoute })));
const AdminRoute = React.lazy(() => import('./components/routes/AdminRoute').then(m => ({ default: m.AdminRoute })));

// Lazy-loaded wizards (unified create flow)
const CreatePlayoffPool = React.lazy(() => import('./components/wizard/create/CreatePlayoffPool').then(m => ({ default: m.CreatePlayoffPool })));
const CreateNFLPickemPool = React.lazy(() => import('./components/wizard/create/CreateNFLPickemPool').then(m => ({ default: m.CreateNFLPickemPool })));
const CreateNFLSurvivorPool = React.lazy(() => import('./components/wizard/create/CreateNFLSurvivorPool').then(m => ({ default: m.CreateNFLSurvivorPool })));
const CreateNFLMarginPool = React.lazy(() => import('./components/wizard/create/CreateNFLMarginPool').then(m => ({ default: m.CreateNFLMarginPool })));
const CreateBracketPool = React.lazy(() => import('./components/wizard/create/CreateBracketPool').then(m => ({ default: m.CreateBracketPool })));
const CreateSquaresPool = React.lazy(() => import('./components/wizard/create/CreateSquaresPool').then(m => ({ default: m.CreateSquaresPool })));
const CreatePropsPool = React.lazy(() => import('./components/wizard/create/CreatePropsPool').then(m => ({ default: m.CreatePropsPool })));
const JoinPool = React.lazy(() => import('./components/JoinPool').then(m => ({ default: m.JoinPool })));

// Lazy-loaded admin
const SuperAdmin = React.lazy(() => import('./components/SuperAdmin').then(m => ({ default: m.SuperAdmin })));
const TournamentSimulator = React.lazy(() => import('./components/TournamentSimulator/TournamentSimulator').then(m => ({ default: m.TournamentSimulator })));

// Services & Objects
import { authService } from './services/authService';
import { dbService, type GlobalStats } from './services/dbService';
import type { User, Pool } from './types';
import { isSuperAdmin, canAccessPoolCreation, canAccessSquaresCreation, canAccessSeasonPoolCreation, canAccessPlayoffCreation } from './utils/auth';
import { setPostAuthIntent, takePostAuthIntent, clearPostAuthIntent, hasPostAuthIntent } from './utils/postAuthIntent';
import { logger } from './utils/logger';

// Loading spinner for lazy-loaded routes
const RouteLoader = () => (
  <div className="min-h-screen bg-page flex items-center justify-center">
    <Loader className="animate-spin text-gold-500 w-8 h-8" />
  </div>
);

// Legacy Hash Handler - redirects old hash-based URLs to clean URLs
const LegacyHashHandler = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const hash = window.location.hash;
    if (hash && hash.length > 1) {
      logger.log('Migrating legacy hash:', hash);
      const cleanHash = hash.substring(1); // remove #
      let targetPath: string | null = null;

      // Routes mapping
      if (cleanHash === 'home') targetPath = '/';
      else if (cleanHash === 'browse') targetPath = '/browse';
      else if (cleanHash === 'participant' || cleanHash === 'dashboard') targetPath = '/participant';
      else if (cleanHash === 'create-pool') targetPath = '/create-pool';
      else if (cleanHash === 'features') targetPath = '/features';
      else if (cleanHash === 'how-it-works') targetPath = '/how-it-works';
      else if (cleanHash === 'terms') targetPath = '/terms';
      else if (cleanHash === 'privacy') targetPath = '/privacy';
      else if (cleanHash === 'scoreboard') targetPath = '/scoreboard';
      else if (cleanHash === 'super-bowl-squares-odds') targetPath = '/odds/super-bowl-squares';
      else if (cleanHash === 'bracket-pool-guide') targetPath = '/articles/bracket-pool-guide';
      else if (cleanHash === 'super-admin') targetPath = '/super-admin';

      // Dynamic Routes
      else if (cleanHash.startsWith('pool/')) {
        const id = cleanHash.split('/')[1];
        targetPath = `/pool/${id}`;
      } else if (cleanHash.startsWith('admin/')) {
        const id = cleanHash.split('/')[1];
        targetPath = `/admin/${id}`;
      } else if (cleanHash === 'admin') {
        targetPath = '/admin';
      }

      // Wizards (unified create flow)
      else if (cleanHash === 'bracket-wizard') targetPath = '/create/bracket';
      else if (cleanHash === 'props-wizard') targetPath = '/create/props';
      else if (cleanHash === 'playoff-wizard') targetPath = '/create/playoff';
      else if (cleanHash === 'grid-wizard' || cleanHash === 'wizard') targetPath = '/create/squares';

      // Navigate and clear the hash
      if (targetPath) {
        // Clear the hash from the URL first, then navigate
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        navigate(targetPath, { replace: true });
      }
    }
  }, [navigate]); // Run once on mount

  return null;
};


const App: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  // Global State
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [pools, setPools] = useState<Pool[]>([]);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Auth Subscription
  useEffect(() => {
    const unsubscribe = authService.onAuthStateChanged((u) => {
      setUser(u);
      setIsAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Pools Subscription
  useEffect(() => {
    const unsubscribe = dbService.subscribeToPools((updatedPools: Pool[]) => {
      setPools(updatedPools);
    });
    return () => unsubscribe();
  }, []);

  // Referral Token Parsing
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      authService.storeReferralCode(ref);
      // Clean up URL if desired
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('ref');
      window.history.replaceState(null, '', newUrl.toString());
    }
  }, []);

  // Global Stats Subscription
  const [stats, setStats] = useState<GlobalStats | null>(null);
  useEffect(() => {
    const unsubscribe = dbService.onGlobalStatsUpdate((newStats) => {
      setStats(newStats);
    });
    return () => unsubscribe();
  }, []);

  // Auth Helpers
  /**
   * Did the auth modal close because sign-in SUCCEEDED, or because the visitor
   * dismissed it? Only the second case discards a pending post-auth intent
   * (G2). A ref, not state: it is read inside handlers, never rendered.
   */
  const authSucceededRef = useRef(false);
  const handleOpenAuth = (mode: 'login' | 'register' = 'login') => {
    authSucceededRef.current = false;
    setAuthMode(mode);
    setShowAuthModal(true);
  };

  /**
   * Post-auth continuation (G2, codex r4 [P1]). Runs when `user` has actually
   * materialised — the auth observer resolves asynchronously, so the modal's
   * success callback is too early to navigate into a `user &&`-guarded route.
   */
  useEffect(() => {
    if (!user) return;
    const intent = takePostAuthIntent();
    if (intent) navigate(intent);
  }, [user, navigate]);
  const handleLogout = async () => {
    await authService.logout();
    navigate('/');
  };

  // Pool Creation Handlers
  // G2 — `/create-pool` requires `user &&` on its route, so sending an anonymous
  // visitor there bounced them to `/` with no modal and no message. This is the
  // GLOBAL create entry (header button, landing hero), so it was the most-used
  // way to hit that silent dead end. `checkAccess` opens the register modal.
  const handleCreatePoolClick = () => {
    if (!user) {
      // Record where they were going BEFORE opening auth, so the modal's
      // success handler continues here instead of dropping them on
      // /participant (or leaving a returning user where they stood) —
      // codex r3 [P2]. Same one-shot intent /pricing's CTAs use.
      setPostAuthIntent('/create-pool');
    }
    if (!checkAccess()) return;
    navigate('/create-pool');
  };

  const checkAccess = () => {
    if (!user) {
      handleOpenAuth('register');
      return false;
    }
    return true;
  };

  const handleSquaresPoolCreate = () => {
    // Same G2 intent as handleCreatePoolClick: an anonymous visitor who signs
    // up from the homepage's free-squares CTA lands in the squares wizard,
    // not on /participant (2026-11-19).
    if (!user) setPostAuthIntent('/create/squares');
    if (!checkAccess()) return;
    navigate('/create/squares');
  };

  const isAdmin = isSuperAdmin(user);

  if (isAuthLoading) {
    return <div className="min-h-screen bg-page flex items-center justify-center text-[color:var(--text)]"><Loader className="animate-spin text-gold-500" /></div>;
  }

  return (
    <HelpProvider isAdmin={isAdmin}>
      <LegacyHashHandler />
      <RouteSEO />
      <OfflineBanner />
      <Suspense fallback={<RouteLoader />}>
        <Routes>
          {/* Landing / Home */}
          <Route path="/" element={
            <>
              <LandingPage
                user={user}
                isLoggedIn={!!user}
                onLogin={() => handleOpenAuth('login')}
                onSignup={() => handleOpenAuth('register')}
                onLogout={handleLogout}
                onCreatePool={handleCreatePoolClick}
                onCreateSquaresPool={handleSquaresPoolCreate}
                onBrowse={() => navigate('/browse')}
                totalPrizes={stats?.totalRevenue || 0}
                totalDonated={stats?.totalDonated || 0}
              />
            </>
          } />

          {/* Squares Landing */}
          <Route path="/gameday-squares" element={
            <>
              <GamedaySquaresLanding
                user={user}
                isLoggedIn={!!user}
                onLogin={() => handleOpenAuth('login')}
                onSignup={() => handleOpenAuth('register')}
                onLogout={handleLogout}
                onCreatePool={handleCreatePoolClick}
                onBrowse={() => navigate('/browse')}
                totalPrizes={stats?.totalRevenue || 0}
                totalDonated={stats?.totalDonated || 0}
              />
            </>
          } />

          {/* Additional Landing Pages */}
          <Route path="/march-madness" element={
            <MarchMadnessLanding
              user={user}
              isLoggedIn={!!user}
              onLogin={() => handleOpenAuth('login')}
              onSignup={() => handleOpenAuth('register')}
              onLogout={handleLogout}
              onCreatePool={handleCreatePoolClick}
            />
          } />
          <Route path="/nfl-playoffs" element={
            <NFLPlayoffsLanding
              user={user}
              isLoggedIn={!!user}
              onLogin={() => handleOpenAuth('login')}
              onSignup={() => handleOpenAuth('register')}
              onLogout={handleLogout}
              onCreatePool={handleCreatePoolClick}
            />
          } />
          <Route path="/custom-sports" element={<Navigate to="/" replace />} />

          {/* Unified create flow */}
          <Route path="/create/playoff" element={
            user && canAccessPlayoffCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreatePlayoffPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />
          <Route path="/create/pickem" element={
            user && canAccessSeasonPoolCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreateNFLPickemPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />
          <Route path="/create/survivor" element={
            user && canAccessSeasonPoolCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreateNFLSurvivorPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />
          <Route path="/create/margin" element={
            user && canAccessSeasonPoolCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreateNFLMarginPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />
          <Route path="/create/bracket" element={
            user && canAccessPoolCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreateBracketPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />
          {/* Squares has its own creation switch (config/season.ts). When it
              is off the route bounces rather than 404s, so a bookmarked or
              emailed wizard link lands somewhere useful instead of nowhere. */}
          <Route path="/create/squares" element={
            user && canAccessSquaresCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreateSquaresPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />
          <Route path="/create/props" element={
            user && canAccessPoolCreation(user) ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] flex flex-col">
                <Header user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <CreatePropsPool user={user} onComplete={(id) => navigate('/pool/' + id)} onCancel={() => navigate('/create-pool')} />
                <Footer />
              </div>
            ) : <Navigate to="/" replace />
          } />

          {/* Global Pages */}
          <Route path="/pricing" element={<PricingPage user={user} isLoggedIn={!!user} onLogin={() => handleOpenAuth('login')} onSignup={() => handleOpenAuth('register')} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/payment-success" element={<PaymentSuccess />} />
          <Route path="/about" element={<AboutPage user={user} isLoggedIn={!!user} onLogin={() => handleOpenAuth('login')} onSignup={() => handleOpenAuth('register')} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/charity" element={<CharityPage user={user} isLoggedIn={!!user} onLogin={() => handleOpenAuth('login')} onSignup={() => handleOpenAuth('register')} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/auth/action" element={<AuthActionHandler user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />

          <Route path="/browse" element={
            <BrowsePools user={user} pools={pools} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
          } />

          <Route path="/features" element={<FeaturesPage user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/how-it-works" element={<HowItWorksPage user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/privacy" element={<PrivacyPage user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/terms" element={<TermsPage user={user} isManager={false} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/support" element={<Navigate to="/how-it-works?view=faq" replace />} />
          <Route path="/contact" element={
            <ContactPage
              user={user}
              onLogin={handleOpenAuth}
              onLogout={handleLogout}
              onCreatePool={handleCreatePoolClick}
            />
          } />
          <Route path="/profile" element={
            user ? (
              <>
                <Header user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <UserProfile user={user} onUpdate={(u) => setUser(u)} />
                <Footer />
              </>
            ) : <Navigate to="/" replace />
          } />
          <Route path="/scoreboard" element={<Scoreboard onCreateSquaresPool={handleSquaresPoolCreate} user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />} />
          <Route path="/odds/super-bowl-squares" element={
            <>
              <Header user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
              <SuperBowlOddsArticle />
              <Footer />
            </>
          } />
          <Route path="/articles/bracket-pool-guide" element={<Navigate to="/how-it-works?sport=brackets&view=strategy" replace />} />

          {/* User Dashboard */}
          <Route path="/participant" element={
            user ? (
              <ParticipantDashboard user={user} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
            ) : (
              <Navigate to="/" replace />
            )
          } />

          {/* Dev-only design preview (mock data, no auth) — see /dev/dashboards */}
          <Route path="/dev/dashboards" element={<DevDashboardPreview />} />
          {/* TEMPORARY marketing demo profile (dummy data) — delete with DevProfileDemo.tsx */}
          <Route path="/dev/profile-demo" element={<DevProfileDemo />} />

          {/* Player Profile (public projection).
              Header/Footer are supplied HERE, as they are for every other page —
              PlayerProfile renders no chrome of its own, so without this wrapper
              the public profile was the only route on the site with no nav and
              no footer. Header takes `user: User | null`, so this works for the
              logged-out viewer a shared profile link is aimed at. */}
          <Route path="/profile/:uid" element={
            <>
              <Header user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
              <PlayerProfile />
              <Footer />
            </>
          } />

          {/* Pool View */}
          <Route path="/pool/:id" element={
            <PoolRoute
              user={user}
              pools={pools}
              isLoading={false}
              onOpenAuth={handleOpenAuth}
              onLogout={handleLogout}
              onCreatePool={handleCreatePoolClick}
            />
          } />

          {/* Admin Views */}
          <Route path="/admin/:id" element={
            <AdminRoute
              user={user}
              pools={pools}
              isSuperAdmin={isAdmin}
              onOpenAuth={handleOpenAuth}
              onLogout={handleLogout}
              onCreatePool={handleCreatePoolClick}
              updatePool={(id, updates) => dbService.updatePool(id, updates)}
            />
          } />

          <Route path="/super-admin" element={
            isAdmin ? (
              <div className="min-h-screen bg-page text-[color:var(--text)] font-body selection:bg-gold-500 selection:text-navy-900 flex flex-col">
                <Header user={user} onOpenAuth={handleOpenAuth} onLogout={handleLogout} onCreatePool={handleCreatePoolClick} />
                <SuperAdmin />
                <Footer />
              </div>
            ) : <Navigate to="/" />
          } />

          {/* Tournament Simulator — SUPER_ADMIN only (writes require it post rules
              hardening; the page is a testing tool launched from the Test Suite tab). */}
          <Route path="/tournament-sim" element={
            isAdmin ? <TournamentSimulator user={user} /> : <Navigate to="/" />
          } />

          {/* Creation Wizards — gated by POOL_CREATION_ENABLED (super admins bypass) */}
          <Route path="/create-pool" element={
            user && canAccessPoolCreation(user) ? (
              <CreatePoolSelection
                user={user}
                isManager={false}
                onSelectSquares={handleSquaresPoolCreate}
                onSelectBracket={() => navigate('/create/bracket')}
                onSelectPlayoff={() => navigate('/create/playoff')}
                onSelectProps={() => navigate('/create/props')}
                onOpenAuth={handleOpenAuth}
                onLogout={handleLogout}
                onCreatePool={handleCreatePoolClick}
              />
            ) : <Navigate to="/" replace />
          } />
          <Route path="/join/:poolId" element={
            <JoinPool
              user={user}
              onOpenAuth={handleOpenAuth}
              onLogout={handleLogout}
              onCreatePool={handleCreatePoolClick}
            />
          } />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => {
          // Closed WITHOUT authenticating: drop any create intent, or it fires
          // on a LATER unrelated sign-in from the header (G2, codex r2 [P2]).
          // The ref is what separates "cancelled" from "succeeded, and the
          // modal is closing because of it" — on success the intent must
          // survive until `user` actually lands (codex r4 [P1]).
          if (!authSucceededRef.current) clearPostAuthIntent();
          setShowAuthModal(false);
        }}
        initialMode={authMode}
        onAuthenticated={(result) => {
          const path = window.location.pathname;
          authSucceededRef.current = true;
          if (result?.isNewUser) {
            toast.success('Account created! Check your email for a verification link.');
          } else {
            toast.success('Welcome back!');
          }
          // ⚠️ Do NOT navigate to the intent here (codex r4 [P1]). Firebase's
          // auth observer has not necessarily finished `syncUserToFirestore`
          // yet, so `user` can still be null at this instant — and
          // `/create-pool` is guarded on `user &&`, so navigating now would
          // bounce the freshly-signed-in visitor to `/` and burn the intent
          // doing it. The effect above waits for `user` to actually land.
          if (hasPostAuthIntent()) return;
          if (result?.isNewUser) {
            // Join/pool pages handle their own post-auth continuation (auto-join) —
            // don't yank a fresh signup away from the pool they came to join
            if (!path.startsWith('/join') && !path.startsWith('/pool')) {
              navigate('/participant');
            }
          }
        }}
      />
    </HelpProvider>
  );
};

export default App;