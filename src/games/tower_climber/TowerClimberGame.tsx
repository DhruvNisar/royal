import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Building2,
  Coins,
  Crown,
  Flame,
  History,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  TowerClimberPhase,
  TowerClimberRoundResult,
  TowerFloorPlan,
} from '../../types';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { CoinCelebration } from '../../components/common/CoinCelebration';
import { InGameRuleDrawer } from '../../components/common/InGameRuleDrawer';
import {
  calculateTowerGrossPayout,
  calculateTowerNetProfit,
  formatTowerMultiplier,
  getTowerMultiplier,
  TOWER_FLOOR_NAMES,
  TOWER_MAX_BET,
  TOWER_MIN_BET,
  TOWER_QUICK_BETS,
  TOWER_TOTAL_FLOORS,
} from './towerMath';
import {
  calculateTowerStats,
  generateTowerPlan,
  generateTowerRoundId,
  loadTowerHistory,
  saveTowerRound,
  validateTowerBet,
} from './towerLogic';

interface TowerClimberGameProps {
  onBackToLobby: () => void;
  onUpdateProfile?: () => void;
}

export const TowerClimberGame: React.FC<TowerClimberGameProps> = ({
  onBackToLobby,
  onUpdateProfile,
}) => {
  const [balance, setBalance] = useState<number>(() => storageManager.getProfile().coins);
  const [muted, setMuted] = useState<boolean>(() => !soundManager.getSettings().sfxEnabled);
  const [betInput, setBetInput] = useState<number>(50);
  const [activeBet, setActiveBet] = useState<number>(50);
  const [phase, setPhase] = useState<TowerClimberPhase>('SETUP');
  const [plan, setPlan] = useState<TowerFloorPlan[]>(() => generateTowerPlan());
  const [floorsCleared, setFloorsCleared] = useState<number>(0);
  const [chosenTiles, setChosenTiles] = useState<Record<number, 0 | 1 | 2>>({});
  const [revealingTile, setRevealingTile] = useState<{ level: number; tileIndex: 0 | 1 | 2 } | null>(null);
  const [lastOutcome, setLastOutcome] = useState<TowerClimberRoundResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [showRules, setShowRules] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<TowerClimberRoundResult[]>(() => loadTowerHistory());

  const roundIdRef = useRef<string | null>(null);
  const settledRoundIdRef = useRef<string | null>(null);
  const isStartingRef = useRef<boolean>(false);
  const timerRef = useRef<number | null>(null);

  const stats = useMemo(() => calculateTowerStats(history), [history]);
  const floorsTopDown = useMemo(() => [...plan].reverse(), [plan]);

  const currentFloor = floorsCleared + 1;
  const currentMultiplier = floorsCleared > 0 ? getTowerMultiplier(floorsCleared) : 0;
  const currentPayout = calculateTowerGrossPayout(activeBet, floorsCleared);
  const nextMultiplier =
    currentFloor <= TOWER_TOTAL_FLOORS ? getTowerMultiplier(currentFloor) : currentMultiplier;
  const nextPayout =
    currentFloor <= TOWER_TOTAL_FLOORS
      ? calculateTowerGrossPayout(activeBet, currentFloor)
      : currentPayout;

  const isRoundSettled = phase === 'SETTLED_WIN' || phase === 'SETTLED_LOSS';
  const isRoundActive = phase === 'CLIMBING' || phase === 'REVEALING' || phase === 'FLOOR_DECISION';

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const syncBalance = useCallback(() => {
    setBalance(storageManager.getProfile().coins);
    onUpdateProfile?.();
  }, [onUpdateProfile]);

  const settleRound = useCallback(
    (
      outcome: 'COLLECTED' | 'SUMMIT_MAX' | 'TRAP_LOSS',
      clearedCount: number,
      wager: number
    ) => {
      const rid = roundIdRef.current;
      if (!rid || settledRoundIdRef.current === rid) return;
      settledRoundIdRef.current = rid;

      const finalMult = outcome === 'TRAP_LOSS' ? 0 : getTowerMultiplier(clearedCount);
      const grossPayout =
        outcome === 'TRAP_LOSS' ? 0 : calculateTowerGrossPayout(wager, clearedCount);
      const netProfit = calculateTowerNetProfit(wager, grossPayout);

      if (grossPayout > 0) {
        storageManager.executeTransaction(
          'win',
          'tower_climber',
          grossPayout,
          `Royal Tower Climber — ${
            outcome === 'SUMMIT_MAX' ? 'Summit Floor 10!' : `Collected Floor ${clearedCount}`
          } (${formatTowerMultiplier(finalMult)})`
        );
        if (clearedCount >= 5) {
          storageManager.incrementAchievementProgress('tower_floor_5', 1);
        }
        if (outcome === 'SUMMIT_MAX') {
          storageManager.incrementAchievementProgress('tower_summit', 1);
          soundManager.playBigWin();
          setShowCelebration(true);
        } else {
          if (finalMult >= 4.5) {
            soundManager.playBigWin();
            setShowCelebration(true);
          } else {
            soundManager.playWin();
          }
        }
      } else {
        soundManager.playTowerTrapFall();
      }

      storageManager.advanceQuestProgress('tower_climber');

      const record: TowerClimberRoundResult = {
        id: rid,
        timestamp: Date.now(),
        bet: wager,
        floorsCleared: clearedCount,
        finalMultiplier: finalMult,
        grossPayout,
        netProfit,
        outcome,
      };

      setLastOutcome(record);
      setHistory(saveTowerRound(record));
      syncBalance();
      setPhase(outcome === 'TRAP_LOSS' ? 'SETTLED_LOSS' : 'SETTLED_WIN');
    },
    [syncBalance]
  );

  const handleStartClimb = useCallback(() => {
    if (isStartingRef.current || isRoundActive) return;

    const currentBal = storageManager.getProfile().coins;
    const validation = validateTowerBet(betInput, currentBal);
    if (!validation.valid) {
      setErrorMsg(validation.reason ?? 'Invalid bet.');
      soundManager.playLoss();
      return;
    }

    isStartingRef.current = true;
    setErrorMsg(null);
    setShowCelebration(false);

    const tx = storageManager.executeTransaction(
      'bet',
      'tower_climber',
      betInput,
      `Royal Tower Climber Wager (${betInput.toLocaleString()} coins)`
    );
    if (!tx) {
      setErrorMsg('Unable to start climb. Check your coin balance.');
      isStartingRef.current = false;
      return;
    }

    soundManager.playButtonClick();
    const newPlan = generateTowerPlan();
    const newId = generateTowerRoundId();
    roundIdRef.current = newId;
    settledRoundIdRef.current = null;

    setPlan(newPlan);
    setActiveBet(betInput);
    setFloorsCleared(0);
    setChosenTiles({});
    setRevealingTile(null);
    setLastOutcome(null);
    syncBalance();
    setPhase('CLIMBING');
    isStartingRef.current = false;
  }, [betInput, isRoundActive, syncBalance]);

  const handleSelectTile = useCallback(
    (level: number, tileIndex: 0 | 1 | 2) => {
      // Allow picking on the next floor whether in CLIMBING or directly from FLOOR_DECISION
      if (phase !== 'CLIMBING' && phase !== 'FLOOR_DECISION') return;
      if (level !== currentFloor) return;

      const floorPlan = plan[level - 1];
      if (!floorPlan) return;

      setPhase('REVEALING');
      setRevealingTile({ level, tileIndex });
      setChosenTiles((prev) => ({ ...prev, [level]: tileIndex }));

      const tileOutcome = floorPlan.tiles[tileIndex];

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }

      timerRef.current = window.setTimeout(() => {
        setRevealingTile(null);
        if (tileOutcome === 'safe') {
          soundManager.playTowerStepSafe(level);
          setFloorsCleared(level);
          if (level >= TOWER_TOTAL_FLOORS) {
            settleRound('SUMMIT_MAX', level, activeBet);
          } else {
            setPhase('FLOOR_DECISION');
          }
        } else {
          settleRound('TRAP_LOSS', floorsCleared, activeBet);
        }
      }, 240);
    },
    [activeBet, currentFloor, floorsCleared, phase, plan, settleRound]
  );

  const handleContinueClimbing = useCallback(() => {
    if (phase !== 'FLOOR_DECISION') return;
    soundManager.playButtonClick();
    setPhase('CLIMBING');
  }, [phase]);

  const handleCollectWinnings = useCallback(() => {
    if ((phase !== 'FLOOR_DECISION' && phase !== 'CLIMBING') || floorsCleared <= 0) return;
    soundManager.playButtonClick();
    settleRound('COLLECTED', floorsCleared, activeBet);
  }, [activeBet, floorsCleared, phase, settleRound]);

  const handleResetToSetup = useCallback(() => {
    soundManager.playButtonClick();
    setShowCelebration(false);
    setErrorMsg(null);
    setFloorsCleared(0);
    setChosenTiles({});
    setRevealingTile(null);
    setLastOutcome(null);
    setPhase('SETUP');
  }, []);

  const handleSafeExit = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    // Auto-collect if player has already cleared floors and exits mid-climb
    if (isRoundActive && floorsCleared > 0) {
      settleRound('COLLECTED', floorsCleared, activeBet);
    }
    soundManager.playButtonClick();
    onBackToLobby();
  }, [activeBet, floorsCleared, isRoundActive, onBackToLobby, settleRound]);

  const adjustBet = (value: number) => {
    const clamped = Math.max(
      TOWER_MIN_BET,
      Math.min(TOWER_MAX_BET, Math.min(Math.max(TOWER_MIN_BET, balance), Math.round(value)))
    );
    setBetInput(clamped);
    setErrorMsg(null);
  };

  const toggleMute = () => {
    const nextSfxEnabled = muted;
    soundManager.updateSettings({ sfxEnabled: nextSfxEnabled });
    storageManager.saveSoundSettings(soundManager.getSettings());
    setMuted(!nextSfxEnabled);
  };

  const progressPct = (floorsCleared / TOWER_TOTAL_FLOORS) * 100;

  return (
    <div className="min-h-screen w-full bg-[#060912] text-white overflow-x-hidden pb-10">
      <CoinCelebration active={showCelebration} onComplete={() => setShowCelebration(false)} />

      {/* Top Header */}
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
                <Building2 className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
                <h1 className="font-serif font-bold text-sm sm:text-lg tracking-wide text-amber-100 truncate">
                  Royal Tower Climber
                </h1>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400 leading-none mt-0.5">
                10-Floor Sovereign Spire · 2 Safe / 1 Trap · 95.0% RTP · Up to 54.78×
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

      <main className="max-w-6xl mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
        {errorMsg && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* ==================== VERTICAL 10-FLOOR TOWER SPIRE ==================== */}
          <section className="lg:col-span-7 rounded-2xl border border-amber-500/25 bg-gradient-to-b from-[#11192c] via-[#0b1120] to-[#080c16] p-3 sm:p-5 shadow-2xl relative overflow-hidden">
            {/* Ambient Illuminated Tower Progress Beam */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-amber-500/15 via-emerald-500/5 to-transparent transition-all duration-500"
              style={{ height: `${Math.max(8, progressPct)}%` }}
            />

            {/* Tower Top Telemetry Strip */}
            <div className="relative z-10 flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-serif font-bold text-sm sm:text-base text-amber-100 truncate">
                  {isRoundActive
                    ? `Floor ${Math.min(currentFloor, TOWER_TOTAL_FLOORS)} — ${TOWER_FLOOR_NAMES[Math.min(currentFloor, TOWER_TOTAL_FLOORS) - 1]}`
                    : isRoundSettled
                      ? lastOutcome?.outcome === 'TRAP_LOSS'
                        ? 'Tower Layout Revealed'
                        : 'Ascent Complete!'
                      : '10-Level Sovereign Spire'}
                </span>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200 shrink-0">
                {floorsCleared}/{TOWER_TOTAL_FLOORS} Cleared
              </span>
            </div>

            {/* 10 Floors: Level 10 (Top) -> Level 1 (Bottom) */}
            <div className="relative z-10 space-y-1.5">
              {floorsTopDown.map((floor) => {
                const isCleared = floor.level <= floorsCleared;
                const isActive =
                  (phase === 'CLIMBING' || phase === 'FLOOR_DECISION') &&
                  floor.level === currentFloor;
                const isRevealingFloor =
                  phase === 'REVEALING' && revealingTile?.level === floor.level;
                const pickedIndex = chosenTiles[floor.level];
                const isFailedFloor =
                  phase === 'SETTLED_LOSS' &&
                  pickedIndex !== undefined &&
                  floor.tiles[pickedIndex] === 'trap';

                return (
                  <div
                    key={floor.level}
                    className={`grid grid-cols-[54px_1fr_64px] sm:grid-cols-[72px_1fr_82px] items-center gap-1.5 sm:gap-2.5 px-2 py-1 rounded-xl border transition-all ${
                      isActive
                        ? 'border-amber-400/70 bg-amber-500/12 shadow-[0_0_20px_rgba(251,191,36,0.18)]'
                        : isFailedFloor
                          ? 'border-rose-500/60 bg-rose-950/35'
                          : isCleared
                            ? 'border-emerald-400/35 bg-emerald-950/25'
                            : 'border-white/5 bg-white/[0.02]'
                    }`}
                  >
                    {/* Floor Level Label */}
                    <div className="flex items-center gap-1 min-w-0">
                      <span
                        className={`text-[11px] sm:text-xs font-mono font-bold ${
                          isActive
                            ? 'text-amber-300'
                            : isCleared
                              ? 'text-emerald-300'
                              : isFailedFloor
                                ? 'text-rose-300'
                                : 'text-slate-400'
                        }`}
                      >
                        L{floor.level}
                      </span>
                      {floor.level === 10 && (
                        <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                    </div>

                    {/* 3 Tiles */}
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      {([0, 1, 2] as const).map((tileIdx) => {
                        const outcome = floor.tiles[tileIdx];
                        const isPicked = pickedIndex === tileIdx;
                        const isCurrentlyRevealing =
                          isRevealingFloor && revealingTile?.tileIndex === tileIdx;
                        const revealFull = isRoundSettled || isCleared || isPicked;
                        const clickable = isActive;

                        let tileStyle =
                          'bg-[#131b2e] border-white/10 text-slate-400';

                        if (clickable) {
                          tileStyle =
                            'bg-gradient-to-b from-amber-500/20 to-amber-900/20 border-amber-400/55 hover:border-amber-300 hover:bg-amber-400/25 text-amber-200 shadow-sm cursor-pointer active:scale-[0.98]';
                        } else if (isCurrentlyRevealing) {
                          tileStyle =
                            'bg-amber-400/30 border-amber-200 text-amber-100 animate-pulse';
                        } else if (revealFull) {
                          if (outcome === 'safe') {
                            tileStyle = isPicked
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 animate-tower-ascend'
                              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300/70';
                          } else {
                            tileStyle = isPicked
                              ? 'bg-rose-600/35 border-rose-400 text-rose-200 shadow-[0_0_16px_rgba(244,63,94,0.4)]'
                              : 'bg-rose-950/40 border-rose-500/30 text-rose-400/75';
                          }
                        }

                        return (
                          <button
                            key={tileIdx}
                            type="button"
                            disabled={!clickable}
                            onClick={() => handleSelectTile(floor.level, tileIdx)}
                            aria-label={`Floor ${floor.level} tile ${tileIdx + 1}`}
                            className={`h-9 sm:h-10 rounded-lg border flex items-center justify-center gap-1 transition-all select-none ${tileStyle}`}
                          >
                            {revealFull ? (
                              outcome === 'safe' ? (
                                <>
                                  <ShieldCheck
                                    className={`w-4 h-4 ${isPicked ? 'text-emerald-300' : 'text-emerald-400/65'}`}
                                  />
                                  <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wider">
                                    {isPicked ? 'Safe' : 'Clear'}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Flame
                                    className={`w-4 h-4 ${isPicked ? 'text-rose-300' : 'text-rose-400/70'}`}
                                  />
                                  <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wider">
                                    Trap
                                  </span>
                                </>
                              )
                            ) : clickable ? (
                              <span className="text-[11px] font-bold tracking-wider uppercase">
                                Step
                              </span>
                            ) : (
                              <span className="w-1.5 h-1.5 rounded-full bg-white/15" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Exact Multiplier */}
                    <div className="text-right font-mono">
                      <span
                        className={`text-[11px] sm:text-xs font-bold ${
                          isActive
                            ? 'text-amber-300'
                            : isCleared
                              ? 'text-emerald-300'
                              : floor.level === 10
                                ? 'text-amber-200'
                                : 'text-slate-400'
                        }`}
                      >
                        {formatTowerMultiplier(floor.multiplier)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ==================== RIGHT CONTROL & DECISION PANEL ==================== */}
          <aside className="lg:col-span-5 space-y-4">
            {/* Active Climb Status / Decision Card */}
            <div className="rounded-2xl border border-amber-500/25 bg-[#0c1220] p-4 sm:p-5 shadow-xl space-y-4">
              {/* Live Payout Metrics */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Current Payout
                  </div>
                  <div className="font-mono font-bold text-lg sm:text-xl text-emerald-300 mt-0.5">
                    {isRoundActive || phase === 'SETTLED_WIN'
                      ? `${currentPayout.toLocaleString()} c`
                      : '0 c'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {floorsCleared > 0 ? formatTowerMultiplier(currentMultiplier) : 'Floor 0'}
                  </div>
                </div>

                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    {currentFloor <= TOWER_TOTAL_FLOORS ? `Next (Floor ${currentFloor})` : 'Summit Max'}
                  </div>
                  <div className="font-mono font-bold text-lg sm:text-xl text-amber-300 mt-0.5">
                    {isRoundActive
                      ? `${nextPayout.toLocaleString()} c`
                      : `${calculateTowerGrossPayout(betInput, 1).toLocaleString()} c`}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {isRoundActive
                      ? formatTowerMultiplier(nextMultiplier)
                      : formatTowerMultiplier(getTowerMultiplier(1))}
                  </div>
                </div>
              </div>

              {/* Outcome Banner on Settled */}
              {isRoundSettled && lastOutcome && (
                <div
                  className={`rounded-xl border p-3.5 text-center ${
                    lastOutcome.outcome === 'TRAP_LOSS'
                      ? 'bg-rose-500/15 border-rose-400/45'
                      : 'bg-emerald-500/15 border-emerald-400/50'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2">
                    {lastOutcome.outcome !== 'TRAP_LOSS' ? (
                      <Trophy className="w-5 h-5 text-amber-300" />
                    ) : (
                      <Flame className="w-5 h-5 text-rose-400" />
                    )}
                    <span className="font-serif font-bold text-base text-white">
                      {lastOutcome.outcome === 'SUMMIT_MAX'
                        ? 'Royal Crown Summit Conquered!'
                        : lastOutcome.outcome === 'COLLECTED'
                          ? `Collected at Floor ${lastOutcome.floorsCleared}`
                          : `Trap Triggered on Floor ${lastOutcome.floorsCleared + 1}`}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-center gap-4 text-xs font-mono">
                    <span className="text-slate-300">
                      Payout:{' '}
                      <strong className={lastOutcome.grossPayout > 0 ? 'text-emerald-300' : 'text-slate-400'}>
                        +{lastOutcome.grossPayout.toLocaleString()} c
                      </strong>
                    </span>
                    <span className="text-slate-300">
                      Net:{' '}
                      <strong className={lastOutcome.netProfit >= 0 ? 'text-amber-300' : 'text-rose-400'}>
                        {lastOutcome.netProfit >= 0 ? '+' : ''}
                        {lastOutcome.netProfit.toLocaleString()} c
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Decision Controls during active climb */}
              {phase === 'FLOOR_DECISION' && (
                <div className="space-y-2.5">
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>
                      Floor {floorsCleared} cleared! Collect{' '}
                      <strong className="font-mono">{currentPayout.toLocaleString()} c</strong> now or
                      climb to Floor {currentFloor} for{' '}
                      <strong className="font-mono">{formatTowerMultiplier(nextMultiplier)}</strong>.
                    </span>
                  </div>
                  <button
                    onClick={handleCollectWinnings}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-400 via-emerald-300 to-teal-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 hover:brightness-110 shadow-lg transition-all cursor-pointer"
                  >
                    <Coins className="w-4 h-4" />
                    Collect Winnings ({currentPayout.toLocaleString()} Coins)
                  </button>
                  <button
                    onClick={handleContinueClimbing}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 text-amber-200 font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                    Continue to Floor {currentFloor} ({formatTowerMultiplier(nextMultiplier)})
                  </button>
                </div>
              )}

              {phase === 'CLIMBING' && (
                <div className="space-y-2.5">
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-200">
                    Choose one of the 3 stone tiles on <strong>Floor {currentFloor}</strong> (2 Safe · 1 Trap).
                  </div>
                  {floorsCleared > 0 && (
                    <button
                      onClick={handleCollectWinnings}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-400 via-emerald-300 to-teal-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 hover:brightness-110 shadow-lg transition-all cursor-pointer"
                    >
                      <Coins className="w-4 h-4" />
                      Collect {currentPayout.toLocaleString()} Coins ({formatTowerMultiplier(currentMultiplier)})
                    </button>
                  )}
                </div>
              )}

              {/* Bet Setup Controls (SETUP or SETTLED) */}
              {(phase === 'SETUP' || isRoundSettled) && (
                <div className="space-y-3 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                      <span className="font-semibold text-slate-200">Climb Wager</span>
                      <span className="font-mono text-[11px]">
                        Min {TOWER_MIN_BET} · Max {TOWER_MAX_BET.toLocaleString()}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={TOWER_MIN_BET}
                        max={TOWER_MAX_BET}
                        step={10}
                        value={betInput}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          setBetInput(Number.isNaN(parsed) ? TOWER_MIN_BET : Math.max(0, parsed));
                          setErrorMsg(null);
                        }}
                        className="flex-1 min-w-0 bg-black/50 border border-white/15 focus:border-amber-400 rounded-xl px-3.5 py-2.5 font-mono font-bold text-sm text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => adjustBet(Math.floor(betInput / 2))}
                        className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 cursor-pointer"
                      >
                        ½
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustBet(betInput * 2)}
                        className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 cursor-pointer"
                      >
                        2×
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustBet(Math.min(balance, TOWER_MAX_BET))}
                        className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-amber-300 cursor-pointer"
                      >
                        Max
                      </button>
                    </div>
                  </div>

                  {/* Quick Bet Chips */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {TOWER_QUICK_BETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          soundManager.playButtonClick();
                          setBetInput(amt);
                          setErrorMsg(null);
                        }}
                        className={`py-1.5 rounded-lg border font-mono text-xs font-bold transition-colors cursor-pointer ${
                          betInput === amt
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {amt}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={handleStartClimb}
                      disabled={balance < TOWER_MIN_BET}
                      className={`flex-1 py-3 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                        balance >= TOWER_MIN_BET
                          ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 shadow-[0_4px_20px_rgba(251,191,36,0.28)]'
                          : 'bg-white/10 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {isRoundSettled ? <RotateCcw className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      {isRoundSettled ? `Climb Again (${betInput.toLocaleString()} c)` : `Start Climb (${betInput.toLocaleString()} c)`}
                    </button>
                    {isRoundSettled && (
                      <button
                        onClick={handleResetToSetup}
                        className="px-3.5 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Session Stats Summary */}
            <div className="rounded-2xl border border-white/10 bg-[#0c1220] p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Tower Expedition Stats
                </h3>
                <span className="text-[11px] font-mono text-emerald-300">95.0% Exact RTP</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 text-center">
                  <div className="text-[10px] text-slate-400 uppercase">Climbs</div>
                  <div className="font-mono font-bold text-sm text-white mt-0.5">{stats.roundsPlayed}</div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 text-center">
                  <div className="text-[10px] text-slate-400 uppercase">Best Floor</div>
                  <div className="font-mono font-bold text-sm text-amber-300 mt-0.5">
                    L{stats.highestFloor}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 text-center">
                  <div className="text-[10px] text-slate-400 uppercase">Top Win</div>
                  <div className="font-mono font-bold text-sm text-emerald-300 mt-0.5">
                    {stats.biggestPayout.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* History & Statistics Modal */}
      {showHistory && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[85vh] rounded-2xl border border-amber-500/30 bg-[#0b101d] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-amber-400" />
                <h3 className="font-serif font-bold text-lg text-white">Tower Climber History & Stats</h3>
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
                  <div className="text-[10px] uppercase text-slate-400">Climbs</div>
                  <div className="font-mono font-bold text-base text-white mt-0.5">{stats.roundsPlayed}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase text-slate-400">Win Rate</div>
                  <div className="font-mono font-bold text-base text-emerald-300 mt-0.5">
                    {stats.winRate.toFixed(1)}%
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
                  <div className="text-[10px] uppercase text-slate-400">Highest Floor</div>
                  <div className="font-mono font-bold text-base text-amber-300 mt-0.5">
                    Floor {stats.highestFloor}
                  </div>
                </div>
              </div>

              {history.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  No tower climbs recorded yet. Start your first ascent!
                </p>
              ) : (
                <div className="space-y-2">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white">
                          {item.outcome === 'SUMMIT_MAX'
                            ? 'Summit Floor 10!'
                            : item.outcome === 'COLLECTED'
                              ? `Collected Floor ${item.floorsCleared}`
                              : `Trap on Floor ${item.floorsCleared + 1}`}
                        </div>
                        <div className="text-slate-400 mt-0.5 font-mono">
                          Wager: {item.bet.toLocaleString()} c
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono">
                        <div
                          className={
                            item.grossPayout > 0 ? 'font-bold text-emerald-300' : 'text-rose-400'
                          }
                        >
                          {item.grossPayout > 0
                            ? `+${item.grossPayout.toLocaleString()} c`
                            : `-${item.bet.toLocaleString()} c`}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {item.grossPayout > 0 ? formatTowerMultiplier(item.finalMultiplier) : 'Trap'}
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
        gameId="tower_climber"
        isOpen={showRules}
        onClose={() => setShowRules(false)}
      />
    </div>
  );
};
