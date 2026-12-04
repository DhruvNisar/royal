import React from 'react';
import { AuctionBoxTierId } from '../../types';

interface MysteryBoxArtworkProps {
  tierId: AuctionBoxTierId;
  opened?: boolean;
  className?: string;
}

const TIER_PALETTE: Record<
  AuctionBoxTierId,
  { body: string; lid: string; trim: string; glow: string; gem: string }
> = {
  bronze: {
    body: '#4a2c16',
    lid: '#6b3f1f',
    trim: '#d97706',
    glow: '#f59e0b',
    gem: '#fbbf24',
  },
  silver: {
    body: '#2c3647',
    lid: '#475569',
    trim: '#cbd5e1',
    glow: '#e2e8f0',
    gem: '#38bdf8',
  },
  gold: {
    body: '#5c3d09',
    lid: '#85580c',
    trim: '#fbbf24',
    glow: '#fde047',
    gem: '#fef08a',
  },
  diamond: {
    body: '#0c3554',
    lid: '#0e4f7a',
    trim: '#38bdf8',
    glow: '#22d3ee',
    gem: '#e0f2fe',
  },
  royal_jackpot: {
    body: '#351059',
    lid: '#541b8a',
    trim: '#fbbf24',
    glow: '#c084fc',
    gem: '#fde047',
  },
};

export const MysteryBoxArtwork: React.FC<MysteryBoxArtworkProps> = ({
  tierId,
  opened = false,
  className = 'w-20 h-20',
}) => {
  const c = TIER_PALETTE[tierId];
  return (
    <svg viewBox="0 0 96 96" className={className} fill="none" aria-hidden="true">
      {/* Radiant Glow when opened */}
      {opened && (
        <>
          <circle cx="48" cy="40" r="34" fill={c.glow} opacity="0.22" />
          <path
            d="M24 44L36 14H60L72 44H24Z"
            fill={c.glow}
            opacity="0.32"
          />
        </>
      )}

      {/* Chest Base */}
      <rect
        x="16"
        y="44"
        width="64"
        height="36"
        rx="7"
        fill={c.body}
        stroke={c.trim}
        strokeWidth="2.8"
      />
      {/* Vertical Trim Straps */}
      <rect x="27" y="44" width="6" height="36" fill={c.trim} opacity="0.7" />
      <rect x="63" y="44" width="6" height="36" fill={c.trim} opacity="0.7" />

      {/* Lid (Tilted open or closed) */}
      <g transform={opened ? 'translate(0, -14) rotate(-10 20 44)' : undefined}>
        <path
          d="M14 44C14 31 24 24 48 24C72 24 82 31 82 44H14Z"
          fill={c.lid}
          stroke={c.trim}
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <rect x="27" y="25" width="6" height="19" fill={c.trim} opacity="0.7" />
        <rect x="63" y="25" width="6" height="19" fill={c.trim} opacity="0.7" />
      </g>

      {/* Center Royal Clasp */}
      <rect
        x="41"
        y="39"
        width="14"
        height="16"
        rx="3.5"
        fill="#0b101d"
        stroke={c.trim}
        strokeWidth="2.2"
      />
      <polygon points="48,43 52,47 48,51 44,47" fill={c.gem} />

      {/* Sparkles when opened */}
      {opened && (
        <g fill={c.gem}>
          <circle cx="32" cy="18" r="2.5" />
          <circle cx="48" cy="12" r="3" />
          <circle cx="64" cy="18" r="2.5" />
        </g>
      )}
    </svg>
  );
};

export const AuctionGavelIcon: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    <rect
      x="22"
      y="10"
      width="24"
      height="14"
      rx="4"
      transform="rotate(35 22 10)"
      fill="#b45309"
      stroke="#fbbf24"
      strokeWidth="2.2"
    />
    <path d="M27 29L12 46" stroke="#f59e0b" strokeWidth="5.5" strokeLinecap="round" />
    <rect x="16" y="50" width="34" height="6" rx="3" fill="#78350f" stroke="#fbbf24" strokeWidth="1.8" />
  </svg>
);
