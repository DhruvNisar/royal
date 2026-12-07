import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Volume2,
  VolumeX,
  History,
  Trophy,
  Eye,
  Flag,
  Video,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  Play,
  Lock,
  Clock,
  ChevronDown,
  ChevronUp,
  Award,
  RefreshCw,
  AlertTriangle,
  Crown,
} from 'lucide-react';
import {
  MarbleCameraMode,
  MarbleGameMode,
  MarbleId,
  MarbleLiveStanding,
  MarbleRacePhase,
  MarbleRaceRecord,
  MarbleTrackId,
} from '../../types';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { InGameRuleDrawer } from '../../components/common/InGameRuleDrawer';
import { CoinCelebration } from '../../components/common/CoinCelebration';
import { MARBLE_IDS, MARBLE_PROFILES, PHYSICS_CONFIG } from './physicsConfig';
import { MARBLE_TRACKS, TRACK_LIST } from './trackBuilder';
import { MarbleRaceEngine, RaceCompletionSummary, SimulationEvent } from './raceEngine';
import {
  BASELINE_CALIBRATION,
  TrackCalibrationData,
  calculateGrossPayout,
  calculateMarbleStats,
  calculatePodiumOdds,
  computeTrackOdds,
  evaluatePodiumOutcome,
  loadMarbleHistory,
  runLiveCalibrationBatch,
  saveMarbleRace,
  validateMarbleBet,
} from './oddsCalibration';
import {
  computeSeedCommitment,
  generateCryptoRaceSeed,
  generateRaceId,
} from './seededRng';
import { RaceCanvasRenderer } from './RaceCanvasRenderer';
import { TrackMiniPreview } from './TrackMiniPreview';
import { MarbleHistoryModal } from './MarbleHistoryModal';

interface MarbleGrandPrixGameProps {
  onBackToLobby: () => void;
  onUpdateProfile?: () => void;
}

const TOURNAMENT_TRACKS: MarbleTrackId[] = ['neon_city', 'ice_mountain', 'space_circuit'];
const TOURNAMENT_POINTS = [10, 6, 4, 3, 2, 1, 0, 0];

interface LockedBetSnapshot {
  raceId: string;
  mode: MarbleGameMode;
  trackId: MarbleTrackId;
  seed: string;
  seedCommitment: string;
  selectedMarble: MarbleId | null;
  podiumPicks: [MarbleId, MarbleId, MarbleId] | null;
  stake: number;
  acceptedOdds: number;
  podiumTiers: ReturnType<typeof calculatePodiumOdds> | null;
  oddsSnapshot: Record<string, number>;
}

interface SettlementDisplay {
  status: 'won' | 'lost' | 'void_refund' | 'spectator';
  headline: string;
  subline: string;
  grossPayout: number;
  stake: number;
  netProfit: number;
  lockedOdds: number;
  summary: RaceCompletionSummary;
  seed: string;
  seedCommitment: string;
  raceId: string;
}

