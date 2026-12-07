import Matter from 'matter-js';
import {
  MarbleId,
  MarbleLiveStanding,
  MarbleRacerStatus,
  MarbleTrackId,
} from '../../types';
import { MARBLE_IDS, MARBLE_PROFILES, PHYSICS_CONFIG } from './physicsConfig';
import { createSeededRng } from './seededRng';
import {
  MARBLE_TRACKS,
  TrackDefinition,
  TrackMoverDef,
  TrackRotatorDef,
} from './trackBuilder';

export interface MarbleBodyState {
  marbleId: MarbleId;
  body: Matter.Body;
  prevX: number;
  prevY: number;
  prevAngle: number;
  status: MarbleRacerStatus;
  checkpointIndex: number;
  finishTimeMs: number | null;
  eliminatedAtMs: number | null;
  stuckMs: number;
  maxReachedY: number;
  trail: Array<{ x: number; y: number }>;
  lastBoostAtMs: number;
}

export interface RotatorRuntime {
  def: TrackRotatorDef;
  bodies: Matter.Body[];
  angle: number;
  prevAngle: number;
}

export interface MoverRuntime {
  def: TrackMoverDef;
  body: Matter.Body;
  prevX: number;
  prevY: number;
  phaseOffset: number;
}

export interface SimulationEvent {
  type: 'collision' | 'boost' | 'checkpoint' | 'eliminated' | 'finished' | 'gate_open';
  x: number;
  y: number;
  marbleId?: MarbleId;
  color?: string;
  intensity?: number;
}

export interface RaceCompletionSummary {
  voided: boolean;
  voidReason?: string;
  finishingOrder: MarbleId[];
  finishingTimesMs: Record<string, number>;
  eliminatedMarbles: MarbleId[];
  photoFinishGapMs: number | null;
  elapsedMs: number;
  standings: MarbleLiveStanding[];
}

export class MarbleRaceEngine {
  public readonly track: TrackDefinition;
  public readonly seed: string;
  public readonly engine: Matter.Engine;
  public readonly world: Matter.World;

  public marbles: Map<MarbleId, MarbleBodyState> = new Map();
  public rotators: RotatorRuntime[] = [];
  public movers: MoverRuntime[] = [];
  public startGateBody: Matter.Body;
  public gateOpen: boolean = false;
  public elapsedMs: number = 0;
  public stepCount: number = 0;
  public isComplete: boolean = false;
  public isVoided: boolean = false;
  public voidReason: string | undefined;

  public finishingOrder: MarbleId[] = [];
  public finishingTimesMs: Record<string, number> = {};
  public eliminatedMarbles: MarbleId[] = [];
  public pendingEvents: SimulationEvent[] = [];

  private prevRankMap: Map<MarbleId, number> = new Map();
  private thirdPlaceFinishMs: number | null = null;
  private rng: ReturnType<typeof createSeededRng>;
  private recordTrails: boolean;

