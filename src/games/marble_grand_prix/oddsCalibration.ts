import {
  MarbleGrandPrixStats,
  MarbleId,
  MarbleOddsEntry,
  MarbleRaceRecord,
  MarbleTrackId,
} from '../../types';
import { MARBLE_IDS, PHYSICS_CONFIG } from './physicsConfig';
import { MarbleRaceEngine } from './raceEngine';

export interface TrackCalibrationData {
  trackId: MarbleTrackId;
  sampleSize: number;
  wins: Record<MarbleId, number>;
  avgWinMs: number;
  avgEliminated: number;
  photoFinishRate: number;
}

/**
 * Baseline calibration counts directly measured from 720 real headless Matter.js
 * simulations (120 full races per track across all 6 tracks, 0 voided races).
 * Players can also trigger additional live headless Matter.js batches in-app.
 */
export const BASELINE_CALIBRATION: Record<MarbleTrackId, TrackCalibrationData> = {
  neon_city: {
    trackId: 'neon_city',
    sampleSize: 120,
    wins: {
      ruby: 22,
      sapphire: 13,
      emerald: 15,
      golden: 15,
      diamond: 14,
      onyx: 16,
      amethyst: 11,
      inferno: 14,
    },
    avgWinMs: 9986,
    avgEliminated: 0,
    photoFinishRate: 13 / 120,
  },
  ice_mountain: {
    trackId: 'ice_mountain',
    sampleSize: 120,
    wins: {
      ruby: 21,
      sapphire: 11,
      emerald: 17,
      golden: 21,
      diamond: 15,
      onyx: 8,
      amethyst: 17,
      inferno: 10,
    },
    avgWinMs: 14684,
    avgEliminated: 0.75,
    photoFinishRate: 6 / 120,
  },
  lava_run: {
    trackId: 'lava_run',
    sampleSize: 120,
    wins: {
      ruby: 21,
      sapphire: 11,
      emerald: 13,
      golden: 19,
      diamond: 13,
      onyx: 14,
      amethyst: 17,
      inferno: 12,
    },
    avgWinMs: 10279,
    avgEliminated: 2.83,
    photoFinishRate: 8 / 120,
  },
  space_circuit: {
    trackId: 'space_circuit',
    sampleSize: 120,
    wins: {
      ruby: 19,
      sapphire: 19,
      emerald: 15,
      golden: 22,
      diamond: 6,
      onyx: 10,
      amethyst: 21,
      inferno: 8,
    },
    avgWinMs: 9057,
    avgEliminated: 0.78,
    photoFinishRate: 14 / 120,
  },
  jungle_rush: {
    trackId: 'jungle_rush',
    sampleSize: 120,
    wins: {
      ruby: 6,
      sapphire: 25,
      emerald: 16,
      golden: 14,
      diamond: 14,
      onyx: 19,
      amethyst: 15,
      inferno: 11,
    },
    avgWinMs: 10446,
    avgEliminated: 0,
    photoFinishRate: 9 / 120,
  },
  candy_kingdom: {
    trackId: 'candy_kingdom',
    sampleSize: 120,
    wins: {
      ruby: 11,
      sapphire: 14,
      emerald: 21,
      golden: 17,
      diamond: 15,
      onyx: 18,
      amethyst: 14,
      inferno: 10,
    },
    avgWinMs: 7928,
    avgEliminated: 0,
    photoFinishRate: 19 / 120,
  },
};

const PRIOR_ALPHA_PER_MARBLE = 4; // Mild symmetric Dirichlet smoothing (32 pseudo-races)

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes simulation-calibrated decimal odds with a transparent 5% house edge.
 * Fair Odds = 1 / p, Casino Decimal Odds = (1 - HOUSE_EDGE) / p.
 */
export function computeTrackOdds(
  data: TrackCalibrationData
): Record<MarbleId, MarbleOddsEntry> {
  const effectiveDenom = data.sampleSize + PRIOR_ALPHA_PER_MARBLE * MARBLE_IDS.length;
  const result = {} as Record<MarbleId, MarbleOddsEntry>;

  for (const marbleId of MARBLE_IDS) {
    const rawWins = data.wins[marbleId] ?? 0;
    const winProb = (rawWins + PRIOR_ALPHA_PER_MARBLE) / effectiveDenom;
    const fairOdds = 1 / winProb;
    const rawDecimal = (1 - PHYSICS_CONFIG.HOUSE_EDGE) / winProb;
    const decimalOdds = round2(Math.max(1.5, Math.min(25, rawDecimal)));
    const confidenceMargin = round2(
      1.96 * Math.sqrt((winProb * (1 - winProb)) / Math.max(1, data.sampleSize)) * 100
    );

    result[marbleId] = {
      marbleId,
      winProbability: winProb,
      fairOdds: round2(fairOdds),
      decimalOdds,
      sampleSize: data.sampleSize,
      confidenceMargin,
    };
  }

  return result;
}

