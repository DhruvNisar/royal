import {
  AuctionAiPersonality,
  AuctionBoxTierId,
  AuctionModeId,
} from '../../types';

export interface AuctionPrizeEntry {
  id: string;
  label: string;
  coins: number;
  weight: number; // Out of AUCTION_TOTAL_WEIGHT (10,000)
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
}

export interface AuctionBoxTierConfig {
  id: AuctionBoxTierId;
  name: string;
  shortName: string;
  tagline: string;
  startingBid: number;
  minIncrement: number;
  maxBid: number;
  pennyFee: number;
  sealedDurationSec: number;
  pennyResetSec: number;
  themeGradient: string;
  borderAccent: string;
  badgeClass: string;
  prizes: AuctionPrizeEntry[];
}

export interface AuctionModeConfig {
  id: AuctionModeId;
  name: string;
  shortName: string;
  tagline: string;
  summary: string;
  warningText?: string;
}

export interface AuctionAiBidderProfile {
  id: string;
  name: string;
  title: string;
  personality: AuctionAiPersonality;
  avatarBg: string;
  description: string;
}

export const AUCTION_TOTAL_WEIGHT = 10000;

export const AUCTION_BOX_ORDER: AuctionBoxTierId[] = [
  'bronze',
  'silver',
  'gold',
  'diamond',
  'royal_jackpot',
];

export const AUCTION_MODE_ORDER: AuctionModeId[] = [
  'secret_blind',
  'penny_auction',
  'second_place_risk',
];

export const AUCTION_MODES: Record<AuctionModeId, AuctionModeConfig> = {
  secret_blind: {
    id: 'secret_blind',
    name: 'Secret Blind Auction',
    shortName: 'Secret Blind',
    tagline: 'One hidden bid · Highest wins · Losers refunded',
    summary:
      'Submit one sealed bid before the timer expires. All bids stay hidden until the gavel strikes. Highest bid wins the mystery box (earliest bid wins ties); all losing bidders receive a 100% refund.',
  },
  penny_auction: {
    id: 'penny_auction',
    name: 'Penny Auction',
    shortName: 'Penny Auction',
    tagline: 'Live timer resets · Small non-refundable fee per bid',
    summary:
      'Every live bid raises the hammer price by one increment, resets the countdown timer to 8s, and charges a small non-refundable bidding fee. The final bidder standing when the timer hits 0 pays the hammer price and claims the box.',
    warningText: 'Bidding fees are non-refundable whether you win or lose.',
  },
  second_place_risk: {
    id: 'second_place_risk',
    name: 'Second-Place Risk Auction',
    shortName: '2nd-Place Risk',
    tagline: 'Highest wins · 2nd place FORFEITS their bid!',
    summary:
      'Sealed bids compete for the box. Highest bid wins the mystery box (earliest bid breaks 1st-place ties). Whoever finishes 2nd place — including ALL bidders tied for 2nd place — forfeits their bid. 3rd place and lower are refunded.',
    warningText:
      'HIGH RISK: 2nd-place bidder(s) forfeit their entire bid and win nothing. If multiple bidders tie for 2nd place, ALL tied 2nd-place bidders forfeit.',
  },
};

export const AUCTION_AI_BIDDERS: readonly AuctionAiBidderProfile[] = [
  {
    id: 'ai_arthur',
    name: 'Lord Arthur (AI)',
    title: 'Conservative AI',
    personality: 'conservative',
    avatarBg: 'from-slate-700 to-slate-900',
    description: 'Disciplined value hunter who rarely bids above expected value.',
  },
  {
    id: 'ai_viktoria',
    name: 'Duchess Viktoria (AI)',
    title: 'Aggressive AI',
    personality: 'aggressive',
    avatarBg: 'from-rose-700 to-rose-950',
    description: 'Bold high-roller willing to bid aggressively for top-tier crates.',
  },
  {
    id: 'ai_marcus',
    name: 'Baron Marcus (AI)',
    title: 'Strategic AI',
    personality: 'strategic',
    avatarBg: 'from-indigo-700 to-indigo-950',
    description: 'Calculates box expected value closely and times bids selectively.',
  },
  {
    id: 'ai_zara',
    name: 'Countess Zara (AI)',
    title: 'Wildcard AI',
    personality: 'random',
    avatarBg: 'from-amber-700 to-amber-950',
    description: 'Unpredictable bidder who alternates between low bluffs and surprise spikes.',
  },
];

