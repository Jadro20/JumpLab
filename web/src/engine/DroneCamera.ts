/**
 * Plan a replay-indexed camera from the recorded runner and the static BSP triangle BVH.
 * The worker chooses shots ahead of time, smooths the track and computes orientation.
 * Repairs the final flight segments for clearance and fits the player in the frame.
 * Playback can evaluate any fractional tick without integrating from the previous frame.
 */

import {
  BspCollider,
  createClosestPointHit,
  createRayHit,
  POINT_OPEN,
  TRI_BLOCK_LOS,
  TRI_COLLIDE,
  TRI_SOFT_LOS,
} from './BspCollider';
import { createEmptySample, FLAG_DUCKING, FLAG_ON_GROUND, isReplayCut, RunTrack } from './RunTrack';
import { type DroneRouteGuide, surveyDroneRoute } from './DroneRouteGuide';
import type { DronePin, DroneSection } from './DroneV3';
import { repairDroneFlight } from './DroneFlightPath';
import { distanceCost, DroneV3Tuning, resolveV3Tuning, V3_PLAYER_CLEARANCE, wallCost } from './DroneV3';
import { bodyFrustumSlope, frameDronePlayer } from './DroneFraming';
import { solveV4Aim, v4Angle } from './DroneAim';
import { v4MotionTrack, v4WallCost, type DroneMotion } from './DroneMotion';
import { matchRoomShots } from './DroneTransition';
import type { RacePlan } from './DroneRace';
import type { SyncCameraCue } from './RunAnalytics';

export type DronePreset = 'cinematic' | 'tight' | 'wide';
export type DroneVersion = 'v3' | 'v4';

export interface DronePlanConfig {
  preset: DronePreset;
  version?: DroneVersion;
  motion?: DroneMotion;
  v3Tuning?: DroneV3Tuning;
  sections?: DroneSection[];
  pins?: DronePin[];
  /** Scales base follow radius `r0` (0.5x .. 2.0x, default 1.0x). */
  distanceScale: number;
  /** Smoothly widens FOV by up to +8° at high speed. */
  dynamicFov: boolean;
  /** User's base horizontal FOV (TF2 fov_desired, e.g. 90). */
  baseFov: number;
}

export interface DroneTrackInput {
  tickRate: number;
  isPovDemo?: boolean;
  ticks: Int32Array;
  originX: Float32Array;
  originY: Float32Array;
  originZ: Float32Array;
  velX: Float32Array;
  velY: Float32Array;
  velZ: Float32Array;
  eyeYaw: Float32Array;
  viewOffsetZ: Float32Array;
  flags: Uint32Array;
}

export interface DronePlanMetrics {
  openPct: number;
  losPct: number;
  /** Sampled poses with the full player box in a reference 16:9 viewport. */
  inFovPct: number;
  /** Sampled poses where the reference viewport clips the player box. */
  outOfFovCount: number;
  maxOcclusionSec: number;
  maxAngularVelDeg: number;
  p99AngularVelDeg: number;
  wallclimbTicks: number;
  segmentCount: number;
  solveMs: number;
}

export interface DroneTrackData {
  openDoors?: number[];
  startTick: number;
  tickCount: number;
  ticks: Int32Array;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  pitch: Float32Array;
  roll: Float32Array;
  fov: Float32Array;
  segId: Uint16Array;
  /** A set bit cuts into that sample on the validated flight polyline. */
  flightCuts?: Uint8Array;
  smoothEdges?: Uint8Array;
  pacedTicks?: Float64Array;
  paceSteps?: number;
  /** V4 race plans are indexed by MasterClock.relativeTick. */
  focus?: Int16Array;
  partner?: Int16Array;
  cutTimes?: Float64Array;
  /** Per-tick travel within each room at a matched V4 transition. */
  roomVelocity?: Record<number, [number, number, number]>;
  metrics: DronePlanMetrics;
}

export interface DronePose {
  valid: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
}

export function createDronePose(): DronePose {
  return { valid: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 90 };
}

const trackInputCache = new WeakMap<RunTrack, DroneTrackInput>();

export function extractDroneTrackInput(track: RunTrack): DroneTrackInput {
  let cached = trackInputCache.get(track);
  if (cached) return cached;
  cached = {
    tickRate: track.metadata.tickRate || 200 / 3,
    isPovDemo: track.metadata.isPovDemo,
    ticks: track.ticks,
    originX: track.originX,
    originY: track.originY,
    originZ: track.originZ,
    velX: track.velX,
    velY: track.velY,
    velZ: track.velZ,
    eyeYaw: track.eyeYaw,
    viewOffsetZ: track.viewOffsetZ,
    flags: track.flags,
  };
  trackInputCache.set(track, cached);
  return cached;
}

interface PresetParams {
  r0: number;
  thetaPrefDeg: number;
  sigmaPosSec: number;
  homeThetaIdx: number;
}

