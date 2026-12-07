import React, { useEffect, useRef, useState } from 'react';
import {
  CloudGameSeat,
  CloudGameState,
  CloudMember,
  CloudPrivateHand,
  CloudRoom,
  finalizePokerShowdown,
  performPokerAction,
} from '../../services/cloudMultiplayer';
import { PokerSidePot } from '../../services/multiplayerGames';
import { Card } from '../../types';
import { PlayingCard } from '../common/PlayingCard';
import { soundManager } from '../../services/sound';
import { CheckCircle2, Crown, Flame, Loader2, Lock, XCircle } from 'lucide-react';

interface PokerTableProps {
  room: CloudRoom;
  members: CloudMember[];
  gameState: CloudGameState;
  privateHand: CloudPrivateHand | null;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  getAvatarEmoji: (avatar: string) => string;
}

const HIDDEN_HOLE_CARDS: Card[] = [
  { id: 'hidden_1', suit: 'spades', rank: 'A', value: 11, isHidden: true },
  { id: 'hidden_2', suit: 'hearts', rank: 'K', value: 10, isHidden: true },
];

export const PokerTable: React.FC<PokerTableProps> = ({
  room,
  members,
  gameState,
  privateHand,
  currentUid,
  onActionError,
  getAvatarEmoji,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const showdownResolvedRef = useRef<string | null>(null);

  const isHost = room.hostId === currentUid;
  const isMyTurn = gameState.phase === 'playing' && gameState.currentTurnUid === currentUid;
  const mySeat = gameState.seats[currentUid];
  const payload = gameState.payload || {};
  const dealerUid = String(payload.dealerUid || '');
  const sbUid = String(payload.sbUid || '');
  const bbUid = String(payload.bbUid || '');
  const sidePots = Array.isArray(payload.sidePots) ? (payload.sidePots as PokerSidePot[]) : [];
  const showdownPending = gameState.phase === 'playing' && gameState.stage === 'showdown';

  // Host automatically resolves Poker Showdown using privateHands docs
  useEffect(() => {
    if (!isHost || !showdownPending) return;
    if (showdownResolvedRef.current === gameState.roundId) return;
    showdownResolvedRef.current = gameState.roundId;
    void finalizePokerShowdown(room.id, currentUid).then(res => {
      if (!res.success) {
        showdownResolvedRef.current = null;
      }
    });
  }, [isHost, showdownPending, gameState.roundId, room.id, currentUid]);

  const toCallAmount = mySeat ? Math.max(0, gameState.currentBet - mySeat.streetBet) : 0;
  const myStack = mySeat?.chipsRemaining ?? 0;

  const orderedSeats = gameState.turnOrder
    .map(uid => gameState.seats[uid])
    .filter((s): s is CloudGameSeat => Boolean(s));

  const handleMove = async (
    action: 'fold' | 'check_call' | 'raise' | 'all_in',
    raiseAmount?: number
  ) => {
    if (!isMyTurn || submitting) return;
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await performPokerAction(room.id, currentUid, action, raiseAmount);
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Center Community Board & Side Pots */}
      <div className="flex flex-col items-center justify-center py-3 px-4 rounded-2xl bg-black/30 border border-emerald-500/20 space-y-3">
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs uppercase tracking-widest text-emerald-300/90 font-bold">
          <span>Community Board ({gameState.communityCards.length} / 5)</span>
          {sidePots.length > 1 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-[10px] text-amber-300 font-mono">
              {sidePots.length} Side Pots Active
            </span>
          )}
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

        {sidePots.length > 1 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {sidePots.map((sp, i) => (
              <span
                key={`sp_${i}`}
                className="px-2 py-0.5 rounded bg-black/50 border border-amber-500/30 text-[10px] font-mono text-amber-200"
              >
                {i === 0 ? 'Main Pot' : `Side Pot ${i}`}: {sp.amount.toLocaleString()}
              </span>
            ))}
          </div>
        )}

        {showdownPending && (
          <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Evaluating Showdown hands...</span>
            {isHost && (
              <button
                type="button"
                onClick={() => void finalizePokerShowdown(room.id, currentUid)}
                className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[10px] uppercase"
              >
                Reveal Now
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2–6 Seated Poker Players */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {orderedSeats.map(seat => {
          const isMe = seat.uid === currentUid;
          const isActing = gameState.phase === 'playing' && gameState.currentTurnUid === seat.uid;
          const isWinner = gameState.winnerUids.includes(seat.uid);
          const memberInfo = members.find(m => m.uid === seat.uid);
          const isOnline = memberInfo ? memberInfo.online : false;

          // Private hole cards come ONLY from owner's privateHands doc during play;
          // showdown cards are revealed in seat.cards when round_over
          let displayCards: Card[] = HIDDEN_HOLE_CARDS;
          if (gameState.phase === 'round_over' && seat.cards.length > 0 && seat.status !== 'folded') {
            displayCards = seat.cards;
          } else if (isMe && privateHand && privateHand.roundId === gameState.roundId && privateHand.cards.length > 0) {
            displayCards = privateHand.cards;
          }

          return (
            <div
              key={seat.uid}
              className={`rounded-2xl p-3.5 border transition-all space-y-2.5 ${
                isWinner
                  ? 'bg-amber-500/15 border-amber-400 shadow-lg shadow-amber-500/20'
                  : isActing
                  ? 'bg-emerald-950/60 border-amber-400 ring-2 ring-amber-400/50 shadow-lg'
                  : seat.status === 'folded'
                  ? 'bg-black/45 border-slate-800 opacity-65'
                  : 'bg-black/40 border-emerald-500/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="relative w-8 h-8 rounded-full bg-slate-900 border border-amber-400/50 flex items-center justify-center text-sm shrink-0">
                    {getAvatarEmoji(seat.avatar)}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-slate-950 ${
                        isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="font-bold text-xs text-slate-100 truncate">{seat.name}</span>
                      {seat.uid === dealerUid && (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-[9px]">
                          D
                        </span>
                      )}
                      {seat.uid === sbUid && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-300 font-bold text-[9px]">
                          SB
                        </span>
                      )}
                      {seat.uid === bbUid && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/25 text-purple-300 font-bold text-[9px]">
                          BB
                        </span>
                      )}
                      {room.hostId === seat.uid && <Crown className="w-3 h-3 text-amber-400" />}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      Bet: <span className="text-amber-300">{seat.bet}</span> · Stack:{' '}
                      <span className="text-emerald-300">
                        {(seat.chipsRemaining ?? 0).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {gameState.phase === 'round_over' ? (
                    <div className="space-y-0.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                          seat.outcome === 'win'
                            ? 'bg-emerald-500/25 text-emerald-300'
                            : seat.outcome === 'push'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {seat.outcome === 'win' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : seat.outcome === 'lose' ? (
                          <XCircle className="w-3 h-3" />
                        ) : null}
                        {seat.outcome}
                      </span>
                      <div
                        className={`text-[10px] font-mono font-bold ${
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
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                        isActing
                          ? 'bg-amber-400 text-slate-950'
                          : seat.status === 'all_in'
                          ? 'bg-orange-500/30 text-orange-300'
                          : seat.status === 'folded'
                          ? 'bg-red-950 text-red-300'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {isActing ? 'Turn' : seat.status.replace('_', ' ')}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {displayCards.map((card, i) => (
                  <PlayingCard
                    key={`${seat.uid}_${card.id}_${i}`}
                    card={card}
                    size="sm"
                    isHighlighted={isWinner}
                  />
                ))}
                {!isMe && gameState.phase === 'playing' && (
                  <span className="text-[10px] text-slate-500 flex items-center gap-1 ml-1">
                    <Lock className="w-3 h-3" /> Private
                  </span>
                )}
              </div>

              {seat.handRank && (
                <div className="text-[11px] text-amber-200/90 font-medium truncate">
                  {seat.handRank}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Hold'em Action Controls */}
      {gameState.phase === 'playing' && !showdownPending && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleMove('fold')}
            className="px-4 py-2.5 rounded-xl bg-red-950/90 hover:bg-red-900 border border-red-500/50 text-red-200 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Fold
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleMove('check_call')}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {submitting && isMyTurn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{toCallAmount > 0 ? `Call ${Math.min(toCallAmount, myStack)}` : 'Check'}</span>
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting || myStack <= toCallAmount}
            onClick={() => void handleMove('raise', gameState.minBet)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Raise +{gameState.minBet}
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting || myStack <= toCallAmount + gameState.minBet}
            onClick={() => void handleMove('raise', gameState.minBet * 2)}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Raise +{gameState.minBet * 2}
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting || myStack <= 0}
            onClick={() => void handleMove('all_in')}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-red-600 hover:from-orange-500 text-white font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>All-In ({myStack.toLocaleString()})</span>
          </button>
        </div>
      )}
    </div>
  );
};