export const AUCTION_BOX_TIERS: Record<AuctionBoxTierId, AuctionBoxTierConfig> = {
  bronze: {
    id: 'bronze',
    name: 'Bronze Mystery Box',
    shortName: 'Bronze',
    tagline: 'Entry Collector Crate',
    startingBid: 20,
    minIncrement: 5,
    maxBid: 400,
    pennyFee: 5,
    sealedDurationSec: 18,
    pennyResetSec: 8,
    themeGradient: 'from-amber-950/90 via-[#21150c] to-slate-950',
    borderAccent: 'border-amber-600/45',
    badgeClass: 'text-amber-300 bg-amber-600/20 border-amber-500/40',
    prizes: [
      { id: 'br_1', label: 'Copper Coin Pouch', coins: 15, weight: 2800, rarity: 'common' },
      { id: 'br_2', label: 'Bronze Signet', coins: 40, weight: 3200, rarity: 'common' },
      { id: 'br_3', label: 'Gilded Medallion', coins: 80, weight: 2300, rarity: 'uncommon' },
      { id: 'br_4', label: 'Antique Pocket Watch', coins: 150, weight: 1200, rarity: 'rare' },
      { id: 'br_5', label: 'Bronze Sovereign Chest', coins: 300, weight: 500, rarity: 'legendary' },
    ],
  },
  silver: {
    id: 'silver',
    name: 'Silver Mystery Box',
    shortName: 'Silver',
    tagline: 'Sterling Reserve Trunk',
    startingBid: 50,
    minIncrement: 10,
    maxBid: 1000,
    pennyFee: 12,
    sealedDurationSec: 18,
    pennyResetSec: 8,
    themeGradient: 'from-slate-800/90 via-[#151c29] to-slate-950',
    borderAccent: 'border-slate-300/40',
    badgeClass: 'text-slate-200 bg-slate-400/15 border-slate-300/35',
    prizes: [
      { id: 'si_1', label: 'Silver Florins', coins: 40, weight: 2700, rarity: 'common' },
      { id: 'si_2', label: 'Sterling Chalice', coins: 110, weight: 3200, rarity: 'common' },
      { id: 'si_3', label: 'Platinum Locket', coins: 220, weight: 2300, rarity: 'uncommon' },
      { id: 'si_4', label: 'Royal Silver Bar', coins: 420, weight: 1300, rarity: 'rare' },
      { id: 'si_5', label: 'Moonlight Crown Jewel', coins: 850, weight: 500, rarity: 'legendary' },
    ],
  },
  gold: {
    id: 'gold',
    name: 'Gold Mystery Box',
    shortName: 'Gold',
    tagline: 'Sovereign Bullion Coffer',
    startingBid: 150,
    minIncrement: 25,
    maxBid: 3000,
    pennyFee: 35,
    sealedDurationSec: 18,
    pennyResetSec: 8,
    themeGradient: 'from-yellow-950/90 via-[#2a1e07] to-slate-950',
    borderAccent: 'border-amber-400/50',
    badgeClass: 'text-amber-200 bg-amber-500/20 border-amber-400/40',
    prizes: [
      { id: 'go_1', label: 'Gold Ducats', coins: 120, weight: 2800, rarity: 'common' },
      { id: 'go_2', label: 'Gilded Scepter', coins: 300, weight: 3200, rarity: 'common' },
      { id: 'go_3', label: 'Imperial Bullion Bar', coins: 650, weight: 2200, rarity: 'uncommon' },
      { id: 'go_4', label: 'Sunburst Tiara', coins: 1250, weight: 1300, rarity: 'epic' },
      { id: 'go_5', label: 'Golden Monarch Vault', coins: 2600, weight: 500, rarity: 'legendary' },
    ],
  },
  diamond: {
    id: 'diamond',
    name: 'Diamond Mystery Box',
    shortName: 'Diamond',
    tagline: 'High-Roller Crystal Case',
    startingBid: 400,
    minIncrement: 50,
    maxBid: 8000,
    pennyFee: 85,
    sealedDurationSec: 18,
    pennyResetSec: 8,
    themeGradient: 'from-cyan-950/90 via-[#0a2338] to-slate-950',
    borderAccent: 'border-cyan-400/50',
    badgeClass: 'text-cyan-200 bg-cyan-500/20 border-cyan-400/40',
    prizes: [
      { id: 'di_1', label: 'Sapphire Studs', coins: 350, weight: 2800, rarity: 'common' },
      { id: 'di_2', label: 'Cut Diamond Trio', coins: 850, weight: 3200, rarity: 'common' },
      { id: 'di_3', label: 'Starlight Collier', coins: 1800, weight: 2200, rarity: 'uncommon' },
      { id: 'di_4', label: 'Blue Hope Solitaire', coins: 3600, weight: 1300, rarity: 'epic' },
      { id: 'di_5', label: 'Grand Prism Crown', coins: 7500, weight: 500, rarity: 'legendary' },
    ],
  },
  royal_jackpot: {
    id: 'royal_jackpot',
    name: 'Royal Jackpot Box',
    shortName: 'Royal Jackpot',
    tagline: 'Imperial Grand Estate Vault',
    startingBid: 1000,
    minIncrement: 100,
    maxBid: 25000,
    pennyFee: 200,
    sealedDurationSec: 18,
    pennyResetSec: 8,
    themeGradient: 'from-purple-950/90 via-[#250c3d] to-slate-950',
    borderAccent: 'border-purple-400/55',
    badgeClass: 'text-purple-200 bg-purple-500/20 border-purple-400/45',
    prizes: [
      { id: 'rj_1', label: 'Royal Treasury Bond', coins: 800, weight: 2900, rarity: 'common' },
      { id: 'rj_2', label: 'Velvet Sovereign Seal', coins: 2200, weight: 3200, rarity: 'common' },
      { id: 'rj_3', label: 'Imperial Jewel Casket', coins: 4800, weight: 2100, rarity: 'rare' },
      { id: 'rj_4', label: 'Empress Diamond Regalia', coins: 10000, weight: 1300, rarity: 'epic' },
      { id: 'rj_5', label: 'Crown Jewels Grand Jackpot', coins: 25000, weight: 500, rarity: 'legendary' },
    ],
  },
};

export function getBoxExpectedValue(tierId: AuctionBoxTierId): number {
  const cfg = AUCTION_BOX_TIERS[tierId];
  let ev = 0;
  for (const p of cfg.prizes) {
    ev += (p.weight / AUCTION_TOTAL_WEIGHT) * p.coins;
  }
  return Math.round(ev);
}

export function getBoxPrizeRange(tierId: AuctionBoxTierId): { min: number; max: number } {
  const prizes = AUCTION_BOX_TIERS[tierId].prizes;
  return {
    min: Math.min(...prizes.map((p) => p.coins)),
    max: Math.max(...prizes.map((p) => p.coins)),
  };
}

export function getBoxTotalWeight(tierId: AuctionBoxTierId): number {
  return AUCTION_BOX_TIERS[tierId].prizes.reduce((acc, p) => acc + p.weight, 0);
}
