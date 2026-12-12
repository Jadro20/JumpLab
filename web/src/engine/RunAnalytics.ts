import {
  createEmptySample,
  FLAG_ATTACKING,
  FLAG_DUCKING,
  FLAG_ON_GROUND,
  PROJ_KIND_PIPE,
  PROJ_KIND_ROCKET,
  PROJ_KIND_STICKY,
  RunTrack,
} from './RunTrack';
import { MapCheckpoint } from '../render/BspScene';

export type ShotTechniqueTag =
  | 'SYNC'
  | 'C-TAP'
  | 'WALLSHOT'
  | 'POGO'
  | 'SPEEDSHOT'
  | 'SETUP'
  | 'SHOT';

export interface ShotCadenceEvent {
  index: number;
  kind: number;
  spawnRelTick: number;
  spawnRelSec: number;
  detRelTick: number | null;
  detRelSec: number | null;
  flightTicks: number | null;
  flightMs: number | null;
  deltaPrevTicks: number | null;
  deltaPrevMs: number | null;
  /** Non-null when paired with another detonation within <= 220ms (sync rocket!). */
  syncSpreadTicks: number | null;
  syncSpreadMs: number | null;
  speedBefore: number;
  speedAfter: number;
  speedGain: number;
  eyePitch: number;
  wasAirborne: boolean;
  wasDucking: boolean;
  tag: ShotTechniqueTag;
}

export interface CheckpointSplitRow {
  name: string;
  label: string;
  origin: [number, number, number];
  /** Entry relative tick for each slot (0..4), null if runner didn't pass this checkpoint. */
  entryRelTicks: (number | null)[];
  /** Split duration (seconds from this checkpoint to next checkpoint / run end) per slot. */
  splitDurationsSec: (number | null)[];
  /** Cumulative entry time (seconds from run start) per slot. */
  entryTimesSec: (number | null)[];
}

export interface SyncCameraCue {
  /** Deterministic ID within the run (e.g. `prespeed-0`, `sync-1`). */
  id: string;
  kind: 'prespeed' | 'sync';
  label: string;
  rocketCount: number;
  /** Demo tick of earliest fired rocket in this sync/prespeed group. */
  firstSpawnTick: number;
  /** Demo tick of primary detonation (sync moment). */
  detTick: number;
  firstSpawnRelSec: number;
  detRelSec: number;
  /** Indices into `track.projectiles` sorted by spawnTick. */
  projectileIndices: number[];
  /** Lead rocket spawn point in Three.js Y-up coordinates. */
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  /** Primary sync detonation/impact point in Three.js Y-up coordinates. */
  impactX: number;
  impactY: number;
  impactZ: number;
  /** Flight duration of earliest rocket in seconds. */
  flightSec: number;
}

export interface RunSummaryStats {
  runId: string;
  playerName: string;
  playerClass: string;
  durationSeconds: number;
  topHorizontalSpeed: number;
  peakSpeedRelTick: number;
  avgHorizontalSpeed: number;
  inAirPercent: number;
  crouchedPercent: number;
  totalShots: number;
  shotsPerMinute: number;
  totalDistanceUnits: number;
  finishRelTick: number;
  speedProfile: { relSec: number; relTick: number; hSpeed: number }[];
  shotEvents: ShotCadenceEvent[];
  syncCues: SyncCameraCue[];
  syncCount: number;
  wallshotCount: number;
  avgShotIntervalMs: number | null;
  peakShotSpeedGain: number;
}

export interface GainLossBucket {
  startRelTick: number;
  endRelTick: number;
  startRelSec: number;
  endRelSec: number;
  /** Negative = gained time vs REF (good/green), Positive = lost time vs REF (bad/red). */
  deltaSec: number;
  cumulativeGapSec: number;
}

export interface RunComparisonAnalysis {
  refRunId: string;
  cmpRunId: string;
  /** Per-tick relative time gap in seconds (cmp - ref). Positive = behind REF, Negative = ahead. */
  timeGapSec: Float32Array;
  cmpRelTicks: Float32Array;
  buckets: GainLossBucket[];
  maxAbsBucketDelta: number;
}

/**
 * Computes summary jump analytics & a downsampled speed profile for a single RunTrack.
 */
