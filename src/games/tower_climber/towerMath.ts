export const TOWER_TOTAL_FLOORS = 10;
export const TOWER_TILES_PER_FLOOR = 3;
export const TOWER_SAFE_TILES_PER_FLOOR = 2;
export const TOWER_TARGET_RTP = 0.95;
export const TOWER_MIN_BET = 10;
export const TOWER_MAX_BET = 5000;

export const TOWER_QUICK_BETS = [10, 25, 50, 100, 250, 500] as const;

export const TOWER_FLOOR_NAMES: readonly string[] = [
  'Courtyard Gate',
  'Gilded Cloister',
  'Amber Gallery',
  'Emerald Alcove',
  'Sapphire Hall',
  'Velvet Rotunda',
  'Obsidian Vault',
  'Astral Spire',
  'Sovereign Belfry',
  'Royal Crown Summit',
];

/** Exact probability of surviving k consecutive floors: (2/3)^k */
export function getTowerSurvivalProbability(floor: number): number {
  if (floor <= 0) return 1;
  return Math.pow(TOWER_SAFE_TILES_PER_FLOOR / TOWER_TILES_PER_FLOOR, floor);
}

/** Exact full-precision gross multiplier: M(k) = 0.95 / (2/3)^k = (95 * 3^k) / (100 * 2^k) */
export function getTowerMultiplier(floor: number): number {
  if (floor <= 0) return 0;
  return (95 * Math.pow(3, floor)) / (100 * Math.pow(2, floor));
}

export const TOWER_MULTIPLIER_LADDER: readonly number[] = Array.from(
  { length: TOWER_TOTAL_FLOORS },
  (_, idx) => getTowerMultiplier(idx + 1)
);

export function formatTowerMultiplier(multiplier: number): string {
  if (multiplier <= 0) return '0.00×';
  if (multiplier < 10) return `${multiplier.toFixed(2)}×`;
  return `${multiplier.toFixed(2)}×`;
}

export function calculateTowerGrossPayout(bet: number, floorsCleared: number): number {
  if (floorsCleared <= 0 || bet <= 0) return 0;
  return Math.round(bet * getTowerMultiplier(floorsCleared));
}

export function calculateTowerNetProfit(bet: number, grossPayout: number): number {
  return grossPayout - bet;
}
