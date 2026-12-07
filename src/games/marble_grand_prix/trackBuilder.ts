import { MarbleTrackId } from '../../types';
import { PHYSICS_CONFIG } from './physicsConfig';

export type TrackSurfaceType = keyof typeof PHYSICS_CONFIG.SURFACES;

export interface TrackWallDef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number; // radians
  surface: TrackSurfaceType;
  label?: string;
  isRecovery?: boolean;
}

export interface TrackBumperDef {
  id: string;
  x: number;
  y: number;
  radius: number;
  restitution: number;
  color: string;
  accentColor: string;
  kind: 'neon_bumper' | 'snow_bumper' | 'lava_bumper' | 'asteroid_peg' | 'wood_post' | 'candy_pin';
}

export interface TrackRotatorDef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angularSpeed: number; // radians per fixed step
  initialAngle: number;
  blades?: 1 | 2; // 1 = single bar/hammer, 2 = cross wheel
  color: string;
  accentColor: string;
  kind: 'gate' | 'hammer' | 'barrier' | 'candy_wheel' | 'swing_log';
}

export interface TrackMoverDef {
  id: string;
  originX: number;
  originY: number;
  width: number;
  height: number;
  axisX: number; // amplitude X
  axisY: number; // amplitude Y
  speed: number; // radians per second
  phase: number;
  isCircle?: boolean;
  radius?: number;
  surface: TrackSurfaceType;
  color: string;
  accentColor: string;
  kind: 'platform' | 'gate' | 'rolling_log' | 'barrier';
}

export interface TrackBoostZoneDef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  forceX: number;
  forceY: number;
  color: string;
  kind: 'speed_pad' | 'spring_pad';
}

export interface TrackGravityZoneDef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Net force adjustment applied per tick (gx, gy relative to normal gravity) */
  gravityScaleY: number;
  lateralForceX: number;
  label: string;
  color: string;
}

export interface TrackEliminationZoneDef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  kind: 'lava_pit' | 'ice_crevasse' | 'space_void';
}

export interface TrackCheckpointDef {
  index: number; // 1..N
  y: number;
  label: string;
}

export interface TrackThemePalette {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  gridColor: string;
  wallFill: string;
  wallStroke: string;
  wallGlow: string;
  accentPrimary: string;
  accentSecondary: string;
  ambientKind: 'neon' | 'snow' | 'lava' | 'space' | 'jungle' | 'candy';
}

export interface TrackDefinition {
  id: MarbleTrackId;
  name: string;
  tagline: string;
  difficulty: 'Medium' | 'Medium-Hard' | 'Hard' | 'Easy-Medium';
  lengthMeters: number;
  expectedDurationLabel: string;
  description: string;
  worldWidth: number;
  worldHeight: number;
  startArea: {
    xMin: number;
    xMax: number;
    y: number;
    gateY: number;
  };
  finishLineY: number;
  theme: TrackThemePalette;
  walls: TrackWallDef[];
  bumpers: TrackBumperDef[];
  rotators: TrackRotatorDef[];
  movers: TrackMoverDef[];
  boostZones: TrackBoostZoneDef[];
  gravityZones: TrackGravityZoneDef[];
  eliminationZones: TrackEliminationZoneDef[];
  checkpoints: TrackCheckpointDef[];
}

export const TRACK_ORDER: readonly MarbleTrackId[] = [
  'neon_city',
  'ice_mountain',
  'lava_run',
  'space_circuit',
  'jungle_rush',
  'candy_kingdom',
] as const;

/** Helper: builds a curved arc from multiple short angled wall segments */
function createCurvedArcWalls(
  prefix: string,
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
  segments: number,
  thickness: number,
  surface: TrackSurfaceType
): TrackWallDef[] {
  const walls: TrackWallDef[] = [];
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;
  const step = (endRad - startRad) / segments;
  for (let i = 0; i < segments; i++) {
    const a1 = startRad + i * step;
    const a2 = a1 + step;
    const x1 = cx + Math.cos(a1) * radius;
    const y1 = cy + Math.sin(a1) * radius;
    const x2 = cx + Math.cos(a2) * radius;
    const y2 = cy + Math.sin(a2) * radius;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const len = Math.hypot(x2 - x1, y2 - y1) + 4;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    walls.push({
      id: `${prefix}_${i}`,
      x: mx,
      y: my,
      width: len,
      height: thickness,
      angle,
      surface,
    });
  }
  return walls;
}

/** Shared outer boundary walls + funnel into finish chute so marbles stay cleanly in course */
function createCourseFrame(
  worldWidth: number,
  worldHeight: number,
  finishLineY: number,
  surface: TrackSurfaceType
): TrackWallDef[] {
  const wallT = 28;
  return [
    // Left & right full boundaries
    { id: 'bound_left', x: wallT / 2, y: worldHeight / 2, width: wallT, height: worldHeight, angle: 0, surface },
    { id: 'bound_right', x: worldWidth - wallT / 2, y: worldHeight / 2, width: wallT, height: worldHeight, angle: 0, surface },
    // Top cap
    { id: 'bound_top', x: worldWidth / 2, y: 12, width: worldWidth, height: 24, angle: 0, surface },
    // Bottom catch basin below finish line
    { id: 'bound_bottom', x: worldWidth / 2, y: worldHeight - 16, width: worldWidth, height: 32, angle: 0, surface },
    // Finish chute funnels guiding all lanes cleanly over finish sensor
    { id: 'finish_funnel_l', x: 170, y: finishLineY - 125, width: 340, height: 22, angle: 0.36, surface },
    { id: 'finish_funnel_r', x: worldWidth - 170, y: finishLineY - 125, width: 340, height: 22, angle: -0.36, surface },
  ];
}

