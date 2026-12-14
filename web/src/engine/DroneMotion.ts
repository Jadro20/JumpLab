import type { DroneTrackInput } from './DroneCamera';
import type { BspColliderMaterialInfo } from './BspCollider';
import type { DroneV3Tuning } from './DroneV3';
import { computeStabilizedOriginTicks, FLAG_ALIVE, isReplayCut, type SampledPlayerState } from './RunTrack';

export type DroneMotion = 'responsive' | 'steady' | 'glide';

/** Zero slope at the edge of the surveyed comfort zone. A narrow duct shrinks
 * the soft zone, never the swept 24-unit collision radius. */
export function v4WallCost(gap: number, tuning: DroneV3Tuning): number {
  if (gap <= 24) return 1e7;
  if (gap >= tuning.wallBuffer) return 0;
  const u = 4.5 * (tuning.wallBuffer - gap) / (tuning.wallBuffer - 24);
  return tuning.wallWeight * 0.24 * (Math.expm1(u) - u);
}

// Hanging leaf cards can span the entire doorway (jump_pow). Keep the
// underlying brushwork solid, including glass, fences and opaque materials.
export function isV4Foliage(mat?: BspColliderMaterialInfo): boolean {
  return !!mat && (mat.translucent || mat.alphaTest) &&
    /(?:^|[/_-])(?:ivy|vines?|foliage|leaves)(?=$|[0-9/_-])/i.test(mat.name ?? '');
}

interface RepairedTrackData {
  track: DroneTrackInput;
  changed: Uint8Array;
  originTicks?: Float64Array;
}

const repaired = new WeakMap<Int32Array, RepairedTrackData | null>();

/** Some STV feeds repeat a position for two or three snapshots and send the entire
 * displacement at once. Only bridge short holds with corroborating travel direction
 * and plausible burst speed. Never rewrite the recording, timing, event flags or
 * comparison data. */
export function v4MotionTrack(input: DroneTrackInput): DroneTrackInput {
  const { ticks, tickRate, originX: x, originY: y, originZ: z, flags } = input;
  const cached = repaired.get(ticks);
  if (cached !== undefined) return cached?.track ?? input;
  let result: RepairedTrackData | null = null;
  const same = (i: number, j: number) => x[i] === x[j] && y[i] === y[j] && z[i] === z[j];
  for (let b = 2; b < ticks.length; b++) {
    if (same(b - 1, b) || !same(b - 2, b - 1)) continue;
    let a = b - 1;
    while (a > 0 && same(a - 1, a)) a--;
    const dt = (ticks[b] - ticks[a]) / tickRate;
    if (dt <= 0 || dt > 0.26 || !((flags[a] & flags[b]) & FLAG_ALIVE)) continue;
    const dx = x[b] - x[a], dy = y[b] - y[a], dz = z[b] - z[a];
    const d = Math.hypot(dx, dy, dz);
    if (d < 12 || d > 600) continue;
    let prev = a - 1;
    while (prev > 0 && same(prev - 1, prev)) prev--;
    let next = b + 1;
    while (next < ticks.length && same(next, b)) next++;
    function consistent(i: number, j: number) {
      if (i < 0 || j >= ticks.length) return false;
      const span = (ticks[j] - ticks[i]) / tickRate;
      if (span <= 0 || span > 0.27) return false;
      const u = x[j] - x[i], v = y[j] - y[i], w = z[j] - z[i];
      const length = Math.hypot(u, v, w);
      // Require both aligned travel and plausible burst speed relative to the
      // corroborating segment so a genuine brief pause + 1-step launch is not smeared.
      return length > 4 && length < 610 &&
        dx * u + dy * v + dz * w > 0.85 * length * d &&
        d * span >= 0.6 * length * dt;
    }
    if (!consistent(prev, a) && !consistent(b, next)) continue;
    // At the start of a burst the first displacement may include a late
    // snapshot. Require a second held position and aligned travel to accept it.
    if (d > 3550 * dt && !(d <= 4600 * dt && next > b + 1 && consistent(b, next))) continue;
    let alive = true;
    for (let i = a; i < b; i++) if (!(flags[i] & FLAG_ALIVE)) alive = false;
    if (!alive) continue;
    result ??= {
      track: { ...input, originX: x.slice(), originY: y.slice(), originZ: z.slice(),
        velX: input.velX.slice(), velY: input.velY.slice(), velZ: input.velZ.slice() },
      changed: new Uint8Array(ticks.length),
    };
    const t = result.track;
    for (let i = a; i < b; i++) {
      const f = (ticks[i] - ticks[a]) / (ticks[b] - ticks[a]);
      t.originX[i] = x[a] + f * dx;
      t.originY[i] = y[a] + f * dy;
      t.originZ[i] = z[a] + f * dz;
      t.velX[i] = dx / dt;
      t.velY[i] = dy / dt;
      t.velZ[i] = dz / dt;
      result.changed[i] = 1;
    }
  }
  repaired.set(ticks, result);
  return result?.track ?? input;
}