function getPresetParams(preset: DronePreset, distanceScale: number): PresetParams {
  const scale = Math.max(0.5, Math.min(2.0, distanceScale));
  switch (preset) {
    case 'tight':
      return { r0: 170 * scale, thetaPrefDeg: 12, sigmaPosSec: 0.24, homeThetaIdx: 1 };
    case 'wide':
      return { r0: 380 * scale, thetaPrefDeg: 28, sigmaPosSec: 0.52, homeThetaIdx: 2 };
    case 'cinematic':
    default:
      return { r0: 260 * scale, thetaPrefDeg: 18, sigmaPosSec: 0.38, homeThetaIdx: 2 };
  }
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MAX_PITCH_RAD = 72 * DEG2RAD;
const MAX_ROLL_RAD = 6 * DEG2RAD;

// Lattice dimensions:
//  12 azimuth × 5 elevation × 4 radius = 240 states (full 360° circle including 180° in-front lead-back for tight fast corridors!)
const PHI_DEG = [-150, -110, -75, -45, -22, 0, 22, 45, 75, 110, 150, 180];
const HOME_PHI_IDX = 5; // 0° directly behind player
const THETA_DEG = [-12, 5, 20, 38, 58];
const N_PHI = PHI_DEG.length;
const N_THETA = THETA_DEG.length;
const N_RAD = 4;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Safe boom distance that NEVER places the camera past `hitT` behind a wall. */
export function safeBoomDist(hitT: number, margin: number): number {
  return hitT > margin + 8 ? hitT - margin : hitT * 0.5;
}

interface CachedSegmentPreFlight {
  guide: DroneRouteGuide;
  stageIndices: number[];
  smoothPX: Float32Array;
  smoothPY: Float32Array;
  smoothPZ: Float32Array;
  lookX: Float32Array;
  lookY: Float32Array;
  lookZ: Float32Array;
  apexX: Float32Array;
  apexY: Float32Array;
  apexZ: Float32Array;
  mvArr: Float32Array;
  preSegX: Float32Array;
  preSegY: Float32Array;
  preSegZ: Float32Array;
  wallclimbTicks: number;
  solvedGuideKey: string;
  solvedX: Float32Array;
  solvedY: Float32Array;
  solvedZ: Float32Array;
  solvedYaw: Float32Array;
  solvedPitch: Float32Array;
  solvedRoll: Float32Array;
  solvedFov: Float32Array;
  solvedFlightCuts: Uint8Array;
  solvedSmoothEdges: Uint8Array;
}

interface PreFlightRunCache {
  collider: BspCollider | null;
  baseKey: string;
  segments: Map<number, CachedSegmentPreFlight>;
}

let lastPreFlightCache: PreFlightRunCache | null = null;

function buildBasePreFlightKey(
  input: DroneTrackInput,
  cfg: DronePlanConfig,
  race?: RacePlan,
): string {
  const N = input.ticks.length;
  const mid = N >> 1;
  const scaleSecKey = (cfg.sections ?? [])
    .map((s) => `${s.start}:${s.end}:${s.scale.toFixed(3)}`)
    .join(',');
  const tuningKey = cfg.v3Tuning ? JSON.stringify(cfg.v3Tuning) : '';
  const raceKey = race ? `R:${race.frames.length}:${race.cuts.reduce((a, b) => a + b, 0)}` : 'S';
  return `${N}|${input.tickRate}|${input.ticks[0] ?? 0}|${input.ticks[mid] ?? 0}|${input.ticks[N - 1] ?? 0}|${Math.round(input.originX[0] ?? 0)}|${Math.round(input.originX[mid] ?? 0)}|${Math.round(input.originZ[mid] ?? 0)}|${raceKey}|${cfg.version ?? 'v3'}|${cfg.preset}|${cfg.motion ?? 'steady'}|${cfg.distanceScale.toFixed(3)}|${cfg.dynamicFov ? 1 : 0}|${Math.round(cfg.baseFov)}|${tuningKey}|${scaleSecKey}`;
}

function buildSegmentGuideKey(
  segStartTick: number,
  segEndTick: number,
  tickRate: number,
  cfg: DronePlanConfig,
): string {
  const parts: string[] = [];
  if (cfg.pins?.length) {
    for (const p of cfg.pins) {
      const pad = Math.ceil((p.windowSec + 1.5) * tickRate);
      if (p.tick + pad >= segStartTick && p.tick - pad <= segEndTick) {
        parts.push(`P:${p.tick}:${p.x}:${p.y}:${p.z}:${p.windowSec}:${p.strength}`);
      }
    }
  }
  if (cfg.sections?.length) {
    for (const s of cfg.sections) {
      if (s.angle && s.angle !== 'auto' && s.end >= segStartTick && s.start <= segEndTick) {
        parts.push(`A:${s.start}:${s.end}:${s.angle}`);
      }
    }
  }
  return parts.join('|');
}

/**
 * Solves a smooth, non-causal, wall-aware cinematic Drone camera track for the entire run.
 * Designed to execute inside `droneWorker.ts`, but also safe to call directly in benchmarks/tests.
 */
export function solveDroneTrack(
  input: DroneTrackInput,
  collider: BspCollider | null,
  cfg: DronePlanConfig,
  race?: RacePlan,
): DroneTrackData {
  const tStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const N = input.ticks.length;
  const tickRate = input.tickRate || 200 / 3;
  const v4 = cfg.version === 'v4';
  if (v4 && !race) input = v4MotionTrack(input);
  const v3 = resolveV3Tuning(cfg.preset, cfg.v3Tuning);
  const scale = clamp(cfg.distanceScale, 0.5, 2);
  v3.near = Math.max(V3_PLAYER_CLEARANCE + 8, v3.near * scale);
  v3.far = Math.max(v3.near + 10, v3.far * scale);
  const nRad = N_RAD;
  const nStates = N_PHI * N_THETA * nRad;
  const stateIndex = (p: number, t: number, r: number): number => (p * N_THETA + t) * nRad + r;
  const params = getPresetParams(cfg.preset, cfg.distanceScale);

  const outX = new Float32Array(N);
  const outY = new Float32Array(N);
  const outZ = new Float32Array(N);
  const outYaw = new Float32Array(N);
  const outPitch = new Float32Array(N);
  const outRoll = new Float32Array(N);
  const outFov = new Float32Array(N);
  const segId = new Uint16Array(N);
  const smoothEdges = new Uint8Array(N).fill(collider?.nodeCount ? 0 : 1);
  const flightCuts = new Uint8Array(N);

  if (N === 0) {
    return {
      startTick: 0,
      tickCount: 0,
      ticks: new Int32Array(0),
      x: outX,
      y: outY,
      z: outZ,
      yaw: outYaw,
      pitch: outPitch,
      roll: outRoll,
      fov: outFov,
      segId,
      metrics: {
        openPct: 100,
        losPct: 100,
        inFovPct: 100,
        outOfFovCount: 0,
        maxOcclusionSec: 0,
        maxAngularVelDeg: 0,
        p99AngularVelDeg: 0,
        wallclimbTicks: 0,
        segmentCount: 0,
        solveMs: 0,
      },
    };
  }

  // Time-normalized axis: STV demos record at ~20 Hz (~3.33 server ticks/sample), POV at 66.67 Hz
  const tSec = new Float32Array(N);
  const t0Tick = input.ticks[0];
  for (let i = 0; i < N; i++) {
    tSec[i] = (input.ticks[i] - t0Tick) / tickRate;
  }
  const totalSec = N > 1 ? Math.max(0.015, tSec[N - 1]) : 0.015;
  const sps = N > 1 ? (N - 1) / totalSec : tickRate; // Effective samples per second
  const dtSample = 1.0 / sps;

  // Precompute player torso positions (Three.js Y-up) and velocities
  const tX = new Float32Array(N);
  const tY = new Float32Array(N);
  const tZ = new Float32Array(N);
  const vX = new Float32Array(N);
  const vY = new Float32Array(N);
  const vZ = new Float32Array(N);
  const footY = new Float32Array(N);
  const headY = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const sx = input.originX[i];
    const sy = input.originY[i];
    const sz = input.originZ[i];
    const duck = (input.flags[i] & FLAG_DUCKING) !== 0;
    const torsoOff = duck ? 32 : 44;
    tX[i] = sx;
    tY[i] = sz + torsoOff;
    tZ[i] = -sy;
    footY[i] = sz + 14;
    headY[i] = sz + (input.viewOffsetZ[i] || 64) + 6;

    vX[i] = input.velX[i];
    vY[i] = input.velZ[i];
    vZ[i] = -input.velY[i];
  }

  // Cut on the same discontinuities as the rendered player.
  interface SegmentRange {
    start: number;
    end: number; // inclusive
    id: number;
  }
  const segments: SegmentRange[] = [];
  let curSegStart = 0;
  let curSegId = 0;
  segId[0] = 0;

  for (let i = 1; i < N; i++) {
    if (race ? race.cuts[i] : isReplayCut(input, tickRate, i - 1, i)) {
      segments.push({ start: curSegStart, end: i - 1, id: curSegId });
      curSegId++;
      curSegStart = i;
    }
    segId[i] = curSegId;
  }
  segments.push({ start: curSegStart, end: N - 1, id: curSegId });

  // Target ~22 Hz DP stage cadence (45ms): dpStep=1 on 20Hz STV, dpStep=3 on 66Hz POV
  const baseDpStep = Math.max(1, Math.round(0.045 * sps));
  const dpStep = N / baseDpStep > 3200 ? Math.max(baseDpStep, Math.ceil(N / 3000)) : baseDpStep;
  const dtStage = dpStep * dtSample;

  const rayHit = createRayHit();
  const cpHit = createClosestPointHit();
  const pushBuf: [number, number, number] = [0, 0, 0];

  let totalWallclimbTicks = 0;

  // Reusable 8-ray unit directions
  const wallRayCos = new Float32Array(8);
  const wallRaySin = new Float32Array(8);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    wallRayCos[k] = Math.cos(a);
    wallRaySin[k] = Math.sin(a);
  }

  const framingPose = createDronePose();
  const baseCacheKey = buildBasePreFlightKey(input, cfg, race);
  if (!lastPreFlightCache || lastPreFlightCache.collider !== collider || lastPreFlightCache.baseKey !== baseCacheKey) {
    lastPreFlightCache = { collider, baseKey: baseCacheKey, segments: new Map() };
  }
  const segCacheMap = lastPreFlightCache.segments;

  // Solve each continuous segment independently (reusing pre-flight & unchanged segments when editing Pins/Angles!)
  for (let segIdx = 0; segIdx < segments.length; segIdx++) {
    const seg = segments[segIdx];
    const segLen = seg.end - seg.start + 1;
    const segDurSec = tSec[seg.end] - tSec[seg.start];
    const isShortStatic = segLen <= 2 || segDurSec < 0.35;
    const segGuideKey = buildSegmentGuideKey(input.ticks[seg.start], input.ticks[seg.end], tickRate, cfg);
    const cachedSeg = segCacheMap.get(segIdx);

    // Fast path 1: identical segment with identical overlapping pins & angle overrides -> 0ms copy!
    if (cachedSeg && cachedSeg.solvedGuideKey === segGuideKey) {
      outX.set(cachedSeg.solvedX, seg.start);
      outY.set(cachedSeg.solvedY, seg.start);
      outZ.set(cachedSeg.solvedZ, seg.start);
      outYaw.set(cachedSeg.solvedYaw, seg.start);
      outPitch.set(cachedSeg.solvedPitch, seg.start);
      outRoll.set(cachedSeg.solvedRoll, seg.start);
      outFov.set(cachedSeg.solvedFov, seg.start);
      flightCuts.set(cachedSeg.solvedFlightCuts, seg.start);
      smoothEdges.set(cachedSeg.solvedSmoothEdges, seg.start);
      totalWallclimbTicks += cachedSeg.wallclimbTicks;
      continue;
    }

    let guide: DroneRouteGuide;
    let stageIndices: number[];
    let S: number;
    let smoothPX: Float32Array;
    let smoothPY: Float32Array;
    let smoothPZ: Float32Array;
    let lookX: Float32Array;
    let lookY: Float32Array;
    let lookZ: Float32Array;
    let apexX: Float32Array;
    let apexY: Float32Array;
    let apexZ: Float32Array;
    let mvArr: Float32Array;
    let segX: Float32Array;
    let segY: Float32Array;
    let segZ: Float32Array;
    let segWallclimbTicks = 0;

    if (cachedSeg) {
      // Fast path 2: same run/preset/motion, only pins or angle overrides changed -> skip Stage 1 Viterbi & smoothing!
      guide = cachedSeg.guide;
      stageIndices = cachedSeg.stageIndices;
      S = stageIndices.length;
      smoothPX = cachedSeg.smoothPX;
      smoothPY = cachedSeg.smoothPY;
      smoothPZ = cachedSeg.smoothPZ;
      lookX = cachedSeg.lookX;
      lookY = cachedSeg.lookY;
      lookZ = cachedSeg.lookZ;
      apexX = cachedSeg.apexX;
      apexY = cachedSeg.apexY;
      apexZ = cachedSeg.apexZ;
      mvArr = cachedSeg.mvArr;
      segX = new Float32Array(cachedSeg.preSegX);
      segY = new Float32Array(cachedSeg.preSegY);
      segZ = new Float32Array(cachedSeg.preSegZ);
      segWallclimbTicks = cachedSeg.wallclimbTicks;
      totalWallclimbTicks += segWallclimbTicks;
    } else {
      const wcBefore = totalWallclimbTicks;
      guide = surveyDroneRoute(collider, v3, cfg.sections ?? [], input.ticks, tickRate,
        seg.start, seg.end, tX, tY, tZ);
      const radii = guide.tuning.map(t => [Math.max(96, t.near * 0.75), t.near, (t.near + t.far) / 2, t.far]);

      // Build stage index list covering [seg.start .. seg.end]
      stageIndices = [];
      if (isShortStatic) {
        stageIndices.push(seg.start + Math.floor(segLen * 0.5));
      } else {
        for (let idx = seg.start; idx < seg.end; idx += dpStep) {
          stageIndices.push(idx);
        }
        if (stageIndices.length === 0 || stageIndices[stageIndices.length - 1] !== seg.end) {
          stageIndices.push(seg.end);
        }
      }
      S = stageIndices.length;

      // Build pogo-filtered smooth player trajectory (`sX, sY, sZ`) for this segment!
      // Vertical `sigma = 0.68s` completely erases 2Hz pogo bounce while tracking 1.5s-3s spiral climbs with zero lag!
      smoothPX = new Float32Array(segLen);
      smoothPY = new Float32Array(segLen);
      smoothPZ = new Float32Array(segLen);
      for (let local = 0; local < segLen; local++) {
        const gIdx = seg.start + local;
        smoothPX[local] = tX[gIdx];
        smoothPY[local] = tY[gIdx];
        smoothPZ[local] = tZ[gIdx];
      }
      if (!isShortStatic && segLen > 4) {
        gaussianSmoothZeroPhase(smoothPX, Math.max(1.2, 0.28 * sps));
        gaussianSmoothZeroPhase(smoothPY, Math.max(2.0, 0.68 * sps));
        gaussianSmoothZeroPhase(smoothPZ, Math.max(1.2, 0.28 * sps));
      }

      // Step 2: Non-causal motion & environment features per stage (time-based windows!)
      const dirX = new Float32Array(S);
      const dirZ = new Float32Array(S);
      lookX = new Float32Array(S);
      lookY = new Float32Array(S);
      lookZ = new Float32Array(S);
      apexX = new Float32Array(S);
      apexY = new Float32Array(S);
      apexZ = new Float32Array(S);
      mvArr = new Float32Array(S);
    const mwArr = new Float32Array(S);
    const wallNx = new Float32Array(S);
    const wallNz = new Float32Array(S);
    const hasCorr = new Uint8Array(S);
    const corrX = new Float32Array(S);
    const corrZ = new Float32Array(S);
    const corrHalfW = new Float32Array(S);
    const stageHorizSpd = new Float32Array(S);
    const stageVertVel = new Float32Array(S);
    // Fast tight-corridor risk weight [0..1] (anticipates pass-through flicks so drone commits behind OR in-front!)
    const corridorFastW = new Float32Array(S);
    // Spiral / rapid-ascent / open-air shaft fields
    const spiralW = new Float32Array(S);
    const openAirX = new Float32Array(S);
    const openAirZ = new Float32Array(S);
    const stageAnchorY = new Float32Array(S);

    const fwdWinSamples = Math.max(4, Math.round(0.95 * sps));
    const lookWinSamples = Math.max(6, Math.round(1.35 * sps));
    const apexWinSamples = Math.max(12, Math.round(1.5 * sps));
    const spiralPastSamples = Math.max(3, Math.round(0.35 * sps));
    const spiralFutSamples = Math.max(8, Math.round(1.35 * sps));
    const invTwoSigmaFwd2 = 1.0 / (2.0 * (0.45 * 0.45));

    for (let j = 0; j < S; j++) {
      const idx = stageIndices[j];
      const localJ = idx - seg.start;
      const tCur = tSec[idx];
      stageAnchorY[j] = smoothPY[localJ];

      // Gaussian-weighted forward horizontal velocity over [0 .. +0.95s]
      let sumVx = 0, sumVz = 0, sumW = 0;
      const kEnd = Math.min(seg.end, idx + fwdWinSamples);
      for (let k = idx; k <= kEnd; k++) {
        const dt = tSec[k] - tCur;
        const w = Math.exp(-(dt * dt) * invTwoSigmaFwd2);
        sumVx += vX[k] * w;
        sumVz += vZ[k] * w;
        sumW += w;
      }
      const avgVx = sumW > 0 ? sumVx / sumW : vX[idx];
      const avgVz = sumW > 0 ? sumVz / sumW : vZ[idx];
      const hSpd = Math.hypot(avgVx, avgVz);
      stageHorizSpd[j] = hSpd;
      stageVertVel[j] = vY[idx];

      // Eye forward direction in Three.js XZ
      const eyeRad = input.eyeYaw[idx] * DEG2RAD;
      const eyeDx = Math.cos(eyeRad);
      const eyeDz = -Math.sin(eyeRad);

      let dx = eyeDx;
      let dz = eyeDz;
      if (hSpd > 1e-2) {
        const velDx = avgVx / hSpd;
        const velDz = avgVz / hSpd;
        const blend = smoothstep(100, 400, hSpd);
        dx = eyeDx * (1 - blend) + velDx * blend;
        dz = eyeDz * (1 - blend) + velDz * blend;
        const dLen = Math.hypot(dx, dz);
        if (dLen > 1e-4) {
          dx /= dLen;
          dz /= dLen;
        } else {
          dx = velDx;
          dz = velDz;
        }
      }
      dirX[j] = dx;
      dirZ[j] = dz;

      // Non-causal look-ahead point L_i over [0 .. +1.35s]
      let mX = 0, mY = 0, mZ = 0, mCnt = 0;
      const lEnd = Math.min(seg.end, idx + lookWinSamples);
      for (let k = idx; k <= lEnd; k++) {
        mX += tX[k];
        mY += tY[k];
        mZ += tZ[k];
        mCnt++;
      }
      if (mCnt > 0) {
        const leadFactor = 0.48;
        let ox = (mX / mCnt - tX[idx]) * leadFactor;
        let oy = (mY / mCnt - tY[idx]) * 0.56;
        let oz = (mZ / mCnt - tZ[idx]) * leadFactor;
        const oLen = Math.hypot(ox, oy, oz);
        const maxLead = 0.54 * params.r0;
        if (oLen > maxLead) {
          const sc = maxLead / oLen;
          ox *= sc;
          oy *= sc;
          oz *= sc;
        }
        lookX[j] = tX[idx] + ox;
        lookY[j] = tY[idx] + oy;
        lookZ[j] = tZ[idx] + oz;
      } else {
        lookX[j] = tX[idx];
        lookY[j] = tY[idx];
        lookZ[j] = tZ[idx];
      }

      // Non-causal Spiral & Rapid Vertical Climb detector over [-0.35s .. +1.35s]
      {
        const spLo = Math.max(seg.start, idx - spiralPastSamples);
        const spHi = Math.min(seg.end, idx + spiralFutSamples);
        let pathXZ = 0;
        let turnRad = 0;
        let prevAngValid = false;
        let prevAng = 0;
        let maxFutY = tY[idx];
        let minFutY = tY[idx];
        for (let k = spLo + 1; k <= spHi; k++) {
          const stepX = tX[k] - tX[k - 1];
          const stepZ = tZ[k] - tZ[k - 1];
          pathXZ += Math.hypot(stepX, stepZ);
          if (k >= idx) {
            if (tY[k] > maxFutY) maxFutY = tY[k];
            if (tY[k] < minFutY) minFutY = tY[k];
          }
          const hvk = Math.hypot(vX[k], vZ[k]);
          if (hvk > 140) {
            const ang = Math.atan2(vZ[k], vX[k]);
            if (prevAngValid) {
              let da = ang - prevAng;
              while (da > Math.PI) da -= Math.PI * 2;
              while (da < -Math.PI) da += Math.PI * 2;
              turnRad += Math.abs(da);
            }
            prevAng = ang;
            prevAngValid = true;
          }
        }
        const dispXZ = Math.hypot(tX[spHi] - tX[spLo], tZ[spHi] - tZ[spLo]);
        const compact = pathXZ / Math.max(90, dispXZ);
        const vertRise = maxFutY - tY[idx];
        const vertDrop = tY[idx] - minFutY;
        const vertSpan = Math.max(vertRise, vertDrop);

        // High horizontal curvature inside a compact shaft OR sharp turning while climbing/falling fast
        const spTurn = smoothstep(1.25, 2.75, turnRad) * smoothstep(1.12, 2.05, compact);
        const spVert = smoothstep(0.95, 2.2, turnRad) * smoothstep(260, 620, vertSpan);
        spiralW[j] = clamp(Math.max(spTurn, spVert), 0, 1);

        // Rapid vertical climb surge (lets drone elevate proactively instead of lagging below!)
        const riseSurge = smoothstep(210, 540, vertRise);
        const dropSurge = smoothstep(280, 680, vertDrop) * 0.65;

        const signedLeadY = vertRise >= vertDrop ? vertRise * 0.36 * riseSurge : -vertDrop * 0.22 * dropSurge;
        stageAnchorY[j] = smoothPY[localJ] + clamp(signedLeadY, -80, 260);
      }

      // Vertical-dominant weight m_v over next 0.6s
      const vEnd = Math.min(seg.end, idx + fwdWinSamples);
      const spanSec = Math.max(0.15, tSec[vEnd] - tCur);
      const dVert = tY[vEnd] - tY[idx];
      const absVert = Math.abs(dVert);
      const dHoriz = Math.hypot(tX[vEnd] - tX[idx], tZ[vEnd] - tZ[idx]);
      const mv =
        smoothstep(1.2, 2.5, absVert / (dHoriz + 32)) *
        smoothstep(450, 880, absVert / spanSec);
      mvArr[j] = mv;

      // Apex / landing point A_i (first future vz sign change or ground touch within 1.5s)
      let aIdx = Math.min(seg.end, idx + Math.max(2, Math.round(0.7 * sps)));
      const aEnd = Math.min(seg.end, idx + apexWinSamples);
      const initVy = vY[idx];
      for (let k = idx + 1; k <= aEnd; k++) {
        const landed =
          (input.flags[k] & FLAG_ON_GROUND) !== 0 && (input.flags[idx] & FLAG_ON_GROUND) === 0;
        const apexCross = initVy > 120 && vY[k] <= 20;
        if (landed || apexCross) {
          aIdx = k;
          break;
        }
      }
      apexX[j] = tX[aIdx];
      apexY[j] = tY[aIdx];
      apexZ[j] = tZ[aIdx];

      // Wall adjacency (8 horizontal rays × 2-3 heights, 256u) + Corridor center detection
      if (collider && collider.nodeCount > 0) {
        let minWallDist = 256;
        let bestWnx = 0;
        let bestWnz = 0;
        const h0 = footY[idx] + 6;
        const h1 = tY[idx];
        const h2 = headY[idx];
        const px = tX[idx];
        const pz = tZ[idx];

        const rayRange = 440;
        let openSumX = 0;
        let openSumZ = 0;

        for (let r = 0; r < 8; r++) {
          const rx = wallRayCos[r];
          const rz = wallRaySin[r];
          let freeDist = rayRange;
          if (collider.raycast(px, h1, pz, rx, 0, rz, rayRange, TRI_BLOCK_LOS, rayHit)) {
            freeDist = rayHit.t;
            if (!rayHit.backface && rayHit.t < minWallDist) {
              const nh = Math.hypot(rayHit.nx, rayHit.nz);
              if (nh > 0.35) {
                minWallDist = rayHit.t;
                bestWnx = rayHit.nx / nh;
                bestWnz = rayHit.nz / nh;
              }
            }
          }
          // Probe at elevated anchor height too when ascending so open-air vector sees shaft walls ahead!
          let freeHigh = freeDist;
          if (stageAnchorY[j] > h1 + 40) {
            if (collider.raycast(px, stageAnchorY[j], pz, rx, 0, rz, rayRange, TRI_BLOCK_LOS, rayHit)) {
              freeHigh = Math.min(freeHigh, rayHit.t);
            }
          }
          const wOpen = freeHigh * freeHigh;
          openSumX += rx * wOpen;
          openSumZ += rz * wOpen;
          if (r % 2 === 0) {
            if (collider.raycast(px, h0, pz, rx, 0, rz, minWallDist, TRI_BLOCK_LOS, rayHit)) {
              if (!rayHit.backface && rayHit.t < minWallDist) {
                const nh = Math.hypot(rayHit.nx, rayHit.nz);
                if (nh > 0.35) {
                  minWallDist = rayHit.t;
                  bestWnx = rayHit.nx / nh;
                  bestWnz = rayHit.nz / nh;
                }
              }
            }
            if (collider.raycast(px, h2, pz, rx, 0, rz, minWallDist, TRI_BLOCK_LOS, rayHit)) {
              if (!rayHit.backface && rayHit.t < minWallDist) {
                const nh = Math.hypot(rayHit.nx, rayHit.nz);
                if (nh > 0.35) {
                  minWallDist = rayHit.t;
                  bestWnx = rayHit.nx / nh;
                  bestWnz = rayHit.nz / nh;
                }
              }
            }
          }
        }

        const openLen = Math.hypot(openSumX, openSumZ);
        if (openLen > 1e-3) {
          openAirX[j] = openSumX / openLen;
          openAirZ[j] = openSumZ / openLen;
        }

        mwArr[j] = 1.0 - smoothstep(64, 192, minWallDist);
        wallNx[j] = bestWnx;
        wallNz[j] = bestWnz;

        // Corridor lateral check perpendicular to heading D (right S = (-dz, 0, dx))
        const sx = -dz;
        const sz = dx;
        const hitRight = collider.raycast(px, h1, pz, sx, 0, sz, 192, TRI_COLLIDE, rayHit);
        const dRight = hitRight ? rayHit.t : 999;
        const hitLeft = collider.raycast(px, h1, pz, -sx, 0, -sz, 192, TRI_COLLIDE, rayHit);
        const dLeft = hitLeft ? rayHit.t : 999;
        if (dRight < 192 && dLeft < 192) {
          hasCorr[j] = 1;
          const shift = (dRight - dLeft) * 0.5;
          corrX[j] = px + sx * shift;
          corrZ[j] = pz + sz * shift;
          corrHalfW[j] = Math.max(32, (dRight + dLeft) * 0.5);
        }
      }
    }

    // Step 2b: Anticipate fast tight-corridor sections over [-0.35s .. +0.65s] so the camera commits
    // either behind (0°) or in front (180°) BEFORE the runner zips past the lens and causes a flick!
    const corrPastStages = Math.max(1, Math.round(0.35 / Math.max(0.015, dtStage)));
    const corrFutStages = Math.max(2, Math.round(0.65 / Math.max(0.015, dtStage)));
    for (let j = 0; j < S; j++) {
      const lo = Math.max(0, j - corrPastStages);
      const hi = Math.min(S - 1, j + corrFutStages);
      let minHalfW = 999;
      let maxSpd = stageHorizSpd[j];
      for (let k = lo; k <= hi; k++) {
        if (hasCorr[k] && corrHalfW[k] < minHalfW) minHalfW = corrHalfW[k];
        if (stageHorizSpd[k] > maxSpd) maxSpd = stageHorizSpd[k];
      }
      if (minHalfW < 185 && maxSpd > 360) {
        const tight = 1.0 - smoothstep(68, 185, minHalfW);
        const fast = smoothstep(360, 760, maxSpd);
        corridorFastW[j] = clamp(tight * fast, 0, 1);
      }
    }
    if (S > 3) {
      gaussianSmoothZeroPhase(corridorFastW, Math.max(1.2, 0.28 / Math.max(0.015, dtStage)));
    }

    // Step 3: Smoothly blended & unwrapped drone frame (prevents single-stage lattice flips!)
    const frameBackX = new Float32Array(S);
    const frameBackZ = new Float32Array(S);
    const frameRightX = new Float32Array(S);
    const frameRightZ = new Float32Array(S);
    const stageThetaBias = new Float32Array(S);
    const stageIsWallclimb = new Uint8Array(S);

    const rawBackAng = new Float32Array(S);
    let prevBackX = -dirX[0];
    let prevBackZ = -dirZ[0];
    let prevGrazeSign = 1;

    for (let j = 0; j < S; j++) {
      let bx = -dirX[j];
      let bz = -dirZ[j];
      let thetaBias = 0;

      const wcRaw = mvArr[j] * mwArr[j];
      const wcBlend = smoothstep(0.2, 0.55, wcRaw);
      if (wcBlend > 0.01 && (wallNx[j] !== 0 || wallNz[j] !== 0)) {
        if (wcRaw > 0.3) {
          stageIsWallclimb[j] = 1;
          totalWallclimbTicks += Math.round(dtStage * tickRate);
        }
        const nwx = wallNx[j];
        const nwz = wallNz[j];
        const a40 = 40 * DEG2RAD;
        const c40 = Math.cos(a40);
        const s40 = Math.sin(a40);
        const gxPlus = nwx * c40 - nwz * s40;
        const gzPlus = nwx * s40 + nwz * c40;
        const gxMinus = nwx * c40 + nwz * s40;
        const gzMinus = -nwx * s40 + nwz * c40;

        const dotP = gxPlus * prevBackX + gzPlus * prevBackZ;
        const dotM = gxMinus * prevBackX + gzMinus * prevBackZ;
        let gx: number, gz: number;
        if (dotP >= dotM - 0.08 * prevGrazeSign) {
          gx = gxPlus;
          gz = gzPlus;
          prevGrazeSign = 1;
        } else {
          gx = gxMinus;
          gz = gzMinus;
          prevGrazeSign = -1;
        }

        // Smooth blend from behind-player (-D) to 3/4 wall-grazing direction
        bx = bx * (1 - wcBlend) + gx * wcBlend;
        bz = bz * (1 - wcBlend) + gz * wcBlend;

        const vEnd = Math.min(seg.end, stageIndices[j] + fwdWinSamples);
        const isAscending = stageVertVel[j] > 150 || tY[vEnd] > tY[stageIndices[j]] + 120;
        thetaBias = (isAscending ? -15 : 8) * wcBlend;
      } else if (stageVertVel[j] < -800) {
        const diveBlend = smoothstep(-800, -1400, stageVertVel[j]);
        thetaBias = 10 * diveBlend;
      }

      // On fast spirals & vertical climbs, smoothly hold azimuth toward open shaft air
      // instead of chasing tightly behind a rapidly spinning runner!
      const sp = spiralW[j];
      if (sp > 0.08) {
        // Hold calm azimuth toward open shaft side (or previous calm heading if open-air is ambiguous)
        const hasOpen = openAirX[j] !== 0 || openAirZ[j] !== 0;
        const targetX = hasOpen ? openAirX[j] : prevBackX;
        const targetZ = hasOpen ? openAirZ[j] : prevBackZ;
        const holdBlend = sp * 0.78;
        bx = bx * (1 - holdBlend) + targetX * holdBlend;
        bz = bz * (1 - holdBlend) + targetZ * holdBlend;
        // Level out pitch so ascending spirals are viewed cleanly across the shaft
        thetaBias = thetaBias * (1 - sp * 0.65) + 8 * sp;
      }

      const bLen = Math.hypot(bx, bz);
      if (bLen > 1e-4) {
        bx /= bLen;
        bz /= bLen;
      } else {
        bx = prevBackX;
        bz = prevBackZ;
      }
      prevBackX = bx;
      prevBackZ = bz;

      let ang = Math.atan2(bz, bx);
      if (j > 0) {
        let diff = ang - rawBackAng[j - 1];
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ang = rawBackAng[j - 1] + diff;
      }
      rawBackAng[j] = ang;
      stageThetaBias[j] = thetaBias;
    }

    // Zero-phase smooth the drone frame azimuth, pitch bias, and vertical anchor lead
    if (S > 3) {
      const frameSigmaStages = Math.max(1.5, 0.55 / Math.max(0.015, dtStage));
      gaussianSmoothZeroPhase(rawBackAng, frameSigmaStages);
      gaussianSmoothZeroPhase(stageThetaBias, frameSigmaStages);
      gaussianSmoothZeroPhase(stageAnchorY, Math.max(1.5, 0.35 / Math.max(0.015, dtStage)));
    }

    for (let j = 0; j < S; j++) {
      const bx = Math.cos(rawBackAng[j]);
      const bz = Math.sin(rawBackAng[j]);
      frameBackX[j] = bx;
      frameBackZ[j] = bz;
      // Right = (-B) × up = (bz, 0, -bx)
      frameRightX[j] = bz;
      frameRightZ[j] = -bx;
    }

    // Candidate world position helper
    const computeCandidatePos = (
      j: number,
      pIdx: number,
      tIdx: number,
      rIdx: number,
      out: [number, number, number],
    ) => {
      const idx = stageIndices[j];
      const phi = PHI_DEG[pIdx] * DEG2RAD;
      const theta = clamp(THETA_DEG[tIdx] + stageThetaBias[j], -35, 68) * DEG2RAD;
      const localJ = idx - seg.start;
      const dist = radii[localJ][rIdx];
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const hx = cosP * frameBackX[j] + sinP * frameRightX[j];
      const hz = cosP * frameBackZ[j] + sinP * frameRightZ[j];
      out[0] = smoothPX[localJ] + dist * cosT * hx;
      out[1] = stageAnchorY[j] + dist * sinT;
      out[2] = smoothPZ[localJ] + dist * cosT * hz;
    };

    const candPos: [number, number, number] = [0, 0, 0];
    const corrLookaheadStages = Math.max(1, Math.round(0.5 / Math.max(0.015, dtStage)));
    const homeState = stateIndex(HOME_PHI_IDX, params.homeThetaIdx, 1);

    const stageCamX = new Float32Array(S);
    const stageCamY = new Float32Array(S);
    const stageCamZ = new Float32Array(S);

    const backPtr = new Uint8Array(S * nStates);
    let prevCost = new Float32Array(nStates);
    let curCost = new Float32Array(nStates);
    let prevX = new Float32Array(nStates);
    let prevY = new Float32Array(nStates);
    let prevZ = new Float32Array(nStates);
    let curX = new Float32Array(nStates);
    let curY = new Float32Array(nStates);
    let curZ = new Float32Array(nStates);
    const activeMask = new Uint8Array(nStates);
    const topStates = new Int32Array(8);

    const evalTransCost = (
      ax: number,
      ay: number,
      az: number,
      tAx: number,
      tAy: number,
      tAz: number,
      bx: number,
      by: number,
      bz: number,
      tBx: number,
      tBy: number,
      tBz: number,
      maxRelMove: number,
      maxAngleStep: number,
    ): number => {
      const relAx = ax - tAx, relAy = ay - tAy, relAz = az - tAz;
      const relBx = bx - tBx, relBy = by - tBy, relBz = bz - tBz;
      const relALen = Math.hypot(relAx, relAy, relAz) || 1;
      const relBLen = Math.hypot(relBx, relBy, relBz) || 1;
      const dRel = Math.hypot(relBx - relAx, relBy - relAy, relBz - relAz);
      const cosAng = clamp(
        (relBx * relAx + relBy * relAy + relBz * relAz) / (relBLen * relALen),
        -1,
        1,
      );
      const dAng = Math.acos(cosAng);
      const mNorm = dRel / maxRelMove;
      const aNorm = dAng / maxAngleStep;

      // Guard against player zipping past the camera (rapid horizontal reversal or close pass-through!)
      let passPenalty = 0;
      const hALen = Math.hypot(relAx, relAz);
      const hBLen = Math.hypot(relBx, relBz);
      if (hALen > 1 && hBLen > 1) {
        const cosH = clamp((relAx * relBx + relAz * relBz) / (hALen * hBLen), -1, 1);
        if (cosH < 0.25) {
          const f = 0.25 - cosH;
          passPenalty += 520 * f * f;
        }
      }
      const dRx = relBx - relAx, dRy = relBy - relAy, dRz = relBz - relAz;
      const dR2 = dRx * dRx + dRy * dRy + dRz * dRz;
      const tClose = dR2 > 1e-4 ? clamp(-(relAx * dRx + relAy * dRy + relAz * dRz) / dR2, 0, 1) : 0;
      const minRelDist = Math.hypot(
        relAx + dRx * tClose,
        relAy + dRy * tClose,
        relAz + dRz * tClose,
      );
      if (minRelDist < 92) {
        const p = (92 - minRelDist) / 48;
        passPenalty += 950 * p * p;
      }
      if (minRelDist < V3_PLAYER_CLEARANCE) passPenalty += 1e7;

      return 7.5 * mNorm * mNorm + 5.5 * aNorm * aNorm + passPenalty;
    };

    // Unary cost U(j, s) — runs closestPoint BEFORE classifyPoint (~3x speedup!)
    const evalUnary = (j: number, pIdx: number, tIdx: number, rIdx: number): number => {
      const idx = stageIndices[j];
      const shot = guide.tuning[idx - seg.start];
      const tx = tX[idx], ty = tY[idx], tz = tZ[idx];
      computeCandidatePos(j, pIdx, tIdx, rIdx, candPos);
      const cx = candPos[0], cy = candPos[1], cz = candPos[2];

      const phiDeg = PHI_DEG[pIdx];
      const thetaDeg = THETA_DEG[tIdx];

      // Relax behind-player azimuth force during spirals
      const sp = spiralW[j];
      const cf = corridorFastW[j];
      const speedBias = (1.0 + 2.0 * smoothstep(400, 1200, stageHorizSpd[j])) * (1.0 - 0.65 * sp);

      // Outside fast tight corridors, strongly prefer the configured orbit angle.
      // Inside fast tight corridors, commit cleanly to axial behind (0°) OR in-front (180°)
      // and strongly penalize sideways angles (±45°..±135°) where the player flashes past the lens!
      const phiRad = phiDeg * DEG2RAD;
      const sinPhi = Math.abs(Math.sin(phiRad));
      const angleError = ((phiDeg - v3.angle + 540) % 360) - 180;
      const normalPhiPen = (angleError / 60) * (angleError / 60);
      const axialPhiPen =
        3.6 * sinPhi * sinPhi + (Math.cos(phiRad) < 0 ? 1.15 : 0.0);
      const phiPen = normalPhiPen * (1.0 - cf) + axialPhiPen * cf;

      const eCorrAxial = cf * 240.0 * sinPhi * sinPhi;
      const candDist = Math.hypot(cx - tx, cy - ty, cz - tz);

      const ePref =
        speedBias * 8.0 * phiPen +
        eCorrAxial +
        distanceCost(candDist, shot) +
        6.0 * ((thetaDeg - params.thetaPrefDeg) / 30) * ((thetaDeg - params.thetaPrefDeg) / 30);

      const lx = lookX[j] + (apexX[j] - lookX[j]) * (0.45 * mvArr[j]);
      const ly = lookY[j] + (apexY[j] - lookY[j]) * (0.45 * mvArr[j]);
      const lz = lookZ[j] + (apexZ[j] - lookZ[j]) * (0.45 * mvArr[j]);
      const ldx = lx - cx, ldy = ly - cy, ldz = lz - cz;
      const lHoriz = Math.hypot(ldx, ldz);
      const pitchAbs = Math.abs(Math.atan2(ldy, Math.max(1e-3, lHoriz)));
      const ePitch = pitchAbs > MAX_PITCH_RAD ? 1200 : 0;

      // Corridor centering 0.5s ahead
      let eCorr = 0;
      const corrJ = Math.min(S - 1, j + corrLookaheadStages);
      if (hasCorr[corrJ]) {
        const dxC = cx - corrX[corrJ];
        const dzC = cz - corrZ[corrJ];
        const lat = dxC * -dirZ[corrJ] + dzC * dirX[corrJ];
        const norm = lat / corrHalfW[corrJ];
        eCorr = 55.0 * norm * norm;
      }

      if (!collider || collider.nodeCount === 0) {
        return ePref + ePitch + eCorr;
      }

      // 1. Wall clearance FIRST (fast AABB-pruned query)
      const comfortZone = shot.wallBuffer;
      let clearance = comfortZone;
      let hasClearFrontNeighbor = false;
      if (collider.closestPoint(cx, cy, cz, comfortZone, TRI_COLLIDE, cpHit)) {
        clearance = cpHit.dist;
        const isSolid = (cpHit.flags & TRI_SOFT_LOS) === 0;
        if (isSolid && !cpHit.front) {
          return 1e6 + ePref;
        }
        const minClear = 24;
        if (clearance < minClear) {
          return 1e6 + (minClear - clearance) * 1500 + ePref;
        }
        if (isSolid && cpHit.front) {
          hasClearFrontNeighbor = true;
        }
      }

      // 2. Only run 6-ray classifyPoint when no front-facing solid wall is within comfort zone
      if (!hasClearFrontNeighbor && collider.classifyPoint(cx, cy, cz) !== POINT_OPEN) {
        return 1e6 + ePref;
      }

      const eClear = v4 ? v4WallCost(clearance, shot) : wallCost(clearance, shot);

      // 3. Hard Line-of-Sight to player torso
      if (!collider.hasLineOfSight(cx, cy, cz, tx, ty, tz, TRI_BLOCK_LOS)) {
        return 1e4 + eClear + ePref + ePitch;
      }

      let eLos = 0;
      if (!collider.hasLineOfSight(cx, cy, cz, tx, ty, tz, TRI_SOFT_LOS)) {
        eLos += 18;
      }
      let blockedParts = 0;
      if (!collider.hasLineOfSight(cx, cy, cz, tx, footY[idx], tz, TRI_BLOCK_LOS)) blockedParts++;
      if (!collider.hasLineOfSight(cx, cy, cz, tx, headY[idx], tz, TRI_BLOCK_LOS)) blockedParts++;
      eLos += 60 * blockedParts;

      if (!collider.hasLineOfSight(cx, cy, cz, lx, ly, lz, TRI_BLOCK_LOS)) {
        eLos += 80;
      }

      // 4. E_stare: penalize wall immediately behind the player filling the backdrop!
      let eStare = 0;
      const toTx = tx - cx, toTy = ty - cy, toTz = tz - cz;
      const toTLen = Math.hypot(toTx, toTy, toTz);
      if (toTLen > 1) {
        const inv = 1.0 / toTLen;
        const rdx = toTx * inv, rdy = toTy * inv, rdz = toTz * inv;
        if (
          collider.raycast(
            tx + rdx * 8,
            ty + rdy * 8,
            tz + rdz * 8,
            rdx,
            rdy,
            rdz,
            160,
            TRI_BLOCK_LOS,
            rayHit,
          )
        ) {
          const stareWeight = stageIsWallclimb[j] ? 85.0 : 50.0;
          eStare = stareWeight * (1.0 - Math.min(1.0, rayHit.t / 160.0));
        }
      }

      return ePref + ePitch + eCorr + eClear + eLos + eStare;
    };

    const runViterbiWindow = (
      jStart: number,
      jEnd: number,
      blockedEdges: Set<number> | null,
      chosenStates: Uint8Array,
      useBoundaries: boolean,
    ) => {
      prevCost.fill(1e12);
      const maxRelMove = Math.max(25, dtStage * 350);
      const maxAngleStep = Math.max(0.08, dtStage * 80 * DEG2RAD);

      for (let j = jStart; j <= jEnd; j++) {
        curCost.fill(1e12);
        activeMask.fill(0);

        if (j === jStart) {
          activeMask.fill(1);
        } else {
          let nTop = 0;
          for (let s = 0; s < nStates; s++) {
            const c = prevCost[s];
            if (c >= 1e11) continue;
            if (nTop < 6) {
              topStates[nTop++] = s;
            } else {
              let worstSlot = 0;
              let worstVal = prevCost[topStates[0]];
              for (let k = 1; k < 6; k++) {
                const v = prevCost[topStates[k]];
                if (v > worstVal) {
                  worstVal = v;
                  worstSlot = k;
                }
              }
              if (c < worstVal) topStates[worstSlot] = s;
            }
          }
          if (nTop === 0) {
            activeMask.fill(1);
          } else {
            activeMask[homeState] = 1;
            for (let k = 0; k < nTop; k++) {
              const st = topStates[k];
              const p0 = Math.floor(st / (N_THETA * nRad));
              const rem = st - p0 * N_THETA * nRad;
              const t0 = Math.floor(rem / nRad);
              const r0i = rem - t0 * nRad;
              for (let dp = -2; dp <= 2; dp++) {
                const p = (p0 + dp + N_PHI) % N_PHI;
                for (let dt = -1; dt <= 1; dt++) {
                  const t = t0 + dt;
                  if (t < 0 || t >= N_THETA) continue;
                  for (let dr = -1; dr <= 1; dr++) {
                    const r = r0i + dr;
                    if (r < 0 || r >= nRad) continue;
                    activeMask[stateIndex(p, t, r)] = 1;
                  }
                }
              }
            }
            // In fast tight corridors, also keep the opposite axial state (behind <-> in-front) active
            if (corridorFastW[j] > 0.15) {
              activeMask[stateIndex(N_PHI - 1, params.homeThetaIdx, 1)] = 1;
            }
          }
        }

        const idxCur = stageIndices[j];
        const idxPrev = j > 0 ? stageIndices[j - 1] : idxCur;

        for (let p = 0; p < N_PHI; p++) {
          for (let t = 0; t < N_THETA; t++) {
            for (let r = 0; r < nRad; r++) {
              const s = stateIndex(p, t, r);
              if (!activeMask[s]) continue;

              const uCost = evalUnary(j, p, t, r);
              curX[s] = candPos[0];
              curY[s] = candPos[1];
              curZ[s] = candPos[2];

              if (j === jStart) {
                let startCost = uCost;
                if (useBoundaries && jStart > 0) {
                  const bIdx = stageIndices[jStart - 1];
                  startCost += evalTransCost(
                    stageCamX[jStart - 1], stageCamY[jStart - 1], stageCamZ[jStart - 1],
                    tX[bIdx], tY[bIdx], tZ[bIdx],
                    curX[s], curY[s], curZ[s],
                    tX[idxCur], tY[idxCur], tZ[idxCur],
                    maxRelMove,
                    maxAngleStep,
                  );
                }
                curCost[s] = startCost;
                backPtr[j * nStates + s] = s;
                continue;
              }

              let bestPrevCost = 1e12;
              let bestPrevState = homeState;

              for (let dp = -1; dp <= 1; dp++) {
                const pp = (p + dp + N_PHI) % N_PHI;
                for (let dt = -1; dt <= 1; dt++) {
                  const pt = t + dt;
                  if (pt < 0 || pt >= N_THETA) continue;
                  for (let dr = -1; dr <= 1; dr++) {
                    const pr = r + dr;
                    if (pr < 0 || pr >= nRad) continue;
                    const ps = stateIndex(pp, pt, pr);
                    const pc = prevCost[ps];
                    if (pc >= 1e11) continue;
                    if (blockedEdges && blockedEdges.has((j * nStates + ps) * nStates + s)) {
                      continue;
                    }

                    const transCost = evalTransCost(
                      prevX[ps], prevY[ps], prevZ[ps],
                      tX[idxPrev], tY[idxPrev], tZ[idxPrev],
                      curX[s], curY[s], curZ[s],
                      tX[idxCur], tY[idxCur], tZ[idxCur],
                      maxRelMove,
                      maxAngleStep,
                    );
                    const total = pc + transCost;
                    if (total < bestPrevCost) {
                      bestPrevCost = total;
                      bestPrevState = ps;
                    }
                  }
                }
              }

              // Fallback with REAL transition cost + jump penalty when all 27 neighbors were pruned/blocked
              if (bestPrevCost >= 1e11) {
                for (let ps = 0; ps < nStates; ps++) {
                  const pc = prevCost[ps];
                  if (pc >= 1e11 || blockedEdges?.has((j * nStates + ps) * nStates + s)) continue;
                  const tc = evalTransCost(
                    prevX[ps], prevY[ps], prevZ[ps],
                    tX[idxPrev], tY[idxPrev], tZ[idxPrev],
                    curX[s], curY[s], curZ[s],
                    tX[idxCur], tY[idxCur], tZ[idxCur],
                    maxRelMove,
                    maxAngleStep,
                  );
                  const total = pc + tc + 400;
                  if (total < bestPrevCost) {
                    bestPrevCost = total;
                    bestPrevState = ps;
                  }
                }
              }

              curCost[s] = uCost + bestPrevCost;
              backPtr[j * nStates + s] = bestPrevState;
            }
          }
        }

        const tmpC = prevCost; prevCost = curCost; curCost = tmpC;
        const tmpX = prevX; prevX = curX; curX = tmpX;
        const tmpY = prevY; prevY = curY; curY = tmpY;
        const tmpZ = prevZ; prevZ = curZ; curZ = tmpZ;
      }

      // Backtrack terminal state (honouring right boundary transition cost on window re-solves)
      let bestEnd = homeState;
      let bestEndCost = 1e12;
      const idxEnd = stageIndices[jEnd];
      const hasRightBoundary = useBoundaries && jEnd < S - 1;
      const idxNext = hasRightBoundary ? stageIndices[jEnd + 1] : idxEnd;

      for (let s = 0; s < nStates; s++) {
        let c = prevCost[s];
        if (c >= 1e11) continue;
        if (hasRightBoundary) {
          c += evalTransCost(
            prevX[s], prevY[s], prevZ[s],
            tX[idxEnd], tY[idxEnd], tZ[idxEnd],
            stageCamX[jEnd + 1], stageCamY[jEnd + 1], stageCamZ[jEnd + 1],
            tX[idxNext], tY[idxNext], tZ[idxNext],
            maxRelMove,
            maxAngleStep,
          );
        }
        if (c < bestEndCost) {
          bestEndCost = c;
          bestEnd = s;
        }
      }
      chosenStates[jEnd] = bestEnd;
      for (let j = jEnd; j > jStart; j--) {
        chosenStates[j - 1] = backPtr[j * nStates + chosenStates[j]];
      }
    };

    const chosenStates = new Uint8Array(S);
    runViterbiWindow(0, S - 1, null, chosenStates, false);

    const fillStagePositions = (jLo: number, jHi: number) => {
      for (let j = jLo; j <= jHi; j++) {
        const st = chosenStates[j];
        const p = Math.floor(st / (N_THETA * nRad));
        const rem = st - p * N_THETA * nRad;
        const t = Math.floor(rem / nRad);
        const r = rem - t * nRad;
        computeCandidatePos(j, p, t, r, candPos);
        stageCamX[j] = candPos[0];
        stageCamY[j] = candPos[1];
        stageCamZ[j] = candPos[2];
      }
    };
    fillStagePositions(0, S - 1);

    // Re-solve ±3s windows around any wall-crossing transition edge (sweeps 3 thick-capsule sub-points)
    if (collider && collider.nodeCount > 0 && S > 2) {
      const blockedEdges = new Set<number>();
      const windowStages = Math.max(8, Math.round(3.0 / Math.max(0.015, dtStage)));
      const maxPasses = 6;
      for (let pass = 0; pass < maxPasses; pass++) {
        let badJ = -1;
        for (let j = 1; j < S; j++) {
          const x0 = stageCamX[j - 1], y0 = stageCamY[j - 1], z0 = stageCamZ[j - 1];
          const x1 = stageCamX[j], y1 = stageCamY[j], z1 = stageCamZ[j];
          let blocked = !collider.hasLineOfSight(x0, y0, z0, x1, y1, z1, TRI_COLLIDE);
          if (!blocked) {
            for (let sub = 1; sub <= 3; sub++) {
              const sf = sub * 0.25;
              const mx = x0 + (x1 - x0) * sf;
              const my = y0 + (y1 - y0) * sf;
              const mz = z0 + (z1 - z0) * sf;
              if (
                (collider.closestPoint(mx, my, mz, 28, TRI_COLLIDE, cpHit) &&
                  (cpHit.flags & TRI_SOFT_LOS) === 0 &&
                  (!cpHit.front || cpHit.dist < 26)) ||
                collider.classifyPoint(mx, my, mz) !== POINT_OPEN
              ) {
                blocked = true;
                break;
              }
            }
          }
          if (blocked) {
            blockedEdges.add((j * nStates + chosenStates[j - 1]) * nStates + chosenStates[j]);
            badJ = j;
            break;
          }
        }
        if (badJ < 0) break;
        const wLo = Math.max(0, badJ - windowStages);
        const wHi = Math.min(S - 1, badJ + windowStages);
        runViterbiWindow(wLo, wHi, blockedEdges, chosenStates, true);
        fillStagePositions(wLo, wHi);
      }
    }

    // Step 4: Upsample stage positions to every sample in [seg.start .. seg.end] via Catmull-Rom
    segX = new Float32Array(segLen);
    segY = new Float32Array(segLen);
    segZ = new Float32Array(segLen);

    if (S === 1) {
      segX.fill(stageCamX[0]);
      segY.fill(stageCamY[0]);
      segZ.fill(stageCamZ[0]);
    } else {
      let sCur = 0;
      for (let local = 0; local < segLen; local++) {
        const gIdx = seg.start + local;
        while (sCur < S - 2 && stageIndices[sCur + 1] < gIdx) sCur++;
        const i1 = stageIndices[sCur];
        const i2 = stageIndices[sCur + 1];
        const alpha = i2 > i1 ? clamp((gIdx - i1) / (i2 - i1), 0, 1) : 0;
        const s0 = Math.max(0, sCur - 1);
        const s3 = Math.min(S - 1, sCur + 2);
        segX[local] = catmullRom1D(stageCamX[s0], stageCamX[sCur], stageCamX[sCur + 1], stageCamX[s3], alpha);
        segY[local] = catmullRom1D(stageCamY[s0], stageCamY[sCur], stageCamY[sCur + 1], stageCamY[s3], alpha);
        segZ[local] = catmullRom1D(stageCamZ[s0], stageCamZ[sCur], stageCamZ[sCur + 1], stageCamZ[s3], alpha);
      }
    }

    // Odd-reflected zero-phase Gaussian smoothing (1.25× crane smoothing)
    const sigmaPosSamples = Math.max(1.2, params.sigmaPosSec * 1.25 * sps);
    if (!isShortStatic && segLen > 4) {
      gaussianSmoothZeroPhase(segX, sigmaPosSamples);
      gaussianSmoothZeroPhase(segY, sigmaPosSamples);
      gaussianSmoothZeroPhase(segZ, sigmaPosSamples);
    }

    // Iterative BVH boom-raycast + spherePushOut + distance clamp + light re-smooth
    const minDist = 104;

    const projectAllSamples = (pushRadius: number, boomMargin: number, doBoom: boolean): number => {
      let maxCorr = 0;
      for (let local = 0; local < segLen; local++) {
        const gIdx = seg.start + local;
        const tx = tX[gIdx], ty = tY[gIdx], tz = tZ[gIdx];
        let cx = segX[local], cy = segY[local], cz = segZ[local];
        const origX = cx, origY = cy, origZ = cz;
        const maxDist = guide.tuning[local].far * 1.5;

        if (collider && collider.nodeCount > 0) {
          // a) Safe boom raycast from torso -> camera (NEVER pushes past hit.t!)
          if (doBoom) {
            const dx = cx - tx, dy = cy - ty, dz = cz - tz;
            const dist = Math.hypot(dx, dy, dz);
            if (dist > 1) {
              const inv = 1.0 / dist;
              const rdx = dx * inv, rdy = dy * inv, rdz = dz * inv;
              if (collider.raycast(tx, ty, tz, rdx, rdy, rdz, dist, TRI_BLOCK_LOS, rayHit)) {
                const sd = safeBoomDist(rayHit.t, boomMargin);
                if (sd < dist) {
                  cx = tx + rdx * sd;
                  cy = ty + rdy * sd;
                  cz = tz + rdz * sd;
                }
              }
            }
          }

          // b) Sphere push-out against solid & translucent triangles
          pushBuf[0] = cx;
          pushBuf[1] = cy;
          pushBuf[2] = cz;
          collider.spherePushOut(pushBuf, pushRadius, doBoom ? 4 : 6);
          cx = pushBuf[0];
          cy = pushBuf[1];
          cz = pushBuf[2];

          // c) If still classified SOLID/VOID or sitting behind a solid backface (thin corner/pillar), rescue into playable volume
          const insideBackface =
            collider.closestPoint(cx, cy, cz, pushRadius, TRI_COLLIDE, cpHit) &&
            (cpHit.flags & TRI_SOFT_LOS) === 0 &&
            !cpHit.front;
          if (insideBackface || collider.classifyPoint(cx, cy, cz) !== POINT_OPEN) {
            const dx2 = cx - tx, dy2 = cy - ty, dz2 = cz - tz;
            const d2 = Math.hypot(dx2, dy2, dz2);
            if (d2 > 1) {
              const inv2 = 1.0 / d2;
              if (collider.raycast(tx, ty, tz, dx2 * inv2, dy2 * inv2, dz2 * inv2, d2, TRI_COLLIDE, rayHit)) {
                const sd = safeBoomDist(rayHit.t, boomMargin);
                cx = tx + dx2 * inv2 * sd;
                cy = ty + dy2 * inv2 * sd;
                cz = tz + dz2 * inv2 * sd;
              } else {
                cx = tx + dx2 * 0.65;
                cy = ty + dy2 * 0.65;
                cz = tz + dz2 * 0.65;
              }
              pushBuf[0] = cx;
              pushBuf[1] = cy;
              pushBuf[2] = cz;
              collider.spherePushOut(pushBuf, Math.max(18, pushRadius - 2), 6);
              cx = pushBuf[0];
              cy = pushBuf[1];
              cz = pushBuf[2];
            }
          }
        }

        // d) Clamp distance into [minDist, maxDist]
        if (doBoom) {
          const ddx = cx - tx, ddy = cy - ty, ddz = cz - tz;
          const dd = Math.hypot(ddx, ddy, ddz);
          if (dd > maxDist && dd > 1) {
            const sc = maxDist / dd;
            cx = tx + ddx * sc;
            cy = ty + ddy * sc;
            cz = tz + ddz * sc;
          } else if (dd < minDist && dd > 1) {
            const inv = 1.0 / dd;
            const tryX = tx + ddx * inv * minDist;
            const tryY = ty + ddy * inv * minDist;
            const tryZ = tz + ddz * inv * minDist;
            if (!collider || collider.hasLineOfSight(tx, ty, tz, tryX, tryY, tryZ, TRI_COLLIDE)) {
              cx = tryX;
              cy = tryY;
              cz = tryZ;
            }
          }
        }

        const corr = Math.hypot(cx - origX, cy - origY, cz - origZ);
        if (corr > maxCorr) maxCorr = corr;
        segX[local] = cx;
        segY[local] = cy;
        segZ[local] = cz;
      }
      return maxCorr;
    };

    if (collider && collider.nodeCount > 0) {
      // Blend toward the smoothed positions while preserving clearance at the recorded samples.
      const isWallSafe = (
        px: number,
        py: number,
        pz: number,
        minSolidClear: number,
        tx: number,
        ty: number,
        tz: number,
      ): boolean => {
        if (collider.closestPoint(px, py, pz, minSolidClear, TRI_COLLIDE, cpHit)) {
          if ((cpHit.flags & TRI_SOFT_LOS) === 0 && (!cpHit.front || cpHit.dist < minSolidClear)) {
            return false;
          }
        }
        if (collider.classifyPoint(px, py, pz) !== POINT_OPEN) return false;
        if (!collider.hasLineOfSight(tx, ty, tz, px, py, pz, TRI_BLOCK_LOS)) return false;
        return true;
      };

      const tmpSX = new Float32Array(segLen);
      const tmpSY = new Float32Array(segLen);
      const tmpSZ = new Float32Array(segLen);
      const wallConstrainedSmooth = (sigmaSec: number, minClear: number) => {
        if (isShortStatic || segLen <= 4) return;
        tmpSX.set(segX);
        tmpSY.set(segY);
        tmpSZ.set(segZ);
        const sig = Math.max(0.9, sigmaSec * sps);
        gaussianSmoothZeroPhase(tmpSX, sig);
        gaussianSmoothZeroPhase(tmpSY, sig);
        gaussianSmoothZeroPhase(tmpSZ, sig);

        for (let local = 0; local < segLen; local++) {
          const gIdx = seg.start + local;
          const tx = tX[gIdx], ty = tY[gIdx], tz = tZ[gIdx];
          const ox = segX[local], oy = segY[local], oz = segZ[local];
          const sx = tmpSX[local], sy = tmpSY[local], sz = tmpSZ[local];
          if (isWallSafe(sx, sy, sz, minClear, tx, ty, tz)) {
            segX[local] = sx;
            segY[local] = sy;
            segZ[local] = sz;
          } else {
            // Accept the smoothest partial blend along [safe -> smooth] that stays strictly wall-free!
            let loA = 0.0;
            let hiA = 1.0;
            for (let b = 0; b < 4; b++) {
              const midA = (loA + hiA) * 0.5;
              const bx = ox + (sx - ox) * midA;
              const by = oy + (sy - oy) * midA;
              const bz = oz + (sz - oz) * midA;
              if (isWallSafe(bx, by, bz, minClear, tx, ty, tz)) {
                loA = midA;
              } else {
                hiA = midA;
              }
            }
            if (loA > 0.01) {
              segX[local] = ox + (sx - ox) * loA;
              segY[local] = oy + (sy - oy) * loA;
              segZ[local] = oz + (sz - oz) * loA;
            }
          }
        }
      };

      const pushMidpointCorners = (midRadius: number) => {
        for (let local = 0; local < segLen - 1; local++) {
          const mx = (segX[local] + segX[local + 1]) * 0.5;
          const my = (segY[local] + segY[local + 1]) * 0.5;
          const mz = (segZ[local] + segZ[local + 1]) * 0.5;
          if (
            collider.closestPoint(mx, my, mz, midRadius, TRI_COLLIDE, cpHit) &&
            (cpHit.flags & TRI_SOFT_LOS) === 0 &&
            (!cpHit.front || cpHit.dist < midRadius)
          ) {
            pushBuf[0] = mx;
            pushBuf[1] = my;
            pushBuf[2] = mz;
            collider.spherePushOut(pushBuf, midRadius + 4, 4);
            const dx = pushBuf[0] - mx;
            const dy = pushBuf[1] - my;
            const dz = pushBuf[2] - mz;
            segX[local] += dx * 0.75;
            segY[local] += dy * 0.75;
            segZ[local] += dz * 0.75;
            segX[local + 1] += dx * 0.75;
            segY[local + 1] += dy * 0.75;
            segZ[local + 1] += dz * 0.75;
          }
        }
      };

      const sigmas = [0.36, 0.24, 0.16, 0.10, 0.06];
      for (let it = 0; it < sigmas.length; it++) {
        projectAllSamples(32, 36, true);
        pushMidpointCorners(24);
        wallConstrainedSmooth(sigmas[it], 28);
      }
      // Final gentle wall-clear polish (only touches points still <28u, then micro wall-constrained smooth)
      projectAllSamples(28, 32, false);
      wallConstrainedSmooth(0.05, 26);
    }
      segWallclimbTicks = totalWallclimbTicks - wcBefore;
    }

    // Snapshot pre-flight coordinates before `repairDroneFlight` so pin/angle edits skip Stage 1 & smoothing!
    const preSegX = cachedSeg ? cachedSeg.preSegX : new Float32Array(segX);
    const preSegY = cachedSeg ? cachedSeg.preSegY : new Float32Array(segY);
    const preSegZ = cachedSeg ? cachedSeg.preSegZ : new Float32Array(segZ);

    if (collider && collider.nodeCount > 0) {
      repairDroneFlight(
        collider, seg.start, segX, segY, segZ, tX, tY, tZ, tSec, flightCuts, smoothEdges,
        v3, guide, v4, race?.frames, cfg.motion,
        { ticks: input.ticks, tickRate, pins: cfg.pins, sections: cfg.sections },
      );
    }

    // Step 5: Compute unwrapped yaw, clamped pitch, banking roll, and dynamic speed FOV
    const segYaw = new Float32Array(segLen);
    const segPitch = new Float32Array(segLen);
    const segRoll = new Float32Array(segLen);
    const segFov = new Float32Array(segLen);

    let sCur = 0;
    let lastValidYaw = 0;
    let firstValidIdx = -1;

    for (let local = 0; local < segLen; local++) {
      const gIdx = seg.start + local;
      while (sCur < S - 2 && stageIndices[sCur + 1] < gIdx) sCur++;
      const sNext = Math.min(S - 1, sCur + 1);
      const i1 = stageIndices[sCur];
      const i2 = stageIndices[sNext];
      const a = i2 > i1 ? clamp((gIdx - i1) / (i2 - i1), 0, 1) : 0;

      const mv = mvArr[sCur] + (mvArr[sNext] - mvArr[sCur]) * a;
      const lx0 = lookX[sCur] + (lookX[sNext] - lookX[sCur]) * a;
      const ly0 = lookY[sCur] + (lookY[sNext] - lookY[sCur]) * a;
      const lz0 = lookZ[sCur] + (lookZ[sNext] - lookZ[sCur]) * a;
      const ax0 = apexX[sCur] + (apexX[sNext] - apexX[sCur]) * a;
      const ay0 = apexY[sCur] + (apexY[sNext] - apexY[sCur]) * a;
      const az0 = apexZ[sCur] + (apexZ[sNext] - apexZ[sCur]) * a;

      const mixA = 0.45 * mv;
      let targetX = lx0 + (ax0 - lx0) * mixA;
      let targetY = ly0 + (ay0 - ly0) * mixA;
      let targetZ = lz0 + (az0 - lz0) * mixA;

      // Guarantee target lead keeps pogo-smoothed player inside central safe zone
      const basePx = smoothPX[local];
      const basePy = smoothPY[local];
      const basePz = smoothPZ[local];
      const toPx = basePx - segX[local];
      const toPy = basePy - segY[local];
      const toPz = basePz - segZ[local];
      const distP = Math.hypot(toPx, toPy, toPz) || 1;
      const leadDx = targetX - basePx;
      const leadDy = targetY - basePy;
      const leadDz = targetZ - basePz;
      const leadDist = Math.hypot(leadDx, leadDy, leadDz);
      const maxSafeLead = distP * 0.24;
      if (leadDist > maxSafeLead && leadDist > 1e-3) {
        const sc = maxSafeLead / leadDist;
        targetX = basePx + leadDx * sc;
        targetY = basePy + leadDy * sc;
        targetZ = basePz + leadDz * sc;
      }

      const dx = targetX - segX[local];
      const dy = targetY - segY[local];
      const dz = targetZ - segZ[local];
      const len = Math.hypot(dx, dy, dz) || 1;
      const horiz = Math.hypot(dx, dz);

      let rawYaw = lastValidYaw;
      if (horiz / len > 0.22) {
        rawYaw = Math.atan2(-dx, -dz);
        if (firstValidIdx >= 0) {
          let diff = rawYaw - lastValidYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          rawYaw = lastValidYaw + diff;
        } else {
          firstValidIdx = local;
        }
        lastValidYaw = rawYaw;
      }
      segYaw[local] = rawYaw;
      segPitch[local] = clamp(Math.atan2(dy, Math.max(1e-3, horiz)), -MAX_PITCH_RAD, MAX_PITCH_RAD);

      const spd3d = Math.hypot(vX[gIdx], vY[gIdx], vZ[gIdx]);
      segFov[local] = cfg.dynamicFov
        ? cfg.baseFov + 8.0 * smoothstep(600, 2400, spd3d)
        : cfg.baseFov;
    }

    // Backfill any initial near-vertical samples with the first valid yaw (prevents start jump!)
    if (firstValidIdx > 0) {
      const initY = segYaw[firstValidIdx];
      for (let local = 0; local < firstValidIdx; local++) {
        segYaw[local] = initY;
      }
    }

    // Smooth yaw, pitch, FOV zero-phase (time-normalized using `sps`)
    if (!isShortStatic && segLen > 4) {
      const angSigma = Math.max(1.2, 0.30 * sps);
      gaussianSmoothZeroPhase(segYaw, angSigma);
      gaussianSmoothZeroPhase(segPitch, angSigma);
      gaussianSmoothZeroPhase(segFov, Math.max(1.5, 0.5 * sps));
      for (let local = 0; local < segLen; local++) {
        segPitch[local] = clamp(segPitch[local], -MAX_PITCH_RAD, MAX_PITCH_RAD);
      }
    }

    // Silky Soft-Deadzone Frustum Guard + Smooth Close-Quarters FOV Assist:
    // 1. Generous central deadzone lets pogos & small strafes bounce naturally inside the frame with ZERO camera bobbing!
    // 2. Excess corrections are ALWAYS zero-phase Gaussian smoothed -> zero mechanical kinks, zero angular whip!
    {
      const guardMaxPitch = 76 * DEG2RAD;
      const corrYaw = new Float32Array(segLen);
      const corrPitch = new Float32Array(segLen);

      // Smooth FOV assist when walls squeeze the camera close to the runner
      for (let local = 0; local < segLen; local++) {
        const gIdx = seg.start + local;
        const bodyMidY = (footY[gIdx] + headY[gIdx]) * 0.5;
        const halfH = Math.max(30, (headY[gIdx] - footY[gIdx]) * 0.5 + 8);
        const pLen = Math.hypot(tX[gIdx] - segX[local], bodyMidY - segY[local], tZ[gIdx] - segZ[local]) || 1;
        const bodyAngV = Math.atan2(halfH, Math.max(16, pLen));
        const reqHalfV = bodyAngV / 0.80;
        if (reqHalfV < 1.32) {
          const reqHoriz43Deg = (2 * Math.atan(Math.tan(reqHalfV) / 0.75)) * RAD2DEG;
          const maxAssistFov = Math.min(116, cfg.baseFov + 18);
          if (reqHoriz43Deg > segFov[local]) {
            segFov[local] = Math.min(maxAssistFov, reqHoriz43Deg);
          }
        }
      }
      if (!isShortStatic && segLen > 4) {
        gaussianSmoothZeroPhase(segFov, Math.max(1.5, 0.30 * sps));
      }

      // 2 smooth deadzone passes: only nudge when player actually nears the frame edge (e.g. Jump 8 spiral!)
      for (let pass = 0; pass < 2; pass++) {
        corrYaw.fill(0);
        corrPitch.fill(0);
        for (let local = 0; local < segLen; local++) {
          const gIdx = seg.start + local;
          const bodyMidY = (footY[gIdx] + headY[gIdx]) * 0.5;
          const halfH = Math.max(30, (headY[gIdx] - footY[gIdx]) * 0.5 + 8);
          const pdx = tX[gIdx] - segX[local];
          const pdy = bodyMidY - segY[local];
          const pdz = tZ[gIdx] - segZ[local];
          const pLen = Math.hypot(pdx, pdy, pdz) || 1;
          const pHoriz = Math.hypot(pdx, pdz);

          const vHalf = Math.atan(0.75 * Math.tan(segFov[local] * DEG2RAD * 0.5));
          const hHalf = Math.atan(Math.tan(vHalf) * (16 / 9));
          const bodyAngV = Math.atan2(halfH, Math.max(16, pLen));
          const bodyAngH = Math.atan2(22, Math.max(16, pLen));

          // Generous comfortable deadzone so pogos never bob the camera, tightening smoothly only near frame border
          const maxPitchOff = Math.max(0.03, Math.min(14 * DEG2RAD, vHalf * 0.86 - bodyAngV));
          const maxYawOff = Math.max(0.04, Math.min(18 * DEG2RAD, hHalf * 0.84 - bodyAngH));

          const exactPitch = clamp(Math.atan2(pdy, Math.max(1e-3, pHoriz)), -guardMaxPitch, guardMaxPitch);
          const pErr = segPitch[local] - exactPitch;
          if (pErr > maxPitchOff) corrPitch[local] = -(pErr - maxPitchOff);
          else if (pErr < -maxPitchOff) corrPitch[local] = -(pErr + maxPitchOff);

          // Fade yaw nudging smoothly near zenith/nadir so overhead passes NEVER whip yaw!
          const horizRatio = pHoriz / pLen;
          const yawFade = smoothstep(0.22, 0.42, horizRatio);
          if (yawFade > 0.01) {
            const exactYaw = Math.atan2(-pdx, -pdz);
            let yErr = segYaw[local] - exactYaw;
            while (yErr > Math.PI) yErr -= Math.PI * 2;
            while (yErr < -Math.PI) yErr += Math.PI * 2;
            if (yErr > maxYawOff) corrYaw[local] = -(yErr - maxYawOff) * yawFade;
            else if (yErr < -maxYawOff) corrYaw[local] = -(yErr + maxYawOff) * yawFade;
          }
        }
        if (!isShortStatic && segLen > 4) {
          const corrSigma = Math.max(1.0, (pass === 0 ? 0.14 : 0.09) * sps);
          gaussianSmoothZeroPhase(corrYaw, corrSigma);
          gaussianSmoothZeroPhase(corrPitch, corrSigma);
        }
        for (let local = 0; local < segLen; local++) {
          segYaw[local] += corrYaw[local];
          segPitch[local] = clamp(segPitch[local] + corrPitch[local], -guardMaxPitch, guardMaxPitch);
        }
      }
    }

    // Banking roll from smoothed yaw rate (using actual time delta)
    if (!isShortStatic && segLen > 4) {
      for (let local = 0; local < segLen; local++) {
        const gIdx = seg.start + local;
        const iPrev = Math.max(0, local - 1);
        const iNext = Math.min(segLen - 1, local + 1);
        const spanSec = Math.max(0.015, tSec[seg.start + iNext] - tSec[seg.start + iPrev]);
        const yawRate = (segYaw[iNext] - segYaw[iPrev]) / spanSec;
        const hSpd = Math.hypot(vX[gIdx], vZ[gIdx]);
        segRoll[local] = clamp(0.06 * yawRate * (hSpd / 1000), -MAX_ROLL_RAD, MAX_ROLL_RAD);
      }
      gaussianSmoothZeroPhase(segRoll, Math.max(1.5, 0.3 * sps));
      for (let local = 1; local < segLen; local++) {
        const dt = Math.max(0.01, tSec[seg.start + local] - tSec[seg.start + local - 1]);
        const maxRollStep = 15 * DEG2RAD * dt;
        const delta = segRoll[local] - segRoll[local - 1];
        if (delta > maxRollStep) segRoll[local] = segRoll[local - 1] + maxRollStep;
        else if (delta < -maxRollStep) segRoll[local] = segRoll[local - 1] - maxRollStep;
      }
    }

    for (let local = 0; local < segLen; local++) {
      const gIdx = seg.start + local;
      outX[gIdx] = segX[local];
      outY[gIdx] = segY[local];
      outZ[gIdx] = segZ[local];
      framingPose.x = segX[local];
      framingPose.y = segY[local];
      framingPose.z = segZ[local];
      framingPose.yaw = segYaw[local];
      framingPose.pitch = segPitch[local];
      framingPose.roll = segRoll[local];
      framingPose.fov = segFov[local];
      frameDronePlayer(framingPose, tX[gIdx], input.originZ[gIdx], tZ[gIdx], headY[gIdx] + 2, 16 / 9);
      if (local > 0) {
        const delta = framingPose.yaw - outYaw[gIdx - 1];
        framingPose.yaw = outYaw[gIdx - 1] + Math.atan2(Math.sin(delta), Math.cos(delta));
      }
      outYaw[gIdx] = framingPose.yaw;
      outPitch[gIdx] = framingPose.pitch;
      outRoll[gIdx] = segRoll[local];
      outFov[gIdx] = framingPose.fov;
    }
    // Spread an edge-of-frame correction into the available lead-in and exit time.
    // Each relaxation still has to fit the body from the finalized camera position.
    for (let pass = 0; pass < 12; pass++) {
      for (let local = 1; local < segLen - 1; local++) {
        const i = seg.start + local;
        if (flightCuts[i] || flightCuts[i + 1]) continue;
        const t = (tSec[i] - tSec[i - 1]) / Math.max(0.001, tSec[i + 1] - tSec[i - 1]);
        framingPose.x = outX[i];
        framingPose.y = outY[i];
        framingPose.z = outZ[i];
        framingPose.yaw = outYaw[i - 1] + t * (outYaw[i + 1] - outYaw[i - 1]);
        framingPose.pitch = outPitch[i - 1] + t * (outPitch[i + 1] - outPitch[i - 1]);
        framingPose.roll = outRoll[i];
        framingPose.fov = outFov[i];
        frameDronePlayer(framingPose, tX[i], input.originZ[i], tZ[i], headY[i] + 2, 16 / 9);
        outYaw[i] = framingPose.yaw;
        outPitch[i] = framingPose.pitch;
        outFov[i] = framingPose.fov;
      }
    }

    // Save segment pre-flight & solved outputs into cache for instant pin/angle re-solves
    segCacheMap.set(segIdx, {
      guide,
      stageIndices,
      smoothPX,
      smoothPY,
      smoothPZ,
      lookX,
      lookY,
      lookZ,
      apexX,
      apexY,
      apexZ,
      mvArr,
      preSegX,
      preSegY,
      preSegZ,
      wallclimbTicks: segWallclimbTicks,
      solvedGuideKey: segGuideKey,
      solvedX: outX.slice(seg.start, seg.end + 1),
      solvedY: outY.slice(seg.start, seg.end + 1),
      solvedZ: outZ.slice(seg.start, seg.end + 1),
      solvedYaw: outYaw.slice(seg.start, seg.end + 1),
      solvedPitch: outPitch.slice(seg.start, seg.end + 1),
      solvedRoll: outRoll.slice(seg.start, seg.end + 1),
      solvedFov: outFov.slice(seg.start, seg.end + 1),
      solvedFlightCuts: flightCuts.slice(seg.start, seg.end + 1),
      solvedSmoothEdges: smoothEdges.slice(seg.start, seg.end + 1),
    });
  }

  const plan: DroneTrackData = {
    startTick: input.ticks[0],
    tickCount: N,
    ticks: new Int32Array(input.ticks),
    x: outX,
    y: outY,
    z: outZ,
    yaw: outYaw,
    pitch: outPitch,
    roll: outRoll,
    fov: outFov,
    segId,
    flightCuts,
    smoothEdges,
    paceSteps: v4 ? Math.max(4, Math.min(24, Math.ceil(480 / sps))) : undefined,
    cutTimes: race?.cutTimes,
    metrics: {
      openPct: 0, losPct: 0, inFovPct: 0, outOfFovCount: 0, maxOcclusionSec: 0, maxAngularVelDeg: 0,
      p99AngularVelDeg: 0, wallclimbTicks: totalWallclimbTicks, segmentCount: segments.length, solveMs: 0,
    },
  };
  const matched = v4 && collider?.nodeCount ? matchRoomShots(plan, input, collider, race) : undefined;
  plan.pacedTicks = planFlightTiming(plan, tickRate, race);
  const measured = v4 ? solveV4Aim(plan, input, collider, race, tick => {
    evaluateDroneTrack(plan, tick, framingPose);
    return framingPose;
  }, cfg.motion, matched) : plan;

  // Quantitative quality metrics using REAL time deltas `tSec[i] - tSec[i-1]`
  // Evaluate the same body box and projection used for framing.
  let checked = 0;
  let openCount = 0;
  let losCount = 0;
  let inFovCount = 0;
  let outOfFovCount = 0;
  let curOcclSec = 0;
  let maxOcclSec = 0;
  const angVels: number[] = [];
  const metricStride = N > 2500 ? 2 : 1;

  for (let i = 0; i < N; i += metricStride) {
    checked++;
    const prevIdx = Math.max(0, i - metricStride);
    const dt = i > 0 ? Math.max(0.01, tSec[i] - tSec[prevIdx]) : dtSample;

    if (!collider || collider.nodeCount === 0) {
      openCount++;
      losCount++;
    } else {
      if (collider.classifyPoint(measured.x[i], measured.y[i], measured.z[i]) === POINT_OPEN) openCount++;
      if (collider.hasLineOfSight(measured.x[i], measured.y[i], measured.z[i], tX[i], tY[i], tZ[i], TRI_BLOCK_LOS)) {
        losCount++;
        curOcclSec = 0;
      } else {
        curOcclSec += dt;
        if (curOcclSec > maxOcclSec) maxOcclSec = curOcclSec;
      }
    }

    const halfHeight = (headY[i] + 2 - input.originZ[i]) / 2;
    const slope = bodyFrustumSlope(tX[i] - measured.x[i], input.originZ[i] + halfHeight - measured.y[i],
      tZ[i] - measured.z[i], halfHeight, outYaw[i], outPitch[i], outRoll[i], 16 / 9);
    if (slope <= 0.75 * Math.tan(outFov[i] * DEG2RAD / 2)) {
      inFovCount++;
    } else {
      outOfFovCount++;
    }

    if (i >= metricStride && segId[i] === segId[prevIdx] && !flightCuts[i] && !flightCuts[prevIdx + 1]) {
      const dyaw = outYaw[i] - outYaw[prevIdx];
      const dpitch = outPitch[i] - outPitch[prevIdx];
      const degPerSec = (Math.hypot(dyaw, dpitch) * RAD2DEG) / dt;
      angVels.push(degPerSec);
    }
  }
  angVels.sort((a, b) => a - b);
  const maxAng = angVels.length > 0 ? angVels[angVels.length - 1] : 0;
  const p99Ang =
    angVels.length > 0
      ? angVels[Math.min(angVels.length - 1, Math.floor(angVels.length * 0.99))]
      : 0;

  const solveMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStartMs;

  plan.metrics = {
    openPct: checked > 0 ? (openCount / checked) * 100 : 100,
    losPct: checked > 0 ? (losCount / checked) * 100 : 100,
    inFovPct: checked > 0 ? (inFovCount / checked) * 100 : 100,
    outOfFovCount,
    maxOcclusionSec: maxOcclSec,
    maxAngularVelDeg: maxAng,
    p99AngularVelDeg: p99Ang,
    wallclimbTicks: totalWallclimbTicks,
    segmentCount: segments.length,
    solveMs,
  };
  return plan;
}

