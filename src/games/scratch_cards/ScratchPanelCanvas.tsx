import React, { useCallback, useEffect, useRef } from 'react';
import { ScratchPanelCell } from '../../types';
import { soundManager } from '../../services/sound';
import { ScratchSymbolGlyph } from './ScratchTicketArtwork';

interface ScratchPanelCanvasProps {
  cell: ScratchPanelCell;
  roundId: string;
  foilPrimary: string;
  foilSecondary: string;
  revealed: boolean;
  isSettled: boolean;
  skipAnimation: boolean;
  onReveal: (index: number) => void;
}

const REVEAL_THRESHOLD = 0.44;
const SAMPLE_GRID = 12;

export const ScratchPanelCanvas: React.FC<ScratchPanelCanvasProps> = ({
  cell,
  roundId,
  foilPrimary,
  foilSecondary,
  revealed,
  isSettled,
  skipAnimation,
  onReveal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const revealedRef = useRef(revealed);
  const lastSoundRef = useRef(0);
  const strokeCountRef = useRef(0);

  useEffect(() => {
    revealedRef.current = revealed;
  }, [revealed]);

  const paintFoil = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(80, Math.round(rect.width));
    const height = Math.max(80, Math.round(rect.height));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, width, height);

    if (revealedRef.current) return;

    // Metallic scratch foil gradient
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, foilPrimary);
    grad.addColorStop(0.5, '#fef3c7');
    grad.addColorStop(1, foilSecondary);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle luxury diagonal shimmer lines
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    for (let x = -height; x < width + height; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height, height);
      ctx.stroke();
    }

    // Center royal emblem stamp on foil
    ctx.fillStyle = 'rgba(10, 14, 23, 0.32)';
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.27, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = `700 ${Math.max(10, Math.round(width * 0.11))}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SCRATCH', width / 2, height / 2);
  }, [foilPrimary, foilSecondary]);

  // Repaint fresh foil whenever roundId changes
  useEffect(() => {
    strokeCountRef.current = 0;
    isDrawingRef.current = false;
    lastPosRef.current = null;
    paintFoil();
  }, [roundId, paintFoil]);

  // Clear foil when revealed externally (Reveal All or Skip Animation)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (revealed) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [revealed]);

  // Keep canvas sized crisply if viewport resizes before reveal
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!revealedRef.current && strokeCountRef.current === 0) {
        paintFoil();
      }
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [paintFoil]);

  const checkClearedRatio = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || revealedRef.current) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width === 0 || canvas.height === 0) return;

    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let cleared = 0;
    let total = 0;
    const stepX = Math.max(1, Math.floor(canvas.width / SAMPLE_GRID));
    const stepY = Math.max(1, Math.floor(canvas.height / SAMPLE_GRID));

    for (let y = Math.floor(stepY / 2); y < canvas.height; y += stepY) {
      for (let x = Math.floor(stepX / 2); x < canvas.width; x += stepX) {
        const alphaIdx = (y * canvas.width + x) * 4 + 3;
        total += 1;
        if (img[alphaIdx] < 80) cleared += 1;
      }
    }

    if (total > 0 && cleared / total >= REVEAL_THRESHOLD) {
      revealedRef.current = true;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      soundManager.playScratchPanelReveal(cell.isWinningCell);
      onReveal(cell.index);
    }
  }, [cell.index, cell.isWinningCell, onReveal]);

  const scratchAt = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas || revealedRef.current) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * canvas.width;
      const y = ((clientY - rect.top) / rect.height) * canvas.height;
      const radius = Math.max(14, Math.min(canvas.width, canvas.height) * 0.21);

      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = radius * 2;

      if (lastPosRef.current) {
        ctx.beginPath();
        ctx.moveTo(lastPosRef.current.x, lastPosRef.current.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      lastPosRef.current = { x, y };
      strokeCountRef.current += 1;

      const now = performance.now();
      if (now - lastSoundRef.current > 85) {
        lastSoundRef.current = now;
        soundManager.playScratchBrush();
      }

      if (strokeCountRef.current % 3 === 0) {
        checkClearedRatio();
      }
    },
    [checkClearedRatio]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (revealedRef.current) return;
    if (skipAnimation) {
      revealedRef.current = true;
      soundManager.playScratchPanelReveal(cell.isWinningCell);
      onReveal(cell.index);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    lastPosRef.current = null;
    scratchAt(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || revealedRef.current) return;
    scratchAt(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPosRef.current = null;
    checkClearedRatio();
  };

  const handleKeyReveal = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === 'Enter' || e.key === ' ') && !revealedRef.current) {
      e.preventDefault();
      revealedRef.current = true;
      soundManager.playScratchPanelReveal(cell.isWinningCell);
      onReveal(cell.index);
    }
  };

  const highlightWin = isSettled && cell.isWinningCell;

  return (
    <div
      ref={containerRef}
      role="button"
      tabIndex={revealed ? -1 : 0}
      aria-label={revealed ? `Revealed panel: ${cell.label}` : `Scratch panel ${cell.index + 1}`}
      onKeyDown={handleKeyReveal}
      className={`relative aspect-square rounded-xl overflow-hidden select-none border transition-all duration-300 ${
        highlightWin
          ? 'border-amber-300 bg-gradient-to-br from-amber-500/25 via-[#182235] to-amber-900/30 shadow-[0_0_24px_rgba(251,191,36,0.45)] animate-scratch-win'
          : revealed
            ? 'border-white/15 bg-gradient-to-br from-[#121a2a] to-[#0a0f1a]'
            : 'border-amber-400/35 bg-[#0f1624] shadow-inner'
      }`}
    >
      {/* Revealed Symbol Layer */}
      <div className="absolute inset-0 flex flex-col items-center justify-center p-1.5 text-center pointer-events-none">
        <ScratchSymbolGlyph
          symbolId={cell.symbolId}
          accentColor={cell.accentColor}
          label={cell.label}
          isBonusMultiplier={cell.isBonusMultiplier}
        />
        <span
          className={`mt-1 text-[10px] sm:text-xs font-bold leading-tight truncate max-w-full ${
            highlightWin ? 'text-amber-200' : 'text-slate-200'
          }`}
        >
          {cell.label}
        </span>
        {cell.sublabel && (
          <span className="text-[9px] uppercase tracking-wider text-slate-400 leading-none mt-0.5 truncate max-w-full">
            {cell.sublabel}
          </span>
        )}
      </div>

      {/* Interactive Scratch Foil Canvas */}
      {!revealed && (
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ touchAction: 'none' }}
          className="absolute inset-0 w-full h-full cursor-crosshair"
        />
      )}
    </div>
  );
};
