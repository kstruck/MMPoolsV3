import React, { useState, useEffect, useCallback, useRef } from 'react';
import { nflWeekLabel } from '../utils/nflWeekLabel';
import { poolSeasonType } from '../utils/nflPending';
import { survivorRebuyJoinCopy } from '../utils/survivorRules';
import { useParams, useNavigate } from 'react-router';
import { Trophy, ShieldAlert, Coins, Users, ArrowRight, LogIn, UserPlus, Mail, Phone, Check } from 'lucide-react';
import { dbService } from '../services/dbService';
import { logger } from '../utils/logger';
import { useToast } from './ui/Toast';
import { getUserMessage } from '../utils/errorMessages';
import { Header } from './Header';
import { Footer } from './Footer';
import type { User, Pool } from '../types';
import { effectiveMaxEntriesPerUser } from '@shared/multiEntry';
import { nflLockMode } from '@shared/nflLockMode';
import { PayoutsPanel } from './PayoutsPanel';
import { Button } from './ui';
import { joinsOnJoinPage } from '../utils/joinTarget';

interface JoinPoolProps {
  user: User | null;
  /** Opens the auth modal. `mode` preselects the sign-in vs create-account face
      — App's `handleOpenAuth` has taken this since the Auth modal gained
      `defaultIsRegistering`; this prop type was just never widened to say so. */
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onLogout: () => void;
  onCreatePool: () => void;
}

