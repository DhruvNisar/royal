import React, { useEffect, useRef } from 'react';
import {
  MarbleCameraMode,
  MarbleId,
  MarbleLiveStanding,
  MarbleRacePhase,
} from '../../types';
import { MARBLE_PROFILES, PHYSICS_CONFIG } from './physicsConfig';
import {
  MarbleRaceEngine,
  RaceCompletionSummary,
  SimulationEvent,
} from './raceEngine';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface AmbientDot {
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
  phase: number;
}

interface RaceCanvasRendererProps {
  engine: MarbleRaceEngine | null;
  phase: MarbleRacePhase;
  cameraMode: MarbleCameraMode;
  zoom: number;
  selectedMarbles: MarbleId[];
  onHudTick: (standings: MarbleLiveStanding[], elapsedMs: number) => void;
  onSimEvents: (events: SimulationEvent[]) => void;
  onRaceComplete: (summary: RaceCompletionSummary) => void;
}

const MAX_PARTICLES = 140;
const HUD_EMIT_INTERVAL_MS = 125;

export const RaceCanvasRenderer: React.FC<RaceCanvasRendererProps> = ({
  engine,
  phase,
  cameraMode,
  zoom,
  selectedMarbles,
  onHudTick,
  onSimEvents,
  onRaceComplete,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Keep dynamic props in refs so the RAF loop never restarts mid-race
  const phaseRef = useRef(phase);
  const cameraModeRef = useRef(cameraMode);
  const zoomRef = useRef(zoom);
  const selectedRef = useRef(selectedMarbles);
  const onHudTickRef = useRef(onHudTick);
  const onSimEventsRef = useRef(onSimEvents);
  const onRaceCompleteRef = useRef(onRaceComplete);

  phaseRef.current = phase;
  cameraModeRef.current = cameraMode;
  zoomRef.current = zoom;
  selectedRef.current = selectedMarbles;
  onHudTickRef.current = onHudTick;
  onSimEventsRef.current = onSimEvents;
  onRaceCompleteRef.current = onRaceComplete;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !engine) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ResizeObserver cleanly adapts canvas buffer without touching physics state
    let viewWidth = Math.max(300, container.clientWidth);
    let viewHeight = Math.max(320, container.clientHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resizeCanvas = () => {
      if (!container || !canvas) return;
      viewWidth = Math.max(280, container.clientWidth);
      viewHeight = Math.max(300, container.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(viewWidth * dpr);
      canvas.height = Math.round(viewHeight * dpr);
    };
    resizeCanvas();

    const observer = new ResizeObserver(() => resizeCanvas());
    observer.observe(container);

    // Build deterministic decorative ambient dots for track theme (no Math.random)
    const ambientDots: AmbientDot[] = [];
    const dotCount = reducedMotion ? 16 : 48;
    for (let i = 0; i < dotCount; i++) {
      const h1 = ((i * 2654435761) >>> 0) / 4294967296;
      const h2 = (((i + 37) * 2246822519) >>> 0) / 4294967296;
      const h3 = (((i + 91) * 3266489917) >>> 0) / 4294967296;
      ambientDots.push({
        x: h1 * engine.track.worldWidth,
        y: h2 * engine.track.worldHeight,
        size: 1.5 + h3 * 3.2,
        speed: 0.3 + h3 * 1.1,
        alpha: 0.16 + h1 * 0.45,
        phase: h2 * Math.PI * 2,
      });
    }

    const particles: Particle[] = [];
    let finishFlashAlpha = 0;
    let gateOpenAnim = engine.gateOpen ? 1 : 0;

    // Camera state initialized near start area
    let camX = engine.track.worldWidth / 2;
    let camY = engine.track.startArea.y + 180;
    let camScale = 1;

    let accumulator = 0;
    let lastFrameTs = performance.now();
    let lastHudEmitTs = 0;
    let completionNotified = engine.isComplete;
    let rafId = 0;
    let particleSeed = 1337;

    const nextPseudo = () => {
      particleSeed = (particleSeed * 1664525 + 1013904223) >>> 0;
      return particleSeed / 4294967296;
    };

    const spawnParticles = (
      x: number,
      y: number,
      color: string,
      count: number,
      speedMag: number
    ) => {
      if (reducedMotion) return;
      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) particles.shift();
        const angle = nextPseudo() * Math.PI * 2;
        const sp = (0.35 + nextPseudo() * 0.9) * speedMag;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * sp,
          vy: Math.sin(angle) * sp - 0.6,
          life: 1,
          maxLife: 0.35 + nextPseudo() * 0.45,
          size: 2 + nextPseudo() * 3.5,
          color,
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastFrameTs = performance.now();
        accumulator = 0;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Emit initial standing snapshot immediately
    onHudTickRef.current(engine.getLiveStandings(), engine.elapsedMs);

    const drawMarble = (
      x: number,
      y: number,
      angle: number,
      marbleId: MarbleId,
      isSelected: boolean,
      pulse: number
    ) => {
      const profile = MARBLE_PROFILES[marbleId];
      const r = PHYSICS_CONFIG.MARBLE_RADIUS;

      // Selected marble golden beacon ring
      if (isSelected) {
        const ringR = r + 5 + Math.sin(pulse * 6) * 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.6;
        ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
        ctx.shadowBlur = 10;
        ctx.stroke();

        // Compact pointer chevron above marble
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(x, y - r - 9);
        ctx.lineTo(x - 5, y - r - 16);
        ctx.lineTo(x + 5, y - r - 16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Drop shadow & soft glow
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + 2, y + 3, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fill();

      // Main shaded gemstone body
      const grad = ctx.createRadialGradient(
        x - r * 0.32,
        y - r * 0.35,
        r * 0.12,
        x,
        y,
        r
      );
      grad.addColorStop(0, profile.secondaryColor);
      grad.addColorStop(0.55, profile.color);
      grad.addColorStop(1, '#090d16');

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Rotating inner swirl/stripe to clearly visualize real angular velocity
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, -0.55, 0.55);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, Math.PI - 0.4, Math.PI + 0.4);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // Outer specular rim
      ctx.beginPath();
      ctx.arc(x, y, r - 0.6, 0, Math.PI * 2);
      ctx.strokeStyle = isSelected ? '#fde68a' : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = isSelected ? 1.8 : 1.1;
      ctx.stroke();

      // Glossy top-left glint
      ctx.beginPath();
      ctx.ellipse(x - r * 0.34, y - r * 0.36, r * 0.28, r * 0.16, -0.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.fill();

      // Crisp marble jersey number (always upright for legibility)
      ctx.font = '800 10.5px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = profile.textColor;
      ctx.fillText(String(profile.number), x, y + 0.5);
      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const rawDt = now - lastFrameTs;
      lastFrameTs = now;
      const clampedDt = Math.min(Math.max(0, rawDt), PHYSICS_CONFIG.MAX_FRAME_DELTA_MS);

      const currentPhase = phaseRef.current;

      // Advance fixed-timestep Matter.js physics ONLY when actively racing (or gentle settle during countdown)
      if (currentPhase === 'racing' && !engine.isComplete) {
        if (!engine.gateOpen) {
          engine.openStartGate();
        }
        accumulator += clampedDt;
        let safetySteps = 0;
        while (accumulator >= PHYSICS_CONFIG.FIXED_TIMESTEP_MS && safetySteps < 4 && !engine.isComplete) {
          engine.stepFixed();
          accumulator -= PHYSICS_CONFIG.FIXED_TIMESTEP_MS;
          safetySteps += 1;
        }
      } else if (currentPhase === 'countdown' || currentPhase === 'betting_locked' || currentPhase === 'lobby') {
        // Keep rotators & movers visibly alive and let marbles settle softly on the start gate
        accumulator += clampedDt;
        let safetySteps = 0;
        while (accumulator >= PHYSICS_CONFIG.FIXED_TIMESTEP_MS && safetySteps < 2) {
          engine.stepFixed();
          accumulator -= PHYSICS_CONFIG.FIXED_TIMESTEP_MS;
          safetySteps += 1;
        }
      }

      // Process physics events into particles + audio callbacks
      const events = engine.drainEvents();
      if (events.length > 0) {
        for (const ev of events) {
          if (ev.type === 'collision' && (ev.intensity ?? 0) > 0.25) {
            spawnParticles(ev.x, ev.y, ev.color ?? '#fde68a', 4, 3.2 * (ev.intensity ?? 0.5));
          } else if (ev.type === 'boost') {
            spawnParticles(ev.x, ev.y, ev.color ?? '#38bdf8', 9, 4.4);
          } else if (ev.type === 'eliminated') {
            spawnParticles(ev.x, ev.y, '#ef4444', 18, 5.2);
          } else if (ev.type === 'finished') {
            finishFlashAlpha = 0.85;
            spawnParticles(ev.x, ev.y, '#fbbf24', 20, 5.5);
            spawnParticles(ev.x, ev.y, ev.color ?? '#ffffff', 12, 4.8);
          }
        }
        onSimEventsRef.current(events);
      }

      // Notify parent once race finishes
      if (engine.isComplete && !completionNotified) {
        completionNotified = true;
        const summary = engine.getCompletionSummary();
        onHudTickRef.current(summary.standings, summary.elapsedMs);
        onRaceCompleteRef.current(summary);
      } else if (now - lastHudEmitTs >= HUD_EMIT_INTERVAL_MS && currentPhase === 'racing') {
        lastHudEmitTs = now;
        onHudTickRef.current(engine.getLiveStandings(), engine.elapsedMs);
      }

      // Interpolation factor alpha (0..1)
      const alpha =
        currentPhase === 'finished' || engine.isComplete
          ? 1
          : Math.min(1, Math.max(0, accumulator / PHYSICS_CONFIG.FIXED_TIMESTEP_MS));

      if (engine.gateOpen && gateOpenAnim < 1) {
        gateOpenAnim = Math.min(1, gateOpenAnim + clampedDt / 260);
      }
      if (finishFlashAlpha > 0) {
        finishFlashAlpha = Math.max(0, finishFlashAlpha - clampedDt / 550);
      }

      // Compute camera target & zoom
      const track = engine.track;
      const mode = cameraModeRef.current;
      const userZoom = zoomRef.current;

      const baseScaleToWidth = (viewWidth - 20) / track.worldWidth;
      const overviewScale = Math.min(
        (viewWidth - 24) / track.worldWidth,
        (viewHeight - 24) / track.worldHeight
      );

      let targetScale = Math.max(0.42, Math.min(1.18, baseScaleToWidth * userZoom));
      let targetX = track.worldWidth / 2;
      let targetY = track.startArea.y + 220;

      if (mode === 'overview') {
        targetScale = overviewScale;
        targetX = track.worldWidth / 2;
        targetY = track.worldHeight / 2;
      } else {
        const activeMarbles = Array.from(engine.marbles.values()).filter(
          (m) => m.status === 'racing'
        );
        const sortedActive = [...activeMarbles].sort(
          (a, b) => b.body.position.y - a.body.position.y
        );

        const primaryPick = selectedRef.current[0];
        const pickedState = primaryPick ? engine.marbles.get(primaryPick) : undefined;

        if (currentPhase === 'finished' || engine.isComplete) {
          targetX = track.worldWidth / 2;
          targetY = track.finishLineY - 110;
        } else if (
          mode === 'selected' &&
          pickedState &&
          pickedState.status === 'racing'
        ) {
          targetX = pickedState.body.position.x;
          targetY = pickedState.body.position.y + 90;
        } else if (mode === 'leader' && sortedActive.length > 0) {
          targetX = sortedActive[0].body.position.x;
          targetY = sortedActive[0].body.position.y + 100;
        } else if (sortedActive.length > 0) {
          // Auto camera: intelligently track the front pack (weighted toward #1-#3)
          const pack = sortedActive.slice(0, 3);
          const avgX = pack.reduce((s, m) => s + m.body.position.x, 0) / pack.length;
          const leadY = sortedActive[0].body.position.y;
          const packY = pack.reduce((s, m) => s + m.body.position.y, 0) / pack.length;
          targetX = track.worldWidth * 0.5 * 0.55 + avgX * 0.45;
          targetY = leadY * 0.65 + packY * 0.35 + 100;
        } else if (engine.finishingOrder.length > 0) {
          targetX = track.worldWidth / 2;
          targetY = track.finishLineY - 120;
        }

        // Clamp camera bounds cleanly within the track
        const halfVisibleH = viewHeight / (2 * targetScale);
        const halfVisibleW = viewWidth / (2 * targetScale);
        targetY = Math.max(halfVisibleH - 40, Math.min(track.worldHeight - halfVisibleH + 60, targetY));
        if (halfVisibleW < track.worldWidth / 2) {
          targetX = Math.max(halfVisibleW, Math.min(track.worldWidth - halfVisibleW, targetX));
        } else {
          targetX = track.worldWidth / 2;
        }
      }

      const lerpFactor = Math.min(1, clampedDt * 0.0085);
      camX += (targetX - camX) * lerpFactor;
      camY += (targetY - camY) * lerpFactor;
      camScale += (targetScale - camScale) * Math.min(1, clampedDt * 0.01);

      // ==========================================
      // RENDER PASS
      // ==========================================
      const sec = now / 1000;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Screen-space backdrop gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, viewHeight);
      bgGrad.addColorStop(0, track.theme.bgTop);
      bgGrad.addColorStop(0.5, track.theme.bgMid);
      bgGrad.addColorStop(1, track.theme.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, viewWidth, viewHeight);

      // Apply world camera transform
      ctx.translate(viewWidth / 2, viewHeight / 2);
      ctx.scale(camScale, camScale);
      ctx.translate(-camX, -camY);

      // 1. Track Background Grid / Theme Atmosphere
      ctx.save();
      ctx.strokeStyle = track.theme.gridColor;
      ctx.lineWidth = 1;
      const gridStep = 80;
      for (let gx = 0; gx <= track.worldWidth; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, track.worldHeight);
        ctx.stroke();
      }
      for (let gy = 0; gy <= track.worldHeight; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(track.worldWidth, gy);
        ctx.stroke();
      }

      // Theme ambient particles (stars, snow, embers, candy sparkles, neon nodes)
      for (const dot of ambientDots) {
        let dy = dot.y;
        let dx = dot.x;
        if (!reducedMotion) {
          if (track.theme.ambientKind === 'snow') {
            dy = (dot.y + sec * 28 * dot.speed) % track.worldHeight;
            dx = dot.x + Math.sin(sec * 1.4 + dot.phase) * 18;
          } else if (track.theme.ambientKind === 'lava') {
            dy = (dot.y - sec * 32 * dot.speed + track.worldHeight * 10) % track.worldHeight;
            dx = dot.x + Math.cos(sec * 2 + dot.phase) * 10;
          } else if (track.theme.ambientKind === 'jungle') {
            dx = dot.x + Math.sin(sec + dot.phase) * 16;
            dy = dot.y + Math.cos(sec * 0.8 + dot.phase) * 12;
          }
        }
        ctx.beginPath();
        ctx.arc(dx, dy, dot.size, 0, Math.PI * 2);
        if (track.theme.ambientKind === 'snow') {
          ctx.fillStyle = `rgba(224, 242, 254, ${dot.alpha})`;
        } else if (track.theme.ambientKind === 'lava') {
          ctx.fillStyle = `rgba(251, 146, 60, ${dot.alpha * 1.1})`;
        } else if (track.theme.ambientKind === 'candy') {
          ctx.fillStyle = `rgba(244, 114, 182, ${dot.alpha})`;
        } else if (track.theme.ambientKind === 'jungle') {
          ctx.fillStyle = `rgba(163, 230, 53, ${dot.alpha})`;
        } else if (track.theme.ambientKind === 'neon') {
          ctx.fillStyle = `rgba(34, 211, 238, ${dot.alpha})`;
        } else {
          const twinkle = 0.5 + 0.5 * Math.sin(sec * 2.5 + dot.phase);
          ctx.fillStyle = `rgba(224, 231, 255, ${dot.alpha * twinkle})`;
        }
        ctx.fill();
      }
      ctx.restore();

      // 2. Gravity / Magnetic Force Zones (Space Circuit)
      for (const gz of track.gravityZones) {
        const left = gz.x - gz.width / 2;
        const top = gz.y - gz.height / 2;
        ctx.save();
        ctx.fillStyle = `${gz.color}1c`;
        ctx.strokeStyle = `${gz.color}70`;
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.fillRect(left, top, gz.width, gz.height);
        ctx.strokeRect(left, top, gz.width, gz.height);
        ctx.setLineDash([]);

        // Animated flux arrows
        ctx.strokeStyle = `${gz.color}88`;
        ctx.lineWidth = 2;
        const drift = reducedMotion ? 0 : (sec * 45) % 44;
        for (let fx = left + 55; fx < left + gz.width - 40; fx += 110) {
          for (let fy = top + 36; fy < top + gz.height - 30; fy += 72) {
            ctx.beginPath();
            if (Math.abs(gz.lateralForceX) > 0.0001) {
              const dir = Math.sign(gz.lateralForceX);
              const px = fx + dir * (drift - 22) * 0.6;
              ctx.moveTo(px - dir * 8, fy - 6);
              ctx.lineTo(px + dir * 6, fy);
              ctx.lineTo(px - dir * 8, fy + 6);
            } else {
              const dir = gz.gravityScaleY < 1 ? -1 : 1;
              const py = fy + dir * (drift - 22) * 0.6;
              ctx.moveTo(fx - 7, py - dir * 5);
              ctx.lineTo(fx, py + dir * 6);
              ctx.lineTo(fx + 7, py - dir * 5);
            }
            ctx.stroke();
          }
        }

        // Zone label pill
        ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = gz.color;
        ctx.textAlign = 'center';
        ctx.fillText(gz.label, gz.x, top + 22);
        ctx.restore();
      }

      // 3. Elimination Zones (Lava Pits, Ice Crevasses, Space Voids)
      for (const ez of track.eliminationZones) {
        const left = ez.x - ez.width / 2;
        const top = ez.y - ez.height / 2;
        ctx.save();
        const ezGrad = ctx.createLinearGradient(left, top, left, top + ez.height);
        if (ez.kind === 'lava_pit') {
          ezGrad.addColorStop(0, 'rgba(249, 115, 22, 0.38)');
          ezGrad.addColorStop(0.5, 'rgba(239, 68, 68, 0.68)');
          ezGrad.addColorStop(1, 'rgba(153, 27, 27, 0.85)');
        } else if (ez.kind === 'ice_crevasse') {
          ezGrad.addColorStop(0, 'rgba(14, 116, 144, 0.35)');
          ezGrad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
        } else {
          ezGrad.addColorStop(0, 'rgba(88, 28, 135, 0.45)');
          ezGrad.addColorStop(1, 'rgba(2, 6, 23, 0.92)');
        }
        ctx.fillStyle = ezGrad;
        ctx.fillRect(left, top, ez.width, ez.height);
        ctx.strokeStyle = ez.kind === 'lava_pit' ? '#fb923c' : '#f43f5e';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(left, top, ez.width, ez.height);

        ctx.font = '800 11px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = '#fecaca';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`⚠ ${ez.label}`, ez.x, ez.y);
        ctx.restore();
      }

      // 4. Boost / Spring Pads
      for (const bz of track.boostZones) {
        const left = bz.x - bz.width / 2;
        const top = bz.y - bz.height / 2;
        const pulse = 0.55 + 0.35 * Math.sin(sec * 7);
        ctx.save();
        ctx.fillStyle = `${bz.color}2e`;
        ctx.strokeStyle = bz.color;
        ctx.lineWidth = 2;
        ctx.fillRect(left, top, bz.width, bz.height);
        ctx.strokeRect(left, top, bz.width, bz.height);

        // Animated chevrons pointing in force direction
        const angle = Math.atan2(bz.forceY, bz.forceX);
        ctx.translate(bz.x, bz.y);
        ctx.rotate(angle);
        ctx.strokeStyle = bz.color;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2.6;
        for (let c = -1; c <= 1; c++) {
          const offset = c * 14 + (reducedMotion ? 0 : ((sec * 30) % 14) - 7);
          ctx.beginPath();
          ctx.moveTo(offset - 6, -7);
          ctx.lineTo(offset + 4, 0);
          ctx.lineTo(offset - 6, 7);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Checkpoints
      for (const cp of track.checkpoints) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([10, 10]);
        ctx.beginPath();
        ctx.moveTo(30, cp.y);
        ctx.lineTo(track.worldWidth - 30, cp.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fillRect(36, cp.y - 12, 118, 22);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(36, cp.y - 12, 118, 22);
        ctx.font = '700 10.5px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`CP${cp.index} · ${cp.label}`, 43, cp.y - 1);
        ctx.restore();
      }

      // 6. Checkered Finish Line
      ctx.save();
      const finY = track.finishLineY;
      const sq = 18;
      for (let fx = 28; fx < track.worldWidth - 28; fx += sq) {
        const colIdx = Math.floor((fx - 28) / sq);
        for (let row = 0; row < 2; row++) {
          ctx.fillStyle = (colIdx + row) % 2 === 0 ? '#f8fafc' : '#0f172a';
          ctx.fillRect(fx, finY - sq + row * sq, Math.min(sq, track.worldWidth - 28 - fx), sq);
        }
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3;
      ctx.strokeRect(28, finY - sq, track.worldWidth - 56, sq * 2);

      if (finishFlashAlpha > 0) {
        ctx.fillStyle = `rgba(251, 191, 36, ${finishFlashAlpha * 0.45})`;
        ctx.fillRect(28, finY - sq - 10, track.worldWidth - 56, sq * 2 + 20);
      }

      ctx.font = '900 14px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = '#fbbf24';
      ctx.textAlign = 'center';
      ctx.fillText('FINISH LINE', track.worldWidth / 2, finY + sq + 18);
      ctx.restore();

      // 7. Static Track Walls & Recovery Platforms
      for (const w of track.walls) {
        ctx.save();
        ctx.translate(w.x, w.y);
        ctx.rotate(w.angle);
        ctx.fillStyle = w.isRecovery ? '#064e3b' : track.theme.wallFill;
        ctx.strokeStyle = w.isRecovery ? '#34d399' : track.theme.wallStroke;
        ctx.lineWidth = w.isRecovery ? 2.4 : 2;
        ctx.beginPath();
        ctx.roundRect(-w.width / 2, -w.height / 2, w.width, w.height, 5);
        ctx.fill();
        ctx.stroke();

        // Top glossy highlight edge for tactile depth
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-w.width / 2 + 4, -w.height / 2 + 2.5);
        ctx.lineTo(w.width / 2 - 4, -w.height / 2 + 2.5);
        ctx.stroke();
        ctx.restore();
      }

      // 8. Bumpers / Pins
      for (const b of track.bumpers) {
        ctx.save();
        const bGrad = ctx.createRadialGradient(
          b.x - b.radius * 0.3,
          b.y - b.radius * 0.3,
          2,
          b.x,
          b.y,
          b.radius
        );
        bGrad.addColorStop(0, b.accentColor);
        bGrad.addColorStop(0.65, b.color);
        bGrad.addColorStop(1, '#090d16');

        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
        ctx.fillStyle = bGrad;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = b.accentColor;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * 0.42, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      // 9. Rotating Obstacles (Interpolated)
      for (const rot of engine.rotators) {
        const interpAngle = rot.prevAngle + (rot.angle - rot.prevAngle) * alpha;
        const blades = rot.def.blades ?? 1;
        ctx.save();
        ctx.translate(rot.def.x, rot.def.y);

        for (let i = 0; i < blades; i++) {
          ctx.save();
          ctx.rotate(interpAngle + (i * Math.PI) / blades);
          ctx.fillStyle = rot.def.color;
          ctx.strokeStyle = rot.def.accentColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(
            -rot.def.width / 2,
            -rot.def.height / 2,
            rot.def.width,
            rot.def.height,
            6
          );
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Center mechanical hub
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.strokeStyle = rot.def.accentColor;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      // 10. Moving Platforms / Rolling Logs (Interpolated)
      for (const mov of engine.movers) {
        const ix = mov.prevX + (mov.body.position.x - mov.prevX) * alpha;
        const iy = mov.prevY + (mov.body.position.y - mov.prevY) * alpha;

        // Subtle movement track rail
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(mov.def.originX - mov.def.axisX, mov.def.originY - mov.def.axisY);
        ctx.lineTo(mov.def.originX + mov.def.axisX, mov.def.originY + mov.def.axisY);
        ctx.stroke();
        ctx.setLineDash([]);

        if (mov.def.isCircle) {
          const rad = mov.def.radius ?? 24;
          ctx.translate(ix, iy);
          ctx.rotate(mov.body.angle);
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.fillStyle = mov.def.color;
          ctx.fill();
          ctx.strokeStyle = mov.def.accentColor;
          ctx.lineWidth = 2.5;
          ctx.stroke();
          // Rolling log spokes
          ctx.strokeStyle = 'rgba(255,255,255,0.3)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-rad + 4, 0);
          ctx.lineTo(rad - 4, 0);
          ctx.moveTo(0, -rad + 4);
          ctx.lineTo(0, rad - 4);
          ctx.stroke();
        } else {
          ctx.fillStyle = mov.def.color;
          ctx.strokeStyle = mov.def.accentColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(
            ix - mov.def.width / 2,
            iy - mov.def.height / 2,
            mov.def.width,
            mov.def.height,
            5
          );
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 11. Starting Gate (splits dramatically when opened)
      const gateWidth = track.startArea.xMax - track.startArea.xMin + 80;
      const gateCenterX = (track.startArea.xMin + track.startArea.xMax) / 2;
      const halfGate = gateWidth / 2;
      const splitOffset = gateOpenAnim * (halfGate + 24);
      if (gateOpenAnim < 0.98) {
        ctx.save();
        ctx.globalAlpha = 1 - gateOpenAnim * 0.85;
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.4;

        // Left gate wing
        ctx.beginPath();
        ctx.roundRect(
          gateCenterX - halfGate - splitOffset,
          track.startArea.gateY - 8,
          halfGate - 2,
          16,
          4
        );
        ctx.fill();
        ctx.stroke();

        // Right gate wing
        ctx.beginPath();
        ctx.roundRect(
          gateCenterX + 2 + splitOffset,
          track.startArea.gateY - 8,
          halfGate - 2,
          16,
          4
        );
        ctx.fill();
        ctx.stroke();

        ctx.font = '800 10px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'center';
        ctx.fillText('STARTING GATE', gateCenterX, track.startArea.gateY - 14);
        ctx.restore();
      }

      // 12. Marble Motion Trails
      for (const m of engine.marbles.values()) {
        if (m.status === 'eliminated' || m.trail.length < 2) continue;
        const profile = MARBLE_PROFILES[m.marbleId];
        ctx.save();
        for (let i = 1; i < m.trail.length; i++) {
          const p0 = m.trail[i - 1];
          const p1 = m.trail[i];
          const frac = i / m.trail.length;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = profile.color;
          ctx.globalAlpha = frac * 0.42;
          ctx.lineWidth = PHYSICS_CONFIG.MARBLE_RADIUS * 1.1 * frac;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      // 13. All Active & Finished Marbles (Smooth Interpolated Rendering)
      const selectedSet = new Set(selectedRef.current);
      for (const m of engine.marbles.values()) {
        if (m.status === 'eliminated') continue;
        const ix = m.prevX + (m.body.position.x - m.prevX) * alpha;
        const iy = m.prevY + (m.body.position.y - m.prevY) * alpha;
        const iAngle = m.prevAngle + (m.body.angle - m.prevAngle) * alpha;
        drawMarble(ix, iy, iAngle, m.marbleId, selectedSet.has(m.marbleId), sec);
      }

      // 14. Update & Render Particles
      const dtSec = clampedDt / 1000;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        p.life -= dtSec / p.maxLife;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [engine]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-[340px] overflow-hidden rounded-2xl bg-[#070b14]"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
};
