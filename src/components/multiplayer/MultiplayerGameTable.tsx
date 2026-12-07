import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudGameSeat,
  CloudGameState,
  CloudMember,
  CloudPlayerAction,
  CloudPrivateHand,
  CloudRoom,
  CloudRoundResult,
  abortCurrentRound,
  returnRoomToLobby,
  sendPresenceHeartbeat,
  startMultiplayerRound,
} from '../../services/cloudMultiplayer';
import { getGameConfig } from '../../services/multiplayerGames';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { BlackjackTable } from './BlackjackTable';
import { PokerTable } from './PokerTable';
import { TeenPattiTable } from './TeenPattiTable';
import { RouletteTable } from './RouletteTable';
import { DiceArenaTable } from './DiceArenaTable';
import { HiLoTable } from './HiLoTable';
import { HorseRacingTable } from './HorseRacingTable';
import {
  AlertTriangle,
  Coins,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';

interface MultiplayerGameTableProps {
  room: CloudRoom;
  members: CloudMember[];
  gameState: CloudGameState;
  privateHand: CloudPrivateHand | null;
  playerActions: Record<string, CloudPlayerAction>;
  results: CloudRoundResult[];
  currentUid: string;
  onUpdateProfile: () => void;
  onActionError: (msg: string | null) => void;
}

function getAvatarEmoji(avatar: string): string {
  switch (avatar) {
    case 'crown':
      return '👑';
    case 'lion':
      return '🦁';
    case 'diamond':
      return '💎';
    case 'star':
      return '⭐';
    case 'fire':
      return '🔥';
    default:
      return '♠';
  }
}

function hasSettledRound(uid: string, roundId: string): boolean {
  try {
    const raw = localStorage.getItem(`royal_ace_mp_settled_${uid}`);
    if (!raw) return false;
    const ids = JSON.parse(raw);
    return Array.isArray(ids) && ids.includes(roundId);
  } catch {
    return false;
  }
}

function markRoundSettled(uid: string, roundId: string): void {
  try {
    const key = `royal_ace_mp_settled_${uid}`;
    const raw = localStorage.getItem(key);
    const prev = raw ? JSON.parse(raw) : [];
    const next = [roundId, ...(Array.isArray(prev) ? prev : [])].slice(0, 80);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export const MultiplayerGameTable: React.FC<MultiplayerGameTableProps> = ({
  room,
  members,
  gameState,
  privateHand,
  playerActions,
  results,
  currentUid,
  onUpdateProfile,
  onActionError,
}) => {
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [animCompletedRoundId, setAnimCompletedRoundId] = useState<string | null>(null);
  const settledInMemoryRef = useRef<Set<string>>(new Set());

  const isHost = room.hostId === currentUid;
  const isMyTurn = gameState.phase === 'playing' && gameState.currentTurnUid === currentUid;
  const mySeat: CloudGameSeat | undefined = gameState.seats[currentUid];
  const activeTurnSeat = gameState.currentTurnUid
    ? gameState.seats[gameState.currentTurnUid]
    : undefined;
  const activeTurnMember = members.find(m => m.uid === gameState.currentTurnUid);
  const gameConfig = getGameConfig(gameState.gameId);

  const handleAnimComplete = useCallback((roundId: string) => {
    setAnimCompletedRoundId(roundId);
  }, []);

  // Determine if animated games (Roulette spin / Horse Racing) have finished animating
  const isAnimatedGame =
    gameState.gameId === 'roulette' || gameState.gameId === 'horse_racing';

  const hasAnimationElapsed = (() => {
    if (!isAnimatedGame || gameState.phase !== 'round_over') return true;
    if (animCompletedRoundId === gameState.roundId) return true;
    const payload = gameState.payload || {};
    if (gameState.gameId === 'roulette') {
      const started = Number(payload.spinStartedAt || 0);
      const dur = Number(payload.spinDurationMs || 4200);
      return started > 0 && Date.now() - started >= dur;
    }
    if (gameState.gameId === 'horse_racing') {
      const started = Number(payload.raceStartedAt || 0);
      const dur = Number(payload.raceDurationMs || 8500);
      return started > 0 && Date.now() - started >= dur;
    }
    return true;
  })();

  // Settle local virtual wallet strictly ONCE per completed roundId (and after spin/race animation completes)
  useEffect(() => {
    if (gameState.phase !== 'round_over' || !mySeat || !gameState.roundId) return;
    if (!hasAnimationElapsed) return;
    if (
      settledInMemoryRef.current.has(gameState.roundId) ||
      hasSettledRound(currentUid, gameState.roundId)
    ) {
      return;
    }

    settledInMemoryRef.current.add(gameState.roundId);
    markRoundSettled(currentUid, gameState.roundId);

    const gameSlug = gameState.gameId;
    const gameLabel = `Multiplayer ${gameConfig.name}`;
    const currentProfile = storageManager.getProfile();
    const effectiveBet = Math.min(Math.max(0, mySeat.bet), currentProfile.coins);

    if (effectiveBet > 0) {
      storageManager.executeTransaction(
        'bet',
        gameSlug,
        effectiveBet,
        `${gameLabel} Round #${gameState.roundNumber} stake`
      );
    }

    if (mySeat.payout > 0) {
      const txType = mySeat.outcome === 'push' ? 'refund' : 'win';
      storageManager.executeTransaction(
        txType,
        gameSlug,
        mySeat.payout,
        `${gameLabel} Round #${gameState.roundNumber} (${mySeat.handRank || mySeat.outcome})`
      );
      if (mySeat.outcome === 'win' || mySeat.outcome === 'blackjack' || mySeat.netDelta > 0) {
        soundManager.playWin();
      }
    }

    const didWin =
      mySeat.outcome === 'win' || mySeat.outcome === 'blackjack' || mySeat.netDelta > 0;
    storageManager.recordGameRound(gameSlug, didWin, mySeat.payout);
    onUpdateProfile();

    const updatedCoins = storageManager.getProfile().coins;
    void sendPresenceHeartbeat(room.id, currentUid, true, updatedCoins);
  }, [
    gameState.phase,
    gameState.roundId,
    gameState.gameId,
    gameState.roundNumber,
    hasAnimationElapsed,
    mySeat,
    currentUid,
    room.id,
    gameConfig.name,
    onUpdateProfile,
  ]);

  const handleNextRound = async () => {
    if (!isHost || submitting) return;
    soundManager.playCardDeal();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await startMultiplayerRound(room.id, currentUid);
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackToLobby = async () => {
    if (!isHost || submitting) return;
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      await returnRoomToLobby(room.id, currentUid);
    } catch {
      onActionError('Could not return room to waiting lobby.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAbortStalled = async () => {
    if (!isHost || submitting) return;
    soundManager.playButtonClick();
    setSubmitting(true);
    try {
      await abortCurrentRound(
        room.id,
        currentUid,
        'Host ended stalled round after player disconnect.'
      );
    } catch {
      onActionError('Could not abort stalled round.');
    } finally {
      setSubmitting(false);
    }
  };

  const stageLabel = (() => {
    if (gameState.phase === 'round_over') {
      if (!hasAnimationElapsed) {
        return gameState.gameId === 'roulette' ? 'WHEEL SPINNING' : 'LIVE RACE';
      }
      return 'ROUND SETTLED';
    }
    switch (gameState.stage) {
      case 'betting':
        return 'BETTING OPEN';
      case 'player_turns':
        return 'PLAYER TURNS';
      case 'preflop':
        return 'PRE-FLOP';
      case 'flop':
        return 'FLOP';
      case 'turn':
        return 'TURN';
      case 'river':
        return 'RIVER';
      case 'sideshow':
        return 'SIDESHOW';
      case 'rolling':
        return 'DICE ROLLED';
      case 'revealing':
        return 'CARD REVEALED';
      case 'racing':
        return 'RACING';
      case 'showdown':
        return 'SHOWDOWN';
      default:
        return String(gameState.stage).toUpperCase();
    }
  })();

  const hideSpoiledTicker = isAnimatedGame && gameState.phase === 'round_over' && !hasAnimationElapsed;

  return (
    <div className="space-y-5">
      {/* Live Casino Felt Arena */}
      <div className="rounded-3xl bg-gradient-to-b from-[#0b261d] via-[#081c16] to-[#0b1018] border-2 border-amber-500/35 p-4 sm:p-6 shadow-2xl space-y-5 relative overflow-hidden">
        {/* Top Table Telemetry Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-emerald-500/20">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 font-mono text-xs font-bold uppercase">
              Round #{gameState.roundNumber}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider">
              {stageLabel}
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-black/40 border border-amber-500/35">
              <Coins className="w-4 h-4 text-amber-400" />
              <span className="text-[11px] text-slate-400 uppercase font-semibold">
                {gameState.gameId === 'poker' || gameState.gameId === 'teen_patti'
                  ? 'Pot'
                  : 'Table Stakes'}
              </span>
              <span className="font-mono font-black text-sm text-amber-300">
                {gameState.pot.toLocaleString()}
              </span>
            </div>

            {(gameState.gameId === 'poker' || gameState.gameId === 'teen_patti') &&
              gameState.phase === 'playing' && (
                <div className="px-3 py-1 rounded-xl bg-black/40 border border-slate-700 text-xs font-mono text-slate-200">
                  {gameState.gameId === 'teen_patti' ? 'Blind Stake: ' : 'Current Bet: '}
                  <span className="text-amber-300 font-bold">{gameState.currentBet}</span>
                </div>
              )}
          </div>
        </div>

        {/* Synchronized Action Ticker */}
        <div
          className={`rounded-xl px-4 py-2.5 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 border ${
            gameState.phase === 'round_over' && hasAnimationElapsed
              ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
              : isMyTurn
              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
              : 'bg-black/35 border-slate-700/80 text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {gameState.phase === 'round_over' && hasAnimationElapsed ? (
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>
              {hideSpoiledTicker
                ? gameState.gameId === 'roulette'
                  ? 'Bets are locked! Wheel is spinning — awaiting winning pocket...'
                  : 'Gates open! Royal Thoroughbreds are racing down the turf...'
                : gameState.lastAction}
            </span>
          </div>

          {gameState.phase === 'playing' && activeTurnSeat && (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                isMyTurn
                  ? 'bg-amber-400 text-slate-950 animate-pulse'
                  : 'bg-slate-800 text-amber-300'
              }`}
            >
              {isMyTurn ? 'Your Turn — Act Now' : `${activeTurnSeat.name}'s Turn`}
            </span>
          )}
        </div>

        {/* Dispatch to Active Multiplayer Game Table (All 7 Games) */}
        {gameState.gameId === 'blackjack' && (
          <BlackjackTable
            room={room}
            members={members}
            gameState={gameState}
            currentUid={currentUid}
            onActionError={onActionError}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {gameState.gameId === 'poker' && (
          <PokerTable
            room={room}
            members={members}
            gameState={gameState}
            privateHand={privateHand}
            currentUid={currentUid}
            onActionError={onActionError}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {gameState.gameId === 'teen_patti' && (
          <TeenPattiTable
            room={room}
            members={members}
            gameState={gameState}
            privateHand={privateHand}
            playerActions={playerActions}
            currentUid={currentUid}
            onActionError={onActionError}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {gameState.gameId === 'roulette' && (
          <RouletteTable
            room={room}
            members={members}
            gameState={gameState}
            playerActions={playerActions}
            currentUid={currentUid}
            onActionError={onActionError}
            onAnimationComplete={handleAnimComplete}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {gameState.gameId === 'dice' && (
          <DiceArenaTable
            room={room}
            gameState={gameState}
            playerActions={playerActions}
            currentUid={currentUid}
            onActionError={onActionError}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {gameState.gameId === 'hilo' && (
          <HiLoTable
            room={room}
            gameState={gameState}
            playerActions={playerActions}
            currentUid={currentUid}
            onActionError={onActionError}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {gameState.gameId === 'horse_racing' && (
          <HorseRacingTable
            room={room}
            gameState={gameState}
            playerActions={playerActions}
            currentUid={currentUid}
            onActionError={onActionError}
            onAnimationComplete={handleAnimComplete}
            getAvatarEmoji={getAvatarEmoji}
          />
        )}

        {/* Shared Footer Controls: Host Disconnect Recovery OR Next Round / Lobby */}
        {gameState.phase === 'playing' && isHost && activeTurnMember && !activeTurnMember.online && (
          <div className="pt-3 border-t border-emerald-500/20 flex justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAbortStalled()}
              className="px-3.5 py-2 rounded-xl bg-amber-950/70 hover:bg-amber-900/70 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              <span>End Stalled Round</span>
            </button>
          </div>
        )}

        {gameState.phase === 'round_over' && hasAnimationElapsed && (
          <div className="pt-3 border-t border-emerald-500/20 w-full flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-300">
              {isHost
                ? `Round complete! Start the next synchronized ${gameConfig.shortName} round or return to the lobby.`
                : `Round complete! Waiting for the host to start the next ${gameConfig.shortName} round.`}
            </div>

            {isHost && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleNextRound()}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-serif font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-1.5 disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>Next Round</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleBackToLobby()}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Lobby</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Completed Round History Log */}
      {results.length > 0 && (
        <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="font-serif font-bold text-sm text-slate-100 flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Synchronized Table History</span>
            </h4>
            <span className="text-[11px] text-slate-400 font-mono">
              {results.length} {results.length === 1 ? 'round' : 'rounds'}
            </span>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {results.map(r => (
              <div
                key={r.id}
                className="px-3 py-2 rounded-xl bg-[#171a25] border border-slate-800/90 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono font-bold text-amber-400 mr-2">#{r.roundNumber}</span>
                  <span className="text-slate-200">{r.summary}</span>
                </div>
                <span className="font-mono text-[11px] text-emerald-400 shrink-0">
                  {r.pot.toLocaleString()} pot
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