// Parameterize the checked flight by distance. Easing individual knots still lets a
// cluster of close knots nearly stop the drone while the player carries on.
const PACE_SUBSTEPS = 4;
function planFlightTiming(plan: DroneTrackData, rate: number, race?: RacePlan): Float64Array {
  const steps = plan.paceSteps ?? PACE_SUBSTEPS;
  const count = (plan.tickCount - 1) * steps + 1;
  const time = new Float64Array(count), distance = new Float64Array(count);
  const paced = new Float64Array(count);
  const paceWeight = race && new Float32Array(count).fill(1);
  const pose = createDronePose();
  let first = 0;
  for (let end = 0; end < plan.tickCount; end++) {
    if (end + 1 < plan.tickCount && plan.segId[end] === plan.segId[end + 1] && !plan.flightCuts?.[end + 1]) continue;
    const lo = first * steps, hi = end * steps;
    let x = 0, y = 0, z = 0;
    for (let k = lo; k <= hi; k++) {
      const i = Math.floor(k / steps);
      time[k] = plan.ticks[i] + (plan.ticks[Math.min(i+1,end)] - plan.ticks[i]) * (k % steps) / steps;
      evaluateDroneTrack(plan, time[k], pose);
      if (k > lo) distance[k] = distance[k-1] + Math.hypot(pose.x-x, pose.y-y, pose.z-z) + 0.001*(time[k]-time[k-1]);
      x = pose.x; y = pose.y; z = pose.z;
    }
    // The flight has already been checked against moving runners at its recorded
    // times. Limit how far the timing filter can displace it in tight traffic.
    // Ease the change in filter strength on both sides to avoid a speed step.
    if (race && paceWeight) {
      for (let i = first; i <= end; i++) {
        const r = race.input;
        const separation = (x: number, y: number, z: number) =>
          Math.hypot(plan.x[i] - x, plan.y[i] - y, plan.z[i] - z);
        let gap = separation(r.originX[i], r.originZ[i] + (r.flags[i] & FLAG_DUCKING ? 32 : 44), -r.originY[i]);
        for (const other of race.frames[i].others) gap = Math.min(gap, separation(...other.to));
        // Avoid retiming the camera into a runner during a tight pass.
        paceWeight[i * steps] = 0.12 + 0.88 * smoothstep(97, 166, gap);
      }
      for (let k = lo + 1; k <= hi; k++) {
        paceWeight[k] = Math.min(paceWeight[k], paceWeight[k - 1] + (time[k] - time[k - 1]) / (0.32 * rate));
      }
      for (let k = hi - 1; k >= lo; k--) {
        paceWeight[k] = Math.min(paceWeight[k], paceWeight[k + 1] + (time[k + 1] - time[k]) / (0.32 * rate));
      }
      for (const dir of [1, -1]) {
        for (let k = dir > 0 ? lo + 1 : hi - 1; k >= lo && k <= hi; k += dir) {
          const mix = Math.exp(-Math.abs(time[k] - time[k - dir]) / (0.06 * rate));
          paceWeight[k] += mix * (paceWeight[k - dir] - paceWeight[k]);
        }
      }
    }
    let cursor = lo;
    for (let k = lo; k <= hi; k++) {
      // Symmetric triangular time kernel. Shrink it at cuts to preserve both endpoints.
      const radius = Math.min(0.24 * rate * (paceWeight?.[k] ?? 1), time[k]-time[lo], time[hi]-time[k]);
      let sum = 0, weight = 0;
      let j = k;
      while (j > lo && time[k]-time[j-1] < radius) j--;
      for (; radius > 0 && j <= hi && time[j]-time[k] < radius; j++) {
        const w = (1-Math.abs(time[j]-time[k])/radius) * (time[Math.min(hi,j+1)]-time[Math.max(lo,j-1)]);
        sum += w * distance[j]; weight += w;
      }
      const goal = weight ? sum/weight : distance[k];
      while (cursor < hi-1 && distance[cursor+1] < goal) cursor++;
      const next = Math.min(hi,cursor+1);
      const f = clamp((goal-distance[cursor]) / (distance[next]-distance[cursor] || 1), 0, 1);
      paced[k] = time[cursor] + f*(time[next]-time[cursor]);
      if (k > lo) paced[k] = Math.max(paced[k-1], paced[k]);
    }
    first = end+1;
  }
  return paced;
}