function createPinGrid(
  prefix: string,
  centerX: number,
  startY: number,
  rows: number,
  cols: number,
  spacingX: number,
  spacingY: number,
  radius: number,
  restitution: number,
  color: string,
  accentColor: string,
  kind: TrackBumperDef['kind']
): TrackBumperDef[] {
  const pins: TrackBumperDef[] = [];
  for (let r = 0; r < rows; r++) {
    const count = r % 2 === 0 ? cols : cols - 1;
    const rowWidth = (count - 1) * spacingX;
    for (let c = 0; c < count; c++) {
      pins.push({
        id: `${prefix}_${r}_${c}`,
        x: centerX - rowWidth / 2 + c * spacingX,
        y: startY + r * spacingY,
        radius,
        restitution,
        color,
        accentColor,
        kind,
      });
    }
  }
  return pins;
}

// ============================================================================
// MAP 1: NEON CITY
// ============================================================================
const NEON_CITY_TRACK: TrackDefinition = {
  id: 'neon_city',
  name: 'Neon City',
  tagline: 'Cyber Boulevard · Boost Pads & Rotating Gates',
  difficulty: 'Medium',
  lengthMeters: 320,
  expectedDurationLabel: '18–26 sec',
  description:
    'Futuristic illuminated metropolis featuring turbo speed-boost pads, twin rotating neon gates, curved parabolic chicane walls, bouncing synth bumpers, and a tight central neon tunnel.',
  worldWidth: 1000,
  worldHeight: 3250,
  startArea: { xMin: 180, xMax: 820, y: 120, gateY: 168 },
  finishLineY: 3090,
  theme: {
    bgTop: '#060a17',
    bgMid: '#0b1026',
    bgBottom: '#130921',
    gridColor: 'rgba(56, 189, 248, 0.08)',
    wallFill: '#111b36',
    wallStroke: '#38bdf8',
    wallGlow: 'rgba(56, 189, 248, 0.45)',
    accentPrimary: '#22d3ee',
    accentSecondary: '#f472b6',
    ambientKind: 'neon',
  },
  walls: [
    ...createCourseFrame(1000, 3250, 3090, 'neon'),
    // Opening funnel into split boulevard
    { id: 'nc_open_l', x: 210, y: 270, width: 320, height: 18, angle: 0.25, surface: 'neon' },
    { id: 'nc_open_r', x: 790, y: 270, width: 320, height: 18, angle: -0.25, surface: 'neon' },
    // Split path central wedge
    { id: 'nc_split_l', x: 435, y: 540, width: 170, height: 18, angle: -0.58, surface: 'neon' },
    { id: 'nc_split_r', x: 565, y: 540, width: 170, height: 18, angle: 0.58, surface: 'neon' },
    // Outer neon switchback ramps
    { id: 'nc_ramp_1', x: 250, y: 840, width: 430, height: 20, angle: 0.28, surface: 'neon' },
    { id: 'nc_ramp_2', x: 750, y: 1060, width: 430, height: 20, angle: -0.28, surface: 'neon' },
    // Curved parabolic bowl walls
    ...createCurvedArcWalls('nc_curve_l', 310, 1340, 220, 115, 165, 5, 18, 'neon'),
    ...createCurvedArcWalls('nc_curve_r', 690, 1340, 220, 15, 65, 5, 18, 'neon'),
    // Narrow neon tunnel walls (center chute)
    { id: 'nc_tun_in_l', x: 250, y: 1620, width: 320, height: 18, angle: 0.34, surface: 'neon' },
    { id: 'nc_tun_in_r', x: 750, y: 1620, width: 320, height: 18, angle: -0.34, surface: 'neon' },
    { id: 'nc_tun_l', x: 418, y: 1810, width: 18, height: 250, angle: 0, surface: 'neon' },
    { id: 'nc_tun_r', x: 582, y: 1810, width: 18, height: 250, angle: 0, surface: 'neon' },
    // Post-tunnel split ramps
    { id: 'nc_post_l', x: 260, y: 2220, width: 440, height: 20, angle: 0.24, surface: 'neon' },
    { id: 'nc_post_r', x: 740, y: 2470, width: 440, height: 20, angle: -0.24, surface: 'neon' },
    // Recovery shelf below rotating gates
    { id: 'nc_rec', x: 500, y: 2770, width: 220, height: 16, angle: 0.08, surface: 'neon', isRecovery: true },
  ],
  bumpers: [
    ...createPinGrid('nc_pin_top', 500, 390, 2, 5, 135, 85, 16, 0.92, '#ec4899', '#fbcfe8', 'neon_bumper'),
    { id: 'nc_b1', x: 240, y: 690, radius: 22, restitution: 0.98, color: '#22d3ee', accentColor: '#cffafe', kind: 'neon_bumper' },
    { id: 'nc_b2', x: 760, y: 690, radius: 22, restitution: 0.98, color: '#22d3ee', accentColor: '#cffafe', kind: 'neon_bumper' },
    { id: 'nc_b3', x: 500, y: 1410, radius: 26, restitution: 1.0, color: '#f43f5e', accentColor: '#fecdd3', kind: 'neon_bumper' },
    ...createPinGrid('nc_pin_low', 500, 2020, 2, 4, 150, 90, 17, 0.95, '#38bdf8', '#e0f2fe', 'neon_bumper'),
    { id: 'nc_b4', x: 340, y: 2660, radius: 24, restitution: 0.96, color: '#a855f7', accentColor: '#f3e8ff', kind: 'neon_bumper' },
    { id: 'nc_b5', x: 660, y: 2660, radius: 24, restitution: 0.96, color: '#a855f7', accentColor: '#f3e8ff', kind: 'neon_bumper' },
  ],
  rotators: [
    { id: 'nc_rot_1', x: 310, y: 1180, width: 170, height: 16, angularSpeed: 0.042, initialAngle: 0.3, blades: 2, color: '#06b6d4', accentColor: '#a5f3fc', kind: 'gate' },
    { id: 'nc_rot_2', x: 690, y: 1180, width: 170, height: 16, angularSpeed: -0.042, initialAngle: 1.1, blades: 2, color: '#ec4899', accentColor: '#fbcfe8', kind: 'gate' },
    { id: 'nc_rot_3', x: 500, y: 2350, width: 200, height: 16, angularSpeed: 0.05, initialAngle: 0, blades: 2, color: '#38bdf8', accentColor: '#bae6fd', kind: 'gate' },
  ],
  movers: [
    { id: 'nc_mov_1', originX: 500, originY: 960, width: 150, height: 16, axisX: 165, axisY: 0, speed: 1.9, phase: 0, surface: 'neon', color: '#f472b6', accentColor: '#fbcfe8', kind: 'platform' },
    { id: 'nc_mov_2', originX: 500, originY: 2860, width: 145, height: 16, axisX: 175, axisY: 0, speed: 2.2, phase: 1.4, surface: 'neon', color: '#22d3ee', accentColor: '#cffafe', kind: 'gate' },
  ],
  boostZones: [
    { id: 'nc_boost_1', x: 240, y: 805, width: 130, height: 34, forceX: 0.008, forceY: 0.006, color: '#22d3ee', kind: 'speed_pad' },
    { id: 'nc_boost_2', x: 760, y: 1025, width: 130, height: 34, forceX: -0.008, forceY: 0.006, color: '#ec4899', kind: 'speed_pad' },
    { id: 'nc_boost_3', x: 500, y: 1820, width: 120, height: 48, forceX: 0, forceY: 0.011, color: '#38bdf8', kind: 'speed_pad' },
    { id: 'nc_boost_4', x: 500, y: 2940, width: 190, height: 40, forceX: 0, forceY: 0.009, color: '#22d3ee', kind: 'speed_pad' },
  ],
  gravityZones: [],
  eliminationZones: [],
  checkpoints: [
    { index: 1, y: 580, label: 'Neon Split' },
    { index: 2, y: 1120, label: 'Cyber Gates' },
    { index: 3, y: 1780, label: 'Hyper Tunnel' },
    { index: 4, y: 2350, label: 'Synth Cross' },
    { index: 5, y: 2820, label: 'Final Sprint' },
  ],
};

