import { OverlayRoot } from './ui/OverlayRoot';
import { logger } from '../utils/logger';
import React, { useState, useEffect } from 'react';
import { dbService } from '../services/dbService';
import type { GameState,Scores, Square, User, PropCard, WaitlistEntry, PlayerDetails, Winner } from '../types';
import { isPlayerOwner, ROLLOVER, usesCurrentWinnerRules, type PayoutPool } from '@shared/squaresPayouts';
import { describeWinnerDrift, finalScoresOf, planWinnerWrites, type StoredWinner } from '@shared/squaresWinnerPlan';
import { formatPrize, payoutTotals } from '../utils/payouts';
import { retryWhile, isScoresNotSavedYet } from '../utils/retryWhile';
import type { ScheduleGame } from '../services/espnSchedule';
import { linkSquaresGame } from '../utils/linkSquaresGame';
import { now as serverNow } from '../utils/serverClock';

import Settings from 'lucide-react/dist/esm/icons/settings';
import Sparkles from 'lucide-react/dist/esm/icons/sparkles';
import Lock from 'lucide-react/dist/esm/icons/lock';
import Unlock from 'lucide-react/dist/esm/icons/unlock';
import Trash2 from 'lucide-react/dist/esm/icons/trash-2';
import ArrowLeft from 'lucide-react/dist/esm/icons/arrow-left';
import Share2 from 'lucide-react/dist/esm/icons/share-2';
import RefreshCw from 'lucide-react/dist/esm/icons/refresh-cw';
import Wifi from 'lucide-react/dist/esm/icons/wifi';
import CheckCircle from 'lucide-react/dist/esm/icons/check-circle';
import Save from 'lucide-react/dist/esm/icons/save';
import ArrowRight from 'lucide-react/dist/esm/icons/arrow-right';
import DollarSign from 'lucide-react/dist/esm/icons/dollar-sign';
import Mail from 'lucide-react/dist/esm/icons/mail';
import Users from 'lucide-react/dist/esm/icons/users';
import UserIcon from 'lucide-react/dist/esm/icons/user';
import Heart from 'lucide-react/dist/esm/icons/heart';
import Clock from 'lucide-react/dist/esm/icons/clock';
import Download from 'lucide-react/dist/esm/icons/download';
import TrendingUp from 'lucide-react/dist/esm/icons/trending-up';
import Hammer from 'lucide-react/dist/esm/icons/hammer';
import Dices from 'lucide-react/dist/esm/icons/dices';
import { HelpRoutePublisher } from '../help/publish';
import { useUrlTab } from './help/useUrlTab';
import { toEpochMillis } from '../utils/dashboardCharts';

/**
 * The squares manager tabs, as one list. `useUrlTab` needs it to reject a stale
 * `?tab=`, and `src/help/content/pool-pages.ts` names the same ids.
 */
const ADMIN_PANEL_TABS = [
  'settings', 'reminders', 'players', 'scoring', 'game',
  'payouts', 'communications', 'stats', 'props', 'grading',
] as const;

import { Badge, Button, StatTile, Switch } from './ui';
import { LockedTermsNotice } from './admin/LockedTermsNotice';



import { fetchGameScore } from '../services/scoreService';
import { AnnouncementManager } from './AnnouncementManager';
import { useToast } from './ui/Toast';

import { PropGradingDashboard } from './Props/PropGradingDashboard';
import { PoolStatistics } from './PoolStatistics';
import {

  WizardStepMatchup, WizardStepBasics, WizardStepRules, WizardStepPayouts,
  WizardStepSideHustle, WizardStepBrandingAdmin, WizardStepReminders, WizardStepFinish, WizardStepSummary
} from './admin';