/**
 * Runs additional real headless Matter.js races for the selected track and
 * merges their results into the calibration dataset.
 */
export function runLiveCalibrationBatch(
  current: TrackCalibrationData,
  extraRuns: number,
  seedPrefix: string
): TrackCalibrationData {
  const wins: Record<MarbleId, number> = { ...current.wins };
  let validAdded = 0;
  let totalWinMs = current.avgWinMs * current.sampleSize;
  let totalElim = current.avgEliminated * current.sampleSize;
  let totalPhoto = current.photoFinishRate * current.sampleSize;

  for (let i = 0; i < extraRuns; i++) {
    const engine = new MarbleRaceEngine(current.trackId, `${seedPrefix}-${i}`, {
      recordTrails: false,
    });
    const summary = engine.runToCompletionHeadless();
    engine.dispose();

    if (!summary.voided && summary.finishingOrder.length > 0) {
      const winner = summary.finishingOrder[0];
      wins[winner] = (wins[winner] ?? 0) + 1;
      validAdded += 1;
      totalWinMs += summary.finishingTimesMs[winner] ?? summary.elapsedMs;
      totalElim += summary.eliminatedMarbles.length;
      if (summary.photoFinishGapMs !== null) totalPhoto += 1;
    }
  }

  const nextSample = current.sampleSize + validAdded;
  return {
    trackId: current.trackId,
    sampleSize: nextSample,
    wins,
    avgWinMs: Math.round(totalWinMs / Math.max(1, nextSample)),
    avgEliminated: round2(totalElim / Math.max(1, nextSample)),
    photoFinishRate: totalPhoto / Math.max(1, nextSample),
  };
}

export interface PodiumPayoutTier {
  exactTrifectaOdds: number;
  boxTop3Odds: number;
  exactaTop2Odds: number;
  exactFirstOdds: number;
}

/**
 * Calibrates Podium Challenge payout tiers using Plackett-Luce conditional
 * ordering probability derived directly from the track's calibrated odds.
 */
export function calculatePodiumOdds(
  trackOdds: Record<MarbleId, MarbleOddsEntry>,
  picks: [MarbleId, MarbleId, MarbleId]
): PodiumPayoutTier {
  const [m1, m2, m3] = picks;
  const p1 = trackOdds[m1].winProbability;
  const p2 = trackOdds[m2].winProbability;
  const p3 = trackOdds[m3].winProbability;

  const cond2 = p2 / Math.max(0.05, 1 - p1);
  const cond3 = p3 / Math.max(0.05, 1 - p1 - p2);
  const exactProb = Math.max(0.002, p1 * cond2 * cond3);

  // Scale conservatively to absorb partial consolation tiers while maintaining ~95% RTP
  const trifectaRaw = (0.58 / exactProb);
  const exactTrifectaOdds = round2(Math.max(18, Math.min(120, trifectaRaw)));
  const boxTop3Odds = round2(Math.max(5.0, Math.min(18, exactTrifectaOdds / 7.5)));
  const exactaTop2Odds = round2(Math.max(4.0, Math.min(14, exactTrifectaOdds / 9.5)));
  const exactFirstOdds = 1.5;

  return {
    exactTrifectaOdds,
    boxTop3Odds,
    exactaTop2Odds,
    exactFirstOdds,
  };
}

export interface PodiumSettlementResult {
  tier: 'trifecta' | 'box' | 'exacta' | 'first_only' | 'none';
  label: string;
  multiplier: number;
  grossPayout: number;
}

export function evaluatePodiumOutcome(
  picks: [MarbleId, MarbleId, MarbleId],
  finishingOrder: MarbleId[],
  stake: number,
  tiers: PodiumPayoutTier
): PodiumSettlementResult {
  const [p1, p2, p3] = picks;
  const actual1 = finishingOrder[0];
  const actual2 = finishingOrder[1];
  const actual3 = finishingOrder[2];

  if (actual1 === p1 && actual2 === p2 && actual3 === p3) {
    return {
      tier: 'trifecta',
      label: 'EXACT PODIUM TRIFECTA!',
      multiplier: tiers.exactTrifectaOdds,
      grossPayout: calculateGrossPayout(stake, tiers.exactTrifectaOdds),
    };
  }

  const top3Set = new Set([actual1, actual2, actual3].filter(Boolean));
  if (top3Set.size === 3 && top3Set.has(p1) && top3Set.has(p2) && top3Set.has(p3)) {
    return {
      tier: 'box',
      label: 'ANY-ORDER TOP 3 BOX!',
      multiplier: tiers.boxTop3Odds,
      grossPayout: calculateGrossPayout(stake, tiers.boxTop3Odds),
    };
  }

  if (actual1 === p1 && actual2 === p2) {
    return {
      tier: 'exacta',
      label: 'EXACT 1ST & 2ND EXACTA!',
      multiplier: tiers.exactaTop2Odds,
      grossPayout: calculateGrossPayout(stake, tiers.exactaTop2Odds),
    };
  }

  if (actual1 === p1) {
    return {
      tier: 'first_only',
      label: 'EXACT WINNER BONUS!',
      multiplier: tiers.exactFirstOdds,
      grossPayout: calculateGrossPayout(stake, tiers.exactFirstOdds),
    };
  }

  return {
    tier: 'none',
    label: 'NO PODIUM MATCH',
    multiplier: 0,
    grossPayout: 0,
  };
}

