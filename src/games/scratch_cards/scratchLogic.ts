import {
  ScratchCardRoundResult,
  ScratchCardStats,
  ScratchPanelCell,
  ScratchTicketId,
} from '../../types';
import {
  calculateScratchGrossPayout,
  SCRATCH_TICKETS,
  ScratchPrizeTier,
  TOTAL_SCRATCH_WEIGHT,
} from './scratchMath';

const SCRATCH_HISTORY_KEY = 'royal_ace_scratch_cards_history_v1';
const MAX_SCRATCH_HISTORY = 50;

export interface ScratchTicketInstance {
  roundId: string;
  ticketId: ScratchTicketId;
  ticketName: string;
  price: number;
  panels: ScratchPanelCell[];
  winningTier: ScratchPrizeTier | null;
  outcomeLabel: string;
  winningCombination: string;
  multiplier: number;
  grossPayout: number;
  netProfit: number;
  isWin: boolean;
  isJackpot: boolean;
}

/** Cryptographically unbiased uniform integer in [0, maxExclusive - 1]. */
export function cryptoScratchUniformInt(maxExclusive: number): number {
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

export function generateScratchRoundId(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return `scr_${Date.now().toString(36)}_${bytes[0].toString(36)}${bytes[1].toString(36).slice(0, 3)}`;
}

function cryptoShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = cryptoScratchUniformInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Generates a complete, cryptographically fair 3x3 scratch card instance.
 * Outcome is locked before display; decoys are strictly constrained so no
 * accidental 3-of-a-kind or bonus combination can ever occur.
 */
export function generateScratchTicketInstance(ticketId: ScratchTicketId): ScratchTicketInstance {
  const cfg = SCRATCH_TICKETS[ticketId];
  const roll = cryptoScratchUniformInt(TOTAL_SCRATCH_WEIGHT);

  let cumulative = 0;
  let winningTier: ScratchPrizeTier | null = null;
  for (const tier of cfg.prizeTiers) {
    cumulative += tier.weight;
    if (roll < cumulative) {
      winningTier = tier;
      break;
    }
  }

  const rawCells: Array<{
    symbolId: string;
    isWinningCell: boolean;
    isBonusMultiplier?: boolean;
  }> = [];

  const forbiddenDecoyIds = new Set<string>();

  if (winningTier) {
    for (const req of winningTier.requiredCells) {
      forbiddenDecoyIds.add(req.symbolId);
      for (let i = 0; i < req.count; i++) {
        rawCells.push({
          symbolId: req.symbolId,
          isWinningCell: true,
          isBonusMultiplier: req.isBonusMultiplier,
        });
      }
    }
  }

  // Fill remaining slots up to 9 with decoys:
  // - Never pick any symbol used in the winning combination
  // - Never pick bonus multiplier / wild key (excluded from cfg.decoyPool)
  // - Max 2 occurrences per decoy symbol (and max 1 if Mystery Vault has a Master Key on board,
  //   so a 2-of-a-kind decoy can never look like a second Key Bonus match!)
  const hasMasterKeyOnBoard = rawCells.some((c) => c.symbolId === 'master_key');
  const maxPerDecoy = hasMasterKeyOnBoard ? 1 : 2;

  const eligibleDecoys = cryptoShuffle(
    cfg.decoyPool.filter((id) => !forbiddenDecoyIds.has(id))
  );
  const decoyCounts: Record<string, number> = {};
  const remainingSlots = 9 - rawCells.length;

  for (let i = 0; i < remainingSlots; i++) {
    const candidates = eligibleDecoys.filter((id) => (decoyCounts[id] ?? 0) < maxPerDecoy);
    // Prefer varied symbols while allowing authentic near-miss pairs (count 2) when maxPerDecoy === 2
    const picked = candidates[cryptoScratchUniformInt(candidates.length)];
    decoyCounts[picked] = (decoyCounts[picked] ?? 0) + 1;
    rawCells.push({
      symbolId: picked,
      isWinningCell: false,
      isBonusMultiplier: false,
    });
  }

  const shuffled = cryptoShuffle(rawCells);
  const panels: ScratchPanelCell[] = shuffled.map((cell, index) => {
    const sym = cfg.symbols[cell.symbolId];
    return {
      index,
      symbolId: sym.id,
      label: sym.label,
      sublabel: sym.sublabel,
      accentColor: sym.accentColor,
      isWinningCell: cell.isWinningCell,
      isBonusMultiplier: Boolean(cell.isBonusMultiplier || sym.isBonusMultiplier),
    };
  });

  const multiplier = winningTier ? winningTier.multiplier : 0;
  const grossPayout = calculateScratchGrossPayout(cfg.price, multiplier);
  const netProfit = grossPayout - cfg.price;

  return {
    roundId: generateScratchRoundId(),
    ticketId,
    ticketName: cfg.name,
    price: cfg.price,
    panels,
    winningTier,
    outcomeLabel: winningTier ? winningTier.label : 'No Match',
    winningCombination: winningTier ? winningTier.combinationText : 'No 3-of-a-kind match',
    multiplier,
    grossPayout,
    netProfit,
    isWin: grossPayout > 0,
    isJackpot: Boolean(winningTier?.isJackpot),
  };
}

/** Independent board verifier used in tests to ensure decoy cells never create accidental wins. */
export function verifyScratchBoardIntegrity(instance: ScratchTicketInstance): {
  valid: boolean;
  reason?: string;
} {
  if (instance.panels.length !== 9) {
    return { valid: false, reason: `Expected 9 panels, got ${instance.panels.length}` };
  }

  const counts: Record<string, number> = {};
  for (const p of instance.panels) {
    counts[p.symbolId] = (counts[p.symbolId] ?? 0) + 1;
  }

  const requiredMap: Record<string, number> = {};
  if (instance.winningTier) {
    for (const req of instance.winningTier.requiredCells) {
      requiredMap[req.symbolId] = req.count;
    }
  }

  for (const [symId, count] of Object.entries(counts)) {
    if (requiredMap[symId] !== undefined) {
      if (count !== requiredMap[symId]) {
        return { valid: false, reason: `Winning symbol ${symId} count ${count} != expected ${requiredMap[symId]}` };
      }
    } else {
      if (count >= 3) {
        return { valid: false, reason: `Accidental decoy 3-of-a-kind for ${symId}` };
      }
      if (symId === 'prism_2x' || symId === 'master_key') {
        return { valid: false, reason: `Unexpected bonus symbol ${symId} in decoys` };
      }
      if (instance.ticketId === 'mystery_vault' && counts['master_key'] && count >= 2) {
        return { valid: false, reason: `Accidental 2-of-a-kind decoy ${symId} alongside master_key` };
      }
    }
  }

  return { valid: true };
}

export function loadScratchHistory(): ScratchCardRoundResult[] {
  try {
    const raw = localStorage.getItem(SCRATCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_SCRATCH_HISTORY) : [];
  } catch {
    return [];
  }
}

export function saveScratchRound(round: ScratchCardRoundResult): ScratchCardRoundResult[] {
  const existing = loadScratchHistory();
  const updated = [round, ...existing].slice(0, MAX_SCRATCH_HISTORY);
  try {
    localStorage.setItem(SCRATCH_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function calculateScratchStats(history: ScratchCardRoundResult[]): ScratchCardStats {
  const ticketsPlayed = history.length;
  let totalSpent = 0;
  let totalGrossWon = 0;
  let wins = 0;
  let jackpots = 0;
  let biggestWin = 0;

  for (const r of history) {
    totalSpent += r.price;
    totalGrossWon += r.grossPayout;
    if (r.isWin) wins += 1;
    if (r.isJackpot) jackpots += 1;
    if (r.grossPayout > biggestWin) biggestWin = r.grossPayout;
  }

  return {
    ticketsPlayed,
    totalSpent,
    totalGrossWon,
    totalNetProfit: totalGrossWon - totalSpent,
    wins,
    jackpots,
    biggestWin,
    winRate: ticketsPlayed > 0 ? (wins / ticketsPlayed) * 100 : 0,
  };
}