/** A short snapshot interval around a room change with sustained travel.
 * Never infer velocity by dividing the distance between rooms by elapsed time. */
export function movingTeleport(track: DroneTrackInput, a: number, b: number): boolean {
  const { ticks, tickRate, originX: x, originY: y, originZ: z, flags, velX: vx, velY: vy, velZ: vz } = track;
  const dt = (ticks[b] - ticks[a]) / tickRate;
  if (!(flags[a] & flags[b] & FLAG_ALIVE) || dt <= 0 || dt > 0.1 ||
      Math.hypot(x[b] - x[a], y[b] - y[a], z[b] - z[a]) < 400 || !isReplayCut(track, tickRate, a, b)) return false;
  const sa = Math.hypot(vx[a], vy[a], vz[a]), sb = Math.hypot(vx[b], vy[b], vz[b]);
  // A reset often retains the last direction but loses almost all its speed.
  // Each side only extrapolates across half the interval (0.5 * dt).
  return Math.min(sa, sb) >= Math.max(150, 0.6 * Math.max(sa, sb)) && Math.max(sa, sb) <= 3500 &&
    Math.max(sa, sb) * 0.5 * dt <= 96 &&
    vx[a] * vx[b] + vy[a] * vy[b] + vz[a] * vz[b] >= 0.75 * sa * sb;
}

/** Present the ghost on the same inferred segments as the V4 camera. */
export function sampleV4Motion(input: DroneTrackInput, tick: number, out: SampledPlayerState) {
  const { ticks } = input;
  if (!repaired.has(ticks)) v4MotionTrack(input);
  const data = repaired.get(ticks);
  if (ticks.length < 2 || tick < ticks[0] || tick >= ticks[ticks.length - 1]) return;
  let a = 0, b = ticks.length - 1;
  while (a + 1 < b) {
    const mid = (a + b) >> 1;
    if (ticks[mid] <= tick) a = mid;
    else b = mid;
  }
  const track = data?.track ?? input;
  // The generic replay sampler holds each endpoint for half the interval.
  // Continue the motion locally on each side, without traversing the void.
  if (movingTeleport(track, a, b)) {
    const i = tick < (ticks[a] + ticks[b]) / 2 ? a : b;
    const dt = (tick - ticks[i]) / track.tickRate;
    out.originX = track.originX[i] + dt * track.velX[i];
    out.originY = track.originY[i] + dt * track.velY[i];
    out.originZ = track.originZ[i] + dt * track.velZ[i];
    return;
  }
  if (!data) return;
  const { originX: x, originY: y, originZ: z } = data.track;
  // Compute stabilized origin ticks directly from the repaired track so raw
  // stabilizeDroneOrigin's shifted timestamps near catch-up jumps cannot snap
  // the ghost backwards after a repaired burst.
  if (!input.isPovDemo && ticks.length >= 3) {
    data.originTicks ??= computeStabilizedOriginTicks(data.track, data.track.tickRate);
    const times = data.originTicks;
    let lo = 0, hi = ticks.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= tick) lo = mid;
      else hi = mid;
    }
    if (isReplayCut(data.track, data.track.tickRate, lo, hi)) return;
    const span = times[hi] - times[lo];
    const t = span > 0 ? (tick - times[lo]) / span : 0;
    out.originX = x[lo] + t * (x[hi] - x[lo]);
    out.originY = y[lo] + t * (y[hi] - y[lo]);
    out.originZ = z[lo] + t * (z[hi] - z[lo]);
    return;
  }
  if (!data.changed[a]) return;
  const span = ticks[b] - ticks[a];
  const t = span > 0 ? (tick - ticks[a]) / span : 0;
  out.originX = x[a] + t * (x[b] - x[a]);
  out.originY = y[a] + t * (y[b] - y[a]);
  out.originZ = z[a] + t * (z[b] - z[a]);
}
