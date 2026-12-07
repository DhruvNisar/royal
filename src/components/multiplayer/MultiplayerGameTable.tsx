import React, { useEffect, useRef, useState } from 'react';
import {
  CloudGameSeat,
  CloudGameState,
  CloudMember,
  CloudRoom,
  CloudRoundResult,
  abortCurrentRound,
  performBlackjackAction,
  performPokerAction,
  returnRoomToLobby,
  sendPresenceHeartbeat,
  startMultiplayerRound,
} from '../../services/cloudMultiplayer';
import { PlayingCard } from '../common/PlayingCard';
import { calculateBlackjackScore } from '../../utils/cards';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Crown,
  Loader2,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';

interface MultiplayerGameTableProps {
  room: CloudRoom;
  members: CloudMember[];
  gameState: CloudGameState;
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
    const next = [roundId, ...(Array.isArray(prev) ? prev : [])].slice(0, 60);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export const MultiplayerGameTable: React.FC<MultiplayerGameTableProps> = ({
  room,
  members,
  gameState,
  results,
  currentUid,
  onUpdateProfile,
  onActionError,
}) => {
  const [submitting, setSubmitting] = useState<boolean>(false);
  const settledInMemoryRef = useRef<Set<string>>(new Set());

  const isHost = room.hostId === currentUid;
  const isMyTurn = gameState.phase === 'playing' && gameState.currentTurnUid === currentUid;
  const mySeat: CloudGameSeat | undefined = gameState.seats[currentUid];
  const activeTurnSeat = gameState.currentTurnUid
    ? gameState.seats[gameState.currentTurnUid]
    : undefined;
  const activeTurnMember = members.find(m => m.uid === gameState.currentTurnUid);

  // Settle local virtual wallet ONCE per completed roundId
  useEffect(() => {
    if (gameState.phase !== 'round_over' || !mySeat || !gameState.roundId) return;
    if (
      settledInMemoryRef.current.has(gameState.roundId) ||
      hasSettledRound(currentUid, gameState.roundId)
    ) {
      return;
    }

    settledInMemoryRef.current.add(gameState.roundId);
    markRoundSettled(currentUid, gameState.roundId);

    const gameSlug = gameState.gameId === 'blackjack' ? 'blackjack' : 'poker';
    const gameLabel = gameState.gameId === 'blackjack' ? 'Multiplayer Blackjack' : 'Multiplayer Hold\'em';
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
      if (mySeat.outcome === 'win' || mySeat.outcome === 'blackjack') {
        soundManager.playWin();
      }
    }

    const didWin = mySeat.outcome === 'win' || mySeat.outcome === 'blackjack';
    storageManager.recordGameRound(gameSlug, didWin, mySeat.payout);
    onUpdateProfile();

    // Update displayed chip stack on seat member doc
    const updatedCoins = storageManager.getProfile().coins;
    void sendPresenceHeartbeat(room.id, currentUid, true, updatedCoins);
  }, [gameState.phase, gameState.roundId, gameState.gameId, gameState.roundNumber, mySeat, currentUid, room.id, onUpdateProfile]);

  const handleBlackjackMove = async (action: 'hit' | 'stand' | 'double') => {
    if (!isMyTurn || submitting) return;
    soundManager.playCardDeal();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await performBlackjackAction(room.id, currentUid, action);
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePokerMove = async (action: 'fold' | 'check_call' | 'raise') => {
    if (!isMyTurn || submitting) return;
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await performPokerAction(room.id, currentUid, action);
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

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
      await abortCurrentRound(room.id, currentUid, 'Host ended stalled round after player disconnect.');
    } catch {
      onActionError('Could not abort stalled round.');
    } finally {
      setSubmitting(false);
    }
  };

  const orderedSeats = gameState.turnOrder
    .map(uid => gameState.seats[uid])
    .filter((s): s is CloudGameSeat => Boolean(s));

  const dealerDisplayCards =
    gameState.gameId === 'blackjack'
      ? gameState.dealerCards.map((c, idx) =>
          gameState.phase === 'playing' && idx === 1 ? { ...c, isHidden: true } : c
        )
      : [];

  const dealerVisibleScore =
    gameState.gameId === 'blackjack'
      ? calculateBlackjackScore(dealerDisplayCards).score
      : 0;

  const toCallAmount =
    gameState.gameId === 'poker' && mySeat
      ? Math.max(0, gameState.currentBet - mySeat.streetBet)
      : 0;