/**
 * Pure-function zero-allocation runtime evaluator for a pre-solved `DroneTrackData`.
 * Follows the checked polyline, smooth edges, and recorded cuts.
 */
export function evaluateDroneTrack(
  plan: DroneTrackData,
  demoTick: number,
  out: DronePose,
): void {
  const N = plan.tickCount;
  if (N === 0) {
    out.valid = false;
    return;
  }

  const ticks = plan.ticks;
  if (demoTick <= ticks[0]) {
    out.valid = true;
    out.x = plan.x[0];
    out.y = plan.y[0];
    out.z = plan.z[0];
    out.yaw = plan.yaw[0];
    out.pitch = plan.pitch[0];
    out.roll = plan.roll[0];
    out.fov = plan.fov[0];
    return;
  }
  if (demoTick >= ticks[N - 1]) {
    const last = N - 1;
    out.valid = true;
    out.x = plan.x[last];
    out.y = plan.y[last];
    out.z = plan.z[last];
    out.yaw = plan.yaw[last];
    out.pitch = plan.pitch[last];
    out.roll = plan.roll[last];
    out.fov = plan.fov[last];
    return;
  }

  let lo = 0;
  let hi = N - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid] <= demoTick) lo = mid;
    else hi = mid;
  }

  const aimLo = lo;
  const aimAlpha = (demoTick - ticks[lo]) / (ticks[hi] - ticks[lo]);
  const steps = plan.paceSteps ?? PACE_SUBSTEPS;
  if (plan.pacedTicks && plan.segId[lo] === plan.segId[hi] && !plan.flightCuts?.[hi]) {
    const u = steps * (demoTick - ticks[lo]) / (ticks[hi] - ticks[lo]);
    const sub = Math.min(steps-1, Math.floor(u));
    const k = steps * lo + sub;
    demoTick = plan.pacedTicks[k] + (u-sub)*(plan.pacedTicks[k+1]-plan.pacedTicks[k]);
    while (lo > 0 && demoTick < ticks[lo]) lo--;
    while (lo+2 < N && demoTick > ticks[lo+1]) lo++;
  }

  const i1 = lo;
  const i2 = lo + 1;
  const span = ticks[i2] - ticks[i1];
  const alpha = span > 0 ? clamp((demoTick - ticks[i1]) / span, 0, 1) : 0;

  if (plan.segId[i1] !== plan.segId[i2] || plan.flightCuts?.[i2]) {
    const pick = (plan.cutTimes ? demoTick < plan.cutTimes[i2] : alpha < 0.5) ? i1 : i2;
    out.valid = true;
    out.x = plan.x[pick];
    out.y = plan.y[pick];
    out.z = plan.z[pick];
    const step = plan.roomVelocity?.[pick];
    if (step) {
      out.x += (demoTick - ticks[pick]) * step[0];
      out.y += (demoTick - ticks[pick]) * step[1];
      out.z += (demoTick - ticks[pick]) * step[2];
    }
    out.yaw = plan.yaw[pick];
    out.pitch = plan.pitch[pick];
    out.roll = plan.roll[pick];
    out.fov = plan.fov[pick];
    if (step) {
      // Only orientation crosses a matched cut. The camera position always
      // stays in the room selected by the recording's exact timestamp.
      const before = i1 > 0 && plan.segId[i1 - 1] === plan.segId[i1] && !plan.flightCuts?.[i1] ? i1 - 1 : i1;
      const after = i2 + 1 < N && plan.segId[i2 + 1] === plan.segId[i2] && !plan.flightCuts?.[i2 + 1] ? i2 + 1 : i2;
      out.yaw = v4Angle(plan.yaw, ticks, before, i1, i2, after, alpha);
      out.pitch = v4Angle(plan.pitch, ticks, before, i1, i2, after, alpha);
    }
    return;
  }

  const seg = plan.segId[i1];
  const i0 = i1 > 0 && plan.segId[i1 - 1] === seg ? i1 - 1 : i1;
  const i3 = i2 + 1 < N && plan.segId[i2 + 1] === seg ? i2 + 1 : i2;

  out.valid = true;
  if (plan.smoothEdges?.[i2]) {
    const prev = plan.flightCuts?.[i1] ? i1 : i0;
    const next = plan.flightCuts?.[i3] ? i2 : i3;
    const bend = alpha * (1 - alpha);
    const left = bend * (1 - alpha) * span / (ticks[i2] - ticks[prev]);
    const right = -bend * alpha * span / (ticks[next] - ticks[i1]);
    const blend = alpha + bend * (2 * alpha - 1);
    out.x = flightCoordinate(plan.x, prev, i1, i2, next, blend, left, right);
    out.y = flightCoordinate(plan.y, prev, i1, i2, next, blend, left, right);
    out.z = flightCoordinate(plan.z, prev, i1, i2, next, blend, left, right);
  } else {
    // The worker checks these straight segments, including the space between recorded samples.
    out.x = plan.x[i1] + (plan.x[i2] - plan.x[i1]) * alpha;
    out.y = plan.y[i1] + (plan.y[i2] - plan.y[i1]) * alpha;
    out.z = plan.z[i1] + (plan.z[i2] - plan.z[i1]) * alpha;
  }
  const a = plan.paceSteps ? aimLo : i1, b = a + 1;
  const u = plan.paceSteps ? aimAlpha : alpha;
  if (plan.paceSteps) {
    const prev = a > 0 && (plan.segId[a - 1] === seg || plan.roomVelocity?.[a]) ? a - 1 : a;
    const next = b + 1 < N && (plan.segId[b + 1] === seg || plan.roomVelocity?.[b]) ? b + 1 : b;
    out.yaw = v4Angle(plan.yaw, ticks, prev, a, b, next, u);
    out.pitch = v4Angle(plan.pitch, ticks, prev, a, b, next, u);
    out.roll = v4Angle(plan.roll, ticks, prev, a, b, next, u);
    out.fov = v4Angle(plan.fov, ticks, prev, a, b, next, u);
    return;
  }
  out.yaw = plan.yaw[a] + (plan.yaw[b] - plan.yaw[a]) * u;
  out.pitch = plan.pitch[a] + (plan.pitch[b] - plan.pitch[a]) * u;
  out.roll = plan.roll[a] + (plan.roll[b] - plan.roll[a]) * u;
  out.fov = plan.fov[a] + (plan.fov[b] - plan.fov[a]) * u;
}

