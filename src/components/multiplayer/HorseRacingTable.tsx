import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudGameState,
  CloudPlayerAction,
  CloudRoom,
  resolveHorseRace,
  submitPlayerAction,
} from '../../services/cloudMultiplayer';
import {
  interpolateRaceProgress,
  ROYAL_MP_HORSES,
} from '../../services/multiplayerGames';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { Check, Clock, Flag, Loader2, Lock, Play, Sparkles, Trophy } from 'lucide-react';

interface HorseRacingTableProps {
  room: CloudRoom;
  gameState: CloudGameState;
  playerActions: Record<string, CloudPlayerAction>;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  onAnimationComplete?: (roundId: string) => void;
  getAvatarEmoji: (avatar: string) => string;
}

export const HorseRacingTable: React.FC<HorseRacingTableProps> = ({
  room,
  gameState,
  playerActions,
  currentUid,
  onActionError,
  onAnimationComplete,
  getAvatarEmoji,
}) => {
  const [selectedHorse, setSelectedHorse] = useState<number>(1);
  const [wager, setWager] = useState<number>(room.minBet);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [raceProgress, setRaceProgress] = useState<Record<number, number>>({
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  });
  const [raceFinished, setRaceFinished] = useState(false);
  const raceLaunchedRef = useRef<string | null>(null);
  const animNotifiedRef = useRef<string | null>(null);

  const isHost = room.hostId === currentUid;
  const payload = gameState.payload || {};
  const bettingEndsAt = Number(payload.bettingEndsAt || 0);
  const raceStartedAt = typeof payload.raceStartedAt === 'number' ? payload.raceStartedAt : null;
  const raceDurationMs = Number(payload.raceDurationMs || 8500);
  const finishOrder = Array.isArray(payload.finishOrder) ? (payload.finishOrder as number[]) : [];
  const keyframes = (payload.keyframes || {}) as Record<string, number[]>;
  const picks = (payload.picks || {}) as Record<string, { horseNumber: number; bet: number }>;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Reset track progress on new roundId
  useEffect(() => {
    if (gameState.stage === 'betting') {
      setRaceFinished(false);
      setRaceProgress({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 });
    }
  }, [gameState.roundId, gameState.stage]);

  // Synchronized requestAnimationFrame interpolation across all connected devices
  useEffect(() => {
    if (gameState.phase !== 'round_over' || raceStartedAt === null || finishOrder.length < 6) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      const elapsed = Date.now() - raceStartedAt;
      const t = Math.max(0, Math.min(1, elapsed / raceDurationMs));

      const nextPos: Record<number, number> = {};
      for (const h of ROYAL_MP_HORSES) {
        const frames = keyframes[String(h.number)];
        nextPos[h.number] = frames ? interpolateRaceProgress(frames, t) : t * 100;
      }
      setRaceProgress(nextPos);

      if (t >= 1) {
        setRaceFinished(true);
        if (animNotifiedRef.current !== gameState.roundId) {
          animNotifiedRef.current = gameState.roundId;
          onAnimationComplete?.(gameState.roundId);
        }
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [gameState.phase, gameState.roundId, raceStartedAt, raceDurationMs, finishOrder.length, keyframes, onAnimationComplete]);

  const secondsLeft =
    gameState.phase === 'playing' && gameState.stage === 'betting' && bettingEndsAt > 0
      ? Math.max(0, Math.ceil((bettingEndsAt - nowMs) / 1000))
      : 0;

  const myAction = playerActions[currentUid];
  const isLocked = Boolean(
    myAction &&
      myAction.roundId === gameState.roundId &&
      myAction.actionType === 'horse_pick' &&
      myAction.locked
  );

  const lockedUids = gameState.turnOrder.filter(uid => {
    const act = playerActions[uid];
    return act && act.roundId === gameState.roundId && act.actionType === 'horse_pick' && act.locked;
  });

  // Host auto-starts race when countdown expires or all players lock horse picks
  useEffect(() => {
    if (!isHost || gameState.phase !== 'playing' || gameState.stage !== 'betting') return;
    if (raceLaunchedRef.current === gameState.roundId) return;
    const allLocked = lockedUids.length >= gameState.turnOrder.length && gameState.turnOrder.length >= 2;
    const expired = bettingEndsAt > 0 && nowMs >= bettingEndsAt;
    if (allLocked || expired) {
      raceLaunchedRef.current = gameState.roundId;
      void resolveHorseRace(room.id, currentUid).then(res => {
        if (!res.success) raceLaunchedRef.current = null;
      });
    }
  }, [
    isHost,
    gameState.phase,
    gameState.stage,
    gameState.roundId,
    lockedUids.length,
    gameState.turnOrder.length,
    bettingEndsAt,
    nowMs,
    room.id,
    currentUid,
  ]);

  // Live rank order while galloping
  const liveOrder = useMemo(() => {
    if (raceFinished && finishOrder.length === 6) return finishOrder;
    return [...ROYAL_MP_HORSES]
      .sort((a, b) => (raceProgress[b.number] || 0) - (raceProgress[a.number] || 0))
      .map(h => h.number);
  }, [raceFinished, finishOrder, raceProgress]);

  const handleLockPick = async () => {
    if (isLocked || submitting || gameState.stage !== 'betting') return;
    const balance = storageManager.getProfile().coins;
    if (wager > balance) {
      onActionError('Insufficient virtual coins for this race wager.');
      return;
    }
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await submitPlayerAction(room.id, currentUid, {
        roundId: gameState.roundId,
        gameId: 'horse_racing',
        actionType: 'horse_pick',
        locked: true,
        totalBet: wager,
        payload: { horseNumber: selectedHorse },
      });
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const winningHorse =
    raceFinished && finishOrder[0]
      ? ROYAL_MP_HORSES.find(h => h.number === finishOrder[0]) || null
      : null;

  return (
    <div className="space-y-5">
      {/* Synchronized 6-Lane Royal Derby Turf Track */}
      <div className="rounded-2xl bg-gradient-to-b from-[#0b2a19] to-[#081a11] border border-emerald-500/35 p-4 space-y-3 relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-500/20">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-amber-400" />
            <span className="font-serif font-bold text-sm text-amber-300">
              {gameState.stage === 'betting'
                ? 'Grand Derby Paddock — Betting Open'
                : raceFinished && winningHorse
                ? `Official Photo Finish: #${winningHorse.number} ${winningHorse.name} Wins!`
                : 'LIVE RACE IN PROGRESS — Synchronized Track'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {gameState.stage === 'betting' && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-950 text-emerald-300 font-mono text-xs font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> {secondsLeft}s
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-300">
              {lockedUids.length}/{gameState.turnOrder.length} Locked
            </span>
            {isHost && gameState.stage === 'betting' && (
              <button
                type="button"
                onClick={() => void resolveHorseRace(room.id, currentUid)}
                className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] uppercase flex items-center gap-1"
              >
                <Play className="w-3 h-3" /> Start Race
              </button>
            )}
          </div>
        </div>

        {/* 6 Racing Lanes */}
        <div className="space-y-2 relative">
          {ROYAL_MP_HORSES.map(horse => {
            const pct = raceProgress[horse.number] || 0;
            const liveRank = liveOrder.indexOf(horse.number) + 1;
            const isMyPick =
              (isLocked && Number((myAction?.payload as Record<string, unknown>)?.horseNumber) === horse.number) ||
              (!isLocked && gameState.stage === 'betting' && selectedHorse === horse.number) ||
              picks[currentUid]?.horseNumber === horse.number;
            const isChampion = raceFinished && finishOrder[0] === horse.number;

            return (
              <div
                key={horse.number}
                className={`relative rounded-xl border px-2.5 py-2 overflow-hidden transition-colors ${
                  isChampion
                    ? 'bg-amber-500/20 border-amber-400'
                    : isMyPick
                    ? 'bg-emerald-950/70 border-emerald-400/60'
                    : 'bg-black/35 border-emerald-900/60'
                }`}
              >
                {/* Checkered Finish Line on Right */}
                <div className="absolute top-0 bottom-0 right-12 w-1.5 bg-gradient-to-b from-white via-slate-900 to-white opacity-60 pointer-events-none" />

                <div className="flex items-center justify-between text-[11px] mb-1.5 pr-14">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-5 h-5 rounded-md font-mono font-black text-[10px] flex items-center justify-center text-slate-950 shrink-0"
                      style={{ backgroundColor: horse.silkPrimary }}
                    >
                      {horse.number}
                    </span>
                    <span className="font-bold text-slate-100 truncate">{horse.name}</span>
                    {isMyPick && (
                      <span className="px-1.5 py-0.2 rounded bg-amber-500/25 text-amber-300 text-[9px] font-bold uppercase shrink-0">
                        Your Pick
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono shrink-0">
                    <span className="text-amber-300 font-bold">{horse.winMultiplier}x</span>
                    {gameState.phase === 'round_over' && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                          liveRank === 1
                            ? 'bg-amber-400 text-slate-950'
                            : liveRank === 2
                            ? 'bg-slate-300 text-slate-950'
                            : liveRank === 3
                            ? 'bg-amber-700 text-white'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        #{liveRank}
                      </span>
                    )}
                  </div>
                </div>

                {/* Track Rail & Galloping Runner */}
                <div className="relative h-5 rounded-full bg-emerald-950/90 border border-emerald-800/70 mr-10">
                  <div
                    className="h-full rounded-full opacity-35"
                    style={{
                      width: `${Math.min(100, pct)}%`,
                      backgroundColor: horse.silkPrimary,
                    }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center gap-1 px-1.5 py-0.5 rounded-full border shadow-md"
                    style={{
                      left: `${Math.max(4, Math.min(98, pct))}%`,
                      backgroundColor: horse.silkPrimary,
                      borderColor: horse.silkSecondary,
                    }}
                  >
                    <span className="text-xs leading-none" role="img" aria-label="Horse">
                      🏇
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Official Podium Banner after finish */}
        {raceFinished && finishOrder.length >= 3 && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-400/60 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-200 text-xs font-bold">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Photo Finish Podium:</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
              {finishOrder.slice(0, 3).map((num, idx) => {
                const h = ROYAL_MP_HORSES.find(x => x.number === num);
                return (
                  <span
                    key={num}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      idx === 0
                        ? 'bg-amber-400 text-slate-950'
                        : idx === 1
                        ? 'bg-slate-300 text-slate-950'
                        : 'bg-amber-800 text-amber-100'
                    }`}
                  >
                    {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'} #{num} {h?.name}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Horse Selection Cards & Wager Lock */}
      {gameState.phase === 'playing' && gameState.stage === 'betting' && (
        <div className="rounded-2xl bg-black/35 border border-slate-800 p-4 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {ROYAL_MP_HORSES.map(horse => (
              <button
                key={horse.number}
                type="button"
                disabled={isLocked}
                onClick={() => setSelectedHorse(horse.number)}
                className={`p-3 rounded-xl border text-left transition-all disabled:opacity-50 ${
                  selectedHorse === horse.number
                    ? 'bg-amber-500/20 border-amber-400 shadow-lg'
                    : 'bg-[#141722] border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-6 h-6 rounded-lg font-mono font-black text-xs text-slate-950 flex items-center justify-center shrink-0"
                      style={{ backgroundColor: horse.silkPrimary }}
                    >
                      #{horse.number}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-100 truncate">{horse.name}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        Jockey {horse.jockey} · RTG {horse.rating}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono font-black text-sm text-amber-300 shrink-0">
                    {horse.winMultiplier}x
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-slate-400 font-semibold">Race Stake:</span>
              {[room.minBet, room.minBet * 2, room.minBet * 5].map(amt => (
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
              onClick={() => void handleLockPick()}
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
              <span>{isLocked ? 'Horse Pick Locked' : `Confirm Horse #${selectedHorse}`}</span>
            </button>
          </div>
        </div>
      )}

      {/* All Players Race Tickets (2–8 Players) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {gameState.turnOrder.map(uid => {
          const seat = gameState.seats[uid];
          if (!seat) return null;
          const act = playerActions[uid];
          const hasLocked = Boolean(
            act && act.roundId === gameState.roundId && act.actionType === 'horse_pick' && act.locked
          );
          const pickedNum =
            picks[uid]?.horseNumber ||
            (hasLocked ? Number((act.payload as Record<string, unknown>)?.horseNumber) : null);
          const pickedHorse = pickedNum ? ROYAL_MP_HORSES.find(h => h.number === pickedNum) : null;
          const isWinner = raceFinished && gameState.winnerUids.includes(uid);

          return (
            <div
              key={uid}
              className={`rounded-xl p-3 border space-y-1 ${
                isWinner ? 'bg-amber-500/15 border-amber-400' : 'bg-black/40 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-sm">{getAvatarEmoji(seat.avatar)}</span>
                  <span className="font-bold text-xs text-slate-100 truncate">
                    {seat.name} {uid === currentUid ? '(You)' : ''}
                  </span>
                </div>
                {isWinner && <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
              </div>
              <div className="text-[11px] font-mono text-slate-300 truncate">
                {pickedHorse
                  ? `#${pickedHorse.number} ${pickedHorse.name} (${pickedHorse.winMultiplier}x)`
                  : 'Selecting horse...'}
              </div>
              {raceFinished && (
                <div
                  className={`text-[11px] font-mono font-bold ${
                    seat.netDelta > 0
                      ? 'text-emerald-400'
                      : seat.netDelta < 0
                      ? 'text-red-400'
                      : 'text-slate-400'
                  }`}
                >
                  {seat.netDelta > 0 ? `+${seat.netDelta}` : seat.netDelta} coins
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
