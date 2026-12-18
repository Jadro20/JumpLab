export type SpeedRampEasing =
  | 'linear'
  | 'smoothstep'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'hold';

export const SPEED_RAMP_EASING_OPTIONS: ReadonlyArray<{
  id: SpeedRampEasing;
  label: string;
}> = [
  { id: 'smoothstep', label: 'Smooth' },
  { id: 'linear', label: 'Linear' },
  { id: 'ease-in', label: 'Ease In' },
  { id: 'ease-out', label: 'Ease Out' },
  { id: 'ease-in-out', label: 'Ease In-Out' },
  { id: 'hold', label: 'Step Hold' },
];

export interface SpeedRampKeyframe {
  id: string;
  /** Timeline relative tick where this speed keyframe sits. */
  relTick: number;
  /** Playback speed multiplier at this keyframe (0.05..4.0). */
  speed: number;
  /** Easing leaving this keyframe toward the next keyframe. */
  easing: SpeedRampEasing;
}

export interface SpeedRampConfig {
  enabled: boolean;
  /** Keyframes sorted ascending by `relTick`. */
  keyframes: SpeedRampKeyframe[];
}

export const MIN_RAMP_SPEED = 0.05;
export const MAX_RAMP_SPEED = 4.0;
const SPEED_RAMP_STORAGE_PREFIX = 'jumplab.speedRamp.v1.';

export function createDefaultSpeedRamp(): SpeedRampConfig {
  return { enabled: false, keyframes: [] };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function applySpeedRampEasing(t: number, easing: SpeedRampEasing): number {
  const u = clamp(t, 0, 1);
  switch (easing) {
    case 'hold':
      return 0;
    case 'linear':
      return u;
    case 'ease-in':
      return u * u * u;
    case 'ease-out': {
      const inv = 1 - u;
      return 1 - inv * inv * inv;
    }
    case 'ease-in-out':
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    case 'smoothstep':
    default:
      return u * u * (3 - 2 * u);
  }
}

/**
 * Evaluates the speed multiplier at `relTick` with zero heap allocations.
 * Returns `fallbackSpeed` when the ramp is disabled or empty.
 */
export function evaluateSpeedRamp(
  config: SpeedRampConfig | null | undefined,
  relTick: number,
  fallbackSpeed = 1.0,
): number {
  if (!config || !config.enabled) return fallbackSpeed;
  const kfs = config.keyframes;
  const n = kfs.length;
  if (n === 0) return fallbackSpeed;
  if (n === 1 || relTick <= kfs[0].relTick) {
    return clamp(kfs[0].speed, MIN_RAMP_SPEED, MAX_RAMP_SPEED);
  }
  if (relTick >= kfs[n - 1].relTick) {
    return clamp(kfs[n - 1].speed, MIN_RAMP_SPEED, MAX_RAMP_SPEED);
  }

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].relTick <= relTick) lo = mid;
    else hi = mid;
  }

  const k1 = kfs[lo];
  const k2 = kfs[hi];
  const span = Math.max(0.0001, k2.relTick - k1.relTick);
  const rawU = clamp((relTick - k1.relTick) / span, 0, 1);
  const s = applySpeedRampEasing(rawU, k1.easing ?? 'smoothstep');
  const speed = k1.speed + (k2.speed - k1.speed) * s;
  return clamp(speed, MIN_RAMP_SPEED, MAX_RAMP_SPEED);
}

/**
 * Integrates playback output duration (wall-clock seconds) across `[startTick, endTick]`
 * honoring the speed ramp curve. Accurate for Studio Render & timeline duration estimation.
 */
export function estimateSpeedRampDurationSec(
  config: SpeedRampConfig | null | undefined,
  startTick: number,
  endTick: number,
  tickRate: number,
  fallbackSpeed = 1.0,
): number {
  const safeRate = Math.max(1, tickRate);
  const span = endTick - startTick;
  if (span <= 0) return 0;
  if (!config || !config.enabled || config.keyframes.length === 0) {
    return span / (safeRate * Math.max(MIN_RAMP_SPEED, fallbackSpeed));
  }

  const steps = Math.max(32, Math.min(2048, Math.ceil(span / 2)));
  const dt = span / steps;
  let totalSec = 0;
  for (let i = 0; i < steps; i++) {
    const midTick = startTick + (i + 0.5) * dt;
    const spd = evaluateSpeedRamp(config, midTick, fallbackSpeed);
    totalSec += dt / (safeRate * spd);
  }
  return totalSec;
}

export interface SpeedRampPreset {
  id: string;
  label: string;
  description: string;
  build: (startTick: number, endTick: number) => SpeedRampKeyframe[];
}

function makeKf(id: string, relTick: number, speed: number, easing: SpeedRampEasing): SpeedRampKeyframe {
  return {
    id,
    relTick: Math.round(relTick),
    speed: clamp(Math.round(speed * 100) / 100, MIN_RAMP_SPEED, MAX_RAMP_SPEED),
    easing,
  };
}