export function computeRunStats(track: RunTrack): RunSummaryStats {
  const n = track.tickCount;
  const tickRate = track.metadata.tickRate || 200 / 3;
  const runStart = track.metadata.runStartTick;
  const runEnd = track.metadata.runEndTick;

  let topSpeed = 0;
  let peakSpeedRelTick = 0;
  let speedSum = 0;
  let speedSamples = 0;
  let airTicks = 0;
  let crouchTicks = 0;
  let totalDist = 0;
  let attackEdges = 0;
  let prevAttacking = false;

  // Focus stats strictly inside [runStart, runEnd] when available
  let startIdx = 0;
  let endIdx = n - 1;
  for (let i = 0; i < n; i++) {
    if (track.ticks[i] >= runStart) {
      startIdx = i;
      break;
    }
  }
  for (let i = n - 1; i >= startIdx; i--) {
    if (track.ticks[i] <= runEnd) {
      endIdx = i;
      break;
    }
  }
  if (endIdx < startIdx) {
    startIdx = 0;
    endIdx = Math.max(0, n - 1);
  }

  // Trim any end-of-run teleport back to spawn that occurred right on/before runEnd
  // (e.g. a 4-tick STV snapshot containing the finish trigger + instant teleport to start).
  let effectiveEndIdx = endIdx;
  const tailCheckStart = Math.max(startIdx + 1, endIdx - 8);
  for (let i = tailCheckStart; i <= endIdx; i++) {
    const d = Math.hypot(
      track.originX[i] - track.originX[i - 1],
      track.originY[i] - track.originY[i - 1],
      track.originZ[i] - track.originZ[i - 1],
    );
    const dtSec = Math.max(1, track.ticks[i] - track.ticks[i - 1]) / tickRate;
    if (d > 550 && d / dtSec > 3800) {
      effectiveEndIdx = i - 1;
      break;
    }
  }
  endIdx = Math.max(startIdx, effectiveEndIdx);

  for (let i = startIdx; i <= endIdx; i++) {
    const hs = Math.hypot(track.velX[i], track.velY[i]);
    if (hs > topSpeed && hs < 5500) {
      topSpeed = hs;
      peakSpeedRelTick = track.ticks[i] - runStart;
    }
    speedSum += Math.min(hs, 5500);
    speedSamples++;

    const f = track.flags[i];
    if ((f & FLAG_ON_GROUND) === 0) airTicks++;
    if ((f & FLAG_DUCKING) !== 0) crouchTicks++;

    const attacking = (f & FLAG_ATTACKING) !== 0;
    if (attacking && !prevAttacking) attackEdges++;
    prevAttacking = attacking;

    if (i > startIdx) {
      const dx = track.originX[i] - track.originX[i - 1];
      const dy = track.originY[i] - track.originY[i - 1];
      const dz = track.originZ[i] - track.originZ[i - 1];
      const d = Math.hypot(dx, dy, dz);
      const dtTicks = Math.max(1, track.ticks[i] - track.ticks[i - 1]);
      const dtSec = dtTicks / tickRate;
      // Speed-based teleport guard (works accurately for both 1-tick POV and 4-tick STV snapshots)
      if (d / dtSec < 5500 && d < 650) totalDist += d;
    }
  }

  // Prefer actual projectile count inside the run window when present
  let projInRun = 0;
  for (const p of track.projectiles) {
    if (p.spawnTick >= runStart - 15 && p.spawnTick <= runEnd + 15) {
      projInRun++;
    }
  }
  const totalShots = Math.max(projInRun, attackEdges);
  const durSec = Math.max(0.1, track.metadata.durationSeconds || (runEnd - runStart) / tickRate);

  // Build ~120-point speed profile over [startIdx..endIdx]
  const profileBins = 120;
  const speedProfile: { relSec: number; relTick: number; hSpeed: number }[] = [];
  const span = Math.max(1, endIdx - startIdx);
  for (let b = 0; b <= profileBins; b++) {
    const idx = Math.min(endIdx, startIdx + Math.round((b / profileBins) * span));
    const relTick = track.ticks[idx] - runStart;
    speedProfile.push({
      relTick,
      relSec: relTick / tickRate,
      hSpeed: Math.min(5500, Math.hypot(track.velX[idx], track.velY[idx])),
    });
  }

  const shotEvents = computeShotCadence(track);
  const syncCues = detectSyncRocketEvents(track);
  let syncCount = 0;
  let wallshotCount = 0;
  let peakShotSpeedGain = 0;
  let intervalSum = 0;
  let intervalCnt = 0;
  for (const ev of shotEvents) {
    if (ev.tag === 'SYNC') syncCount++;
    if (ev.tag === 'WALLSHOT') wallshotCount++;
    if (ev.speedGain > peakShotSpeedGain) peakShotSpeedGain = ev.speedGain;
    if (ev.deltaPrevMs !== null && ev.deltaPrevMs <= 3000) {
      intervalSum += ev.deltaPrevMs;
      intervalCnt++;
    }
  }

  const denom = Math.max(1, speedSamples);
  return {
    runId: track.metadata.runId,
    playerName: track.metadata.playerName,
    playerClass: track.metadata.playerClass,
    durationSeconds: durSec,
    topHorizontalSpeed: Math.round(topSpeed),
    peakSpeedRelTick,
    avgHorizontalSpeed: Math.round(speedSum / denom),
    inAirPercent: Math.round((airTicks / denom) * 100),
    crouchedPercent: Math.round((crouchTicks / denom) * 100),
    totalShots,
    shotsPerMinute: Number(((totalShots / durSec) * 60).toFixed(1)),
    totalDistanceUnits: Math.round(totalDist),
    finishRelTick: Math.max(0, runEnd - runStart),
    speedProfile,
    shotEvents,
    syncCues,
    syncCount,
    wallshotCount,
    avgShotIntervalMs: intervalCnt > 0 ? Math.round(intervalSum / intervalCnt) : null,
    peakShotSpeedGain: Math.round(peakShotSpeedGain),
  };
}

/**
 * Extracts per-shot timing & jump technique telemetry (shot-to-shot Δticks/ms, flight duration,
 * sync-rocket detonation spread, wallshot / pogo / c-tap / speedshot tags, and blast speed gain).
 */