export const JoinPool: React.FC<JoinPoolProps> = ({ user, onOpenAuth, onLogout, onCreatePool }) => {
  const { poolId } = useParams<{ poolId: string }>();
  const navigate = useNavigate();

  const [pool, setPool] = useState<Pool | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const toast = useToast();
  const autoJoinFiredRef = useRef(false);
  const castPool = pool as any;
  // Absent ⇒ 1 (`effectiveMaxEntriesPerUser`), which is every pool created
  // before multi-entry — so nothing below renders on an existing invite.
  const maxEntriesPerUser = effectiveMaxEntriesPerUser(castPool?.settings);

  const pendingJoinKey = `pendingJoin:${poolId}`;

  // Subscribe to pool configurations
  useEffect(() => {
    if (!poolId) return;
    setIsLoading(true);

    const unsub = dbService.subscribeToPool(poolId, (updatedPool) => {
      setPool(updatedPool);
      setIsLoading(false);
    }, (err) => {
      logger.error('Failed to subscribe to join pool:', err);
      setIsLoading(false);
    });

    return () => unsub();
  }, [poolId]);

  /** Signed-out path: remember the join intent, then open auth on the face the
      visitor asked for. A brand-new invitee should land on Create Account, not
      on a sign-in form for an account they do not have. */
  const handleAuthThenJoin = useCallback((mode: 'login' | 'register') => {
    try { sessionStorage.setItem(pendingJoinKey, '1'); } catch { /* storage unavailable */ }
    onOpenAuth(mode);
  }, [onOpenAuth, pendingJoinKey]);

  // This page enrolls a visitor in an NFL season pool only. A Squares, Bracket,
  // Props or Playoff pool is entered on its own page, so for those the button
  // opens that page. Before this, the button sent every pool to the NFL join
  // (codex round 2 on the UX review branch, 2026-12-22; Kevin: fix it for all).
  const opensPoolPage = !!pool && !joinsOnJoinPage(pool);

  const handleJoin = useCallback(async () => {
    if (opensPoolPage && poolId) {
      navigate(`/pool/${poolId}`);
      return;
    }
    if (!user) {
      handleAuthThenJoin('login');
      return;
    }
    if (!poolId) return;

    setIsJoining(true);
    try {
      // Execute transaction via our secure backend
      await dbService.joinNFLPool(poolId);
      logger.log(`Successfully joined pool ${poolId}`);
      toast.success(`You're in! Welcome to ${pool?.name ?? 'the pool'}.`);
      navigate(`/pool/${poolId}`);
    } catch (err: any) {
      logger.error('Failed to join pool:', err);
      toast.error(getUserMessage(err, 'Failed to join the pool. Please try again or contact the commissioner.'));
    } finally {
      setIsJoining(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, poolId, pool?.name, navigate, onOpenAuth, opensPoolPage]);

  const isAlreadyMember = user && pool?.participantIds?.includes(user.id);

  // Invite-link intent survives the auth modal: once the user is signed in,
  // finish the join they already asked for instead of making them click again
  useEffect(() => {
    if (!user || !pool || isAlreadyMember || autoJoinFiredRef.current) return;
    let pending = false;
    try { pending = sessionStorage.getItem(pendingJoinKey) === '1'; } catch { /* storage unavailable */ }
    if (!pending) return;
    autoJoinFiredRef.current = true;
    try { sessionStorage.removeItem(pendingJoinKey); } catch { /* storage unavailable */ }
    void handleJoin();
  }, [user, pool, isAlreadyMember, pendingJoinKey, handleJoin]);

  return (
    <div className="min-h-screen bg-page text-[color:var(--text)] font-body flex flex-col">
      <Header
        user={user}
        onOpenAuth={onOpenAuth}
        onLogout={onLogout}
        onCreatePool={onCreatePool}
      />

      <main className="flex-grow flex items-center justify-center py-16 px-4">
        {isLoading ? (
          <div className="text-center py-12">
            <div className="animate-spin text-gold-500 w-12 h-12 border-4 border-t-transparent rounded-full mx-auto mb-4"></div>
            <p className="text-muted font-display font-bold uppercase tracking-[0.05em]">Retrieving pool invitation details...</p>
          </div>
        ) : castPool?.status === 'CANCELED' ? (
          <div className="max-w-md w-full bg-surface border border-line rounded-3xl p-8 text-center shadow-2xl">
            <ShieldAlert className="text-amber-500 w-16 h-16 mx-auto mb-4" />
            <h2 className="text-2xl font-black text-[color:var(--text)] mb-2">Pool Canceled</h2>
            <p className="text-muted text-sm mb-6">
              This pool was canceled by the commissioner and is no longer accepting members.
              {castPool.cancelReason ? ` Reason: ${castPool.cancelReason}` : ''} Contact {castPool?.managerName || 'the host'} with any questions about dues already paid.
            </p>
            <button
              onClick={() => navigate('/')}
              className="w-full bg-cream hover:bg-cream text-[color:var(--text)] font-bold py-3 rounded-xl transition-ui"
            >
              Back to Home
            </button>
          </div>
        ) : !pool ? (
          <div className="max-w-md w-full bg-card border border-line rounded-3xl p-8 text-center shadow-panel">
            <ShieldAlert className="text-brandred-600 w-16 h-16 mx-auto mb-4" />
            <h2 className="font-poster font-extrabold uppercase text-[28px] leading-none text-[color:var(--text)] mb-2">Invitation Expired</h2>
            <p className="text-muted text-sm mb-6 font-body">
              This pool invitation link is invalid, expired, or has been deleted by the host. Please contact the commissioner.
            </p>
            <Button
              variant="secondary"
              onClick={() => navigate('/')}
              className="w-full"
            >
              Back to Home
            </Button>
          </div>
        ) : (
          <div className="max-w-xl w-full bg-card border border-line rounded-3xl p-6 md:p-10 shadow-panel">
            <div className="text-center mb-8">
              <span className="bg-gold-500/10 border border-gold-500/30 text-gold-700 dark:text-gold-400 text-xs font-display font-bold px-3 py-1 rounded-full uppercase tracking-[0.08em] inline-block mb-3">
                Pool Invitation
              </span>
              <h2 className="font-poster font-extrabold uppercase text-4xl leading-[0.9] text-[color:var(--text)] mb-2">
                {pool.name}
              </h2>
              <p className="text-muted text-sm flex items-center justify-center gap-1.5 flex-wrap font-body">
                <span>Hosted by <span className="text-[color:var(--text)] font-bold">{pool.managerName || 'Pool Host'}</span></span>
                {castPool.contactMethod !== 'none' && (
                  <span className="flex items-center gap-1.5 ml-1 inline-flex">
                    {(castPool.contactMethod === 'email' || castPool.contactMethod === 'both' || !castPool.contactMethod) && pool.contactEmail && (
                      <a
                        href={`mailto:${pool.contactEmail}`}
                        className="p-1 bg-navy-600/10 hover:bg-navy-600/20 text-navy-700 dark:text-[#c9c4b5] border border-navy-600/20 rounded-md transition-ui fine:hover:scale-105 flex items-center justify-center cursor-pointer"
                        title={`Email Host: ${pool.contactEmail}`}
                      >
                        <Mail size={12} />
                      </a>
                    )}
                    {(castPool.contactMethod === 'phone' || castPool.contactMethod === 'both') && castPool.contactPhone && (
                      <a
                        href={`tel:${castPool.contactPhone}`}
                        className="p-1 bg-gold-500/10 hover:bg-gold-500/20 text-gold-700 dark:text-gold-400 border border-gold-500/30 rounded-md transition-ui fine:hover:scale-105 flex items-center justify-center cursor-pointer"
                        title={`Call/SMS Host: ${castPool.contactPhone}`}
                      >
                        <Phone size={12} />
                      </a>
                    )}
                  </span>
                )}
              </p>
            </div>

            {/* Quick Stats overview */}
            <div className="grid grid-cols-3 gap-4 mb-8 bg-surface p-4 border border-line rounded-2xl text-center">
              <div>
                <Coins className="text-gold-600 dark:text-gold-400 w-6 h-6 mx-auto mb-1" />
                <span className="text-[10px] text-muted font-display font-bold uppercase tracking-[0.08em] block">Entry Fee</span>
                <span className="text-[color:var(--text)] font-display font-bold text-lg num">${castPool?.settings?.entryFee ?? 0}</span>
              </div>
              <div>
                <Users className="text-navy-700 dark:text-[#c9c4b5] w-6 h-6 mx-auto mb-1" />
                <span className="text-[10px] text-muted font-display font-bold uppercase tracking-[0.08em] block">Members</span>
                <span className="text-[color:var(--text)] font-display font-bold text-lg num">{pool.participantIds?.length ?? 0}</span>
              </div>
              <div>
                <Trophy className="text-gold-600 dark:text-gold-400 w-6 h-6 mx-auto mb-1" />
                <span className="text-[10px] text-muted font-display font-bold uppercase tracking-[0.08em] block">Pool Format</span>
                <span className="text-[color:var(--text)] font-display font-bold uppercase text-sm block mt-1 truncate">
                  {pool.type === 'NFL_PICKEM' ? 'Pick\'em' :
                   pool.type === 'NFL_SURVIVOR' ? 'Survivor' :
                   pool.type === 'NFL_MARGIN' ? 'Margin' : 'Squares'}
                </span>
                {/* Kevin, 2026-08-25: "On the invite that is sent I want to add
                    the fact that it is a multi-entry pool." Absent on a
                    single-entry pool, so every invite sent before today looks
                    exactly as it did. */}
                {maxEntriesPerUser > 1 && (
                  <span className="mt-1 inline-block px-2 py-0.5 rounded-full border border-gold-500/40 bg-gold-500/10 text-gold-700 dark:text-gold-400 font-display font-bold uppercase text-[9px] tracking-[0.08em]">
                    Multi-Entry
                  </span>
                )}
              </div>
            </div>

            {/* Prize summary — what winning actually pays, before you commit */}
            {((castPool?.settings?.entryFee ?? 0) > 0 ||
              (castPool?.settings?.payouts?.places?.length ?? 0) > 0 ||
              (pool.type === 'SQUARES' && (castPool?.costPerSquare ?? 0) > 0)) && (
              <div className="mb-8 bg-surface p-4 border border-line rounded-2xl">
                <h4 className="text-xs font-display font-bold text-muted uppercase tracking-[0.16em] mb-3">Prizes</h4>
                <PayoutsPanel pool={pool} compact />
              </div>
            )}

            {/* Rules preview list */}
            <div className="space-y-4 mb-8 border-b border-line pb-8">
              <h4 className="text-xs font-display font-bold text-muted uppercase tracking-[0.16em] mb-2">Pool Rules Configuration</h4>

              {/*
                ONE line, ABOVE the per-type lists, so it shows on Pick'em,
                Survivor and Margin without being written three times and
                drifting apart.

                🛑 IT NAMES THE MONEY, and that is the point rather than a
                flourish. Kevin hit the confusion himself on the payments page
                the same day: two entries, a $25 entry fee, and $50 owed reads
                as a bug unless somebody said up front that the fee is PER
                ENTRY. This is the last screen before a member commits.
              */}
              {maxEntriesPerUser > 1 && (
                <ul className="text-sm text-[color:var(--text)] space-y-2.5 font-body mb-2.5">
                  <li className="flex items-start gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 mt-0.5 shrink-0" />
                    <span>
                      <strong className="text-[color:var(--text)] font-bold">Multiple entries allowed</strong>
                      {` — up to ${maxEntriesPerUser} per player, each with its own picks and its own place in the standings`}
                      {(castPool?.settings?.entryFee ?? 0) > 0
                        ? `. The $${castPool?.settings?.entryFee} entry fee is charged PER ENTRY, so two entries cost $${(castPool?.settings?.entryFee ?? 0) * 2}.`
                        : '.'}
                    </span>
                  </li>
                </ul>
              )}

              {pool.type === 'NFL_PICKEM' && (() => {
                const s = castPool?.settings || {};
                const isConfidence = !!s.confidenceMode;
                // The ONE lock rule (`shared/nflLockMode.ts`), never `s.lockMode`
                // read raw: a legacy confidence pool stores PER_GAME while it
                // plays weekly, and this preview was the seventh copy of the old
                // "confidence forces weekly" clause (PLAN-CONFIDENCE-PER-GAME-LOCK).
                const lockMode = nflLockMode(pool.type, s);
                // `s.pointsPerPick` and `s.primetimeBonus` USED TO BE READ HERE
                // and are not any more. Neither has ever been read by anything
                // that scores — `scorePickemEntry` awards exactly 1 point per
                // correct pick on a non-confidence pool — so this preview was
                // making a promise about what a pick is worth, to somebody
                // deciding whether to pay an entry fee, that the pool did not
                // keep. Kevin's ruling 2026-08-22; see
                // PLAN-DELETE-INERT-PICKEM-SCORING.md.
                return (
                  <ul className="text-sm text-[color:var(--text)] space-y-2.5 font-body">
                    <li className="flex items-start gap-2">
                      <Check size={14} className="text-gold-600 dark:text-gold-400 mt-0.5 shrink-0" />
                      {isConfidence
                        ? 'Confidence ranking mode — rank each game 1 to N, higher rank earns more points on a correct pick'
                        : 'Straight winner predictions — pick the outright winner of each game'}
                    </li>
                    <li className="flex items-start gap-2">
                      <Check size={14} className="text-gold-600 dark:text-gold-400 mt-0.5 shrink-0" />
                      {isConfidence
                        ? 'Confidence points scale from 1 to N (number of games in week) — most confident game gets the highest rank'
                        : 'Base scoring: 1 point per correct pick'}
                    </li>
                    <li className="flex items-start gap-2">
                      <Check size={14} className="text-gold-600 dark:text-gold-400 mt-0.5 shrink-0" />
                      Lock Mode:{' '}
                      <strong className="text-[color:var(--text)] font-bold ml-1">
                        {lockMode === 'PER_GAME'
                          ? (isConfidence
                              ? 'Per-Game (each pick and its weight lock at that game’s kickoff)'
                              : 'Per-Game (each game locks at kickoff)')
                          : 'Weekly (all picks lock at first kickoff)'}
                      </strong>
                    </li>
                  </ul>
                );
              })()}

              {pool.type === 'NFL_SURVIVOR' && (
                <ul className="text-sm text-[color:var(--text)] space-y-2.5 font-body">
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 shrink-0" /> Mulligans: <strong className="text-[color:var(--text)] font-bold">{castPool?.settings?.maxStrikes} strikes before elimination</strong>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 shrink-0" />
                    {survivorRebuyJoinCopy(castPool?.settings, (w) => nflWeekLabel(poolSeasonType(castPool), w))}
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 shrink-0" />
                    {castPool?.settings?.pickLosersMode
                      ? 'Pick-Loser Mode: Pick team to LOSE weekly'
                      : 'Pick-Winner Mode: Pick team to WIN weekly'}
                  </li>
                </ul>
              )}

              {pool.type === 'NFL_MARGIN' && (
                <ul className="text-sm text-[color:var(--text)] space-y-2.5 font-body">
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 shrink-0" /> Pick 1 team weekly (no reuse)
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 shrink-0" /> Weekly margin score differential counts for/against total
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className="text-gold-600 dark:text-gold-400 shrink-0" /> 5-step sorting tiebreaker cascade enforced at season-end
                  </li>
                </ul>
              )}
            </div>

            {/* Actions */}
            {isAlreadyMember ? (
              <Button
                variant="premium"
                size="lg"
                onClick={() => navigate(`/pool/${poolId}`)}
                className="w-full"
              >
                Enter Pool Dashboard <ArrowRight size={18} />
              </Button>
            ) : opensPoolPage ? (
              <div className="flex flex-col gap-2">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => navigate(`/pool/${poolId}`)}
                  className="w-full"
                >
                  Open the Pool <ArrowRight size={18} />
                </Button>
                <p className="text-muted text-xs font-body text-center">You make your entry on the pool page.</p>
              </div>
            ) : !user ? (
              // Two doors, new players first. This page IS the invite landing
              // for people who have never seen the site; a lone "Sign In" told
              // them they needed an account they don't have and gave no way to
              // make one. Both doors remember the join intent, so signing up OR
              // in completes the join automatically.
              <div className="flex flex-col gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => handleAuthThenJoin('register')}
                  className="w-full"
                >
                  <UserPlus size={18} /> New Here? Create Free Account &amp; Join
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => handleAuthThenJoin('login')}
                  className="w-full"
                >
                  <LogIn size={18} /> Have an Account? Sign In to Join
                </Button>
              </div>
            ) : (
              <Button
                variant="primary"
                size="lg"
                onClick={handleJoin}
                disabled={isJoining}
                className="w-full"
              >
                {isJoining ? 'Joining Pool...' : (
                  <>
                    Accept Invitation &amp; Join <ArrowRight size={18} />
                  </>
                )}
              </Button>
            )}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
};
