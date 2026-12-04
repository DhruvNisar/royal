import {
  AuctionAiPersonality,
  AuctionBoxTierId,
  AuctionModeId,
  AuctionParticipantBid,
  AuctionRoundResult,
  AuctionStats,
} from '../../types';
import {
  AUCTION_AI_BIDDERS,
  AUCTION_BOX_TIERS,
  AUCTION_TOTAL_WEIGHT,
  AuctionPrizeEntry,
  getBoxExpectedValue,
} from './auctionMath';

const AUCTION_HISTORY_KEY = 'royal_ace_blind_auction_history_v1';
const MAX_AUCTION_HISTORY = 50;

/** Cryptographically unbiased uniform integer in [0, maxExclusive - 1]. */
export function cryptoAuctionUniformInt(maxExclusive: number): number {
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

/** Cryptographic uniform float in [0, 1). */
export function cryptoAuctionUnitFloat(): number {
  return cryptoAuctionUniformInt(1_000_000) / 1_000_000;
}

export function generateAuctionRoundId(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return `auc_${Date.now().toString(36)}_${bytes[0].toString(36)}${bytes[1].toString(36).slice(0, 3)}`;
}

/**
 * Pre-generates and locks the mystery box hidden prize before bidding opens.
 * AI bidders NEVER receive this value.
 */
export function rollMysteryBoxPrize(tierId: AuctionBoxTierId): AuctionPrizeEntry {
  const cfg = AUCTION_BOX_TIERS[tierId];
  const roll = cryptoAuctionUniformInt(AUCTION_TOTAL_WEIGHT);
  let acc = 0;
  for (const prize of cfg.prizes) {
    acc += prize.weight;
    if (roll < acc) return prize;
  }
  return cfg.prizes[cfg.prizes.length - 1];
}

function roundToIncrement(raw: number, minBid: number, maxBid: number, increment: number): number {
  const clamped = Math.max(minBid, Math.min(maxBid, raw));
  const steps = Math.round((clamped - minBid) / increment);
  return Math.max(minBid, Math.min(maxBid, minBid + steps * increment));
}

/**
 * Generates fair sealed AI bids for Mode 1 (Secret Blind) or Mode 3 (Second-Place Risk).
 * Uses ONLY public box expected value, mode rules, and bidder personality.
 * Never receives player's bid or the box's hidden actual prize.
 */
export function generateSealedAiBids(
  tierId: AuctionBoxTierId,
  mode: 'secret_blind' | 'second_place_risk',
  baseTimestamp: number
): AuctionParticipantBid[] {
  const box = AUCTION_BOX_TIERS[tierId];
  const publicEv = getBoxExpectedValue(tierId);

  return AUCTION_AI_BIDDERS.map((ai, idx) => {
    const u = cryptoAuctionUnitFloat();
    const u2 = cryptoAuctionUnitFloat();

    // In Second-Place Risk mode, rational/conservative bidders shade down or occasionally sit out
    // while aggressive/wildcard bidders either jump high to avoid 2nd or stay low.
    let ratio = 0.7;
    if (mode === 'secret_blind') {
      switch (ai.personality) {
        case 'conservative':
          ratio = 0.45 + u * 0.35; // 45% - 80% of EV
          break;
        case 'aggressive':
          ratio = 0.85 + u * 0.55; // 85% - 140% of EV
          break;
        case 'strategic':
          ratio = 0.72 + u * 0.32; // 72% - 104% of EV
          break;
        case 'random':
          ratio = 0.3 + u * 1.15; // 30% - 145% of EV
          break;
      }
    } else {
      // second_place_risk
      switch (ai.personality) {
        case 'conservative':
          // Often stays safely low to avoid 2nd-place trap
          ratio = 0.32 + u * 0.33;
          break;
        case 'aggressive':
          // Aims decisively for 1st place
          ratio = 0.92 + u * 0.55;
          break;
        case 'strategic':
          // Bimodal: either bids low safely or pushes high to claim 1st
          ratio = u2 < 0.45 ? 0.38 + u * 0.25 : 0.85 + u * 0.35;
          break;
        case 'random':
          ratio = 0.28 + u * 1.1;
          break;
      }
    }

    const amount = roundToIncrement(
      publicEv * ratio,
      box.startingBid,
      box.maxBid,
      box.minIncrement
    );

    // Simulated natural submission arrival time (1.5s to 11.5s after auction start)
    const arrivalDelayMs = 1500 + idx * 800 + cryptoAuctionUniformInt(6500);

    return {
      participantId: ai.id,
      name: ai.name,
      isPlayer: false,
      personality: ai.personality,
      amount,
      submittedAt: baseTimestamp + arrivalDelayMs,
    };
  });
}

/**
 * Generates independent AI willingness ceilings for Penny Auction mode.
 * Strictly based on public box EV and personality — never peeks at hidden prize.
 */
export function generatePennyAiBudgets(
  tierId: AuctionBoxTierId
): Record<string, { maxPrice: number; maxBids: number; personality: AuctionAiPersonality }> {
  const box = AUCTION_BOX_TIERS[tierId];
  const publicEv = getBoxExpectedValue(tierId);
  const budgets: Record<string, { maxPrice: number; maxBids: number; personality: AuctionAiPersonality }> = {};

  for (const ai of AUCTION_AI_BIDDERS) {
    const u = cryptoAuctionUnitFloat();
    let priceRatio = 0.6;
    let maxBids = 4;

    switch (ai.personality) {
      case 'conservative':
        priceRatio = 0.4 + u * 0.28;
        maxBids = 2 + cryptoAuctionUniformInt(3);
        break;
      case 'aggressive':
        priceRatio = 0.72 + u * 0.48;
        maxBids = 5 + cryptoAuctionUniformInt(6);
        break;
      case 'strategic':
        priceRatio = 0.55 + u * 0.35;
        maxBids = 3 + cryptoAuctionUniformInt(5);
        break;
      case 'random':
        priceRatio = 0.3 + u * 0.85;
        maxBids = 2 + cryptoAuctionUniformInt(7);
        break;
    }

    budgets[ai.id] = {
      maxPrice: roundToIncrement(
        publicEv * priceRatio,
        box.startingBid,
        box.maxBid,
        box.minIncrement
      ),
      maxBids,
      personality: ai.personality,
    };
  }

  return budgets;
}

export interface SealedAuctionResolution {
  rankedBids: AuctionParticipantBid[];
  winner: AuctionParticipantBid | null;
  secondPlacePenalizedIds: string[];
  refundedIds: string[];
}

/**
 * Deterministically resolves Mode 1 (Secret Blind) and Mode 3 (Second-Place Risk).
 * Rules:
 * - Highest bid wins. Earliest `submittedAt` breaks 1st-place ties.
 * - Mode 1: Winner pays bid; every other bidder is REFUNDED.
 * - Mode 3: Winner pays bid; ALL bidders tied for the 2nd-highest position
 *   (strictly after the sole winner) receive SECOND_PENALTY (forfeited);
 *   every bidder below that 2nd-place amount is REFUNDED.
 */
export function resolveSealedBids(
  bids: AuctionParticipantBid[],
  mode: 'secret_blind' | 'second_place_risk'
): SealedAuctionResolution {
  const activeBids = bids.filter((b) => b.amount > 0);
  const noBids = bids
    .filter((b) => b.amount <= 0)
    .map((b) => ({ ...b, status: 'NO_BID' as const }));

  if (activeBids.length === 0) {
    return {
      rankedBids: noBids,
      winner: null,
      secondPlacePenalizedIds: [],
      refundedIds: [],
    };
  }

  // Sort strictly: highest amount first, then earliest submittedAt first
  const sorted = [...activeBids].sort((a, b) => {
    if (b.amount !== a.amount) return b.amount - a.amount;
    return a.submittedAt - b.submittedAt;
  });

  const winnerId = sorted[0].participantId;
  const secondPlaceAmount = sorted.length >= 2 ? sorted[1].amount : null;

  const secondPlacePenalizedIds: string[] = [];
  const refundedIds: string[] = [];

  const rankedActive: AuctionParticipantBid[] = sorted.map((bid, idx) => {
    if (idx === 0) {
      return { ...bid, rank: 1, status: 'WINNER' };
    }

    if (mode === 'second_place_risk' && secondPlaceAmount !== null && bid.amount === secondPlaceAmount) {
      secondPlacePenalizedIds.push(bid.participantId);
      return { ...bid, rank: 2, status: 'SECOND_PENALTY' };
    }

    refundedIds.push(bid.participantId);
    return { ...bid, rank: idx + 1, status: 'REFUNDED' };
  });

  const winner = rankedActive[0];
  return {
    rankedBids: [...rankedActive, ...noBids],
    winner,
    secondPlacePenalizedIds,
    refundedIds,
  };
}

export function validateSealedBid(
  amount: number,
  tierId: AuctionBoxTierId,
  balance: number
): { valid: boolean; reason?: string } {
  const box = AUCTION_BOX_TIERS[tierId];
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) {
    return { valid: false, reason: 'Bid must be a whole number of coins.' };
  }
  if (amount < box.startingBid) {
    return {
      valid: false,
      reason: `Minimum opening bid for ${box.shortName} Box is ${box.startingBid.toLocaleString()} coins.`,
    };
  }
  if (amount > box.maxBid) {
    return {
      valid: false,
      reason: `Maximum bid for ${box.shortName} Box is ${box.maxBid.toLocaleString()} coins.`,
    };
  }
  if (amount > balance) {
    return { valid: false, reason: 'Insufficient coin balance to escrow this bid.' };
  }
  return { valid: true };
}

