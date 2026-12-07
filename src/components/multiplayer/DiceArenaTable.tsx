import React, { useEffect, useRef, useState } from 'react';
import {
  advanceDiceArenaStep,
  CloudGameState,
  CloudPlayerAction,
  CloudRoom,
  resolveDiceArenaStep,
  submitPlayerAction,
} from '../../services/cloudMultiplayer';
import { getDiceExactMeta, MpDicePredictionType } from '../../services/multiplayerGames';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { Check, Clock, Dices, Loader2, Lock, Play, Trophy } from 'lucide-react';

interface DiceArenaTableProps {
  room: CloudRoom;
  gameState: CloudGameState;
  playerActions: Record<string, CloudPlayerAction>;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  getAvatarEmoji: (avatar: string) => string;
}

function DieFace({ value, rolling }: { value: number; rolling: boolean }) {
  const pips: Record<number, number[]> = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };
  const active = pips[value] || pips[1];
  return (
    <div
      className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-slate-100 to-slate-300 border-2 border-amber-400 shadow-xl p-2.5 grid grid-cols-3 grid-rows-3 gap-1 transition-transform ${
        rolling ? 'animate-bounce' : ''
      }`}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex items-center justify-center">
          {active.includes(i) && (
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-slate-900 shadow-inner" />
          )}
        </div>
      ))}
    </div>
  );
}

export const DiceArenaTable: React.FC<DiceArenaTableProps> = ({
  room,
  gameState,
  playerActions,
  currentUid,
  onActionError,
  getAvatarEmoji,
}) => {
  const [prediction, setPrediction] = useState<MpDicePredictionType>('high');
  const [exactTotal, setExactTotal] = useState<number>(7);
  const [wager, setWager] = useState<number>(room.minBet);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const resolvedStepRef = useRef<string | null>(null);
  const advancedStepRef = useRef<string | null>(null);

  const isHost = room.hostId === currentUid;
  const payload = gameState.payload || {};
  const matchRound = Number(payload.matchRound || 1);
  const totalRounds = Number(payload.totalRounds || 5);
  const stepRoundId = String(payload.stepRoundId || `${gameState.roundId}_r${matchRound}`);
  const bettingEndsAt = Number(payload.bettingEndsAt || 0);
  const rollStartedAt = Number(payload.rollStartedAt || 0);
  const die1 = typeof payload.die1 === 'number' ? payload.die1 : null;
  const die2 = typeof payload.die2 === 'number' ? payload.die2 : null;
  const roundHistory = Array.isArray(payload.roundHistory)
    ? (payload.roundHistory as Array<{ round: number; die1: number; die2: number; total: number; isDouble: boolean }>)
    : [];

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const secondsLeft =
    gameState.phase === 'playing' && gameState.stage === 'betting' && bettingEndsAt > 0
      ? Math.max(0, Math.ceil((bettingEndsAt - nowMs) / 1000))
      : 0;

  const isRollingAnim = rollStartedAt > 0 && nowMs - rollStartedAt < 1400;

  const myAction = playerActions[currentUid];
  const isLocked = Boolean(
    myAction &&
      myAction.roundId === stepRoundId &&
      myAction.actionType === 'dice_pick' &&
      myAction.locked
  );

  const lockedUids = gameState.turnOrder.filter(uid => {
    const act = playerActions[uid];
    return act && act.roundId === stepRoundId && act.actionType === 'dice_pick' && act.locked;
  });

  // Host auto-rolls when countdown expires or all players lock predictions
  useEffect(() => {
    if (!isHost || gameState.phase !== 'playing' || gameState.stage !== 'betting') return;
    if (resolvedStepRef.current === stepRoundId) return;
    const allLocked = lockedUids.length >= gameState.turnOrder.length && gameState.turnOrder.length >= 2;
    const expired = bettingEndsAt > 0 && nowMs >= bettingEndsAt;
    if (allLocked || expired) {
      resolvedStepRef.current = stepRoundId;
      void resolveDiceArenaStep(room.id, currentUid).then(res => {
        if (!res.success) resolvedStepRef.current = null;
      });
    }
  }, [isHost, gameState.phase, gameState.stage, stepRoundId, lockedUids.length, gameState.turnOrder.length, bettingEndsAt, nowMs, room.id, currentUid]);

  // Host auto-advances to next round after 4.5s result display
  useEffect(() => {
    if (!isHost || gameState.phase !== 'playing' || gameState.stage !== 'rolling') return;
    if (advancedStepRef.current === stepRoundId) return;
    if (rollStartedAt > 0 && nowMs - rollStartedAt >= 4500) {
      advancedStepRef.current = stepRoundId;
      void advanceDiceArenaStep(room.id, currentUid).then(res => {
        if (!res.success) advancedStepRef.current = null;
      });
    }
  }, [isHost, gameState.phase, gameState.stage, stepRoundId, rollStartedAt, nowMs, room.id, currentUid]);

  const handleLockPrediction = async () => {
    if (isLocked || submitting || gameState.stage !== 'betting') return;
    const balance = storageManager.getProfile().coins;
    if (wager > balance) {
      onActionError('Insufficient virtual coins for this prediction wager.');
      return;
    }
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await submitPlayerAction(room.id, currentUid, {
        roundId: stepRoundId,
        gameId: 'dice',
        actionType: 'dice_pick',
        locked: true,
        totalBet: wager,
        payload: {
          prediction,
          ...(prediction === 'exact' ? { exactTotal } : {}),
        },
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

  const exactMeta = getDiceExactMeta(exactTotal);

  return (
    <div className="space-y-5">
      {/* Shared Dice Stage */}
      <div className="rounded-2xl bg-black/35 border border-emerald-500/25 p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="space-y-2 text-center sm:text-left">
          <div className="flex items-center justify-center sm:justify-start gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-300 font-mono text-xs font-bold">
              Match Round {matchRound} / {totalRounds}
            </span>
            {gameState.stage === 'betting' && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-950 text-emerald-300 font-mono text-xs font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> {secondsLeft}s
              </span>
            )}
          </div>
          <div className="text-xs text-slate-300">
            {gameState.stage === 'betting'
              ? `${lockedUids.length}/${gameState.turnOrder.length} players locked predictions`
              : die1 !== null && die2 !== null
              ? `Rolled ${die1} + ${die2} = ${die1 + die2}${die1 === die2 ? ' (DOUBLES!)' : ''}`
              : 'Ready to roll'}
          </div>
          {isHost && gameState.stage === 'betting' && (
            <button
              type="button"
              onClick={() => void resolveDiceArenaStep(room.id, currentUid)}
              className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs uppercase flex items-center gap-1.5 mx-auto sm:mx-0"
            >
              <Dices className="w-3.5 h-3.5" /> Roll Now
            </button>
          )}
          {isHost && gameState.phase === 'playing' && gameState.stage === 'rolling' && (
            <button
              type="button"
              onClick={() => void advanceDiceArenaStep(room.id, currentUid)}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase flex items-center gap-1.5 mx-auto sm:mx-0"
            >
              <Play className="w-3.5 h-3.5" /> Next Round
            </button>
          )}
        </div>

        <div className="flex items-center gap-4">
          <DieFace
            value={isRollingAnim ? ((Math.floor(nowMs / 100) % 6) + 1) : (die1 ?? 6)}
            rolling={isRollingAnim}
          />
          <DieFace
            value={isRollingAnim ? (((Math.floor(nowMs / 100) + 2) % 6) + 1) : (die2 ?? 6)}
            rolling={isRollingAnim}
          />
        </div>
      </div>

      {/* Prediction Selection Controls */}
      {gameState.phase === 'playing' && gameState.stage === 'betting' && (
        <div className="rounded-2xl bg-black/35 border border-slate-800 p-4 space-y-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {(
              [
                ['low', 'Low (2–6)', '+30 pts · 2.2x'],
                ['high', 'High (8–12)', '+30 pts · 2.2x'],
                ['doubles', 'Doubles', '+65 pts · 5x'],
                ['odd', 'Odd Total', '+25 pts · 1.9x'],
                ['even', 'Even Total', '+25 pts · 1.9x'],
                ['exact', `Exact (${exactTotal})`, `+${exactMeta.points} pts · ${exactMeta.multiplier}x`],
              ] as [MpDicePredictionType, string, string][]
            ).map(([key, label, sub]) => (
              <button
                key={key}
                type="button"
                disabled={isLocked}
                onClick={() => setPrediction(key)}
                className={`p-3 rounded-xl border text-left transition-all disabled:opacity-50 ${
                  prediction === key
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-md'
                    : 'bg-[#141722] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="font-bold text-xs">{label}</div>
                <div className="text-[10px] font-mono text-emerald-300 mt-0.5">{sub}</div>
              </button>
            ))}
          </div>

          {prediction === 'exact' && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-slate-400 font-semibold mr-1">Target Total:</span>
              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(t => (
                <button
                  key={t}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setExactTotal(t)}
                  className={`w-8 h-8 rounded-lg font-mono text-xs font-black border ${
                    exactTotal === t
                      ? 'bg-amber-400 text-slate-950 border-amber-200'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}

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
              <span>{isLocked ? 'Prediction Locked' : 'Lock Prediction'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Roll History Strip */}
      {roundHistory.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] uppercase text-slate-400 font-semibold mr-1">Rolls:</span>
          {roundHistory.map(item => (
            <span
              key={item.round}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border ${
                item.isDouble
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              R{item.round}: {item.die1}+{item.die2}={item.total}
            </span>
          ))}
        </div>
      )}

      {/* Live Match Leaderboard / Final Standings */}
      <div className="rounded-2xl bg-black/40 border border-emerald-500/20 p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="font-serif font-bold text-sm text-amber-300 flex items-center gap-1.5">
            <Trophy className="w-4 h-4" />
            <span>{gameState.phase === 'round_over' ? 'Final Match Podium' : 'Live Arena Leaderboard'}</span>
          </h4>
          <span className="text-[11px] font-mono text-slate-400">{rankedSeats.length} Players</span>
        </div>

        <div className="space-y-2">
          {rankedSeats.map((seat, rankIdx) => {
            const act = playerActions[seat.uid];
            const hasLockedThisStep = Boolean(
              act && act.roundId === stepRoundId && act.actionType === 'dice_pick' && act.locked
            );
            const isChamp = gameState.phase === 'round_over' && gameState.winnerUids.includes(seat.uid);
            return (
              <div
                key={seat.uid}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  isChamp
                    ? 'bg-amber-500/15 border-amber-400'
                    : 'bg-[#121520] border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-slate-900 border border-amber-500/40 font-mono text-xs font-black text-amber-300 flex items-center justify-center">
                    #{rankIdx + 1}
                  </span>
                  <span className="text-base">{getAvatarEmoji(seat.avatar)}</span>
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-slate-100 truncate">
                      {seat.name} {seat.uid === currentUid ? '(You)' : ''}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {gameState.stage === 'betting'
                        ? hasLockedThisStep
                          ? 'Locked prediction ✓'
                          : 'Selecting prediction...'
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