// ============================================================================
// MAP 2: ICE MOUNTAIN
// ============================================================================
const ICE_MOUNTAIN_TRACK: TrackDefinition = {
  id: 'ice_mountain',
  name: 'Ice Mountain',
  tagline: 'Glacial Slopes · Low Friction & Narrow Bridges',
  difficulty: 'Medium-Hard',
  lengthMeters: 335,
  expectedDurationLabel: '19–28 sec',
  description:
    'Frozen alpine descent with ultra-low friction glacial slopes, long sliding momentum switchbacks, snow bumpers, narrow bridges, a catchable snow recovery shelf, and a side glacial crevasse.',
  worldWidth: 1000,
  worldHeight: 3350,
  startArea: { xMin: 170, xMax: 830, y: 120, gateY: 168 },
  finishLineY: 3190,
  theme: {
    bgTop: '#061224',
    bgMid: '#0c213d',
    bgBottom: '#08182e',
    gridColor: 'rgba(186, 230, 253, 0.08)',
    wallFill: '#163554',
    wallStroke: '#7dd3fc',
    wallGlow: 'rgba(125, 211, 252, 0.4)',
    accentPrimary: '#bae6fd',
    accentSecondary: '#38bdf8',
    ambientKind: 'snow',
  },
  walls: [
    ...createCourseFrame(1000, 3350, 3190, 'ice'),
    // Steep opening glacier slopes
    { id: 'im_s1', x: 290, y: 360, width: 520, height: 20, angle: 0.29, surface: 'ice' },
    { id: 'im_s2', x: 710, y: 650, width: 520, height: 20, angle: -0.29, surface: 'ice' },
    { id: 'im_s3', x: 290, y: 950, width: 500, height: 20, angle: 0.27, surface: 'ice' },
    // Narrow ice bridge left + right with center gap
    { id: 'im_br_l', x: 230, y: 1320, width: 330, height: 18, angle: 0.16, surface: 'ice' },
    { id: 'im_br_r', x: 770, y: 1320, width: 330, height: 18, angle: -0.16, surface: 'ice' },
    // Connected recovery snow deck beneath bridge gap!
    { id: 'im_recovery', x: 500, y: 1510, width: 320, height: 18, angle: 0.14, surface: 'standard', isRecovery: true },
    // Twin steep downhill ice chutes
    { id: 'im_chute_l', x: 250, y: 1840, width: 430, height: 20, angle: 0.36, surface: 'ice' },
    { id: 'im_chute_r', x: 750, y: 2090, width: 430, height: 20, angle: -0.36, surface: 'ice' },
    // Slippery curved glacier basin
    ...createCurvedArcWalls('im_arc_l', 330, 2360, 210, 105, 160, 5, 18, 'ice'),
    ...createCurvedArcWalls('im_arc_r', 670, 2360, 210, 20, 75, 5, 18, 'ice'),
    // Final steep downhill sprint ramps
    { id: 'im_fin_l', x: 260, y: 2770, width: 410, height: 20, angle: 0.31, surface: 'ice' },
    { id: 'im_fin_r', x: 740, y: 2920, width: 410, height: 20, angle: -0.31, surface: 'ice' },
  ],
  bumpers: [
    { id: 'im_sb1', x: 640, y: 420, radius: 22, restitution: 0.78, color: '#e0f2fe', accentColor: '#38bdf8', kind: 'snow_bumper' },
    { id: 'im_sb2', x: 350, y: 710, radius: 22, restitution: 0.78, color: '#e0f2fe', accentColor: '#38bdf8', kind: 'snow_bumper' },
    ...createPinGrid('im_snow_pins', 500, 1130, 2, 5, 150, 82, 16, 0.75, '#bae6fd', '#ffffff', 'snow_bumper'),
    { id: 'im_sb3', x: 500, y: 1960, radius: 26, restitution: 0.85, color: '#7dd3fc', accentColor: '#f0f9ff', kind: 'snow_bumper' },
    ...createPinGrid('im_low_pins', 500, 2540, 2, 4, 155, 85, 17, 0.8, '#e0f2fe', '#38bdf8', 'snow_bumper'),
  ],
  rotators: [
    { id: 'im_rot1', x: 500, y: 1710, width: 190, height: 15, angularSpeed: 0.036, initialAngle: 0.5, blades: 2, color: '#7dd3fc', accentColor: '#f0f9ff', kind: 'gate' },
    { id: 'im_rot2', x: 500, y: 2360, width: 185, height: 15, angularSpeed: -0.04, initialAngle: 0, blades: 2, color: '#38bdf8', accentColor: '#e0f2fe', kind: 'gate' },
  ],
  movers: [
    { id: 'im_mov1', originX: 500, originY: 1320, width: 150, height: 16, axisX: 110, axisY: 0, speed: 1.7, phase: 0, surface: 'ice', color: '#bae6fd', accentColor: '#0284c7', kind: 'platform' },
    { id: 'im_mov2', originX: 500, originY: 2220, width: 160, height: 16, axisX: 170, axisY: 0, speed: 2.0, phase: 2.1, surface: 'ice', color: '#7dd3fc', accentColor: '#e0f2fe', kind: 'platform' },
  ],
  boostZones: [
    { id: 'im_b1', x: 260, y: 325, width: 120, height: 30, forceX: 0.005, forceY: 0.005, color: '#7dd3fc', kind: 'speed_pad' },
    { id: 'im_b2', x: 740, y: 615, width: 120, height: 30, forceX: -0.005, forceY: 0.005, color: '#7dd3fc', kind: 'speed_pad' },
  ],
  gravityZones: [],
  eliminationZones: [
    // Deep glacial crevasse pocket on far right edge mid-course (avoidable via bridge/recovery)
    { id: 'im_crev_1', x: 925, y: 1585, width: 88, height: 42, label: 'Glacial Crevasse', kind: 'ice_crevasse' },
  ],
  checkpoints: [
    { index: 1, y: 620, label: 'Upper Glacier' },
    { index: 2, y: 1320, label: 'Ice Bridge' },
    { index: 3, y: 1940, label: 'Avalanche Chute' },
    { index: 4, y: 2450, label: 'Frost Basin' },
    { index: 5, y: 2940, label: 'Summit Plunge' },
  ],
};

