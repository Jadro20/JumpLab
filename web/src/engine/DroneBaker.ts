import { CameraKeyframe } from './CameraPath';
import { createDronePose, DroneTrackData, evaluateDroneTrack } from './DroneCamera';

export type DroneBakeDensity = 'sparse' | 'balanced' | 'detailed';

export interface DroneBakeOptions {
  /** Start of bake range in MasterClock relative ticks. */
  startRelTick: number;
  /** End of bake range in MasterClock relative ticks. */
  endRelTick: number;
  /** Demo tick offset (`track.metadata.runStartTick`) for V3 plans. Ignored for V4 race plans. */
  runStartTick: number;
  /** Slot manual tick offset for V3 plans. Ignored for V4 race plans. */
  slotOffset?: number;
  /** Simplification density preset. */
  density: DroneBakeDensity;
  /** Optional runner slot index to attach as `lookAtSlot` on baked keyframes. */
  lookAtSlot?: number | null;
  /** Sample interval in ticks before simplification (default 2). */
  sampleStepTicks?: number;
  /** Optional ID prefix for deterministic testing/labeling. */
  idPrefix?: string;
}

export interface DroneBakeResult {
  keyframes: CameraKeyframe[];
  rawSampleCount: number;
  cutCount: number;
  simplifiedPct: number;
}

interface RawDroneSample {
  relTick: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  cutAfter: boolean;
}

interface DensityTolerance {
  posErr: number;
  angErrRad: number;
  fovErr: number;
  maxGapTicks: number;
}

const DEG2RAD = Math.PI / 180;

const DENSITY_TOLERANCES: Record<DroneBakeDensity, DensityTolerance> = {
  sparse: {
    posErr: 28,
    angErrRad: 4.5 * DEG2RAD,
    fovErr: 2.5,
    maxGapTicks: 160,
  },
  balanced: {
    posErr: 12,
    angErrRad: 2.2 * DEG2RAD,
    fovErr: 1.2,
    maxGapTicks: 80,
  },
  detailed: {
    posErr: 5,
    angErrRad: 1.0 * DEG2RAD,
    fovErr: 0.6,
    maxGapTicks: 40,
  },
};

function wrapAngleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngleDiff(a, b) * t;
}

function findPlanBracketIndex(plan: DroneTrackData, queryTick: number): number {
  const n = plan.tickCount;
  if (n <= 1) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (plan.ticks[mid] <= queryTick) lo = mid;
    else hi = mid;
  }
  return lo;
}

function hasCutBetween(plan: DroneTrackData, prevTick: number, nextTick: number): boolean {
  const i1 = findPlanBracketIndex(plan, prevTick);
  const i2 = findPlanBracketIndex(plan, nextTick);
  for (let i = i1 + 1; i <= Math.min(plan.tickCount - 1, i2 + 1); i++) {
    const t = plan.ticks[i];
    if (t <= prevTick || t > nextTick) continue;
    if (plan.segId[i] !== plan.segId[i - 1] || (plan.flightCuts && plan.flightCuts[i] !== 0)) {
      return true;
    }
  }
  return false;
}

function normalizedPoseError(
  a: RawDroneSample,
  b: RawDroneSample,
  mid: RawDroneSample,
  tol: DensityTolerance,
): number {
  const span = b.relTick - a.relTick;
  if (span <= 1e-4) return 0;
  const t = Math.max(0, Math.min(1, (mid.relTick - a.relTick) / span));

  const lx = a.x + (b.x - a.x) * t;
  const ly = a.y + (b.y - a.y) * t;
  const lz = a.z + (b.z - a.z) * t;
  const posErr = Math.hypot(mid.x - lx, mid.y - ly, mid.z - lz) / tol.posErr;

  const yawErr = Math.abs(wrapAngleDiff(lerpAngle(a.yaw, b.yaw, t), mid.yaw));
  const pitchErr = Math.abs(wrapAngleDiff(lerpAngle(a.pitch, b.pitch, t), mid.pitch));
  const rollErr = Math.abs(wrapAngleDiff(lerpAngle(a.roll, b.roll, t), mid.roll));
  const angErr = Math.max(yawErr, pitchErr, rollErr) / tol.angErrRad;

  const fovErr = Math.abs(a.fov + (b.fov - a.fov) * t - mid.fov) / tol.fovErr;

  return Math.max(posErr, angErr, fovErr);
}

/**
 * Iterative Ramer-Douglas-Peucker simplification for a continuous segment of drone poses.
 */