export function calculateGrossPayout(stake: number, decimalOdds: number): number {
  if (!Number.isFinite(stake) || stake <= 0 || !Number.isFinite(decimalOdds) || decimalOdds <= 0) {
    return 0;
  }
  return Math.round(stake * decimalOdds);
}

export interface BetValidationResult {
  valid: boolean;
  error?: string;
}

export function validateMarbleBet(
  stake: number,
  balance: number,
  options?: { isSpectator?: boolean; podiumPicks?: MarbleId[] }
): BetValidationResult {
  if (options?.isSpectator) {
    return { valid: true };
  }
  if (!Number.isFinite(stake) || !Number.isInteger(stake)) {
    return { valid: false, error: 'Enter a valid whole-coin wager amount.' };
  }
  if (stake < PHYSICS_CONFIG.MIN_BET) {
    return { valid: false, error: `Minimum bet is ${PHYSICS_CONFIG.MIN_BET.toLocaleString()} coins.` };
  }
  if (stake > PHYSICS_CONFIG.MAX_BET) {
    return { valid: false, error: `Maximum bet is ${PHYSICS_CONFIG.MAX_BET.toLocaleString()} coins.` };
  }
  if (stake > balance) {
    return { valid: false, error: 'Insufficient balance for this wager.' };
  }
  if (options?.podiumPicks) {
    if (options.podiumPicks.length !== 3) {
      return { valid: false, error: 'Select distinct marbles for 1st, 2nd, and 3rd place.' };
    }
    const unique = new Set(options.podiumPicks);
    if (unique.size !== 3) {
      return { valid: false, error: 'Podium picks cannot contain duplicate marbles.' };
    }
  }
  return { valid: true };
}

// ==========================================
// HISTORY & STATISTICS PERSISTENCE
// ==========================================

const HISTORY_STORAGE_KEY = 'royal_ace_marble_grand_prix_history_v1';
const MAX_HISTORY_RECORDS = 50;

export function loadMarbleHistory(): MarbleRaceRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMarbleRace(record: MarbleRaceRecord): MarbleRaceRecord[] {
  const existing = loadMarbleHistory();
  const next = [record, ...existing].slice(0, MAX_HISTORY_RECORDS);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors safely
  }
  return next;
}

export function calculateMarbleStats(history: MarbleRaceRecord[]): MarbleGrandPrixStats {
  let totalRaces = 0;
  let totalWins = 0;
  let totalWagered = 0;
  let totalGrossReturned = 0;
  let biggestWin = 0;
  let photoFinishCount = 0;

  const marbleCounts: Partial<Record<MarbleId, number>> = {};
  const trackCounts: Partial<Record<MarbleTrackId, number>> = {};

  for (const rec of history) {
    totalRaces += 1;
    if (rec.photoFinishGapMs !== null) photoFinishCount += 1;
    trackCounts[rec.trackId] = (trackCounts[rec.trackId] ?? 0) + 1;

    if (rec.selectedMarble) {
      marbleCounts[rec.selectedMarble] = (marbleCounts[rec.selectedMarble] ?? 0) + 1;
    }

    if (rec.settlementStatus === 'won') {
      totalWins += 1;
      totalWagered += rec.betAmount;
      totalGrossReturned += rec.grossPayout;
      if (rec.grossPayout > biggestWin) biggestWin = rec.grossPayout;
    } else if (rec.settlementStatus === 'lost') {
      totalWagered += rec.betAmount;
    }
    // Voided refunds and spectator runs do not count as lost or wagered net spend
  }

  let favoriteMarble: MarbleId | null = null;
  let maxM = 0;
  for (const [mId, cnt] of Object.entries(marbleCounts) as Array<[MarbleId, number]>) {
    if (cnt > maxM) {
      maxM = cnt;
      favoriteMarble = mId;
    }
  }

  let favoriteTrack: MarbleTrackId | null = null;
  let maxT = 0;
  for (const [tId, cnt] of Object.entries(trackCounts) as Array<[MarbleTrackId, number]>) {
    if (cnt > maxT) {
      maxT = cnt;
      favoriteTrack = tId;
    }
  }

  const settledBets = history.filter(
    (r) => r.settlementStatus === 'won' || r.settlementStatus === 'lost'
  ).length;

  return {
    totalRaces,
    totalWins,
    winRate: settledBets > 0 ? round2((totalWins / settledBets) * 100) : 0,
    totalWagered,
    totalGrossReturned,
    netProfit: totalGrossReturned - totalWagered,
    biggestWin,
    favoriteMarble,
    favoriteTrack,
    photoFinishCount,
  };
}
