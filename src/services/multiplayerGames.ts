import { Card, Rank } from '../types';

export type MultiplayerGameType =
  | 'blackjack'
  | 'poker'
  | 'teen_patti'
  | 'roulette'
  | 'dice'
  | 'hilo'
  | 'horse_racing';

export interface MultiplayerGameConfig {
  id: MultiplayerGameType;
  name: string;
  shortName: string;
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  defaultMaxPlayers: number;
  defaultMinBet: number;
  defaultBetTimerSec: number;
  defaultTotalRounds: number;
  supportsTimer: boolean;
  supportsMultiRound: boolean;
  badge: string;
  rulesSummary: string[];
}

export const MULTIPLAYER_GAME_CATALOG: MultiplayerGameConfig[] = [
  {
    id: 'blackjack',
    name: 'Blackjack 21',
    shortName: 'Blackjack',
    tagline: 'Shared dealer table · Hit, Stand, Double & Split',
    minPlayers: 2,
    maxPlayers: 5,
    defaultMaxPlayers: 5,
    defaultMinBet: 50,
    defaultBetTimerSec: 20,
    defaultTotalRounds: 1,
    supportsTimer: false,
    supportsMultiRound: false,
    badge: '2–5 Players',
    rulesSummary: [
      '2–5 seated players compete against one shared Royal House Dealer.',
      'Choose Hit, Stand, Double Down, or Split on matching pairs.',
      'Dealer stands on 17+; Natural Blackjack pays 3:2.',
    ],
  },
  {
    id: 'poker',
    name: "Texas Hold'em Poker",
    shortName: "Hold'em",
    tagline: 'Blinds, private hole cards, All-In & side pots',
    minPlayers: 2,
    maxPlayers: 6,
    defaultMaxPlayers: 6,
    defaultMinBet: 50,
    defaultBetTimerSec: 25,
    defaultTotalRounds: 1,
    supportsTimer: false,
    supportsMultiRound: false,
    badge: '2–6 Players',
    rulesSummary: [
      'Rotating Dealer button with automatic Small Blind & Big Blind.',
      'Two private hole cards per player hidden from opponents until Showdown.',
      'Pre-Flop, Flop, Turn, River betting with Fold, Check, Call, Raise & All-In side pots.',
    ],
  },
  {
    id: 'teen_patti',
    name: 'Teen Patti Royal',
    shortName: 'Teen Patti',
    tagline: '3 private cards · Blind, Seen, Chaal & Sideshow',
    minPlayers: 2,
    maxPlayers: 6,
    defaultMaxPlayers: 6,
    defaultMinBet: 50,
    defaultBetTimerSec: 25,
    defaultTotalRounds: 1,
    supportsTimer: false,
    supportsMultiRound: false,
    badge: '2–6 Players',
    rulesSummary: [
      'Boot collected into pot; each player receives 3 private cards.',
      'Play Blind (1x stake) or Seen (2x Chaal), Raise, Fold, Sideshow, or Show.',
      'Hand order: Trail > Pure Sequence > Sequence > Color > Pair > High Card.',
    ],
  },
  {
    id: 'roulette',
    name: 'European Roulette',
    shortName: 'Roulette',
    tagline: 'Single-zero 0–36 wheel · Inside & Outside bets',
    minPlayers: 2,
    maxPlayers: 8,
    defaultMaxPlayers: 8,
    defaultMinBet: 25,
    defaultBetTimerSec: 25,
    defaultTotalRounds: 1,
    supportsTimer: true,
    supportsMultiRound: false,
    badge: '2–8 Players',
    rulesSummary: [
      'Authentic European single-zero (0–36) wheel shared by all players.',
      'Supports Straight (35:1), Split (17:1), Street (11:1), Corner (8:1), Six-Line (5:1), Dozens, Columns & Even-money bets.',
      'Bets lock at countdown end; one authoritative winning number spins for everyone.',
    ],
  },
  {
    id: 'dice',
    name: 'Dice Arena',
    shortName: 'Dice Arena',
    tagline: 'Timed 2d6 prediction battles & match leaderboard',
    minPlayers: 2,
    maxPlayers: 6,
    defaultMaxPlayers: 6,
    defaultMinBet: 25,
    defaultBetTimerSec: 15,
    defaultTotalRounds: 5,
    supportsTimer: true,
    supportsMultiRound: true,
    badge: '2–6 Players',
    rulesSummary: [
      'Predict Exact Total, Low (2–6), High (8–12), Doubles, Odd, or Even before time expires.',
      'Predictions lock before the shared two-dice roll reveals to all players.',
      'Earn points & virtual coin payouts across multi-round competitive matches.',
    ],
  },
  {
    id: 'hilo',
    name: 'Royal Hi-Lo',
    shortName: 'Royal Hi-Lo',
    tagline: 'Shared deck sequence · Ace High · Streak bonuses',
    minPlayers: 2,
    maxPlayers: 6,
    defaultMaxPlayers: 6,
    defaultMinBet: 25,
    defaultBetTimerSec: 15,
    defaultTotalRounds: 7,
    supportsTimer: true,
    supportsMultiRound: true,
    badge: '2–6 Players',
    rulesSummary: [
      'All players view the same face-up card and lock Higher, Lower, or Equal (Ace = High).',
      'One shared next card flips for everyone simultaneously.',
      'Build consecutive streaks for bonus points and climb the final leaderboard.',
    ],
  },
  {
    id: 'horse_racing',
    name: 'Royal Horse Racing',
    shortName: 'Horse Racing',
    tagline: '6 Royal Thoroughbreds · Synchronized photo finish',
    minPlayers: 2,
    maxPlayers: 8,
    defaultMaxPlayers: 8,
    defaultMinBet: 50,
    defaultBetTimerSec: 20,
    defaultTotalRounds: 1,
    supportsTimer: true,
    supportsMultiRound: false,
    badge: '2–8 Players',
    rulesSummary: [
      'Select from 6 distinct Royal Thoroughbreds with transparent win odds.',
      'Race progress keyframes and finishing order are generated centrally and synced live.',
      'Every device watches the exact same galloping race and photo-finish podium.',
    ],
  },
];