function simplifySegment(
  segment: readonly RawDroneSample[],
  tol: DensityTolerance,
): RawDroneSample[] {
  const n = segment.length;
  if (n <= 2) return segment.slice();

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    const a = segment[start];
    const b = segment[end];
    let worstIdx = -1;
    let worstErr = 1.0;

    for (let i = start + 1; i < end; i++) {
      const err = normalizedPoseError(a, b, segment[i], tol);
      if (err > worstErr) {
        worstErr = err;
        worstIdx = i;
      }
    }

    if (worstIdx >= 0) {
      keep[worstIdx] = 1;
      stack.push([start, worstIdx], [worstIdx, end]);
    } else if (b.relTick - a.relTick > tol.maxGapTicks) {
      // Ensure long sweeping segments keep an anchor point for smooth Catmull-Rom arcs
      const mid = (start + end) >> 1;
      keep[mid] = 1;
      stack.push([start, mid], [mid, end]);
    }
  }

  const out: RawDroneSample[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(segment[i]);
  }
  return out;
}

/**
 * Samples an active V3 or V4 Auto Drone plan over `[startRelTick, endRelTick]` and simplifies
 * it into clean, editable `CameraKeyframe[]` while preserving shot cuts.
 */
export function bakeDroneToKeyframes(
  plan: DroneTrackData,
  options: DroneBakeOptions,
): DroneBakeResult {
  if (!plan || plan.tickCount === 0) {
    return { keyframes: [], rawSampleCount: 0, cutCount: 0, simplifiedPct: 0 };
  }

  const startRel = Math.min(options.startRelTick, options.endRelTick);
  const endRel = Math.max(options.startRelTick, options.endRelTick);
  const isV4 = Boolean(plan.focus);
  const baseOffset = isV4 ? 0 : options.runStartTick + (options.slotOffset ?? 0);
  const step = Math.max(1, options.sampleStepTicks ?? 2);
  const tol = DENSITY_TOLERANCES[options.density];
  const pose = createDronePose();

  const samples: RawDroneSample[] = [];
  let prevQueryTick: number | null = null;
  let cutCount = 0;

  for (let rel = startRel; rel <= endRel + 1e-4; rel += step) {
    const clampedRel = Math.min(endRel, rel);
    const queryTick = baseOffset + clampedRel;
    evaluateDroneTrack(plan, queryTick, pose);
    if (!pose.valid) continue;

    if (prevQueryTick !== null && hasCutBetween(plan, prevQueryTick, queryTick)) {
      if (samples.length > 0) {
        samples[samples.length - 1].cutAfter = true;
        cutCount++;
      }
    }

    samples.push({
      relTick: clampedRel,
      x: pose.x,
      y: pose.y,
      z: pose.z,
      yaw: pose.yaw,
      pitch: pose.pitch,
      roll: pose.roll,
      fov: pose.fov,
      cutAfter: false,
    });
    prevQueryTick = queryTick;

    if (clampedRel >= endRel) break;
  }

  if (samples.length === 0) {
    return { keyframes: [], rawSampleCount: 0, cutCount: 0, simplifiedPct: 0 };
  }

  // Split into continuous segments at hard cuts and simplify each independently
  const kept: RawDroneSample[] = [];
  let segStart = 0;
  for (let i = 0; i < samples.length; i++) {
    const isEnd = i === samples.length - 1 || samples[i].cutAfter;
    if (!isEnd) continue;
    const seg = samples.slice(segStart, i + 1);
    const simplified = simplifySegment(seg, tol);
    if (samples[i].cutAfter && simplified.length > 0) {
      simplified[simplified.length - 1] = {
        ...simplified[simplified.length - 1],
        cutAfter: true,
      };
    }
    for (const s of simplified) kept.push(s);
    segStart = i + 1;
  }

  const prefix = options.idPrefix ?? `baked-${Date.now().toString(36)}`;
  const keyframes: CameraKeyframe[] = kept.map((s, idx) => {
    const kf: CameraKeyframe = {
      id: `${prefix}-${idx}`,
      relTick: Math.round(s.relTick * 100) / 100,
      pos: [
        Math.round(s.x * 100) / 100,
        Math.round(s.y * 100) / 100,
        Math.round(s.z * 100) / 100,
      ],
      yaw: s.yaw,
      pitch: Math.max(-1.55, Math.min(1.55, s.pitch)),
      roll: Math.max(-Math.PI, Math.min(Math.PI, s.roll)),
      fov: Math.max(20, Math.min(140, Math.round(s.fov * 10) / 10)),
      easing: 'smooth',
    };
    if (s.cutAfter) kf.hardCut = true;
    if (options.lookAtSlot !== undefined && options.lookAtSlot !== null && options.lookAtSlot >= 0) {
      kf.lookAtSlot = options.lookAtSlot;
    }
    return kf;
  });

  const simplifiedPct =
    samples.length > 0
      ? Math.max(0, Math.round(((samples.length - keyframes.length) / samples.length) * 100))
      : 0;

  return {
    keyframes,
    rawSampleCount: samples.length,
    cutCount,
    simplifiedPct,
  };
}