/**
 * Zero-allocation predictive live fallback controller used during the ~100–350ms while
 * the background Web Worker solves the full non-causal Viterbi+Gaussian plan.
 */
export class LiveDroneFallback {
  private initialized = false;
  private lastDemoTick = 0;
  private posX = 0;
  private posY = 0;
  private posZ = 0;
  private velX = 0;
  private velY = 0;
  private velZ = 0;
  private yaw = 0;
  private pitch = 0;
  private fov = 90;

  private readonly rayHit = createRayHit();
  private readonly pushBuf: [number, number, number] = [0, 0, 0];

  reset(): void {
    this.initialized = false;
  }

  update(
    targetX: number,
    targetY: number,
    targetZ: number,
    velThreeX: number,
    velThreeY: number,
    velThreeZ: number,
    eyeYawDeg: number,
    futureX: number,
    futureY: number,
    futureZ: number,
    demoTick: number,
    dt: number,
    collider: BspCollider | null,
    cfg: DronePlanConfig,
    out: DronePose,
  ): void {
    const params = getPresetParams(cfg.preset, cfg.distanceScale);
    const hSpd = Math.hypot(velThreeX, velThreeZ);
    const eyeRad = eyeYawDeg * DEG2RAD;
    let dx = Math.cos(eyeRad);
    let dz = -Math.sin(eyeRad);
    if (hSpd > 100) {
      const b = smoothstep(100, 400, hSpd);
      dx = dx * (1 - b) + (velThreeX / hSpd) * b;
      dz = dz * (1 - b) + (velThreeZ / hSpd) * b;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
    }

    const theta = params.thetaPrefDeg * DEG2RAD;
    let goalX = targetX - dx * Math.cos(theta) * params.r0;
    let goalY = targetY + Math.sin(theta) * params.r0;
    let goalZ = targetZ - dz * Math.cos(theta) * params.r0;

    if (collider && collider.nodeCount > 0) {
      const gx = goalX - targetX, gy = goalY - targetY, gz = goalZ - targetZ;
      const gDist = Math.hypot(gx, gy, gz);
      if (gDist > 1) {
        const inv = 1 / gDist;
        if (
          collider.raycast(
            targetX,
            targetY,
            targetZ,
            gx * inv,
            gy * inv,
            gz * inv,
            gDist,
            TRI_BLOCK_LOS,
            this.rayHit,
          )
        ) {
          const sd = safeBoomDist(this.rayHit.t, 22);
          goalX = targetX + gx * inv * sd;
          goalY = targetY + gy * inv * sd;
          goalZ = targetZ + gz * inv * sd;
        }
      }
      this.pushBuf[0] = goalX;
      this.pushBuf[1] = goalY;
      this.pushBuf[2] = goalZ;
      collider.spherePushOut(this.pushBuf, 18, 3);
      goalX = this.pushBuf[0];
      goalY = this.pushBuf[1];
      goalZ = this.pushBuf[2];
    }

    const jumped = !this.initialized || Math.abs(demoTick - this.lastDemoTick) > 12;
    this.lastDemoTick = demoTick;

    if (jumped) {
      this.posX = goalX;
      this.posY = goalY;
      this.posZ = goalZ;
      this.velX = 0;
      this.velY = 0;
      this.velZ = 0;
      this.initialized = true;
    } else {
      // Critically damped spring (omega = 6 rad/s) — fully inlined, zero tuple allocations!
      const cdt = Math.min(0.05, Math.max(0.001, dt));
      const omega = 6.0;
      const exp = Math.exp(-omega * cdt);

      const diffX = this.posX - goalX;
      const tmpX = (this.velX + omega * diffX) * cdt;
      this.velX = (this.velX - omega * tmpX) * exp;
      this.posX = goalX + (diffX + tmpX) * exp;

      const diffY = this.posY - goalY;
      const tmpY = (this.velY + omega * diffY) * cdt;
      this.velY = (this.velY - omega * tmpY) * exp;
      this.posY = goalY + (diffY + tmpY) * exp;

      const diffZ = this.posZ - goalZ;
      const tmpZ = (this.velZ + omega * diffZ) * cdt;
      this.velZ = (this.velZ - omega * tmpZ) * exp;
      this.posZ = goalZ + (diffZ + tmpZ) * exp;
    }

    if (collider && collider.nodeCount > 0) {
      const px = this.posX - targetX, py = this.posY - targetY, pz = this.posZ - targetZ;
      const pDist = Math.hypot(px, py, pz);
      if (pDist > 1) {
        const inv = 1 / pDist;
        if (
          collider.raycast(
            targetX,
            targetY,
            targetZ,
            px * inv,
            py * inv,
            pz * inv,
            pDist,
            TRI_BLOCK_LOS,
            this.rayHit,
          )
        ) {
          const sd = safeBoomDist(this.rayHit.t, 20);
          this.posX = targetX + px * inv * sd;
          this.posY = targetY + py * inv * sd;
          this.posZ = targetZ + pz * inv * sd;
        }
      }
      this.pushBuf[0] = this.posX;
      this.pushBuf[1] = this.posY;
      this.pushBuf[2] = this.posZ;
      collider.spherePushOut(this.pushBuf, 16, 2);
      this.posX = this.pushBuf[0];
      this.posY = this.pushBuf[1];
      this.posZ = this.pushBuf[2];
    }

    const lx = targetX + (futureX - targetX) * 0.25;
    const ly = targetY + (futureY - targetY) * 0.25;
    const lz = targetZ + (futureZ - targetZ) * 0.25;
    const ldx = lx - this.posX;
    const ldy = ly - this.posY;
    const ldz = lz - this.posZ;
    const horiz = Math.hypot(ldx, ldz);
    const targetYaw = Math.atan2(-ldx, -ldz);
    const targetPitch = clamp(Math.atan2(ldy, Math.max(1e-3, horiz)), -MAX_PITCH_RAD, MAX_PITCH_RAD);

    if (jumped) {
      this.yaw = targetYaw;
      this.pitch = targetPitch;
      this.fov = cfg.baseFov;
    } else {
      const k = 1 - Math.exp(-Math.min(0.05, dt) / 0.12);
      let dyaw = targetYaw - this.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      this.yaw += dyaw * k;
      this.pitch += (targetPitch - this.pitch) * k;
      const spd = Math.hypot(velThreeX, velThreeY, velThreeZ);
      const wantFov = cfg.dynamicFov ? cfg.baseFov + 8.0 * smoothstep(600, 2400, spd) : cfg.baseFov;
      this.fov += (wantFov - this.fov) * (1 - Math.exp(-Math.min(0.05, dt) / 0.35));
    }

    out.valid = true;
    out.x = this.posX;
    out.y = this.posY;
    out.z = this.posZ;
    out.yaw = this.yaw;
    out.pitch = this.pitch;
    out.roll = 0;
    out.fov = this.fov;
  }
}