export function getGameConfig(gameId: MultiplayerGameType): MultiplayerGameConfig {
  return (
    MULTIPLAYER_GAME_CATALOG.find(g => g.id === gameId) || MULTIPLAYER_GAME_CATALOG[0]
  );
}

export function isValidMultiplayerGameType(value: unknown): value is MultiplayerGameType {
  return (
    typeof value === 'string' &&
    MULTIPLAYER_GAME_CATALOG.some(g => g.id === value)
  );
}

// ============================================================================
// BLACKJACK HELPERS
// ============================================================================
export function getBlackjackCardSplitGroup(card: Card): number {
  if (card.rank === 'A') return 11;
  if (['10', 'J', 'Q', 'K'].includes(card.rank)) return 10;
  return parseInt(card.rank, 10) || 0;
}

export function canSplitBlackjackHand(cards: Card[]): boolean {
  if (cards.length !== 2) return false;
  return getBlackjackCardSplitGroup(cards[0]) === getBlackjackCardSplitGroup(cards[1]);
}

// ============================================================================
// POKER SIDE-POT CALCULATOR
// ============================================================================
export interface PokerSidePot {
  amount: number;
  eligibleUids: string[];
}

export function computePokerSidePots(
  entries: Array<{ uid: string; bet: number; folded: boolean }>
): PokerSidePot[] {
  const positiveBets = Array.from(
    new Set(entries.filter(e => e.bet > 0).map(e => e.bet))
  ).sort((a, b) => a - b);

  const pots: PokerSidePot[] = [];
  let prevLevel = 0;

  for (const level of positiveBets) {
    const slice = level - prevLevel;
    if (slice <= 0) continue;
    let amount = 0;
    const eligibleUids: string[] = [];
    for (const e of entries) {
      if (e.bet >= level) {
        amount += slice;
        if (!e.folded) eligibleUids.push(e.uid);
      } else if (e.bet > prevLevel) {
        amount += e.bet - prevLevel;
      }
    }
    if (amount > 0) {
      // Merge consecutive side pots with identical eligible players
      const last = pots[pots.length - 1];
      if (
        last &&
        last.eligibleUids.length === eligibleUids.length &&
        last.eligibleUids.every((u, i) => u === eligibleUids[i])
      ) {
        last.amount += amount;
      } else {
        pots.push({ amount, eligibleUids });
      }
    }
    prevLevel = level;
  }

  return pots;
}

