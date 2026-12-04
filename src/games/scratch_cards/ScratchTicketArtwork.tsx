import React from 'react';
import { ScratchTicketId } from '../../types';

interface TicketEmblemProps {
  ticketId: ScratchTicketId;
  className?: string;
}

/** Distinct luxury SVG emblem for each of the 6 Royal Scratch Cards tickets. */
export const ScratchTicketEmblem: React.FC<TicketEmblemProps> = ({ ticketId, className = 'w-12 h-12' }) => {
  switch (ticketId) {
    case 'lucky_7':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="em_l7" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#06221a" stroke="url(#em_l7)" strokeWidth="2.5" />
          <path d="M18 19H46L30 48H21L36 25H18V19Z" fill="#fbbf24" stroke="#fef3c7" strokeWidth="1.2" />
          <circle cx="48" cy="45" r="5" fill="#34d399" />
        </svg>
      );
    case 'golden_fortune':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#271904" stroke="#f59e0b" strokeWidth="2.5" />
          <path d="M14 42L18 22L27 31L32 18L37 31L46 22L50 42H14Z" fill="#fbbf24" stroke="#fef08a" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="16" y="44" width="32" height="5" rx="2.5" fill="#d97706" />
          <circle cx="32" cy="15" r="3" fill="#fef08a" />
        </svg>
      );
    case 'diamond_rush':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#071e30" stroke="#22d3ee" strokeWidth="2.5" />
          <polygon points="32,12 49,26 32,52 15,26" fill="#0ea5e9" stroke="#bae6fd" strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="32,12 41,26 32,52 23,26" fill="#38bdf8" opacity="0.85" />
          <line x1="15" y1="26" x2="49" y2="26" stroke="#e0f2fe" strokeWidth="1.4" />
        </svg>
      );
    case 'royal_jackpot':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#1e0b36" stroke="#c084fc" strokeWidth="2.5" />
          <path d="M32 12L46 21V36C46 44 39 50 32 53C25 50 18 44 18 36V21L32 12Z" fill="#7e22ce" stroke="#fbbf24" strokeWidth="2" />
          <path d="M25 35L27 25L32 29L37 25L39 35H25Z" fill="#fbbf24" />
          <circle cx="32" cy="40" r="2.5" fill="#fef08a" />
        </svg>
      );
    case 'mega_millions':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#2b0917" stroke="#fb7185" strokeWidth="2.5" />
          <circle cx="32" cy="32" r="19" fill="#9f1239" stroke="#fbbf24" strokeWidth="2.2" />
          <text x="32" y="39" textAnchor="middle" fill="#fef08a" fontSize="22" fontWeight="900" fontFamily="serif">$</text>
        </svg>
      );
    case 'mystery_vault':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#141520" stroke="#eab308" strokeWidth="2.5" />
          <circle cx="32" cy="32" r="17" fill="#1e293b" stroke="#fbbf24" strokeWidth="2.2" />
          <circle cx="32" cy="32" r="6" fill="#fbbf24" />
          <line x1="32" y1="15" x2="32" y2="23" stroke="#fef08a" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="32" y1="41" x2="32" y2="49" stroke="#fef08a" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="15" y1="32" x2="23" y2="32" stroke="#fef08a" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="41" y1="32" x2="49" y2="32" stroke="#fef08a" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
  }
};

interface SymbolGlyphProps {
  symbolId: string;
  accentColor: string;
  label: string;
  isBonusMultiplier?: boolean;
}