export const MarbleGrandPrixGame: React.FC<MarbleGrandPrixGameProps> = ({
  onBackToLobby,
  onUpdateProfile,
}) => {
  // Wallet & sound state synced with ROYAL ACE storage
  const [balance, setBalance] = useState<number>(() => storageManager.getProfile().coins);
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => soundManager.getSettings().sfxEnabled);
  const [showRules, setShowRules] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);

  // Game mode & lobby selection state
  const [mode, setMode] = useState<MarbleGameMode>('classic');
  const [trackId, setTrackId] = useState<MarbleTrackId>('neon_city');
  const [phase, setPhase] = useState<MarbleRacePhase>('lobby');
  const [selectedMarble, setSelectedMarble] = useState<MarbleId>('ruby');
  const [podiumPicks, setPodiumPicks] = useState<[MarbleId, MarbleId, MarbleId]>([
    'ruby',
    'sapphire',
    'golden',
  ]);
  const [activePodiumSlot, setActivePodiumSlot] = useState<0 | 1 | 2>(0);
  const [betAmount, setBetAmount] = useState<number>(100);
  const [betError, setBetError] = useState<string | null>(null);

  // Betting lobby countdown (optional auto-start when armed, plus instant Start Race button)
  const [lobbyCountdown, setLobbyCountdown] = useState<number>(PHYSICS_CONFIG.BETTING_COUNTDOWN_SEC);
  const [countdownPaused, setCountdownPaused] = useState<boolean>(true);
  const [raceCountdownValue, setRaceCountdownValue] = useState<number | 'GO' | null>(null);

  // Pre-race deterministic seed + commitment hash (commitment visible pre-lock; raw seed revealed post-race)
  const [pendingSeed, setPendingSeed] = useState<string>(() => generateCryptoRaceSeed());
  const pendingCommitment = useMemo(
    () => computeSeedCommitment(pendingSeed, trackId),
    [pendingSeed, trackId]
  );

  // Calibration state (initialized from real 720-race Matter.js dataset; supports live refinement)
  const [calibrationMap, setCalibrationMap] = useState<
    Record<MarbleTrackId, TrackCalibrationData>
  >(() => ({ ...BASELINE_CALIBRATION }));
  const [isCalibrating, setIsCalibrating] = useState(false);

  // Active Matter.js engine + live broadcast HUD
  const [engine, setEngine] = useState<MarbleRaceEngine | null>(null);
  const engineRef = useRef<MarbleRaceEngine | null>(null);
  const [liveStandings, setLiveStandings] = useState<MarbleLiveStanding[]>([]);
  const [raceElapsedMs, setRaceElapsedMs] = useState<number>(0);
  const [cameraMode, setCameraMode] = useState<MarbleCameraMode>('auto');
  const [zoom, setZoom] = useState<number>(1.0);
  const [mobileBoardOpen, setMobileBoardOpen] = useState<boolean>(false);

  // Settlement & persistent history
  const [settlement, setSettlement] = useState<SettlementDisplay | null>(null);
  const [history, setHistory] = useState<MarbleRaceRecord[]>(() => loadMarbleHistory());
  const stats = useMemo(() => calculateMarbleStats(history), [history]);

  // Tournament Cup state (3-race Grand Prix series)
  const [tournamentRound, setTournamentRound] = useState<number>(0); // 0, 1, 2
  const [tournamentPoints, setTournamentPoints] = useState<Record<MarbleId, number>>(() => {
    const init = {} as Record<MarbleId, number>;
    for (const id of MARBLE_IDS) init[id] = 0;
    return init;
  });
  const [tournamentComplete, setTournamentComplete] = useState<boolean>(false);

  // Atomic bet/settlement guards so a race can NEVER double-deduct or double-settle
  const lockedBetRef = useRef<LockedBetSnapshot | null>(null);
  const betEscrowedRef = useRef<boolean>(false);
  const settledRaceIdRef = useRef<string | null>(null);
  const lastCollisionSfxTsRef = useRef<number>(0);

  const currentTrack = MARBLE_TRACKS[trackId];
  const currentCalibration = calibrationMap[trackId];
  const trackOdds = useMemo(() => computeTrackOdds(currentCalibration), [currentCalibration]);
  const podiumTiers = useMemo(
    () => calculatePodiumOdds(trackOdds, podiumPicks),
    [trackOdds, podiumPicks]
  );

  const activeSelectedMarbles = useMemo<MarbleId[]>(() => {
    if (mode === 'spectator') return [];
    if (mode === 'podium') return [...podiumPicks];
    return [selectedMarble];
  }, [mode, podiumPicks, selectedMarble]);

  const potentialGrossPayout = useMemo(() => {
    if (mode === 'spectator') return 0;
    if (mode === 'podium') {
      return calculateGrossPayout(betAmount, podiumTiers.exactTrifectaOdds);
    }
    return calculateGrossPayout(betAmount, trackOdds[selectedMarble].decimalOdds);
  }, [mode, betAmount, podiumTiers, trackOdds, selectedMarble]);

  const syncBalance = useCallback(() => {
    const fresh = storageManager.getProfile().coins;
    setBalance(fresh);
    onUpdateProfile?.();
  }, [onUpdateProfile]);

  const toggleAudio = () => {
    const next = !sfxEnabled;
    setSfxEnabled(next);
    const updated = { ...soundManager.getSettings(), sfxEnabled: next };
    soundManager.updateSettings(updated);
    storageManager.saveSoundSettings(updated);
  };

  // Safely refund any unsettled escrowed stake if user exits or unmounts mid-race
  const refundEscrowIfActive = useCallback(() => {
    const locked = lockedBetRef.current;
    if (betEscrowedRef.current && locked && locked.stake > 0 && settledRaceIdRef.current !== locked.raceId) {
      betEscrowedRef.current = false;
      settledRaceIdRef.current = locked.raceId;
      storageManager.executeTransaction(
        'refund',
        'marble_grand_prix',
        locked.stake,
        `Royal Marble Grand Prix (${locked.raceId}) — Early exit stake refund`
      );
      syncBalance();
    }
  }, [syncBalance]);

  useEffect(() => {
    return () => {
      refundEscrowIfActive();
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, [refundEscrowIfActive]);

  const handleExitClick = () => {
    soundManager.playButtonClick();
    refundEscrowIfActive();
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    onBackToLobby();
  };

  const handleSelectMarbleCard = (mId: MarbleId) => {
    if (phase !== 'lobby') return;
    soundManager.playButtonClick();
    setBetError(null);

    if (mode === 'podium') {
      setPodiumPicks((prev) => {
        const next: [MarbleId, MarbleId, MarbleId] = [...prev] as [MarbleId, MarbleId, MarbleId];
        const existingIdx = next.indexOf(mId);
        if (existingIdx !== -1 && existingIdx !== activePodiumSlot) {
          // Swap cleanly so duplicate picks are mathematically impossible
          next[existingIdx] = next[activePodiumSlot];
        }
        next[activePodiumSlot] = mId;
        return next;
      });
      setActivePodiumSlot((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
    } else {
      setSelectedMarble(mId);
    }
  };

  const handleModeChange = (nextMode: MarbleGameMode) => {
    if (phase !== 'lobby') return;
    soundManager.playButtonClick();
    setBetError(null);
    setMode(nextMode);
    if (nextMode === 'tournament') {
      setTournamentRound(0);
      setTournamentComplete(false);
      setTrackId(TOURNAMENT_TRACKS[0]);
      const freshPts = {} as Record<MarbleId, number>;
      for (const id of MARBLE_IDS) freshPts[id] = 0;
      setTournamentPoints(freshPts);
    }
  };

  const handleRunExtraCalibration = () => {
    if (phase !== 'lobby' || isCalibrating) return;
    soundManager.playButtonClick();
    setIsCalibrating(true);
    // Yield a frame so button state updates cleanly, then run 24 genuine Matter.js races
    setTimeout(() => {
      const batchSeed = generateCryptoRaceSeed().slice(0, 12);
      const updated = runLiveCalibrationBatch(currentCalibration, 24, `LIVE-${batchSeed}`);
      setCalibrationMap((prev) => ({ ...prev, [trackId]: updated }));
      setIsCalibrating(false);
    }, 30);
  };

  // Start Race: Validate -> Lock Bet & Odds -> Spawn Deterministic Matter.js Engine -> 3-2-1-GO -> Gate Open
  const startRaceFlow = useCallback(() => {
    if (phase !== 'lobby') return;

    const isSpectator = mode === 'spectator';
    const currentCoins = storageManager.getProfile().coins;
    const validation = validateMarbleBet(betAmount, currentCoins, {
      isSpectator,
      podiumPicks: mode === 'podium' ? podiumPicks : undefined,
    });

    if (!validation.valid) {
      setBetError(validation.error ?? 'Invalid wager.');
      return;
    }

    setBetError(null);
    setSettlement(null);
    setShowCelebration(false);
    setRaceElapsedMs(0);

    const raceId = generateRaceId();
    const seed = pendingSeed;
    const commitment = pendingCommitment;

    // Single atomic bet deduction
    const stake = isSpectator ? 0 : betAmount;
    if (stake > 0) {
      const desc =
        mode === 'podium'
          ? `Royal Marble Grand Prix Podium (${MARBLE_TRACKS[trackId].name})`
          : `Royal Marble Grand Prix #${MARBLE_PROFILES[selectedMarble].number} ${MARBLE_PROFILES[selectedMarble].name} (${MARBLE_TRACKS[trackId].name})`;
      const tx = storageManager.executeTransaction('bet', 'marble_grand_prix', stake, desc);
      if (!tx) {
        setBetError('Insufficient balance for this wager.');
        syncBalance();
        return;
      }
      betEscrowedRef.current = true;
      syncBalance();
    } else {
      betEscrowedRef.current = false;
    }

    // Freeze accepted odds snapshot before simulation starts
    const oddsSnapshot: Record<string, number> = {};
    for (const id of MARBLE_IDS) {
      oddsSnapshot[id] = trackOdds[id].decimalOdds;
    }
    const acceptedOdds = isSpectator
      ? 0
      : mode === 'podium'
        ? podiumTiers.exactTrifectaOdds
        : trackOdds[selectedMarble].decimalOdds;

    lockedBetRef.current = {
      raceId,
      mode,
      trackId,
      seed,
      seedCommitment: commitment,
      selectedMarble: mode === 'classic' || mode === 'tournament' ? selectedMarble : null,
      podiumPicks: mode === 'podium' ? [...podiumPicks] as [MarbleId, MarbleId, MarbleId] : null,
      stake,
      acceptedOdds,
      podiumTiers: mode === 'podium' ? { ...podiumTiers } : null,
      oddsSnapshot,
    };
    settledRaceIdRef.current = null;

    // Dispose any previous engine cleanly and create fresh Matter.js world
    if (engineRef.current) {
      engineRef.current.dispose();
    }
    const nextEngine = new MarbleRaceEngine(trackId, seed, { recordTrails: true });
    engineRef.current = nextEngine;
    setEngine(nextEngine);
    setLiveStandings(nextEngine.getLiveStandings());

    // Enter Betting Locked -> Countdown 3-2-1-GO -> Racing
    setPhase('betting_locked');
    soundManager.playButtonClick();

    setTimeout(() => {
      setPhase('countdown');
      setRaceCountdownValue(3);
      soundManager.playMarbleCountdown(false);
    }, 350);

    setTimeout(() => {
      setRaceCountdownValue(2);
      soundManager.playMarbleCountdown(false);
    }, 1050);

    setTimeout(() => {
      setRaceCountdownValue(1);
      soundManager.playMarbleCountdown(false);
    }, 1750);

    setTimeout(() => {
      setRaceCountdownValue('GO');
      soundManager.playMarbleCountdown(true);
      soundManager.playMarbleGateOpen();
      nextEngine.openStartGate();
      setPhase('racing');
    }, 2450);

    setTimeout(() => {
      setRaceCountdownValue(null);
    }, 3150);
  }, [
    phase,
    mode,
    betAmount,
    podiumPicks,
    pendingSeed,
    pendingCommitment,
    trackId,
    selectedMarble,
    trackOdds,
    podiumTiers,
    syncBalance,
  ]);

  // Optional lobby auto-countdown timer when user unpauses auto-start
  useEffect(() => {
    if (phase !== 'lobby' || countdownPaused) return;
    if (lobbyCountdown <= 0) {
      startRaceFlow();
      return;
    }
    const timer = setTimeout(() => setLobbyCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase, countdownPaused, lobbyCountdown, startRaceFlow]);

  // Throttled live HUD telemetry from Canvas renderer
  const handleHudTick = useCallback((standings: MarbleLiveStanding[], elapsedMs: number) => {
    setLiveStandings(standings);
    setRaceElapsedMs(elapsedMs);
  }, []);

  // Audio playback triggered by real Matter.js collision/boost/elimination/finish events
  const handleSimEvents = useCallback((events: SimulationEvent[]) => {
    const now = performance.now();
    for (const ev of events) {
      if (ev.type === 'collision') {
        if (now - lastCollisionSfxTsRef.current > 85) {
          lastCollisionSfxTsRef.current = now;
          soundManager.playMarbleCollide(ev.intensity ?? 0.5);
        }
      } else if (ev.type === 'boost') {
        soundManager.playMarbleBoost();
      } else if (ev.type === 'checkpoint') {
        soundManager.playMarbleCheckpoint();
      } else if (ev.type === 'eliminated') {
        soundManager.playMarbleEliminated();
      }
    }
  }, []);

  // Atomic Single Settlement when Matter.js race completes or voids
  const handleRaceComplete = useCallback(
    (summary: RaceCompletionSummary) => {
      const locked = lockedBetRef.current;
      if (!locked || settledRaceIdRef.current === locked.raceId) return;
      settledRaceIdRef.current = locked.raceId;
      betEscrowedRef.current = false;

      setPhase('finished');
      setLiveStandings(summary.standings);

      if (summary.photoFinishGapMs !== null) {
        soundManager.playMarblePhotoFinish();
      }

      let status: SettlementDisplay['status'] = 'spectator';
      let grossPayout = 0;
      let headline = 'RACE COMPLETE';
      let subline = '';
      let effectiveOdds = locked.acceptedOdds;

      if (locked.mode === 'spectator' || locked.stake === 0) {
        status = 'spectator';
        const winMarble = summary.finishingOrder[0]
          ? MARBLE_PROFILES[summary.finishingOrder[0]]
          : null;
        headline = summary.voided
          ? 'RACE VOIDED'
          : winMarble
            ? `#${winMarble.number} ${winMarble.name.toUpperCase()} WINS!`
            : 'RACE FINISHED';
        subline = summary.voided
          ? summary.voidReason ?? 'No marble crossed the finish line.'
          : 'Spectator broadcast complete — no coins wagered.';
      } else if (summary.voided) {
        // Void race protection: refund 100% of stake
        status = 'void_refund';
        grossPayout = locked.stake;
        storageManager.executeTransaction(
          'refund',
          'marble_grand_prix',
          locked.stake,
          `Royal Marble Grand Prix (${locked.raceId}) — Void race full refund`
        );
        headline = 'RACE VOIDED — FULL REFUND';
        subline = summary.voidReason ?? 'No marble crossed the finish line. Original stake refunded.';
        syncBalance();
      } else if (locked.mode === 'podium' && locked.podiumPicks && locked.podiumTiers) {
        const evalRes = evaluatePodiumOutcome(
          locked.podiumPicks,
          summary.finishingOrder,
          locked.stake,
          locked.podiumTiers
        );
        effectiveOdds = evalRes.multiplier;
        grossPayout = evalRes.grossPayout;

        if (grossPayout > 0) {
          status = 'won';
          storageManager.executeTransaction(
            'win',
            'marble_grand_prix',
            grossPayout,
            `Royal Marble Grand Prix Podium — ${evalRes.label} (${evalRes.multiplier.toFixed(2)}x)`
          );
          storageManager.incrementAchievementProgress('marble_first_win', 1);
          if (evalRes.tier === 'trifecta' || evalRes.tier === 'box') {
            storageManager.incrementAchievementProgress('marble_podium_master', 1);
          }
          headline = evalRes.label;
          subline = `Matched podium payout at ${evalRes.multiplier.toFixed(2)}x!`;
          if (evalRes.multiplier >= 10) soundManager.playBigWin();
          else soundManager.playWin();
          setShowCelebration(true);
        } else {
          status = 'lost';
          headline = 'PODIUM MISSED';
          subline = `Official Top 3: ${summary.finishingOrder
            .slice(0, 3)
            .map((id, i) => `${i + 1}. #${MARBLE_PROFILES[id].number} ${MARBLE_PROFILES[id].name}`)
            .join(' · ')}`;
          soundManager.playLoss();
        }
        storageManager.advanceQuestProgress('marble_grand_prix');
        syncBalance();
      } else if (locked.selectedMarble) {
        const winnerId = summary.finishingOrder[0];
        if (winnerId === locked.selectedMarble) {
          status = 'won';
          grossPayout = calculateGrossPayout(locked.stake, locked.acceptedOdds);
          storageManager.executeTransaction(
            'win',
            'marble_grand_prix',
            grossPayout,
            `Royal Marble Grand Prix Win — #${MARBLE_PROFILES[winnerId].number} ${MARBLE_PROFILES[winnerId].name} (${locked.acceptedOdds.toFixed(2)}x)`
          );
          storageManager.incrementAchievementProgress('marble_first_win', 1);
          headline = `#${MARBLE_PROFILES[winnerId].number} ${MARBLE_PROFILES[winnerId].name.toUpperCase()} WINS!`;
          subline = `Locked at ${locked.acceptedOdds.toFixed(2)}x — Gross Payout ${grossPayout.toLocaleString()} coins!`;
          if (locked.acceptedOdds >= 8) soundManager.playBigWin();
          else soundManager.playWin();
          setShowCelebration(true);
        } else {
          status = 'lost';
          const winProfile = winnerId ? MARBLE_PROFILES[winnerId] : null;
          headline = winProfile
            ? `#${winProfile.number} ${winProfile.name.toUpperCase()} TOOK THE CHECKERED FLAG`
            : 'RACE COMPLETE';
          subline = `Your pick #${MARBLE_PROFILES[locked.selectedMarble].number} ${MARBLE_PROFILES[locked.selectedMarble].name} finished ${
            summary.finishingOrder.includes(locked.selectedMarble)
              ? `#${summary.finishingOrder.indexOf(locked.selectedMarble) + 1}`
              : 'Eliminated'
          }.`;
          soundManager.playLoss();
        }
        storageManager.advanceQuestProgress('marble_grand_prix');
        syncBalance();
      }

      // Tournament mode F1-style points update
      if (locked.mode === 'tournament' && !summary.voided) {
        setTournamentPoints((prev) => {
          const next = { ...prev };
          summary.finishingOrder.forEach((mId, idx) => {
            next[mId] = (next[mId] ?? 0) + (TOURNAMENT_POINTS[idx] ?? 0);
          });
          return next;
        });
        if (tournamentRound >= TOURNAMENT_TRACKS.length - 1) {
          setTournamentComplete(true);
        }
      }

      const netProfit =
        status === 'spectator'
          ? 0
          : status === 'void_refund'
            ? 0
            : grossPayout - locked.stake;

      // Save full persistent race record
      const record: MarbleRaceRecord = {
        raceId: locked.raceId,
        trackId: locked.trackId,
        trackName: MARBLE_TRACKS[locked.trackId].name,
        mode: locked.mode,
        timestamp: Date.now(),
        seed: locked.seed,
        seedCommitment: locked.seedCommitment,
        oddsSnapshot: locked.oddsSnapshot,
        finishingOrder: summary.finishingOrder,
        finishingTimesMs: summary.finishingTimesMs,
        eliminatedMarbles: summary.eliminatedMarbles,
        selectedMarble: locked.selectedMarble,
        podiumPicks: locked.podiumPicks ?? undefined,
        betAmount: locked.stake,
        acceptedOdds: effectiveOdds,
        grossPayout,
        netProfit,
        settlementStatus: status,
        photoFinishGapMs: summary.photoFinishGapMs,
      };
      const updatedHistory = saveMarbleRace(record);
      setHistory(updatedHistory);

      setSettlement({
        status,
        headline,
        subline,
        grossPayout,
        stake: locked.stake,
        netProfit,
        lockedOdds: effectiveOdds,
        summary,
        seed: locked.seed,
        seedCommitment: locked.seedCommitment,
        raceId: locked.raceId,
      });
    },
    [syncBalance, tournamentRound]
  );

  const handleReturnToLobby = (advanceTournament = false) => {
    soundManager.playButtonClick();
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    setEngine(null);
    setSettlement(null);
    setShowCelebration(false);
    setLiveStandings([]);
    setRaceElapsedMs(0);
    setPendingSeed(generateCryptoRaceSeed());
    setLobbyCountdown(PHYSICS_CONFIG.BETTING_COUNTDOWN_SEC);

    if (mode === 'tournament' && advanceTournament) {
      if (tournamentRound < TOURNAMENT_TRACKS.length - 1) {
        const nextRound = tournamentRound + 1;
        setTournamentRound(nextRound);
        setTrackId(TOURNAMENT_TRACKS[nextRound]);
      } else {
        // Fresh 3-race cup
        setTournamentRound(0);
        setTournamentComplete(false);
        setTrackId(TOURNAMENT_TRACKS[0]);
        const resetPts = {} as Record<MarbleId, number>;
        for (const id of MARBLE_IDS) resetPts[id] = 0;
        setTournamentPoints(resetPts);
      }
    }

    setPhase('lobby');
  };

  const sortedTournamentStandings = useMemo(() => {
    return [...MARBLE_IDS]
      .map((id) => ({ id, points: tournamentPoints[id] ?? 0 }))
      .sort((a, b) => b.points - a.points);
  }, [tournamentPoints]);

  // Derived live HUD counters
  const activeCount = liveStandings.filter((s) => s.status === 'racing').length;
  const finishedCount = liveStandings.filter((s) => s.status === 'finished').length;
  const eliminatedCount = liveStandings.filter((s) => s.status === 'eliminated').length;
  const currentLeader = liveStandings[0] ?? null;

  return (
    <div className="min-h-[calc(100vh-4rem)] w-full max-w-full overflow-x-hidden bg-[#080b12] text-slate-100 pb-8">
      <CoinCelebration active={showCelebration} onComplete={() => setShowCelebration(false)} />
      <InGameRuleDrawer
        gameId="marble_grand_prix"
        isOpen={showRules}
        onClose={() => setShowRules(false)}
      />
      <MarbleHistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        history={history}
        stats={stats}
      />

      {/* Sub-Header Bar (relative z-20 beneath global ROYAL ACE Header) */}
      <div className="relative z-20 border-b border-amber-500/20 bg-[#0d111b]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleExitClick}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-400" />
              <span className="hidden xs:inline">Back</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-serif font-extrabold text-base sm:text-xl tracking-wide bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-200 bg-clip-text text-transparent truncate">
                  ROYAL MARBLE GRAND PRIX
                </h1>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                Real 60Hz Matter.js Rigid-Body Physics · 8 Marbles · 6 Circuits
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-mono font-bold text-amber-300">
              <span>{balance.toLocaleString()}</span>
              <span className="text-[10px] text-amber-400/80">COINS</span>
            </div>
            <button
              type="button"
              onClick={() => {
                soundManager.playButtonClick();
                setShowHistory(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors"
              title="Race History & Statistics"
            >
              <History className="w-4 h-4 text-amber-400" />
              <span className="hidden md:inline">History</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundManager.playButtonClick();
                setShowRules(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors"
              title="Game Rules & Payout Guide"
            >
              <BookOpen className="w-4 h-4 text-amber-400" />
              <span className="hidden md:inline">Rules</span>
            </button>
            <button
              type="button"
              onClick={toggleAudio}
              className="p-2.5 min-h-[40px] min-w-[40px] rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors flex items-center justify-center"
              aria-label={sfxEnabled ? 'Mute sound effects' : 'Unmute sound effects'}
            >
              {sfxEnabled ? (
                <Volume2 className="w-4 h-4 text-amber-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-4">
        {/* ============================================================ */}
        {/* PHASE 1: RACE LOBBY                                          */}
        {/* ============================================================ */}
        {phase === 'lobby' && (
          <div className="space-y-5">
            {/* Mode Selector Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-2xl bg-[#101522] border border-slate-800">
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                {(
                  [
                    { id: 'classic', label: 'Classic Race', icon: Flag, hint: 'Pick 1st' },
                    { id: 'podium', label: 'Podium Challenge', icon: Award, hint: '1st-2nd-3rd' },
                    { id: 'tournament', label: 'Grand Prix Cup', icon: Crown, hint: '3 Races' },
                    { id: 'spectator', label: 'Spectator', icon: Eye, hint: 'No Bet' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleModeChange(item.id)}
                      className={`flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all border ${
                        active
                          ? 'bg-gradient-to-r from-amber-500/25 to-yellow-500/15 border-amber-400/60 text-amber-200 shadow-lg shadow-amber-500/10'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-amber-400' : 'text-slate-500'}`} />
                      <span>{item.label}</span>
                      <span className="hidden md:inline text-[10px] opacity-70">({item.hint})</span>
                    </button>
                  );
                })}
              </div>

              {/* Pre-Race Commitment Hash + Calibration trigger */}
              <div className="flex items-center justify-between sm:justify-end gap-2 text-[11px]">
                <div
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 text-slate-400 font-mono"
                  title={`Local Seed Commitment (revealed after settlement): ${pendingCommitment}`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate max-w-[140px]">
                    Commit: {pendingCommitment.slice(0, 10)}…
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRunExtraCalibration}
                  disabled={isCalibrating}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition-colors disabled:opacity-50"
                  title="Run 24 more real headless Matter.js simulations to refine track odds"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isCalibrating ? 'animate-spin' : ''}`} />
                  <span>{isCalibrating ? 'Simulating…' : `N=${currentCalibration.sampleSize}`}</span>
                </button>
              </div>
            </div>

            {/* Tournament Cup Banner if in Tournament Mode */}
            {mode === 'tournament' && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-950/35 via-[#131826] to-amber-950/25 border border-amber-500/35 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-amber-300 font-serif font-bold text-sm">
                    <Crown className="w-4 h-4 text-amber-400" />
                    ROYAL GRAND PRIX CUP — RACE {tournamentRound + 1} OF {TOURNAMENT_TRACKS.length}
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    3-circuit championship ({TOURNAMENT_TRACKS.map((t) => MARBLE_TRACKS[t].name).join(' → ')}).
                    Points per race: 10 · 6 · 4 · 3 · 2 · 1.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {sortedTournamentStandings.slice(0, 4).map((entry, idx) => {
                    const mp = MARBLE_PROFILES[entry.id];
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-700/80 text-xs"
                      >
                        <span className="font-mono text-amber-400 font-bold">{idx + 1}.</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: mp.color }}
                        />
                        <span className="font-semibold text-slate-200">{mp.name}</span>
                        <span className="font-mono text-amber-300 font-bold">{entry.points}pt</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Main 2-Column Lobby Grid: Left (Track + 8 Marbles) / Right (Betting Slip) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 8 Columns: 6-Track Selector + 8 Marbles Grid */}
              <div className="lg:col-span-8 space-y-5 min-w-0">
                {/* 6 Track Maps Selector */}
                <section className="p-4 rounded-2xl bg-[#101522] border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-serif font-bold text-sm sm:text-base text-amber-200">
                        1. Select Circuit ({TRACK_LIST.length} Physical Tracks)
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        Every circuit features distinct friction, obstacles, gravity/boost zones &amp; calibrated odds
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      Active: <strong className="text-amber-300">{currentTrack.name}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {TRACK_LIST.map((trk) => {
                      const isSelected = trackId === trk.id;
                      const lockedByCup =
                        mode === 'tournament' && TOURNAMENT_TRACKS[tournamentRound] !== trk.id;
                      const obstacleCount =
                        trk.bumpers.length +
                        trk.rotators.length +
                        trk.movers.length +
                        trk.boostZones.length +
                        trk.gravityZones.length;

                      return (
                        <button
                          key={trk.id}
                          type="button"
                          disabled={lockedByCup}
                          onClick={() => {
                            soundManager.playButtonClick();
                            setTrackId(trk.id);
                          }}
                          className={`group text-left rounded-xl p-2.5 border transition-all flex flex-col gap-2 ${
                            isSelected
                              ? 'bg-[#171f33] border-amber-400/80 ring-1 ring-amber-400/40 shadow-lg shadow-amber-500/10'
                              : lockedByCup
                                ? 'bg-slate-900/40 border-slate-800/60 opacity-45 cursor-not-allowed'
                                : 'bg-[#0c101a] border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-11 h-16 rounded-lg overflow-hidden border border-slate-700/80 shrink-0 bg-slate-950">
                              <TrackMiniPreview track={trk} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-xs sm:text-sm text-white truncate">
                                {trk.name}
                              </div>
                              <div className="text-[10px] text-amber-300/90 font-medium truncate">
                                {trk.difficulty} · {trk.lengthMeters}m
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {obstacleCount} hazards · {trk.expectedDurationLabel}
                              </div>
                              {trk.eliminationZones.length > 0 && (
                                <div className="text-[10px] text-rose-400 font-semibold mt-0.5">
                                  Elimination pits active
                                </div>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Track Description Strip */}
                  <div className="p-3 rounded-xl bg-[#0b0f18] border border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="text-slate-300 leading-relaxed flex-1 min-w-[200px]">
                      <strong className="text-amber-300">{currentTrack.name}:</strong>{' '}
                      {currentTrack.description}
                    </p>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400 shrink-0">
                      <span>Avg Win: {(currentCalibration.avgWinMs / 1000).toFixed(1)}s</span>
                      <span>
                        Photo: {Math.round(currentCalibration.photoFinishRate * 100)}%
                      </span>
                    </div>
                  </div>
                </section>

                {/* 8 Marbles Selection Grid */}
                <section className="p-4 rounded-2xl bg-[#101522] border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-serif font-bold text-sm sm:text-base text-amber-200">
                        {mode === 'podium'
                          ? '2. Select Top 3 Podium Order (No Duplicates)'
                          : mode === 'spectator'
                            ? '2. Competing Marbles & Calibrated Odds'
                            : '2. Choose Your Winning Marble'}
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        Odds calibrated from {currentCalibration.sampleSize} real Matter.js races on{' '}
                        {currentTrack.name} (5% house edge)
                      </p>
                    </div>
                  </div>

                  {/* Podium Slot Selector Tabs if Podium Challenge */}
                  {mode === 'podium' && (
                    <div className="grid grid-cols-3 gap-2">
                      {([0, 1, 2] as const).map((slotIdx) => {
                        const pickId = podiumPicks[slotIdx];
                        const mp = MARBLE_PROFILES[pickId];
                        const isSlotActive = activePodiumSlot === slotIdx;
                        const medals = ['1ST PLACE', '2ND PLACE', '3RD PLACE'];
                        return (
                          <button
                            key={slotIdx}
                            type="button"
                            onClick={() => setActivePodiumSlot(slotIdx)}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              isSlotActive
                                ? 'bg-amber-500/15 border-amber-400 text-white'
                                : 'bg-[#0b0f18] border-slate-800 text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                              {medals[slotIdx]}
                            </div>
                            <div className="mt-1 flex items-center gap-2">
                              <span
                                className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black border border-white/30 shrink-0"
                                style={{ backgroundColor: mp.color, color: mp.textColor }}
                              >
                                {mp.number}
                              </span>
                              <span className="font-bold text-xs sm:text-sm truncate">
                                {mp.name}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* 8 Marble Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {MARBLE_IDS.map((mId) => {
                      const mp = MARBLE_PROFILES[mId];
                      const odds = trackOdds[mId];
                      const isClassicSelected =
                        mode !== 'podium' && mode !== 'spectator' && selectedMarble === mId;
                      const podiumSlotIdx =
                        mode === 'podium' ? podiumPicks.indexOf(mId) : -1;
                      const isHighlighted = isClassicSelected || podiumSlotIdx !== -1;

                      return (
                        <button
                          key={mId}
                          type="button"
                          disabled={mode === 'spectator'}
                          onClick={() => handleSelectMarbleCard(mId)}
                          className={`relative text-left rounded-xl p-3 border transition-all flex flex-col gap-2 ${
                            isHighlighted
                              ? 'bg-[#182136] border-amber-400 ring-1 ring-amber-400/40 shadow-lg shadow-amber-500/10'
                              : mode === 'spectator'
                                ? 'bg-[#0c101a] border-slate-800/80'
                                : 'bg-[#0c101a] border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          {podiumSlotIdx !== -1 && (
                            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black text-[10px]">
                              {podiumSlotIdx === 0 ? '1ST' : podiumSlotIdx === 1 ? '2ND' : '3RD'}
                            </span>
                          )}
                          {isClassicSelected && (
                            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black text-[10px]">
                              PICK
                            </span>
                          )}

                          {/* Marble Visual Sphere + Name */}
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-9 h-9 rounded-full flex items-center justify-center font-black text-sm shadow-inner border border-white/35 shrink-0"
                              style={{
                                background: `radial-gradient(circle at 32% 30%, ${mp.secondaryColor}, ${mp.color} 58%, #090d16 100%)`,
                                color: mp.textColor,
                                boxShadow: `0 0 12px ${mp.glowColor}`,
                              }}
                            >
                              {mp.number}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-white truncate">{mp.name}</div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {mp.specialty}
                              </div>
                            </div>
                          </div>

                          {/* Calibrated Odds + Win % */}
                          <div className="flex items-baseline justify-between pt-1 border-t border-slate-800/80">
                            <span className="font-mono font-black text-base text-amber-300">
                              {odds.decimalOdds.toFixed(2)}x
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {(odds.winProbability * 100).toFixed(1)}%
                            </span>
                          </div>

                          {/* Compact Stat Bars */}
                          <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[9px] text-slate-400">
                            <div>
                              <div className="flex justify-between">
                                <span>ACC</span>
                                <span className="text-slate-300">{mp.stats.acceleration}</span>
                              </div>
                              <div className="h-1 rounded-full bg-slate-800 overflow-hidden mt-0.5">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${mp.stats.acceleration}%`,
                                    backgroundColor: mp.color,
                                  }}
                                />
                              </div>
                            </div>
                            <div>
                              <div className="flex justify-between">
                                <span>MOM</span>
                                <span className="text-slate-300">{mp.stats.momentum}</span>
                              </div>
                              <div className="h-1 rounded-full bg-slate-800 overflow-hidden mt-0.5">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${mp.stats.momentum}%`,
                                    backgroundColor: mp.color,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Right 4 Columns: Betting Ticket & Launch Control */}
              <aside className="lg:col-span-4 space-y-4">
                <div className="p-4 sm:p-5 rounded-2xl bg-[#101522] border border-amber-500/35 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif font-bold text-base text-amber-200">
                      {mode === 'spectator' ? 'Broadcast Control' : 'Race Ticket'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setCountdownPaused((p) => !p);
                        if (lobbyCountdown <= 0) {
                          setLobbyCountdown(PHYSICS_CONFIG.BETTING_COUNTDOWN_SEC);
                        }
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition-colors ${
                        countdownPaused
                          ? 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                          : 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                      }`}
                      title="Toggle 15-second auto-start countdown"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {countdownPaused ? 'Auto: Off' : `Auto: ${lobbyCountdown}s`}
                    </button>
                  </div>

                  {/* Active Selection Summary */}
                  {mode === 'spectator' ? (
                    <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-300 space-y-1.5">
                      <div className="font-bold text-sky-300 flex items-center gap-1.5">
                        <Eye className="w-4 h-4" /> Spectator Mode Active
                      </div>
                      <p className="text-slate-400 leading-relaxed">
                        Watch all 8 marbles compete with full Matter.js rigid-body physics on{' '}
                        <strong className="text-slate-200">{currentTrack.name}</strong> without
                        wagering coins.
                      </p>
                    </div>
                  ) : mode === 'podium' ? (
                    <div className="space-y-2.5">
                      <div className="p-3 rounded-xl bg-[#0b0f18] border border-slate-800 space-y-2">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                          Predicted Podium Order
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          {podiumPicks.map((mId, idx) => {
                            const mp = MARBLE_PROFILES[mId];
                            return (
                              <div
                                key={`${idx}-${mId}`}
                                className="flex-1 flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 min-w-0"
                              >
                                <span className="font-mono text-[10px] font-bold text-amber-400">
                                  {idx + 1}.
                                </span>
                                <span
                                  className="w-4 h-4 rounded-full shrink-0"
                                  style={{ backgroundColor: mp.color }}
                                />
                                <span className="text-xs font-bold text-white truncate">
                                  {mp.name}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Clear Podium Challenge Payout Table */}
                      <div className="p-3 rounded-xl bg-[#0b0f18] border border-amber-500/25 text-xs space-y-1.5">
                        <div className="text-[10px] uppercase tracking-wider text-amber-400 font-bold">
                          Podium Payout Table
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-300">Exact 1st-2nd-3rd (Trifecta)</span>
                          <span className="font-mono font-bold text-amber-300">
                            {podiumTiers.exactTrifectaOdds.toFixed(2)}x
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Any-Order Top 3 (Box)</span>
                          <span className="font-mono font-semibold text-emerald-300">
                            {podiumTiers.boxTop3Odds.toFixed(2)}x
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Exact 1st &amp; 2nd (Exacta)</span>
                          <span className="font-mono font-semibold text-sky-300">
                            {podiumTiers.exactaTop2Odds.toFixed(2)}x
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Exact 1st Only Bonus</span>
                          <span className="font-mono font-semibold text-slate-300">
                            {podiumTiers.exactFirstOdds.toFixed(2)}x
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-[#0b0f18] border border-slate-800 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-11 h-11 rounded-full flex items-center justify-center font-black text-base border border-white/35 shrink-0"
                          style={{
                            background: `radial-gradient(circle at 32% 30%, ${MARBLE_PROFILES[selectedMarble].secondaryColor}, ${MARBLE_PROFILES[selectedMarble].color} 58%, #090d16 100%)`,
                            color: MARBLE_PROFILES[selectedMarble].textColor,
                          }}
                        >
                          {MARBLE_PROFILES[selectedMarble].number}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            Selected Winner
                          </div>
                          <div className="font-bold text-base text-white truncate">
                            #{MARBLE_PROFILES[selectedMarble].number}{' '}
                            {MARBLE_PROFILES[selectedMarble].name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {MARBLE_PROFILES[selectedMarble].specialty}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[10px] text-slate-400">Locked Odds</div>
                        <div className="font-mono font-black text-xl text-amber-300">
                          {trackOdds[selectedMarble].decimalOdds.toFixed(2)}x
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Bet Controls (hidden in Spectator Mode) */}
                  {mode !== 'spectator' && (
                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-slate-400 font-semibold">Wager Amount</span>
                          <span className="font-mono text-slate-400">
                            Balance: <strong className="text-amber-300">{balance.toLocaleString()}</strong>
                          </span>
                        </div>

                        <div className="grid grid-cols-5 gap-1.5 mb-2">
                          {PHYSICS_CONFIG.QUICK_BETS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => {
                                soundManager.playButtonClick();
                                setBetAmount(amt);
                                setBetError(null);
                              }}
                              className={`py-2 min-h-[40px] rounded-xl font-mono text-xs font-bold border transition-colors ${
                                betAmount === amt
                                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                  : 'bg-[#0b0f18] border-slate-800 text-slate-300 hover:border-slate-600'
                              }`}
                            >
                              {amt}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={PHYSICS_CONFIG.MIN_BET}
                            max={PHYSICS_CONFIG.MAX_BET}
                            step={10}
                            value={betAmount}
                            onChange={(e) => {
                              const val = Math.floor(Number(e.target.value));
                              setBetAmount(Number.isFinite(val) ? Math.max(0, val) : 0);
                              setBetError(null);
                            }}
                            className="flex-1 px-3 py-2.5 min-h-[44px] rounded-xl bg-[#0b0f18] border border-slate-700 text-white font-mono text-sm font-bold focus:outline-none focus:border-amber-400"
                            aria-label="Custom wager amount"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setBetAmount((prev) =>
                                Math.min(PHYSICS_CONFIG.MAX_BET, Math.max(PHYSICS_CONFIG.MIN_BET, prev * 2))
                              )
                            }
                            className="px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono font-bold text-slate-200"
                          >
                            2×
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setBetAmount(
                                Math.min(PHYSICS_CONFIG.MAX_BET, Math.max(PHYSICS_CONFIG.MIN_BET, balance))
                              )
                            }
                            className="px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono font-bold text-amber-300"
                          >
                            MAX
                          </button>
                        </div>
                      </div>

                      {/* Payout Preview */}
                      <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-500/30 flex items-center justify-between text-xs">
                        <div>
                          <div className="text-slate-400">
                            {mode === 'podium' ? 'Max Potential Gross (Trifecta)' : 'Potential Gross Payout'}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Includes original {betAmount.toLocaleString()} stake · Net +
                            {Math.max(0, potentialGrossPayout - betAmount).toLocaleString()}
                          </div>
                        </div>
                        <div className="font-mono font-black text-lg text-emerald-400">
                          {potentialGrossPayout.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  )}

                  {betError && (
                    <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{betError}</span>
                    </div>
                  )}

                  {/* Primary Action CTA */}
                  <button
                    type="button"
                    onClick={startRaceFlow}
                    className="w-full py-3.5 min-h-[52px] rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:from-amber-400 hover:to-amber-400 text-slate-950 font-black text-sm tracking-wide shadow-lg shadow-amber-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {mode === 'spectator' ? (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        WATCH LIVE RACE
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4" />
                        LOCK BET &amp; START RACE
                      </>
                    )}
                  </button>

                  <p className="text-[10px] text-slate-500 text-center leading-relaxed">
                    Virtual coins only · Local deterministic Matter.js physics simulation · Unfinished voided races are refunded 100%.
                  </p>
                </div>
              </aside>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* PHASES 2–5: LIVE RACE BROADCAST, COUNTDOWN & RESULTS         */}
        {/* ============================================================ */}
        {phase !== 'lobby' && (
          <div className="space-y-3">
            {/* Live Race Telemetry & Camera Control Strip */}
            <div className="p-2.5 sm:p-3 rounded-2xl bg-[#101522] border border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
              {/* Race Status Telemetry */}
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      phase === 'racing'
                        ? 'bg-emerald-400 animate-pulse'
                        : phase === 'finished'
                          ? 'bg-amber-400'
                          : 'bg-sky-400'
                    }`}
                  />
                  <span className="font-bold text-white">{currentTrack.name}</span>
                </div>

                <div className="font-mono font-bold text-amber-300 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                  {(raceElapsedMs / 1000).toFixed(2)}s
                </div>

                {currentLeader && (
                  <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-slate-400">Leader:</span>
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: currentLeader.color }}
                    />
                    <span className="font-bold text-white">
                      #{currentLeader.number} {currentLeader.name}
                    </span>
                  </div>
                )}

                <div className="hidden md:flex items-center gap-2 text-[11px] font-mono text-slate-400">
                  <span>Active: {activeCount}</span>
                  <span>·</span>
                  <span className="text-emerald-400">Fin: {finishedCount}</span>
                  {eliminatedCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-rose-400">Elim: {eliminatedCount}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Camera Mode & Zoom Controls */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <Video className="w-3.5 h-3.5 text-amber-400 hidden sm:block mr-0.5" />
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'leader', label: 'Leader' },
                    { id: 'selected', label: 'My Pick' },
                    { id: 'overview', label: 'Overview' },
                  ] as const
                ).map((cam) => {
                  const disabled = cam.id === 'selected' && activeSelectedMarbles.length === 0;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => setCameraMode(cam.id)}
                      className={`px-2.5 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold border transition-colors ${
                        cameraMode === cam.id
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : disabled
                            ? 'bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {cam.label}
                    </button>
                  );
                })}

                <div className="hidden sm:flex items-center gap-1 ml-1 pl-1.5 border-l border-slate-800">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
                    title="Zoom out"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1.0)}
                    className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-mono text-slate-300"
                    title="Reset zoom"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(1.45, +(z + 0.15).toFixed(2)))}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
                    title="Zoom in"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Main Live Race Stage + Live Leaderboard */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Live Matter.js Canvas Arena */}
              <div className="lg:col-span-8 relative rounded-2xl border border-amber-500/30 shadow-2xl overflow-hidden bg-[#070b14] h-[440px] sm:h-[540px] lg:h-[630px]">
                <RaceCanvasRenderer
                  engine={engine}
                  phase={phase}
                  cameraMode={cameraMode}
                  zoom={zoom}
                  selectedMarbles={activeSelectedMarbles}
                  onHudTick={handleHudTick}
                  onSimEvents={handleSimEvents}
                  onRaceComplete={handleRaceComplete}
                />

                {/* Dramatic 3-2-1-GO Overlay */}
                {raceCountdownValue !== null && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[2px]">
                    <div className="flex flex-col items-center">
                      <div
                        className={`font-serif font-black tracking-wider drop-shadow-[0_0_28px_rgba(251,191,36,0.9)] ${
                          raceCountdownValue === 'GO'
                            ? 'text-6xl sm:text-8xl text-emerald-400 scale-110 transition-transform'
                            : 'text-7xl sm:text-9xl text-amber-300'
                        }`}
                      >
                        {raceCountdownValue}
                      </div>
                      <div className="mt-2 px-3 py-1 rounded-full bg-slate-950/80 border border-amber-400/50 text-xs font-bold uppercase tracking-widest text-amber-200">
                        {raceCountdownValue === 'GO' ? 'GATE OPEN!' : 'BETS LOCKED · GET READY'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Betting Locked Pre-Countdown Pill */}
                {phase === 'betting_locked' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
                    <div className="px-5 py-3 rounded-2xl bg-slate-950/90 border border-amber-400/60 flex items-center gap-2.5 text-amber-300 font-bold text-sm shadow-2xl">
                      <Lock className="w-4 h-4" />
                      BETS LOCKED — STARTING GATE ARMED
                    </div>
                  </div>
                )}

                {/* Compact Floating Ticket Badge */}
                {lockedBetRef.current && lockedBetRef.current.stake > 0 && phase === 'racing' && (
                  <div className="pointer-events-none absolute top-3 left-3 px-3 py-1.5 rounded-xl bg-slate-950/85 border border-amber-500/40 backdrop-blur-sm text-[11px] flex items-center gap-2">
                    <span className="text-slate-400">Your Ticket:</span>
                    {lockedBetRef.current.podiumPicks ? (
                      <span className="font-bold text-amber-300">
                        {lockedBetRef.current.podiumPicks
                          .map((id, idx) => `${idx + 1}:#${MARBLE_PROFILES[id].number}`)
                          .join(' ')}
                      </span>
                    ) : (
                      lockedBetRef.current.selectedMarble && (
                        <span className="flex items-center gap-1 font-bold text-amber-300">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{
                              backgroundColor:
                                MARBLE_PROFILES[lockedBetRef.current.selectedMarble].color,
                            }}
                          />
                          #{MARBLE_PROFILES[lockedBetRef.current.selectedMarble].number}{' '}
                          {MARBLE_PROFILES[lockedBetRef.current.selectedMarble].name}
                        </span>
                      )
                    )}
                    <span className="font-mono text-slate-300">
                      ({lockedBetRef.current.stake.toLocaleString()} @{' '}
                      {lockedBetRef.current.acceptedOdds.toFixed(2)}x)
                    </span>
                  </div>
                )}
              </div>

              {/* Right Side Panel: Live Leaderboard + Settlement Spotlight */}
              <div className="lg:col-span-4 space-y-3">
                {/* Settlement Card (shown immediately on race finish / void) */}
                {phase === 'finished' && settlement && (
                  <div
                    className={`p-4 rounded-2xl border shadow-xl space-y-3 ${
                      settlement.status === 'won'
                        ? 'bg-gradient-to-b from-emerald-950/60 to-[#101522] border-emerald-400/60'
                        : settlement.status === 'void_refund'
                          ? 'bg-gradient-to-b from-amber-950/50 to-[#101522] border-amber-400/60'
                          : 'bg-[#101522] border-slate-700'
                    }`}
                  >
                    {settlement.summary.photoFinishGapMs !== null && (
                      <div className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 text-xs font-black tracking-wide">
                        <Sparkles className="w-3.5 h-3.5 text-fuchsia-300" />
                        PHOTO FINISH · SEPARATED BY {settlement.summary.photoFinishGapMs}ms!
                      </div>
                    )}

                    <div className="text-center space-y-1">
                      <div className="font-serif font-black text-lg text-white">
                        {settlement.headline}
                      </div>
                      <p className="text-xs text-slate-300">{settlement.subline}</p>
                    </div>

                    {/* Exact Payout Breakdown */}
                    {settlement.stake > 0 && (
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2 rounded-xl bg-slate-950/70 border border-slate-800">
                          <div className="text-[10px] text-slate-400">Stake</div>
                          <div className="font-mono font-bold text-xs text-slate-200">
                            {settlement.stake.toLocaleString()}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-950/70 border border-slate-800">
                          <div className="text-[10px] text-slate-400">Gross Payout</div>
                          <div className="font-mono font-bold text-xs text-amber-300">
                            {settlement.grossPayout.toLocaleString()}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-950/70 border border-slate-800">
                          <div className="text-[10px] text-slate-400">Net Profit</div>
                          <div
                            className={`font-mono font-bold text-xs ${
                              settlement.netProfit > 0
                                ? 'text-emerald-400'
                                : settlement.netProfit < 0
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                            }`}
                          >
                            {settlement.netProfit > 0 ? '+' : ''}
                            {settlement.netProfit.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Tournament Champion Spotlight after Race 3 */}
                    {mode === 'tournament' && tournamentComplete && sortedTournamentStandings[0] && (
                      <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/50 text-center space-y-1">
                        <div className="text-[10px] uppercase tracking-widest text-amber-300 font-bold flex items-center justify-center gap-1">
                          <Crown className="w-3.5 h-3.5" /> GRAND PRIX CUP CHAMPION
                        </div>
                        <div className="font-serif font-black text-base text-white">
                          #{MARBLE_PROFILES[sortedTournamentStandings[0].id].number}{' '}
                          {MARBLE_PROFILES[sortedTournamentStandings[0].id].name} (
                          {sortedTournamentStandings[0].points} pts)
                        </div>
                      </div>
                    )}

                    {/* Revealed Seed Transparency Box */}
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 font-mono text-[10px] text-slate-400 space-y-0.5 break-all">
                      <div className="flex items-center gap-1 text-emerald-400 font-sans font-bold text-[10px]">
                        <ShieldCheck className="w-3 h-3" /> Seed Revealed (Local Physics Run)
                      </div>
                      <div>Race: {settlement.raceId}</div>
                      <div>Seed: {settlement.seed}</div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-2">
                      {mode === 'tournament' ? (
                        <button
                          type="button"
                          onClick={() => handleReturnToLobby(true)}
                          className="flex-1 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
                        >
                          <Trophy className="w-4 h-4" />
                          {tournamentComplete
                            ? 'NEW 3-RACE CUP'
                            : `NEXT CUP RACE (${tournamentRound + 2}/3)`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReturnToLobby(false)}
                          className="flex-1 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
                        >
                          <RotateCcw className="w-4 h-4" />
                          RACE AGAIN
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Live 8-Marble Leaderboard (Collapsible on Mobile, Always Open on Desktop) */}
                <div className="rounded-2xl bg-[#101522] border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setMobileBoardOpen((o) => !o)}
                    className="w-full px-4 py-3 flex items-center justify-between border-b border-slate-800 bg-[#141a29] lg:cursor-default"
                  >
                    <div className="flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-400" />
                      <span className="font-serif font-bold text-sm text-amber-200">
                        {phase === 'finished' ? 'Official Race Standings' : 'Live Standings'}
                      </span>
                    </div>
                    <span className="lg:hidden text-slate-400 flex items-center gap-1 text-xs">
                      {mobileBoardOpen ? 'Hide' : 'Expand'}
                      {mobileBoardOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </button>

                  <div
                    className={`${
                      mobileBoardOpen || phase === 'finished' ? 'block' : 'hidden lg:block'
                    } p-2.5 space-y-1.5`}
                  >
                    {liveStandings.map((row) => {
                      const isPicked = activeSelectedMarbles.includes(row.marbleId);
                      return (
                        <div
                          key={row.marbleId}
                          className={`px-2.5 py-2 rounded-xl border transition-colors flex items-center gap-2.5 ${
                            isPicked
                              ? 'bg-amber-500/12 border-amber-400/50'
                              : row.status === 'eliminated'
                                ? 'bg-rose-950/15 border-slate-800/60 opacity-65'
                                : 'bg-[#0b0f18] border-slate-800/70'
                          }`}
                        >
                          {/* Rank Position */}
                          <div className="w-6 text-center shrink-0">
                            <div
                              className={`font-mono font-black text-xs ${
                                row.position === 1
                                  ? 'text-amber-300'
                                  : row.position === 2
                                    ? 'text-slate-200'
                                    : row.position === 3
                                      ? 'text-amber-600'
                                      : 'text-slate-500'
                              }`}
                            >
                              {row.position}
                            </div>
                            {row.rankDelta !== 0 && row.status === 'racing' && (
                              <div
                                className={`text-[9px] font-bold leading-none ${
                                  row.rankDelta > 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {row.rankDelta > 0 ? `▲${row.rankDelta}` : `▼${Math.abs(row.rankDelta)}`}
                              </div>
                            )}
                          </div>

                          {/* Marble Badge */}
                          <span
                            className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black border border-white/30 shrink-0"
                            style={{
                              backgroundColor: row.color,
                              color: MARBLE_PROFILES[row.marbleId].textColor,
                            }}
                          >
                            {row.number}
                          </span>

                          {/* Name + Progress Bar */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-xs text-white truncate">
                                {row.name}
                                {isPicked && (
                                  <span className="ml-1 text-[9px] text-amber-300 font-black">
                                    ★
                                  </span>
                                )}
                              </span>
                              <span className="font-mono text-[10px] shrink-0">
                                {row.status === 'finished' && row.finishTimeMs !== null ? (
                                  <span className="text-emerald-400 font-bold">
                                    {(row.finishTimeMs / 1000).toFixed(2)}s
                                  </span>
                                ) : row.status === 'eliminated' ? (
                                  <span className="text-rose-400 font-bold">ELIM</span>
                                ) : (
                                  <span className="text-slate-400">
                                    CP{row.checkpointIndex}/{row.totalCheckpoints} ·{' '}
                                    {Math.round(row.progressPct)}%
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-150"
                                style={{
                                  width: `${row.status === 'eliminated' ? 100 : row.progressPct}%`,
                                  backgroundColor:
                                    row.status === 'eliminated' ? '#991b1b' : row.color,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
