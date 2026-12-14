import type { BspCollider } from './BspCollider';
import type { DroneTrackData, DroneTrackInput } from './DroneCamera';
import { movingTeleport, v4MotionTrack, type DroneMotion } from './DroneMotion';
import { computeComparisonAnalysis, lookupTimeGapSec } from './RunAnalytics';
import { FLAG_DUCKING, isReplayCut, type RunMetadata } from './RunTrack';

export interface DroneV4Settings {
  mode: 'player' | 'leader';
  pair: boolean;
  gapSec: number;
  separation: number;
  holdSec: number;
  minShotSec: number;
  motion: DroneMotion;
}

export const DEFAULT_DRONE_V4: DroneV4Settings = {
  mode: 'player', pair: true, gapSec: 0.35, separation: 300, holdSec: 0.3,
  minShotSec: 1.25, motion: 'steady',
};

export function readDroneV4(value?: Partial<DroneV4Settings> | null): DroneV4Settings {
  const limit = (n: unknown, min: number, max: number, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  return {
    mode: value?.mode === 'leader' ? 'leader' : 'player',
    pair: typeof value?.pair === 'boolean' ? value.pair : DEFAULT_DRONE_V4.pair,
    gapSec: limit(value?.gapSec, 0.05, 2, DEFAULT_DRONE_V4.gapSec),
    separation: limit(value?.separation, 64, 640, DEFAULT_DRONE_V4.separation),
    holdSec: limit(value?.holdSec, 0, 1.5, DEFAULT_DRONE_V4.holdSec),
    minShotSec: limit(value?.minShotSec, 0, 4, DEFAULT_DRONE_V4.minShotSec),
    motion: value?.motion === 'responsive' || value?.motion === 'glide' ? value.motion : 'steady',
  };
}

export interface RaceEntry {
  slot: number;
  offset: number;
  metadata: RunMetadata;
  track: DroneTrackInput;
}

type Point = [number, number, number];
interface Neighbor {
  slot: number;
  from: Point;
  to: Point;
}
export interface RaceFrame {
  others: Neighbor[];
  handoff?: Point;
  partner?: Point;
  partnerSlot: number;
}

export interface RacePlan {
  input: DroneTrackInput;
  cuts: Uint8Array;
  movingCuts: Uint8Array;
  cutTimes: Float64Array;
  focus: Int16Array;
  frames: RaceFrame[];
}

/** Find the tracked slot at the same replay instant even when scrubbing backwards. */
export function raceFrameAt(plan: DroneTrackData, tick: number): number {
  let lo = 0, hi = plan.tickCount;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (plan.ticks[mid] <= tick) lo = mid;
    else hi = mid;
  }
  if (lo + 1 < plan.tickCount && tick >= (plan.cutTimes && plan.segId[lo] !== plan.segId[lo + 1]
    ? plan.cutTimes[lo + 1] : (plan.ticks[lo] + plan.ticks[lo + 1]) / 2)) lo++;
  return lo;
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Minimum separation of the moving camera and nearby moving bodies, in Three coordinates. */
export function crowdClearance(frame: RaceFrame, a: Point, b: Point): number {
  let best = Infinity;
  for (const { from, to } of frame.others) {
    const x = a[0] - from[0], y = a[1] - from[1], z = a[2] - from[2];
    const dx = b[0] - to[0] - x, dy = b[1] - to[1] - y, dz = b[2] - to[2] - z;
    const t = Math.max(0, Math.min(1, -(x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1)));
    best = Math.min(best, (x + t * dx) ** 2 + (y + t * dy) ** 2 + (z + t * dz) ** 2);
  }
  return Math.sqrt(best);
}

const fields = ['originX', 'originY', 'originZ', 'velX', 'velY', 'velZ', 'viewOffsetZ'] as const;
const MIN_LEAD_SECONDS = 0.035;
const CLOSE_PASS = 520;
const WIDE_PASS = 800;

/** Build one replay-clock subject track. The planner flies one connected shot through
 * overtakes. Only discontinuities from a real recording can break the flight. */
export function directRace(entries: RaceEntry[], options: DroneV4Settings, collider: BspCollider | null): RacePlan {
  entries = entries.map(e => ({ ...e, track: v4MotionTrack(e.track) }));
  const finish = (r: RaceEntry) => r.metadata.runEndTick - r.metadata.runStartTick - r.offset;
  const winner = entries.reduce((a, b) => finish(a) <= finish(b) ? a : b);
  const rate = entries[0].track.tickRate;
  const comparisonTrack = (r: RaceEntry) => ({ ...r.track, tickCount: r.track.ticks.length, metadata: r.metadata });
  const ref = comparisonTrack(winner);
  const start = Math.floor(Math.min(...entries.map(r => r.track.ticks[0] - r.metadata.runStartTick - r.offset)));
  const end = Math.ceil(Math.max(...entries.map(r => r.track.ticks[r.track.ticks.length - 1] - r.metadata.runStartTick - r.offset)));
  const times = new Set<number>();
  const step = Math.max(1, Math.round(rate / 22));
  for (let t = start; t < end; t += step) times.add(t);
  times.add(end);
  const runners = entries.map(entry => {
    const { track: tr, offset, metadata } = entry;
    const base = metadata.runStartTick + offset;
    const jumps: { at: number; moving: boolean }[] = [];
    for (let j = 1; j < tr.ticks.length; j++) {
      if (!isReplayCut(tr, tr.tickRate, j - 1, j)) continue;
      const at = (tr.ticks[j - 1] + tr.ticks[j]) / 2 - base;
      jumps.push({ at, moving: movingTeleport(tr, j - 1, j) });
      // Bracket the discontinuity to within half a server tick, even on a sparse STV track.
      if (at > start && at < end) { times.add(Math.ceil(at) - 1); times.add(Math.ceil(at)); }
    }
    const gaps = entry === winner ? null : computeComparisonAnalysis(ref, comparisonTrack(entry));
    return {
      entry, tr, base, gaps, jumps, jump: 0, cut: false, movingCut: false, index: 0, alpha: 0, score: 0,
      pos: [0, 0, 0] as Point, prev: [0, 0, 0] as Point,
    };
  });
  const ticks = Int32Array.from([...times].sort((a, b) => a - b));
  const n = ticks.length;
  // Confirm a lead using future replay samples. Waiting until *after* the
  // confirmation interval can miss the only shared shot before a failed jump.
  const leaders = new Int16Array(n);
  const scores = runners.map(({ entry, gaps }) => Float64Array.from(ticks, clock => {
    const local = clock + entry.offset;
    if (clock >= finish(winner)) return (finish(winner) - finish(entry)) / rate;
    return local / rate - (local < 0 ? 0 : lookupTimeGapSec(gaps, local) ?? 0);
  }));
  for (let i = 0; i < n; i++) {
    for (let j = 1; j < runners.length; j++) {
      if (scores[j][i] > scores[leaders[i]][i]) leaders[i] = j;
    }
  }
  const winnerIndex = entries.indexOf(winner);
  function confirmationIndex(i: number, current: number): number {
    const next = leaders[i];
    for (let j = i; j < n && leaders[j] === next; j++) {
      if (ticks[j] >= finish(winner)) return next === winnerIndex ? j : -1;
      if (scores[next][j] - scores[current][j] < MIN_LEAD_SECONDS) return -1;
      if (ticks[j] - ticks[i] >= options.holdSec * rate) return j;
    }
    return -1;
  }
  const input: DroneTrackInput = {
    ticks, tickRate: rate, originX: new Float32Array(n), originY: new Float32Array(n), originZ: new Float32Array(n),
    velX: new Float32Array(n), velY: new Float32Array(n), velZ: new Float32Array(n),
    eyeYaw: new Float32Array(n), viewOffsetZ: new Float32Array(n), flags: new Uint32Array(n),
  };
  const focus = new Int16Array(n), cuts = new Uint8Array(n), movingCuts = new Uint8Array(n), cutTimes = new Float64Array(n);
  const frames: RaceFrame[] = [];
  let active = runners.reduce((a, b) => a.entry.offset >= b.entry.offset ? a : b);
  let partnerSlot = -1, challenger = active, confirmAt = -1;
  let lastSwitch = -Infinity;
  const futureTorso = (r: typeof active, clock: number): Point => {
    const t = r.tr, tick = clock + r.base;
    let j = r.index;
    while (j + 1 < t.ticks.length && tick >= (t.ticks[j] + t.ticks[j + 1]) / 2) j++;
    return [t.originX[j], t.originZ[j] + (t.flags[j] & FLAG_DUCKING ? 32 : 44), -t.originY[j]];
  };
  const value = (r: typeof active, key: typeof fields[number]) => {
    const v = r.tr[key];
    return v[r.index] + r.alpha * (v[Math.min(v.length - 1, r.index + 1)] - v[r.index]);
  };
  for (let i = 0; i < n; i++) {
    const clock = ticks[i];
    for (let j = 0; j < runners.length; j++) {
      const r = runners[j], tr = r.tr;
      r.score = scores[j][i];
      const tick = clock + r.base;
      while (r.index + 1 < tr.ticks.length && tick >= tr.ticks[r.index + 1]) r.index++;
      const a = r.index, b = Math.min(a + 1, tr.ticks.length - 1);
      r.alpha = Math.max(0, Math.min(1, (tick - tr.ticks[a]) / (tr.ticks[b] - tr.ticks[a] || 1)));
      const cut = b !== a && isReplayCut(tr, tr.tickRate, a, b);
      if (cut) r.alpha = r.alpha < 0.5 ? 0 : 1;
      r.cut = false;
      r.movingCut = false;
      let jumpCount = 0;
      while (r.jump < r.jumps.length && r.jumps[r.jump].at <= clock) {
        r.movingCut = r.jumps[r.jump].moving;
        r.jump++;
        jumpCount++;
        r.cut = i > 0;
      }
      if (jumpCount > 1) r.movingCut = false;
      r.prev = r.pos;
      const flags = tr.flags[a + (r.alpha === 1 ? 1 : 0)];
      r.pos = [value(r, 'originX'), value(r, 'originZ') + (flags & FLAG_DUCKING ? 32 : 44), -value(r, 'originY')];
      if (cut && tick >= tr.ticks[a] && movingTeleport(tr, a, b)) {
        const index = r.alpha ? b : a, dt = (tick - tr.ticks[index]) / tr.tickRate;
        r.pos[0] += dt * tr.velX[index];
        r.pos[1] += dt * tr.velZ[index];
        r.pos[2] -= dt * tr.velY[index];
      }
      if (!i || r.cut) r.prev = r.pos;
    }
    const previous = active;
    const finishing = clock >= finish(winner);
    let best = runners[finishing ? winnerIndex : leaders[i]];
    if (!finishing && best.score - active.score < MIN_LEAD_SECONDS) best = active;
    if (best !== challenger) {
      challenger = best;
      confirmAt = best === active ? -1 : confirmationIndex(i, runners.indexOf(active));
    }
    if (best !== active && (finishing || confirmAt >= 0)) {
      // Prefer a close pass when the runners are converging. When they are
      // separating (e.g. one is falling), use the last wider shared view.
      const gap = distance(active.pos, best.pos);
      const separating = gap >= distance(active.prev, best.prev);
      // Start early only for appreciable separation, leaving close races on the usual timing.
      const futureGap = i < confirmAt
        ? distance(futureTorso(active, ticks[confirmAt]), futureTorso(best, ticks[confirmAt])) : 0;
      const urgent = futureGap > Math.max(240, gap + 110);
      const settled = clock - lastSwitch >= options.minShotSec * rate;
      if (finishing || active.cut || ((settled || futureGap > CLOSE_PASS) && (urgent || i >= confirmAt))) {
        const inRange = gap < CLOSE_PASS || (separating && gap < WIDE_PASS);
        if (active.cut || (inRange && (!collider || collider.hasLineOfSight(...active.pos, ...best.pos)))) {
          active = best;
          lastSwitch = clock;
        }
      }
    }
    cuts[i] = previous.cut ? 1 : 0;
    if (previous.cut) {
      cutTimes[i] = previous.jumps[previous.jump - 1].at;
      if (previous.movingCut) movingCuts[i] = 1;
    }
    focus[i] = active.entry.slot;
    for (const key of ['velX', 'velY', 'velZ', 'viewOffsetZ'] as const) input[key][i] = value(active, key);
    const idx = active.index + (active.alpha === 1 ? 1 : 0);
    input.flags[i] = active.tr.flags[idx];
    input.originX[i] = active.pos[0];
    input.originY[i] = -active.pos[2];
    input.originZ[i] = active.pos[1] - (input.flags[i] & FLAG_DUCKING ? 32 : 44);
    input.eyeYaw[i] = active.tr.eyeYaw[idx];

    const frame: RaceFrame = { others: [], partnerSlot: -1 };
    let bestGap = Infinity;
    for (const r of runners) {
      if (r === active && r === previous) continue;
      const d = distance(r.pos, active.pos);
      if (d < 1100 || distance(r.prev, previous.prev) < 1100) frame.others.push({ slot: r.entry.slot, from: r.prev, to: r.pos });
      if (!options.pair || r === active || d > options.separation || r.cut || active.cut ||
        clock + r.entry.offset < 0 || clock + active.entry.offset < 0 || clock > finish(winner)) continue;
      const gap = Math.abs(active.score - r.score);
      // Prefer the current partner in three-way ties.
      const rank = gap + 0.05 * d / options.separation - (r.entry.slot === partnerSlot ? 0.08 : 0);
      if (gap > options.gapSec || rank >= bestGap || (collider && !collider.hasLineOfSight(...active.pos, ...r.pos))) continue;
      bestGap = rank;
      frame.partner = r.pos;
      frame.partnerSlot = r.entry.slot;
    }
    partnerSlot = frame.partnerSlot;
    frames.push(frame);
  }
  // Keep the lens on the same side of both runners during a pass. A nearby
  // third runner should not determine which direction the camera faces here.
  for (let i = 1; i < n; i++) {
    if (cuts[i] || focus[i] === focus[i - 1]) continue;
    for (const dir of [-1, 1]) {
      const other = dir < 0 ? focus[i] : focus[i - 1];
      for (let j = dir < 0 ? i - 1 : i; j >= 0 && j < n && Math.abs(ticks[j] - ticks[i]) < 0.22 * rate; j += dir) {
        if (cuts[j] || focus[j] === other) break;
        const frame = frames[j];
        frame.handoff = frame.others.find(r => r.slot === other)?.to;
        if (frame.partnerSlot !== other) { frame.partner = undefined; frame.partnerSlot = -1; }
      }
    }
  }
  return { input, cuts, movingCuts, cutTimes, focus, frames };
}
