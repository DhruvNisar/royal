import { ScratchTicketId } from '../../types';

export interface ScratchSymbolDef {
  id: string;
  label: string;
  sublabel?: string;
  accentColor: string;
  iconKey: string;
  isBonusMultiplier?: boolean;
  isVaultKey?: boolean;
}

export interface ScratchPrizeTier {
  id: string;
  label: string;
  combinationText: string;
  multiplier: number;
  weight: number; // Out of TOTAL_SCRATCH_WEIGHT (10,000)
  isJackpot?: boolean;
  /** Exact required winning cells placed on the 3x3 board */
  requiredCells: Array<{
    symbolId: string;
    count: number;
    isBonusMultiplier?: boolean;
  }>;
}

export interface ScratchTicketConfig {
  id: ScratchTicketId;
  name: string;
  tagline: string;
  price: number;
  mechanicSummary: string;
  themeGradient: string;
  borderAccent: string;
  foilPrimary: string;
  foilSecondary: string;
  badgeColor: string;
  symbols: Record<string, ScratchSymbolDef>;
  /** Symbols allowed as decoys (never bonus multiplier or wild key) */
  decoyPool: string[];
  prizeTiers: ScratchPrizeTier[];
  lossWeight: number;
}

export const TOTAL_SCRATCH_WEIGHT = 10000;
export const SCRATCH_TARGET_RTP = 0.95;

export const SCRATCH_TICKET_ORDER: ScratchTicketId[] = [
  'lucky_7',
  'golden_fortune',
  'diamond_rush',
  'royal_jackpot',
  'mega_millions',
  'mystery_vault',
];