  constructor(trackId: MarbleTrackId, seed: string, options?: { recordTrails?: boolean }) {
    this.track = MARBLE_TRACKS[trackId];
    this.seed = seed;
    this.recordTrails = options?.recordTrails ?? true;
    this.rng = createSeededRng(`${trackId}:${seed}`);

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: PHYSICS_CONFIG.GRAVITY_Y, scale: 0.001 },
      positionIterations: PHYSICS_CONFIG.POSITION_ITERATIONS,
      velocityIterations: PHYSICS_CONFIG.VELOCITY_ITERATIONS,
      constraintIterations: PHYSICS_CONFIG.CONSTRAINT_ITERATIONS,
    });
    this.world = this.engine.world;

    // 1. Build Static Track Walls
    const staticBodies: Matter.Body[] = [];
    for (const w of this.track.walls) {
      const mat = PHYSICS_CONFIG.SURFACES[w.surface];
      const body = Matter.Bodies.rectangle(w.x, w.y, w.width, w.height, {
        isStatic: true,
        angle: w.angle,
        friction: mat.friction,
        restitution: mat.restitution,
        label: `wall:${w.surface}:${w.id}`,
      });
      staticBodies.push(body);
    }

    // 2. Build Bumpers / Pins
    for (const b of this.track.bumpers) {
      const body = Matter.Bodies.circle(b.x, b.y, b.radius, {
        isStatic: true,
        restitution: b.restitution,
        friction: 0.01,
        label: `bumper:${b.id}`,
      });
      staticBodies.push(body);
    }

    // 3. Build Starting Gate (solid horizontal bar holding all 8 marbles cleanly until GO)
    const gateWidth = this.track.startArea.xMax - this.track.startArea.xMin + 80;
    const gateCenterX = (this.track.startArea.xMin + this.track.startArea.xMax) / 2;
    this.startGateBody = Matter.Bodies.rectangle(
      gateCenterX,
      this.track.startArea.gateY,
      gateWidth,
      16,
      {
        isStatic: true,
        friction: 0.02,
        restitution: 0.2,
        label: 'start_gate',
      }
    );
    staticBodies.push(this.startGateBody);

    Matter.Composite.add(this.world, staticBodies);

    // 4. Build Rotating Obstacles (with seeded initial phase for reproducible variance)
    for (const r of this.track.rotators) {
      const startAngle = r.initialAngle + this.rng.range(-0.6, 0.6);
      const blades = r.blades ?? 1;
      const bodies: Matter.Body[] = [];
      for (let i = 0; i < blades; i++) {
        const bladeAngle = startAngle + (i * Math.PI) / blades;
        const bar = Matter.Bodies.rectangle(r.x, r.y, r.width, r.height, {
          isStatic: true,
          angle: bladeAngle,
          restitution: 0.72,
          friction: 0.02,
          label: `rotator:${r.id}`,
        });
        bodies.push(bar);
      }
      Matter.Composite.add(this.world, bodies);
      this.rotators.push({
        def: r,
        bodies,
        angle: startAngle,
        prevAngle: startAngle,
      });
    }

    // 5. Build Moving Obstacles / Rolling Logs
    for (const m of this.track.movers) {
      const phaseOffset = m.phase + this.rng.range(0, Math.PI * 2);
      const startX = m.originX + Math.sin(phaseOffset) * m.axisX;
      const startY = m.originY + Math.cos(phaseOffset) * m.axisY;
      const mat = PHYSICS_CONFIG.SURFACES[m.surface];
      const body = m.isCircle
        ? Matter.Bodies.circle(startX, startY, m.radius ?? 24, {
            isStatic: true,
            friction: mat.friction,
            restitution: Math.max(0.65, mat.restitution),
            label: `mover:${m.id}`,
          })
        : Matter.Bodies.rectangle(startX, startY, m.width, m.height, {
            isStatic: true,
            friction: mat.friction,
            restitution: mat.restitution,
            label: `mover:${m.id}`,
          });
      Matter.Composite.add(this.world, body);
      this.movers.push({
        def: m,
        body,
        prevX: startX,
        prevY: startY,
        phaseOffset,
      });
    }

    // 6. Spawn all 8 Marbles in seeded shuffled starting gate slots
    const shuffledOrder = this.rng.shuffle(MARBLE_IDS);
    const span = this.track.startArea.xMax - this.track.startArea.xMin;
    const slotSpacing = span / (shuffledOrder.length - 1);

    shuffledOrder.forEach((marbleId, slotIdx) => {
      const profile = MARBLE_PROFILES[marbleId];
      // Slight deterministic jitter so stacked collisions vary naturally by seed
      const jitterX = this.rng.range(-4.5, 4.5);
      const jitterY = this.rng.range(-12, 4);
      const x = this.track.startArea.xMin + slotIdx * slotSpacing + jitterX;
      const y = this.track.startArea.y + jitterY;

      const body = Matter.Bodies.circle(x, y, PHYSICS_CONFIG.MARBLE_RADIUS, {
        density: PHYSICS_CONFIG.BASE_DENSITY * profile.physics.densityMultiplier,
        restitution: profile.physics.restitution,
        friction: profile.physics.friction,
        frictionAir: profile.physics.frictionAir,
        frictionStatic: 0.08,
        slop: 0.02,
        label: `marble:${marbleId}`,
      });

      Matter.Composite.add(this.world, body);
      this.marbles.set(marbleId, {
        marbleId,
        body,
        prevX: x,
        prevY: y,
        prevAngle: 0,
        status: 'racing',
        checkpointIndex: 0,
        finishTimeMs: null,
        eliminatedAtMs: null,
        stuckMs: 0,
        maxReachedY: y,
        trail: [],
        lastBoostAtMs: -1000,
      });
      this.prevRankMap.set(marbleId, slotIdx + 1);
    });

    // 7. Wire Matter.js Collision Listener for collision particles & audio events
    Matter.Events.on(this.engine, 'collisionStart', (evt) => {
      if (!this.gateOpen) return;
      for (const pair of evt.pairs) {
        const { bodyA, bodyB } = pair;
        const aIsMarble = bodyA.label.startsWith('marble:');
        const bIsMarble = bodyB.label.startsWith('marble:');
        if (!aIsMarble && !bIsMarble) continue;

        const rvx = bodyA.velocity.x - bodyB.velocity.x;
        const rvy = bodyA.velocity.y - bodyB.velocity.y;
        const impactSpeed = Math.hypot(rvx, rvy);
        if (impactSpeed < 2.8) continue;

        const marbleBody = aIsMarble ? bodyA : bodyB;
        const mId = marbleBody.label.slice(7) as MarbleId;
        const intensity = Math.min(1, (impactSpeed - 2.4) / 11);
        const contact = pair.collision.supports[0] ?? marbleBody.position;
        if (this.pendingEvents.length < 48) {
          this.pendingEvents.push({
            type: 'collision',
            x: contact.x,
            y: contact.y,
            marbleId: mId,
            color: MARBLE_PROFILES[mId]?.secondaryColor ?? '#fbbf24',
            intensity,
          });
        }
      }
    });
  }

  public openStartGate(): void {
    if (this.gateOpen) return;
    this.gateOpen = true;
    Matter.Composite.remove(this.world, this.startGateBody);
    // Tiny deterministic release impulse so marbles immediately begin rolling cleanly
    for (const m of this.marbles.values()) {
      Matter.Body.setVelocity(m.body, {
        x: this.rng.range(-0.35, 0.35),
        y: 0.45 + this.rng.range(0, 0.25),
      });
    }
    this.pendingEvents.push({
      type: 'gate_open',
      x: this.track.worldWidth / 2,
      y: this.track.startArea.gateY,
    });
  }

  /** Advance exactly ONE deterministic 60Hz fixed physics step. */
  public stepFixed(): void {
    if (this.isComplete) return;
    const dt = PHYSICS_CONFIG.FIXED_TIMESTEP_MS;

    // 1. Snapshot previous transforms for smooth render interpolation
    for (const m of this.marbles.values()) {
      m.prevX = m.body.position.x;
      m.prevY = m.body.position.y;
      m.prevAngle = m.body.angle;
    }
    for (const rot of this.rotators) {
      rot.prevAngle = rot.angle;
    }
    for (const mov of this.movers) {
      mov.prevX = mov.body.position.x;
      mov.prevY = mov.body.position.y;
    }

    // 2. Update kinematic rotating obstacles
    for (const rot of this.rotators) {
      rot.angle += rot.def.angularSpeed;
      const blades = rot.bodies.length;
      for (let i = 0; i < blades; i++) {
        const bladeAngle = rot.angle + (i * Math.PI) / blades;
        Matter.Body.setAngle(rot.bodies[i], bladeAngle);
        Matter.Body.setAngularVelocity(rot.bodies[i], rot.def.angularSpeed);
      }
    }

    // 3. Update kinematic moving platforms / rolling logs
    const elapsedSec = (this.stepCount * dt) / 1000;
    for (const mov of this.movers) {
      const t = elapsedSec * mov.def.speed + mov.phaseOffset;
      const nextX = mov.def.originX + Math.sin(t) * mov.def.axisX;
      const nextY = mov.def.originY + Math.cos(t) * mov.def.axisY;
      const vx = nextX - mov.body.position.x;
      const vy = nextY - mov.body.position.y;
      Matter.Body.setVelocity(mov.body, { x: vx, y: vy });
      Matter.Body.setPosition(mov.body, { x: nextX, y: nextY });
      if (mov.def.isCircle) {
        Matter.Body.setAngle(mov.body, mov.body.angle + vx * 0.045);
      }
    }

    // 4. Apply physical per-marble forces (boost pads, REAL gravity zones, mild slope traction, anti-stuck)
    if (this.gateOpen) {
      for (const m of this.marbles.values()) {
        if (m.status !== 'racing') continue;
        const pos = m.body.position;
        const vel = m.body.velocity;
        const speed = Math.hypot(vel.x, vel.y);
        const profile = MARBLE_PROFILES[m.marbleId];

        // Genuine subtle slope acceleration/traction profile
        if (speed > 0.6 && speed < 14 && vel.y > 0) {
          const drive = (profile.physics.slopeAccelBonus - 1) * 0.0022 * m.body.mass;
          if (drive > 0) {
            Matter.Body.applyForce(m.body, pos, {
              x: (vel.x / speed) * drive * 0.5,
              y: (vel.y / speed) * drive,
            });
          }
        }

        // Ice grip stabilization on Ice Mountain
        if (this.track.id === 'ice_mountain' && profile.physics.iceGripFactor > 1.0 && Math.abs(vel.x) > 3) {
          const damp = (profile.physics.iceGripFactor - 1.0) * 0.0007 * m.body.mass;
          Matter.Body.applyForce(m.body, pos, { x: -Math.sign(vel.x) * damp, y: 0 });
        }

        // Speed-boost pads & spring pads
        for (const bz of this.track.boostZones) {
          const inX = Math.abs(pos.x - bz.x) <= bz.width / 2 + PHYSICS_CONFIG.MARBLE_RADIUS * 0.5;
          const inY = Math.abs(pos.y - bz.y) <= bz.height / 2 + PHYSICS_CONFIG.MARBLE_RADIUS * 0.5;
          if (inX && inY) {
            Matter.Body.applyForce(m.body, pos, {
              x: bz.forceX * m.body.mass,
              y: bz.forceY * m.body.mass,
            });
            if (this.elapsedMs - m.lastBoostAtMs > 420) {
              m.lastBoostAtMs = this.elapsedMs;
              this.pendingEvents.push({
                type: 'boost',
                x: pos.x,
                y: pos.y,
                marbleId: m.marbleId,
                color: bz.color,
              });
            }
          }
        }

        // REAL Physics Gravity & Magnetic Zones (Space Circuit)
        for (const gz of this.track.gravityZones) {
          const inX = Math.abs(pos.x - gz.x) <= gz.width / 2;
          const inY = Math.abs(pos.y - gz.y) <= gz.height / 2;
          if (inX && inY) {
            // Matter.js applies gravity force = mass * gravity.y * gravity.scale
            const normalG = m.body.mass * PHYSICS_CONFIG.GRAVITY_Y * 0.001;
            const deltaY = normalG * (gz.gravityScaleY - 1);
            Matter.Body.applyForce(m.body, pos, {
              x: gz.lateralForceX * m.body.mass,
              y: deltaY,
            });
          }
        }

        // Anti-stuck detection (gentle deterministic nudge if dead-centered on a pin/corner)
        if (speed < PHYSICS_CONFIG.STUCK_SPEED_THRESHOLD) {
          m.stuckMs += dt;
          if (m.stuckMs >= PHYSICS_CONFIG.STUCK_TIMEOUT_MS) {
            const nudgeDir = pos.x < this.track.worldWidth / 2 ? 1 : -1;
            Matter.Body.applyForce(m.body, pos, {
              x: nudgeDir * PHYSICS_CONFIG.STUCK_NUDGE_FORCE * m.body.mass,
              y: -0.004 * m.body.mass,
            });
            m.stuckMs = PHYSICS_CONFIG.STUCK_TIMEOUT_MS * 0.55;
          }
        } else {
          m.stuckMs = 0;
        }
      }
    }

    // 5. Step Matter.js Rigid-Body Physics Engine
    Matter.Engine.update(this.engine, dt);
    this.stepCount += 1;
    if (this.gateOpen) {
      this.elapsedMs += dt;
    }

    // 6. Clamp peak velocity + detect checkpoints, eliminations, finish line & trails
    if (this.gateOpen) {
      for (const m of this.marbles.values()) {
        if (m.status !== 'racing') continue;
        const pos = m.body.position;
        const vel = m.body.velocity;
        const speed = Math.hypot(vel.x, vel.y);

        if (speed > PHYSICS_CONFIG.MAX_SPEED) {
          const scale = PHYSICS_CONFIG.MAX_SPEED / speed;
          Matter.Body.setVelocity(m.body, { x: vel.x * scale, y: vel.y * scale });
        }

        if (pos.y > m.maxReachedY) {
          m.maxReachedY = pos.y;
        }

        // Record visual trail points (capped at 18 for crisp performance)
        if (this.recordTrails && this.stepCount % 2 === 0) {
          m.trail.push({ x: pos.x, y: pos.y });
          if (m.trail.length > 18) {
            m.trail.shift();
          }
        }

        // Checkpoint detection (ordered progression)
        for (const cp of this.track.checkpoints) {
          if (cp.index > m.checkpointIndex && pos.y >= cp.y) {
            m.checkpointIndex = cp.index;
            this.pendingEvents.push({
              type: 'checkpoint',
              x: pos.x,
              y: pos.y,
              marbleId: m.marbleId,
              color: MARBLE_PROFILES[m.marbleId].color,
            });
          }
        }

        // Explicit Elimination Zone detection (never eliminates just for leaving camera!)
        let hitElimination = false;
        for (const ez of this.track.eliminationZones) {
          const inX = Math.abs(pos.x - ez.x) <= ez.width / 2;
          const inY = Math.abs(pos.y - ez.y) <= ez.height / 2;
          if (inX && inY) {
            hitElimination = true;
            break;
          }
        }
        // Or fell strictly outside physical world bounds below bottom safety margin
        if (
          hitElimination ||
          pos.y > this.track.worldHeight + 120 ||
          pos.x < -120 ||
          pos.x > this.track.worldWidth + 120
        ) {
          m.status = 'eliminated';
          m.eliminatedAtMs = this.elapsedMs;
          this.eliminatedMarbles.push(m.marbleId);
          Matter.Composite.remove(this.world, m.body);
          this.pendingEvents.push({
            type: 'eliminated',
            x: pos.x,
            y: pos.y,
            marbleId: m.marbleId,
            color: MARBLE_PROFILES[m.marbleId].color,
          });
          continue;
        }

        // Finish-line detection
        if (pos.y >= this.track.finishLineY) {
          m.status = 'finished';
          m.checkpointIndex = this.track.checkpoints.length;
          // Interpolate sub-tick crossing time for crisp millisecond photo-finish precision
          const dy = pos.y - m.prevY;
          const frac = dy > 0.0001 ? Math.max(0, Math.min(1, (this.track.finishLineY - m.prevY) / dy)) : 1;
          const exactMs = Math.round(this.elapsedMs - dt + frac * dt);
          m.finishTimeMs = exactMs;
          this.finishingOrder.push(m.marbleId);
          this.finishingTimesMs[m.marbleId] = exactMs;

          if (this.finishingOrder.length === 3 && this.thirdPlaceFinishMs === null) {
            this.thirdPlaceFinishMs = this.elapsedMs;
          }

          this.pendingEvents.push({
            type: 'finished',
            x: pos.x,
            y: this.track.finishLineY,
            marbleId: m.marbleId,
            color: MARBLE_PROFILES[m.marbleId].color,
          });
        }
      }

      // Check race completion criteria
      let racingCount = 0;
      for (const m of this.marbles.values()) {
        if (m.status === 'racing') racingCount += 1;
      }

      if (racingCount === 0) {
        this.isComplete = true;
        if (this.finishingOrder.length === 0) {
          this.isVoided = true;
          this.voidReason = 'All 8 marbles were eliminated before crossing the finish line.';
        }
      } else if (
        this.thirdPlaceFinishMs !== null &&
        this.elapsedMs - this.thirdPlaceFinishMs >= PHYSICS_CONFIG.POST_PODIUM_GRACE_MS
      ) {
        // Podium is already officially decided and trailing marbles had generous grace time
        this.isComplete = true;
      } else if (this.elapsedMs >= PHYSICS_CONFIG.MAX_RACE_DURATION_MS) {
        this.isComplete = true;
        if (this.finishingOrder.length === 0) {
          // NEVER award a win simply because a timer expired!
          this.isVoided = true;
          this.voidReason = 'Race timed out before any marble crossed the finish line. All wagers refunded.';
        }
      }
    }
  }

  public drainEvents(): SimulationEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const copy = this.pendingEvents;
    this.pendingEvents = [];
    return copy;
  }

  /** Computes exact live rankings from physical finish order + checkpoints + course progress. */
  public getLiveStandings(): MarbleLiveStanding[] {
    const startY = this.track.startArea.gateY;
    const totalDist = Math.max(1, this.track.finishLineY - startY);
    const totalCheckpoints = this.track.checkpoints.length;

    const entries = Array.from(this.marbles.values()).map((m) => {
      const profile = MARBLE_PROFILES[m.marbleId];
      const rawProgress =
        m.status === 'finished'
          ? 100
          : Math.max(0, Math.min(99.5, ((m.body.position.y - startY) / totalDist) * 100));
      const speed =
        m.status === 'racing' ? Math.hypot(m.body.velocity.x, m.body.velocity.y) : 0;

      return {
        m,
        profile,
        progressPct: rawProgress,
        speed,
      };
    });

    entries.sort((a, b) => {
      // 1. Finished marbles always rank first by exact finishing order
      const aFin = a.m.status === 'finished';
      const bFin = b.m.status === 'finished';
      if (aFin && bFin) {
        return (a.m.finishTimeMs ?? 0) - (b.m.finishTimeMs ?? 0);
      }
      if (aFin) return -1;
      if (bFin) return 1;

      // 2. Racing marbles rank ahead of eliminated marbles
      const aElim = a.m.status === 'eliminated';
      const bElim = b.m.status === 'eliminated';
      if (aElim && !bElim) return 1;
      if (!aElim && bElim) return -1;
      if (aElim && bElim) {
        // Eliminated later / further down the course ranks higher among eliminated
        return b.m.maxReachedY - a.m.maxReachedY;
      }

      // 3. Active racers: higher checkpoint, then deeper Y coordinate
      if (b.m.checkpointIndex !== a.m.checkpointIndex) {
        return b.m.checkpointIndex - a.m.checkpointIndex;
      }
      return b.m.body.position.y - a.m.body.position.y;
    });

    return entries.map((item, idx) => {
      const position = idx + 1;
      const prevPos = this.prevRankMap.get(item.m.marbleId) ?? position;
      const rankDelta = prevPos - position;
      this.prevRankMap.set(item.m.marbleId, position);

      return {
        marbleId: item.m.marbleId,
        number: item.profile.number,
        name: item.profile.name,
        color: item.profile.color,
        position,
        previousPosition: prevPos,
        rankDelta,
        checkpointIndex: item.m.checkpointIndex,
        totalCheckpoints,
        progressPct: item.progressPct,
        status: item.m.status,
        finishTimeMs: item.m.finishTimeMs,
        speed: item.speed,
      };
    });
  }

  public getCompletionSummary(): RaceCompletionSummary {
    const standings = this.getLiveStandings();
    let photoFinishGapMs: number | null = null;
    if (this.finishingOrder.length >= 2) {
      const t1 = this.finishingTimesMs[this.finishingOrder[0]];
      const t2 = this.finishingTimesMs[this.finishingOrder[1]];
      if (typeof t1 === 'number' && typeof t2 === 'number') {
        const gap = Math.max(0, t2 - t1);
        if (gap <= PHYSICS_CONFIG.PHOTO_FINISH_GAP_MS) {
          photoFinishGapMs = gap;
        }
      }
    }

    return {
      voided: this.isVoided,
      voidReason: this.voidReason,
      finishingOrder: [...this.finishingOrder],
      finishingTimesMs: { ...this.finishingTimesMs },
      eliminatedMarbles: [...this.eliminatedMarbles],
      photoFinishGapMs,
      elapsedMs: Math.round(this.elapsedMs),
      standings,
    };
  }

  /** Run complete race headlessly at full speed (used for odds calibration & automated tests). */
  public runToCompletionHeadless(): RaceCompletionSummary {
    this.openStartGate();
    const maxSteps = Math.ceil(PHYSICS_CONFIG.MAX_RACE_DURATION_MS / PHYSICS_CONFIG.FIXED_TIMESTEP_MS) + 120;
    for (let i = 0; i < maxSteps && !this.isComplete; i++) {
      this.stepFixed();
      if (this.pendingEvents.length > 0) this.pendingEvents = [];
    }
    return this.getCompletionSummary();
  }

  public dispose(): void {
    Matter.Events.off(this.engine, 'collisionStart');
    Matter.World.clear(this.world, false);
    Matter.Engine.clear(this.engine);
    this.marbles.clear();
    this.rotators = [];
    this.movers = [];
    this.pendingEvents = [];
  }
}
