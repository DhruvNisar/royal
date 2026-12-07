import React from 'react';
import { TrackDefinition } from './trackBuilder';

interface TrackMiniPreviewProps {
  track: TrackDefinition;
  className?: string;
}

export const TrackMiniPreview: React.FC<TrackMiniPreviewProps> = ({
  track,
  className = '',
}) => {
  const { worldWidth, worldHeight, theme } = track;

  return (
    <svg
      viewBox={`0 0 ${worldWidth} ${worldHeight}`}
      preserveAspectRatio="xMidYMid meet"
      className={`w-full h-full select-none ${className}`}
      aria-label={`${track.name} track layout preview`}
    >
      <defs>
        <linearGradient id={`bg-${track.id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={theme.bgTop} />
          <stop offset="50%" stopColor={theme.bgMid} />
          <stop offset="100%" stopColor={theme.bgBottom} />
        </linearGradient>
      </defs>

      <rect x={0} y={0} width={worldWidth} height={worldHeight} fill={`url(#bg-${track.id})`} />

      {/* Gravity zones */}
      {track.gravityZones.map((gz) => (
        <rect
          key={gz.id}
          x={gz.x - gz.width / 2}
          y={gz.y - gz.height / 2}
          width={gz.width}
          height={gz.height}
          fill={gz.color}
          opacity={0.18}
          rx={10}
        />
      ))}

      {/* Elimination pits */}
      {track.eliminationZones.map((ez) => (
        <rect
          key={ez.id}
          x={ez.x - ez.width / 2}
          y={ez.y - ez.height / 2}
          width={ez.width}
          height={ez.height}
          fill="#ef4444"
          opacity={0.42}
          rx={8}
        />
      ))}

      {/* Boost pads */}
      {track.boostZones.map((bz) => (
        <rect
          key={bz.id}
          x={bz.x - bz.width / 2}
          y={bz.y - bz.height / 2}
          width={bz.width}
          height={bz.height}
          fill={bz.color}
          opacity={0.6}
          rx={6}
        />
      ))}

      {/* Walls */}
      {track.walls.map((w) => (
        <g
          key={w.id}
          transform={`translate(${w.x}, ${w.y}) rotate(${(w.angle * 180) / Math.PI})`}
        >
          <rect
            x={-w.width / 2}
            y={-w.height / 2}
            width={w.width}
            height={w.height}
            fill={theme.wallFill}
            stroke={theme.wallStroke}
            strokeWidth={3}
            rx={4}
          />
        </g>
      ))}

      {/* Bumpers */}
      {track.bumpers.map((b) => (
        <circle
          key={b.id}
          cx={b.x}
          cy={b.y}
          r={b.radius}
          fill={b.color}
          stroke={b.accentColor}
          strokeWidth={4}
        />
      ))}

      {/* Rotators */}
      {track.rotators.map((r) => (
        <g key={r.id} transform={`translate(${r.x}, ${r.y}) rotate(${(r.initialAngle * 180) / Math.PI})`}>
          <rect
            x={-r.width / 2}
            y={-r.height / 2}
            width={r.width}
            height={r.height}
            fill={r.color}
            rx={4}
          />
          {r.blades === 2 && (
            <rect
              x={-r.height / 2}
              y={-r.width / 2}
              width={r.height}
              height={r.width}
              fill={r.color}
              rx={4}
            />
          )}
        </g>
      ))}

      {/* Movers */}
      {track.movers.map((m) =>
        m.isCircle ? (
          <circle
            key={m.id}
            cx={m.originX}
            cy={m.originY}
            r={m.radius ?? 24}
            fill={m.color}
            stroke={m.accentColor}
            strokeWidth={4}
          />
        ) : (
          <rect
            key={m.id}
            x={m.originX - m.width / 2}
            y={m.originY - m.height / 2}
            width={m.width}
            height={m.height}
            fill={m.color}
            stroke={m.accentColor}
            strokeWidth={3}
            rx={4}
          />
        )
      )}

      {/* Start Gate & Finish Line */}
      <line
        x1={track.startArea.xMin - 24}
        y1={track.startArea.gateY}
        x2={track.startArea.xMax + 24}
        y2={track.startArea.gateY}
        stroke="#fbbf24"
        strokeWidth={12}
        strokeDasharray="24 14"
      />
      <line
        x1={32}
        y1={track.finishLineY}
        x2={worldWidth - 32}
        y2={track.finishLineY}
        stroke="#f8fafc"
        strokeWidth={18}
        strokeDasharray="26 26"
      />
    </svg>
  );
};
