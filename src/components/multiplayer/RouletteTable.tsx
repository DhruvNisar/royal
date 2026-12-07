import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudGameState,
  CloudMember,
  CloudPlayerAction,
  CloudRoom,
  resolveRouletteSpin,
  submitPlayerAction,
} from '../../services/cloudMultiplayer';
import {
  EUROPEAN_WHEEL_ORDER,
  getRouletteColor,
  MpRouletteBet,
  MpRouletteBetKind,
} from '../../services/multiplayerGames';
import { storageManager } from '../../services/storage';
import { soundManager } from '../../services/sound';
import { Check, Clock, Coins, Disc3, Loader2, Lock, Trash2, Trophy } from 'lucide-react';

interface RouletteTableProps {
  room: CloudRoom;
  members: CloudMember[];
  gameState: CloudGameState;
  playerActions: Record<string, CloudPlayerAction>;
  currentUid: string;
  onActionError: (msg: string | null) => void;
  onAnimationComplete?: (roundId: string) => void;
  getAvatarEmoji: (avatar: string) => string;
}

type InsideBetMode = 'straight' | 'split' | 'street' | 'corner' | 'sixline';
const CHIP_OPTIONS = [10, 25, 50, 100, 500];

export const RouletteTable: React.FC<RouletteTableProps> = ({
  room,
  members,
  gameState,
  playerActions,
  currentUid,
  onActionError,
  onAnimationComplete,
  getAvatarEmoji,
}) => {
  const [chipAmount, setChipAmount] = useState<number>(Math.max(10, Math.min(100, room.minBet)));
  const [insideMode, setInsideMode] = useState<InsideBetMode>('straight');
  const [draftBets, setDraftBets] = useState<MpRouletteBet[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const spinTriggeredRef = useRef<string | null>(null);
  const animNotifiedRef = useRef<string | null>(null);

  const isHost = room.hostId === currentUid;
  const payload = gameState.payload || {};
  const bettingEndsAt = Number(payload.bettingEndsAt || 0);
  const winningNumber =
    typeof payload.winningNumber === 'number' ? payload.winningNumber : null;
  const spinStartedAt =
    typeof payload.spinStartedAt === 'number' ? payload.spinStartedAt : null;
  const spinDurationMs = Number(payload.spinDurationMs || 4200);
  const history = Array.isArray(payload.history) ? (payload.history as number[]) : [];

  const myAction = playerActions[currentUid];
  const isLocked = Boolean(
    myAction &&
      myAction.roundId === gameState.roundId &&
      myAction.actionType === 'roulette_bets' &&
      myAction.locked
  );

  // Reset local draft bets on new roundId
  useEffect(() => {
    setDraftBets([]);
  }, [gameState.roundId]);

  // Shared countdown & spin timer ticker
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const secondsLeft =
    gameState.phase === 'playing' && gameState.stage === 'betting' && bettingEndsAt > 0
      ? Math.max(0, Math.ceil((bettingEndsAt - nowMs) / 1000))
      : 0;

  const isSpinningAnim =
    gameState.phase === 'round_over' &&
    spinStartedAt !== null &&
    nowMs - spinStartedAt < spinDurationMs;

  const showSettledBanner = gameState.phase === 'round_over' && !isSpinningAnim;

  useEffect(() => {
    if (showSettledBanner && animNotifiedRef.current !== gameState.roundId) {
      animNotifiedRef.current = gameState.roundId;
      onAnimationComplete?.(gameState.roundId);
    }
  }, [showSettledBanner, gameState.roundId, onAnimationComplete]);

  // Count locked players for this round
  const lockedUids = gameState.turnOrder.filter(uid => {
    const act = playerActions[uid];
    return act && act.roundId === gameState.roundId && act.actionType === 'roulette_bets' && act.locked;
  });

  // Host automatically spins when timer expires OR all seated players have locked bets
  useEffect(() => {
    if (!isHost || gameState.phase !== 'playing' || gameState.stage !== 'betting') return;
    if (spinTriggeredRef.current === gameState.roundId) return;
    const allLocked = lockedUids.length >= gameState.turnOrder.length && gameState.turnOrder.length >= 2;
    const timerExpired = bettingEndsAt > 0 && nowMs >= bettingEndsAt;
    if (allLocked || timerExpired) {
      spinTriggeredRef.current = gameState.roundId;
      void resolveRouletteSpin(room.id, currentUid).then(res => {
        if (!res.success) spinTriggeredRef.current = null;
      });
    }
  }, [isHost, gameState.phase, gameState.stage, gameState.roundId, gameState.turnOrder.length, lockedUids.length, bettingEndsAt, nowMs, room.id, currentUid]);

  // Wheel target rotation angle for authoritative winningNumber
  const wheelAngleDeg = useMemo(() => {
    if (winningNumber === null) return 0;
    const idx = EUROPEAN_WHEEL_ORDER.indexOf(winningNumber);
    const sliceDeg = 360 / 37;
    const targetOffset = (360 - idx * sliceDeg) % 360;
    return 360 * 5 + targetOffset;
  }, [winningNumber]);

  const myBalance = storageManager.getProfile().coins;
  const draftTotal = draftBets.reduce((s, b) => s + b.amount, 0);

  const addBet = (kind: MpRouletteBetKind, numbers: number[], label: string) => {
    if (isLocked || gameState.phase !== 'playing' || gameState.stage !== 'betting') return;
    if (draftTotal + chipAmount > myBalance) {
      onActionError('Insufficient virtual coins for that chip wager.');
      return;
    }
    if (draftBets.length >= 16) {
      onActionError('Maximum 16 bet spots per spin.');
      return;
    }
    soundManager.playButtonClick();
    onActionError(null);
    setDraftBets(prev => {
      const key = `${kind}_${numbers.join('-')}`;
      const existingIdx = prev.findIndex(b => `${b.kind}_${b.numbers.join('-')}` === key);
      if (existingIdx >= 0) {
        const copy = [...prev];
        copy[existingIdx] = { ...copy[existingIdx], amount: copy[existingIdx].amount + chipAmount };
        return copy;
      }
      return [
        ...prev,
        {
          id: `rb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind,
          numbers,
          label,
          amount: chipAmount,
        },
      ];
    });
  };

  const handleNumberTap = (n: number) => {
    if (n === 0) {
      addBet('straight', [0], '0 Straight (35:1)');
      return;
    }
    if (insideMode === 'straight') {
      addBet('straight', [n], `#${n} Straight (35:1)`);
    } else if (insideMode === 'split') {
      const partner = n % 3 !== 0 ? n + 1 : n - 1;
      const pair = [n, partner].sort((a, b) => a - b);
      addBet('split', pair, `Split ${pair[0]}/${pair[1]} (17:1)`);
    } else if (insideMode === 'street') {
      const rowStart = Math.floor((n - 1) / 3) * 3 + 1;
      addBet('street', [rowStart, rowStart + 1, rowStart + 2], `Street ${rowStart}-${rowStart + 2} (11:1)`);
    } else if (insideMode === 'corner') {
      const row = Math.floor((n - 1) / 3);
      const col = (n - 1) % 3;
      const baseRow = Math.min(10, row);
      const baseCol = Math.min(1, col);
      const a = baseRow * 3 + baseCol + 1;
      const nums = [a, a + 1, a + 3, a + 4];
      addBet('corner', nums, `Corner ${nums.join('/')} (8:1)`);
    } else {
      const rowStart = Math.min(31, Math.floor((n - 1) / 3) * 3 + 1);
      const nums = [rowStart, rowStart + 1, rowStart + 2, rowStart + 3, rowStart + 4, rowStart + 5];
      addBet('sixline', nums, `Six-Line ${rowStart}-${rowStart + 5} (5:1)`);
    }
  };

  const handleLockBets = async () => {
    if (isLocked || submitting || gameState.phase !== 'playing') return;
    if (draftBets.length === 0) {
      onActionError('Place at least one bet on the European mat before locking.');
      return;
    }
    soundManager.playButtonClick();
    onActionError(null);
    setSubmitting(true);
    try {
      const res = await submitPlayerAction(room.id, currentUid, {
        roundId: gameState.roundId,
        gameId: 'roulette',
        actionType: 'roulette_bets',
        locked: true,
        totalBet: draftTotal,
        payload: { bets: draftBets },
      });
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualSpin = async () => {
    if (!isHost || submitting || gameState.stage !== 'betting') return;
    setSubmitting(true);
    try {
      const res = await resolveRouletteSpin(room.id, currentUid);
      if (!res.success && res.error) onActionError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Wheel + Countdown + Recent Numbers */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-center rounded-2xl bg-black/35 border border-emerald-500/25 p-4">
        {/* SVG Single-Zero European Roulette Wheel */}
        <div className="md:col-span-2 flex flex-col items-center justify-center relative">
          <div className="relative w-44 h-44 sm:w-52 sm:h-52">
            {/* Pointer Triangle */}
            <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 z-20 w-0 h-0 border-l-[8px] border-r-[8px] border-t-[14px] border-l-transparent border-r-transparent border-t-amber-400 drop-shadow" />
            <svg
              viewBox="0 0 200 200"
              className="w-full h-full drop-shadow-2xl"
              style={{
                transform: `rotate(${wheelAngleDeg}deg)`,
                transition:
                  winningNumber !== null
                    ? `transform ${spinDurationMs}ms cubic-bezier(0.12, 0.82, 0.16, 1)`
                    : 'none',
              }}
            >
              <circle cx="100" cy="100" r="97" fill="#1c140d" stroke="#d4af37" strokeWidth="4" />
              {EUROPEAN_WHEEL_ORDER.map((num, idx) => {
                const startDeg = (idx * 360) / 37 - 90 - 180 / 37;
                const endDeg = ((idx + 1) * 360) / 37 - 90 - 180 / 37;
                const sr = (startDeg * Math.PI) / 180;
                const er = (endDeg * Math.PI) / 180;
                const x1 = 100 + 91 * Math.cos(sr);
                const y1 = 100 + 91 * Math.sin(sr);
                const x2 = 100 + 91 * Math.cos(er);
                const y2 = 100 + 91 * Math.sin(er);
                const col = getRouletteColor(num);
                const fill = col === 'green' ? '#059669' : col === 'red' ? '#b91c1c' : '#111827';
                const midRad = (((startDeg + endDeg) / 2) * Math.PI) / 180;
                const tx = 100 + 75 * Math.cos(midRad);
                const ty = 100 + 75 * Math.sin(midRad);
                return (
                  <g key={num}>
                    <path
                      d={`M100,100 L${x1},${y1} A91,91 0 0,1 ${x2},${y2} Z`}
                      fill={fill}
                      stroke="#d4af37"
                      strokeWidth="0.6"
                    />
                    <text
                      x={tx}
                      y={ty}
                      fill="#f8fafc"
                      fontSize="6.2"
                      fontWeight="bold"
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${(startDeg + endDeg) / 2 + 90}, ${tx}, ${ty})`}
                    >
                      {num}
                    </text>
                  </g>
                );
              })}
              <circle cx="100" cy="100" r="56" fill="#0d1117" stroke="#d4af37" strokeWidth="2.5" />
              <circle cx="100" cy="100" r="24" fill="#1e293b" stroke="#f59e0b" strokeWidth="2" />
            </svg>
            {/* Center Live Readout */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-12 h-12 rounded-full bg-slate-950/90 border border-amber-400/60 flex flex-col items-center justify-center">
                {showSettledBanner && winningNumber !== null ? (
                  <>
                    <span className="font-mono font-black text-base text-amber-300 leading-none">
                      {winningNumber}
                    </span>
                    <span className="text-[8px] uppercase font-bold text-slate-300">
                      {getRouletteColor(winningNumber)}
                    </span>
                  </>
                ) : isSpinningAnim ? (
                  <Disc3 className="w-5 h-5 text-amber-400 animate-spin" />
                ) : (
                  <span className="font-mono font-black text-xs text-emerald-300">
                    {secondsLeft}s
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Status, Countdown & History */}
        <div className="md:col-span-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                {gameState.stage === 'betting'
                  ? `Betting Closes in ${secondsLeft}s`
                  : isSpinningAnim
                  ? 'Wheel Spinning — Bets Closed!'
                  : `Winning Pocket: #${winningNumber} (${getRouletteColor(winningNumber ?? 0).toUpperCase()})`}
              </span>
            </div>
            <span className="text-[11px] font-mono text-emerald-300">
              {lockedUids.length}/{gameState.turnOrder.length} Locked
            </span>
          </div>

          {history.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] uppercase text-slate-400 font-semibold mr-1">
                Recent:
              </span>
              {history.map((n, i) => {
                const c = getRouletteColor(n);
                return (
                  <span
                    key={`h_${i}_${n}`}
                    className={`w-6 h-6 rounded-full text-[10px] font-mono font-black flex items-center justify-center border ${
                      c === 'green'
                        ? 'bg-emerald-600 border-emerald-300 text-white'
                        : c === 'red'
                        ? 'bg-red-700 border-red-400 text-white'
                        : 'bg-slate-900 border-slate-600 text-slate-100'
                    }`}
                  >
                    {n}
                  </span>
                );
              })}
            </div>
          )}

          {isHost && gameState.stage === 'betting' && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleManualSpin()}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-1.5"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Disc3 className="w-3.5 h-3.5" />}
              <span>Close Bets & Spin Now</span>
            </button>
          )}
        </div>
      </div>

      {/* Betting Controls & Inside/Outside European Mat */}
      {gameState.phase === 'playing' && gameState.stage === 'betting' && (
        <div className="space-y-3 rounded-2xl bg-black/35 border border-emerald-500/25 p-3.5 sm:p-4">
          {/* Chip & Inside Mode Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] uppercase text-slate-400 font-semibold">Chip:</span>
              {CHIP_OPTIONS.map(val => (
                <button
                  key={val}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setChipAmount(val)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-black border transition-all ${
                    chipAmount === val
                      ? 'bg-amber-400 text-slate-950 border-amber-200 scale-105'
                      : 'bg-slate-900 text-amber-300 border-slate-700 hover:border-amber-500/60'
                  }`}
                >
                  {val}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['straight', 'Straight 35:1'],
                  ['split', 'Split 17:1'],
                  ['street', 'Street 11:1'],
                  ['corner', 'Corner 8:1'],
                  ['sixline', '6-Line 5:1'],
                ] as [InsideBetMode, string][]
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setInsideMode(mode)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase border ${
                    insideMode === mode
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* 0 + 1..36 Number Grid */}
          <div className="grid grid-cols-6 sm:grid-cols-13 gap-1">
            <button
              type="button"
              disabled={isLocked}
              onClick={() => handleNumberTap(0)}
              className="col-span-6 sm:col-span-1 py-2 sm:py-0 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-400/50 text-white font-mono font-black text-xs disabled:opacity-50"
            >
              0
            </button>
            <div className="col-span-6 sm:col-span-12 grid grid-cols-6 sm:grid-cols-12 gap-1">
              {Array.from({ length: 36 }, (_, i) => i + 1).map(n => {
                const col = getRouletteColor(n);
                const isSelected = draftBets.some(b => b.numbers.includes(n));
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={isLocked}
                    onClick={() => handleNumberTap(n)}
                    className={`py-2 rounded-lg font-mono font-black text-xs border transition-transform active:scale-95 disabled:opacity-50 ${
                      col === 'red'
                        ? 'bg-red-700/90 hover:bg-red-600 border-red-400/40 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
                    } ${isSelected ? 'ring-2 ring-amber-400' : ''}`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Outside Bets: Dozens, Columns, Even-Money */}
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['dozen1', '1st 12 (2:1)'],
                ['dozen2', '2nd 12 (2:1)'],
                ['dozen3', '3rd 12 (2:1)'],
                ['col1', 'Col 1 (2:1)'],
                ['col2', 'Col 2 (2:1)'],
                ['col3', 'Col 3 (2:1)'],
              ] as [MpRouletteBetKind, string][]
            ).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                disabled={isLocked}
                onClick={() => addBet(kind, [], label)}
                className="py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-emerald-500/30 text-emerald-200 font-bold text-[11px] disabled:opacity-50"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
            {(
              [
                ['low', '1–18 Low', 'bg-slate-900 text-slate-200 border-slate-700'],
                ['even', 'EVEN', 'bg-slate-900 text-slate-200 border-slate-700'],
                ['red', 'RED', 'bg-red-800/90 text-white border-red-400/50'],
                ['black', 'BLACK', 'bg-slate-950 text-slate-100 border-slate-600'],
                ['odd', 'ODD', 'bg-slate-900 text-slate-200 border-slate-700'],
                ['high', '19–36 High', 'bg-slate-900 text-slate-200 border-slate-700'],
              ] as [MpRouletteBetKind, string, string][]
            ).map(([kind, label, cls]) => (
              <button
                key={kind}
                type="button"
                disabled={isLocked}
                onClick={() => addBet(kind, [], `${label} (1:1)`)}
                className={`py-2 rounded-xl border font-black text-xs uppercase disabled:opacity-50 ${cls}`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Draft Bets Slip + Lock Button */}
          <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap text-xs">
              <Coins className="w-4 h-4 text-amber-400" />
              <span className="font-mono font-bold text-amber-300">
                Your Slip: {draftTotal.toLocaleString()} coins ({draftBets.length} spots)
              </span>
              {draftBets.slice(0, 4).map(b => (
                <span
                  key={b.id}
                  className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-300"
                >
                  {b.label}: {b.amount}
                </span>
              ))}
              {draftBets.length > 4 && (
                <span className="text-[10px] text-slate-400">+{draftBets.length - 4} more</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!isLocked && draftBets.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftBets([])}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
              <button
                type="button"
                disabled={isLocked || submitting || draftBets.length === 0}
                onClick={() => void handleLockBets()}
                className={`px-5 py-2 rounded-xl font-black text-xs uppercase tracking-wider flex items-center gap-1.5 ${
                  isLocked
                    ? 'bg-emerald-600/30 border border-emerald-400/50 text-emerald-300'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 text-slate-950 shadow-lg disabled:opacity-40'
                }`}
              >
                {isLocked ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Bets Locked</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock Bets ({draftTotal})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Players Bets & Payouts Grid (2–8 Players) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {gameState.turnOrder.map(uid => {
          const seat = gameState.seats[uid];
          if (!seat) return null;
          const act = playerActions[uid];
          const hasLocked = Boolean(
            act && act.roundId === gameState.roundId && act.actionType === 'roulette_bets' && act.locked
          );
          const liveBets =
            hasLocked && Array.isArray((act.payload as Record<string, unknown>)?.bets)
              ? ((act.payload as Record<string, unknown>).bets as MpRouletteBet[])
              : [];
          const isWinner = showSettledBanner && gameState.winnerUids.includes(uid);
          const m = members.find(mem => mem.uid === uid);

          return (
            <div
              key={uid}
              className={`rounded-xl p-3 border space-y-1.5 ${
                isWinner
                  ? 'bg-amber-500/15 border-amber-400'
                  : 'bg-black/40 border-slate-800'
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

              {showSettledBanner ? (
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-400">Bet {seat.bet}</span>
                  <span
                    className={
                      seat.netDelta > 0
                        ? 'text-emerald-400 font-bold'
                        : seat.netDelta < 0
                        ? 'text-red-400'
                        : 'text-slate-300'
                    }
                  >
                    {seat.netDelta > 0 ? `+${seat.netDelta}` : seat.netDelta}
                  </span>
                </div>
              ) : (
                <div className="text-[11px] font-mono flex items-center justify-between">
                  <span className={hasLocked ? 'text-emerald-400' : 'text-slate-500'}>
                    {hasLocked ? `Locked (${act.totalBet})` : m?.online === false ? 'Offline' : 'Betting...'}
                  </span>
                  <span className="text-slate-400">{liveBets.length} spots</span>
                </div>
              )}

              {showSettledBanner && seat.handRank && (
                <div className="text-[10px] text-amber-200/90 truncate">{seat.handRank}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