// ============================================================================
// MAP 3: LAVA RUN
// ============================================================================
const LAVA_RUN_TRACK: TrackDefinition = {
  id: 'lava_run',
  name: 'Lava Run',
  tagline: 'Volcanic Gauntlet · Hammers & Elimination Pits',
  difficulty: 'Hard',
  lengthMeters: 345,
  expectedDurationLabel: '20–30 sec',
  description:
    'High-stakes volcanic obstacle course with rotating magma hammers, sliding obsidian gates, bouncing basalt launch pads, split volcanic forks, and real lava elimination pits.',
  worldWidth: 1000,
  worldHeight: 3450,
  startArea: { xMin: 180, xMax: 820, y: 120, gateY: 168 },
  finishLineY: 3290,
  theme: {
    bgTop: '#160706',
    bgMid: '#240b08',
    bgBottom: '#1a0605',
    gridColor: 'rgba(249, 115, 22, 0.08)',
    wallFill: '#2c1411',
    wallStroke: '#f97316',
    wallGlow: 'rgba(249, 115, 22, 0.48)',
    accentPrimary: '#fb923c',
    accentSecondary: '#ef4444',
    ambientKind: 'lava',
  },
  walls: [
    ...createCourseFrame(1000, 3450, 3290, 'lava_rock'),
    // Opening volcanic funnel
    { id: 'lr_open_l', x: 220, y: 310, width: 340, height: 20, angle: 0.28, surface: 'lava_rock' },
    { id: 'lr_open_r', x: 780, y: 310, width: 340, height: 20, angle: -0.28, surface: 'lava_rock' },
    // Split volcanic forks guiding around central magma pit 1
    { id: 'lr_fork_l', x: 350, y: 690, width: 230, height: 20, angle: -0.45, surface: 'lava_rock' },
    { id: 'lr_fork_r', x: 650, y: 690, width: 230, height: 20, angle: 0.45, surface: 'lava_rock' },
    { id: 'lr_side_l', x: 180, y: 970, width: 280, height: 20, angle: 0.34, surface: 'lava_rock' },
    { id: 'lr_side_r', x: 820, y: 970, width: 280, height: 20, angle: -0.34, surface: 'lava_rock' },
    // Hammer hall angled basalt shelves
    { id: 'lr_shelf_1', x: 270, y: 1380, width: 410, height: 20, angle: 0.25, surface: 'lava_rock' },
    { id: 'lr_shelf_2', x: 730, y: 1650, width: 410, height: 20, angle: -0.25, surface: 'lava_rock' },
    // Bouncing recovery bridge over Pit 2
    { id: 'lr_rec_1', x: 500, y: 2020, width: 260, height: 18, angle: -0.1, surface: 'candy_bouncy', isRecovery: true },
    // Lower caldera switchback
    { id: 'lr_low_l', x: 240, y: 2380, width: 420, height: 20, angle: 0.3, surface: 'lava_rock' },
    { id: 'lr_low_r', x: 760, y: 2640, width: 420, height: 20, angle: -0.3, surface: 'lava_rock' },
    { id: 'lr_exit_l', x: 280, y: 2980, width: 350, height: 20, angle: 0.26, surface: 'lava_rock' },
    { id: 'lr_exit_r', x: 720, y: 2980, width: 350, height: 20, angle: -0.26, surface: 'lava_rock' },
  ],
  bumpers: [
    ...createPinGrid('lr_pins1', 500, 470, 2, 4, 155, 85, 17, 0.92, '#f97316', '#fed7aa', 'lava_bumper'),
    { id: 'lr_b1', x: 310, y: 1180, radius: 22, restitution: 1.0, color: '#ef4444', accentColor: '#fecaca', kind: 'lava_bumper' },
    { id: 'lr_b2', x: 690, y: 1180, radius: 22, restitution: 1.0, color: '#ef4444', accentColor: '#fecaca', kind: 'lava_bumper' },
    { id: 'lr_b3', x: 260, y: 2150, radius: 24, restitution: 1.02, color: '#fb923c', accentColor: '#fef3c7', kind: 'lava_bumper' },
    { id: 'lr_b4', x: 740, y: 2150, radius: 24, restitution: 1.02, color: '#fb923c', accentColor: '#fef3c7', kind: 'lava_bumper' },
    ...createPinGrid('lr_pins2', 500, 2790, 2, 4, 145, 78, 16, 0.9, '#ea580c', '#ffedd5', 'lava_bumper'),
  ],
  rotators: [
    { id: 'lr_ham1', x: 500, y: 1210, width: 210, height: 18, angularSpeed: 0.052, initialAngle: 0, blades: 1, color: '#dc2626', accentColor: '#fde047', kind: 'hammer' },
    { id: 'lr_ham2', x: 500, y: 1840, width: 215, height: 18, angularSpeed: -0.056, initialAngle: 1.2, blades: 1, color: '#ea580c', accentColor: '#fde047', kind: 'hammer' },
    { id: 'lr_ham3', x: 500, y: 2510, width: 205, height: 18, angularSpeed: 0.054, initialAngle: 0.7, blades: 2, color: '#ef4444', accentColor: '#fed7aa', kind: 'hammer' },
  ],
  movers: [
    { id: 'lr_gate1', originX: 500, originY: 1520, width: 165, height: 18, axisX: 190, axisY: 0, speed: 2.3, phase: 0, surface: 'lava_rock', color: '#fb923c', accentColor: '#fef08a', kind: 'gate' },
    { id: 'lr_gate2', originX: 500, originY: 2260, width: 155, height: 18, axisX: 185, axisY: 0, speed: 2.5, phase: 1.8, surface: 'lava_rock', color: '#ef4444', accentColor: '#fecaca', kind: 'gate' },
  ],
  boostZones: [
    { id: 'lr_sp1', x: 500, y: 1995, width: 220, height: 24, forceX: 0, forceY: -0.011, color: '#fbbf24', kind: 'spring_pad' },
    { id: 'lr_sp2', x: 500, y: 3120, width: 180, height: 36, forceX: 0, forceY: 0.01, color: '#f97316', kind: 'speed_pad' },
  ],
  gravityZones: [],
  eliminationZones: [
    // Two real magma pits positioned as avoidable hazards
    { id: 'lr_pit_1', x: 500, y: 890, width: 108, height: 42, label: 'Magma Pit', kind: 'lava_pit' },
    { id: 'lr_pit_2', x: 96, y: 2140, width: 92, height: 44, label: 'Caldera Vent', kind: 'lava_pit' },
  ],
  checkpoints: [
    { index: 1, y: 640, label: 'Obsidian Fork' },
    { index: 2, y: 1240, label: 'Magma Hammer' },
    { index: 3, y: 1920, label: 'Basalt Bounce' },
    { index: 4, y: 2520, label: 'Caldera Cross' },
    { index: 5, y: 3020, label: 'Ember Gate' },
  ],
};