export const SPEED_RAMP_PRESETS: ReadonlyArray<SpeedRampPreset> = [
  {
    id: 'flat',
    label: 'Constant 1×',
    description: 'Uniform real-time playback speed',
    build: (a, b) => [
      makeKf('sr-0', a, 1.0, 'linear'),
      makeKf('sr-1', b, 1.0, 'linear'),
    ],
  },
  {
    id: 'slowmo-dip',
    label: 'Slow-Mo Dip',
    description: '1.0× → smooth 0.2× slow-mo center → 1.5× exit',
    build: (a, b) => {
      const span = Math.max(20, b - a);
      return [
        makeKf('sr-0', a, 1.0, 'smoothstep'),
        makeKf('sr-1', a + span * 0.28, 1.0, 'ease-in-out'),
        makeKf('sr-2', a + span * 0.45, 0.2, 'linear'),
        makeKf('sr-3', a + span * 0.62, 0.2, 'ease-in-out'),
        makeKf('sr-4', a + span * 0.80, 1.5, 'smoothstep'),
        makeKf('sr-5', b, 1.0, 'linear'),
      ];
    },
  },
  {
    id: 'sync-impact',
    label: 'Sync Impact',
    description: '1.4× approach → 0.2× apex hang → 1.6× blast out',
    build: (a, b) => {
      const span = Math.max(20, b - a);
      return [
        makeKf('sr-0', a, 1.4, 'smoothstep'),
        makeKf('sr-1', a + span * 0.35, 1.4, 'ease-out'),
        makeKf('sr-2', a + span * 0.48, 0.2, 'linear'),
        makeKf('sr-3', a + span * 0.58, 0.2, 'ease-in'),
        makeKf('sr-4', a + span * 0.72, 1.6, 'smoothstep'),
        makeKf('sr-5', b, 1.0, 'linear'),
      ];
    },
  },
  {
    id: 'ramp-punch',
    label: 'Ramp Punch',
    description: '0.5× cinematic opening → 1.8× speed punch → 1.0×',
    build: (a, b) => {
      const span = Math.max(20, b - a);
      return [
        makeKf('sr-0', a, 0.5, 'smoothstep'),
        makeKf('sr-1', a + span * 0.25, 0.5, 'ease-in'),
        makeKf('sr-2', a + span * 0.55, 1.8, 'ease-out'),
        makeKf('sr-3', a + span * 0.85, 1.0, 'linear'),
        makeKf('sr-4', b, 1.0, 'linear'),
      ];
    },
  },
  {
    id: 'bullet-time',
    label: 'Bullet Time',
    description: '1.0× → dramatic 0.15× hang → 1.0× recovery',
    build: (a, b) => {
      const span = Math.max(20, b - a);
      return [
        makeKf('sr-0', a, 1.0, 'ease-in-out'),
        makeKf('sr-1', a + span * 0.30, 0.15, 'linear'),
        makeKf('sr-2', a + span * 0.70, 0.15, 'ease-in-out'),
        makeKf('sr-3', b, 1.0, 'linear'),
      ];
    },
  },
];

export function sanitizeSpeedRampConfig(raw: unknown): SpeedRampConfig {
  if (!raw || typeof raw !== 'object') return createDefaultSpeedRamp();
  const r = raw as Record<string, unknown>;
  const enabled = typeof r.enabled === 'boolean' ? r.enabled : false;
  const validEasings: SpeedRampEasing[] = [
    'linear',
    'smoothstep',
    'ease-in',
    'ease-out',
    'ease-in-out',
    'hold',
  ];
  const keyframes: SpeedRampKeyframe[] = [];
  if (Array.isArray(r.keyframes)) {
    for (let i = 0; i < r.keyframes.length; i++) {
      const item = r.keyframes[i];
      if (!item || typeof item !== 'object') continue;
      const k = item as Record<string, unknown>;
      const relTick = Number(k.relTick);
      const speed = Number(k.speed);
      if (!Number.isFinite(relTick) || !Number.isFinite(speed)) continue;
      keyframes.push({
        id:
          typeof k.id === 'string' && k.id.trim().length > 0
            ? k.id
            : `sr-${Math.round(relTick)}-${i}`,
        relTick: Math.round(relTick * 100) / 100,
        speed: clamp(speed, MIN_RAMP_SPEED, MAX_RAMP_SPEED),
        easing: validEasings.includes(k.easing as SpeedRampEasing)
          ? (k.easing as SpeedRampEasing)
          : 'smoothstep',
      });
    }
  }
  keyframes.sort((a, b) => a.relTick - b.relTick);
  return { enabled, keyframes };
}

function storageKey(mapName: string): string {
  const safe = (mapName || 'default').toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
  return `${SPEED_RAMP_STORAGE_PREFIX}${safe}`;
}

export function saveSpeedRamp(mapName: string, config: SpeedRampConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey(mapName), JSON.stringify(config));
  } catch {
    // Ignore quota errors
  }
}

export function loadSpeedRamp(mapName: string): SpeedRampConfig | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(storageKey(mapName));
    if (!raw) return null;
    return sanitizeSpeedRampConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}