export const SCRATCH_TICKETS: Record<ScratchTicketId, ScratchTicketConfig> = {
  lucky_7: {
    id: 'lucky_7',
    name: 'Lucky 7',
    tagline: 'Classic Number Match & 777 Jackpot',
    price: 10,
    mechanicSummary: 'Scratch 9 foil panels. Match 3 identical lucky numbers — triple 777 awards the 25× jackpot!',
    themeGradient: 'from-emerald-950 via-[#0d281f] to-slate-950',
    borderAccent: 'border-emerald-400/40',
    foilPrimary: '#10b981',
    foilSecondary: '#047857',
    badgeColor: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30',
    symbols: {
      s777: { id: 's777', label: '777', sublabel: '25× JACKPOT', accentColor: '#fbbf24', iconKey: 'num_777' },
      s77: { id: 's77', label: '77', sublabel: '10× PRIZE', accentColor: '#34d399', iconKey: 'num_77' },
      s7: { id: 's7', label: '7', sublabel: '5× PRIZE', accentColor: '#60a5fa', iconKey: 'num_7' },
      s88: { id: 's88', label: '88', sublabel: '2× PRIZE', accentColor: '#c084fc', iconKey: 'num_88' },
      s21: { id: 's21', label: '21', sublabel: '1.5× PRIZE', accentColor: '#f472b6', iconKey: 'num_21' },
      s11: { id: 's11', label: '11', sublabel: '1× PRIZE', accentColor: '#94a3b8', iconKey: 'num_11' },
      s13: { id: 's13', label: '13', sublabel: 'LUCKY NO.', accentColor: '#64748b', iconKey: 'num_13' },
    },
    decoyPool: ['s777', 's77', 's7', 's88', 's21', 's11', 's13'],
    prizeTiers: [
      { id: 'l7_25x', label: 'Triple 777 Jackpot', combinationText: '3× 777', multiplier: 25, weight: 50, isJackpot: true, requiredCells: [{ symbolId: 's777', count: 3 }] },
      { id: 'l7_10x', label: 'Lucky 77 Match', combinationText: '3× 77', multiplier: 10, weight: 150, requiredCells: [{ symbolId: 's77', count: 3 }] },
      { id: 'l7_5x', label: 'Lucky 7 Match', combinationText: '3× 7', multiplier: 5, weight: 450, requiredCells: [{ symbolId: 's7', count: 3 }] },
      { id: 'l7_2x', label: 'Double 88 Match', combinationText: '3× 88', multiplier: 2, weight: 1250, requiredCells: [{ symbolId: 's88', count: 3 }] },
      { id: 'l7_1_5x', label: 'Blackjack 21 Match', combinationText: '3× 21', multiplier: 1.5, weight: 1000, requiredCells: [{ symbolId: 's21', count: 3 }] },
      { id: 'l7_1x', label: 'Lucky 11 Refund', combinationText: '3× 11', multiplier: 1, weight: 500, requiredCells: [{ symbolId: 's11', count: 3 }] },
    ],
    lossWeight: 6600,
  },

  golden_fortune: {
    id: 'golden_fortune',
    name: 'Golden Fortune',
    tagline: 'Gilded Symbols & Imperial Bullion',
    price: 25,
    mechanicSummary: 'Match 3 identical golden relics across the 9 panels to unlock gilded payouts up to 40×.',
    themeGradient: 'from-amber-950 via-[#2a1d06] to-slate-950',
    borderAccent: 'border-amber-400/45',
    foilPrimary: '#f59e0b',
    foilSecondary: '#b45309',
    badgeColor: 'text-amber-300 bg-amber-500/15 border-amber-400/35',
    symbols: {
      crown: { id: 'crown', label: 'Crown', sublabel: '40× JACKPOT', accentColor: '#fbbf24', iconKey: 'crown' },
      bullion: { id: 'bullion', label: 'Bullion', sublabel: '15× PRIZE', accentColor: '#f59e0b', iconKey: 'bullion' },
      chalice: { id: 'chalice', label: 'Chalice', sublabel: '6× PRIZE', accentColor: '#fde047', iconKey: 'chalice' },
      coins: { id: 'coins', label: 'Coin Stack', sublabel: '3× PRIZE', accentColor: '#fb923c', iconKey: 'coins' },
      ingot: { id: 'ingot', label: 'Ingot', sublabel: '1.6× PRIZE', accentColor: '#fcd34d', iconKey: 'ingot' },
      scarab: { id: 'scarab', label: 'Scarab', sublabel: '1× PRIZE', accentColor: '#d97706', iconKey: 'scarab' },
      clover: { id: 'clover', label: 'Clover', sublabel: 'CHARM', accentColor: '#a3e635', iconKey: 'clover' },
    },
    decoyPool: ['crown', 'bullion', 'chalice', 'coins', 'ingot', 'scarab', 'clover'],
    prizeTiers: [
      { id: 'gf_40x', label: 'Royal Crown Jackpot', combinationText: '3× Royal Crown', multiplier: 40, weight: 30, isJackpot: true, requiredCells: [{ symbolId: 'crown', count: 3 }] },
      { id: 'gf_15x', label: 'Gold Bullion Hoard', combinationText: '3× Gold Bullion', multiplier: 15, weight: 100, requiredCells: [{ symbolId: 'bullion', count: 3 }] },
      { id: 'gf_6x', label: 'Golden Chalice Win', combinationText: '3× Gold Chalice', multiplier: 6, weight: 350, requiredCells: [{ symbolId: 'chalice', count: 3 }] },
      { id: 'gf_3x', label: 'Coin Stack Prize', combinationText: '3× Coin Stack', multiplier: 3, weight: 700, requiredCells: [{ symbolId: 'coins', count: 3 }] },
      { id: 'gf_1_6x', label: 'Fortune Ingot Win', combinationText: '3× Fortune Ingot', multiplier: 1.6, weight: 1000, requiredCells: [{ symbolId: 'ingot', count: 3 }] },
      { id: 'gf_1x', label: 'Golden Scarab Match', combinationText: '3× Golden Scarab', multiplier: 1, weight: 1000, requiredCells: [{ symbolId: 'scarab', count: 3 }] },
    ],
    lossWeight: 6820,
  },

  diamond_rush: {
    id: 'diamond_rush',
    name: 'Diamond Rush',
    tagline: 'Rare Gems + 2× Crystal Prism Multiplier',
    price: 50,
    mechanicSummary: 'Match 3 gemstones — uncover a glowing 2× Crystal Prism alongside your match to double the prize up to 80×!',
    themeGradient: 'from-cyan-950 via-[#082238] to-slate-950',
    borderAccent: 'border-cyan-400/45',
    foilPrimary: '#06b6d4',
    foilSecondary: '#0369a1',
    badgeColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-400/35',
    symbols: {
      blue_diamond: { id: 'blue_diamond', label: 'Blue Diamond', sublabel: '40× BASE', accentColor: '#38bdf8', iconKey: 'diamond_blue' },
      pink_diamond: { id: 'pink_diamond', label: 'Pink Diamond', sublabel: '10× BASE', accentColor: '#f472b6', iconKey: 'diamond_pink' },
      emerald: { id: 'emerald', label: 'Emerald', sublabel: '5× BASE', accentColor: '#34d399', iconKey: 'emerald' },
      sapphire: { id: 'sapphire', label: 'Sapphire', sublabel: '4× PRIZE', accentColor: '#60a5fa', iconKey: 'sapphire' },
      ruby: { id: 'ruby', label: 'Ruby', sublabel: '2× PRIZE', accentColor: '#fb7185', iconKey: 'ruby' },
      amethyst: { id: 'amethyst', label: 'Amethyst', sublabel: '1× PRIZE', accentColor: '#c084fc', iconKey: 'amethyst' },
      topaz: { id: 'topaz', label: 'Topaz', sublabel: 'GEMSTONE', accentColor: '#fbbf24', iconKey: 'topaz' },
      prism_2x: { id: 'prism_2x', label: '2× PRISM', sublabel: 'DOUBLES WIN', accentColor: '#22d3ee', iconKey: 'prism_2x', isBonusMultiplier: true },
    },
    decoyPool: ['blue_diamond', 'pink_diamond', 'emerald', 'sapphire', 'ruby', 'amethyst', 'topaz'],
    prizeTiers: [
      { id: 'dr_80x', label: 'Prism Blue Diamond Jackpot', combinationText: '3× Blue Diamond + 2× Prism', multiplier: 80, weight: 15, isJackpot: true, requiredCells: [{ symbolId: 'blue_diamond', count: 3 }, { symbolId: 'prism_2x', count: 1, isBonusMultiplier: true }] },
      { id: 'dr_40x', label: 'Blue Diamond Trio', combinationText: '3× Blue Diamond', multiplier: 40, weight: 30, requiredCells: [{ symbolId: 'blue_diamond', count: 3 }] },
      { id: 'dr_20x', label: 'Prism Pink Diamond', combinationText: '3× Pink Diamond + 2× Prism', multiplier: 20, weight: 75, requiredCells: [{ symbolId: 'pink_diamond', count: 3 }, { symbolId: 'prism_2x', count: 1, isBonusMultiplier: true }] },
      { id: 'dr_10x', label: 'Prism Emerald Surge', combinationText: '3× Emerald + 2× Prism', multiplier: 10, weight: 150, requiredCells: [{ symbolId: 'emerald', count: 3 }, { symbolId: 'prism_2x', count: 1, isBonusMultiplier: true }] },
      { id: 'dr_4x', label: 'Sapphire Cluster', combinationText: '3× Sapphire', multiplier: 4, weight: 500, requiredCells: [{ symbolId: 'sapphire', count: 3 }] },
      { id: 'dr_2x', label: 'Ruby Trio', combinationText: '3× Ruby', multiplier: 2, weight: 550, requiredCells: [{ symbolId: 'ruby', count: 3 }] },
      { id: 'dr_1x', label: 'Amethyst Return', combinationText: '3× Amethyst', multiplier: 1, weight: 1000, requiredCells: [{ symbolId: 'amethyst', count: 3 }] },
    ],
    lossWeight: 7680,
  },

  royal_jackpot: {
    id: 'royal_jackpot',
    name: 'Royal Jackpot',
    tagline: 'Imperial Regalia & Sovereign 100× Crown',
    price: 100,
    mechanicSummary: 'High-tier sovereign ticket. Match 3 imperial regalia symbols for payouts up to 10,000 coins.',
    themeGradient: 'from-purple-950 via-[#220c3a] to-slate-950',
    borderAccent: 'border-purple-400/45',
    foilPrimary: '#a855f7',
    foilSecondary: '#6b21a8',
    badgeColor: 'text-purple-200 bg-purple-500/20 border-purple-400/35',
    symbols: {
      imperial_crown: { id: 'imperial_crown', label: 'Imperial Crown', sublabel: '100× JACKPOT', accentColor: '#fbbf24', iconKey: 'imperial_crown' },
      scepter: { id: 'scepter', label: 'Scepter', sublabel: '30× PRIZE', accentColor: '#e879f9', iconKey: 'scepter' },
      throne: { id: 'throne', label: 'Throne', sublabel: '12× PRIZE', accentColor: '#c084fc', iconKey: 'throne' },
      ring: { id: 'ring', label: 'Signet Ring', sublabel: '5× PRIZE', accentColor: '#f472b6', iconKey: 'ring' },
      shield: { id: 'shield', label: 'Herald Shield', sublabel: '2× PRIZE', accentColor: '#818cf8', iconKey: 'shield' },
      ace_crest: { id: 'ace_crest', label: 'Ace Crest', sublabel: '1× PRIZE', accentColor: '#cbd5e1', iconKey: 'ace_crest' },
      orb: { id: 'orb', label: 'Royal Orb', sublabel: 'REGALIA', accentColor: '#a78bfa', iconKey: 'orb' },
    },
    decoyPool: ['imperial_crown', 'scepter', 'throne', 'ring', 'shield', 'ace_crest', 'orb'],
    prizeTiers: [
      { id: 'rj_100x', label: 'Imperial Crown Jackpot', combinationText: '3× Imperial Crown', multiplier: 100, weight: 12, isJackpot: true, requiredCells: [{ symbolId: 'imperial_crown', count: 3 }] },
      { id: 'rj_30x', label: 'Royal Scepter Win', combinationText: '3× Royal Scepter', multiplier: 30, weight: 50, requiredCells: [{ symbolId: 'scepter', count: 3 }] },
      { id: 'rj_12x', label: 'Velvet Throne Prize', combinationText: '3× Velvet Throne', multiplier: 12, weight: 150, requiredCells: [{ symbolId: 'throne', count: 3 }] },
      { id: 'rj_5x', label: 'Signet Ring Match', combinationText: '3× Signet Ring', multiplier: 5, weight: 400, requiredCells: [{ symbolId: 'ring', count: 3 }] },
      { id: 'rj_2x', label: 'Heraldic Shield Win', combinationText: '3× Herald Shield', multiplier: 2, weight: 900, requiredCells: [{ symbolId: 'shield', count: 3 }] },
      { id: 'rj_1x', label: 'Ace Crest Match', combinationText: '3× Ace Crest', multiplier: 1, weight: 1200, requiredCells: [{ symbolId: 'ace_crest', count: 3 }] },
    ],
    lossWeight: 7288,
  },

  mega_millions: {
    id: 'mega_millions',
    name: 'Mega Millions',
    tagline: 'Cash Values + Double-Match Combo Wins',
    price: 250,
    mechanicSummary: 'Scratch prize values — match 3 identical coin amounts, or land TWO 3-of-a-kind sets on one card for combined payouts!',
    themeGradient: 'from-rose-950 via-[#2d0c1b] to-slate-950',
    borderAccent: 'border-rose-400/45',
    foilPrimary: '#f43f5e',
    foilSecondary: '#9f1239',
    badgeColor: 'text-rose-200 bg-rose-500/20 border-rose-400/35',
    symbols: {
      c50000: { id: 'c50000', label: '50,000', sublabel: 'COINS', accentColor: '#fbbf24', iconKey: 'cash_mega' },
      c5000: { id: 'c5000', label: '5,000', sublabel: 'COINS', accentColor: '#fb7185', iconKey: 'cash_high' },
      c3000: { id: 'c3000', label: '3,000', sublabel: 'COINS', accentColor: '#f472b6', iconKey: 'cash_high' },
      c2500: { id: 'c2500', label: '2,500', sublabel: 'COINS', accentColor: '#fdba74', iconKey: 'cash_mid' },
      c1000: { id: 'c1000', label: '1,000', sublabel: 'COINS', accentColor: '#34d399', iconKey: 'cash_mid' },
      c500: { id: 'c500', label: '500', sublabel: 'COINS', accentColor: '#60a5fa', iconKey: 'cash_low' },
      c250: { id: 'c250', label: '250', sublabel: 'COINS', accentColor: '#cbd5e1', iconKey: 'cash_low' },
    },
    decoyPool: ['c50000', 'c5000', 'c3000', 'c2500', 'c1000', 'c500', 'c250'],
    prizeTiers: [
      { id: 'mm_200x', label: 'Mega 50,000 Jackpot', combinationText: '3× 50,000 Coins', multiplier: 200, weight: 6, isJackpot: true, requiredCells: [{ symbolId: 'c50000', count: 3 }] },
      { id: 'mm_30x', label: 'Double Match Combo!', combinationText: '3× 5,000 + 3× 2,500', multiplier: 30, weight: 40, requiredCells: [{ symbolId: 'c5000', count: 3 }, { symbolId: 'c2500', count: 3 }] },
      { id: 'mm_12x', label: 'Triple 3,000 Match', combinationText: '3× 3,000 Coins', multiplier: 12, weight: 125, requiredCells: [{ symbolId: 'c3000', count: 3 }] },
      { id: 'mm_6x', label: 'Double Match Combo!', combinationText: '3× 1,000 + 3× 500', multiplier: 6, weight: 300, requiredCells: [{ symbolId: 'c1000', count: 3 }, { symbolId: 'c500', count: 3 }] },
      { id: 'mm_2x', label: 'Triple 500 Match', combinationText: '3× 500 Coins', multiplier: 2, weight: 1000, requiredCells: [{ symbolId: 'c500', count: 3 }] },
      { id: 'mm_1x', label: 'Triple 250 Match', combinationText: '3× 250 Coins', multiplier: 1, weight: 1800, requiredCells: [{ symbolId: 'c250', count: 3 }] },
    ],
    lossWeight: 6729,
  },

  mystery_vault: {
    id: 'mystery_vault',
    name: 'Mystery Vault',
    tagline: 'VIP Vault Relics + Master Key Wild Combos',
    price: 500,
    mechanicSummary: 'Match 3 vault treasures OR pair 2 high relics with a Master Vault Key — triple Master Keys unlock the 250× VIP Vault!',
    themeGradient: 'from-slate-900 via-[#1b1929] to-[#0a0b12]',
    borderAccent: 'border-amber-300/50',
    foilPrimary: '#eab308',
    foilSecondary: '#713f12',
    badgeColor: 'text-amber-200 bg-amber-400/15 border-amber-300/40',
    symbols: {
      master_key: { id: 'master_key', label: 'Master Key', sublabel: 'WILD / 250×', accentColor: '#fde047', iconKey: 'master_key', isVaultKey: true },
      bullion_chest: { id: 'bullion_chest', label: 'Bullion Chest', sublabel: '50× PRIZE', accentColor: '#fbbf24', iconKey: 'bullion_chest' },
      platinum_bars: { id: 'platinum_bars', label: 'Platinum Bars', sublabel: '20× w/ KEY', accentColor: '#e2e8f0', iconKey: 'platinum_bars' },
      emerald_relic: { id: 'emerald_relic', label: 'Emerald Relic', sublabel: '8× PRIZE', accentColor: '#34d399', iconKey: 'emerald_relic' },
      ruby_goblet: { id: 'ruby_goblet', label: 'Ruby Goblet', sublabel: '4× w/ KEY', accentColor: '#fb7185', iconKey: 'ruby_goblet' },
      silver_coins: { id: 'silver_coins', label: 'Silver Coins', sublabel: '2× PRIZE', accentColor: '#94a3b8', iconKey: 'silver_coins' },
      bronze_seal: { id: 'bronze_seal', label: 'Bronze Seal', sublabel: '1× PRIZE', accentColor: '#d97706', iconKey: 'bronze_seal' },
      vault_dial: { id: 'vault_dial', label: 'Vault Dial', sublabel: 'CIPHER', accentColor: '#64748b', iconKey: 'vault_dial' },
    },
    decoyPool: ['bullion_chest', 'platinum_bars', 'emerald_relic', 'ruby_goblet', 'silver_coins', 'bronze_seal', 'vault_dial'],
    prizeTiers: [
      { id: 'mv_250x', label: 'Master Vault Jackpot', combinationText: '3× Master Vault Key', multiplier: 250, weight: 4, isJackpot: true, requiredCells: [{ symbolId: 'master_key', count: 3, isBonusMultiplier: true }] },
      { id: 'mv_50x', label: 'Bullion Chest Hoard', combinationText: '3× Bullion Chest', multiplier: 50, weight: 30, requiredCells: [{ symbolId: 'bullion_chest', count: 3 }] },
      { id: 'mv_20x', label: 'Platinum Key Bonus', combinationText: '2× Platinum Bars + Master Key', multiplier: 20, weight: 80, requiredCells: [{ symbolId: 'platinum_bars', count: 2 }, { symbolId: 'master_key', count: 1, isBonusMultiplier: true }] },
      { id: 'mv_8x', label: 'Emerald Relic Trio', combinationText: '3× Emerald Relic', multiplier: 8, weight: 200, requiredCells: [{ symbolId: 'emerald_relic', count: 3 }] },
      { id: 'mv_4x', label: 'Ruby Goblet Key Bonus', combinationText: '2× Ruby Goblet + Master Key', multiplier: 4, weight: 450, requiredCells: [{ symbolId: 'ruby_goblet', count: 2 }, { symbolId: 'master_key', count: 1, isBonusMultiplier: true }] },
      { id: 'mv_2x', label: 'Silver Coins Trio', combinationText: '3× Silver Coins', multiplier: 2, weight: 500, requiredCells: [{ symbolId: 'silver_coins', count: 3 }] },
      { id: 'mv_1x', label: 'Bronze Seal Match', combinationText: '3× Bronze Seal', multiplier: 1, weight: 1000, requiredCells: [{ symbolId: 'bronze_seal', count: 3 }] },
    ],
    lossWeight: 7736,
  },
};

