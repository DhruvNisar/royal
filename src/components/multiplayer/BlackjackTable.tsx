import React, { useState } from 'react';
import {
  CloudGameSeat,
  CloudGameState,
  CloudMember,
  CloudRoom,
  performBlackjackAction,
} from '../../services/cloudMultiplayer';
import { canSplitBlackjackHand } from '../../services/multiplayerGames';
import { calculateBlackjackScore } from '../../utils/cards';
import { PlayingCard } from '../common/PlayingCard';
import { soundManager } from '../../services/sound';
import { CheckCircle2, Crown, Loader2, Shield, Split, XCircle } from 'lucide-react';

interface BlackjackTableProps {
  room: CloudRoom;
  members: CloudMember[];
  gameState: CloudGameState;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  getAvatarEmoji: (avatar: string) => string;
}

export const BlackjackTable: React.FC<BlackjackTableProps> = ({
  room,
  members,
  gameState,
  currentUid,
  onActionError,
  getAvatarEmoji,
}) => {
  const [submitting, setSubmitting] = useState(false);

  const isMyTurn = gameState.phase === 'playing' && gameState.currentTurnUid === currentUid;
  const mySeat = gameState.seats[currentUid];
  const hasSplit = Boolean(mySeat?.splitCards && mySeat.splitCards.length > 0);
  const activeHandCards =
    hasSplit && mySeat?.activeHandIndex === 1 ? mySeat.splitCards || [] : mySeat?.cards || [];
  const canSplit = Boolean(isMyTurn && mySeat && !hasSplit && canSplitBlackjackHand(mySeat.cards));
  const canDouble = Boolean(isMyTurn && activeHandCards.length === 2);

  const orderedSeats = gameState.turnOrder
    .map(uid => gameState.seats[uid])
    .filter((s): s is CloudGameSeat => Boolean(s));

  const dealerDisplayCards = gameState.dealerCards.map((c, idx) =>
    gameState.phase === 'playing' && idx === 1 ? { ...c, isHidden: true } : c
  );
  const dealerVisibleScore = calculateBlackjackScore(dealerDisplayCards).score;

  const handleMove = async (action: 'hit' | 'stand' | 'double' | 'split') => {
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

  return (
    <div className="space-y-5">
      {/* Shared House Dealer */}
      <div className="flex flex-col items-center justify-center py-3 px-4 rounded-2xl bg-black/30 border border-emerald-500/20 space-y-2.5">
        <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-emerald-300/90 font-bold">
          <Shield className="w-3.5 h-3.5 text-amber-400" />
          <span>Royal House Dealer</span>
          <span className="px-2 py-0.5 rounded bg-black/60 border border-amber-500/40 font-mono text-amber-300">
            {gameState.phase === 'playing' ? `${dealerVisibleScore}+` : dealerVisibleScore}
          </span>
        </div>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {dealerDisplayCards.map(card => (
            <PlayingCard key={card.id} card={card} size="md" />
          ))}
        </div>
      </div>

      {/* 2–5 Seated Players */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {orderedSeats.map(seat => {
          const isMe = seat.uid === currentUid;
          const isActing = gameState.phase === 'playing' && gameState.currentTurnUid === seat.uid;
          const isWinner = gameState.winnerUids.includes(seat.uid);
          const memberInfo = members.find(m => m.uid === seat.uid);
          const isOnline = memberInfo ? memberInfo.online : false;
          const seatHasSplit = Boolean(seat.splitCards && seat.splitCards.length > 0);
          const h1Score = calculateBlackjackScore(seat.cards).score;
          const h2Score = seatHasSplit ? calculateBlackjackScore(seat.splitCards || []).score : 0;

          return (
            <div
              key={seat.uid}
              className={`rounded-2xl p-4 border transition-all space-y-3 ${
                isWinner
                  ? 'bg-amber-500/15 border-amber-400 shadow-lg shadow-amber-500/20'
                  : isActing
                  ? 'bg-emerald-950/60 border-amber-400 ring-2 ring-amber-400/50 shadow-lg'
                  : seat.status === 'busted' && (!seatHasSplit || seat.splitStatus === 'busted')
                  ? 'bg-black/45 border-slate-800 opacity-75'
                  : 'bg-black/40 border-emerald-500/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="relative w-9 h-9 rounded-full bg-slate-900 border border-amber-400/50 flex items-center justify-center text-base shrink-0">
                    {getAvatarEmoji(seat.avatar)}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-slate-950 ${
                        isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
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
                          : seat.status === 'busted'
                          ? 'bg-red-950 text-red-300'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {isActing ? 'Acting' : `${h1Score} · ${seat.status}`}
                    </span>
                  )}
                </div>
              </div>

              {/* Main Hand + Optional Split Hand */}
              {seatHasSplit ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className={`p-2 rounded-xl border ${
                      isActing && (seat.activeHandIndex ?? 0) === 0
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-800 bg-black/30'
                    }`}
                  >
                    <div className="text-[10px] font-mono text-amber-300 mb-1.5">
                      Hand 1 · {h1Score} ({seat.status})
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {seat.cards.map(card => (
                        <PlayingCard key={card.id} card={card} size="sm" isHighlighted={isWinner} />
                      ))}
                    </div>
                  </div>
                  <div
                    className={`p-2 rounded-xl border ${
                      isActing && seat.activeHandIndex === 1
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-800 bg-black/30'
                    }`}
                  >
                    <div className="text-[10px] font-mono text-amber-300 mb-1.5">
                      Hand 2 · {h2Score} ({seat.splitStatus})
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {(seat.splitCards || []).map(card => (
                        <PlayingCard key={card.id} card={card} size="sm" isHighlighted={isWinner} />
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  {seat.cards.map(card => (
                    <PlayingCard key={card.id} card={card} size="sm" isHighlighted={isWinner} />
                  ))}
                </div>
              )}

              {seat.handRank && (
                <div className="text-[11px] text-slate-300 font-medium">{seat.handRank}</div>
              )}
            </div>
          );
        })}
      </div>

      {/* Blackjack Controls */}
      {gameState.phase === 'playing' && (
        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleMove('hit')}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {submitting && isMyTurn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Hit</span>
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleMove('stand')}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Stand
          </button>
          <button
            type="button"
            disabled={!canDouble || submitting}
            onClick={() => void handleMove('double')}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Double Down
          </button>
          <button
            type="button"
            disabled={!canSplit || submitting}
            onClick={() => void handleMove('split')}
            className="px-4 py-2.5 rounded-xl bg-purple-950/80 hover:bg-purple-900 border border-purple-500/50 text-purple-200 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <Split className="w-3.5 h-3.5" />
            <span>Split Pair</span>
          </button>
        </div>
      )}
    </div>
  );
};
