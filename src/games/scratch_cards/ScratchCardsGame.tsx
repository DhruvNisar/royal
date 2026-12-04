import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Eye,
  History,
  RotateCcw,
  Sparkles,
  Ticket,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  ScratchCardRoundResult,
  ScratchGamePhase,
  ScratchTicketId,
} from '../../types';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { CoinCelebration } from '../../components/common/CoinCelebration';
import { InGameRuleDrawer } from '../../components/common/InGameRuleDrawer';
import {
  calculateScratchGrossPayout,
  getTicketMaxPrize,
  getTicketTheoreticalRtp,
  getTicketWinChance,
  SCRATCH_TICKET_ORDER,
  SCRATCH_TICKETS,
} from './scratchMath';
import {
  calculateScratchStats,
  generateScratchTicketInstance,
  loadScratchHistory,
  saveScratchRound,
  ScratchTicketInstance,
} from './scratchLogic';
import { ScratchTicketEmblem } from './ScratchTicketArtwork';
import { ScratchPanelCanvas } from './ScratchPanelCanvas';

interface ScratchCardsGameProps {
  onBackToLobby: () => void;
  onUpdateProfile?: () => void;
}

export const ScratchCardsGame: React.FC<ScratchCardsGameProps> = ({
  onBackToLobby,
  onUpdateProfile,
}) => {
  const [balance, setBalance] = useState<number>(() => storageManager.getProfile().coins);
  const [muted, setMuted] = useState<boolean>(() => !soundManager.getSettings().sfxEnabled);
  const [phase, setPhase] = useState<ScratchGamePhase>('LOBBY');
  const [selectedTicketId, setSelectedTicketId] = useState<ScratchTicketId>('lucky_7');
  const [activeTicket, setActiveTicket] = useState<ScratchTicketInstance | null>(null);
  const [revealedPanels, setRevealedPanels] = useState<boolean[]>(() => Array(9).fill(false));
  const [skipAnimation, setSkipAnimation] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [showRules, setShowRules] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<ScratchCardRoundResult[]>(() => loadScratchHistory());

  const isBuyingRef = useRef<boolean>(false);
  const settledRoundIdRef = useRef<string | null>(null);
  const revealTimersRef = useRef<number[]>([]);

  const stats = useMemo(() => calculateScratchStats(history), [history]);
  const activeConfig = SCRATCH_TICKETS[selectedTicketId];

  const clearRevealTimers = useCallback(() => {
    for (const id of revealTimersRef.current) {
      window.clearTimeout(id);
    }
    revealTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearRevealTimers();
    };
  }, [clearRevealTimers]);

  const syncBalance = useCallback(() => {
    setBalance(storageManager.getProfile().coins);
    onUpdateProfile?.();
  }, [onUpdateProfile]);

  const settleTicket = useCallback(
    (ticket: ScratchTicketInstance) => {
      if (settledRoundIdRef.current === ticket.roundId) return;
      settledRoundIdRef.current = ticket.roundId;

      if (ticket.grossPayout > 0) {
        storageManager.executeTransaction(
          'win',
          'scratch_cards',
          ticket.grossPayout,
          `Royal Scratch Cards (${ticket.ticketName}): ${ticket.outcomeLabel} (${ticket.multiplier}×)`
        );
        storageManager.incrementAchievementProgress('scratch_first_win', 1);
        if (ticket.isJackpot) {
          storageManager.incrementAchievementProgress('scratch_jackpot', 1);
        }
        if (ticket.isJackpot || ticket.multiplier >= 5) {
          soundManager.playBigWin();
          setShowCelebration(true);
        } else {
          soundManager.playWin();
          if (ticket.multiplier >= 2) {
            setShowCelebration(true);
          }
        }
      } else {
        soundManager.playLoss();
      }

      storageManager.advanceQuestProgress('scratch_cards');

      const roundRecord: ScratchCardRoundResult = {
        id: ticket.roundId,
        timestamp: Date.now(),
        ticketId: ticket.ticketId,
        ticketName: ticket.ticketName,
        price: ticket.price,
        outcomeLabel: ticket.outcomeLabel,
        winningCombination: ticket.winningCombination,
        multiplier: ticket.multiplier,
        grossPayout: ticket.grossPayout,
        netProfit: ticket.netProfit,
        isWin: ticket.isWin,
        isJackpot: ticket.isJackpot,
      };

      setHistory(saveScratchRound(roundRecord));
      syncBalance();
      setPhase('SETTLED');
    },
    [syncBalance]
  );

  const buyTicket = useCallback(
    (ticketId: ScratchTicketId) => {
      if (isBuyingRef.current) return;
      const cfg = SCRATCH_TICKETS[ticketId];
      const currentBal = storageManager.getProfile().coins;

      if (currentBal < cfg.price) {
        setErrorMsg(`Insufficient coins. ${cfg.name} costs ${cfg.price.toLocaleString()} coins.`);
        soundManager.playLoss();
        return;
      }

      isBuyingRef.current = true;
      clearRevealTimers();
      setErrorMsg(null);
      setShowCelebration(false);

      // If an earlier paid ticket wasn't settled yet, settle it before starting a new one
      if (activeTicket && settledRoundIdRef.current !== activeTicket.roundId) {
        settleTicket(activeTicket);
      }

      const tx = storageManager.executeTransaction(
        'bet',
        'scratch_cards',
        cfg.price,
        `Royal Scratch Cards Ticket: ${cfg.name}`
      );
      if (!tx) {
        setErrorMsg('Unable to purchase ticket. Please check your coin balance.');
        isBuyingRef.current = false;
        return;
      }

      soundManager.playButtonClick();
      const instance = generateScratchTicketInstance(ticketId);
      settledRoundIdRef.current = null;
      setSelectedTicketId(ticketId);
      setActiveTicket(instance);
      syncBalance();

      if (skipAnimation) {
        setRevealedPanels(Array(9).fill(true));
        setPhase('SCRATCHING');
        const t = window.setTimeout(() => {
          settleTicket(instance);
          isBuyingRef.current = false;
        }, 60);
        revealTimersRef.current.push(t);
      } else {
        setRevealedPanels(Array(9).fill(false));
        setPhase('SCRATCHING');
        isBuyingRef.current = false;
      }
    },
    [activeTicket, clearRevealTimers, settleTicket, skipAnimation, syncBalance]
  );

  const handleRevealPanel = useCallback(
    (index: number) => {
      setRevealedPanels((prev) => {
        if (prev[index]) return prev;
        const next = [...prev];
        next[index] = true;
        if (next.every(Boolean) && activeTicket) {
          const t = window.setTimeout(() => {
            settleTicket(activeTicket);
          }, 180);
          revealTimersRef.current.push(t);
        }
        return next;
      });
    },
    [activeTicket, settleTicket]
  );

  const handleRevealAll = useCallback(() => {
    if (!activeTicket || phase !== 'SCRATCHING') return;
    soundManager.playButtonClick();
    clearRevealTimers();

    if (skipAnimation) {
      setRevealedPanels(Array(9).fill(true));
      settleTicket(activeTicket);
      return;
    }

    const unrevealedIndices = revealedPanels
      .map((r, idx) => (r ? -1 : idx))
      .filter((idx) => idx >= 0);

    if (unrevealedIndices.length === 0) {
      settleTicket(activeTicket);
      return;
    }

    unrevealedIndices.forEach((panelIdx, step) => {
      const timer = window.setTimeout(() => {
        soundManager.playScratchPanelReveal(activeTicket.panels[panelIdx].isWinningCell);
        setRevealedPanels((prev) => {
          const next = [...prev];
          next[panelIdx] = true;
          return next;
        });
        if (step === unrevealedIndices.length - 1) {
          const settleTimer = window.setTimeout(() => {
            settleTicket(activeTicket);
          }, 200);
          revealTimersRef.current.push(settleTimer);
        }
      }, step * 65);
      revealTimersRef.current.push(timer);
    });
  }, [activeTicket, clearRevealTimers, phase, revealedPanels, settleTicket, skipAnimation]);

  const handleReturnToTicketLobby = useCallback(() => {
    clearRevealTimers();
    if (activeTicket && settledRoundIdRef.current !== activeTicket.roundId) {
      settleTicket(activeTicket);
    }
    soundManager.playButtonClick();
    setShowCelebration(false);
    setErrorMsg(null);
    setPhase('LOBBY');
  }, [activeTicket, clearRevealTimers, settleTicket]);

  const handleSafeExit = useCallback(() => {
    clearRevealTimers();
    if (activeTicket && settledRoundIdRef.current !== activeTicket.roundId) {
      settleTicket(activeTicket);
    }
    soundManager.playButtonClick();
    onBackToLobby();
  }, [activeTicket, clearRevealTimers, onBackToLobby, settleTicket]);

  const toggleMute = () => {
    const nextSfxEnabled = muted;
    soundManager.updateSettings({ sfxEnabled: nextSfxEnabled });
    storageManager.saveSoundSettings(soundManager.getSettings());
    setMuted(!nextSfxEnabled);
  };

  const revealedCount = revealedPanels.filter(Boolean).length;

  return (
    <div className="min-h-screen w-full bg-[#060912] text-white overflow-x-hidden pb-10">
      <CoinCelebration active={showCelebration} onComplete={() => setShowCelebration(false)} />

      {/* Top Navigation Header */}
      <header className="relative z-20 border-b border-amber-500/20 bg-[#080d18]/95">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={handleSafeExit}
              className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs sm:text-sm font-semibold text-slate-200 transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-amber-400" />
              <span className="hidden xs:inline">Back</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Ticket className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
                <h1 className="font-serif font-bold text-sm sm:text-lg tracking-wide text-amber-100 truncate">
                  Royal Scratch Cards
                </h1>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400 leading-none mt-0.5">
                6 Luxury Scratch-Off Editions · 95.0% Theoretical RTP
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-400/30">
              <Coins className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-mono font-bold text-xs sm:text-sm text-amber-200">
                {balance.toLocaleString()}
              </span>
            </div>

            <button
              onClick={() => {
                soundManager.playButtonClick();
                setShowHistory(true);
              }}
              aria-label="History and Statistics"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
            >
              <History className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                soundManager.playButtonClick();
                setShowRules(true);
              }}
              aria-label="Game Rules"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
            </button>

            <button
              onClick={toggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
        {errorMsg && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ==================== TICKET LOBBY VIEW ==================== */}
        {phase === 'LOBBY' && (
          <div className="space-y-5">
            {/* Hero Summary Strip */}
            <section className="rounded-2xl border border-amber-500/25 bg-gradient-to-br from-[#101828] via-[#0c1220] to-[#080b14] p-4 sm:p-6">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-400">
                    Instant Foil Reveal Boutique
                  </span>
                  <h2 className="font-serif text-xl sm:text-2xl font-bold text-white mt-1">
                    Select Your Royal Scratch Card
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
                    Choose from six luxury editions ranging from 10 to 500 coins. Scratch each metallic foil panel with your finger or mouse, or use Reveal All for instant settlement.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0">
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-center">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Played</div>
                    <div className="font-mono font-bold text-sm sm:text-base text-white">{stats.ticketsPlayed}</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-center">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Win Rate</div>
                    <div className="font-mono font-bold text-sm sm:text-base text-emerald-300">
                      {stats.winRate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-center">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Top Win</div>
                    <div className="font-mono font-bold text-sm sm:text-base text-amber-300">
                      {stats.biggestWin.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 6 Ticket Showcase Cards */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SCRATCH_TICKET_ORDER.map((id) => {
                const cfg = SCRATCH_TICKETS[id];
                const maxPrize = getTicketMaxPrize(id);
                const winChance = getTicketWinChance(id) * 100;
                const rtp = getTicketTheoreticalRtp(id) * 100;
                const canAfford = balance >= cfg.price;

                return (
                  <div
                    key={id}
                    className={`rounded-2xl border ${cfg.borderAccent} bg-gradient-to-br ${cfg.themeGradient} p-4 sm:p-5 flex flex-col justify-between shadow-lg hover:shadow-amber-500/10 transition-all`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <ScratchTicketEmblem ticketId={id} className="w-12 h-12 shrink-0" />
                          <div className="min-w-0">
                            <h3 className="font-serif font-bold text-lg text-white leading-tight truncate">
                              {cfg.name}
                            </h3>
                            <p className="text-xs text-slate-300/80 leading-snug mt-0.5">
                              {cfg.tagline}
                            </p>
                          </div>
                        </div>
                        <div className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-bold shrink-0 ${cfg.badgeColor}`}>
                          {cfg.price} c
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 mt-3 leading-relaxed">
                        {cfg.mechanicSummary}
                      </p>

                      <div className="grid grid-cols-2 gap-2 mt-4">
                        <div className="rounded-xl bg-black/35 border border-white/10 p-2.5">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">Max Jackpot</div>
                          <div className="font-mono font-bold text-sm text-amber-300 mt-0.5">
                            {maxPrize.coins.toLocaleString()} c ({maxPrize.multiplier}×)
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">{maxPrize.oddsText}</div>
                        </div>
                        <div className="rounded-xl bg-black/35 border border-white/10 p-2.5">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">Win Chance</div>
                          <div className="font-mono font-bold text-sm text-emerald-300 mt-0.5">
                            {winChance.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">RTP {rtp.toFixed(1)}%</div>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => buyTicket(id)}
                      disabled={!canAfford}
                      className={`mt-4 w-full py-2.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                        canAfford
                          ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 shadow-[0_4px_18px_rgba(251,191,36,0.28)]'
                          : 'bg-white/10 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                      {canAfford ? `Buy & Scratch (${cfg.price} Coins)` : `Need ${cfg.price} Coins`}
                    </button>
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {/* ==================== ACTIVE TICKET GAMEPLAY VIEW ==================== */}
        {phase !== 'LOBBY' && activeTicket && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Interactive 3x3 Scratch Card Stage */}
            <section className="lg:col-span-7 space-y-4">
              <div
                className={`rounded-2xl border ${activeConfig.borderAccent} bg-gradient-to-br ${activeConfig.themeGradient} p-4 sm:p-6 shadow-2xl`}
              >
                {/* Ticket Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                  <div className="flex items-center gap-3 min-w-0">
                    <ScratchTicketEmblem ticketId={activeTicket.ticketId} className="w-11 h-11 shrink-0" />
                    <div className="min-w-0">
                      <h2 className="font-serif font-bold text-lg sm:text-xl text-white truncate">
                        {activeConfig.name}
                      </h2>
                      <p className="text-xs text-slate-300/80 truncate">{activeConfig.tagline}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-bold ${activeConfig.badgeColor}`}>
                      Cost: {activeConfig.price} c
                    </span>
                    <button
                      onClick={handleReturnToTicketLobby}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                    >
                      Change Ticket
                    </button>
                  </div>
                </div>

                {/* Progress + Skip Animation Row */}
                <div className="flex items-center justify-between gap-3 mt-4 mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                      <span>Panels Scratched</span>
                      <span className="font-mono font-bold text-amber-300">{revealedCount} / 9</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 to-yellow-200 transition-all duration-200"
                        style={{ width: `${(revealedCount / 9) * 100}%` }}
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer shrink-0 select-none">
                    <input
                      type="checkbox"
                      checked={skipAnimation}
                      onChange={(e) => setSkipAnimation(e.target.checked)}
                      className="accent-amber-400 w-3.5 h-3.5 rounded"
                    />
                    <span className="flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      Instant
                    </span>
                  </label>
                </div>

                {/* 3x3 Scratch Panel Grid */}
                <div className="max-w-[380px] sm:max-w-[430px] mx-auto grid grid-cols-3 gap-2.5 sm:gap-3.5 my-4">
                  {activeTicket.panels.map((cell) => (
                    <ScratchPanelCanvas
                      key={`${activeTicket.roundId}_${cell.index}`}
                      cell={cell}
                      roundId={activeTicket.roundId}
                      foilPrimary={activeConfig.foilPrimary}
                      foilSecondary={activeConfig.foilSecondary}
                      revealed={revealedPanels[cell.index]}
                      isSettled={phase === 'SETTLED'}
                      skipAnimation={skipAnimation}
                      onReveal={handleRevealPanel}
                    />
                  ))}
                </div>

                {/* Settled Outcome Banner */}
                {phase === 'SETTLED' && (
                  <div
                    className={`rounded-xl border p-3.5 sm:p-4 text-center mb-4 ${
                      activeTicket.isWin
                        ? 'bg-emerald-500/15 border-emerald-400/50'
                        : 'bg-slate-900/70 border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-2">
                      {activeTicket.isWin && <Trophy className="w-5 h-5 text-amber-300" />}
                      <span
                        className={`font-serif font-bold text-base sm:text-lg ${
                          activeTicket.isWin ? 'text-amber-200' : 'text-slate-300'
                        }`}
                      >
                        {activeTicket.isWin ? activeTicket.outcomeLabel : 'No Winning Match This Card'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1">
                      {activeTicket.isWin
                        ? `${activeTicket.winningCombination} · ${activeTicket.multiplier}× Payout`
                        : 'Better luck on the next royal scratch-off!'}
                    </p>
                    <div className="mt-2 flex items-center justify-center gap-4 text-xs sm:text-sm font-mono">
                      <span className="text-slate-300">
                        Payout:{' '}
                        <strong className={activeTicket.isWin ? 'text-emerald-300' : 'text-slate-400'}>
                          +{activeTicket.grossPayout.toLocaleString()} c
                        </strong>
                      </span>
                      <span className="text-slate-300">
                        Net:{' '}
                        <strong className={activeTicket.netProfit >= 0 ? 'text-amber-300' : 'text-rose-400'}>
                          {activeTicket.netProfit >= 0 ? '+' : ''}
                          {activeTicket.netProfit.toLocaleString()} c
                        </strong>
                      </span>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  {phase === 'SCRATCHING' ? (
                    <button
                      onClick={handleRevealAll}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 hover:brightness-110 transition-all shadow-lg cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      Reveal All Panels
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => buyTicket(activeTicket.ticketId)}
                        disabled={balance < activeConfig.price}
                        className={`flex-1 py-3 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                          balance >= activeConfig.price
                            ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 shadow-lg'
                            : 'bg-white/10 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <RotateCcw className="w-4 h-4" />
                        Buy Another ({activeConfig.price} Coins)
                      </button>
                      <button
                        onClick={handleReturnToTicketLobby}
                        className="sm:w-44 py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 font-semibold text-sm text-white transition-colors cursor-pointer"
                      >
                        All 6 Tickets
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Right: Paytable & Session Summary */}
            <aside className="lg:col-span-5 space-y-4">
              <div className="rounded-2xl border border-white/10 bg-[#0c1220] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div>
                    <h3 className="font-serif font-bold text-base text-amber-100">
                      {activeConfig.name} Paytable
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      95.0% Theoretical RTP · Win Chance {(getTicketWinChance(activeConfig.id) * 100).toFixed(1)}%
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-amber-300 bg-amber-500/10 border border-amber-400/25 px-2 py-0.5 rounded">
                    Ticket: {activeConfig.price} c
                  </span>
                </div>

                <div className="mt-3 space-y-1.5">
                  {activeConfig.prizeTiers.map((tier) => {
                    const payoutCoins = calculateScratchGrossPayout(activeConfig.price, tier.multiplier);
                    const pct = ((tier.weight / 10000) * 100).toFixed(2);
                    const isHit = phase === 'SETTLED' && activeTicket.winningTier?.id === tier.id;
                    return (
                      <div
                        key={tier.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs border transition-colors ${
                          isHit
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                            : 'bg-white/[0.03] border-white/5 text-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">
                            {tier.combinationText}
                          </div>
                          <div className="text-[10px] text-slate-400">{pct}% chance</div>
                        </div>
                        <div className="text-right shrink-0 font-mono">
                          <div className="font-bold text-amber-300">
                            {payoutCoins.toLocaleString()} c
                          </div>
                          <div className="text-[10px] text-slate-400">{tier.multiplier}×</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quick Switch Ticket Strip */}
              <div className="rounded-2xl border border-white/10 bg-[#0c1220] p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                  Quick Switch Edition
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {SCRATCH_TICKET_ORDER.map((id) => {
                    const t = SCRATCH_TICKETS[id];
                    const active = id === activeTicket.ticketId;
                    return (
                      <button
                        key={id}
                        onClick={() => buyTicket(id)}
                        disabled={balance < t.price}
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-amber-400/60 bg-amber-500/15'
                            : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                        } ${balance < t.price ? 'opacity-45 cursor-not-allowed' : ''}`}
                      >
                        <div className="text-xs font-bold text-white truncate">{t.name}</div>
                        <div className="text-[10px] font-mono text-amber-300">{t.price} coins</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* History & Statistics Modal */}
      {showHistory && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[85vh] rounded-2xl border border-amber-500/30 bg-[#0b101d] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-amber-400" />
                <h3 className="font-serif font-bold text-lg text-white">Scratch Cards History & Stats</h3>
              </div>
              <button
                onClick={() => setShowHistory(false)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase text-slate-400">Tickets</div>
                  <div className="font-mono font-bold text-base text-white mt-0.5">{stats.ticketsPlayed}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase text-slate-400">Total Won</div>
                  <div className="font-mono font-bold text-base text-emerald-300 mt-0.5">
                    {stats.totalGrossWon.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase text-slate-400">Net Profit</div>
                  <div
                    className={`font-mono font-bold text-base mt-0.5 ${
                      stats.totalNetProfit >= 0 ? 'text-amber-300' : 'text-rose-400'
                    }`}
                  >
                    {stats.totalNetProfit >= 0 ? '+' : ''}
                    {stats.totalNetProfit.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase text-slate-400">Jackpots</div>
                  <div className="font-mono font-bold text-base text-amber-300 mt-0.5">{stats.jackpots}</div>
                </div>
              </div>

              {history.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  No scratch cards played yet. Buy any ticket to begin!
                </p>
              ) : (
                <div className="space-y-2">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {item.ticketName}{' '}
                          <span className="text-slate-400 font-normal">({item.price} c)</span>
                        </div>
                        <div className="text-slate-400 truncate mt-0.5">{item.winningCombination}</div>
                      </div>
                      <div className="text-right shrink-0 font-mono">
                        <div className={item.isWin ? 'font-bold text-emerald-300' : 'text-slate-500'}>
                          {item.isWin ? `+${item.grossPayout.toLocaleString()} c` : '0 c'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {item.isWin ? `${item.multiplier}×` : 'No Match'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <InGameRuleDrawer
        gameId="scratch_cards"
        isOpen={showRules}
        onClose={() => setShowRules(false)}
      />
    </div>
  );
};
