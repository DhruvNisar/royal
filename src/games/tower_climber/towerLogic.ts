import {
  TowerClimberRoundResult,
  TowerClimberStats,
  TowerFloorPlan,
  TowerTileOutcome,
} from '../../types';
import {
  getTowerMultiplier,
  TOWER_MAX_BET,
  TOWER_MIN_BET,
  TOWER_TILES_PER_FLOOR,
  TOWER_TOTAL_FLOORS,
} from './towerMath';

const TOWER_HISTORY_KEY = 'royal_ace_tower_climber_history_v1';
const MAX_TOWER_HISTORY = 50;

/** Cryptographically unbiased uniform integer in [0, maxExclusive - 1]. */
export function cryptoTowerUniformInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error(`Invalid maxExclusive: ${maxExclusive}`);
  }
  const range = 0x100000000;
  const limit = range - (range % maxExclusive);
  const buf = new Uint32Array(1);
  let sample = 0;
  do {
    crypto.getRandomValues(buf);
    sample = buf[0];
  } while (sample >= limit);
  return sample % maxExclusive;
}

export function generateTowerRoundId(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return `twr_${Date.now().toString(36)}_${bytes[0].toString(36)}${bytes[1].toString(36).slice(0, 3)}`;
}

/**
 * Generates and pre-locks all 10 tower floors before the round begins.
 * Every floor has exactly 2 safe tiles and 1 uniformly placed trap tile.
 */
export function generateTowerPlan(): TowerFloorPlan[] {
  const floors: TowerFloorPlan[] = [];
  for (let level = 1; level <= TOWER_TOTAL_FLOORS; level++) {
    const trapIndex = cryptoTowerUniformInt(TOWER_TILES_PER_FLOOR) as 0 | 1 | 2;
    const tiles: [TowerTileOutcome, TowerTileOutcome, TowerTileOutcome] = [
      trapIndex === 0 ? 'trap' : 'safe',
      trapIndex === 1 ? 'trap' : 'safe',
      trapIndex === 2 ? 'trap' : 'safe',
    ];
    floors.push({
      level,
      trapIndex,
      tiles,
      multiplier: getTowerMultiplier(level),
    });
  }
  return floors;
}

export function validateTowerBet(
  bet: number,
  balance: number
): { valid: boolean; reason?: string } {
  if (!Number.isFinite(bet) || !Number.isInteger(bet)) {
    return { valid: false, reason: 'Bet must be a whole number of coins.' };
  }
  if (bet < TOWER_MIN_BET) {
    return { valid: false, reason: `Minimum bet is ${TOWER_MIN_BET.toLocaleString()} coins.` };
  }
  if (bet > TOWER_MAX_BET) {
    return { valid: false, reason: `Maximum bet is ${TOWER_MAX_BET.toLocaleString()} coins.` };
  }
  if (bet > balance) {
    return { valid: false, reason: 'Insufficient coins for this climb.' };
  }
  return { valid: true };
}

export function loadTowerHistory(): TowerClimberRoundResult[] {
  try {
    const raw = localStorage.getItem(TOWER_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_TOWER_HISTORY) : [];
  } catch {
    return [];
  }
}

export function saveTowerRound(round: TowerClimberRoundResult): TowerClimberRoundResult[] {
  const existing = loadTowerHistory();
  const updated = [round, ...existing].slice(0, MAX_TOWER_HISTORY);
  try {
    localStorage.setItem(TOWER_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore quota errors
  }
  return updated;
}

export function calculateTowerStats(history: TowerClimberRoundResult[]): TowerClimberStats {
  const roundsPlayed = history.length;
  let totalWagered = 0;
  let totalGrossWon = 0;
  let wins = 0;
  let losses = 0;
  let highestFloor = 0;
  let biggestPayout = 0;

  for (const r of history) {
    totalWagered += r.bet;
    totalGrossWon += r.grossPayout;
    if (r.outcome === 'TRAP_LOSS') {
      losses += 1;
    } else {
      wins += 1;
    }
    if (r.floorsCleared > highestFloor) highestFloor = r.floorsCleared;
    if (r.grossPayout > biggestPayout) biggestPayout = r.grossPayout;
  }

  return {
    roundsPlayed,
    totalWagered,
    totalGrossWon,
    totalNetProfit: totalGrossWon - totalWagered,
    wins,
    losses,
    winRate: roundsPlayed > 0 ? (wins / roundsPlayed) * 100 : 0,
    highestFloor,
    biggestPayout,
  };
}