/** Crisp SVG symbol renderer inside each scratched 3x3 panel cell. */
export const ScratchSymbolGlyph: React.FC<SymbolGlyphProps> = ({
  symbolId,
  accentColor,
  label,
  isBonusMultiplier,
}) => {
  if (symbolId.startsWith('s') && /^\d+$/.test(label)) {
    return (
      <div
        className="font-serif font-black tracking-tight leading-none text-2xl sm:text-3xl drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]"
        style={{ color: accentColor }}
      >
        {label}
      </div>
    );
  }

  if (symbolId.startsWith('c') && /^[\d,]+$/.test(label)) {
    return (
      <div className="flex flex-col items-center leading-none">
        <span
          className="font-mono font-black text-base sm:text-xl tracking-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]"
          style={{ color: accentColor }}
        >
          {label}
        </span>
      </div>
    );
  }

  if (symbolId === 'prism_2x' || isBonusMultiplier) {
    if (symbolId === 'master_key') {
      return (
        <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
          <circle cx="14" cy="20" r="7" stroke="#fde047" strokeWidth="3" fill="#713f12" />
          <path d="M21 20H35M31 20V25M26 20V24" stroke="#fde047" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    }
    return (
      <div className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-cyan-400/20 border border-cyan-300/60 shadow-[0_0_16px_rgba(34,211,238,0.45)]">
        <span className="font-black text-sm sm:text-base text-cyan-200">2×</span>
      </div>
    );
  }

  if (symbolId.includes('crown')) {
    return (
      <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
        <path d="M6 29L9 13L16 20L20 10L24 20L31 13L34 29H6Z" fill={accentColor} stroke="#fef9c3" strokeWidth="1.4" strokeLinejoin="round" />
        <rect x="8" y="30" width="24" height="4" rx="2" fill={accentColor} opacity="0.85" />
      </svg>
    );
  }

  if (symbolId.includes('diamond') || symbolId === 'emerald' || symbolId === 'sapphire' || symbolId === 'ruby' || symbolId === 'amethyst' || symbolId === 'topaz') {
    return (
      <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
        <polygon points="20,5 34,16 20,35 6,16" fill={accentColor} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" strokeLinejoin="round" />
        <polygon points="20,5 27,16 20,35 13,16" fill="#ffffff" opacity="0.22" />
        <line x1="6" y1="16" x2="34" y2="16" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.2" />
      </svg>
    );
  }

  if (symbolId.includes('bullion') || symbolId === 'ingot' || symbolId === 'platinum_bars') {
    return (
      <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
        <polygon points="10,27 14,17 26,17 30,27" fill={accentColor} stroke="#fef9c3" strokeWidth="1.3" />
        <polygon points="14,17 17,11 23,11 26,17" fill={accentColor} opacity="0.8" stroke="#fef9c3" strokeWidth="1.1" />
      </svg>
    );
  }

  if (symbolId === 'chalice' || symbolId === 'ruby_goblet') {
    return (
      <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
        <path d="M11 8H29V15C29 20 25 23 20 23C15 23 11 20 11 15V8Z" fill={accentColor} stroke="#fff" strokeOpacity="0.55" strokeWidth="1.4" />
        <path d="M20 23V31M14 31H26" stroke={accentColor} strokeWidth="2.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (symbolId === 'coins' || symbolId === 'silver_coins') {
    return (
      <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
        <ellipse cx="20" cy="27" rx="11" ry="4.5" fill={accentColor} opacity="0.7" />
        <ellipse cx="20" cy="21" rx="11" ry="4.5" fill={accentColor} opacity="0.85" />
        <ellipse cx="20" cy="15" rx="11" ry="4.5" fill={accentColor} stroke="#fff" strokeOpacity="0.6" strokeWidth="1.2" />
      </svg>
    );
  }

  if (symbolId === 'shield' || symbolId === 'ace_crest') {
    return (
      <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
        <path d="M20 6L32 11V21C32 28 26 32 20 35C14 32 8 28 8 21V11L20 6Z" fill={accentColor} fillOpacity="0.25" stroke={accentColor} strokeWidth="2" />
        <path d="M20 13L25 22H15L20 13Z" fill={accentColor} />
      </svg>
    );
  }

  // Fallback luxury medallion glyph
  return (
    <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-9 sm:h-9" fill="none" aria-hidden="true">
      <circle cx="20" cy="20" r="13" fill={accentColor} fillOpacity="0.22" stroke={accentColor} strokeWidth="2" />
      <polygon points="20,10 23,17 30,17 24.5,21.5 26.5,28.5 20,24.5 13.5,28.5 15.5,21.5 10,17 17,17" fill={accentColor} />
    </svg>
  );
};
