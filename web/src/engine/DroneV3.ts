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
export interface DroneSection { start: number; end: number; scale: number }
export type DroneSections = Record<string, DroneSection[]>;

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
      if (!kept.length || kept[kept.length - 1].end <= s.start) kept.push({start:s.start, end:s.end, scale:s.scale});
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