// ============================================================================
// MAP 4: SPACE CIRCUIT
// ============================================================================
const SPACE_CIRCUIT_TRACK: TrackDefinition = {
  id: 'space_circuit',
  name: 'Space Circuit',
  tagline: 'Orbital Physics · Real Gravity & Magnetic Zones',
  difficulty: 'Medium-Hard',
  lengthMeters: 330,
  expectedDurationLabel: '20–29 sec',
  description:
    'Zero-atmosphere orbital grand prix featuring REAL low-gravity anti-grav chambers and lateral magnetic-drift fields that physically alter marble trajectories, alongside curved orbital rings and rotating plasma barriers.',
  worldWidth: 1000,
  worldHeight: 3300,
  startArea: { xMin: 180, xMax: 820, y: 120, gateY: 168 },
  finishLineY: 3140,
  theme: {
    bgTop: '#030510',
    bgMid: '#090b24',
    bgBottom: '#050717',
    gridColor: 'rgba(129, 140, 248, 0.08)',
    wallFill: '#141838',
    wallStroke: '#818cf8',
    wallGlow: 'rgba(129, 140, 248, 0.45)',
    accentPrimary: '#a78bfa',
    accentSecondary: '#38bdf8',
    ambientKind: 'space',
  },
  walls: [
    ...createCourseFrame(1000, 3300, 3140, 'space_metal'),
    // Curved orbital launch arcs
    ...createCurvedArcWalls('sc_arc_1l', 280, 380, 220, 110, 165, 5, 18, 'space_metal'),
    ...createCurvedArcWalls('sc_arc_1r', 720, 380, 220, 15, 70, 5, 18, 'space_metal'),
    // Slanted orbital deck
    { id: 'sc_d1', x: 290, y: 800, width: 470, height: 18, angle: 0.24, surface: 'space_metal' },
    { id: 'sc_d2', x: 710, y: 1120, width: 470, height: 18, angle: -0.24, surface: 'space_metal' },
    // Curved magnetic chamber bowls
    ...createCurvedArcWalls('sc_mag_l', 340, 1520, 240, 100, 165, 6, 18, 'space_metal'),
    ...createCurvedArcWalls('sc_mag_r', 660, 1520, 240, 15, 80, 6, 18, 'space_metal'),
    // Lower shuttle ramps
    { id: 'sc_d3', x: 250, y: 2050, width: 430, height: 18, angle: 0.28, surface: 'space_metal' },
    { id: 'sc_d4', x: 750, y: 2330, width: 430, height: 18, angle: -0.28, surface: 'space_metal' },
    // Orbit recovery ring
    { id: 'sc_rec', x: 500, y: 2660, width: 290, height: 16, angle: 0.12, surface: 'space_metal', isRecovery: true },
    { id: 'sc_fin_l', x: 250, y: 2880, width: 360, height: 18, angle: 0.3, surface: 'space_metal' },
    { id: 'sc_fin_r', x: 750, y: 2880, width: 360, height: 18, angle: -0.3, surface: 'space_metal' },
  ],
  bumpers: [
    ...createPinGrid('sc_ast1', 500, 560, 2, 4, 150, 88, 17, 0.9, '#818cf8', '#e0e7ff', 'asteroid_peg'),
    { id: 'sc_p1', x: 500, y: 1450, radius: 28, restitution: 0.98, color: '#c084fc', accentColor: '#f3e8ff', kind: 'asteroid_peg' },
    { id: 'sc_p2', x: 320, y: 1660, radius: 20, restitution: 0.94, color: '#38bdf8', accentColor: '#e0f2fe', kind: 'asteroid_peg' },
    { id: 'sc_p3', x: 680, y: 1660, radius: 20, restitution: 0.94, color: '#38bdf8', accentColor: '#e0f2fe', kind: 'asteroid_peg' },
    ...createPinGrid('sc_ast2', 500, 2460, 2, 4, 155, 85, 16, 0.92, '#a78bfa', '#ede9fe', 'asteroid_peg'),
  ],
  rotators: [
    { id: 'sc_rot1', x: 500, y: 960, width: 210, height: 15, angularSpeed: 0.044, initialAngle: 0.2, blades: 2, color: '#a855f7', accentColor: '#f3e8ff', kind: 'barrier' },
    { id: 'sc_rot2', x: 350, y: 1860, width: 165, height: 15, angularSpeed: -0.048, initialAngle: 0.9, blades: 2, color: '#38bdf8', accentColor: '#e0f2fe', kind: 'barrier' },
    { id: 'sc_rot3', x: 650, y: 1860, width: 165, height: 15, angularSpeed: 0.048, initialAngle: 0.1, blades: 2, color: '#38bdf8', accentColor: '#e0f2fe', kind: 'barrier' },
  ],
  movers: [
    { id: 'sc_shut1', originX: 500, originY: 1270, width: 170, height: 16, axisX: 200, axisY: 0, speed: 1.8, phase: 0.4, surface: 'space_metal', color: '#818cf8', accentColor: '#e0e7ff', kind: 'platform' },
    { id: 'sc_shut2', originX: 500, originY: 2200, width: 160, height: 16, axisX: 185, axisY: 32, speed: 2.0, phase: 1.7, surface: 'space_metal', color: '#c084fc', accentColor: '#f3e8ff', kind: 'platform' },
  ],
  boostZones: [
    { id: 'sc_warp1', x: 500, y: 2980, width: 210, height: 38, forceX: 0, forceY: 0.011, color: '#818cf8', kind: 'speed_pad' },
  ],
  gravityZones: [
    // Real Low-Gravity Chamber (0.38x vertical gravity + mild rightward magnetic drift)
    { id: 'sc_gz1', x: 500, y: 1460, width: 760, height: 330, gravityScaleY: 0.38, lateralForceX: 0.00045, label: 'LOW-G MAGNETIC FIELD', color: 'rgba(139, 92, 246, 0.18)' },
    // Real High-Gravity Hyper-Drive Zone (1.45x gravity + slight leftward pull)
    { id: 'sc_gz2', x: 500, y: 2340, width: 760, height: 280, gravityScaleY: 1.45, lateralForceX: -0.0004, label: 'HIGH-G HYPER-WELL', color: 'rgba(56, 189, 248, 0.16)' },
  ],
  eliminationZones: [
    { id: 'sc_void1', x: 922, y: 1960, width: 88, height: 44, label: 'Deep Space Rift', kind: 'space_void' },
  ],
  checkpoints: [
    { index: 1, y: 660, label: 'Orbital Launch' },
    { index: 2, y: 1180, label: 'Plasma Gate' },
    { index: 3, y: 1680, label: 'Low-G Field' },
    { index: 4, y: 2340, label: 'Hyper-Well' },
    { index: 5, y: 2880, label: 'Warp Finish' },
  ],
};

