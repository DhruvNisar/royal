import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Gavel,
  History,
  Lock,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AuctionBoxTierId,
  AuctionModeId,
  AuctionParticipantBid,
  AuctionPhase,
  AuctionRoundResult,
} from '../../types';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { CoinCelebration } from '../../components/common/CoinCelebration';
import { InGameRuleDrawer } from '../../components/common/InGameRuleDrawer';
import {
  AUCTION_AI_BIDDERS,
  AUCTION_BOX_ORDER,
  AUCTION_BOX_TIERS,
  AUCTION_MODE_ORDER,
  AUCTION_MODES,
  AuctionPrizeEntry,
  getBoxExpectedValue,
  getBoxPrizeRange,
} from './auctionMath';
import {
  calculateAuctionStats,
  cryptoAuctionUniformInt,
  cryptoAuctionUnitFloat,
  generateAuctionRoundId,
  generatePennyAiBudgets,
  generateSealedAiBids,
  loadAuctionHistory,
  resolveSealedBids,
  rollMysteryBoxPrize,
  saveAuctionRound,
  validateSealedBid,
} from './auctionLogic';
import { AuctionGavelIcon, MysteryBoxArtwork } from './MysteryBoxArtwork';

interface BlindAuctionGameProps {
  onBackToLobby: () => void;
  onUpdateProfile?: () => void;
}

interface PennyBidFeedItem {
  id: string;
  bidderName: string;
  isPlayer: boolean;
  price: number;
  timestamp: number;
}