export function computeShotCadence(track: RunTrack): ShotCadenceEvent[] {
  const tickRate = track.metadata.tickRate || 200 / 3;
  const msPerTick = 1000 / tickRate;
  const runStart = track.metadata.runStartTick;
  const runEnd = track.metadata.runEndTick;

  const inRun = track.projectiles.filter(
    (p) => p.spawnTick >= runStart - 10 && p.spawnTick <= runEnd + 10,
  );
  if (inRun.length === 0) return [];

  const sSpawn = createEmptySample();
  const sPre = createEmptySample();
  const sPost = createEmptySample();
  const events: ShotCadenceEvent[] = [];

  for (let i = 0; i < inRun.length; i++) {
    const p = inRun[i];
    const spawnRelTick = p.spawnTick - runStart;
    const detRelTick = p.hasDetonation ? p.endTick - runStart : null;
    const flightTicks = detRelTick !== null ? Math.max(0, detRelTick - spawnRelTick) : null;
    const flightMs = flightTicks !== null ? Math.round(flightTicks * msPerTick) : null;

    const prev = i > 0 ? inRun[i - 1] : null;
    const deltaPrevTicks = prev ? Math.max(0, p.spawnTick - prev.spawnTick) : null;
    const deltaPrevMs = deltaPrevTicks !== null ? Math.round(deltaPrevTicks * msPerTick) : null;

    track.sampleAtDemoTick(p.spawnTick, sSpawn);
    const refTick = p.hasDetonation ? p.endTick : p.spawnTick;
    track.sampleAtDemoTick(refTick - 4, sPre);
    track.sampleAtDemoTick(refTick + 6, sPost);

    const speedBefore = sPre.valid ? Math.round(sPre.horizontalSpeed) : 0;
    const speedAfter = sPost.valid ? Math.round(sPost.horizontalSpeed) : speedBefore;
    const speedGain = speedAfter - speedBefore;
    const verticalBoost =
      sPost.valid && sPre.valid ? sPost.verticalSpeed - sPre.verticalSpeed : 0;

    const wasAirborne = sSpawn.valid ? (sSpawn.flags & FLAG_ON_GROUND) === 0 : false;
    const wasDucking = sSpawn.valid ? (sSpawn.flags & FLAG_DUCKING) !== 0 : false;
    const eyePitch = sSpawn.valid ? Math.round(sSpawn.eyePitch) : 0;

    let tag: ShotTechniqueTag = 'SHOT';
    if (p.kind === PROJ_KIND_ROCKET) {
      if (!wasAirborne && wasDucking && (verticalBoost > 320 || speedGain > 220)) {
        tag = 'C-TAP';
      } else if (flightMs !== null && flightMs > 260) {
        tag = 'SETUP';
      } else if (wasAirborne && eyePitch >= 54 && (flightMs === null || flightMs <= 170)) {
        tag = 'POGO';
      } else if (wasAirborne && (flightMs === null || flightMs <= 120) && speedGain >= 140) {
        tag = 'WALLSHOT';
      } else if (speedBefore >= 650 && speedGain >= 120 && (flightMs === null || flightMs <= 160)) {
        tag = 'SPEEDSHOT';
      }
    } else if (p.kind === PROJ_KIND_STICKY) {
      tag = 'SETUP';
    } else if (p.kind === PROJ_KIND_PIPE) {
      tag = 'SHOT';
    }

    events.push({
      index: i + 1,
      kind: p.kind,
      spawnRelTick,
      spawnRelSec: spawnRelTick / tickRate,
      detRelTick,
      detRelSec: detRelTick !== null ? detRelTick / tickRate : null,
      flightTicks,
      flightMs,
      deltaPrevTicks,
      deltaPrevMs,
      syncSpreadTicks: null,
      syncSpreadMs: null,
      speedBefore,
      speedAfter,
      speedGain,
      eyePitch,
      wasAirborne,
      wasDucking,
      tag,
    });
  }

  // Detect sync rockets: any pair of rocket detonations within <= 15 ticks (~225ms)
  for (let i = 0; i < events.length; i++) {
    const a = events[i];
    if (a.detRelTick === null || a.kind !== PROJ_KIND_ROCKET) continue;
    let bestSpread = Infinity;
    for (let j = 0; j < events.length; j++) {
      if (i === j) continue;
      const b = events[j];
      if (b.detRelTick === null || b.kind !== PROJ_KIND_ROCKET) continue;
      const spread = Math.abs(a.detRelTick - b.detRelTick);
      if (spread <= 15 && spread < bestSpread) {
        bestSpread = spread;
      }
    }
    if (Number.isFinite(bestSpread)) {
      a.syncSpreadTicks = Math.round(bestSpread);
      a.syncSpreadMs = Math.round(bestSpread * msPerTick);
      a.tag = 'SYNC';
    }
  }

  return events;
}

