import type { DronePreset } from './DroneCamera';

/** Distances in Source units at 1x follow distance. Angles are relative to travel. */
export interface DroneV3Tuning {
  near: number;
  far: number;
  wallBuffer: number;
  wallWeight: number;
  nearWeight: number;
  farWeight: number;
  angle: number;
  paceWeight: number;
}

export type DroneV3Overrides = Partial<Record<DronePreset, DroneV3Tuning>>;

export type DroneAngleBias =
  | 'auto'
  | 'above'
  | 'level'
  | 'side-left'
  | 'side-right'
  | 'front'
  | 'behind';

export const DRONE_ANGLE_OPTIONS: ReadonlyArray<{ id: DroneAngleBias; label: string }> = [
  { id: 'auto', label: 'Auto (default)' },
  { id: 'above', label: 'High / Above' },
  { id: 'level', label: 'Level eye-line' },
  { id: 'side-left', label: 'Side Left' },
  { id: 'side-right', label: 'Side Right' },
  { id: 'front', label: 'Front Catch' },
  { id: 'behind', label: 'Behind Chase' },
];

const VALID_ANGLES = new Set<DroneAngleBias>(DRONE_ANGLE_OPTIONS.map((o) => o.id));

export interface DroneSection {
  start: number;
  end: number;
  scale: number;
  angle?: DroneAngleBias;
}
export type DroneSections = Record<string, DroneSection[]>;

export type DronePinStrength = 'guide' | 'strict';

/** A user-placed 3D target guiding the V3/V4 Auto Drone trajectory around a specific demo tick. */
export interface DronePin {
  id: string;
  /** Demo tick where the drone should reach/pass near (x, y, z) in Three.js world space. */
  tick: number;
  x: number;
  y: number;
  z: number;
  /** Half-width of the smooth attraction window in seconds around `tick` (0.5..6.0s). */
  windowSec: number;
  /** 'guide' = smooth soft attraction; 'strict' = strong pull through this exact spot. */
  strength: DronePinStrength;
  label?: string;
}

export type DronePins = Record<string, DronePin[]>;

export type DronePathColorMode = 'solid' | 'speed' | 'height';

export interface DronePathStyle {
  /** World-space tube radius/width in Source units (2..18, default 6). */
  width: number;
  /** Ribbon opacity (0.2..1.0, default 0.85). */
  opacity: number;
  /** Solid color, speed gradient, or elevation-vs-runner gradient. */
  colorMode: DronePathColorMode;
  /** Custom hex color used in 'solid' mode (default '#22d3ee'). */
  color: string;
  /** Render through walls (depthTest: false) to inspect paths around geometry. */
  xray: boolean;
  /** Show direction markers and 3D Drone Pin beacons along the trajectory. */
  showMarkers: boolean;
}

export const DEFAULT_DRONE_PATH_STYLE: Readonly<DronePathStyle> = {
  width: 6,
  opacity: 0.85,
  colorMode: 'solid',
  color: '#22d3ee',
  xray: false,
  showMarkers: true,
};

export function readDronePathStyle(value: unknown): DronePathStyle {
  const out: DronePathStyle = { ...DEFAULT_DRONE_PATH_STYLE };
  if (!value || typeof value !== 'object') return out;
  const v = value as Partial<DronePathStyle>;
  if (typeof v.width === 'number' && Number.isFinite(v.width)) {
    out.width = Math.max(2, Math.min(18, Math.round(v.width * 2) / 2));
  }
  if (typeof v.opacity === 'number' && Number.isFinite(v.opacity)) {
    out.opacity = Math.max(0.2, Math.min(1, Math.round(v.opacity * 20) / 20));
  }
  if (v.colorMode === 'solid' || v.colorMode === 'speed' || v.colorMode === 'height') {
    out.colorMode = v.colorMode;
  }
  if (typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color)) {
    out.color = v.color;
  }
  if (typeof v.xray === 'boolean') out.xray = v.xray;
  if (typeof v.showMarkers === 'boolean') out.showMarkers = v.showMarkers;
  return out;
}

