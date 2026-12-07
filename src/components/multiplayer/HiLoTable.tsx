import React, { useEffect, useRef, useState } from 'react';
import {
  advanceHiLoStep,
  CloudGameState,
  CloudPlayerAction,
  CloudRoom,
  resolveHiLoStep,
  submitPlayerAction,
} from '../../services/cloudMultiplayer';
import { getHiLoCardRankValue, MpHiLoPrediction } from '../../services/multiplayerGames';
import { PlayingCard } from '../common/PlayingCard';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Equal,
  Flame,
  Loader2,
  Lock,
  Play,
  Sparkles,
  Trophy,
} from 'lucide-react';

interface HiLoTableProps {
  room: CloudRoom;
  gameState: CloudGameState;
  playerActions: Record<string, CloudPlayerAction>;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  getAvatarEmoji: (avatar: string) => string;
}

export const HiLoTable: React.FC<HiLoTableProps> = ({
  room,
  gameState,
  playerActions,
  currentUid,
  onActionError,
  getAvatarEmoji,
}) => {
  const [prediction, setPrediction] = useState<MpHiLoPrediction>('higher');
  const [wager, setWager] = useState<number>(room.minBet);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const resolvedStepRef = useRef<string | null>(null);
  const advancedStepRef = useRef<string | null>(null);

  const isHost = room.hostId === currentUid;
  const payload = gameState.payload || {};
  const stepNumber = Number(payload.stepNumber || 1);
  const totalRounds = Number(payload.totalRounds || 7);
  const stepRoundId = String(payload.stepRoundId || `${gameState.roundId}_s${stepNumber}`);
  const bettingEndsAt = Number(payload.bettingEndsAt || 0);
  const revealStartedAt = Number(payload.revealStartedAt || 0);
  const stepResults = (payload.stepResults || {}) as Record<
    string,
    { pick: string; correct: boolean; points: number; streak: number }
  >;

  const cards = gameState.communityCards || [];
  const latestCard = cards.length > 0 ? cards[cards.length - 1] : null;
  const previousCard = cards.length > 1 ? cards[cards.length - 2] : null;
  const isRevealing = gameState.stage === 'revealing' || gameState.phase === 'round_over';
  const activeBaseCard = isRevealing && previousCard ? previousCard : latestCard;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const secondsLeft =
    gameState.phase === 'playing' && gameState.stage === 'betting' && bettingEndsAt > 0
      ? Math.max(0, Math.ceil((bettingEndsAt - nowMs) / 1000))
      : 0;

  const isFlippingAnim = revealStartedAt > 0 && nowMs - revealStartedAt < 750;

  const myAction = playerActions[currentUid];
  const isLocked = Boolean(
    myAction &&
      myAction.roundId === stepRoundId &&
      myAction.actionType === 'hilo_pick' &&
      myAction.locked
  );

  const lockedUids = gameState.turnOrder.filter(uid => {
    const act = playerActions[uid];
    return act && act.roundId === stepRoundId && act.actionType === 'hilo_pick' && act.locked;
  });

  // Host auto-reveals next card when all seated players lock or countdown expires
  useEffect(() => {
    if (!isHost || gameState.phase !== 'playing' || gameState.stage !== 'betting') return;
    if (resolvedStepRef.current === stepRoundId) return;
    const allLocked = lockedUids.length >= gameState.turnOrder.length && gameState.turnOrder.length >= 2;
    const expired = bettingEndsAt > 0 && nowMs >= bettingEndsAt;
    if (allLocked || expired) {
      resolvedStepRef.current = stepRoundId;
      void resolveHiLoStep(room.id, currentUid).then(res => {
        if (!res.success) resolvedStepRef.current = null;
      });
    }
  }, [
    isHost,
    gameState.phase,
    gameState.stage,
    stepRoundId,
    lockedUids.length,
    gameState.turnOrder.length,
    bettingEndsAt,
    nowMs,
    room.id,
    currentUid,
  ]);

  // Host auto-advances to next card step after 4s reveal window
  useEffect(() => {
    if (!isHost || gameState.phase !== 'playing' || gameState.stage !== 'revealing') return;
    if (advancedStepRef.current === stepRoundId) return;
    if (revealStartedAt > 0 && nowMs - revealStartedAt >= 4000) {
      advancedStepRef.current = stepRoundId;
      void advanceHiLoStep(room.id, currentUid).then(res => {
        if (!res.success) advancedStepRef.current = null;
      });
    }
  }, [isHost, gameState.phase, gameState.stage, stepRoundId, revealStartedAt, nowMs, room.id, currentUid]);

  const handleLockPrediction = async () => {
    if (isLocked || submitting || gameState.stage !== 'betting') return;
    const balance = storageManager.getProfile().coins;
    if (wager > balance) {
      onActionError('Insufficient virtual coins for this Royal Hi-Lo wager.');
      return;
    }
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await submitPlayerAction(room.id, currentUid, {
        roundId: stepRoundId,
        gameId: 'hilo',
        actionType: 'hilo_pick',
        locked: true,
        totalBet: wager,
        payload: { prediction },
      });
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const rankedSeats = [...gameState.turnOrder]
    .map(uid => gameState.seats[uid])
    .filter(Boolean)
    .sort((a, b) => (b.score || 0) - (a.score || 0));

  const mySeat = gameState.seats[currentUid];

  return (
    <div className="space-y-5">
      {/* Shared Card Arena */}
      <div className="rounded-2xl bg-black/35 border border-emerald-500/25 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-300 font-mono text-xs font-bold">
              Card {stepNumber} / {totalRounds}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 text-[11px] font-semibold">
              Ace = High (14) · 2 = Low
            </span>
            {gameState.stage === 'betting' && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-950 text-emerald-300 font-mono text-xs font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> {secondsLeft}s
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {mySeat && (mySeat.streak || 0) > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-orange-500/20 border border-orange-400/50 text-orange-300 font-mono text-xs font-bold flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" /> {mySeat.streak}x Streak
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-400">
              {lockedUids.length}/{gameState.turnOrder.length} Locked
            </span>
          </div>
        </div>

        {/* Center Shared Base Card vs Next Card Reveal */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-2">
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">
              {isRevealing ? 'Previous Card' : 'Current Face-Up Card'}
            </span>
            {activeBaseCard && <PlayingCard card={activeBaseCard} size="lg" />}
            {activeBaseCard && (
              <span className="text-[11px] font-mono text-amber-300">
                Rank Value: {getHiLoCardRankValue(activeBaseCard)}
              </span>
            )}
          </div>

          <div className="flex flex-col items-center justify-center text-amber-400/80 gap-1">
            <Sparkles className="w-5 h-5" />
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">VS</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] uppercase tracking-widest text-emerald-300 font-bold">
              {isRevealing ? 'Revealed Next Card' : 'Next Shared Card'}
            </span>
            <div className={`transition-transform duration-500 ${isFlippingAnim ? 'scale-110 -rotate-3' : ''}`}>
              {isRevealing && latestCard ? (
                <PlayingCard card={latestCard} size="lg" isHighlighted />
              ) : (
                <div className="w-20 h-28 sm:w-24 sm:h-36 rounded-xl border-2 border-dashed border-amber-500/45 bg-gradient-to-br from-[#1b2135] to-[#0f1320] flex flex-col items-center justify-center gap-1 shadow-inner">
                  <span className="text-2xl font-serif text-amber-400">?</span>
                  <span className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">
                    Locked
                  </span>
                </div>
              )}
            </div>
            {isRevealing && latestCard && (
              <span className="text-[11px] font-mono text-emerald-300 font-bold">
                Rank Value: {getHiLoCardRankValue(latestCard)}
              </span>
            )}
          </div>
        </div>

        {/* Host Manual Controls */}
        {isHost && gameState.phase === 'playing' && (
          <div className="flex items-center justify-center gap-2 pt-1">
            {gameState.stage === 'betting' && (
              <button
                type="button"
                onClick={() => void resolveHiLoStep(room.id, currentUid)}
                className="px-4 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs uppercase flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" /> Reveal Card Now
              </button>
            )}
            {gameState.stage === 'revealing' && (
              <button
                type="button"
                onClick={() => void advanceHiLoStep(room.id, currentUid)}
                className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" /> Next Card
              </button>
            )}
          </div>
        )}
      </div>

      {/* Prediction Buttons (Higher / Equal / Lower) */}
      {gameState.phase === 'playing' && gameState.stage === 'betting' && (
        <div className="rounded-2xl bg-black/35 border border-slate-800 p-4 space-y-3.5">
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={isLocked}
              onClick={() => setPrediction('higher')}
              className={`p-3.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 ${
                prediction === 'higher'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-lg'
                  : 'bg-[#141722] border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <ArrowUp className="w-5 h-5 text-emerald-400" />
              <span className="font-black text-xs uppercase">Higher</span>
              <span className="text-[10px] font-mono text-emerald-300">1.9x · +25 pts</span>
            </button>

            <button
              type="button"
              disabled={isLocked}
              onClick={() => setPrediction('equal')}
              className={`p-3.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 ${
                prediction === 'equal'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-lg'
                  : 'bg-[#141722] border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <Equal className="w-5 h-5 text-amber-400" />
              <span className="font-black text-xs uppercase">Equal</span>
              <span className="text-[10px] font-mono text-amber-300">8x · +80 pts</span>
            </button>

            <button
              type="button"
              disabled={isLocked}
              onClick={() => setPrediction('lower')}
              className={`p-3.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 ${
                prediction === 'lower'
                  ? 'bg-rose-500/20 border-rose-400 text-rose-200 shadow-lg'
                  : 'bg-[#141722] border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <ArrowDown className="w-5 h-5 text-rose-400" />
              <span className="font-black text-xs uppercase">Lower</span>
              <span className="text-[10px] font-mono text-rose-300">1.9x · +25 pts</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-slate-400 font-semibold">Wager:</span>
              {[room.minBet, room.minBet * 2, room.minBet * 4].map(amt => (
                <button
                  key={amt}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setWager(amt)}
                  className={`px-3 py-1 rounded-lg font-mono text-xs font-bold border ${
                    wager === amt
                      ? 'bg-amber-400 text-slate-950 border-amber-200'
                      : 'bg-slate-900 text-amber-300 border-slate-700'
                  }`}
                >
                  {amt}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={isLocked || submitting}
              onClick={() => void handleLockPrediction()}
              className={`px-5 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider flex items-center gap-1.5 ${
                isLocked
                  ? 'bg-emerald-600/30 border border-emerald-400/50 text-emerald-300'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 shadow-lg'
              }`}
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isLocked ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              <span>{isLocked ? 'Prediction Locked' : `Lock ${prediction.toUpperCase()}`}</span>
            </button>
          </div>
        </div>
      )}

      {/* Shared Card History Strip */}
      {cards.length > 0 && (
        <div className="rounded-xl bg-black/30 border border-slate-800/90 p-3 flex items-center gap-2 overflow-x-auto">
          <span className="text-[10px] uppercase text-slate-400 font-bold shrink-0">Sequence:</span>
          {cards.map((c, idx) => (
            <div key={`${c.id}_${idx}`} className="shrink-0">
              <PlayingCard card={c} size="sm" isHighlighted={idx === cards.length - 1} />
            </div>
          ))}
        </div>
      )}

      {/* Live Scoreboard / Final Leaderboard */}
      <div className="rounded-2xl bg-black/40 border border-emerald-500/20 p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="font-serif font-bold text-sm text-amber-300 flex items-center gap-1.5">
            <Trophy className="w-4 h-4" />
            <span>{gameState.phase === 'round_over' ? 'Final Hi-Lo Leaderboard' : 'Live Streak Scoreboard'}</span>
          </h4>
          <span className="text-[11px] font-mono text-slate-400">{rankedSeats.length} Players</span>
        </div>

        <div className="space-y-2">
          {rankedSeats.map((seat, idx) => {
            const act = playerActions[seat.uid];
            const hasLocked = Boolean(
              act && act.roundId === stepRoundId && act.actionType === 'hilo_pick' && act.locked
            );
            const res = stepResults[seat.uid];
            const isChamp = gameState.phase === 'round_over' && gameState.winnerUids.includes(seat.uid);

            return (
              <div
                key={seat.uid}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  isChamp ? 'bg-amber-500/15 border-amber-400' : 'bg-[#121520] border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-slate-900 border border-amber-500/40 font-mono text-xs font-black text-amber-300 flex items-center justify-center">
                    #{idx + 1}
                  </span>
                  <span className="text-base">{getAvatarEmoji(seat.avatar)}</span>
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-slate-100 flex items-center gap-1.5">
                      <span className="truncate">
                        {seat.name} {seat.uid === currentUid ? '(You)' : ''}
                      </span>
                      {(seat.streak || 0) > 0 && (
                        <span className="text-[10px] font-mono text-orange-300 flex items-center gap-0.5 shrink-0">
                          <Flame className="w-3 h-3" /> {seat.streak}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {gameState.stage === 'betting'
                        ? hasLocked
                          ? 'Locked prediction ✓'
                          : 'Choosing Higher / Lower / Equal...'
                        : res && res.pick !== 'none'
                        ? `${seat.handRank} (Best: ${seat.bestStreak || 0}x)`
                        : seat.handRank}
                    </div>
                  </div>
                </div>

                <div className="text-right font-mono">
                  <div className="text-sm font-black text-amber-300">{seat.score || 0} pts</div>
                  <div
                    className={`text-[10px] ${
                      seat.netDelta > 0
                        ? 'text-emerald-400'
                        : seat.netDelta < 0
                        ? 'text-red-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {seat.netDelta > 0 ? `+${seat.netDelta}` : seat.netDelta} coins
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