function flightCoordinate(v: Float32Array, prev: number, a: number, b: number, next: number,
  blend: number, left: number, right: number): number {
  return v[a] + blend * (v[b] - v[a]) + left * (v[b] - v[prev]) + right * (v[next] - v[a]);
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Zero-phase symmetric Gaussian smoothing in-place with ODD (point-symmetric) boundary reflection
 * so constant-velocity motion at segment starts & ends has ZERO lag!
 */
function gaussianSmoothZeroPhase(arr: Float32Array, sigma: number): void {
  const n = arr.length;
  if (n <= 2 || sigma <= 0.35) return;
  const radius = Math.min(n - 1, Math.max(1, Math.ceil(sigma * 2.5)));
  const kernel = new Float32Array(radius * 2 + 1);
  const invTwoS2 = 1.0 / (2.0 * sigma * sigma);
  let sum = 0;
  for (let k = -radius; k <= radius; k++) {
    const w = Math.exp(-(k * k) * invTwoS2);
    kernel[k + radius] = w;
    sum += w;
  }
  const invSum = 1.0 / sum;
  for (let k = 0; k < kernel.length; k++) kernel[k] *= invSum;

  const tmp = new Float32Array(n);
  const first = arr[0];
  const last = arr[n - 1];
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) {
      const idx = i + k;
      let val: number;
      if (idx < 0) {
        const ref = Math.min(n - 1, -idx);
        val = 2 * first - arr[ref];
      } else if (idx >= n) {
        const ref = Math.max(0, 2 * n - 2 - idx);
        val = 2 * last - arr[ref];
      } else {
        val = arr[idx];
      }
      acc += val * kernel[k + radius];
    }
    tmp[i] = acc;
  }
  arr.set(tmp);
}