function formatCueSec(sec: number): string {
  const sign = sec < 0 ? '-' : '';
  const abs = Math.abs(sec);
  const mins = Math.floor(abs / 60);
  const rem = abs % 60;
  return `${sign}${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

/**
 * Detects cinematic Rocket POV candidates across the full run (including the 8s prespeed pre-roll):
 *  - `prespeed`: rockets fired before run start (`spawnTick < runStart + 8`) that detonate near
 *    run start to launch the runner out of spawn (1+ long-flight rocket or 2+ rocket prespeed sync).
 *  - `sync`: mid-run clusters of 2+ rockets whose detonations align within `<= 270ms` (`18` ticks).
 */
export function detectSyncRocketEvents(track: RunTrack): SyncCameraCue[] {
  const tickRate = track.metadata.tickRate || 200 / 3;
  const runStart = track.metadata.runStartTick;
  const runEnd = track.metadata.runEndTick;

  interface RocketEntry {
    projIdx: number;
    spawnTick: number;
    detTick: number;
    flightTicks: number;
    // Three.js Y-up coords: (x, z, -y)
    spawnX: number;
    spawnY: number;
    spawnZ: number;
    detX: number;
    detY: number;
    detZ: number;
  }

  const rockets: RocketEntry[] = [];
  for (let i = 0; i < track.projectiles.length; i++) {
    const p = track.projectiles[i];
    if (p.kind !== PROJ_KIND_ROCKET || p.sampleCount === 0) continue;
    if (p.spawnTick > runEnd + 15) continue;

    const s0 = p.sampleOffset;
    const sLast = p.sampleOffset + p.sampleCount - 1;
    const detTick = p.hasDetonation ? p.endTick : track.projSampleTicks[sLast];
    const flightTicks = Math.max(1, detTick - p.spawnTick);
    const detSrcX = p.hasDetonation ? p.detX : track.projSampleX[sLast];
    const detSrcY = p.hasDetonation ? p.detY : track.projSampleY[sLast];
    const detSrcZ = p.hasDetonation ? p.detZ : track.projSampleZ[sLast];

    rockets.push({
      projIdx: i,
      spawnTick: p.spawnTick,
      detTick,
      flightTicks,
      spawnX: track.projSampleX[s0],
      spawnY: track.projSampleZ[s0],
      spawnZ: -track.projSampleY[s0],
      detX: detSrcX,
      detY: detSrcZ,
      detZ: -detSrcY,
    });
  }
  if (rockets.length === 0) return [];

  const cues: SyncCameraCue[] = [];
  const used = new Uint8Array(rockets.length);

  // 1. Detect spawn prespeed setups (fired before run start, detonating near spawn exit)
  const prespeedIndices: number[] = [];
  for (let i = 0; i < rockets.length; i++) {
    const r = rockets[i];
    const detRelTicks = r.detTick - runStart;
    if (
      r.spawnTick < runStart + 10 &&
      detRelTicks >= -Math.round(1.8 * tickRate) &&
      detRelTicks <= Math.round(1.2 * tickRate)
    ) {
      prespeedIndices.push(i);
    }
  }

  if (prespeedIndices.length > 0) {
    // Group prespeed rockets into clusters whose detonations are within 0.65s of each other
    const sorted = [...prespeedIndices].sort((a, b) => rockets[a].detTick - rockets[b].detTick);
    let cluster: number[] = [sorted[0]];
    const flushPrespeedCluster = (cls: number[]) => {
      const longestFlight = Math.max(...cls.map((idx) => rockets[idx].flightTicks));
      // Keep multi-rocket prespeeds OR any single prespeed setup rocket with flight >= 0.35s
      if (cls.length < 2 && longestFlight < Math.round(0.35 * tickRate)) return;
      cls.sort((a, b) => rockets[a].spawnTick - rockets[b].spawnTick);
      const lead = rockets[cls[0]];
      const lastDet = Math.max(...cls.map((idx) => rockets[idx].detTick));
      const avgDetX = cls.reduce((s, idx) => s + rockets[idx].detX, 0) / cls.length;
      const avgDetY = cls.reduce((s, idx) => s + rockets[idx].detY, 0) / cls.length;
      const avgDetZ = cls.reduce((s, idx) => s + rockets[idx].detZ, 0) / cls.length;
      for (const idx of cls) used[idx] = 1;

      const preIdx = cues.filter((c) => c.kind === 'prespeed').length;
      const firstSpawnRelSec = (lead.spawnTick - runStart) / tickRate;
      const detRelSec = (lastDet - runStart) / tickRate;
      cues.push({
        id: `prespeed-${preIdx}`,
        kind: 'prespeed',
        label: `Prespeed (${formatCueSec(firstSpawnRelSec)} · ${cls.length}r)`,
        rocketCount: cls.length,
        firstSpawnTick: lead.spawnTick,
        detTick: lastDet,
        firstSpawnRelSec,
        detRelSec,
        projectileIndices: cls.map((idx) => rockets[idx].projIdx),
        spawnX: lead.spawnX,
        spawnY: lead.spawnY,
        spawnZ: lead.spawnZ,
        impactX: avgDetX,
        impactY: avgDetY,
        impactZ: avgDetZ,
        flightSec: Math.max(0.1, (lastDet - lead.spawnTick) / tickRate),
      });
    };

    for (let i = 1; i < sorted.length; i++) {
      const prev = rockets[cluster[cluster.length - 1]];
      const cur = rockets[sorted[i]];
      if (cur.detTick - prev.detTick <= Math.round(0.65 * tickRate)) {
        cluster.push(sorted[i]);
      } else {
        flushPrespeedCluster(cluster);
        cluster = [sorted[i]];
      }
    }
    flushPrespeedCluster(cluster);
  }

  // 2. Detect mid-run sync rocket clusters (2+ rockets detonating within <= 18 ticks / ~270ms)
  const remaining = rockets
    .map((_, idx) => idx)
    .filter((idx) => !used[idx] && rockets[idx].spawnTick >= runStart - 10)
    .sort((a, b) => rockets[a].detTick - rockets[b].detTick);

  const syncSpreadMaxTicks = Math.max(15, Math.round(0.27 * tickRate));
  let syncNum = 1;
  let i = 0;
  while (i < remaining.length) {
    const cluster: number[] = [remaining[i]];
    let j = i + 1;
    while (
      j < remaining.length &&
      rockets[remaining[j]].detTick - rockets[remaining[j - 1]].detTick <= syncSpreadMaxTicks
    ) {
      cluster.push(remaining[j]);
      j++;
    }
    if (cluster.length >= 2) {
      const longestFlight = Math.max(...cluster.map((idx) => rockets[idx].flightTicks));
      if (longestFlight >= Math.round(0.18 * tickRate)) {
        cluster.sort((a, b) => rockets[a].spawnTick - rockets[b].spawnTick);
        const lead = rockets[cluster[0]];
        const lastDet = Math.max(...cluster.map((idx) => rockets[idx].detTick));
        const avgDetX = cluster.reduce((s, idx) => s + rockets[idx].detX, 0) / cluster.length;
        const avgDetY = cluster.reduce((s, idx) => s + rockets[idx].detY, 0) / cluster.length;
        const avgDetZ = cluster.reduce((s, idx) => s + rockets[idx].detZ, 0) / cluster.length;
        const firstSpawnRelSec = (lead.spawnTick - runStart) / tickRate;
        const detRelSec = (lastDet - runStart) / tickRate;
        cues.push({
          id: `sync-${syncNum}`,
          kind: 'sync',
          label: `Sync #${syncNum} (${formatCueSec(detRelSec)} · ${cluster.length}r)`,
          rocketCount: cluster.length,
          firstSpawnTick: lead.spawnTick,
          detTick: lastDet,
          firstSpawnRelSec,
          detRelSec,
          projectileIndices: cluster.map((idx) => rockets[idx].projIdx),
          spawnX: lead.spawnX,
          spawnY: lead.spawnY,
          spawnZ: lead.spawnZ,
          impactX: avgDetX,
          impactY: avgDetY,
          impactZ: avgDetZ,
          flightSec: Math.max(0.1, (lastDet - lead.spawnTick) / tickRate),
        });
        syncNum++;
      }
    }
    i = j;
  }

  cues.sort((a, b) => a.firstSpawnTick - b.firstSpawnTick);
  return cues;
}

