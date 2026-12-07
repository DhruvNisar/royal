import React, { useEffect, useRef, useState } from 'react';
import {
  CloudGameSeat,
  CloudGameState,
  CloudMember,
  CloudPlayerAction,
  CloudPrivateHand,
  CloudRoom,
  finalizeTeenPattiResolution,
  performTeenPattiAction,
  submitPlayerAction,
} from '../../services/cloudMultiplayer';
import { Card } from '../../types';
import { PlayingCard } from '../common/PlayingCard';
import { soundManager } from '../../services/sound';
import {
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Loader2,
  Scale,
  Sparkles,
  Swords,
  XCircle,
} from 'lucide-react';

interface TeenPattiTableProps {
  room: CloudRoom;
  members: CloudMember[];
  gameState: CloudGameState;
  privateHand: CloudPrivateHand | null;
  playerActions: Record<string, CloudPlayerAction>;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  getAvatarEmoji: (avatar: string) => string;
}

const THREE_HIDDEN_CARDS: Card[] = [
  { id: 'tp_h1', suit: 'spades', rank: 'A', value: 11, isHidden: true },
  { id: 'tp_h2', suit: 'hearts', rank: 'K', value: 10, isHidden: true },
  { id: 'tp_h3', suit: 'diamonds', rank: 'Q', value: 10, isHidden: true },
];