// ============================================================================
// Cinematic Sync / Prespeed "Rocket POV" Camera Overlay (Shoulder-Ride + Hover)
// ============================================================================

export interface SolvedRocketPovCue {
  cueId: string;
  kind: 'prespeed' | 'sync';
  firstSpawnTick: number;
  detTick: number;
  blendInStartTick: number;
  holdStartTick: number;
  holdEndTick: number;
  blendOutEndTick: number;
  /** Lead rocket spawn & impact (Three.js Y-up) */
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  impactX: number;
  impactY: number;
  impactZ: number;
  /** Normalized rocket flight direction */
  dirX: number;
  dirY: number;
  dirZ: number;
  flightDist: number;
  /** Wall-safe close-up shoulder offset behind & beside the rocket */
  offX: number;
  offY: number;
  offZ: number;
  /** Rock-steady locked viewing angle straight down the rocket flight corridor */
  lockedYaw: number;
  lockedPitch: number;
  /** Distance from impact where camera smoothly brakes into a steady hover before blast */
  brakeDist: number;
  leadProjIdx: number;
  valid: boolean;
}

const _rpCpHit = createClosestPointHit();
const _rpPush: [number, number, number] = [0, 0, 0];
const _rpRocketPos: [number, number, number] = [0, 0, 0];

/**
 * Computes BSP wall-validated cinematic Rocket POV shoulder-ride shots for all detected
 * prespeed & sync cues: rides right behind & beside the real TF2 `w_rocket` with a locked,
 * rock-steady angle down the flight path, smoothly brakes before detonation as the player
 * syncs right in front of the lens, then glides cleanly back into Drone follow.
 */