export function loadAuctionHistory(): AuctionRoundResult[] {
  try {
    const raw = localStorage.getItem(AUCTION_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_AUCTION_HISTORY) : [];
  } catch {
    return [];
  }
}

export function saveAuctionRound(round: AuctionRoundResult): AuctionRoundResult[] {
  const existing = loadAuctionHistory();
  const updated = [round, ...existing].slice(0, MAX_AUCTION_HISTORY);
  try {
    localStorage.setItem(AUCTION_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function calculateAuctionStats(history: AuctionRoundResult[]): AuctionStats {
  const auctionsPlayed = history.length;
  let auctionsWon = 0;
  let totalSpent = 0;
  let totalPrizesWon = 0;
  let secondPlacePenalties = 0;
  let biggestPrize = 0;

  for (const r of history) {
    totalSpent += r.playerTotalCost;
    if (r.playerWon) {
      auctionsWon += 1;
      totalPrizesWon += r.prizeCoins;
      if (r.prizeCoins > biggestPrize) biggestPrize = r.prizeCoins;
    }
    if (r.playerStatus === 'SECOND_PLACE_PENALTY') {
      secondPlacePenalties += 1;
    }
  }

  return {
    auctionsPlayed,
    auctionsWon,
    totalSpent,
    totalPrizesWon,
    totalNetProfit: totalPrizesWon - totalSpent,
    secondPlacePenalties,
    biggestPrize,
  };
}