export const TeenPattiTable: React.FC<TeenPattiTableProps> = ({
  room,
  members,
  gameState,
  privateHand,
  playerActions,
  currentUid,
  onActionError,
  getAvatarEmoji,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const resolvingKeyRef = useRef<string | null>(null);

  const isHost = room.hostId === currentUid;
  const payload = gameState.payload || {};
  const pendingSideshow = payload.pendingSideshow as
    | { requesterUid: string; targetUid: string; status: string }
    | null
    | undefined;
  const lastSideshowResult =
    typeof payload.lastSideshowResult === 'string' ? payload.lastSideshowResult : null;

  // Merge live 'teen_patti_seen' actions with seat.isSeen
  const seenUidSet = new Set<string>();
  for (const uid of gameState.turnOrder) {
    if (gameState.seats[uid]?.isSeen) seenUidSet.add(uid);
    const act = playerActions[uid];
    if (act && act.roundId === gameState.roundId && act.actionType === 'teen_patti_seen') {
      seenUidSet.add(uid);
    }
  }

  const isMyTurn = gameState.phase === 'playing' && gameState.currentTurnUid === currentUid;
  const mySeat = gameState.seats[currentUid];
  const iAmSeen = seenUidSet.has(currentUid);
  const currentBlindStake = gameState.currentBet || gameState.minBet;
  const myChaalCost = iAmSeen ? currentBlindStake * 2 : currentBlindStake;

  const activeUids = gameState.turnOrder.filter(id => gameState.seats[id]?.status === 'playing');
  const myIdx = gameState.turnOrder.indexOf(currentUid);
  let prevActiveUid = '';
  if (myIdx >= 0) {
    for (let step = 1; step <= gameState.turnOrder.length; step++) {
      const cand =
        gameState.turnOrder[(myIdx - step + gameState.turnOrder.length) % gameState.turnOrder.length];
      if (gameState.seats[cand]?.status === 'playing' && cand !== currentUid) {
        prevActiveUid = cand;
        break;
      }
    }
  }

  const canSideshow = Boolean(
    isMyTurn &&
      gameState.stage === 'player_turns' &&
      activeUids.length >= 3 &&
      iAmSeen &&
      prevActiveUid &&
      seenUidSet.has(prevActiveUid)
  );
  const canShow = Boolean(
    isMyTurn && gameState.stage === 'player_turns' && activeUids.length === 2
  );
  const isSideshowTarget = Boolean(
    gameState.phase === 'playing' &&
      gameState.stage === 'sideshow' &&
      pendingSideshow?.status === 'pending' &&
      pendingSideshow.targetUid === currentUid
  );
  const needsHostResolution = Boolean(
    gameState.phase === 'playing' &&
      (gameState.stage === 'showdown' ||
        (gameState.stage === 'sideshow' && pendingSideshow?.status === 'accepted'))
  );

  // Host automatically resolves accepted Sideshow or Showdown from privateHands
  useEffect(() => {
    if (!isHost || !needsHostResolution) return;
    const resolveKey = `${gameState.roundId}_${gameState.stage}_${pendingSideshow?.requesterUid || ''}_${pendingSideshow?.status || ''}`;
    if (resolvingKeyRef.current === resolveKey) return;
    resolvingKeyRef.current = resolveKey;
    void finalizeTeenPattiResolution(room.id, currentUid).then(res => {
      if (!res.success) resolvingKeyRef.current = null;
    });
  }, [
    isHost,
    needsHostResolution,
    gameState.roundId,
    gameState.stage,
    pendingSideshow?.requesterUid,
    pendingSideshow?.status,
    room.id,
    currentUid,
  ]);

  const handleSeeCards = async () => {
    if (iAmSeen || submitting || gameState.phase !== 'playing') return;
    soundManager.playCardDeal();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await submitPlayerAction(room.id, currentUid, {
        roundId: gameState.roundId,
        gameId: 'teen_patti',
        actionType: 'teen_patti_seen',
        locked: true,
        totalBet: 0,
        payload: { seen: true },
      });
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    action:
      | 'chaal'
      | 'raise'
      | 'fold'
      | 'sideshow_request'
      | 'sideshow_accept'
      | 'sideshow_decline'
      | 'show'
  ) => {
    if (!isMyTurn || submitting) return;
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await performTeenPattiAction(
        room.id,
        currentUid,
        action,
        Array.from(seenUidSet)
      );
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const orderedSeats = gameState.turnOrder
    .map(uid => gameState.seats[uid])
    .filter((s): s is CloudGameSeat => Boolean(s));

  return (
    <div className="space-y-5">
      {/* Teen Patti Royal Table Banner */}
      <div className="rounded-2xl bg-black/35 border border-amber-500/30 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 font-mono font-bold">
            Blind Stake: {currentBlindStake}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-mono font-bold">
            Seen Chaal: {currentBlindStake * 2}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 font-semibold">
            {activeUids.length} Active Players
          </span>
        </div>

        {/* Always-accessible See Cards toggle while Blind */}
        {gameState.phase === 'playing' && mySeat?.status === 'playing' && (
          <button
            type="button"
            disabled={iAmSeen || submitting}
            onClick={() => void handleSeeCards()}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all ${
              iAmSeen
                ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 cursor-default'
                : 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 hover:from-amber-400 shadow-md'
            }`}
          >
            {iAmSeen ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{iAmSeen ? 'Cards Seen' : 'See My 3 Cards'}</span>
          </button>
        )}
      </div>

      {/* Sideshow Request Banner for Target Player */}
      {isSideshowTarget && pendingSideshow && (
        <div className="rounded-2xl bg-purple-950/60 border-2 border-purple-400/60 p-4 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-purple-100">
            <Swords className="w-5 h-5 text-amber-400 shrink-0" />
            <span>
              <strong>{gameState.seats[pendingSideshow.requesterUid]?.name}</strong> requested a{' '}
              <strong>Sideshow</strong> with you! Lower hand folds (ties lose for requester).
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAction('sideshow_accept')}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase"
            >
              Accept Sideshow
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAction('sideshow_decline')}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-xs uppercase"
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {lastSideshowResult && (
        <div className="rounded-xl bg-amber-950/30 border border-amber-500/35 px-3.5 py-2 text-xs text-amber-200 flex items-center gap-2">
          <Scale className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{lastSideshowResult}</span>
        </div>
      )}

      {needsHostResolution && (
        <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
            <span>Comparing Teen Patti hands under official ranking rules...</span>
          </div>
          {isHost && (
            <button
              type="button"
              onClick={() => void finalizeTeenPattiResolution(room.id, currentUid)}
              className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-black text-[10px] uppercase"
            >
              Settle Now
            </button>
          )}
        </div>
      )}

      {/* 2–6 Teen Patti Player Seats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {orderedSeats.map(seat => {
          const isMe = seat.uid === currentUid;
          const isActing = gameState.phase === 'playing' && gameState.currentTurnUid === seat.uid;
          const isWinner = gameState.winnerUids.includes(seat.uid);
          const seatSeen = seenUidSet.has(seat.uid);
          const memberInfo = members.find(m => m.uid === seat.uid);
          const isOnline = memberInfo ? memberInfo.online : false;

          let cardsToDisplay: Card[] = THREE_HIDDEN_CARDS;
          if (gameState.phase === 'round_over' && seat.cards.length === 3 && seat.status !== 'folded') {
            cardsToDisplay = seat.cards;
          } else if (
            isMe &&
            seatSeen &&
            privateHand &&
            privateHand.roundId === gameState.roundId &&
            privateHand.cards.length === 3
          ) {
            cardsToDisplay = privateHand.cards;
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
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-slate-100 truncate">{seat.name}</span>
                      {room.hostId === seat.uid && <Crown className="w-3 h-3 text-amber-400" />}
                    </div>
                    <div className="text-[10px] font-mono text-amber-300/90">
                      Pot In: {seat.bet.toLocaleString()}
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
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {seat.outcome === 'win' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        {seat.outcome}
                      </span>
                      <div
                        className={`text-[10px] font-mono font-bold ${
                          seat.netDelta > 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {seat.netDelta > 0 ? `+${seat.netDelta}` : seat.netDelta}
                      </div>
                    </div>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                        seat.status === 'folded'
                          ? 'bg-red-950 text-red-300'
                          : seatSeen
                          ? 'bg-sky-500/25 text-sky-300 border border-sky-400/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                      }`}
                    >
                      {seat.status === 'folded' ? 'Packed' : seatSeen ? 'Seen' : 'Blind'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {cardsToDisplay.map((c, idx) => (
                  <PlayingCard key={`${seat.uid}_${c.id}_${idx}`} card={c} size="sm" isHighlighted={isWinner} />
                ))}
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

      {/* Teen Patti Turn Action Controls */}
      {gameState.phase === 'playing' && gameState.stage === 'player_turns' && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleAction('fold')}
            className="px-4 py-2.5 rounded-xl bg-red-950/90 hover:bg-red-900 border border-red-500/50 text-red-200 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Pack (Fold)
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleAction('chaal')}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {submitting && isMyTurn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{iAmSeen ? `Chaal (${myChaalCost})` : `Blind (${myChaalCost})`}</span>
          </button>
          <button
            type="button"
            disabled={!isMyTurn || submitting}
            onClick={() => void handleAction('raise')}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Raise 2x ({Math.min(gameState.minBet * 16, currentBlindStake * 2) * (iAmSeen ? 2 : 1)})
          </button>
          <button
            type="button"
            disabled={!canSideshow || submitting}
            onClick={() => void handleAction('sideshow_request')}
            title="Requires 3+ active players and both you & previous player Seen"
            className="px-4 py-2.5 rounded-xl bg-purple-950/90 hover:bg-purple-900 border border-purple-500/50 text-purple-200 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <Swords className="w-3.5 h-3.5" />
            <span>Sideshow</span>
          </button>
          <button
            type="button"
            disabled={!canShow || submitting}
            onClick={() => void handleAction('show')}
            title="Available when 2 active players remain"
            className="px-4 py-2.5 rounded-xl bg-sky-950/90 hover:bg-sky-900 border border-sky-400/50 text-sky-200 font-bold text-xs uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Show ({myChaalCost})</span>
          </button>
        </div>
      )}
    </div>
  );
};