/**
 * Returns the most recent shot cadence event for live HUD display within `windowTicks`
 * after a shot spawns or detonates.
 */
export function findRecentShotEvent(
  events: readonly ShotCadenceEvent[],
  relTick: number,
  windowTicks = 140,
): ShotCadenceEvent | null {
  let latest: ShotCadenceEvent | null = null;
  let latestAge = Infinity;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const anchor = ev.detRelTick !== null && relTick >= ev.detRelTick ? ev.detRelTick : ev.spawnRelTick;
    const age = relTick - anchor;
    if (age >= -2 && age <= windowTicks && age < latestAge) {
      latest = ev;
      latestAge = age;
    }
  }
  return latest;
}

type ComparisonTrack = Pick<RunTrack, 'tickCount' | 'ticks' | 'originX' | 'originY' | 'originZ' | 'metadata'>;

/**
 * Matches `cmpTrack` spatially along `refTrack`'s 3D path to compute live
 * time-ahead / time-behind (`timeGapSec`) and timeline gain/loss buckets.
 */
export function computeComparisonAnalysis(
  refTrack: ComparisonTrack,
  cmpTrack: ComparisonTrack,
): RunComparisonAnalysis {
  const nCmp = cmpTrack.tickCount;
  const nRef = refTrack.tickCount;
  const tickRate = refTrack.metadata.tickRate || 200 / 3;
  const refStart = refTrack.metadata.runStartTick;
  const refEnd = refTrack.metadata.runEndTick;
  const cmpStart = cmpTrack.metadata.runStartTick;
  const cmpEnd = cmpTrack.metadata.runEndTick;

  const timeGapSec = new Float32Array(nCmp);
  const cmpRelTicks = new Float32Array(nCmp);

  if (nCmp === 0 || nRef === 0) {
    return {
      refRunId: refTrack.metadata.runId,
      cmpRunId: cmpTrack.metadata.runId,
      timeGapSec,
      cmpRelTicks,
      buckets: [],
      maxAbsBucketDelta: 0.1,
    };
  }

  // Locate each track's active [runStart, runEnd] index span, trimming any finish-tick
  // teleport back to spawn so spatial matching never sees post-finish spawn positions.
  const findActiveRange = (track: ComparisonTrack, rStart: number, rEnd: number): [number, number] => {
    const n = track.tickCount;
    let s = 0;
    while (s < n - 1 && track.ticks[s] < rStart) s++;
    let e = n - 1;
    while (e > s && track.ticks[e] > rEnd) e--;
    // Guard against an instant finish-zone teleport back to spawn in the final ~10 snapshots
    const tailScan = Math.max(s + 1, e - 10);
    for (let i = tailScan; i <= e; i++) {
      const d = Math.hypot(
        track.originX[i] - track.originX[i - 1],
        track.originY[i] - track.originY[i - 1],
        track.originZ[i] - track.originZ[i - 1],
      );
      const dtSec = Math.max(1, track.ticks[i] - track.ticks[i - 1]) / tickRate;
      if (d > 550 && d / dtSec > 3800) {
        e = i - 1;
        break;
      }
    }
    return [s, Math.max(s, e)];
  };

  const [refStartIdx, refEndIdx] = findActiveRange(refTrack, refStart, refEnd);
  const [cmpStartIdx, cmpEndIdx] = findActiveRange(cmpTrack, cmpStart, cmpEnd);

  const refDurSec = Math.max(0.05, refTrack.metadata.durationSeconds || (refEnd - refStart) / tickRate);
  const cmpDurSec = Math.max(0.05, cmpTrack.metadata.durationSeconds || (cmpEnd - cmpStart) / tickRate);
  const officialEndGapSec = cmpDurSec - refDurSec;

  // Populate cmpRelTicks for every sample
  for (let i = 0; i < nCmp; i++) {
    cmpRelTicks[i] = cmpTrack.ticks[i] - cmpStart;
  }

  // Downsample refTrack STRICTLY within [refStartIdx..refEndIdx]
  const activeRefSpan = refEndIdx - refStartIdx + 1;
  const refStride = activeRefSpan > 8000 ? 3 : activeRefSpan > 3000 ? 2 : 1;
  const refIndices: number[] = [];
  for (let j = refStartIdx; j <= refEndIdx; j += refStride) refIndices.push(j);
  if (refIndices[refIndices.length - 1] !== refEndIdx) refIndices.push(refEndIdx);
  const mRef = refIndices.length;

  let lastMatchedK = 0;
  let effectiveCmpEndIdx = cmpEndIdx;

  // Pre-start ticks hold 0.00s gap
  for (let i = 0; i < cmpStartIdx; i++) {
    timeGapSec[i] = 0;
  }

  for (let i = cmpStartIdx; i <= cmpEndIdx; i++) {
    const cx = cmpTrack.originX[i];
    const cy = cmpTrack.originY[i];
    const cz = cmpTrack.originZ[i];
    const cRelTick = cmpRelTicks[i];

    // Local window search around lastMatchedK (allows forward & slight backward movement)
    const winBack = Math.max(0, lastMatchedK - 80);
    const winFwd = Math.min(mRef - 1, lastMatchedK + 260);

    let bestK = lastMatchedK;
    let bestDistSq = Infinity;

    for (let k = winBack; k <= winFwd; k++) {
      const rj = refIndices[k];
      const dx = refTrack.originX[rj] - cx;
      const dy = refTrack.originY[rj] - cy;
      const dz = refTrack.originZ[rj] - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestK = k;
      }
    }

    // If local match is far away (> 380 units — e.g. teleport or different route), do a coarse global scan
    if (bestDistSq > 380 * 380) {
      const coarseStep = Math.max(1, Math.floor(mRef / 400));
      for (let k = 0; k < mRef; k += coarseStep) {
        const rj = refIndices[k];
        const dx = refTrack.originX[rj] - cx;
        const dy = refTrack.originY[rj] - cy;
        const dz = refTrack.originZ[rj] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestK = k;
        }
      }
      // Refine around coarse best
      const lo = Math.max(0, bestK - coarseStep);
      const hi = Math.min(mRef - 1, bestK + coarseStep);
      for (let k = lo; k <= hi; k++) {
        const rj = refIndices[k];
        const dx = refTrack.originX[rj] - cx;
        const dy = refTrack.originY[rj] - cy;
        const dz = refTrack.originZ[rj] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestK = k;
        }
      }
    }

    // Extra finish-teleport safeguard: if near the end of the run (>88% complete) the matched
    // reference index suddenly leaps all the way back to the start (<25% of REF), the runner
    // already finished and got teleported back to spawn — stop updating and freeze at finish gap!
    const cmpProgress = (i - cmpStartIdx) / Math.max(1, cmpEndIdx - cmpStartIdx);
    const refProgress = bestK / Math.max(1, mRef - 1);
    const prevRefProgress = lastMatchedK / Math.max(1, mRef - 1);
    if (cmpProgress > 0.88 && prevRefProgress > 0.72 && refProgress < 0.25) {
      effectiveCmpEndIdx = Math.max(cmpStartIdx, i - 1);
      break;
    }

    lastMatchedK = bestK;
    const matchedRefTick = refTrack.ticks[refIndices[bestK]] - refStart;
    // Positive gap = cmp took MORE time to reach this spot than ref (behind REF)
    // Negative gap = cmp reached this spot FASTER than ref (ahead of REF)
    timeGapSec[i] = (cRelTick - matchedRefTick) / tickRate;
  }

  // Smooth STRICTLY within [cmpStartIdx..effectiveCmpEndIdx] so pre-start or post-finish
  // teleport ticks can NEVER bleed into the start/end bars of the recap graph.
  const smoothed = new Float32Array(nCmp);
  const rad = 5;
  for (let i = 0; i < cmpStartIdx; i++) {
    smoothed[i] = 0;
  }
  for (let i = cmpStartIdx; i <= effectiveCmpEndIdx; i++) {
    const lo = Math.max(cmpStartIdx, i - rad);
    const hi = Math.min(effectiveCmpEndIdx, i + rad);
    let sum = 0;
    for (let k = lo; k <= hi; k++) sum += timeGapSec[k];
    smoothed[i] = sum / (hi - lo + 1);
  }
  // Freeze all ticks AFTER the run finishes at the exact official finish time delta!
  for (let i = effectiveCmpEndIdx + 1; i < nCmp; i++) {
    smoothed[i] = officialEndGapSec;
  }

  // Build ~60 gain/loss buckets spanning [0 .. cmpRunDurationTicks]
  const totalRunTicks = Math.max(1, cmpEnd - cmpStart);
  const bucketCount = Math.min(64, Math.max(12, Math.round(totalRunTicks / (tickRate * 1.5))));
  const buckets: GainLossBucket[] = [];
  let maxAbsBucketDelta = 0.05;

  const sampleGapAtRelTick = (rt: number): number => {
    if (rt <= 0) return 0;
    if (rt >= totalRunTicks) return officialEndGapSec;
    if (rt <= cmpRelTicks[cmpStartIdx]) return smoothed[cmpStartIdx];
    if (rt >= cmpRelTicks[effectiveCmpEndIdx]) return officialEndGapSec;
    let lo = cmpStartIdx;
    let hi = effectiveCmpEndIdx;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cmpRelTicks[mid] <= rt) lo = mid;
      else hi = mid;
    }
    const span = cmpRelTicks[hi] - cmpRelTicks[lo];
    const alpha = span > 0 ? (rt - cmpRelTicks[lo]) / span : 0;
    return smoothed[lo] + (smoothed[hi] - smoothed[lo]) * alpha;
  };

  for (let b = 0; b < bucketCount; b++) {
    const t0 = (b / bucketCount) * totalRunTicks;
    const t1 = ((b + 1) / bucketCount) * totalRunTicks;
    const g0 = b === 0 ? 0 : sampleGapAtRelTick(t0);
    const g1 = b === bucketCount - 1 ? officialEndGapSec : sampleGapAtRelTick(t1);
    const delta = g1 - g0;
    if (Math.abs(delta) > maxAbsBucketDelta) {
      maxAbsBucketDelta = Math.abs(delta);
    }
    buckets.push({
      startRelTick: t0,
      endRelTick: t1,
      startRelSec: t0 / tickRate,
      endRelSec: t1 / tickRate,
      deltaSec: delta,
      cumulativeGapSec: g1,
    });
  }

  return {
    refRunId: refTrack.metadata.runId,
    cmpRunId: cmpTrack.metadata.runId,
    timeGapSec: smoothed,
    cmpRelTicks,
    buckets,
    maxAbsBucketDelta,
  };
}