// ============================================================================
// MAP 5: JUNGLE RUSH
// ============================================================================
const JUNGLE_RUSH_TRACK: TrackDefinition = {
  id: 'jungle_rush',
  name: 'Jungle Rush',
  tagline: 'Temple Canopy · Swinging Logs & Wooden Bridges',
  difficulty: 'Medium',
  lengthMeters: 335,
  expectedDurationLabel: '20–29 sec',
  description:
    'Ancient rainforest temple course with uneven wooden bridges, swinging pendulum log barriers, moving rolling timber logs, a narrow mossy temple tunnel, and a waterfall plunge to the finish.',
  worldWidth: 1000,
  worldHeight: 3350,
  startArea: { xMin: 180, xMax: 820, y: 120, gateY: 168 },
  finishLineY: 3190,
  theme: {
    bgTop: '#06150e',
    bgMid: '#0b2417',
    bgBottom: '#071710',
    gridColor: 'rgba(52, 211, 153, 0.07)',
    wallFill: '#3b2414',
    wallStroke: '#34d399',
    wallGlow: 'rgba(52, 211, 153, 0.35)',
    accentPrimary: '#34d399',
    accentSecondary: '#d97706',
    ambientKind: 'jungle',
  },
  walls: [
    ...createCourseFrame(1000, 3350, 3190, 'wood'),
    // Uneven wooden plank bridge sequence (stepped slopes)
    { id: 'jr_w1', x: 240, y: 340, width: 390, height: 20, angle: 0.23, surface: 'wood' },
    { id: 'jr_w2', x: 740, y: 580, width: 420, height: 20, angle: -0.27, surface: 'wood' },
    { id: 'jr_w3', x: 280, y: 860, width: 430, height: 20, angle: 0.22, surface: 'wood' },
    // Bamboo recovery terrace
    { id: 'jr_rec', x: 640, y: 1120, width: 340, height: 18, angle: -0.19, surface: 'wood', isRecovery: true },
    // Narrow jungle temple tunnel
    { id: 'jr_tin_l', x: 240, y: 1470, width: 330, height: 20, angle: 0.36, surface: 'wood' },
    { id: 'jr_tin_r', x: 760, y: 1470, width: 330, height: 20, angle: -0.36, surface: 'wood' },
    { id: 'jr_tun_l', x: 422, y: 1690, width: 20, height: 270, angle: 0, surface: 'wood' },
    { id: 'jr_tun_r', x: 578, y: 1690, width: 20, height: 270, angle: 0, surface: 'wood' },
    // Uneven jungle canopy ramps
    { id: 'jr_r1', x: 250, y: 2090, width: 410, height: 20, angle: 0.29, surface: 'wood' },
    { id: 'jr_r2', x: 750, y: 2370, width: 410, height: 20, angle: -0.26, surface: 'wood' },
    { id: 'jr_r3', x: 270, y: 2680, width: 430, height: 20, angle: 0.25, surface: 'wood' },
    { id: 'jr_r4', x: 730, y: 2920, width: 390, height: 20, angle: -0.28, surface: 'wood' },
  ],
  bumpers: [
    ...createPinGrid('jr_posts1', 500, 1260, 2, 4, 160, 82, 16, 0.72, '#92400e', '#fde68a', 'wood_post'),
    { id: 'jr_p1', x: 300, y: 1920, radius: 22, restitution: 0.78, color: '#059669', accentColor: '#a7f3d0', kind: 'wood_post' },
    { id: 'jr_p2', x: 700, y: 1920, radius: 22, restitution: 0.78, color: '#059669', accentColor: '#a7f3d0', kind: 'wood_post' },
    ...createPinGrid('jr_posts2', 500, 2500, 2, 4, 155, 84, 16, 0.76, '#b45309', '#fef3c7', 'wood_post'),
  ],
  rotators: [
    { id: 'jr_swing1', x: 500, y: 720, width: 205, height: 18, angularSpeed: 0.038, initialAngle: 0.4, blades: 1, color: '#b45309', accentColor: '#fde68a', kind: 'swing_log' },
    { id: 'jr_swing2', x: 500, y: 2230, width: 210, height: 18, angularSpeed: -0.044, initialAngle: 1.5, blades: 2, color: '#92400e', accentColor: '#a7f3d0', kind: 'swing_log' },
  ],
  movers: [
    // Rolling circular timber logs sweeping across the course!
    { id: 'jr_log1', originX: 500, originY: 1010, width: 48, height: 48, isCircle: true, radius: 24, axisX: 220, axisY: 0, speed: 2.1, phase: 0, surface: 'wood', color: '#78350f', accentColor: '#fcd34d', kind: 'rolling_log' },
    { id: 'jr_log2', originX: 500, originY: 1950, width: 52, height: 52, isCircle: true, radius: 26, axisX: 230, axisY: 0, speed: 2.4, phase: 2.2, surface: 'wood', color: '#78350f', accentColor: '#34d399', kind: 'rolling_log' },
    { id: 'jr_bar1', originX: 500, originY: 2810, width: 155, height: 18, axisX: 185, axisY: 0, speed: 2.0, phase: 1.0, surface: 'wood', color: '#047857', accentColor: '#a7f3d0', kind: 'barrier' },
  ],
  boostZones: [
    // Waterfall current rush through temple tunnel & final plunge
    { id: 'jr_wf1', x: 500, y: 1700, width: 120, height: 55, forceX: 0, forceY: 0.01, color: '#38bdf8', kind: 'speed_pad' },
    { id: 'jr_wf2', x: 500, y: 3040, width: 190, height: 42, forceX: 0, forceY: 0.009, color: '#34d399', kind: 'speed_pad' },
  ],
  gravityZones: [],
  eliminationZones: [],
  checkpoints: [
    { index: 1, y: 600, label: 'Timber Bridge' },
    { index: 2, y: 1140, label: 'Rolling Logs' },
    { index: 3, y: 1700, label: 'Temple Tunnel' },
    { index: 4, y: 2340, label: 'Canopy Swing' },
    { index: 5, y: 2900, label: 'Waterfall Drop' },
  ],
};