interface AdminPanelProps {
  gameState: GameState;
  /** The pool write. The route's is async; a rejection means nothing was saved. */
  updateConfig: (updates: Partial<GameState>) => void | Promise<void>;
  updateScores: (scores: Partial<Scores>) => void;
  generateNumbers: () => Promise<void> | void;
  resetGame: () => void;
  onBack: () => void;
  onShare: () => void;
  checkSlugAvailable: (slug: string) => boolean;
  checkNameAvailable: (name: string) => boolean;
  currentUser: User | null;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  gameState,
  updateConfig,
  updateScores,
  generateNumbers,
  onBack,
  onShare,
  checkSlugAvailable,
  checkNameAvailable,
  currentUser
}) => {


  // Updated Tab Order and Default
  // T2 / K13: the tab moved into `?tab=` so help search results can link to it
  // and Back works. Same list the squares admin help pages name.
  const [activeTab, setActiveTab] = useUrlTab('tab', ADMIN_PANEL_TABS, 'settings');

  const toast = useToast();

  const [wizardStep, setWizardStep] = useState(1);
  const TOTAL_STEPS = 9;

  const [isFetchingScores, setIsFetchingScores] = useState(false);
  const [fetchStatus, setFetchStatus] = useState<{ type: 'success' | 'error' | 'neutral', msg: string } | null>(null);



  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Players Tab State
  const [expandedPlayer, setExpandedPlayer] = useState<string | null>(null);
  const [editingPlayer, setEditingPlayer] = useState<{ originalName: string, name: string, email: string, phone: string, notes: string } | null>(null);

  // Player PII (email/phone/notes) lives in the restricted squarePrivate
  // subcollection (audit H1), keyed by squareId. Owner/manager-only read.
  const [squarePrivate, setSquarePrivate] = useState<Record<number, PlayerDetails>>({});
  useEffect(() => {
    if (!gameState.id) return;
    const unsub = dbService.subscribeToSquarePrivate(gameState.id, setSquarePrivate);
    return () => unsub();
  }, [gameState.id]);
  // Waitlist names and emails, also private (PLAN-WAITLIST-PRIVACY).
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  useEffect(() => {
    if (!gameState.id) return;
    const unsub = dbService.subscribeToWaitlist(gameState.id, setWaitlist);
    return () => unsub();
  }, [gameState.id]);
  const removeFromWaitlist = async (entries: WaitlistEntry[]) => {
    try {
      await dbService.removeFromWaitlist(gameState.id, entries.map((e) => e.id));
    } catch (error) {
      logger.error('Waitlist removal failed', error);
      toast.error('The waitlist was not changed. Please try again.');
    }
  };
  // Contact info for a player = the private record of their first square.
  const contactFor = (squares: Square[]): PlayerDetails | undefined => {
    for (const s of squares) {
      if (squarePrivate[s.id]) return squarePrivate[s.id];
    }
    return undefined;
  };

  // Email Broadcast State removed (replaced by AnnouncementManager)


  // The theme list and `handleThemeSelect` that lived here are removed with the
  // "Pool Theme" picker (2026-12-11): the picker saved `themeId` and no page
  // ever drew it. See the note in `admin/WizardStepBrandingAdmin.tsx`.

  // Prop Player Management
  const [propCards, setPropCards] = useState<PropCard[]>([]);
  const [playerTab, setPlayerTab] = useState<'grid' | 'props'>('grid');

  useEffect(() => {
    if (activeTab === 'players' && gameState.id) {
      const unsub = dbService.subscribeToAllPropCards(gameState.id, (cards: PropCard[]) => {
        setPropCards(cards);
      });
      return () => unsub();
    }
  }, [activeTab, gameState.id]);


  const updatePlayerDetails = async (originalName: string, newDetails: { name: string, email: string, phone: string, notes: string }) => {
    // Name is public (square.owner); PII is written to squarePrivate. Both handled server-side.
    await dbService.updatePlayer(gameState.id, originalName, newDetails);
    setEditingPlayer(null);
    setExpandedPlayer(null); // Close expanded view to refresh
  };


  // Helper to safely update nested score state
  const handleScoreChange = (period: 'current' | 'q1' | 'half' | 'q3' | 'final', team: 'home' | 'away', value: string) => {
    const numVal = value === '' ? 0 : parseInt(value);
    if (isNaN(numVal)) return;

    const currentPeriodScore = gameState.scores[period] || { home: 0, away: 0 };
    updateScores({
      [period]: {
        ...currentPeriodScore,
        [team]: numVal
      }
    });
  };

  const togglePeriodActive = (period: 'current' | 'q1' | 'half' | 'q3' | 'final') => {
    if (gameState.scores[period]) {
      updateScores({ [period]: null });
    } else {
      updateScores({ [period]: { home: 0, away: 0 } });
    }
  };

  const [lockBusy, setLockBusy] = useState(false);
  // Does this grid lock itself? Only when the kickoff lock is on and has a time.
  const gridLocksItself = gameState.reminders?.lock?.enabled === true && !!gameState.reminders?.lock?.lockAt;

  const toggleLock = async () => {
    if (lockBusy) return;
    setLockBusy(true);
    try {
      if (!gameState.isLocked) {
        // ASK FIRST. Locking stops sales and publishes the numbers to every
        // player; it was one un-confirmed click, on a button that sat directly
        // above another one ("Generate Numbers") that did exactly the same
        // thing under a name that did not say so.
        const open = gameState.squares.filter((s) => !s.owner).length;
        const ok = await toast.confirm({
          title: 'Lock the grid now?',
          message: (open > 0
            ? `${open} ${open === 1 ? 'square is' : 'squares are'} still open and will not be sold. `
            : 'Every square is sold. ')
            + (gameState.axisNumbers ? 'The numbers already drawn are kept.' : 'Locking draws the numbers and shows them to every player.')
            + (gridLocksItself ? ' This grid would lock itself just before kickoff anyway.' : ''),
          confirmLabel: 'Lock grid',
        });
        if (!ok) return;
        // Locking always goes through the server. It draws the numbers if the
        // grid has none and KEEPS them if it has — numbers are drawn once.
        await generateNumbers();
      } else {
        const ok = await toast.confirm({
          title: 'Reopen the grid?',
          message: gameState.axisNumbers
            ? 'Reopening the grid for sales DISCARDS the numbers that were drawn — nobody should be able to pick a square knowing its numbers. New numbers are drawn when you lock again. The grid cannot be reopened once the game has started.'
            : 'Players will be able to claim squares again. The grid cannot be reopened once the game has started.',
          confirmLabel: 'Reopen grid',
          danger: true,
        });
        if (!ok) return;
        await dbService.unlockSquaresPool(gameState.id);
      }
    } catch (e) {
      logger.error(e);
      toast.error(e instanceof Error && e.message ? e.message : 'That did not work. Please try again.');
    } finally {
      setLockBusy(false);
    }
  };

  // The recorded winners (pools/{id}/winners) — what a commissioner pays from.
  const [winnerRecords, setWinnerRecords] = useState<Winner[]>([]);
  useEffect(() => {
    if (!gameState.id) return;
    return dbService.subscribeToWinners(gameState.id, setWinnerRecords, () => setWinnerRecords([]));
  }, [gameState.id]);

  // RECORDING WINNERS IS AN EXPLICIT ACT. Scores typed in by hand are written
  // by this page on every keystroke, and creating a winner record emails the
  // whole pool. An earlier version of this page recorded winners a second and a
  // half after any score change — so a pause mid-typing announced a winner for
  // a half-entered score, and the correction was never announced (qodo, PR
  // #759). A pool linked to a game needs none of this: the score sync records
  // its winners. This is for scores entered by hand.
  const currentRules = usesCurrentWinnerRules(gameState);
  const isEveryScorePays = !!gameState.ruleVariations?.scoreChangePayout;
  // The quarter scores as the SERVER reads them — one reader, so what this page
  // compares, sends and is told all agree.
  const finalPeriodScores = React.useMemo(() => finalScoresOf(gameState.scores), [gameState.scores]);
  // HOW THE RECORDS DIFFER FROM THE SCORES — by running the server's own
  // planner on what this page can see. It lists what is missing, what would
  // change, AND what would be removed. The check this replaces only looked for
  // missing records, so a quarter switched off after its winner was recorded
  // left that winner on the books with this page saying everything matched
  // (qodo, PR #759).
  const drift = React.useMemo(() => {
    if (!currentRules || !gameState.axisNumbers) return [];
    const stored: StoredWinner[] = winnerRecords
      .filter((w) => !!w.id)
      .map((w) => ({ id: w.id as string, data: w as unknown as Record<string, unknown> }));
    const gameFinal = gameState.scores?.gameStatus === 'post' || !!gameState.scores?.final;
    return describeWinnerDrift(
      planWinnerWrites(gameState as unknown as PayoutPool, finalPeriodScores, stored, { gameFinal }),
      stored,
    );
  }, [currentRules, gameState, finalPeriodScores, winnerRecords]);
  /** The winner record whose paid state is being saved — one at a time. */
  const [payingId, setPayingId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [eventsNotRecorded, setEventsNotRecorded] = useState(false);
  const handleRecordWinners = async () => {
    if (isRecording) return;
    setIsRecording(true);
    try {
      // The scores on THIS page go with the request. A score is saved by one
      // request and recorded by this one; if this one got there first the
      // server would record the winner for the score before the edit. It
      // refuses instead.
      //
      // That refusal is waited out here, briefly, rather than handed to the
      // commissioner as an error for typing a score and pressing the button.
      // Each try sends the SAME scores, so it can only succeed once what is
      // stored is what this page shows. Anything else — a pause, a pool that
      // is not theirs — is reported at once.
      const result = await retryWhile(
        () => dbService.recomputeSquaresWinners(gameState.id, {
          q1: finalPeriodScores.q1 ?? null,
          half: finalPeriodScores.half ?? null,
          q3: finalPeriodScores.q3 ?? null,
          final: finalPeriodScores.final ?? null,
        }),
        isScoresNotSavedYet,
        { tries: 6, delayMs: 700 },
      );
      setEventsNotRecorded(!!result.eventsNotRecorded);
      toast.success(result.changed > 0 ? 'Winners recorded.' : 'Winner records were already up to date.');
    } catch (e) {
      logger.error(e);
      toast.error(e instanceof Error && e.message ? e.message : 'Could not record the winners. Please try again.');
    } finally {
      setIsRecording(false);
    }
  };

  const handleSave = () => {
    setSaveMessage('Settings Saved Successfully!');
    setTimeout(() => {
      setSaveMessage(null);
      window.location.href = `/pool/${gameState.id}`;
    }, 1500);
  };

  const handleExportUsers = () => {
    const uniqueUsers = new Map<string, { name: string; email: string; phone: string }>();

    gameState.squares.forEach(square => {
      if (!square.owner) return;

      // Use email as key if available, otherwise name
      const priv = squarePrivate[square.id];
      const email = priv?.email || '';
      const name = square.owner;
      const key = email || name;

      if (!uniqueUsers.has(key)) {
        uniqueUsers.set(key, {
          name,
          email,
          phone: priv?.phone || ''
        });
      }
    });

    // CSV Header
    let csvContent = "Email Address,First Name,Phone Number\n";

    // CSV Rows
    uniqueUsers.forEach(user => {
      // Escape commas in fields
      const safeName = user.name.replace(/,/g, '');
      const safeEmail = user.email.replace(/,/g, '');
      const safePhone = user.phone.replace(/,/g, '');

      // Only include if we have at least a name
      if (safeName) {
        csvContent += `${safeEmail},${safeName},${safePhone} \n`;
      }
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", `${gameState.urlSlug || 'pool'} _participants.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  // handleSendBroadcast removed


  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Security: Validate file type to prevent SVG/JS injection via logo upload
    const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error('Invalid file type. Please upload a JPEG, PNG, WebP, or GIF image.');
      e.target.value = ''; // Reset the input so the same file can't be resubmitted
      return;
    }

    if (file.size > 2 * 1024 * 1024) { // 2MB Limit
      toast.error("Logo file is too large! Max size is 2MB.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = reader.result as string;
      updateConfig({ branding: { ...gameState.branding, logoUrl: base64 } });
    };
    reader.readAsDataURL(file);
  };

  /**
   * Link this pool to a game picked from the schedule.
   *
   * The SERVER writes it (`linkSquaresPoolGame`, PLAN-SQUARES-SERVER-FIELDS),
   * from the score feed, through the same `squaresGameLink` the create wizard's
   * link uses: the game, its kickoff, the teams and badges, and THE GRID
   * LOCKING ITSELF AT KICKOFF.
   * The version this replaces renamed the pool to "Away @ Home" whatever it was
   * called, set the lock to fifteen minutes before kickoff, and on a pool with
   * no reminder settings switched on payment-reminder emails to every player.
   * The pool keeps its name unless it never had one.
   */
  const linkGame = async (game: ScheduleGame): Promise<boolean> => {
    // The write is awaited, and "Linked" is said only after it lands
    // (`linkSquaresGame`). It used to be said on the next line whatever
    // happened to the write.
    const outcome = await linkSquaresGame({
      game,
      pool: gameState,
      nameIsFree: checkNameAvailable,
      link: (gameId, league) => dbService.linkSquaresPoolGame(gameState.id, gameId, league),
      saveName: (name) => updateConfig({ name }),
      nowMs: serverNow,
    });
    if (outcome.status === 'linked') {
      toast.success(`Linked to ${game.awayTeam} at ${game.homeTeam}. The grid locks itself just before kickoff.`);
      return true;
    }
    toast.error(
      outcome.status === 'started' ? 'That game has already kicked off, so it cannot be linked. Nothing has changed.'
        : outcome.status === 'not-a-game' ? 'That game could not be linked. Pick it from the schedule again.'
          : outcome.message ? `The game was NOT linked: ${outcome.message}`
            : 'The game was NOT linked, and nothing has changed. Try again in a moment.',
    );
    return false;
  };

  const handleFetchLiveScores = async () => {
    setIsFetchingScores(true);
    setFetchStatus({ type: 'neutral', msg: 'Connecting...' });
    const result = await fetchGameScore(gameState);

    if (result) {
      updateScores(result.scores);
      setFetchStatus({ type: 'success', msg: `Updated: ${result.status}` });
    } else {
      setFetchStatus({ type: 'error', msg: 'Game not found.' });
    }
    setIsFetchingScores(false);
  };

  const [isFixing, setIsFixing] = useState(false);
  const handleFixSync = async () => {
    const ok = await toast.confirm({ title: 'Reset & Re-Sync Scores?', message: currentUser?.role === 'SUPER_ADMIN' ? 'This will reset the score events and force a full re-sync from ESPN. Use this ONLY if scores are stuck or missing.' : 'This re-checks every winner against the scores on this pool and corrects the winner records if they are out of step.', confirmLabel: 'Re-Sync', danger: true });
    if (!ok) return;
    setIsFixing(true);
    setFetchStatus({ type: 'neutral', msg: 'Repairing...' });
    try {
      // The full reset-and-replay is a SUPER_ADMIN repair. A commissioner gets
      // the part of it that is theirs to run: re-check the winner records
      // against the scores on the pool. (This button used to fail for every
      // commissioner with "Repair Error".)
      const result = currentUser?.role === 'SUPER_ADMIN'
        ? await dbService.fixPoolScores(gameState.id)
        : await dbService.recomputeSquaresWinners(gameState.id);
      if (result.success) {
        setFetchStatus({ type: 'success', msg: 'Repair Complete' });
        // Optional: reload to see changes
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setFetchStatus({ type: 'error', msg: 'Repair Failed' });
      }
    } catch (e) {
      logger.error(e);
      setFetchStatus({ type: 'error', msg: 'Repair Error' });
    }
    setIsFixing(false);
  };

  // What firestore.rules no longer lets this page write (PLAN-SQUARES-SERVER-FIELDS).
  // Shown read-only, with the reason, instead of failing on save.
  //   - once the grid is locked: the prize terms (the payouts step, the price
  //     and the number sets) and changing the game;
  //   - once locked on a linked game without Manual Score Override: the scores,
  //     which then come from the feed on the server.
  const gridLocked = gameState.isLocked === true;
  const feedScoresOnly = gridLocked && !!gameState.gameId && !gameState.manualScoreOverride;

  const totalPayout = (gameState.payouts.q1 || 0) + (gameState.payouts.half || 0) + (gameState.payouts.q3 || 0) + (gameState.payouts.final || 0);

  // Player Management Logic
  interface PlayerSummary {
    name: string;
    squares: Square[];
    totalPaid: number;
    totalOwed: number;
    contact?: { email?: string; phone?: string; notes?: string };
  }

  const getPlayers = (): PlayerSummary[] => {
    const players: Record<string, Square[]> = {};
    gameState.squares.forEach(sq => {
      if (sq.owner) {
        if (!players[sq.owner]) players[sq.owner] = [];
        players[sq.owner].push(sq);
      }
    });
    return Object.entries(players).map(([name, squares]) => ({
      name,
      squares,
      totalPaid: squares.filter(s => s.isPaid).length * gameState.costPerSquare,
      totalOwed: squares.filter(s => !s.isPaid).length * gameState.costPerSquare,
      contact: contactFor(squares)
    }));
  };

  interface PropPlayerSummary {
    uid: string;
    name: string;
    cards: PropCard[];
    totalPaid: number;
    totalOwed: number;
    email?: string;
  }

  const getPropPlayers = (): PropPlayerSummary[] => {
    // Group cards by user
    const players: Record<string, PropCard[]> = {};
    propCards.forEach(card => {
      const uId = card.userId || 'unknown';
      if (!players[uId]) players[uId] = [];
      players[uId].push(card);
    });

    return Object.entries(players).map(([uid, cards]) => ({
      uid,
      name: cards[0].userName || 'Unknown User',
      cards,
      totalPaid: cards.filter(c => c.isPaid).length * (gameState.props?.cost || 0),
      totalOwed: cards.filter(c => !c.isPaid).length * (gameState.props?.cost || 0),
      email: cards[0].userEmail
    }));
  };

  const updatePropPlayerDetails = async (uid: string, details: { name: string, email: string, phone: string, notes: string }) => {
    const userCards = propCards.filter(c => c.userId === uid && c.id);
    // The name only. A card stores no email, phone or notes.
    const updates: Partial<PropCard> = { userName: details.name };
    await Promise.all(userCards.map(c => dbService.updatePropCard(gameState.id, c.id!, updates)));
    setEditingPlayer(null);
  };

  // Every button that takes something away from a player asks first. On
  // 2026-12-25 one stray tap on a phone released ten squares minutes before
  // kickoff, and nothing in the app can put them back.
  const [paymentBusy, setPaymentBusy] = useState(false);
  const confirmRemoval = async (title: string, message: string, confirmLabel: string, remove: () => Promise<unknown>) => {
    const ok = await toast.confirm({ title, message: `${message} This cannot be undone.`, confirmLabel, cancelLabel: 'Keep', danger: true });
    if (!ok) return;
    try {
      await remove();
    } catch {
      toast.error('That did not finish. Check the player list, then try again.');
    }
  };

  // The paid buttons stay off until the save returns. A slow save looks like a
  // missed tap, and the second tap would undo the first.
  const savePayment = async (save: () => Promise<unknown>) => {
    if (paymentBusy) return;
    setPaymentBusy(true);
    try {
      await save();
    } catch {
      toast.error('The payment change was not saved. Try again.');
    } finally {
      setPaymentBusy(false);
    }
  };
  const markPaid = (squareIds: number[], isPaid: boolean) => savePayment(() => dbService.markSquarePaid(gameState.id, squareIds, isPaid));

  const removePropPlayer = (player: PropPlayerSummary) => {
    const cards = player.cards.filter(c => c.id);
    return confirmRemoval(`Remove ${player.name}?`, `This deletes all ${cards.length} of their cards.`, 'Delete all cards',
      () => Promise.all(cards.map(c => dbService.deletePropCard(gameState.id, c.id!))));
  };




  // Release + PII deletion handled server-side (squarePrivate is Cloud-Functions-only).
  const releasePlayer = (player: PlayerSummary) =>
    confirmRemoval(`Remove ${player.name}?`, `This releases all ${player.squares.length} of their squares.`, 'Release all squares',
      () => dbService.releaseSquares(gameState.id, { ownerName: player.name }));
  // The question can stay open while the grid changes: check the owner again on yes.
  const liveSquares = React.useRef(gameState.squares);
  useEffect(() => { liveSquares.current = gameState.squares; }, [gameState.squares]);
  const releaseSquare = (player: PlayerSummary, squareId: number) =>
    confirmRemoval(`Release square #${squareId}?`, `This takes the square away from ${player.name}.`, 'Release square', async () => {
      if (liveSquares.current.find(s => s.id === squareId)?.owner !== player.name) {
        toast.error(`Square #${squareId} no longer belongs to ${player.name}. Nothing was released.`);
        return;
      }
      await dbService.releaseSquares(gameState.id, { squareIds: [squareId] });
    });

  const [isRandomizing, setIsRandomizing] = useState(false);
  const [randomizingNumber, setRandomizingNumber] = useState<number | null>(null);

  const handleRandomizeWinner = async () => {
    // The DRAW is the server's: one draw, among sold squares, recorded and
    // audited (drawSquaresFinalPrize). The spinning number here is decoration.
    setIsRandomizing(true);
    const spin = setInterval(() => setRandomizingNumber(Math.floor(Math.random() * 100)), 100);
    try {
      const [result] = await Promise.all([
        dbService.drawSquaresFinalPrize(gameState.id),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      clearInterval(spin);
      setRandomizingNumber(result.squareId);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (e) {
      logger.error(e);
      toast.error(e instanceof Error && e.message ? e.message : 'The draw could not be made. Please try again.');
    } finally {
      clearInterval(spin);
      setIsRandomizing(false);
      setRandomizingNumber(null);
    }
  };





  // Render Wizard STep 1 (Now Matchup)


  return (
    <div className="min-h-screen bg-page text-[color:var(--text)] pb-20">
      {/* T2: the squares manager's tab and its player sub-tab, for the Help panel. */}
      <HelpRoutePublisher tab={activeTab} subTab={activeTab === 'players' ? playerTab : undefined} isManager />
      <div className="bg-surface border-b border-line sticky top-0 z-20 shadow-panel">
        <div className="max-w-5xl mx-auto px-6 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button onClick={onBack} className="p-2 rounded-full hover:bg-card text-muted hover:text-[color:var(--text)] transition-colors"><ArrowLeft size={20} /></button>
            <div><h1 className="text-xl font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] flex items-center gap-2"><Settings className="text-gold-500" size={20} /> {gameState.name} {gameState.charity?.enabled && <span className="text-xs font-display font-bold uppercase tracking-[0.08em] bg-[#ffe1cc] text-gold-700 border border-[#ffc7a5] px-2 py-0.5 rounded-full">Charity</span>}</h1><p className="text-xs font-body text-muted">Admin Editor</p></div>
          </div>
          <div className="flex gap-2">
            <Button onClick={onShare} variant="ghost" size="sm"><Share2 size={14} /> Share</Button>
            <Button onClick={() => window.location.href = `/pool/${gameState.id}`} variant="secondary" size="sm">Open Public View</Button>
          </div>
        </div>
        <div className="max-w-5xl mx-auto px-6 flex gap-6 text-sm">
          <div className="max-w-5xl mx-auto px-6 flex gap-6 text-sm overflow-x-auto">
            {(['settings', 'reminders', 'players', 'scoring', 'game', 'payouts', 'props', 'grading', 'communications', 'stats'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`py-3 border-b-2 transition-colors font-display font-bold uppercase tracking-[0.05em] whitespace-nowrap ${activeTab === tab ? 'border-gold-500 text-gold-600 dark:text-gold-400' : 'border-transparent text-muted hover:text-[color:var(--text)]'}`}
              >
                {tab === 'settings' ? 'Setup Wizard' : tab === 'reminders' ? 'Smart Reminders' : tab === 'game' ? 'Game Status' : tab === 'stats' ? 'Statistics' : tab === 'payouts' ? 'Payouts' : tab === 'props' ? 'Side Hustle' : tab === 'grading' ? 'Grading' : tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="max-w-4xl mx-auto p-6 space-y-8">
        {saveMessage && (<div className="fixed top-24 left-1/2 -translate-x-1/2 bg-[#0F7B4A] text-white px-6 py-3 rounded-full shadow-2xl z-50 animate-in fade-in slide-in-from-top-4 flex items-center gap-2 font-display font-bold uppercase tracking-[0.05em]"><CheckCircle size={20} />{saveMessage}</div>)}

        {/* SETTINGS (WIZARD) TAB */}
        {activeTab === 'settings' && (
          <div className="space-y-6">
            <div className="mb-8">
              {/* Clickable Wizard Progress Indicators */}
              <div className="flex justify-between text-xs font-display font-bold uppercase tracking-[0.08em] text-muted mb-2">
                {[
                  { step: 1, label: '1. Matchup' },
                  { step: 2, label: '2. Basics' },
                  { step: 3, label: '3. Rules' },
                  { step: 4, label: '4. Payouts' },
                  { step: 5, label: '5. Side Hustle' },
                  { step: 6, label: '6. Branding' },
                  { step: 7, label: '7. Reminders' },
                  { step: 8, label: '8. Summary' },
                  { step: 9, label: '9. Finish' }
                ].map(s => (
                  <button
                    key={s.step}
                    onClick={() => setWizardStep(s.step)}
                    className={`uppercase font-bold transition-colors hover:text-[color:var(--text)] ${wizardStep >= s.step ? 'text-gold-600 dark:text-gold-400' : ''}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="h-2 bg-line rounded-full overflow-hidden">
                <div className="h-full w-full origin-left bg-gold-foil transition-transform duration-300 ease-out" style={{ transform: `scaleX(${wizardStep / TOTAL_STEPS})` }}></div>
              </div>
            </div>

            {wizardStep === 1 && (
              <WizardStepMatchup
                gameState={gameState}
                updateConfig={updateConfig}
                onLinkGame={linkGame}
                locked={gridLocked}
              />
            )}
            {wizardStep === 2 && (
              <WizardStepBasics
                gameState={gameState}
                updateConfig={updateConfig}
                checkSlugAvailable={checkSlugAvailable}
              />
            )}
            {wizardStep === 3 && (
              <WizardStepRules
                gameState={gameState}
                updateConfig={updateConfig}
                locked={gridLocked}
              />
            )}
            {wizardStep === 4 && (
              <>
                {gridLocked && <LockedTermsNotice />}
                <fieldset disabled={gridLocked} className="m-0 min-w-0 border-0 p-0" data-testid="payouts-step-fieldset">
                  <WizardStepPayouts
                    gameState={gameState}
                    updateConfig={updateConfig}
                    totalPayout={totalPayout}
                  />
                </fieldset>
              </>
            )}
            {wizardStep === 5 && (
              <WizardStepSideHustle
                gameState={gameState}
                updateConfig={updateConfig}
              />
            )}
            {wizardStep === 6 && (
              <WizardStepBrandingAdmin
                gameState={gameState}
                updateConfig={updateConfig}
                handleLogoUpload={handleLogoUpload}
              />
            )}
            {wizardStep === 7 && (
              <WizardStepReminders
                gameState={gameState}
                updateConfig={updateConfig}
              />
            )}
            {wizardStep === 8 && (
              <WizardStepSummary
                gameState={gameState}
                onEditStep={(step) => setWizardStep(step)}
                updateConfig={updateConfig as any}
              />
            )}
            {wizardStep === 9 && (
              <WizardStepFinish
                gameState={gameState}
                updateConfig={updateConfig}
                handleFixSync={handleFixSync}
                isFixing={isFixing}
                currentUser={currentUser || undefined}
              />
            )}

            <div className="flex justify-between pt-6 border-t border-line">
              <Button
                onClick={() => setWizardStep(Math.max(1, wizardStep - 1))}
                disabled={wizardStep === 1}
                variant="ghost"
                // Greyed out on step 1, not the shared button's cream "disabled"
                // fill, which reads as a bright white block on this dark page
                // (Kevin, 2026-11-17). `!` because the shared style is also a
                // `disabled:` class and `cn` does not merge Tailwind classes.
                className="disabled:!bg-transparent disabled:opacity-40"
              ><ArrowLeft size={18} /> Previous</Button>
              {wizardStep < TOTAL_STEPS ? (
                <Button onClick={() => setWizardStep(Math.min(TOTAL_STEPS, wizardStep + 1))} variant="secondary">Next Step <ArrowRight size={18} /></Button>
              ) : (
                <Button onClick={handleSave}><Save size={18} /> Save Complete Pool</Button>
              )}
            </div>
          </div>
        )}

        {/* GAME STATUS TAB */}
        {activeTab === 'game' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="bg-card p-6 rounded-xl border border-line shadow-card"><div className="flex justify-between items-center mb-6"><div><h3 className="text-lg font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)]">Game Status</h3><p className="text-sm font-body text-muted" data-testid="game-status-help">{gameState.isLocked
                ? 'The grid is locked: no more squares can be claimed.'
                : gridLocksItself
                  ? 'This grid locks itself just before kickoff and draws its numbers then. Lock it sooner here if you want to.'
                  : 'No game is linked, so this grid does not lock itself. Lock it here before the game starts — locking draws the numbers.'}</p></div>{gameState.isLocked ? <Badge status="locked" /> : <Badge status="open" />}</div><button onClick={toggleLock} disabled={lockBusy} className={`w-full py-4 rounded-lg disabled:opacity-60 disabled:cursor-wait font-display font-bold uppercase tracking-[0.05em] flex items-center justify-center gap-2 transition-ui duration-150 fine:hover:-translate-y-px text-lg ${gameState.isLocked ? 'bg-card hover:bg-surface text-[color:var(--text)] border border-line' : 'bg-brandred-600 hover:bg-brandred-500 text-white shadow-red-cta'}`}>{gameState.isLocked ? <><Unlock size={20} /> Unlock Grid</> : <><Lock size={20} /> Lock Grid & Draw Numbers</>}</button></div>
            <div className="bg-card p-6 rounded-xl border border-line"><h3 className="text-lg font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] mb-4">Grid Numbers</h3><div className="flex gap-4 items-center"><div className="flex-1"><p className="text-sm font-body text-muted">{gameState.axisNumbers ? 'The numbers are drawn once and kept. To draw new ones, reopen the grid before kickoff and lock it again.' : 'Not drawn yet. They are drawn at random when the grid locks, and not before — nobody should be able to pick a square knowing its numbers.'}</p></div>{gameState.axisNumbers && (<div className="text-gold-500 bg-gold-500/10 p-4 rounded-full border border-gold-500/20"><Sparkles size={24} /></div>)}</div></div>

            {/* RANDOMIZER SECTION */}
            {gameState.ruleVariations.unclaimedFinalPrizeStrategy === 'random' && gameState.ruleVariations.quarterlyRollover && (
              (() => {
                // What the SERVER recorded decides this — not a second copy of the
                // winner math here (the old one looked up the transposed square).
                const gameIsOver = gameState.scores.gameStatus === 'post' || !!gameState.scores.final;
                const prizeRecord = winnerRecords.find(w => w.id === 'final_rollover');
                const finalSquareIsEmpty = !!prizeRecord && (prizeRecord.owner === ROLLOVER || !!prizeRecord.drawnAt);

                const randomizerAvailable = gameIsOver && prizeRecord?.owner === ROLLOVER;
                // The DRAWN winner, from the record. `gameState.randomWinner` is only a
                // mirror, and one the commissioner's browser is able to overwrite.
                const drawnMs = prizeRecord?.drawnAt ? toEpochMillis(prizeRecord.drawnAt) : null;
                const drawn = prizeRecord?.drawnAt
                  ? { squareId: prizeRecord.squareId, owner: prizeRecord.owner, amount: prizeRecord.amount, timestamp: drawnMs }
                  : null;

                return (
                  <div className="bg-card p-6 rounded-xl border border-line border-t-4 border-t-gold-500 shadow-card">
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <h3 className="text-lg font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] flex items-center gap-2"><Sparkles className="text-gold-500" /> Final Prize Randomizer</h3>
                        <p className="text-sm font-body text-muted">Randomly select a square for the unclaimed rollover pot.</p>
                      </div>
                      {drawn ? (
                        <Badge status="winner">Winner Selected</Badge>
                      ) : randomizerAvailable ? (
                        <div className="bg-gold-500/15 text-gold-700 dark:text-gold-400 border border-gold-500/30 px-3 py-1 rounded-full text-xs font-display font-bold uppercase tracking-[0.08em]">Ready to Roll</div>
                      ) : (
                        <Badge status="locked">Waiting</Badge>
                      )}
                    </div>

                    {/* Condition Checklist - show when not yet available */}
                    {!randomizerAvailable && !drawn && (
                      <div className="bg-surface border border-line rounded-lg p-4 mb-4">
                        <p className="text-xs text-muted font-display font-bold uppercase tracking-[0.08em] mb-3">This feature will unlock when:</p>
                        <ul className="space-y-2 text-sm font-body">
                          <li className={`flex items-center gap-2 ${gameIsOver ? 'text-[#0F7B4A]' : 'text-muted'}`}>
                            {gameIsOver ? <CheckCircle size={16} className="text-[#0F7B4A]" /> : <div className="w-4 h-4 border-2 border-line rounded-full" />}
                            The game has ended (Final score recorded)
                          </li>
                          <li className={`flex items-center gap-2 ${finalSquareIsEmpty ? 'text-[#0F7B4A]' : 'text-muted'}`}>
                            {finalSquareIsEmpty ? <CheckCircle size={16} className="text-[#0F7B4A]" /> : <div className="w-4 h-4 border-2 border-line rounded-full" />}
                            The final winning square is unclaimed (empty)
                          </li>
                        </ul>
                      </div>
                    )}

                    {!drawn ? (
                      <button
                        onClick={handleRandomizeWinner}
                        disabled={!randomizerAvailable || isRandomizing}
                        className={`w-full py-6 rounded-xl font-display font-bold uppercase tracking-[0.05em] text-xl transition-ui duration-150 flex flex-col items-center gap-2 ${randomizerAvailable
                          ? 'bg-gold-foil text-navy-900 hover:brightness-105 fine:hover:-translate-y-px shadow-[0_6px_16px_rgba(25,25,21,0.28)]'
                          : 'bg-card text-faint border border-line cursor-not-allowed'
                          }`}
                      >
                        {isRandomizing ? 'ROLLING THE DICE...' : <span className="flex items-center gap-2"><Dices size={24} /> CLICK TO PICK RANDOM WINNER</span>}
                        {!isRandomizing && randomizerAvailable && <span className="text-xs font-normal opacity-80 uppercase tracking-widest">Hold Your Breath</span>}
                        {!randomizerAvailable && <span className="text-xs font-normal opacity-60 uppercase tracking-widest">Conditions Not Met</span>}
                      </button>
                    ) : (
                      <div className="bg-surface rounded-xl p-6 text-center border border-gold-500/40 relative overflow-hidden">
                        <div className="absolute top-0 left-0 w-full h-1 bg-gold-foil"></div>
                        <p className="text-muted text-xs font-display font-bold uppercase tracking-[0.08em] mb-2">The Lucky Square Is</p>
                        <div className="text-6xl font-display font-bold text-[color:var(--text)] num mb-2">#{drawn.squareId}</div>
                        <div className="text-xl text-gold-700 dark:text-gold-400 font-display font-bold uppercase mb-4">{drawn.owner}</div>
                        <p className="text-sm font-display font-bold text-gold-700 dark:text-gold-400 num mb-2">${(drawn.amount || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
                        {drawn.timestamp && <p className="text-xs text-faint num">Drawn {new Date(drawn.timestamp).toLocaleString()}</p>}
                        <p className="mt-4 text-xs text-faint">Drawn once, on the server, from the squares that were sold. It cannot be drawn again.</p>
                      </div>
                    )}
                  </div>
                );
              })()
            )}

          </div>
        )}

        {/* PAYOUTS TAB */}
        {activeTab === 'payouts' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="bg-card p-6 rounded-xl border border-line shadow-card">
              <h3 className="text-xl font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] mb-2 flex items-center gap-2">
                <DollarSign size={20} className="text-gold-500" /> Winner Payout Tracking
              </h3>
              <p className="text-muted font-body text-sm mb-6">Track which winners have been paid out.</p>

              {(() => {
                // The RECORDED winners — the same records the pool page shows and
                // the winner emails are sent from. This tab used to work the
                // winners out again for itself, looked up the transposed square
                // (so it named the wrong person unless both digits matched), and
                // its "Mark Paid" button toggled whether that player had paid for
                // their SQUARE rather than whether the prize had been paid out.
                const paidOn = (w: Winner) => {
                  const ms = toEpochMillis(w.paidAt);
                  return ms ? new Date(ms).toLocaleDateString() : null;
                };
                // Won, handed over, and still to hand over — see `payoutTotals`.
                const totals = payoutTotals(winnerRecords);
                const money = formatPrize;

                return (
                  <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                      <StatTile label="Won So Far" value={money(totals.won)} accent="gold" />
                      <StatTile label="Paid Out" value={money(totals.paid)} accent="gold" />
                      <StatTile label="Pending" value={money(totals.pending)} accent="gold" />
                    </div>

                    {/* Winners Table */}
                    {winnerRecords.length === 0 ? (
                      <div className="text-center py-12 text-muted">
                        <DollarSign size={40} className="mx-auto mb-4 opacity-50" />
                        <p className="font-display font-bold uppercase tracking-[0.05em]">No winners yet</p>
                        <p className="text-sm font-body">Winners appear here as each quarter's score is recorded.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {winnerRecords.map((win) => {
                          const isPlayer = isPlayerOwner(win.owner);
                          const noPlayerText = win.owner === ROLLOVER
                            ? (win.amount > 0 ? 'Waiting on the random draw' : 'Unsold square — prize rolled over')
                            : 'Unsold square — kept by the organizer';
                          return (
                            <div
                              key={win.id ?? [win.period, win.squareId, win.isReverse ? 'r' : 'n'].join('-')}
                              className={'p-4 rounded-lg border flex items-center justify-between gap-4 transition-ui ' + (win.isPaid ? 'bg-[#0F7B4A]/5 border-[#0F7B4A]/30' : 'bg-surface border-line')}
                            >
                              <div className="flex items-center gap-4 min-w-0">
                                <div className={'w-10 h-10 shrink-0 rounded-full flex items-center justify-center font-display font-bold text-sm ' + (win.isPaid ? 'bg-[#E4F5EC] text-[#0F7B4A]' : 'bg-card text-muted border border-line')}>
                                  {isPlayer ? win.owner.substring(0, 2).toUpperCase() : '—'}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] flex flex-wrap items-center gap-x-2">
                                    {win.description || win.period}
                                    <span className="text-xs text-muted num">(home {win.homeDigit} · away {win.awayDigit})</span>
                                  </div>
                                  <div className="text-sm font-body text-muted">
                                    {isPlayer ? win.owner : <span className="text-brandred-600 italic">{noPlayerText}</span>}
                                    <span className="text-faint ml-2 num">• Square #{win.squareId}</span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-4 shrink-0">
                                <div className="text-right">
                                  <div className="font-display font-bold text-lg text-gold-700 dark:text-gold-400 num">{money(win.amount || 0)}</div>
                                  {win.isPaid && paidOn(win) && (
                                    <div className="text-[10px] text-faint num">Paid {paidOn(win)}</div>
                                  )}
                                  {win.isPaid && typeof win.paidAmount === 'number' && win.paidAmount !== win.amount && (
                                    <div className="text-[10px] font-bold text-brandred-600 num">Paid {money(win.paidAmount)} — prize is now {money(win.amount || 0)}</div>
                                  )}
                                </div>
                                {isPlayer && win.id && (
                                  <button
                                    disabled={payingId === win.id}
                                    onClick={async () => {
                                      if (payingId) return;
                                      // Un-marking is deliberate, never the side effect of a second click.
                                      if (win.isPaid) {
                                        const ok = await toast.confirm({
                                          title: 'Mark this prize as not paid?',
                                          message: `${win.owner}'s ${money(win.amount || 0)} prize is marked paid. Only undo that if the money was not handed over.`,
                                          confirmLabel: 'Mark not paid',
                                          danger: true,
                                        });
                                        if (!ok) return;
                                      }
                                      setPayingId(win.id!);
                                      try {
                                        // SAYS WHICH STATE IT WANTS. The server sets it rather than
                                        // flipping whatever is stored, so two clicks, two tabs or two
                                        // managers cannot cancel each other out.
                                        await dbService.toggleWinnerPaid(gameState.id, win.id!, { owner: win.owner, squareId: win.squareId, paid: !win.isPaid });
                                      } catch (e) {
                                        logger.error(e);
                                        toast.error(e instanceof Error && e.message ? e.message : 'Could not update the payout. Please try again.');
                                      } finally {
                                        setPayingId(null);
                                      }
                                    }}
                                    className={'px-4 py-2 rounded-lg font-display font-bold uppercase tracking-[0.05em] text-sm transition-ui duration-150 disabled:opacity-50 disabled:cursor-wait ' + (win.isPaid ? 'bg-[#0F7B4A] text-white' : 'bg-navy-800 hover:bg-navy-700 text-white dark:bg-[#f6f0e2] dark:text-[#191915] dark:hover:bg-white')}
                                  >
                                    {win.isPaid ? <span className="flex items-center gap-1"><CheckCircle size={14} /> Paid</span> : 'Mark Paid'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* COMMUNICATIONS TAB (ANNOUNCEMENTS) */}
        {activeTab === 'communications' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="bg-card border border-line rounded-xl p-6">
              {currentUser ? (
                <AnnouncementManager pool={gameState} currentUser={currentUser} />
              ) : (
                <div className="text-center text-muted py-8">Please log in to send announcements.</div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'props' && (
          <div className="space-y-6 animate-in fade-in">
            <WizardStepSideHustle
              gameState={gameState}
              updateConfig={updateConfig}
            />
          </div>
        )}

        {activeTab === 'grading' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="bg-card border border-line rounded-xl p-6">
              <PropGradingDashboard gameState={gameState} />
            </div>
          </div>
        )}

        {/* SCORING TAB */}
        {activeTab === 'scoring' && (
          <div className="space-y-8 animate-in fade-in">
            {/* MANUAL OVERRIDE TOGGLE */}
            <div className={`p-6 rounded-xl border transition-ui ${gameState.manualScoreOverride ? 'bg-gold-500/10 border-gold-500/50' : 'bg-card border-line'}`}>
              <div className="flex justify-between items-center">
                <div>
                  <h3 className={`font-display font-bold uppercase tracking-[0.02em] text-lg ${gameState.manualScoreOverride ? 'text-gold-600 dark:text-gold-400' : 'text-[color:var(--text)]'}`}>Manual Score Override</h3>
                  <p className="text-sm font-body text-muted">Turn off automatic score updates and enter the scores yourself below.</p>
                  {isEveryScorePays && (
                    <p className="text-sm font-body text-brandred-600 mt-2">Not available with Every Score Pays. Its prizes are paid on each score as the live feed reports it, and those cannot be rebuilt from quarter scores typed in afterwards.</p>
                  )}
                </div>
                <Switch
                  checked={!!gameState.manualScoreOverride}
                  onChange={(manualScoreOverride) => updateConfig({ manualScoreOverride })}
                  disabled={isEveryScorePays && !gameState.manualScoreOverride}
                  label="Manual score override"
                  tone="gold"
                />
              </div>
            </div>

            <div className={`bg-card p-6 rounded-xl border border-line relative overflow-hidden ${gameState.manualScoreOverride ? 'opacity-50 pointer-events-none grayscale' : ''}`}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2"><Wifi className="text-gold-500" size={20} /><h3 className="font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)]">Live Updates</h3></div>
                {fetchStatus && (<span className={`text-xs px-2 py-1 rounded font-display font-bold uppercase tracking-[0.05em] ${fetchStatus.type === 'success' ? 'text-[#0F7B4A] bg-[#0F7B4A]/10' : fetchStatus.type === 'error' ? 'text-brandred-600 bg-brandred-600/10' : 'text-muted'}`}>{fetchStatus.msg}</span>)}
              </div>
              <p className="text-muted font-body text-sm mb-6">{gameState.gameId ? `Linked to game ${gameState.gameId}. Scores update automatically about once a minute.` : `No game is linked, so scores do not update on their own. Enter them below, or link a game in Settings.`}</p>
              <button onClick={handleFetchLiveScores} disabled={isFetchingScores || feedScoresOnly} title={feedScoresOnly ? 'The grid is locked: scores now come from the feed on the server, about once a minute.' : undefined} className="bg-brandred-600 hover:bg-brandred-500 disabled:opacity-50 disabled:cursor-wait text-white px-4 py-2 rounded-lg font-display font-bold uppercase tracking-[0.05em] flex items-center gap-2 shadow-red-cta transition-ui duration-150 fine:hover:-translate-y-px"><RefreshCw size={18} className={isFetchingScores ? 'animate-spin' : ''} />{isFetchingScores ? 'Fetching Data...' : 'Auto-Update Scores'}</button>
              <button onClick={handleFixSync} disabled={isFixing} className="border border-brandred-600/40 bg-brandred-600/5 hover:bg-brandred-600/10 disabled:opacity-50 disabled:cursor-wait text-brandred-600 px-4 py-2 rounded-lg font-display font-bold uppercase tracking-[0.05em] flex items-center gap-2 transition-ui duration-150 ml-2"><Hammer size={18} className={isFixing ? 'animate-spin' : ''} />{isFixing ? 'Repairing...' : 'Fix Sync'}</button>
            </div>
            <div className="bg-card p-6 rounded-xl border border-line"><h3 className="font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] mb-4">Quarterly Scores</h3>{feedScoresOnly && <LockedTermsNotice>The grid is locked and linked to a game, so these scores come from the score feed. To enter them yourself, turn on Manual Score Override above.</LockedTermsNotice>}<div className="grid gap-4">{(['q1', 'half', 'q3', 'final'] as const).map((period) => {
              const isActive = !!gameState.scores[period];
              const label = period === 'q1' ? '1st Quarter' : period === 'half' ? 'Halftime' : period === 'q3' ? '3rd Quarter' : 'Final Score';
              return (<div key={period} className={`p-5 rounded-xl border transition-ui ${isActive ? 'bg-surface border-gold-500/50 shadow-card' : 'bg-card border-line opacity-60'}`}><div className="flex justify-between items-center mb-4"><h3 className="font-display font-bold uppercase tracking-[0.02em] text-lg text-[color:var(--text)]">{label}</h3><Switch checked={isActive} onChange={() => togglePeriodActive(period)} label={`Enable ${label} scoring`} tone="gold" disabled={feedScoresOnly} /></div>{isActive && (<div className="flex items-center gap-4"><div className="flex-1"><label className="block text-xs text-muted mb-1 uppercase font-display font-bold tracking-[0.08em]">{gameState.homeTeam}</label><input type="number" value={gameState.scores[period]?.home || 0} disabled={feedScoresOnly} onChange={(e) => handleScoreChange(period, 'home', e.target.value)} className="w-full bg-surface border border-line rounded-lg px-4 py-3 text-[color:var(--text)] font-display num text-xl text-center focus:ring-2 focus:ring-gold-500 outline-none" /></div><div className="text-faint font-bold text-xl mt-4">-</div><div className="flex-1"><label className="block text-xs text-muted mb-1 uppercase font-display font-bold tracking-[0.08em]">{gameState.awayTeam}</label><input type="number" value={gameState.scores[period]?.away || 0} disabled={feedScoresOnly} onChange={(e) => handleScoreChange(period, 'away', e.target.value)} className="w-full bg-surface border border-line rounded-lg px-4 py-3 text-[color:var(--text)] font-display num text-xl text-center focus:ring-2 focus:ring-gold-500 outline-none" /></div></div>)}</div>);
            })}</div></div>

            {/* RECORD WINNERS — for scores entered by hand */}
            {currentRules && (
              <div className="bg-card p-6 rounded-xl border border-line">
                <h3 className="font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] mb-2">Record Winners</h3>
                {!gameState.axisNumbers ? (
                  <p className="text-sm font-body text-muted">The grid has no numbers yet. Lock the grid first; winners can be recorded after that.</p>
                ) : drift.length === 0 ? (
                  <p className="text-sm font-body text-muted" data-testid="winner-records-match">The winner records match the scores above. {gameState.gameId && !gameState.manualScoreOverride ? 'This pool is linked to a game, so winners are recorded for you as each quarter ends.' : ''}</p>
                ) : (
                  <>
                    <div className="text-sm font-body text-muted mb-3 space-y-1" data-testid="winner-records-drift">
                      {(['add', 'change', 'remove', 'events'] as const).map((kind) => {
                        const lines = drift.filter((d) => d.kind === kind);
                        if (lines.length === 0) return null;
                        const lead = kind === 'add' ? 'Not on record yet'
                          : kind === 'change' ? 'Will change'
                          : kind === 'remove' ? 'On record, but the scores above no longer call for it — will be removed'
                          : 'Still to be worked out';
                        return (
                          <p key={kind}>
                            {lead}: <span className="font-bold text-[color:var(--text)]">{lines.map((d) => d.text).join('; ')}</span>.
                          </p>
                        );
                      })}
                      <p>
                        Recording publishes this on the pool page{gameState.reminders?.winner?.enabled ? ' and emails the pool about each new winner' : ''}, so do it once the scores above are right.
                      </p>
                    </div>
                    <button onClick={handleRecordWinners} disabled={isRecording} className="bg-navy-800 hover:bg-navy-700 disabled:opacity-50 disabled:cursor-wait text-white px-4 py-2 rounded-lg font-display font-bold uppercase tracking-[0.05em] text-sm transition-ui duration-150">
                      {isRecording ? 'Recording…' : drift.some((d) => d.kind === 'add') ? 'Record winners' : 'Update winner records'}
                    </button>
                  </>
                )}
                {eventsNotRecorded && (
                  <p className="text-sm font-body text-brandred-600 mt-3">This is an Every Score Pays pool and no scoring events were recorded for this game, so the per-score prizes cannot be worked out. Link the game to the live feed, or pay those prizes by hand.</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* REMINDERS TAB */}
        {activeTab === 'reminders' && (
          <div className="space-y-6 animate-in fade-in">
            <WizardStepReminders
              gameState={gameState}
              updateConfig={updateConfig}
            />
          </div>
        )}

        {/* PLAYERS TAB */}
        {activeTab === 'players' && (
          <div className="space-y-6 animate-in fade-in">
            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <StatTile label="Total Players" value={getPlayers().length} />
              <StatTile label="Squares Sold" value={<>{gameState.squares.filter(s => s.owner).length} <span className="text-sm font-normal text-muted">/ 100</span></>} />
              <StatTile
                label="Dues Collected"
                accent="gold"
                value={<>
                  ${getPlayers().reduce((acc, p) => acc + p.totalPaid, 0).toLocaleString()}
                  <span className="text-sm text-muted font-body font-normal ml-2">/ ${gameState.squares.filter(s => s.owner).length * gameState.costPerSquare}</span>
                </>}
              />
            </div>

            {/* Waitlist Section - Added for visibility */}
            {waitlist.length > 0 && (
              <div className="bg-card border border-line rounded-xl overflow-hidden mb-6">
                <div className="p-4 border-b border-line bg-surface flex justify-between items-center">
                  <h3 className="font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] flex items-center gap-2">
                    <Clock size={18} className="text-gold-500" /> Waitlist
                    <span className="bg-gold-500/10 text-gold-700 dark:text-gold-400 text-xs px-2 py-0.5 rounded-full border border-gold-500/20 num">{waitlist.length}</span>
                  </h3>
                  <button onClick={() => removeFromWaitlist(waitlist)} className="text-xs font-display font-bold uppercase tracking-[0.05em] text-brandred-600 hover:text-brandred-500">Clear List</button>
                </div>
                <div className="divide-y divide-line">
                  {waitlist.map((entry, idx) => (
                    <div key={entry.id} className="p-4 flex items-center justify-between hover:bg-surface transition-colors">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-surface border border-line flex items-center justify-center text-muted text-xs font-display font-bold num">
                          {idx + 1}
                        </div>
                        <div>
                          <div className="font-body font-bold text-[color:var(--text)] text-sm">{entry.name}</div>
                          <div className="text-xs text-muted">{entry.email}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="text-[10px] uppercase font-display font-bold tracking-[0.08em] text-faint">Joined</div>
                          <div className="text-xs text-muted num">{new Date(entry.timestamp).toLocaleDateString()}</div>
                        </div>
                        <button
                          onClick={() => removeFromWaitlist([entry])}
                          className="text-faint hover:text-brandred-600 transition-colors p-2"
                          title="Remove from waitlist"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-card border border-line rounded-xl overflow-hidden">
              <div className="p-4 border-b border-line bg-surface flex flex-col md:flex-row justify-between items-center gap-4">
                <div className="flex items-center gap-4">
                  <h3 className="font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] flex items-center gap-2"><Users size={18} className="text-gold-500" /> Player List</h3>
                  {gameState.props?.enabled && (
                    <div className="flex bg-card rounded-lg p-1 border border-line">
                      <button
                        onClick={() => setPlayerTab('grid')}
                        className={`px-3 py-1 text-xs font-display font-bold uppercase tracking-[0.05em] rounded-md transition-colors ${playerTab === 'grid' ? 'bg-navy-800 text-white dark:bg-[#f6f0e2] dark:text-[#191915] shadow' : 'text-muted hover:text-[color:var(--text)]'}`}
                      >
                        Grid
                      </button>
                      <button
                        onClick={() => setPlayerTab('props')}
                        className={`px-3 py-1 text-xs font-display font-bold uppercase tracking-[0.05em] rounded-md transition-colors ${playerTab === 'props' ? 'bg-navy-800 text-white dark:bg-[#f6f0e2] dark:text-[#191915] shadow' : 'text-muted hover:text-[color:var(--text)]'}`}
                      >
                        Side Hustle
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button onClick={handleExportUsers} className="text-xs bg-navy-600/10 hover:bg-navy-600/20 text-navy-700 dark:text-gold-400 px-3 py-1.5 rounded font-display font-bold uppercase tracking-[0.05em] transition-colors flex items-center gap-1"><Download size={12} /> Export CSV</button>
                  {playerTab === 'grid' && (
                    <button disabled={paymentBusy} onClick={async () => {
                      const ids = gameState.squares.filter(s => s.owner && !s.isPaid).map(s => s.id);
                      if (ids.length) await markPaid(ids, true);
                    }} className="min-h-11 disabled:opacity-50 text-xs bg-[#0F7B4A]/10 hover:bg-[#0F7B4A]/20 text-[#0F7B4A] px-3 py-1.5 rounded font-display font-bold uppercase tracking-[0.05em] transition-colors">Mark All Paid</button>
                  )}
                </div>
              </div>

              {playerTab === 'grid' ? (
                getPlayers().length === 0 ? (
                  <div className="p-8 text-center text-muted">No players yet. Share the pool link!</div>
                ) : (
                  <div className="divide-y divide-line">
                    {getPlayers().map((player: PlayerSummary) => (

                      <div key={player.name} className="bg-card hover:bg-surface transition-colors">
                        <div className="p-4 flex items-center justify-between cursor-pointer" onClick={() => setExpandedPlayer(expandedPlayer === player.name ? null : player.name)}>
                          <div className="flex items-center gap-4">
                            <div className="w-10 h-10 bg-surface rounded-full flex items-center justify-center border border-line">
                              <UserIcon size={20} className="text-muted" />
                            </div>
                            <div>
                              <h4 className="font-body font-bold text-[color:var(--text)] text-sm">{player.name}</h4>
                              <div className="flex gap-2 text-xs">
                                {!!gameState.charity?.enabled && (
                                  <div className="flex items-center gap-2 p-3 bg-surface rounded-lg border border-line">
                                    <div className="w-8 h-8 rounded-full bg-gold-500/10 flex items-center justify-center">
                                      <Heart size={16} className="text-gold-600 dark:text-gold-400" />
                                    </div>
                                    <div>
                                      <div className="text-xs text-muted font-display font-bold uppercase tracking-[0.08em]">Charity</div>
                                      <div className="text-sm font-bold text-[color:var(--text)]">{gameState.charity?.name || 'Not Set'}</div>
                                    </div>
                                  </div>
                                )}
                                <span className="text-muted num">{player.squares.length} Squares</span>
                                {player.totalOwed > 0 && <span className="text-[#B4530A] font-bold num">Owes ${player.totalOwed}</span>}
                                {player.totalOwed === 0 && <span className="text-[#0F7B4A] font-bold">Paid in Full</span>}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            {player.contact?.email && (
                              <a href={`mailto:${player.contact.email}?subject=${encodeURIComponent(gameState.name)} Payment Reminder`} onClick={(e) => e.stopPropagation()} className="p-2 text-muted hover:text-gold-600 dark:hover:text-gold-400 transition-colors" title="Email Player"><Mail size={16} /></a>
                            )}
                            <button onClick={(e) => { e.stopPropagation(); setEditingPlayer({ originalName: player.name, name: player.name, email: player.contact?.email || '', phone: player.contact?.phone || '', notes: player.contact?.notes || '' }) }} className="p-2 text-muted hover:text-gold-600 dark:hover:text-gold-400 transition-colors" title="Edit Player"><Settings size={16} /></button>
                            <div className={`transition-transform duration-200 ${expandedPlayer === player.name ? 'rotate-180' : ''}`}><ArrowRight size={16} className="text-faint rotate-90" /></div>
                          </div>
                        </div>

                        {expandedPlayer === player.name && (
                          <div className="px-4 pb-4 sm:pl-16 animate-in slide-in-from-top-2">
                            <div className="bg-surface rounded-lg p-4 border border-line">
                              {player.contact && (
                                <div className="mb-4 text-xs text-muted grid grid-cols-2 gap-2 pb-4 border-b border-line">
                                  {player.contact.email && <div><span className="font-display font-bold block text-faint uppercase tracking-[0.08em]">Email</span>{player.contact.email}</div>}
                                  {player.contact.phone && <div><span className="font-display font-bold block text-faint uppercase tracking-[0.08em]">Phone</span>{player.contact.phone}</div>}
                                  {player.contact.notes && player.contact.notes !== 'Test' && player.contact.notes !== 'test' && <div className="col-span-2"><span className="font-display font-bold block text-faint uppercase tracking-[0.08em]">Notes</span>{player.contact.notes}</div>}
                                </div>
                              )}

                              <div className="space-y-2">
                                <div className="flex justify-between items-center mb-2">
                                  <span className="text-xs font-display font-bold text-muted uppercase tracking-[0.08em]">Squares Owned</span>
                                  <button disabled={paymentBusy} onClick={async () => {
                                    const ids = player.squares.map((s: Square) => s.id);
                                    if (ids.length) await markPaid(ids, true);
                                  }} className="min-h-11 px-3 rounded border border-[#0F7B4A]/40 disabled:opacity-50 text-xs text-[#0F7B4A] hover:opacity-80 font-display font-bold uppercase tracking-[0.05em]">Mark All Paid</button>
                                </div>
                                {player.squares.map((sq: Square) => (
                                  <div key={sq.id} className="flex justify-between items-center bg-card p-2 rounded border border-line">
                                    <span className="text-sm font-body text-[color:var(--text)] num">Square #{sq.id}</span>
                                    <div className="flex items-center gap-3">
                                      <button
                                        disabled={paymentBusy}
                                        aria-label={`Mark square #${sq.id} ${sq.isPaid ? 'unpaid' : 'paid'}`}
                                        onClick={() => markPaid([sq.id], !sq.isPaid)}
                                        className={`min-h-11 min-w-[5.5rem] disabled:opacity-50 text-xs px-2 py-1 rounded-full font-display font-bold uppercase tracking-[0.08em] border transition-colors ${sq.isPaid ? 'bg-[#E4F5EC] text-[#0F7B4A] border-[#BEE7D0]' : 'bg-[#FBEEDD] text-[#B4530A] border-[#F2D6B0]'}`}
                                      >
                                        {sq.isPaid ? 'PAID' : 'UNPAID'}
                                      </button>
                                      <button
                                        onClick={() => releaseSquare(player, sq.id)}
                                        aria-label={`Release square #${sq.id}`}
                                        className="min-h-11 min-w-11 flex items-center justify-center text-faint hover:text-brandred-600 transition-colors"
                                        title="Release Square"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <div className="mt-8 pt-4 border-t border-line flex justify-end">
                                <button onClick={() => releasePlayer(player)} className="min-h-11 px-2 text-xs text-brandred-600 hover:text-brandred-500 font-display font-bold uppercase tracking-[0.05em] flex items-center gap-1"><Trash2 size={12} /> Remove Player & Release All Squares</button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : (
                // SIDE HUSTLE PLAYERS VIEW
                getPropPlayers().length === 0 ? (
                  <div className="p-8 text-center text-muted">No prop cards purchased yet.</div>
                ) : (
                  <div className="divide-y divide-line">
                    {getPropPlayers().map((player: PropPlayerSummary) => (
                      <div key={player.uid} className="bg-card hover:bg-surface transition-colors">
                        <div className="p-4 flex items-center justify-between cursor-pointer" onClick={() => setExpandedPlayer(expandedPlayer === player.uid ? null : player.uid)}>
                          <div className="flex items-center gap-4">
                            <div className="w-10 h-10 bg-surface rounded-full flex items-center justify-center border border-line">
                              <UserIcon size={20} className="text-muted" />
                            </div>
                            <div>
                              <h4 className="font-body font-bold text-[color:var(--text)] text-sm">{player.name}</h4>
                              <div className="flex gap-2 text-xs">
                                <span className="text-muted num">{player.cards.length} Cards</span>
                                {player.totalOwed > 0 && <span className="text-[#B4530A] font-bold num">Owes ${player.totalOwed}</span>}
                                {player.totalOwed === 0 && <span className="text-[#0F7B4A] font-bold">Paid in Full</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-4">
                            {player.email && (
                              <a href={`mailto:${player.email}?subject=${encodeURIComponent(gameState.name)} Payment Reminder`} onClick={(e) => e.stopPropagation()} className="p-2 text-muted hover:text-gold-600 dark:hover:text-gold-400 transition-colors" title="Email Player"><Mail size={16} /></a>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingPlayer({
                                  originalName: player.uid, // Use UID as key
                                  name: player.name,
                                  email: player.email || '',
                                  phone: '',
                                  notes: ''
                                });
                              }}
                              className="p-2 text-muted hover:text-gold-600 dark:hover:text-gold-400 transition-colors"
                              title="Edit Player"
                            >
                              <Settings size={16} />
                            </button>
                            <div className={`transition-transform duration-200 ${expandedPlayer === player.uid ? 'rotate-180' : ''}`}>
                              <ArrowRight size={16} className="text-faint rotate-90" />
                            </div>
                          </div>
                        </div>

                        {expandedPlayer === player.uid && (
                          <div className="px-4 pb-4 sm:pl-16 animate-in slide-in-from-top-2">
                            <div className="bg-surface rounded-lg p-4 border border-line">
                              <div className="space-y-2">
                                {player.cards.map((card: PropCard, idx: number) => (
                                  <div key={card.id} className="bg-card border border-line rounded p-3">
                                    <div className="flex justify-between items-center mb-2">
                                      <span className="text-sm font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] num">Card #{idx + 1}</span>
                                      <div className="flex gap-2">
                                        <button
                                          disabled={paymentBusy}
                                          aria-label={`Mark card #${idx + 1} ${card.isPaid ? 'unpaid' : 'paid'}`}
                                          onClick={() => savePayment(() => dbService.updatePropCard(gameState.id, card.id!, { isPaid: !card.isPaid }))}
                                          className={`min-h-11 min-w-[5.5rem] disabled:opacity-50 text-xs px-2 py-1 rounded-full font-display font-bold uppercase tracking-[0.08em] border transition-colors ${card.isPaid ? 'bg-[#E4F5EC] text-[#0F7B4A] border-[#BEE7D0]' : 'bg-[#FBEEDD] text-[#B4530A] border-[#F2D6B0]'}`}
                                        >
                                          {card.isPaid ? 'PAID' : 'UNPAID'}
                                        </button>
                                        <button
                                          onClick={() => confirmRemoval(`Delete card #${idx + 1}?`, `This takes the card away from ${player.name}.`, 'Delete card', () => dbService.deletePropCard(gameState.id, card.id!))}
                                          aria-label={`Delete card #${idx + 1}`}
                                          className="min-h-11 min-w-11 flex items-center justify-center text-faint hover:text-brandred-600 transition-colors"
                                          title="Delete Card"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </div>
                                    {/* Answers Summary */}
                                    <div className="text-xs text-muted grid grid-cols-2 gap-x-4 gap-y-1">
                                      {gameState.props?.questions.map((q, i) => (
                                        <div key={q.id} className="truncate">
                                          <span className="font-bold text-faint mr-1 num">{i + 1}.</span>
                                          <span className={card.answers?.[q.id] ? 'text-muted' : 'text-faint italic'}>
                                            {card.answers?.[q.id] || 'No Answer'}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                              <div className="mt-8 pt-4 border-t border-line flex justify-end">
                                <button onClick={() => removePropPlayer(player)} className="min-h-11 px-2 text-xs text-brandred-600 hover:text-brandred-500 font-display font-bold uppercase tracking-[0.05em] flex items-center gap-1"><Trash2 size={12} /> Remove Player & Delete All Cards</button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>


            {/* EDIT PLAYER MODAL */}
            {editingPlayer && (
              <OverlayRoot id="squares-edit-player" label="Edit player details" onEscape={() => setEditingPlayer(null)} className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                <div className="bg-card border border-line p-6 rounded-xl shadow-panel max-w-md w-full">
                  <h3 className="text-xl font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)] mb-4">Edit Player Details</h3>
                  <div className="space-y-4">
                    <div>
                      <label htmlFor="adminpanel-name-1396" className="block text-xs font-display font-bold text-muted uppercase tracking-[0.08em] mb-1">Name</label>
                      <input id="adminpanel-name-1396" type="text" value={editingPlayer.name} onChange={(e) => setEditingPlayer({ ...editingPlayer, name: e.target.value })} className="w-full bg-surface border border-line rounded px-3 py-2 font-body text-[color:var(--text)] outline-none focus:border-gold-500" />
                    </div>
                    {playerTab !== 'props' && (<>
                    <div>
                      <label htmlFor="adminpanel-email-1400" className="block text-xs font-display font-bold text-muted uppercase tracking-[0.08em] mb-1">Email</label>
                      <input id="adminpanel-email-1400" type="email" value={editingPlayer.email} onChange={(e) => setEditingPlayer({ ...editingPlayer, email: e.target.value })} className="w-full bg-surface border border-line rounded px-3 py-2 font-body text-[color:var(--text)] outline-none focus:border-gold-500" />
                    </div>
                    <div>
                      <label htmlFor="adminpanel-phone-1404" className="block text-xs font-display font-bold text-muted uppercase tracking-[0.08em] mb-1">Phone</label>
                      <input id="adminpanel-phone-1404" type="text" value={editingPlayer.phone} onChange={(e) => setEditingPlayer({ ...editingPlayer, phone: e.target.value })} className="w-full bg-surface border border-line rounded px-3 py-2 font-body text-[color:var(--text)] outline-none focus:border-gold-500" />
                    </div>
                    <div>
                      <label htmlFor="adminpanel-notes-1408" className="block text-xs font-display font-bold text-muted uppercase tracking-[0.08em] mb-1">Notes</label>
                      <textarea id="adminpanel-notes-1408" value={editingPlayer.notes} onChange={(e) => setEditingPlayer({ ...editingPlayer, notes: e.target.value })} className="w-full bg-surface border border-line rounded px-3 py-2 font-body text-[color:var(--text)] outline-none focus:border-gold-500 h-24 resize-none" />
                    </div>
                    </>)}
                    {playerTab === 'props' && (
                      <p className="text-xs text-muted" data-testid="props-player-name-only">A Side Hustle card stores the player's name only.</p>
                    )}
                    <div className="flex justify-end gap-2 pt-4">
                      <button onClick={() => setEditingPlayer(null)} className="px-4 py-2 text-muted hover:text-[color:var(--text)] font-display font-bold uppercase tracking-[0.05em]">Cancel</button>
                      <Button
                        onClick={() => {
                          if (playerTab === 'props') {
                            updatePropPlayerDetails(editingPlayer.originalName, editingPlayer);
                          } else {
                            updatePlayerDetails(editingPlayer.originalName, editingPlayer);
                          }
                        }}
                        size="sm"
                      >
                        Save Changes
                      </Button>
                    </div>
                  </div>
                </div>
              </OverlayRoot>
            )}

          </div>
        )}

        {/* STATISTICS TAB */}
        {activeTab === 'stats' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="flex items-center gap-3 mb-6">
              <div className="bg-gold-500/10 p-3 rounded-xl border border-gold-500/30">
                <TrendingUp size={24} className="text-gold-600 dark:text-gold-400" />
              </div>
              <div>
                <h2 className="text-xl font-display font-bold uppercase tracking-[0.02em] text-[color:var(--text)]">Pool Statistics</h2>
                <p className="text-sm font-body text-muted">Revenue, participation, and performance metrics</p>
              </div>
            </div>
            <PoolStatistics pool={gameState} />
          </div>
        )}
      </div>
      {/* RANDOMIZER OVERLAY */}
      {
        isRandomizing && (
          <OverlayRoot id="squares-randomizer" dialog={false} className="fixed inset-0 bg-black/90 z-[100] flex flex-col items-center justify-center backdrop-blur-md cursor-wait">
            <h2 className="text-4xl md:text-6xl font-poster font-extrabold uppercase leading-[0.9] text-white mb-8 animate-pulse text-center">PICKING A WINNER</h2>
            <div className="w-64 h-64 bg-navy-900 rounded-3xl border-4 border-gold-500 flex items-center justify-center shadow-[0_0_100px_rgba(201,168,103,0.5)]">
              <span className="text-8xl font-display font-bold text-white tabular-nums">
                {randomizingNumber}
              </span>
            </div>
            <p className="text-gold-400 mt-8 font-display font-bold uppercase animate-bounce-3 tracking-widest">GOOD LUCK...</p>
          </OverlayRoot>
        )
      }
    </div >
  );
};

export default AdminPanel;