export const BlindAuctionGame: React.FC<BlindAuctionGameProps> = ({
  onBackToLobby,
  onUpdateProfile,
}) => {
  const [balance, setBalance] = useState<number>(() => storageManager.getProfile().coins);
  const [muted, setMuted] = useState<boolean>(() => !soundManager.getSettings().sfxEnabled);
  const [phase, setPhase] = useState<AuctionPhase>('LOBBY');
  const [selectedMode, setSelectedMode] = useState<AuctionModeId>('secret_blind');
  const [selectedBoxId, setSelectedBoxId] = useState<AuctionBoxTierId>('bronze');
  const [expandedBoxTable, setExpandedBoxTable] = useState<AuctionBoxTierId | null>('bronze');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [showRules, setShowRules] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<AuctionRoundResult[]>(() => loadAuctionHistory());

  // Sealed Auction (Mode 1 & Mode 3) state
  const [timeLeft, setTimeLeft] = useState<number>(18);
  const [bidInput, setBidInput] = useState<number>(20);
  const [playerSealedBid, setPlayerSealedBid] = useState<AuctionParticipantBid | null>(null);
  const [aiLockedIds, setAiLockedIds] = useState<string[]>([]);
  const [rankedResults, setRankedResults] = useState<AuctionParticipantBid[]>([]);

  // Penny Auction (Mode 2) state
  const [pennyCurrentPrice, setPennyCurrentPrice] = useState<number>(0);
  const [pennyLeader, setPennyLeader] = useState<{
    id: string;
    name: string;
    isPlayer: boolean;
  } | null>(null);
  const [pennyPlayerFees, setPennyPlayerFees] = useState<number>(0);
  const [pennyPlayerBidCount, setPennyPlayerBidCount] = useState<number>(0);
  const [pennyFeed, setPennyFeed] = useState<PennyBidFeedItem[]>([]);

  // Revealed box & settlement outcome
  const [revealedPrize, setRevealedPrize] = useState<AuctionPrizeEntry | null>(null);
  const [lastOutcome, setLastOutcome] = useState<AuctionRoundResult | null>(null);

  // Refs for timers, locked hidden prize, and atomic guards
  const roundIdRef = useRef<string | null>(null);
  const settledRoundIdRef = useRef<string | null>(null);
  const hiddenPrizeRef = useRef<AuctionPrizeEntry | null>(null);
  const sealedAiBidsRef = useRef<AuctionParticipantBid[]>([]);
  const playerEscrowRef = useRef<number>(0);
  const playerSealedBidRef = useRef<AuctionParticipantBid | null>(null);
  const pennyBudgetsRef = useRef<
    Record<string, { maxPrice: number; maxBids: number; usedBids: number; personality: string }>
  >({});
  const pennyPriceRef = useRef<number>(0);
  const pennyLeaderRef = useRef<{ id: string; name: string; isPlayer: boolean } | null>(null);
  const pennyFeesRef = useRef<number>(0);
  const pennyPlayerBidsRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);
  const intervalRef = useRef<number | null>(null);

  const stats = useMemo(() => calculateAuctionStats(history), [history]);
  const activeBox = AUCTION_BOX_TIERS[selectedBoxId];
  const activeModeCfg = AUCTION_MODES[selectedMode];

  const syncBalance = useCallback(() => {
    setBalance(storageManager.getProfile().coins);
    onUpdateProfile?.();
  }, [onUpdateProfile]);

  const clearAllTimers = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const refundPendingEscrowIfNeeded = useCallback(() => {
    if (
      playerEscrowRef.current > 0 &&
      roundIdRef.current &&
      settledRoundIdRef.current !== roundIdRef.current
    ) {
      const amt = playerEscrowRef.current;
      playerEscrowRef.current = 0;
      storageManager.executeTransaction(
        'refund',
        'blind_auction',
        amt,
        'Royal Blind Auction Escrow Refund (Exited before reveal)'
      );
      syncBalance();
    }
  }, [syncBalance]);

  useEffect(() => {
    return () => {
      clearAllTimers();
      refundPendingEscrowIfNeeded();
    };
  }, [clearAllTimers, refundPendingEscrowIfNeeded]);

  // ==================== FINALIZE SEALED AUCTION (MODE 1 & MODE 3) ====================
  const concludeSealedAuction = useCallback(() => {
    const rid = roundIdRef.current;
    if (!rid || settledRoundIdRef.current === rid) return;
    clearAllTimers();

    const mode = selectedMode as 'secret_blind' | 'second_place_risk';
    const box = AUCTION_BOX_TIERS[selectedBoxId];
    const prize = hiddenPrizeRef.current ?? rollMysteryBoxPrize(selectedBoxId);

    const allBids: AuctionParticipantBid[] = [...sealedAiBidsRef.current];
    if (playerSealedBidRef.current) {
      allBids.push(playerSealedBidRef.current);
    } else {
      allBids.push({
        participantId: 'player',
        name: 'You',
        isPlayer: true,
        amount: 0,
        submittedAt: Number.MAX_SAFE_INTEGER,
      });
    }

    const resolution = resolveSealedBids(allBids, mode);
    setRankedResults(resolution.rankedBids);
    setPhase('REVEALING_BIDS');
    soundManager.playAuctionGavelStrike();

    const openTimer = window.setTimeout(() => {
      setRevealedPrize(prize);
      setPhase('BOX_OPENING');
      soundManager.playMysteryBoxOpen();

      const settleTimer = window.setTimeout(() => {
        if (settledRoundIdRef.current === rid) return;
        settledRoundIdRef.current = rid;

        const playerEntry = resolution.rankedBids.find((b) => b.isPlayer);
        const playerWon = playerEntry?.status === 'WINNER';
        const escrowed = playerEscrowRef.current;
        playerEscrowRef.current = 0;

        let playerRefunded = 0;
        let playerTotalCost = 0;
        let playerStatus: AuctionRoundResult['playerStatus'] = 'DID_NOT_BID';

        if (playerWon && playerEntry) {
          playerTotalCost = escrowed;
          playerStatus = 'WON_BOX';
          storageManager.executeTransaction(
            'win',
            'blind_auction',
            prize.coins,
            `Royal Blind Auction Won (${box.shortName} Box): ${prize.label}`
          );
          storageManager.incrementAchievementProgress('auction_first_win', 1);
          if (box.id === 'royal_jackpot') {
            storageManager.incrementAchievementProgress('auction_royal_box', 1);
          }
          if (prize.coins - playerTotalCost > 0 || box.id === 'royal_jackpot') {
            soundManager.playBigWin();
            setShowCelebration(true);
          } else {
            soundManager.playWin();
          }
        } else if (playerEntry?.status === 'SECOND_PENALTY') {
          playerTotalCost = escrowed;
          playerRefunded = 0;
          playerStatus = 'SECOND_PLACE_PENALTY';
          soundManager.playLoss();
        } else if (playerEntry?.status === 'REFUNDED' && escrowed > 0) {
          playerRefunded = escrowed;
          playerTotalCost = 0;
          playerStatus = 'OUTBID_REFUNDED';
          storageManager.executeTransaction(
            'refund',
            'blind_auction',
            escrowed,
            `Royal Blind Auction Refund (${box.shortName} Box)`
          );
          soundManager.playButtonClick();
        } else {
          playerStatus = 'DID_NOT_BID';
        }

        const playerNetProfit = (playerWon ? prize.coins : 0) - playerTotalCost;
        storageManager.advanceQuestProgress('blind_auction');

        const record: AuctionRoundResult = {
          id: rid,
          timestamp: Date.now(),
          mode,
          modeLabel: AUCTION_MODES[mode].shortName,
          boxTierId: box.id,
          boxName: box.name,
          winnerName: resolution.winner?.name ?? 'No Winner',
          playerWon,
          winningBid: resolution.winner?.amount ?? 0,
          playerTotalCost,
          playerRefunded,
          prizeLabel: prize.label,
          prizeCoins: prize.coins,
          playerNetProfit,
          playerStatus,
        };

        setLastOutcome(record);
        setHistory(saveAuctionRound(record));
        syncBalance();
        setPhase('SETTLED');
      }, 950);

      timersRef.current.push(settleTimer);
    }, 1150);

    timersRef.current.push(openTimer);
  }, [clearAllTimers, selectedBoxId, selectedMode, syncBalance]);

  // ==================== FINALIZE PENNY AUCTION (MODE 2) ====================
  const concludePennyAuction = useCallback(() => {
    const rid = roundIdRef.current;
    if (!rid || settledRoundIdRef.current === rid) return;
    clearAllTimers();

    const box = AUCTION_BOX_TIERS[selectedBoxId];
    const prize = hiddenPrizeRef.current ?? rollMysteryBoxPrize(selectedBoxId);
    const leader = pennyLeaderRef.current;
    const finalHammerPrice = pennyPriceRef.current;
    const feesSpent = pennyFeesRef.current;
    const playerBidsMade = pennyPlayerBidsRef.current;

    setPhase('REVEALING_BIDS');
    soundManager.playAuctionGavelStrike();

    const openTimer = window.setTimeout(() => {
      setRevealedPrize(prize);
      setPhase('BOX_OPENING');
      soundManager.playMysteryBoxOpen();

      const settleTimer = window.setTimeout(() => {
        if (settledRoundIdRef.current === rid) return;
        settledRoundIdRef.current = rid;

        const playerWon = Boolean(leader?.isPlayer);
        let hammerPaid = 0;

        if (playerWon && finalHammerPrice > 0) {
          const tx = storageManager.executeTransaction(
            'bet',
            'blind_auction',
            finalHammerPrice,
            `Royal Penny Auction Winning Hammer Price (${box.shortName} Box)`
          );
          if (tx) {
            hammerPaid = finalHammerPrice;
          }
          storageManager.executeTransaction(
            'win',
            'blind_auction',
            prize.coins,
            `Royal Penny Auction Won (${box.shortName} Box): ${prize.label}`
          );
          storageManager.incrementAchievementProgress('auction_first_win', 1);
          if (box.id === 'royal_jackpot') {
            storageManager.incrementAchievementProgress('auction_royal_box', 1);
          }
          if (prize.coins - (feesSpent + hammerPaid) > 0 || box.id === 'royal_jackpot') {
            soundManager.playBigWin();
            setShowCelebration(true);
          } else {
            soundManager.playWin();
          }
        } else if (playerBidsMade > 0) {
          soundManager.playLoss();
        }

        const playerTotalCost = feesSpent + hammerPaid;
        const playerNetProfit = (playerWon ? prize.coins : 0) - playerTotalCost;
        const playerStatus: AuctionRoundResult['playerStatus'] = playerWon
          ? 'WON_BOX'
          : playerBidsMade > 0
            ? 'PENNY_FEES_LOST'
            : 'DID_NOT_BID';

        storageManager.advanceQuestProgress('blind_auction');

        const record: AuctionRoundResult = {
          id: rid,
          timestamp: Date.now(),
          mode: 'penny_auction',
          modeLabel: AUCTION_MODES.penny_auction.shortName,
          boxTierId: box.id,
          boxName: box.name,
          winnerName: leader?.name ?? 'Unsold',
          playerWon,
          winningBid: finalHammerPrice,
          playerTotalCost,
          playerRefunded: 0,
          prizeLabel: prize.label,
          prizeCoins: prize.coins,
          playerNetProfit,
          playerStatus,
        };

        setLastOutcome(record);
        setHistory(saveAuctionRound(record));
        syncBalance();
        setPhase('SETTLED');
      }, 950);

      timersRef.current.push(settleTimer);
    }, 1050);

    timersRef.current.push(openTimer);
  }, [clearAllTimers, selectedBoxId, syncBalance]);

  // ==================== START AN AUCTION ROUND ====================
  const startAuction = useCallback(
    (tierId: AuctionBoxTierId, mode: AuctionModeId) => {
      clearAllTimers();
      refundPendingEscrowIfNeeded();

      const box = AUCTION_BOX_TIERS[tierId];
      const rid = generateAuctionRoundId();
      roundIdRef.current = rid;
      settledRoundIdRef.current = null;
      playerEscrowRef.current = 0;
      playerSealedBidRef.current = null;

      // Pre-roll hidden box prize before bidding opens (strictly hidden from AI and player)
      hiddenPrizeRef.current = rollMysteryBoxPrize(tierId);

      setSelectedBoxId(tierId);
      setSelectedMode(mode);
      setErrorMsg(null);
      setShowCelebration(false);
      setRevealedPrize(null);
      setLastOutcome(null);
      setRankedResults([]);
      setPlayerSealedBid(null);
      setAiLockedIds([]);

      soundManager.playButtonClick();

      if (mode === 'penny_auction') {
        const rawBudgets = generatePennyAiBudgets(tierId);
        const stateBudgets: Record<
          string,
          { maxPrice: number; maxBids: number; usedBids: number; personality: string }
        > = {};
        for (const [k, v] of Object.entries(rawBudgets)) {
          stateBudgets[k] = { ...v, usedBids: 0 };
        }
        pennyBudgetsRef.current = stateBudgets;
        pennyPriceRef.current = 0;
        pennyLeaderRef.current = null;
        pennyFeesRef.current = 0;
        pennyPlayerBidsRef.current = 0;

        setPennyCurrentPrice(0);
        setPennyLeader(null);
        setPennyPlayerFees(0);
        setPennyPlayerBidCount(0);
        setPennyFeed([]);
        setTimeLeft(box.pennyResetSec + 2);
        setPhase('BIDDING');

        // Tick Penny Auction every 1s with live fair AI evaluation
        let secondsRemaining = box.pennyResetSec + 2;
        intervalRef.current = window.setInterval(() => {
          secondsRemaining -= 1;

          // Evaluate whether an AI places a live bid this tick
          const nextPrice =
            pennyPriceRef.current === 0
              ? box.startingBid
              : pennyPriceRef.current + box.minIncrement;
          const currentLeaderId = pennyLeaderRef.current?.id ?? null;

          const eligibleAis = AUCTION_AI_BIDDERS.filter((ai) => {
            if (ai.id === currentLeaderId) return false;
            const b = pennyBudgetsRef.current[ai.id];
            if (!b) return false;
            return b.usedBids < b.maxBids && nextPrice <= b.maxPrice;
          });

          let aiBidTriggered = false;
          if (eligibleAis.length > 0 && secondsRemaining <= 6 && secondsRemaining >= 1) {
            // Higher urgency as timer nears 1-2s; strategic bidders snipe late
            const urgency = secondsRemaining <= 2 ? 0.65 : secondsRemaining <= 4 ? 0.35 : 0.16;
            if (cryptoAuctionUnitFloat() < urgency) {
              const picked = eligibleAis[cryptoAuctionUniformInt(eligibleAis.length)];
              pennyBudgetsRef.current[picked.id].usedBids += 1;
              pennyPriceRef.current = nextPrice;
              pennyLeaderRef.current = { id: picked.id, name: picked.name, isPlayer: false };
              secondsRemaining = box.pennyResetSec;
              aiBidTriggered = true;

              setPennyCurrentPrice(nextPrice);
              setPennyLeader({ id: picked.id, name: picked.name, isPlayer: false });
              setPennyFeed((prev) =>
                [
                  {
                    id: `pf_${Date.now()}_${picked.id}`,
                    bidderName: picked.name,
                    isPlayer: false,
                    price: nextPrice,
                    timestamp: Date.now(),
                  },
                  ...prev,
                ].slice(0, 8)
              );
              soundManager.playAuctionBidPlaced();
            }
          }

          setTimeLeft(Math.max(0, secondsRemaining));
          if (!aiBidTriggered && secondsRemaining > 0 && secondsRemaining <= 3) {
            soundManager.playAuctionTick();
          }

          if (secondsRemaining <= 0) {
            concludePennyAuction();
          }
        }, 1000);
      } else {
        // Mode 1 (Secret Blind) or Mode 3 (Second-Place Risk)
        const now = Date.now();
        const aiBids = generateSealedAiBids(tierId, mode, now);
        sealedAiBidsRef.current = aiBids;

        setBidInput(Math.max(box.startingBid, Math.min(box.maxBid, Math.round(getBoxExpectedValue(tierId) * 0.75 / box.minIncrement) * box.minIncrement || box.startingBid)));
        setTimeLeft(box.sealedDurationSec);
        setPhase('BIDDING');

        // Schedule visual "AI Locked Sealed Bid" indicators
        aiBids.forEach((b) => {
          const delay = Math.max(400, Math.min((box.sealedDurationSec - 3) * 1000, b.submittedAt - now));
          const t = window.setTimeout(() => {
            setAiLockedIds((prev) => (prev.includes(b.participantId) ? prev : [...prev, b.participantId]));
          }, delay);
          timersRef.current.push(t);
        });

        let remaining = box.sealedDurationSec;
        intervalRef.current = window.setInterval(() => {
          remaining -= 1;
          setTimeLeft(Math.max(0, remaining));
          if (remaining > 0 && remaining <= 4) {
            soundManager.playAuctionTick();
          }
          if (remaining <= 0) {
            concludeSealedAuction();
          }
        }, 1000);
      }
    },
    [clearAllTimers, concludePennyAuction, concludeSealedAuction, refundPendingEscrowIfNeeded]
  );

  // ==================== PLAYER SUBMIT SEALED BID (MODE 1 & 3) ====================
  const handleLockSealedBid = useCallback(() => {
    if (phase !== 'BIDDING' || selectedMode === 'penny_auction' || playerSealedBidRef.current) return;

    const currentBal = storageManager.getProfile().coins;
    const validation = validateSealedBid(bidInput, selectedBoxId, currentBal);
    if (!validation.valid) {
      setErrorMsg(validation.reason ?? 'Invalid bid.');
      soundManager.playLoss();
      return;
    }

    const tx = storageManager.executeTransaction(
      'bet',
      'blind_auction',
      bidInput,
      `Royal Blind Auction Sealed Bid (${activeBox.shortName} Box)`
    );
    if (!tx) {
      setErrorMsg('Unable to escrow bid. Check your coin balance.');
      return;
    }

    const entry: AuctionParticipantBid = {
      participantId: 'player',
      name: 'You',
      isPlayer: true,
      amount: bidInput,
      submittedAt: Date.now(),
    };

    playerEscrowRef.current = bidInput;
    playerSealedBidRef.current = entry;
    setPlayerSealedBid(entry);
    setErrorMsg(null);
    soundManager.playAuctionBidPlaced();
    syncBalance();
  }, [activeBox.shortName, bidInput, phase, selectedBoxId, selectedMode, syncBalance]);

  // ==================== PLAYER LIVE PENNY BID (MODE 2) ====================
  const handlePlacePennyBid = useCallback(() => {
    if (phase !== 'BIDDING' || selectedMode !== 'penny_auction') return;
    if (pennyLeaderRef.current?.isPlayer) {
      setErrorMsg('You are already the current highest bidder.');
      return;
    }

    const nextPrice =
      pennyPriceRef.current === 0
        ? activeBox.startingBid
        : pennyPriceRef.current + activeBox.minIncrement;
    const currentBal = storageManager.getProfile().coins;
    const requiredTotal = activeBox.pennyFee + nextPrice;

    if (currentBal < requiredTotal) {
      setErrorMsg(
        `Need ${requiredTotal.toLocaleString()} coins (${activeBox.pennyFee} fee + ${nextPrice.toLocaleString()} hammer reserve).`
      );
      soundManager.playLoss();
      return;
    }

    const feeTx = storageManager.executeTransaction(
      'bet',
      'blind_auction',
      activeBox.pennyFee,
      `Royal Penny Auction Bidding Fee (${activeBox.shortName} Box)`
    );
    if (!feeTx) {
      setErrorMsg('Could not process bidding fee.');
      return;
    }

    pennyPriceRef.current = nextPrice;
    pennyLeaderRef.current = { id: 'player', name: 'You', isPlayer: true };
    pennyFeesRef.current += activeBox.pennyFee;
    pennyPlayerBidsRef.current += 1;

    setPennyCurrentPrice(nextPrice);
    setPennyLeader({ id: 'player', name: 'You', isPlayer: true });
    setPennyPlayerFees(pennyFeesRef.current);
    setPennyPlayerBidCount(pennyPlayerBidsRef.current);
    setPennyFeed((prev) =>
      [
        {
          id: `pf_${Date.now()}_player`,
          bidderName: 'You',
          isPlayer: true,
          price: nextPrice,
          timestamp: Date.now(),
        },
        ...prev,
      ].slice(0, 8)
    );
    setErrorMsg(null);
    soundManager.playAuctionBidPlaced();
    syncBalance();

    // Reset live countdown cleanly by restarting interval at pennyResetSec
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
    }
    let secondsRemaining = activeBox.pennyResetSec;
    setTimeLeft(secondsRemaining);

    intervalRef.current = window.setInterval(() => {
      secondsRemaining -= 1;

      const upcomingPrice = pennyPriceRef.current + activeBox.minIncrement;
      const currentLeaderId = pennyLeaderRef.current?.id ?? null;

      const eligibleAis = AUCTION_AI_BIDDERS.filter((ai) => {
        if (ai.id === currentLeaderId) return false;
        const b = pennyBudgetsRef.current[ai.id];
        if (!b) return false;
        return b.usedBids < b.maxBids && upcomingPrice <= b.maxPrice;
      });

      let aiTriggered = false;
      if (eligibleAis.length > 0 && secondsRemaining <= 6 && secondsRemaining >= 1) {
        const urgency = secondsRemaining <= 2 ? 0.65 : secondsRemaining <= 4 ? 0.35 : 0.16;
        if (cryptoAuctionUnitFloat() < urgency) {
          const picked = eligibleAis[cryptoAuctionUniformInt(eligibleAis.length)];
          pennyBudgetsRef.current[picked.id].usedBids += 1;
          pennyPriceRef.current = upcomingPrice;
          pennyLeaderRef.current = { id: picked.id, name: picked.name, isPlayer: false };
          secondsRemaining = activeBox.pennyResetSec;
          aiTriggered = true;

          setPennyCurrentPrice(upcomingPrice);
          setPennyLeader({ id: picked.id, name: picked.name, isPlayer: false });
          setPennyFeed((prev) =>
            [
              {
                id: `pf_${Date.now()}_${picked.id}`,
                bidderName: picked.name,
                isPlayer: false,
                price: upcomingPrice,
                timestamp: Date.now(),
              },
              ...prev,
            ].slice(0, 8)
          );
          soundManager.playAuctionBidPlaced();
        }
      }

      setTimeLeft(Math.max(0, secondsRemaining));
      if (!aiTriggered && secondsRemaining > 0 && secondsRemaining <= 3) {
        soundManager.playAuctionTick();
      }

      if (secondsRemaining <= 0) {
        concludePennyAuction();
      }
    }, 1000);
  }, [activeBox, concludePennyAuction, phase, selectedMode, syncBalance]);

  const handleReturnToHall = useCallback(() => {
    clearAllTimers();
    refundPendingEscrowIfNeeded();
    soundManager.playButtonClick();
    setShowCelebration(false);
    setErrorMsg(null);
    setPhase('LOBBY');
  }, [clearAllTimers, refundPendingEscrowIfNeeded]);

  const handleSafeExit = useCallback(() => {
    clearAllTimers();
    refundPendingEscrowIfNeeded();
    soundManager.playButtonClick();
    onBackToLobby();
  }, [clearAllTimers, onBackToLobby, refundPendingEscrowIfNeeded]);

  const toggleMute = () => {
    const nextSfxEnabled = muted;
    soundManager.updateSettings({ sfxEnabled: nextSfxEnabled });
    storageManager.saveSoundSettings(soundManager.getSettings());
    setMuted(!nextSfxEnabled);
  };

  const nextPennyPrice =
    pennyCurrentPrice === 0 ? activeBox.startingBid : pennyCurrentPrice + activeBox.minIncrement;

  return (
    <div className="min-h-screen w-full bg-[#060912] text-white overflow-x-hidden pb-10">
      <CoinCelebration active={showCelebration} onComplete={() => setShowCelebration(false)} />

      {/* Top Navigation Bar */}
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
                <Gavel className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
                <h1 className="font-serif font-bold text-sm sm:text-lg tracking-wide text-amber-100 truncate">
                  Royal Blind Auction
                </h1>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400 leading-none mt-0.5">
                5 Mystery Boxes · 3 Auction Formats · 4 Fair AI Bidders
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

        {/* ==================== AUCTION HALL LOBBY ==================== */}
        {phase === 'LOBBY' && (
          <div className="space-y-5">
            {/* Mode Selector Panel */}
            <section className="rounded-2xl border border-amber-500/25 bg-gradient-to-br from-[#101828] via-[#0c1220] to-[#080b14] p-4 sm:p-6 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-amber-400">
                    <Bot className="w-3.5 h-3.5" />
                    Single-Player Auction House · 4 AI Opponents
                  </div>
                  <h2 className="font-serif text-xl sm:text-2xl font-bold text-white mt-1">
                    Choose Your Auction Format & Mystery Box
                  </h2>
                </div>
                <div className="grid grid-cols-3 gap-2 shrink-0">
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-center">
                    <div className="text-[10px] uppercase text-slate-400">Played</div>
                    <div className="font-mono font-bold text-sm text-white">{stats.auctionsPlayed}</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-center">
                    <div className="text-[10px] uppercase text-slate-400">Boxes Won</div>
                    <div className="font-mono font-bold text-sm text-emerald-300">{stats.auctionsWon}</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-center">
                    <div className="text-[10px] uppercase text-slate-400">Best Box</div>
                    <div className="font-mono font-bold text-sm text-amber-300">
                      {stats.biggestPrize.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3 Auction Mode Tabs */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {AUCTION_MODE_ORDER.map((modeId) => {
                  const cfg = AUCTION_MODES[modeId];
                  const active = selectedMode === modeId;
                  return (
                    <button
                      key={modeId}
                      type="button"
                      onClick={() => {
                        soundManager.playButtonClick();
                        setSelectedMode(modeId);
                      }}
                      className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer ${
                        active
                          ? modeId === 'second_place_risk'
                            ? 'border-rose-400/75 bg-rose-500/15 shadow-[0_0_20px_rgba(244,63,94,0.18)]'
                            : 'border-amber-400/75 bg-amber-500/15 shadow-[0_0_20px_rgba(251,191,36,0.18)]'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif font-bold text-sm sm:text-base text-white">
                          {cfg.name}
                        </span>
                        {modeId === 'second_place_risk' && (
                          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-amber-200/80 mt-0.5">{cfg.tagline}</p>
                      <p className="text-xs text-slate-300/90 mt-2 leading-relaxed">{cfg.summary}</p>
                    </button>
                  );
                })}
              </div>

              {activeModeCfg.warningText && (
                <div
                  className={`rounded-xl px-4 py-3 border text-xs sm:text-sm flex items-start gap-2.5 ${
                    selectedMode === 'second_place_risk'
                      ? 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                      : 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{activeModeCfg.warningText}</span>
                </div>
              )}
            </section>

            {/* 5 Mystery Box Tier Cards */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {AUCTION_BOX_ORDER.map((tierId) => {
                const box = AUCTION_BOX_TIERS[tierId];
                const range = getBoxPrizeRange(tierId);
                const expectedVal = getBoxExpectedValue(tierId);
                const minNeeded =
                  selectedMode === 'penny_auction'
                    ? box.pennyFee + box.startingBid
                    : box.startingBid;
                const canAfford = balance >= minNeeded;
                const isExpanded = expandedBoxTable === tierId;

                return (
                  <div
                    key={tierId}
                    className={`rounded-2xl border ${box.borderAccent} bg-gradient-to-br ${box.themeGradient} p-4 sm:p-5 flex flex-col justify-between shadow-lg`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <MysteryBoxArtwork tierId={tierId} className="w-16 h-16 shrink-0" />
                          <div className="min-w-0">
                            <h3 className="font-serif font-bold text-lg text-white leading-tight truncate">
                              {box.name}
                            </h3>
                            <p className="text-xs text-slate-300/80 mt-0.5">{box.tagline}</p>
                            <span className={`inline-block mt-1.5 px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${box.badgeClass}`}>
                              Open Bid: {box.startingBid.toLocaleString()} c
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 mt-4">
                        <div className="rounded-xl bg-black/35 border border-white/10 p-2.5">
                          <div className="text-[10px] uppercase text-slate-400">Prize Range</div>
                          <div className="font-mono font-bold text-xs sm:text-sm text-amber-300 mt-0.5">
                            {range.min.toLocaleString()}–{range.max.toLocaleString()} c
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            Avg Value: ~{expectedVal.toLocaleString()} c
                          </div>
                        </div>
                        <div className="rounded-xl bg-black/35 border border-white/10 p-2.5">
                          <div className="text-[10px] uppercase text-slate-400">
                            {selectedMode === 'penny_auction' ? 'Bid Fee / Step' : 'Bid Step / Max'}
                          </div>
                          <div className="font-mono font-bold text-xs sm:text-sm text-emerald-300 mt-0.5">
                            {selectedMode === 'penny_auction'
                              ? `${box.pennyFee} c / +${box.minIncrement} c`
                              : `+${box.minIncrement} c / ${box.maxBid.toLocaleString()}`}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {selectedMode === 'penny_auction'
                              ? `${box.pennyResetSec}s reset timer`
                              : `${box.sealedDurationSec}s bidding clock`}
                          </div>
                        </div>
                      </div>

                      {/* Expandable Prize Distribution Odds */}
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBoxTable(isExpanded ? null : tierId)
                          }
                          className="w-full flex items-center justify-between text-xs text-slate-300 hover:text-amber-200 py-1.5 px-2 rounded-lg bg-black/25 border border-white/5 cursor-pointer"
                        >
                          <span className="font-semibold">Box Prize Probabilities</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                        {isExpanded && (
                          <div className="mt-2 space-y-1 bg-black/35 rounded-xl p-2.5 border border-white/5">
                            {box.prizes.map((p) => (
                              <div
                                key={p.id}
                                className="flex items-center justify-between text-[11px] gap-2"
                              >
                                <span className="text-slate-300 truncate">{p.label}</span>
                                <span className="font-mono text-amber-300 shrink-0">
                                  {p.coins.toLocaleString()} c{' '}
                                  <span className="text-slate-400">
                                    ({(p.weight / 100).toFixed(0)}%)
                                  </span>
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => startAuction(tierId, selectedMode)}
                      disabled={!canAfford}
                      className={`mt-4 w-full py-2.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                        canAfford
                          ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 shadow-[0_4px_18px_rgba(251,191,36,0.28)]'
                          : 'bg-white/10 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <Gavel className="w-4 h-4" />
                      {canAfford
                        ? `Enter ${activeModeCfg.shortName}`
                        : `Need ${minNeeded.toLocaleString()} Coins`}
                    </button>
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {/* ==================== LIVE AUCTION FLOOR ==================== */}
        {phase !== 'LOBBY' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Main Auction Stage (7 cols) */}
            <section className="lg:col-span-7 space-y-4">
              <div
                className={`rounded-2xl border ${activeBox.borderAccent} bg-gradient-to-br ${activeBox.themeGradient} p-4 sm:p-6 shadow-2xl space-y-5`}
              >
                {/* Stage Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
                      {activeModeCfg.name}
                    </div>
                    <h2 className="font-serif font-bold text-lg sm:text-xl text-white">
                      {activeBox.name}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2">
                    {phase === 'BIDDING' && (
                      <div
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-mono font-bold text-sm ${
                          timeLeft <= 4
                            ? 'bg-rose-500/20 border-rose-400/60 text-rose-200 animate-pulse'
                            : 'bg-black/40 border-amber-400/35 text-amber-200'
                        }`}
                      >
                        <Clock className="w-4 h-4" />
                        <span>{timeLeft}s</span>
                      </div>
                    )}
                    <button
                      onClick={handleReturnToHall}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      Auction Hall
                    </button>
                  </div>
                </div>

                {/* Second-Place Risk Warning Banner during live play */}
                {selectedMode === 'second_place_risk' && phase === 'BIDDING' && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-400/50 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      <strong>2nd-Place Penalty Active:</strong> Highest bid wins the box. All
                      bidders in 2nd place (including 2nd-place ties) forfeit their bid! 3rd place
                      and lower are refunded.
                    </span>
                  </div>
                )}

                {/* Center Showcase: Mystery Box + Gavel */}
                <div className="rounded-2xl bg-black/35 border border-white/10 p-5 flex flex-col items-center text-center">
                  <div className="relative flex items-center justify-center">
                    <MysteryBoxArtwork
                      tierId={selectedBoxId}
                      opened={phase === 'BOX_OPENING' || phase === 'SETTLED'}
                      className={`w-28 h-28 sm:w-32 sm:h-32 ${
                        phase === 'BOX_OPENING' ? 'animate-auction-box' : ''
                      }`}
                    />
                    {phase === 'REVEALING_BIDS' && (
                      <div className="absolute -right-6 -top-2 animate-auction-gavel">
                        <AuctionGavelIcon className="w-14 h-14" />
                      </div>
                    )}
                  </div>

                  {phase === 'BIDDING' && (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs sm:text-sm font-semibold text-amber-200">
                        Sealed Hidden Prize Locked Inside
                      </p>
                      <p className="text-xs text-slate-400">
                        Possible Prize:{' '}
                        <span className="font-mono text-slate-200">
                          {getBoxPrizeRange(selectedBoxId).min.toLocaleString()} –{' '}
                          {getBoxPrizeRange(selectedBoxId).max.toLocaleString()} coins
                        </span>{' '}
                        (Avg ~{getBoxExpectedValue(selectedBoxId).toLocaleString()} c)
                      </p>
                    </div>
                  )}

                  {phase === 'REVEALING_BIDS' && (
                    <div className="mt-2">
                      <p className="font-serif font-bold text-lg text-amber-300">
                        Gavel Struck! Revealing Winning Bid…
                      </p>
                    </div>
                  )}

                  {(phase === 'BOX_OPENING' || phase === 'SETTLED') && revealedPrize && (
                    <div className="mt-2 space-y-1">
                      <span className="text-[11px] uppercase tracking-[0.2em] text-amber-400 font-bold">
                        Mystery Box Contents Unveiled
                      </span>
                      <div className="font-serif font-bold text-xl sm:text-2xl text-white">
                        {revealedPrize.label}
                      </div>
                      <div className="font-mono font-black text-2xl sm:text-3xl text-amber-300">
                        {revealedPrize.coins.toLocaleString()} Coins
                      </div>
                    </div>
                  )}
                </div>

                {/* ==================== MODE 1 & 3 SEALED BID CONTROLS ==================== */}
                {phase === 'BIDDING' && selectedMode !== 'penny_auction' && (
                  <div className="space-y-3">
                    {!playerSealedBid ? (
                      <>
                        <div className="flex items-center justify-between text-xs text-slate-300">
                          <span className="font-semibold">Your Secret Sealed Bid</span>
                          <span className="font-mono text-[11px] text-slate-400">
                            Min {activeBox.startingBid.toLocaleString()} · Max{' '}
                            {activeBox.maxBid.toLocaleString()} c
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={activeBox.startingBid}
                            max={activeBox.maxBid}
                            step={activeBox.minIncrement}
                            value={bidInput}
                            onChange={(e) => {
                              const n = parseInt(e.target.value, 10);
                              setBidInput(Number.isNaN(n) ? activeBox.startingBid : Math.max(0, n));
                              setErrorMsg(null);
                            }}
                            className="flex-1 min-w-0 bg-black/50 border border-white/15 focus:border-amber-400 rounded-xl px-3.5 py-2.5 font-mono font-bold text-base text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setBidInput((v) =>
                                Math.max(activeBox.startingBid, v - activeBox.minIncrement)
                              )
                            }
                            className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-mono font-bold cursor-pointer"
                          >
                            -{activeBox.minIncrement}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setBidInput((v) =>
                                Math.min(activeBox.maxBid, Math.min(balance, v + activeBox.minIncrement))
                              )
                            }
                            className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-mono font-bold cursor-pointer"
                          >
                            +{activeBox.minIncrement}
                          </button>
                        </div>

                        <button
                          onClick={handleLockSealedBid}
                          className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 hover:brightness-110 shadow-lg cursor-pointer"
                        >
                          <Lock className="w-4 h-4" />
                          Lock Sealed Bid ({bidInput.toLocaleString()} Coins Escrowed)
                        </button>
                      </>
                    ) : (
                      <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                          <span className="flex items-center gap-2 font-semibold text-emerald-200">
                            <Lock className="w-4 h-4" />
                            Your Sealed Bid Locked in Escrow
                          </span>
                          <span className="font-mono font-bold text-amber-300">
                            {playerSealedBid.amount.toLocaleString()} c
                          </span>
                        </div>
                        <button
                          onClick={concludeSealedAuction}
                          className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Gavel className="w-4 h-4" />
                          Strike Gavel & Reveal Bids Now
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== MODE 2 PENNY AUCTION CONTROLS ==================== */}
                {phase === 'BIDDING' && selectedMode === 'penny_auction' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl bg-black/40 border border-white/10 p-2.5 text-center">
                        <div className="text-[10px] uppercase text-slate-400">Hammer Price</div>
                        <div className="font-mono font-bold text-base sm:text-lg text-amber-300">
                          {pennyCurrentPrice > 0
                            ? `${pennyCurrentPrice.toLocaleString()} c`
                            : 'No Bids'}
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/40 border border-white/10 p-2.5 text-center">
                        <div className="text-[10px] uppercase text-slate-400">Highest Bidder</div>
                        <div
                          className={`font-bold text-xs sm:text-sm mt-1 truncate ${
                            pennyLeader?.isPlayer ? 'text-emerald-300' : 'text-white'
                          }`}
                        >
                          {pennyLeader ? pennyLeader.name : '—'}
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/40 border border-white/10 p-2.5 text-center">
                        <div className="text-[10px] uppercase text-slate-400">Your Fees Spent</div>
                        <div className="font-mono font-bold text-base sm:text-lg text-rose-300">
                          {pennyPlayerFees.toLocaleString()} c
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={handlePlacePennyBid}
                      disabled={Boolean(pennyLeader?.isPlayer)}
                      className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                        pennyLeader?.isPlayer
                          ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 cursor-default'
                          : 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:brightness-110 shadow-lg'
                      }`}
                    >
                      <Gavel className="w-4 h-4" />
                      {pennyLeader?.isPlayer
                        ? `You Are Leading at ${pennyCurrentPrice.toLocaleString()} c — Hold for ${timeLeft}s!`
                        : `Bid ${nextPennyPrice.toLocaleString()} c (Fee: ${activeBox.pennyFee} c · Resets Timer)`}
                    </button>

                    <p className="text-[11px] text-center text-slate-400">
                      Each bid deducts a non-refundable {activeBox.pennyFee}-coin fee. Winner pays
                      the final hammer price upon gavel strike.
                    </p>
                  </div>
                )}

                {/* ==================== SETTLED RESULT BANNER ==================== */}
                {phase === 'SETTLED' && lastOutcome && (
                  <div className="space-y-3">
                    <div
                      className={`rounded-xl border p-4 text-center ${
                        lastOutcome.playerWon
                          ? 'bg-emerald-500/15 border-emerald-400/50'
                          : lastOutcome.playerStatus === 'SECOND_PLACE_PENALTY'
                            ? 'bg-rose-500/20 border-rose-400/60'
                            : 'bg-slate-900/70 border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2">
                        {lastOutcome.playerWon ? (
                          <Trophy className="w-5 h-5 text-amber-300" />
                        ) : lastOutcome.playerStatus === 'SECOND_PLACE_PENALTY' ? (
                          <ShieldAlert className="w-5 h-5 text-rose-400" />
                        ) : (
                          <Sparkles className="w-5 h-5 text-slate-400" />
                        )}
                        <span className="font-serif font-bold text-base sm:text-lg text-white">
                          {lastOutcome.playerWon
                            ? `You Won the ${lastOutcome.boxName}!`
                            : lastOutcome.playerStatus === 'SECOND_PLACE_PENALTY'
                              ? '2nd-Place Penalty — Your Bid Was Forfeited!'
                              : lastOutcome.playerStatus === 'OUTBID_REFUNDED'
                                ? `Outbid by ${lastOutcome.winnerName} — Escrow Refunded`
                                : lastOutcome.playerStatus === 'PENNY_FEES_LOST'
                                  ? `${lastOutcome.winnerName} Claimed the Box`
                                  : `Winner: ${lastOutcome.winnerName}`}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-mono">
                        <span className="text-slate-300">
                          Winning Bid: <strong className="text-amber-300">{lastOutcome.winningBid.toLocaleString()} c</strong>
                        </span>
                        {lastOutcome.playerRefunded > 0 && (
                          <span className="text-emerald-300">
                            Refunded: <strong>+{lastOutcome.playerRefunded.toLocaleString()} c</strong>
                          </span>
                        )}
                        <span className="text-slate-300">
                          Your Net:{' '}
                          <strong
                            className={
                              lastOutcome.playerNetProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                            }
                          >
                            {lastOutcome.playerNetProfit >= 0 ? '+' : ''}
                            {lastOutcome.playerNetProfit.toLocaleString()} c
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        onClick={() => startAuction(selectedBoxId, selectedMode)}
                        className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 hover:brightness-110 shadow-lg cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Auction {activeBox.shortName} Box Again
                      </button>
                      <button
                        onClick={handleReturnToHall}
                        className="sm:w-44 py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 font-semibold text-sm text-white cursor-pointer"
                      >
                        Switch Box / Mode
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Right Sidebar: Live Bidders / Bid Reveal / Prize Table (5 cols) */}
            <aside className="lg:col-span-5 space-y-4">
              {/* Sealed Bid Reveal Table OR Live Bidders Panel */}
              <div className="rounded-2xl border border-white/10 bg-[#0c1220] p-4 sm:p-5">
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <h3 className="font-serif font-bold text-base text-amber-100">
                    {selectedMode === 'penny_auction'
                      ? 'Live Bidding Feed'
                      : rankedResults.length > 0
                        ? 'Revealed Bids & Settlement'
                        : 'Auction Floor Participants'}
                  </h3>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    4 AI + You
                  </span>
                </div>

                {/* Mode 1 & 3: Before Reveal */}
                {selectedMode !== 'penny_auction' && rankedResults.length === 0 && (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs">
                      <span className="font-bold text-amber-200">You</span>
                      <span className="font-mono text-emerald-300">
                        {playerSealedBid
                          ? `Locked (${playerSealedBid.amount.toLocaleString()} c)`
                          : 'Deciding…'}
                      </span>
                    </div>
                    {AUCTION_AI_BIDDERS.map((ai) => {
                      const locked = aiLockedIds.includes(ai.id);
                      return (
                        <div
                          key={ai.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-white/5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-200 truncate">{ai.name}</div>
                            <div className="text-[10px] text-slate-400">{ai.title}</div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              locked ? 'text-amber-300' : 'text-slate-500'
                            }`}
                          >
                            {locked ? 'Sealed Bid Ready' : 'Evaluating…'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Mode 1 & 3: Revealed Bids Table */}
                {selectedMode !== 'penny_auction' && rankedResults.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {rankedResults.map((entry) => (
                      <div
                        key={entry.participantId}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs ${
                          entry.status === 'WINNER'
                            ? 'bg-emerald-500/15 border-emerald-400/50'
                            : entry.status === 'SECOND_PENALTY'
                              ? 'bg-rose-500/15 border-rose-400/50'
                              : entry.isPlayer
                                ? 'bg-amber-500/10 border-amber-400/30'
                                : 'bg-white/[0.03] border-white/5'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white flex items-center gap-1.5">
                            {entry.rank && (
                              <span className="text-[10px] font-mono text-slate-400">
                                #{entry.rank}
                              </span>
                            )}
                            <span className="truncate">{entry.name}</span>
                          </div>
                          <div className="text-[10px] mt-0.5">
                            {entry.status === 'WINNER' && (
                              <span className="text-emerald-300 font-bold">WON MYSTERY BOX</span>
                            )}
                            {entry.status === 'SECOND_PENALTY' && (
                              <span className="text-rose-300 font-bold">2ND-PLACE PENALTY (FORFEITED)</span>
                            )}
                            {entry.status === 'REFUNDED' && (
                              <span className="text-slate-400">Escrow Refunded</span>
                            )}
                            {entry.status === 'NO_BID' && (
                              <span className="text-slate-500">Did Not Bid</span>
                            )}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-amber-200 shrink-0">
                          {entry.amount > 0 ? `${entry.amount.toLocaleString()} c` : '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Mode 2: Live Penny Feed */}
                {selectedMode === 'penny_auction' && (
                  <div className="mt-3 space-y-2">
                    {pennyFeed.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">
                        Waiting for opening bid ({activeBox.startingBid.toLocaleString()} c)…
                      </p>
                    ) : (
                      pennyFeed.map((item, idx) => (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                            idx === 0
                              ? 'bg-amber-500/15 border-amber-400/50 text-white'
                              : 'bg-white/[0.03] border-white/5 text-slate-300'
                          }`}
                        >
                          <span className={item.isPlayer ? 'font-bold text-emerald-300' : 'font-semibold'}>
                            {item.bidderName}
                          </span>
                          <span className="font-mono font-bold text-amber-300">
                            {item.price.toLocaleString()} c
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Active Box Prize Distribution */}
              <div className="rounded-2xl border border-white/10 bg-[#0c1220] p-4 sm:p-5">
                <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                  <h4 className="font-serif font-bold text-sm text-amber-100">
                    {activeBox.name} Odds
                  </h4>
                  <span className="text-[11px] font-mono text-slate-400">
                    EV ~{getBoxExpectedValue(selectedBoxId).toLocaleString()} c
                  </span>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  {activeBox.prizes.map((p) => {
                    const isHit = revealedPrize?.id === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs border ${
                          isHit
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-white font-bold'
                            : 'bg-white/[0.03] border-white/5 text-slate-300'
                        }`}
                      >
                        <span className="truncate">{p.label}</span>
                        <span className="font-mono shrink-0 text-amber-300">
                          {p.coins.toLocaleString()} c{' '}
                          <span className="text-slate-400">({(p.weight / 100).toFixed(0)}%)</span>
                        </span>
                      </div>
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
                <h3 className="font-serif font-bold text-lg text-white">Auction History & Stats</h3>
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
                  <div className="text-[10px] uppercase text-slate-400">Auctions</div>
                  <div className="font-mono font-bold text-base text-white mt-0.5">
                    {stats.auctionsPlayed}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                  <div className="text-[10px] uppercase text-slate-400">Boxes Won</div>
                  <div className="font-mono font-bold text-base text-emerald-300 mt-0.5">
                    {stats.auctionsWon}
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
                  <div className="text-[10px] uppercase text-slate-400">2nd Penalties</div>
                  <div className="font-mono font-bold text-base text-rose-400 mt-0.5">
                    {stats.secondPlacePenalties}
                  </div>
                </div>
              </div>

              {history.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  No auctions completed yet. Pick a format and place your first bid!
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
                          {item.boxName}{' '}
                          <span className="text-amber-300/80 font-normal">· {item.modeLabel}</span>
                        </div>
                        <div className="text-slate-400 truncate mt-0.5">
                          Winner: {item.winnerName} ({item.winningBid.toLocaleString()} c) · Prize:{' '}
                          {item.prizeCoins.toLocaleString()} c
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono">
                        <div
                          className={
                            item.playerNetProfit > 0
                              ? 'font-bold text-emerald-300'
                              : item.playerNetProfit < 0
                                ? 'font-bold text-rose-400'
                                : 'text-slate-400'
                          }
                        >
                          {item.playerNetProfit >= 0 ? '+' : ''}
                          {item.playerNetProfit.toLocaleString()} c
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {item.playerStatus === 'WON_BOX'
                            ? 'Won Box'
                            : item.playerStatus === 'SECOND_PLACE_PENALTY'
                              ? '2nd Penalty'
                              : item.playerStatus === 'OUTBID_REFUNDED'
                                ? 'Refunded'
                                : item.playerStatus === 'PENNY_FEES_LOST'
                                  ? 'Fees Spent'
                                  : 'Spectated'}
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
        gameId="blind_auction"
        isOpen={showRules}
        onClose={() => setShowRules(false)}
      />
    </div>
  );
};