export function readDronePins(value: unknown): DronePins {
  const result: DronePins = Object.create(null);
  if (!value || typeof value !== 'object') return result;
  for (const [run, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const kept: DronePin[] = [];
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const p = raw as Partial<DronePin>;
      if (
        typeof p.id !== 'string' ||
        !p.id.trim() ||
        typeof p.tick !== 'number' ||
        !Number.isSafeInteger(p.tick) ||
        typeof p.x !== 'number' || !Number.isFinite(p.x) ||
        typeof p.y !== 'number' || !Number.isFinite(p.y) ||
        typeof p.z !== 'number' || !Number.isFinite(p.z)
      ) {
        continue;
      }
      const windowSec =
        typeof p.windowSec === 'number' && Number.isFinite(p.windowSec)
          ? Math.max(0.5, Math.min(6.0, Math.round(p.windowSec * 10) / 10))
          : 2.0;
      const strength: DronePinStrength = p.strength === 'strict' ? 'strict' : 'guide';
      const pin: DronePin = {
        id: p.id.slice(0, 48),
        tick: p.tick,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        z: Math.round(p.z * 10) / 10,
        windowSec,
        strength,
      };
      if (typeof p.label === 'string' && p.label.trim()) {
        pin.label = p.label.trim().slice(0, 48);
      }
      kept.push(pin);
    }
    if (kept.length) {
      kept.sort((a, b) => a.tick - b.tick);
      result[run] = kept;
    }
  }
  return result;
}

export function readDroneSections(value: unknown): DroneSections {
  const result: DroneSections = Object.create(null);
  if (!value || typeof value !== 'object') return result;
  for (const [run, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const ordered = list.filter((s): s is DroneSection => s && Number.isSafeInteger(s.start) &&
      Number.isSafeInteger(s.end) && s.end > s.start && Number.isFinite(s.scale) && s.scale >= 0.5 && s.scale <= 2)
      .sort((a, b) => a.start - b.start);
    const kept: DroneSection[] = [];
    for (const s of ordered) {
      if (!kept.length || kept[kept.length - 1].end <= s.start) {
        const entry: DroneSection = { start: s.start, end: s.end, scale: s.scale };
        if (s.angle && VALID_ANGLES.has(s.angle) && s.angle !== 'auto') {
          entry.angle = s.angle;
        }
        kept.push(entry);
      }
    }
    if (kept.length) result[run] = kept;
  }
  return result;
}
export const V3_PRESETS: Readonly<Record<DronePreset, Readonly<DroneV3Tuning>>> = {
  cinematic: { near: 180, far: 320, wallBuffer: 120, wallWeight: 450, nearWeight: 700, farWeight: 220, angle: 22, paceWeight: 0.25 },
  tight: { near: 120, far: 205, wallBuffer: 80, wallWeight: 320, nearWeight: 550, farWeight: 420, angle: 0, paceWeight: 0.5 },
  wide: { near: 280, far: 490, wallBuffer: 160, wallWeight: 600, nearWeight: 850, farWeight: 180, angle: 45, paceWeight: 0.15 },
};

export const V3_FIELDS = [
  ['near', 'Sweet spot start (units)', 100, 600, 5],
  ['far', 'Sweet spot end (units)', 120, 900, 5],
  ['wallBuffer', 'Wall buffer (units)', 32, 250, 2],
  ['wallWeight', 'Wall proximity penalty', 0, 2000, 10],
  ['nearWeight', 'Too close penalty', 0, 2000, 10],
  ['farWeight', 'Too far penalty', 0, 2000, 10],
  ['angle', 'Preferred orbit angle (°)', -180, 180, 1],
  ['paceWeight', 'Match runner speed', 0, 1, 0.05],
] as const;

export function resolveV3Tuning(preset: DronePreset, input?: Partial<DroneV3Tuning> | null): DroneV3Tuning {
  const result = { ...V3_PRESETS[preset] };
  for (const [key, , min, max] of V3_FIELDS) {
    const value = input?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) result[key] = Math.max(min, Math.min(max, value));
  }
  result.far = Math.max(result.near + 20, result.far);
  return result;
}

// Encloses the visual body around the recorded torso plus the 24-unit camera sphere.
export const V3_PLAYER_CLEARANCE = 80;

export function distanceCost(distance: number, tuning: DroneV3Tuning): number {
  if (distance < V3_PLAYER_CLEARANCE) return 1e7 + (V3_PLAYER_CLEARANCE - distance) * 1000;
  const nearError = Math.max(0, (tuning.near - distance) / tuning.near);
  const farError = Math.max(0, (distance - tuning.far) / tuning.far);
  return tuning.nearWeight * nearError ** 2 + tuning.farWeight * farError ** 2;
}

export function wallCost(clearance: number, tuning: DroneV3Tuning): number {
  if (clearance <= 24) return 1e7;
  const intrusion = Math.max(0, (tuning.wallBuffer - clearance) / (tuning.wallBuffer - 24));
  return tuning.wallWeight * intrusion ** 2 * (1 + 6 * intrusion ** 2);
}