export function solveRocketPovCues(
  cues: readonly SyncCameraCue[],
  track: RunTrack,
  collider: BspCollider | null,
  frameExhaust = false,
): SolvedRocketPovCue[] {
  const tickRate = track.metadata.tickRate || 200 / 3;
  // Crisp cinematic cut-in (~0.08s) right as the rocket fires; exit timing adapts to launch speed!
  const blendInTicks = Math.max(2, Math.round(0.08 * tickRate));
  const cpHit = createClosestPointHit();
  const launchSample = createEmptySample();

  const out: SolvedRocketPovCue[] = [];

  for (const cue of cues) {
    // Pick the longest-flying rocket in the cluster so Rocket POV gets a clear, dramatic ride
    let bestProjIdx = cue.projectileIndices[0] ?? 0;
    let bestLen = -1;
    let sx = cue.spawnX, sy = cue.spawnY, sz = cue.spawnZ;
    let ix = cue.impactX, iy = cue.impactY, iz = cue.impactZ;
    let leadSpawnTick = cue.firstSpawnTick;

    for (const pIdx of cue.projectileIndices) {
      const p = track.projectiles[pIdx];
      if (!p || p.sampleCount === 0) continue;
      const s0 = p.sampleOffset;
      const sLast = p.sampleOffset + p.sampleCount - 1;
      const pSx = track.projSampleX[s0];
      const pSy = track.projSampleZ[s0];
      const pSz = -track.projSampleY[s0];
      const pIx = p.hasDetonation ? p.detX : track.projSampleX[sLast];
      const pIy = p.hasDetonation ? p.detZ : track.projSampleZ[sLast];
      const pIz = -(p.hasDetonation ? p.detY : track.projSampleY[sLast]);
      const len = Math.hypot(pIx - pSx, pIy - pSy, pIz - pSz);
      if (len > bestLen) {
        bestLen = len;
        bestProjIdx = pIdx;
        sx = pSx; sy = pSy; sz = pSz;
        ix = pIx; iy = pIy; iz = pIz;
        leadSpawnTick = p.spawnTick;
      }
    }

    const fx = ix - sx;
    const fy = iy - sy;
    const fz = iz - sz;
    const fLen = Math.hypot(fx, fy, fz);
    if (fLen < 120) continue; // Too short to ride cinematically

    const dx = fx / fLen;
    const dy = fy / fLen;
    const dz = fz / fLen;

    // Build orthonormal basis (side, upPerp) perpendicular to rocket flight axis
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(dy) > 0.90) {
      ux = 1; uy = 0; uz = 0;
    }
    let sideX = dy * uz - dz * uy;
    let sideY = dz * ux - dx * uz;
    let sideZ = dx * uy - dy * ux;
    const sLen = Math.hypot(sideX, sideY, sideZ) || 1;
    sideX /= sLen; sideY /= sLen; sideZ /= sLen;

    const upX = sideY * dz - sideZ * dy;
    const upY = sideZ * dx - sideX * dz;
    const upZ = sideX * dy - sideY * dx;

    // Evaluate 10 close-up "over-the-rocket-shoulder" offsets along the flight corridor
    // (rocket sits heroically in lower foreground with billowing smoke, impact zone dead ahead!)
    const candidateOffsets: [number, number, number][] = [
      [-54, 18, 16],  // behind, slightly right & above (classic cinema rocket cam!)
      [-54, -18, 16], // behind, slightly left & above
      [-54, 0, 22],   // behind & above
      [-42, 16, 12],  // tighter right-shoulder
      [-42, -16, 12], // tighter left-shoulder
      [-66, 24, 18],  // slightly wider right-shoulder
      [-66, -24, 18], // slightly wider left-shoulder
      [-50, 22, -10], // low right-shoulder (great when shooting near ceiling)
      [-50, -22, -10],
      [-36, 0, 14],   // compact tight-corridor mount
    ];
    if (frameExhaust) {
      candidateOffsets.unshift([-100, 28, 20], [-100, -28, 20], [-88, 0, 24]);
    }

    const brakeDist = Math.min(125, Math.max(75, fLen * 0.28));
    let bestScore = -1e9;
    let bestOffX = -dx * 54 + sideX * 18 + upX * 16;
    let bestOffY = -dy * 54 + sideY * 18 + upY * 16;
    let bestOffZ = -dz * 54 + sideZ * 18 + upZ * 16;
    let foundValid = !collider || collider.nodeCount === 0;

    const probeFracs = [0.06, 0.26, 0.50, 0.72, 0.86];
    for (let ci = 0; ci < candidateOffsets.length; ci++) {
      const [backD, latD, vertD] = candidateOffsets[ci];
      const ox = dx * backD + sideX * latD + upX * vertD;
      const oy = dy * backD + sideY * latD + upY * vertD;
      const oz = dz * backD + sideZ * latD + upZ * vertD;

      let minClear = 100;
      let ok = true;
      if (collider && collider.nodeCount > 0) {
        const maxTravel = Math.max(0, fLen - brakeDist);
        for (let pi = 0; pi < probeFracs.length; pi++) {
          const along = maxTravel * probeFracs[pi];
          const px = sx + dx * along + ox;
          const py = sy + dy * along + oy;
          const pz = sz + dz * along + oz;
          if (collider.classifyPoint(px, py, pz) !== POINT_OPEN) {
            ok = false;
            break;
          }
          if (collider.closestPoint(px, py, pz, 80, TRI_COLLIDE, cpHit)) {
            if ((cpHit.flags & TRI_SOFT_LOS) === 0) {
              if (!cpHit.front || cpHit.dist < 18) {
                ok = false;
                break;
              }
              if (cpHit.dist < minClear) minClear = cpHit.dist;
            }
          }
          // Ensure clear view of impact zone from the brake hover point
          if (pi === probeFracs.length - 1) {
            if (!collider.hasLineOfSight(px, py, pz, ix, iy, iz, TRI_BLOCK_LOS)) {
              ok = false;
              break;
            }
          }
        }
      }
      if (!ok) continue;

      // Prefer iconic over-the-shoulder framing with strong clearance along the whole ride
      const score = Math.min(80, minClear) * 2.0 - ci * 4.5;
      if (score > bestScore) {
        bestScore = score;
        bestOffX = ox;
        bestOffY = oy;
        bestOffZ = oz;
        foundValid = true;
      }
    }

    // Rock-steady locked viewing angle looking cleanly from the rocket shoulder into the impact zone
    const aimFromX = sx + bestOffX;
    const aimFromY = sy + bestOffY;
    const aimFromZ = sz + bestOffZ;
    // Keep a fixed orientation in flight. A distant impact alone can leave
    // the nearby exhaust entirely below the bottom of the Rocket POV frame.
    const aimAlong = frameExhaust ? Math.min(12, fLen) : fLen;
    const adx = sx + dx * aimAlong - aimFromX;
    const ady = sy + dy * aimAlong - aimFromY;
    const adz = sz + dz * aimAlong - aimFromZ;
    const aHoriz = Math.hypot(adx, adz);
    const lockedYaw = Math.atan2(-adx, -adz);
    const lockedPitch = clamp(Math.atan2(ady, Math.max(1e-3, aHoriz)), -MAX_PITCH_RAD, MAX_PITCH_RAD);

    // Adapt post-detonation hold & exit glide to how explosively the player launches after the sync.
    // On fast syncs (>1000 u/s), holding behind causes a huge gap and forces Drone POV to whip/catch up,
    // so we release almost immediately on blast and hand back smoothly before the player gets far away.
    let peakLaunchSpeed = 0;
    for (let dtOff = 0; dtOff <= 0.28; dtOff += 0.07) {
      track.sampleAtDemoTick(cue.detTick + dtOff * tickRate, launchSample);
      if (launchSample.valid) {
        const spd = Math.hypot(launchSample.velX, launchSample.velY, launchSample.velZ);
        if (spd > peakLaunchSpeed) peakLaunchSpeed = spd;
      }
    }
    const fastFrac = clamp((peakLaunchSpeed - 420) / 980, 0, 1);
    const holdAfterDetTicks = Math.max(1, Math.round((0.07 - 0.055 * fastFrac) * tickRate));
    const blendOutTicks = Math.max(
      Math.round(0.24 * tickRate),
      Math.round((0.46 - 0.14 * fastFrac) * tickRate),
    );

    const holdStart = leadSpawnTick;
    const holdEnd = cue.detTick + holdAfterDetTicks;

    out.push({
      cueId: cue.id,
      kind: cue.kind,
      firstSpawnTick: leadSpawnTick,
      detTick: cue.detTick,
      blendInStartTick: Math.max(track.ticks[0] ?? 0, holdStart - blendInTicks),
      holdStartTick: holdStart,
      holdEndTick: holdEnd,
      blendOutEndTick: holdEnd + blendOutTicks,
      spawnX: sx,
      spawnY: sy,
      spawnZ: sz,
      impactX: ix,
      impactY: iy,
      impactZ: iz,
      dirX: dx,
      dirY: dy,
      dirZ: dz,
      flightDist: fLen,
      offX: bestOffX,
      offY: bestOffY,
      offZ: bestOffZ,
      lockedYaw,
      lockedPitch,
      brakeDist,
      leadProjIdx: bestProjIdx,
      valid: foundValid,
    });
  }

  return out;
}

function sampleProjectilePosThree(
  track: RunTrack,
  projIdx: number,
  demoTick: number,
  fallbackX: number,
  fallbackY: number,
  fallbackZ: number,
  out: [number, number, number],
): void {
  const proj = track.projectiles[projIdx];
  if (!proj || proj.sampleCount === 0) {
    out[0] = fallbackX;
    out[1] = fallbackY;
    out[2] = fallbackZ;
    return;
  }
  const s0 = proj.sampleOffset;
  const sEnd = s0 + proj.sampleCount - 1;
  const ticks = track.projSampleTicks;

  if (demoTick <= ticks[s0]) {
    out[0] = track.projSampleX[s0];
    out[1] = track.projSampleZ[s0];
    out[2] = -track.projSampleY[s0];
    return;
  }
  if (demoTick >= ticks[sEnd]) {
    if (proj.hasDetonation) {
      out[0] = proj.detX;
      out[1] = proj.detZ;
      out[2] = -proj.detY;
    } else {
      out[0] = track.projSampleX[sEnd];
      out[1] = track.projSampleZ[sEnd];
      out[2] = -track.projSampleY[sEnd];
    }
    return;
  }

  let lo = s0;
  let hi = sEnd;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid] <= demoTick) lo = mid;
    else hi = mid;
  }
  const span = ticks[hi] - ticks[lo];
  const f = span > 0 ? clamp((demoTick - ticks[lo]) / span, 0, 1) : 0;
  const sx = track.projSampleX[lo] + (track.projSampleX[hi] - track.projSampleX[lo]) * f;
  const sy = track.projSampleY[lo] + (track.projSampleY[hi] - track.projSampleY[lo]) * f;
  const sz = track.projSampleZ[lo] + (track.projSampleZ[hi] - track.projSampleZ[lo]) * f;
  out[0] = sx;
  out[1] = sz;
  out[2] = -sy;
}

/**
 * Zero-allocation runtime overlay for Cinematic Shoulder-Ride Rocket POV:
 *  - Crisp cut right behind & beside the real TF2 `w_rocket` as it leaves the launcher
 *  - Rock-steady locked orientation looking straight down the rocket's flight path into the impact zone
 *  - Smoothly brakes into a steady hover ~110u before the blast as the player dives into the sync
 *  - Glides smoothly via 5th-order smootherstep straight back into normal Drone follow after launch!
 */
export function applyRocketPovOverlay(
  solvedCues: readonly SolvedRocketPovCue[],
  disabledKeys: ReadonlySet<string>,
  runId: string,
  track: RunTrack,
  demoTick: number,
  tickRate: number,
  playerTorsoX: number,
  playerTorsoY: number,
  playerTorsoZ: number,
  baseFov: number,
  collider: BspCollider | null,
  pose: DronePose,
): boolean {
  if (!pose.valid || solvedCues.length === 0) return false;

  let active: SolvedRocketPovCue | null = null;
  let bestWeight = 0;

  for (let i = 0; i < solvedCues.length; i++) {
    const c = solvedCues[i];
    if (!c.valid) continue;
    if (demoTick < c.blendInStartTick || demoTick > c.blendOutEndTick) continue;
    if (disabledKeys.has(`${runId}:${c.cueId}`)) continue;

    let w = 1.0;
    if (demoTick < c.holdStartTick) {
      w = smootherstep(c.blendInStartTick, c.holdStartTick, demoTick);
    } else if (demoTick > c.holdEndTick) {
      // Immediate-departure, zero-kink-arrival exit curve: avoids stalling after blast
      // so Drone POV smoothly picks up the jumper without a sudden catch-up whip.
      const u = clamp(
        (demoTick - c.holdEndTick) / Math.max(1e-3, c.blendOutEndTick - c.holdEndTick),
        0,
        1,
      );
      const invU = 1 - u;
      const toDrone = 0.4 * (3 * u * u - 2 * u * u * u) + 0.6 * (1 - invU * invU * invU);
      w = 1.0 - toDrone;
    }
    if (w > bestWeight) {
      bestWeight = w;
      active = c;
    }
  }

  if (!active || bestWeight <= 0.002) return false;

  // Compute lead rocket's progress along the straight flight line
  sampleProjectilePosThree(
    track,
    active.leadProjIdx,
    demoTick,
    active.impactX,
    active.impactY,
    active.impactZ,
    _rpRocketPos,
  );
  const rawAlong =
    (_rpRocketPos[0] - active.spawnX) * active.dirX +
    (_rpRocketPos[1] - active.spawnY) * active.dirY +
    (_rpRocketPos[2] - active.spawnZ) * active.dirZ;

  // Ride smoothly behind the rocket, then smoothly brake (`easeOutCubic`) before hitting the floor/wall!
  const maxCamAlong = Math.max(0, active.flightDist - active.brakeDist);
  let camAlong = clamp(rawAlong, 0, maxCamAlong);
  const brakeZone = Math.min(180, maxCamAlong * 0.45);
  if (brakeZone > 10 && rawAlong > maxCamAlong - brakeZone) {
    const u = clamp((rawAlong - (maxCamAlong - brakeZone)) / (brakeZone + active.brakeDist * 0.75), 0, 1);
    const eased = 1 - (1 - u) * (1 - u) * (1 - u);
    camAlong = (maxCamAlong - brakeZone) + brakeZone * eased;
  }

  let camX = active.spawnX + active.dirX * camAlong + active.offX;
  let camY = active.spawnY + active.dirY * camAlong + active.offY;
  let camZ = active.spawnZ + active.dirZ * camAlong + active.offZ;

  // Rock-steady locked angle during rocket flight; smoothly pan onto launching player right at detonation!
  let rpYaw = active.lockedYaw;
  let rpPitch = active.lockedPitch;
  const playerHandover = smootherstep(
    active.detTick - 0.06 * tickRate,
    active.detTick + 0.14 * tickRate,
    demoTick,
  );
  if (playerHandover > 0.002) {
    const pdx = playerTorsoX - camX;
    const pdy = playerTorsoY - camY;
    const pdz = playerTorsoZ - camZ;
    const pHoriz = Math.hypot(pdx, pdz);
    const pYaw = Math.atan2(-pdx, -pdz);
    const pPitch = clamp(Math.atan2(pdy, Math.max(1e-3, pHoriz)), -MAX_PITCH_RAD, MAX_PITCH_RAD);
    let dy = pYaw - rpYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    rpYaw += dy * playerHandover;
    rpPitch += (pPitch - rpPitch) * playerHandover;
  }
  const rpFov = Math.min(108, baseFov + 4.0);

  // Smooth transition out back to normal Drone follow
  const w = bestWeight;
  let outX = pose.x + (camX - pose.x) * w;
  let outY = pose.y + (camY - pose.y) * w;
  let outZ = pose.z + (camZ - pose.z) * w;

  if (collider && collider.nodeCount > 0) {
    if (
      collider.closestPoint(outX, outY, outZ, 24, TRI_COLLIDE, _rpCpHit) &&
      (_rpCpHit.flags & TRI_SOFT_LOS) === 0 &&
      (!_rpCpHit.front || _rpCpHit.dist < 22)
    ) {
      _rpPush[0] = outX;
      _rpPush[1] = outY;
      _rpPush[2] = outZ;
      collider.spherePushOut(_rpPush, 24, 4);
      outX = _rpPush[0];
      outY = _rpPush[1];
      outZ = _rpPush[2];
    }
  }

  let dyaw = rpYaw - pose.yaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;

  pose.x = outX;
  pose.y = outY;
  pose.z = outZ;
  pose.yaw = pose.yaw + dyaw * w;
  pose.pitch = pose.pitch + (rpPitch - pose.pitch) * w;
  pose.roll = pose.roll * (1 - w);
  pose.fov = pose.fov + (rpFov - pose.fov) * w;
  return w > 0.05;
}