// ============================================================================
// MAP 6: CANDY KINGDOM
// ============================================================================
const CANDY_KINGDOM_TRACK: TrackDefinition = {
  id: 'candy_kingdom',
  name: 'Candy Kingdom',
  tagline: 'Bouncy Pin Field · Candy Wheels & Spring Pads',
  difficulty: 'Easy-Medium',
  lengthMeters: 330,
  expectedDurationLabel: '18–26 sec',
  description:
    'High-restitution royal confectionery track packed with dense staggered gumdrop pin fields, twin rotating peppermint wheels, glossy sugar-ice slides, spring bounce platforms, and moving wafer bridges.',
  worldWidth: 1000,
  worldHeight: 3300,
  startArea: { xMin: 180, xMax: 820, y: 120, gateY: 168 },
  finishLineY: 3140,
  theme: {
    bgTop: '#1a0a1e',
    bgMid: '#26102d',
    bgBottom: '#16091f',
    gridColor: 'rgba(244, 114, 182, 0.09)',
    wallFill: '#3b1544',
    wallStroke: '#f472b6',
    wallGlow: 'rgba(244, 114, 182, 0.45)',
    accentPrimary: '#f472b6',
    accentSecondary: '#fde047',
    ambientKind: 'candy',
  },
  walls: [
    ...createCourseFrame(1000, 3300, 3140, 'candy_gloss'),
    // Glossy sugar-ice entry chutes
    { id: 'ck_s1', x: 250, y: 320, width: 420, height: 18, angle: 0.26, surface: 'candy_gloss' },
    { id: 'ck_s2', x: 750, y: 540, width: 420, height: 18, angle: -0.26, surface: 'candy_gloss' },
    // High-restitution bouncy side trampolines around pin field
    { id: 'ck_bnc_l', x: 115, y: 1100, width: 170, height: 22, angle: 0.72, surface: 'candy_bouncy' },
    { id: 'ck_bnc_r', x: 885, y: 1100, width: 170, height: 22, angle: -0.72, surface: 'candy_bouncy' },
    // Dual glossy slides below peppermint wheels
    { id: 'ck_sl_l', x: 260, y: 1830, width: 420, height: 18, angle: 0.25, surface: 'candy_gloss' },
    { id: 'ck_sl_r', x: 740, y: 2070, width: 420, height: 18, angle: -0.25, surface: 'candy_gloss' },
    // Bouncy marshmallow recovery trampoline
    { id: 'ck_rec', x: 500, y: 2380, width: 260, height: 20, angle: 0.09, surface: 'candy_bouncy', isRecovery: true },
    // Final sugar-glass funnel ramps
    { id: 'ck_fin_l', x: 250, y: 2790, width: 390, height: 18, angle: 0.29, surface: 'candy_gloss' },
    { id: 'ck_fin_r', x: 750, y: 2790, width: 390, height: 18, angle: -0.29, surface: 'candy_gloss' },
  ],
  bumpers: [
    // Dense iconic candy pinball field
    ...createPinGrid('ck_pins_main', 500, 760, 4, 6, 130, 82, 15, 1.06, '#f472b6', '#fef08a', 'candy_pin'),
    // Lower gumdrop bounce cluster
    ...createPinGrid('ck_pins_low', 500, 2520, 2, 5, 145, 84, 16, 1.08, '#34d399', '#fdf2f8', 'candy_pin'),
  ],
  rotators: [
    { id: 'ck_whl1', x: 330, y: 1470, width: 195, height: 16, angularSpeed: 0.044, initialAngle: 0.2, blades: 2, color: '#f43f5e', accentColor: '#ffffff', kind: 'candy_wheel' },
    { id: 'ck_whl2', x: 670, y: 1470, width: 195, height: 16, angularSpeed: -0.044, initialAngle: 0.9, blades: 2, color: '#ec4899', accentColor: '#fef08a', kind: 'candy_wheel' },
    { id: 'ck_whl3', x: 500, y: 2220, width: 190, height: 16, angularSpeed: 0.048, initialAngle: 0, blades: 2, color: '#fbbf24', accentColor: '#ffffff', kind: 'candy_wheel' },
  ],
  movers: [
    { id: 'ck_wafer1', originX: 500, originY: 1680, width: 165, height: 16, axisX: 190, axisY: 0, speed: 2.0, phase: 0, surface: 'candy_bouncy', color: '#fde047', accentColor: '#f472b6', kind: 'platform' },
    { id: 'ck_wafer2', originX: 500, originY: 2940, width: 155, height: 16, axisX: 175, axisY: 0, speed: 2.3, phase: 1.5, surface: 'candy_gloss', color: '#f472b6', accentColor: '#fef08a', kind: 'platform' },
  ],
  boostZones: [
    { id: 'ck_spr1', x: 260, y: 1795, width: 130, height: 26, forceX: 0.007, forceY: -0.006, color: '#fde047', kind: 'spring_pad' },
    { id: 'ck_spr2', x: 740, y: 2035, width: 130, height: 26, forceX: -0.007, forceY: -0.006, color: '#34d399', kind: 'spring_pad' },
    { id: 'ck_spr3', x: 500, y: 2350, width: 210, height: 24, forceX: 0, forceY: -0.009, color: '#f472b6', kind: 'spring_pad' },
  ],
  gravityZones: [],
  eliminationZones: [],
  checkpoints: [
    { index: 1, y: 660, label: 'Sugar Chute' },
    { index: 2, y: 1120, label: 'Gumdrop Pins' },
    { index: 3, y: 1540, label: 'Candy Wheels' },
    { index: 4, y: 2240, label: 'Spring Marsh' },
    { index: 5, y: 2820, label: 'Frosting Run' },
  ],
};

export const MARBLE_TRACKS: Record<MarbleTrackId, TrackDefinition> = {
  neon_city: NEON_CITY_TRACK,
  ice_mountain: ICE_MOUNTAIN_TRACK,
  lava_run: LAVA_RUN_TRACK,
  space_circuit: SPACE_CIRCUIT_TRACK,
  jungle_rush: JUNGLE_RUSH_TRACK,
  candy_kingdom: CANDY_KINGDOM_TRACK,
};

export const TRACK_LIST: TrackDefinition[] = [
  NEON_CITY_TRACK,
  ICE_MOUNTAIN_TRACK,
  LAVA_RUN_TRACK,
  SPACE_CIRCUIT_TRACK,
  JUNGLE_RUSH_TRACK,
  CANDY_KINGDOM_TRACK,
];

export const TRACK_IDS: MarbleTrackId[] = TRACK_LIST.map((t) => t.id);

export function getTrackObstacleCount(track: TrackDefinition): number {
  return (
    track.bumpers.length +
    track.rotators.length +
    track.movers.length +
    track.boostZones.length +
    track.gravityZones.length +
    track.eliminationZones.length
  );
}