/**
 * O(log N) lookup of a runner's live time gap (seconds vs REF) at a given relative tick.
 */
export function lookupTimeGapSec(
  analysis: RunComparisonAnalysis | null,
  relativeTick: number,
): number | null {
  if (!analysis || analysis.cmpRelTicks.length === 0) return null;
  const ticks = analysis.cmpRelTicks;
  const gaps = analysis.timeGapSec;
  const n = ticks.length;
  if (relativeTick <= ticks[0]) return gaps[0];
  if (relativeTick >= ticks[n - 1]) return gaps[n - 1];

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid] <= relativeTick) lo = mid;
    else hi = mid;
  }
  const span = ticks[hi] - ticks[lo];
  const a = span > 0 ? (relativeTick - ticks[lo]) / span : 0;
  return gaps[lo] + (gaps[hi] - gaps[lo]) * a;
}

export interface SpatialMatchResult {
  relTick: number;
  distanceUnits: number;
}

/**
 * Finds the relative tick where `cmpTrack` passed closest to `refTrack`'s 3D position
 * at `refRelTick`, along with the closest 3D approach distance in Hammer Units.
 */
export function findSpatialMatchWithDistance(
  refTrack: RunTrack,
  cmpTrack: RunTrack,
  refRelTick: number,
  options?: { minCmpRelTick?: number; maxCmpRelTick?: number },
): SpatialMatchResult | null {
  if (refTrack.tickCount === 0 || cmpTrack.tickCount === 0) return null;

  const targetDemoTick = refTrack.metadata.runStartTick + refRelTick;
  // Find nearest sample index on refTrack
  let lo = 0;
  let hi = refTrack.tickCount - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (refTrack.ticks[mid] <= targetDemoTick) lo = mid;
    else hi = mid;
  }

  const rx = refTrack.originX[lo];
  const ry = refTrack.originY[lo];
  const rz = refTrack.originZ[lo];

  let bestIdx = -1;
  let bestDistSq = Infinity;
  const cmpStart = cmpTrack.metadata.runStartTick;
  const cmpEnd = cmpTrack.metadata.runEndTick;
  const minT =
    options?.minCmpRelTick !== undefined ? Math.max(cmpStart, cmpStart + options.minCmpRelTick) : cmpStart;
  const maxT =
    options?.maxCmpRelTick !== undefined ? Math.min(cmpEnd, cmpStart + options.maxCmpRelTick) : cmpEnd;

  for (let i = 0; i < cmpTrack.tickCount; i++) {
    const t = cmpTrack.ticks[i];
    if (t < minT || t > maxT) continue;
    const dx = cmpTrack.originX[i] - rx;
    const dy = cmpTrack.originY[i] - ry;
    const dz = cmpTrack.originZ[i] - rz;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }

  if (bestIdx < 0) return null;
  return {
    relTick: cmpTrack.ticks[bestIdx] - cmpStart,
    distanceUnits: Math.sqrt(bestDistSq),
  };
}