export function getTicketTheoreticalRtp(ticketId: ScratchTicketId): number {
  const cfg = SCRATCH_TICKETS[ticketId];
  let expectedMultiplier = 0;
  for (const tier of cfg.prizeTiers) {
    expectedMultiplier += (tier.weight / TOTAL_SCRATCH_WEIGHT) * tier.multiplier;
  }
  return expectedMultiplier;
}

export function getTicketTotalWeight(ticketId: ScratchTicketId): number {
  const cfg = SCRATCH_TICKETS[ticketId];
  return cfg.prizeTiers.reduce((acc, t) => acc + t.weight, 0) + cfg.lossWeight;
}

export function getTicketWinChance(ticketId: ScratchTicketId): number {
  const cfg = SCRATCH_TICKETS[ticketId];
  const winWeight = cfg.prizeTiers.reduce((acc, t) => acc + t.weight, 0);
  return winWeight / TOTAL_SCRATCH_WEIGHT;
}

export function getTicketMaxPrize(ticketId: ScratchTicketId): {
  multiplier: number;
  coins: number;
  oddsText: string;
  probability: number;
} {
  const cfg = SCRATCH_TICKETS[ticketId];
  const top = cfg.prizeTiers[0];
  const probability = top.weight / TOTAL_SCRATCH_WEIGHT;
  const oneIn = Math.round(1 / probability);
  return {
    multiplier: top.multiplier,
    coins: Math.round(cfg.price * top.multiplier),
    oddsText: `1 in ${oneIn.toLocaleString()}`,
    probability,
  };
}

export function calculateScratchGrossPayout(price: number, multiplier: number): number {
  if (multiplier <= 0) return 0;
  return Math.round(price * multiplier);
}