// ============================================================================
// EUROPEAN ROULETTE (0–36 Single-Zero Standard Wheel + Inside/Outside Bets)
// ============================================================================
export const EUROPEAN_WHEEL_ORDER: number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5,
  24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const ROULETTE_RED_NUMBERS = new Set<number>([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function getRouletteColor(num: number): 'green' | 'red' | 'black' {
  if (num === 0) return 'green';
  return ROULETTE_RED_NUMBERS.has(num) ? 'red' : 'black';
}

export type MpRouletteBetKind =
  | 'straight'
  | 'split'
  | 'street'
  | 'corner'
  | 'sixline'
  | 'red'
  | 'black'
  | 'odd'
  | 'even'
  | 'low'
  | 'high'
  | 'dozen1'
  | 'dozen2'
  | 'dozen3'
  | 'col1'
  | 'col2'
  | 'col3';

export interface MpRouletteBet {
  id: string;
  kind: MpRouletteBetKind;
  numbers: number[]; // Covered numbers (1..6 for inside bets; empty for outside bets)
  label: string;
  amount: number;
}

export function getRoulettePayoutMultiplier(kind: MpRouletteBetKind): number {
  switch (kind) {
    case 'straight':
      return 36; // 35:1 + stake
    case 'split':
      return 18; // 17:1 + stake
    case 'street':
      return 12; // 11:1 + stake
    case 'corner':
      return 9; // 8:1 + stake
    case 'sixline':
      return 6; // 5:1 + stake
    case 'dozen1':
    case 'dozen2':
    case 'dozen3':
    case 'col1':
    case 'col2':
    case 'col3':
      return 3; // 2:1 + stake
    case 'red':
    case 'black':
    case 'odd':
    case 'even':
    case 'low':
    case 'high':
      return 2; // 1:1 + stake
  }
}

export function isValidRouletteBet(bet: MpRouletteBet): boolean {
  if (!bet || !Number.isInteger(bet.amount) || bet.amount < 10 || bet.amount > 100000) {
    return false;
  }
  const nums = Array.isArray(bet.numbers)
    ? Array.from(new Set(bet.numbers.filter(n => Number.isInteger(n) && n >= 0 && n <= 36))).sort(
        (a, b) => a - b
      )
    : [];

  switch (bet.kind) {
    case 'straight':
      return nums.length === 1;
    case 'split': {
      if (nums.length !== 2) return false;
      const [a, b] = nums;
      if (a === 0) return b >= 1 && b <= 3;
      // Horizontally adjacent (+3) or vertically adjacent in same row (+1 and a%3 !== 0)
      return b - a === 3 || (b - a === 1 && a % 3 !== 0);
    }
    case 'street': {
      if (nums.length !== 3) return false;
      const [a, b, c] = nums;
      return a >= 1 && a % 3 === 1 && b === a + 1 && c === a + 2;
    }
    case 'corner': {
      if (nums.length !== 4) return false;
      const [a, b, c, d] = nums;
      return a >= 1 && a % 3 !== 0 && b === a + 1 && c === a + 3 && d === a + 4;
    }
    case 'sixline': {
      if (nums.length !== 6) return false;
      const start = nums[0];
      return (
        start >= 1 &&
        start <= 31 &&
        start % 3 === 1 &&
        nums.every((val, idx) => val === start + idx)
      );
    }
    case 'red':
    case 'black':
    case 'odd':
    case 'even':
    case 'low':
    case 'high':
    case 'dozen1':
    case 'dozen2':
    case 'dozen3':
    case 'col1':
    case 'col2':
    case 'col3':
      return true;
    default:
      return false;
  }
}

export function evaluateRouletteBet(bet: MpRouletteBet, winningNumber: number): number {
  if (!isValidRouletteBet(bet)) return 0;
  let won = false;

  switch (bet.kind) {
    case 'straight':
    case 'split':
    case 'street':
    case 'corner':
    case 'sixline':
      won = bet.numbers.includes(winningNumber);
      break;
    case 'red':
      won = winningNumber > 0 && ROULETTE_RED_NUMBERS.has(winningNumber);
      break;
    case 'black':
      won = winningNumber > 0 && !ROULETTE_RED_NUMBERS.has(winningNumber);
      break;
    case 'odd':
      won = winningNumber > 0 && winningNumber % 2 === 1;
      break;
    case 'even':
      won = winningNumber > 0 && winningNumber % 2 === 0;
      break;
    case 'low':
      won = winningNumber >= 1 && winningNumber <= 18;
      break;
    case 'high':
      won = winningNumber >= 19 && winningNumber <= 36;
      break;
    case 'dozen1':
      won = winningNumber >= 1 && winningNumber <= 12;
      break;
    case 'dozen2':
      won = winningNumber >= 13 && winningNumber <= 24;
      break;
    case 'dozen3':
      won = winningNumber >= 25 && winningNumber <= 36;
      break;
    case 'col1':
      won = winningNumber > 0 && winningNumber % 3 === 1;
      break;
    case 'col2':
      won = winningNumber > 0 && winningNumber % 3 === 2;
      break;
    case 'col3':
      won = winningNumber > 0 && winningNumber % 3 === 0;
      break;
  }

  return won ? bet.amount * getRoulettePayoutMultiplier(bet.kind) : 0;
}

// ============================================================================
// DICE ARENA (Timed 2d6 Prediction Battle)
// ============================================================================
export type MpDicePredictionType = 'exact' | 'low' | 'high' | 'doubles' | 'odd' | 'even';

export interface MpDiceEvalResult {
  isCorrect: boolean;
  points: number;
  multiplier: number;
  label: string;
}

export function getDiceExactMeta(total: number): { points: number; multiplier: number } {
  switch (total) {
    case 2:
    case 12:
      return { points: 120, multiplier: 12 };
    case 3:
    case 11:
      return { points: 90, multiplier: 8 };
    case 4:
    case 10:
      return { points: 70, multiplier: 6 };
    case 5:
    case 9:
      return { points: 55, multiplier: 4.5 };
    case 6:
    case 8:
      return { points: 45, multiplier: 3.5 };
    default: // 7
      return { points: 40, multiplier: 3 };
  }
}

export function evaluateDiceArenaPick(
  prediction: MpDicePredictionType,
  exactTotal: number | undefined,
  die1: number,
  die2: number
): MpDiceEvalResult {
  const total = die1 + die2;
  const isDouble = die1 === die2;

  switch (prediction) {
    case 'exact': {
      const target = Math.max(2, Math.min(12, Math.round(exactTotal ?? 7)));
      const meta = getDiceExactMeta(target);
      return {
        isCorrect: total === target,
        points: total === target ? meta.points : 0,
        multiplier: meta.multiplier,
        label: `Exact ${target}`,
      };
    }
    case 'low':
      return {
        isCorrect: total >= 2 && total <= 6,
        points: total >= 2 && total <= 6 ? 30 : 0,
        multiplier: 2.2,
        label: 'Low (2–6)',
      };
    case 'high':
      return {
        isCorrect: total >= 8 && total <= 12,
        points: total >= 8 && total <= 12 ? 30 : 0,
        multiplier: 2.2,
        label: 'High (8–12)',
      };
    case 'doubles':
      return {
        isCorrect: isDouble,
        points: isDouble ? 65 : 0,
        multiplier: 5,
        label: 'Doubles',
      };
    case 'odd':
      return {
        isCorrect: total % 2 === 1,
        points: total % 2 === 1 ? 25 : 0,
        multiplier: 1.9,
        label: 'Odd Total',
      };
    case 'even':
      return {
        isCorrect: total % 2 === 0,
        points: total % 2 === 0 ? 25 : 0,
        multiplier: 1.9,
        label: 'Even Total',
      };
  }
}

// ============================================================================
// ROYAL HI-LO (Ace = High = 14)
// ============================================================================
export type MpHiLoPrediction = 'higher' | 'lower' | 'equal';

const HILO_RANK_VALUES: Record<Rank, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

export function getHiLoCardRankValue(card: Card): number {
  return HILO_RANK_VALUES[card.rank] ?? 2;
}

export function evaluateHiLoPick(
  prevCard: Card,
  nextCard: Card,
  pick: MpHiLoPrediction,
  prevStreak: number
): {
  isCorrect: boolean;
  nextStreak: number;
  points: number;
  multiplier: number;
  outcomeText: string;
} {
  const prevVal = getHiLoCardRankValue(prevCard);
  const nextVal = getHiLoCardRankValue(nextCard);
  const actual: MpHiLoPrediction =
    nextVal > prevVal ? 'higher' : nextVal < prevVal ? 'lower' : 'equal';

  const isCorrect = pick === actual;
  if (!isCorrect) {
    return {
      isCorrect: false,
      nextStreak: 0,
      points: 0,
      multiplier: 0,
      outcomeText: `Missed (${pick.toUpperCase()} vs ${nextCard.rank})`,
    };
  }

  const nextStreak = prevStreak + 1;
  const basePoints = pick === 'equal' ? 80 : 25;
  const streakBonus = Math.min(40, (nextStreak - 1) * 5);
  const multiplier = pick === 'equal' ? 8 : 1.9;
  return {
    isCorrect: true,
    nextStreak,
    points: basePoints + streakBonus,
    multiplier,
    outcomeText:
      pick === 'equal'
        ? `Exact Equal Hit! (+${basePoints + streakBonus} pts)`
        : `Correct ${pick.toUpperCase()} · ${nextStreak}x Streak (+${basePoints + streakBonus} pts)`,
  };
}

// ============================================================================
// ROYAL HORSE RACING (6 Distinct Thoroughbreds + Authoritative Keyframes)
// ============================================================================
export interface MpHorseRunner {
  number: 1 | 2 | 3 | 4 | 5 | 6;
  name: string;
  jockey: string;
  silkPrimary: string;
  silkSecondary: string;
  coatColor: string;
  rating: number;
  weight: number;
  winMultiplier: number;
}

export const ROYAL_MP_HORSES: MpHorseRunner[] = [
  {
    number: 1,
    name: 'Golden Sovereign',
    jockey: 'V. Laurent',
    silkPrimary: '#f59e0b',
    silkSecondary: '#fef08a',
    coatColor: '#78350f',
    rating: 95,
    weight: 28,
    winMultiplier: 2.5,
  },
  {
    number: 2,
    name: 'Crimson Comet',
    jockey: 'R. Delgado',
    silkPrimary: '#dc2626',
    silkSecondary: '#fca5a5',
    coatColor: '#451a03',
    rating: 90,
    weight: 22,
    winMultiplier: 3.2,
  },
  {
    number: 3,
    name: 'Emerald Thunder',
    jockey: 'K. Vance',
    silkPrimary: '#10b981',
    silkSecondary: '#a7f3d0',
    coatColor: '#292524',
    rating: 86,
    weight: 18,
    winMultiplier: 4.0,
  },
  {
    number: 4,
    name: 'Sapphire Crown',
    jockey: 'A. Sterling',
    silkPrimary: '#3b82f6',
    silkSecondary: '#bfdbfe',
    coatColor: '#57534e',
    rating: 82,
    weight: 14,
    winMultiplier: 5.2,
  },
  {
    number: 5,
    name: 'Velvet Phantom',
    jockey: 'M. Beaumont',
    silkPrimary: '#a855f7',
    silkSecondary: '#e9d5ff',
    coatColor: '#1c1917',
    rating: 78,
    weight: 10,
    winMultiplier: 6.8,
  },
  {
    number: 6,
    name: 'Midnight Blaze',
    jockey: 'L. Cortez',
    silkPrimary: '#f97316',
    silkSecondary: '#fed7aa',
    coatColor: '#3f2305',
    rating: 74,
    weight: 8,
    winMultiplier: 9.0,
  },
];

export interface AuthoritativeRaceData {
  finishOrder: number[]; // Array of 6 horse numbers from 1st to 6th
  keyframes: Record<string, number[]>; // horseNum -> 11 progress values [0..100] at 0%, 10%, ..., 100%
  raceDurationMs: number;
}

/**
 * Generates ONE authoritative race outcome + deterministic progress keyframes
 * so every connected mobile, tablet, and desktop client animates the exact
 * same lead changes and exact same photo-finish order.
 */
export function generateAuthoritativeHorseRace(): AuthoritativeRaceData {
  const pool = [...ROYAL_MP_HORSES];
  const finishOrder: number[] = [];

  while (pool.length > 0) {
    const totalWeight = pool.reduce((sum, h) => sum + h.weight, 0);
    let pick = Math.random() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      pick -= pool[i].weight;
      if (pick <= 0) {
        chosenIdx = i;
        break;
      }
    }
    finishOrder.push(pool[chosenIdx].number);
    pool.splice(chosenIdx, 1);
  }

  // Final track percentages for 1st..6th at t=1.0 (winner reaches 100%, others slightly behind for exciting finish)
  const finalPosByRank = [100, 97.6, 95.3, 92.8, 90.1, 87.2];
  const keyframes: Record<string, number[]> = {};

  finishOrder.forEach((horseNum, rankIdx) => {
    const endPos = finalPosByRank[rankIdx] ?? 86;
    const frames: number[] = [0];
    // Give each horse a subtle mid-race surge profile so races have realistic lead swaps
    const surgePhase = Math.random() * Math.PI * 2;
    const surgeAmp = 2.6 + Math.random() * 2.4;

    for (let step = 1; step <= 9; step++) {
      const t = step / 10;
      const base = endPos * t;
      const wave = Math.sin(t * Math.PI * 2 + surgePhase) * surgeAmp * Math.sin(t * Math.PI);
      const jitter = (Math.random() - 0.5) * 2.2;
      const prev = frames[step - 1];
      const next = Math.max(prev + 3.5, Math.min(endPos - (10 - step) * 2.5, base + wave + jitter));
      frames.push(Math.round(next * 10) / 10);
    }
    frames.push(endPos);
    keyframes[String(horseNum)] = frames;
  });

  return {
    finishOrder,
    keyframes,
    raceDurationMs: 8500,
  };
}

export function interpolateRaceProgress(frames: number[], normalizedTime: number): number {
  if (!frames || frames.length < 2) return 0;
  const clamped = Math.max(0, Math.min(1, normalizedTime));
  const maxIdx = frames.length - 1;
  const exact = clamped * maxIdx;
  const lo = Math.floor(exact);
  const hi = Math.min(maxIdx, lo + 1);
  const frac = exact - lo;
  // Smoothstep easing between checkpoints
  const smooth = frac * frac * (3 - 2 * frac);
  return frames[lo] + (frames[hi] - frames[lo]) * smooth;
}