/**
 * Finds the relative tick where `cmpTrack` passed closest to `refTrack`'s 3D position
 * at `refRelTick`. Powers 1-click "Sync Runners Here" at any jump!
 */
export function findSpatialMatchRelTick(
  refTrack: RunTrack,
  cmpTrack: RunTrack,
  refRelTick: number,
  options?: { minCmpRelTick?: number; maxCmpRelTick?: number },
): number | null {
  return findSpatialMatchWithDistance(refTrack, cmpTrack, refRelTick, options)?.relTick ?? null;
}

function prettifyCheckpointName(raw: string): string {
  const cleaned = raw
    .replace(/^(des_|dest_|tp_|tele_|tele_dest_|cp_|stage_)/i, '')
    .replace(/_/g, ' ')
    .trim();
  if (!cleaned) return raw;
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Detects each loaded runner's first entry tick into every map checkpoint
 * (`info_teleport_destination` from BSP) visited by `REF`, ordered chronologically
 * along `REF`, and computes per-jump split durations for every runner.
 */
export function computeCheckpointSplits(
  tracks: (RunTrack | null)[],
  checkpoints: MapCheckpoint[],
  refSlot = 0,
): CheckpointSplitRow[] {
  const refTrack = tracks[refSlot] ?? tracks.find((t) => t !== null) ?? null;
  if (!refTrack || checkpoints.length === 0) return [];

  const tickRate = refTrack.metadata.tickRate || 200 / 3;
  const RADIUS_SQ = 260 * 260;

  const findEntryRelTick = (track: RunTrack, origin: [number, number, number]): number | null => {
    const runStart = track.metadata.runStartTick;
    const runEnd = track.metadata.runEndTick;
    let bestTick: number | null = null;
    let bestDistSq = RADIUS_SQ;

    for (let i = 0; i < track.tickCount; i++) {
      const t = track.ticks[i];
      if (t < runStart - 10 || t > runEnd) continue;
      const dx = track.originX[i] - origin[0];
      const dy = track.originY[i] - origin[1];
      const dz = track.originZ[i] - origin[2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < RADIUS_SQ) {
        // Take the earliest visit window (refine to closest point inside first entry pass)
        if (bestTick === null) {
          bestTick = t - runStart;
          bestDistSq = dSq;
        } else if (t - runStart - bestTick < tickRate * 2.0) {
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestTick = t - runStart;
          }
        } else {
          break;
        }
      }
    }
    return bestTick;
  };

  interface RawVisited {
    cp: MapCheckpoint;
    refEntry: number;
  }

  const visited: RawVisited[] = [];
  for (const cp of checkpoints) {
    const refEntry = findEntryRelTick(refTrack, cp.origin);
    if (refEntry !== null) {
      visited.push({ cp, refEntry });
    }
  }

  // Sort chronologically along REF and deduplicate checkpoints entered within 0.6s of each other
  visited.sort((a, b) => a.refEntry - b.refEntry);
  const filtered: RawVisited[] = [];
  for (const v of visited) {
    const prev = filtered[filtered.length - 1];
    if (!prev || v.refEntry - prev.refEntry > tickRate * 0.6) {
      filtered.push(v);
    }
  }

  if (filtered.length === 0) return [];

  const rows: CheckpointSplitRow[] = filtered.map((v) => {
    const entryRelTicks = tracks.map((t) => (t ? findEntryRelTick(t, v.cp.origin) : null));
    const entryTimesSec = entryRelTicks.map((rt) => (rt !== null ? rt / tickRate : null));
    return {
      name: v.cp.name,
      label: prettifyCheckpointName(v.cp.name),
      origin: v.cp.origin,
      entryRelTicks,
      entryTimesSec,
      splitDurationsSec: tracks.map(() => null),
    };
  });

  // Compute split durations (time from row[r] entry to row[r+1] entry, or run end on last row)
  for (let r = 0; r < rows.length; r++) {
    for (let s = 0; s < tracks.length; s++) {
      const t = tracks[s];
      const startSec = rows[r].entryTimesSec[s];
      if (!t || startSec === null) continue;
      const endSec =
        r + 1 < rows.length
          ? rows[r + 1].entryTimesSec[s]
          : t.metadata.durationSeconds || t.runDurationTicks / tickRate;
      if (endSec !== null && endSec >= startSec) {
        rows[r].splitDurationsSec[s] = endSec - startSec;
      }
    }
  }

  return rows;
}
