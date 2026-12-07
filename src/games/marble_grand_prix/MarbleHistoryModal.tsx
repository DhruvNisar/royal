import React, { useState } from 'react';
import {
  X,
  Trophy,
  History,
  BarChart3,
  Clock,
  ShieldCheck,
  Flame,
  Coins,
  Flag,
} from 'lucide-react';
import { MarbleGrandPrixStats, MarbleRaceRecord } from '../../types';
import { MARBLE_PROFILES } from './physicsConfig';
import { MARBLE_TRACKS } from './trackBuilder';

interface MarbleHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  history: MarbleRaceRecord[];
  stats: MarbleGrandPrixStats;
}

export const MarbleHistoryModal: React.FC<MarbleHistoryModalProps> = ({
  isOpen,
  onClose,
  history,
  stats,
}) => {
  const [tab, setTab] = useState<'history' | 'stats'>('history');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-3xl bg-[#0e121b] border border-amber-500/35 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-[#141926]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
              <Trophy className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="font-serif font-bold text-base sm:text-lg text-slate-100">
                Royal Marble Grand Prix Ledger
              </h2>
              <p className="text-[11px] text-slate-400">
                Verified race results, odds snapshots, seeds &amp; lifetime telemetry
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close history modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 px-5 pt-3 pb-2 border-b border-slate-800/80 bg-[#111520]">
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'history'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Race History ({history.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'stats'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Player Statistics
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
          {tab === 'stats' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl bg-[#151b29] border border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Races</div>
                  <div className="mt-1 text-2xl font-black font-mono text-white">{stats.totalRaces}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#151b29] border border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Win Rate</div>
                  <div className="mt-1 text-2xl font-black font-mono text-emerald-400">
                    {stats.winRate.toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-slate-500">{stats.totalWins} winning tickets</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#151b29] border border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Biggest Win</div>
                  <div className="mt-1 text-2xl font-black font-mono text-amber-400">
                    {stats.biggestWin.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-500">virtual coins</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#151b29] border border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Wagered</div>
                  <div className="mt-1 text-xl font-black font-mono text-slate-200">
                    {stats.totalWagered.toLocaleString()}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#151b29] border border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Gross Returned</div>
                  <div className="mt-1 text-xl font-black font-mono text-slate-200">
                    {stats.totalGrossReturned.toLocaleString()}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#151b29] border border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Net Profit</div>
                  <div
                    className={`mt-1 text-xl font-black font-mono ${
                      stats.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {stats.netProfit >= 0 ? '+' : ''}
                    {stats.netProfit.toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl bg-[#151b29] border border-slate-800 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                    <Flame className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">Most Picked Marble</div>
                    <div className="font-bold text-sm text-white truncate">
                      {stats.favoriteMarble
                        ? `#${MARBLE_PROFILES[stats.favoriteMarble].number} ${MARBLE_PROFILES[stats.favoriteMarble].name}`
                        : '—'}
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#151b29] border border-slate-800 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                    <Flag className="w-5 h-5 text-sky-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">Favorite Track</div>
                    <div className="font-bold text-sm text-white truncate">
                      {stats.favoriteTrack ? MARBLE_TRACKS[stats.favoriteTrack].name : '—'}
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#151b29] border border-slate-800 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-fuchsia-500/15 border border-fuchsia-500/30 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5 text-fuchsia-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">Photo Finishes</div>
                    <div className="font-bold text-sm text-white">
                      {stats.photoFinishCount} races (&le;220ms)
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : history.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Coins className="w-10 h-10 mx-auto text-slate-600" />
              <p className="font-semibold text-slate-300">No completed races yet</p>
              <p className="text-xs text-slate-500">
                Complete your first Royal Marble Grand Prix race to inspect full telemetry and seed commitments here.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {history.map((rec) => {
                const winner = rec.finishingOrder[0] ? MARBLE_PROFILES[rec.finishingOrder[0]] : null;
                const isExpanded = expandedId === rec.raceId;
                const statusBadge =
                  rec.settlementStatus === 'won'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : rec.settlementStatus === 'lost'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      : rec.settlementStatus === 'void_refund'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-slate-700/40 text-slate-300 border-slate-600/40';

                return (
                  <div
                    key={rec.raceId}
                    className="rounded-2xl bg-[#151b29] border border-slate-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : rec.raceId)}
                      className="w-full p-3.5 text-left flex flex-wrap items-center justify-between gap-2 hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black shrink-0 border border-white/25"
                          style={{
                            backgroundColor: winner?.color ?? '#475569',
                            color: winner?.textColor ?? '#fff',
                          }}
                        >
                          {winner ? `#${winner.number}` : '—'}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-white">{rec.trackName}</span>
                            <span className="text-[10px] font-mono text-slate-400">{rec.raceId}</span>
                            <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {rec.mode}
                            </span>
                            {rec.photoFinishGapMs !== null && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300">
                                PHOTO {rec.photoFinishGapMs}ms
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {new Date(rec.timestamp).toLocaleString()} · Winner:{' '}
                            <span className="text-slate-200 font-semibold">
                              {winner ? `#${winner.number} ${winner.name}` : 'Voided'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 ml-auto">
                        {rec.betAmount > 0 && (
                          <div className="text-right font-mono text-xs">
                            <div
                              className={
                                rec.netProfit > 0
                                  ? 'text-emerald-400 font-bold'
                                  : rec.netProfit < 0
                                    ? 'text-rose-400 font-bold'
                                    : 'text-amber-300 font-bold'
                              }
                            >
                              {rec.netProfit > 0 ? '+' : ''}
                              {rec.netProfit.toLocaleString()}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              Bet {rec.betAmount.toLocaleString()} · Gross {rec.grossPayout.toLocaleString()}
                            </div>
                          </div>
                        )}
                        <span
                          className={`text-[10px] uppercase font-bold px-2 py-1 rounded-lg border ${statusBadge}`}
                        >
                          {rec.settlementStatus === 'void_refund' ? 'VOID REFUND' : rec.settlementStatus}
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2 border-t border-slate-800/80 space-y-3 text-xs bg-[#101420]">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
                              Official Finishing Order
                            </div>
                            <div className="space-y-1">
                              {rec.finishingOrder.map((mId, idx) => {
                                const mp = MARBLE_PROFILES[mId];
                                const tMs = rec.finishingTimesMs[mId];
                                return (
                                  <div
                                    key={mId}
                                    className="flex items-center justify-between px-2 py-1 rounded-lg bg-slate-900/70"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-amber-400 font-bold w-5">
                                        {idx + 1}.
                                      </span>
                                      <span
                                        className="w-3 h-3 rounded-full"
                                        style={{ backgroundColor: mp.color }}
                                      />
                                      <span className="text-slate-200 font-semibold">
                                        #{mp.number} {mp.name}
                                      </span>
                                    </div>
                                    <span className="font-mono text-slate-400">
                                      {typeof tMs === 'number' ? `${(tMs / 1000).toFixed(2)}s` : '—'}
                                    </span>
                                  </div>
                                );
                              })}
                              {rec.eliminatedMarbles.length > 0 && (
                                <div className="text-[11px] text-rose-400 pt-1">
                                  Eliminated:{' '}
                                  {rec.eliminatedMarbles
                                    .map((id) => `#${MARBLE_PROFILES[id].number} ${MARBLE_PROFILES[id].name}`)
                                    .join(', ')}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                Ticket Details
                              </div>
                              <div className="p-2.5 rounded-xl bg-slate-900/70 space-y-1 text-[11px]">
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Selection:</span>
                                  <span className="text-slate-100 font-semibold">
                                    {rec.podiumPicks
                                      ? rec.podiumPicks
                                          .map((id, i) => `${i + 1}:#${MARBLE_PROFILES[id].number}`)
                                          .join(' ')
                                      : rec.selectedMarble
                                        ? `#${MARBLE_PROFILES[rec.selectedMarble].number} ${MARBLE_PROFILES[rec.selectedMarble].name}`
                                        : 'Spectator'}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Locked Odds:</span>
                                  <span className="font-mono text-amber-300">
                                    {rec.acceptedOdds > 0 ? `${rec.acceptedOdds.toFixed(2)}x` : '—'}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Gross Payout:</span>
                                  <span className="font-mono text-white">
                                    {rec.grossPayout.toLocaleString()} coins
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div>
                              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                                Deterministic Seed Record (Local Simulation)
                              </div>
                              <div className="p-2.5 rounded-xl bg-slate-900/70 font-mono text-[10px] space-y-1 break-all text-slate-400">
                                <div>
                                  <span className="text-slate-500">Seed: </span>
                                  <span className="text-emerald-300">{rec.seed}</span>
                                </div>
                                <div>
                                  <span className="text-slate-500">Commit: </span>
                                  <span>{rec.seedCommitment.slice(0, 32)}...</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