  return (
    <div className="space-y-5">
      {/* Live Casino Felt Arena */}
      <div className="rounded-3xl bg-gradient-to-b from-[#0b261d] via-[#081c16] to-[#0b1018] border-2 border-amber-500/35 p-4 sm:p-6 shadow-2xl space-y-5 relative overflow-hidden">
        {/* Top Table Telemetry Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-emerald-500/20">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 font-mono text-xs font-bold uppercase">
              Round #{gameState.roundNumber}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider">
              {gameState.gameId === 'blackjack'
                ? gameState.phase === 'round_over'
                  ? 'Dealer Settled'
                  : 'Player Turns'
                : gameState.stage.toUpperCase()}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-black/40 border border-amber-500/35">
              <Coins className="w-4 h-4 text-amber-400" />
              <span className="text-[11px] text-slate-400 uppercase font-semibold">
                {gameState.gameId === 'poker' ? 'Pot' : 'Table Stakes'}
              </span>
              <span className="font-mono font-black text-sm text-amber-300">
                {gameState.pot.toLocaleString()}
              </span>
            </div>

            {gameState.gameId === 'poker' && gameState.phase === 'playing' && (
              <div className="px-3 py-1 rounded-xl bg-black/40 border border-slate-700 text-xs font-mono text-slate-200">
                Bet: <span className="text-amber-300 font-bold">{gameState.currentBet}</span>
              </div>
            )}
          </div>
        </div>

        {/* Synchronized Action Ticker */}
        <div
          className={`rounded-xl px-4 py-2.5 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 border ${
            gameState.phase === 'round_over'
              ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
              : isMyTurn
              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
              : 'bg-black/35 border-slate-700/80 text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {gameState.phase === 'round_over' ? (
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>{gameState.lastAction}</span>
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

        {/* Center Board: Blackjack Dealer OR Texas Hold'em Community Cards */}
        {gameState.gameId === 'blackjack' ? (
          <div className="flex flex-col items-center justify-center py-2 space-y-2.5">
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-emerald-300/90 font-bold">
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              <span>Royal House Dealer</span>
              <span className="px-2 py-0.5 rounded bg-black/50 border border-amber-500/40 font-mono text-amber-300">
                {gameState.phase === 'playing' ? `${dealerVisibleScore}+` : dealerVisibleScore}
              </span>
            </div>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {dealerDisplayCards.map(card => (
                <PlayingCard key={card.id} card={card} size="md" />
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-2 space-y-2.5">
            <div className="text-xs uppercase tracking-widest text-emerald-300/90 font-bold">
              Community Board ({gameState.communityCards.length} / 5)
            </div>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {[0, 1, 2, 3, 4].map(slotIdx => {
                const card = gameState.communityCards[slotIdx];
                if (card) {
                  return <PlayingCard key={card.id} card={card} size="md" />;
                }
                return (
                  <div
                    key={`slot_${slotIdx}`}
                    className="w-14 h-20 sm:w-16 sm:h-24 rounded-md border border-dashed border-emerald-500/30 bg-black/25 flex items-center justify-center text-[10px] text-emerald-500/50 font-mono"
                  >
                    {slotIdx < 3 ? 'FLOP' : slotIdx === 3 ? 'TURN' : 'RIVER'}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Seated Players Hands Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {orderedSeats.map(seat => {
            const isMe = seat.uid === currentUid;
            const isActing =
              gameState.phase === 'playing' && gameState.currentTurnUid === seat.uid;
            const isWinner = gameState.winnerUids.includes(seat.uid);
            const memberInfo = members.find(m => m.uid === seat.uid);
            const isOnline = memberInfo ? memberInfo.online : false;

            const cardsToShow = seat.cards.map(c => {
              if (
                gameState.gameId === 'poker' &&
                !isMe &&
                gameState.phase === 'playing'
              ) {
                return { ...c, isHidden: true };
              }
              if (
                gameState.gameId === 'poker' &&
                !isMe &&
                seat.status === 'folded'
              ) {
                return { ...c, isHidden: true };
              }
              return c;
            });

            return (
              <div
                key={seat.uid}
                className={`rounded-2xl p-4 border transition-all space-y-3 ${
                  isWinner
                    ? 'bg-amber-500/15 border-amber-400 shadow-lg shadow-amber-500/20'
                    : isActing
                    ? 'bg-emerald-950/60 border-amber-400 ring-2 ring-amber-400/50 shadow-lg'
                    : seat.status === 'folded' || seat.status === 'busted'
                    ? 'bg-black/45 border-slate-800 opacity-75'
                    : 'bg-black/40 border-emerald-500/25'
                }`}
              >
                {/* Seat Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="relative w-9 h-9 rounded-full bg-slate-900 border border-amber-400/50 flex items-center justify-center text-base shrink-0">
                      {getAvatarEmoji(seat.avatar)}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-slate-950 ${
                          isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                        title={isOnline ? 'Online' : 'Offline'}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs sm:text-sm text-slate-100 truncate">
                          {seat.name}
                        </span>
                        {isMe && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            You
                          </span>
                        )}
                        {room.hostId === seat.uid && (
                          <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-amber-300/90">
                        Stake: {seat.bet.toLocaleString()} coins
                      </div>
                    </div>
                  </div>

                  {/* Live Score / Outcome Badge */}
                  <div className="text-right shrink-0">
                    {gameState.phase === 'round_over' ? (
                      <div className="space-y-0.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            seat.outcome === 'win' || seat.outcome === 'blackjack'
                              ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                              : seat.outcome === 'push'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                              : 'bg-red-500/20 text-red-300 border border-red-400/40'
                          }`}
                        >
                          {seat.outcome === 'win' || seat.outcome === 'blackjack' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : seat.outcome === 'lose' ? (
                            <XCircle className="w-3 h-3" />
                          ) : null}
                          {seat.outcome}
                        </span>
                        <div
                          className={`text-[11px] font-mono font-bold ${
                            seat.netDelta > 0
                              ? 'text-emerald-400'
                              : seat.netDelta < 0
                              ? 'text-red-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {seat.netDelta > 0 ? `+${seat.netDelta}` : seat.netDelta}
                        </div>
                      </div>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          isActing
                            ? 'bg-amber-400 text-slate-950'
                            : seat.status === 'busted' || seat.status === 'folded'
                            ? 'bg-red-950 text-red-300'
                            : seat.status === 'stood' || seat.status === 'blackjack'
                            ? 'bg-emerald-950 text-emerald-300'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {isActing
                          ? 'Acting'
                          : gameState.gameId === 'blackjack'
                          ? `${seat.score} · ${seat.status}`
                          : seat.status}
                      </span>
                    )}
                  </div>
                </div>

                {/* Cards Row */}
                <div className="flex items-center gap-2 flex-wrap">
                  {cardsToShow.map(card => (
                    <PlayingCard
                      key={card.id}
                      card={card}
                      size="sm"
                      isHighlighted={isWinner}
                    />
                  ))}
                </div>

                {seat.handRank && (
                  <div className="text-[11px] text-slate-300 font-medium">
                    {seat.handRank}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Player Action Controls */}
        <div className="pt-3 border-t border-emerald-500/20 flex flex-wrap items-center justify-between gap-3">
          {gameState.phase === 'playing' ? (
            <>
              {gameState.gameId === 'blackjack' ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!isMyTurn || submitting}
                    onClick={() => void handleBlackjackMove('hit')}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
                  >
                    {submitting && isMyTurn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Hit</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || submitting}
                    onClick={() => void handleBlackjackMove('stand')}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Stand
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || submitting || (mySeat?.cards.length ?? 0) !== 2}
                    onClick={() => void handleBlackjackMove('double')}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Double Down (+{mySeat?.bet ?? room.minBet})
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!isMyTurn || submitting}
                    onClick={() => void handlePokerMove('fold')}
                    className="px-4 py-2.5 rounded-xl bg-red-950/90 hover:bg-red-900 border border-red-500/50 text-red-200 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Fold
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || submitting}
                    onClick={() => void handlePokerMove('check_call')}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
                  >
                    {submitting && isMyTurn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{toCallAmount > 0 ? `Call ${toCallAmount}` : 'Check'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isMyTurn || submitting}
                    onClick={() => void handlePokerMove('raise')}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Raise +{gameState.minBet}
                  </button>
                </div>
              )}

              {/* Host Recovery if active turn player disconnected */}
              {isHost && activeTurnMember && !activeTurnMember.online && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleAbortStalled()}
                  className="px-3.5 py-2 rounded-xl bg-amber-950/70 hover:bg-amber-900/70 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span>End Stalled Round</span>
                </button>
              )}
            </>
          ) : (
            <div className="w-full flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-300">
                {isHost
                  ? 'Round complete! Deal the next synchronized hand or return to the lobby.'
                  : 'Round complete! Waiting for the host to deal the next hand.'}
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
                    <span>Deal Next Hand</span>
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
