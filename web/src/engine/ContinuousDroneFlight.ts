import { BspCollider, createClosestPointHit, POINT_OPEN, TRI_COLLIDE } from './BspCollider';
import type { DroneRouteGuide } from './DroneRouteGuide';
import { crowdClearance, type RaceFrame } from './DroneRace';
import { v4WallCost } from './DroneMotion';
import {
  distanceCost,
  type DroneAngleBias,
  type DronePin,
  type DroneSection,
  DroneV3Tuning,
  V3_PLAYER_CLEARANCE,
  wallCost,
} from './DroneV3';

type Point = [number, number, number];
interface State {
  pos: Point;
  velocity: Point;
  cost: number;
  parent: number;
}
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (a: Point, b: Point, t: number): Point =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export interface ContinuousFlightGuidance {
  ticks: Int32Array;
  tickRate: number;
  pins?: DronePin[];
  sections?: DroneSection[];
}

/** Find a connected route through one replay segment, including a continuous hold when sight is lost. */
export function planContinuousFlight(collider: BspCollider, start: number, x: Float32Array, y: Float32Array,
  z: Float32Array, tx: Float32Array, ty: Float32Array, tz: Float32Array, time: Float32Array, base: DroneV3Tuning,
  guide?: DroneRouteGuide, race?: RaceFrame[], v4 = false, guidance?: ContinuousFlightGuidance) {
  const count = x.length;
  const surfaceCost = v4 ? v4WallCost : wallCost;
  const runners: Point[] = new Array(count);
  const travel = new Float64Array(count);
  for (let i = 0;i < count;i++) {
    runners[i] = [tx[start + i], ty[start + i], tz[start + i]];
    if (i) travel[i] = travel[i - 1] + distance(runners[i - 1], runners[i]);
  }

  // Precompute wall-safe pin targets overlapping this continuous segment
  interface ResolvedPin {
    tick: number;
    pos: Point;
    windowSec: number;
    strict: boolean;
  }
  const resolvedPins: ResolvedPin[] = [];
  const segTicks = guidance?.ticks;
  const tickRate = Math.max(1, guidance?.tickRate ?? 66.666667);
  if (segTicks && guidance?.pins?.length && count > 0) {
    const segFirstTick = segTicks[start];
    const segLastTick = segTicks[start + count - 1];
    for (const pin of guidance.pins) {
      const padTicks = Math.ceil((pin.windowSec + 1.2) * tickRate);
      if (pin.tick + padTicks < segFirstTick || pin.tick - padTicks > segLastTick) continue;
      const safePos: Point = [pin.x, pin.y, pin.z];
      collider.spherePushOut(safePos, 26, 4);
      resolvedPins.push({
        tick: pin.tick,
        pos: safePos,
        windowSec: pin.windowSec,
        strict: pin.strength === 'strict',
      });
    }
  }
  const angleSections =
    segTicks && guidance?.sections?.length
      ? guidance.sections.filter((s) => s.angle && s.angle !== 'auto')
      : [];
  function trailPoint(at: number, path = runners): Point {
    let lo = 0, hi = count - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (travel[mid] < at) lo = mid; else hi = mid;
    }
    const t = Math.min(1, Math.max(0, (at - travel[lo]) / (travel[hi] - travel[lo] || 1)));
    return mix(path[lo], path[hi], t);
  }
  const hit = createClosestPointHit();
  const clearance = (p: Point, radius: number) =>
    collider.closestPoint(...p, radius, TRI_COLLIDE, hit) ? hit.dist : radius;
  // The distance to the nearest triangle changes by at most the distance moved.
  // Subdivide only near surfaces, where the midpoint alone cannot certify the swept sphere.
  function flyable(a: Point, b: Point, length: number): boolean {
    if (!length) return true;
    const mid = mix(a, b, 0.5), bound = 24 + length / 2;
    const gap = clearance(mid, bound);
    if (gap >= bound) return true;
    return gap >= 24 && length > 1 && flyable(a, mid, length / 2) && flyable(mid, b, length / 2);
  }
  // Keep velocities and cumulative costs for the current frontier only. Older rows
  // need just three coordinates and a predecessor for replay-length backtracking.
  const history: Float32Array[] = [];
  let parents: State[] | undefined;
  for (let i = 0;i < count;i++) {
    const r = runners[i], prevR = runners[Math.max(0, i - 1)], desired: Point = [x[i], y[i], z[i]];
    const dt = i ? Math.max(0.001, time[start + i] - time[start + i - 1]) : 0.05;
    const tuning = guide?.tuning[i] ?? base;
    const runnerStep = distance(prevR, r);
    const routeSpeed = guide?.speed[i] ?? runnerStep / dt;
    const curTick = segTicks ? segTicks[start + i] : 0;

    // Evaluate active user Drone Pins at this step (asymmetric: smooth approach, fast release on exit so drone never parks)
    let activePin: ResolvedPin | null = null;
    let activePinW = 0;
    let pinSignedSec = 0; // <= 0 approaching pin, > 0 exiting pin
    let pinApproachActive = false;
    let pinExitingActive = false;
    let pinWantsLow = false;
    for (let pi = 0; pi < resolvedPins.length; pi++) {
      const rp = resolvedPins[pi];
      const signedSec = (curTick - rp.tick) / tickRate;
      const absSec = Math.abs(signedSec);
      const exitWin = Math.max(0.22, rp.windowSec * 0.35);
      const activeSpan = signedSec <= 0 ? rp.windowSec + 0.8 : rp.windowSec + 0.9;
      if (absSec <= activeSpan) {
        let w = 0;
        if (signedSec <= 0 && -signedSec < rp.windowSec) {
          const c = 0.5 * (1 + Math.cos((Math.PI * (-signedSec)) / Math.max(0.05, rp.windowSec)));
          w = c * c; // sharp peak at pin.tick, smooth gradual anticipation
        } else if (signedSec > 0 && signedSec < exitWin) {
          const c = 0.5 * (1 + Math.cos((Math.PI * signedSec) / exitWin));
          w = c * c; // fast smooth release so drone flies THROUGH the pin without sticking
        }
        if (signedSec <= 0.08 && -signedSec <= rp.windowSec + 0.8) {
          pinApproachActive = true;
        }
        if (signedSec > 0.04 && signedSec <= rp.windowSec + 0.9) {
          pinExitingActive = true;
        }
        if (!activePin || w > activePinW || (w === activePinW && absSec < Math.abs(pinSignedSec))) {
          activePin = rp;
          activePinW = w;
          pinSignedSec = signedSec;
          pinWantsLow = rp.pos[1] < r[1] - 32;
        }
      }
    }

    // Evaluate active section Angle / Elevation override at this step
    let activeAngle: DroneAngleBias = 'auto';
    let activeAngleW = 0;
    if (angleSections.length) {
      for (let si = 0; si < angleSections.length; si++) {
        const s = angleSections[si];
        if (curTick >= s.start && curTick <= s.end && s.angle && s.angle !== 'auto') {
          const fade = Math.min(tickRate * 0.35, Math.max(1, (s.end - s.start) / 2));
          const u = Math.min(1, (curTick - s.start) / fade, (s.end - curTick) / fade);
          activeAngle = s.angle;
          activeAngleW = u * u * (3 - 2 * u);
          break;
        }
      }
    }

    // Horizontal forward/right basis of runner motion (for elevated & angle-override candidates)
    const backR = runners[Math.max(0, i - 4)];
    const fwdR = runners[Math.min(count - 1, i + 4)];
    let fwdX = fwdR[0] - backR[0];
    let fwdZ = fwdR[2] - backR[2];
    const fwdLen = Math.hypot(fwdX, fwdZ);
    if (fwdLen > 2) {
      fwdX /= fwdLen;
      fwdZ /= fwdLen;
    } else {
      const dxD = r[0] - desired[0];
      const dzD = r[2] - desired[2];
      const dLen = Math.hypot(dxD, dzD);
      fwdX = dLen > 1 ? dxD / dLen : 1;
      fwdZ = dLen > 1 ? dzD / dLen : 0;
    }
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const pinBoost =
      activePin && activePin.strict && (activePinW > 0.02 || pinApproachActive || pinExitingActive)
        ? 1.55
        : pinApproachActive || pinExitingActive
          ? 1.3
          : 1.0;
    const limit = Math.min(4800 * dt, (650 * dt + 1.55 * runnerStep) * pinBoost);
    const candidates: Point[] = [];
    function offer(p: Point) {
      if (candidates.some(q => distance(q, p) < 3)) return;
      if (clearance(p, 24.03) >= 24.03) candidates.push(p);
    }
    function buffered(p: Point) {
      const gap = clearance(p, tuning.wallBuffer);
      if (gap < tuning.wallBuffer && gap > 0.01) {
        // Move away from the closest surface on the same side. Back off in a narrow tube.
        const normal: Point = [(p[0] - hit.x) / gap, (p[1] - hit.y) / gap, (p[2] - hit.z) / gap];
        for (const fraction of [1, 0.5, 0.25]) {
          const push = (tuning.wallBuffer - gap) * fraction;
          const q: Point = [p[0] + normal[0] * push, p[1] + normal[1] * push, p[2] + normal[2] * push];
          if (clearance(q, tuning.wallBuffer) > gap && collider.hasLineOfSight(...p, ...q, TRI_COLLIDE)) { offer(q); break; }
        }
      }
      offer(p);
    }
    buffered(desired);
    // Sample the actual corridor the runner traversed. In particular a point behind a bend
    // is often reachable while a point the same distance along the current heading is solid.
    for (const offset of [-8, -4, -2, 2, 4, 8]) {
      const j = Math.max(0, Math.min(count - 1, i + offset));
      const q: Point = [x[j], y[j], z[j]];
      offer(q);
      buffered(mix(q, desired, 0.5));
    }
    const confined = !!guide && tuning.wallBuffer < base.wallBuffer;
    const offsets = confined ? [88, 96, 104, 120, 144] : [64, 104];
    offsets.push(tuning.near, (tuning.near + tuning.far) / 2);
    for (const sign of [-1, 1]) {
      for (const d of offsets) {
        const p = trailPoint(travel[i] + sign * d);
        const center: Point = [...p];
        collider.spherePushOut(center, 26, 4);
        offer(center);
        buffered(p);
        buffered([p[0], p[1] + 48, p[2]]);
        if (guide && confined) buffered(trailPoint(travel[i] + sign * d, guide.center));
      }
    }
    if (!i || clearance(desired, tuning.wallBuffer) < tuning.wallBuffer || !collider.hasLineOfSight(...desired, ...r)) {
      const az = Math.atan2(desired[2] - r[2], desired[0] - r[0]);
      for (let side = 0;side < 8;side++) {
        const angle = az + side * Math.PI / 4;
        for (const d of [104, tuning.near]) buffered([r[0] + d * Math.cos(angle), r[1] + 24, r[2] + d * Math.sin(angle)]);
      }
      buffered([r[0], r[1] + tuning.near, r[2]]);
    }

    // Open-air high/level candidates so long jumps don't force the drone to film from underneath
    if (!confined && !activePin && (desired[1] < r[1] - 24 || r[1] - prevR[1] > 10)) {
      const azBase = Math.atan2(desired[2] - r[2], desired[0] - r[0]);
      for (const da of [0, Math.PI / 3, -Math.PI / 3]) {
        const a = azBase + da;
        buffered([r[0] + tuning.near * Math.cos(a), r[1] + 92, r[2] + tuning.near * Math.sin(a)]);
      }
    }

    // Angle / Elevation section override candidate injection (plus smooth climb/orbit stepping stones from parents)
    if (activeAngle !== 'auto' && activeAngleW > 0.01) {
      const midDist = (tuning.near + tuning.far) * 0.5;
      const radii = [tuning.near, midDist];
      let guideTarget: Point | null = null;
      if (activeAngle === 'above') {
        const azBase = Math.atan2(desired[2] - r[2], desired[0] - r[0]);
        guideTarget = [r[0] + tuning.near * Math.cos(azBase), r[1] + 185, r[2] + tuning.near * Math.sin(azBase)];
        for (const d of radii) {
          for (const da of [0, Math.PI / 3, -Math.PI / 3, Math.PI]) {
            const a = azBase + da;
            buffered([r[0] + d * Math.cos(a), r[1] + 150, r[2] + d * Math.sin(a)]);
            buffered([r[0] + d * 1.05 * Math.cos(a), r[1] + 210, r[2] + d * 1.05 * Math.sin(a)]);
          }
        }
      } else if (activeAngle === 'level') {
        const azBase = Math.atan2(desired[2] - r[2], desired[0] - r[0]);
        guideTarget = [r[0] + tuning.near * Math.cos(azBase), r[1] + 26, r[2] + tuning.near * Math.sin(azBase)];
        for (const d of radii) {
          for (const da of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
            const a = azBase + da;
            buffered([r[0] + d * Math.cos(a), r[1] + 24, r[2] + d * Math.sin(a)]);
          }
        }
      } else {
        let dx = -fwdX, dz = -fwdZ, h = 58;
        if (activeAngle === 'side-left') { dx = -rightX; dz = -rightZ; h = 52; }
        else if (activeAngle === 'side-right') { dx = rightX; dz = rightZ; h = 52; }
        else if (activeAngle === 'front') { dx = fwdX; dz = fwdZ; h = 64; }
        const baseAz = Math.atan2(dz, dx);
        guideTarget = [r[0] + tuning.near * Math.cos(baseAz), r[1] + h, r[2] + tuning.near * Math.sin(baseAz)];
        for (const d of radii) {
          for (const da of [0, 0.35, -0.35]) {
            const a = baseAz + da;
            buffered([r[0] + d * Math.cos(a), r[1] + h, r[2] + d * Math.sin(a)]);
            buffered([r[0] + d * Math.cos(a), r[1] + h + 68, r[2] + d * Math.sin(a)]);
          }
        }
      }
      if (guideTarget && parents) {
        for (const prev of parents.slice(0, 6)) {
          const lenToTarget = distance(prev.pos, guideTarget);
          if (lenToTarget > 1) {
            const stepFrac = Math.min(1, (limit * 0.9) / lenToTarget);
            buffered(mix(prev.pos, guideTarget, stepFrac));
          }
        }
      }
    }

    // Guided Drone Pin candidate injection:
    // - Approaching / at pin: pull smoothly toward pinP
    // - Exiting pin (curTick > pin.tick): smoothly sweep back toward desired without parking at pinP
    if (pinApproachActive && activePin) {
      const pinP = activePin.pos;
      buffered(pinP);
      buffered(mix(desired, pinP, 0.5));
      if (parents) {
        for (const prev of parents.slice(0, 4)) {
          const lenToPin = distance(prev.pos, pinP);
          if (lenToPin > 1) {
            const stepFrac = Math.min(1, (limit * 0.92) / lenToPin);
            buffered(mix(prev.pos, pinP, stepFrac));
            if (stepFrac < 0.85) buffered(mix(prev.pos, pinP, stepFrac * 0.5));
          }
        }
      }
    }
    if (pinExitingActive && parents) {
      for (const prev of parents.slice(0, 4)) {
        const lenToDesired = distance(prev.pos, desired);
        if (lenToDesired > 4) {
          const stepFrac = Math.min(1, (limit * 0.92) / lenToDesired);
          buffered(mix(prev.pos, desired, stepFrac));
          if (stepFrac < 0.85) buffered(mix(prev.pos, desired, stepFrac * 0.55));
        }
      }
    }

    if (parents) {
      for (const prev of parents.slice(0, 6)) {
        // Avoid offering a stationary self-loop while exiting a pin so the drone flows cleanly forward
        if (!pinExitingActive) offer(prev.pos);
        // Intermediate steps let the drone regain the shot after a temporary occlusion.
        const len = distance(prev.pos, desired);
        if (len > limit) offer(mix(prev.pos, desired, limit / len));
      }
    }
    if (!candidates.length) {
      // Initial sample in a cramped or invalid recording. Search outwards for a clear opening.
      for (const radius of [40, 80, 160, 320, 640]) {
        for (let k = 0;k < 32;k++) {
          const h = (k + 0.5) / 16 - 1, a = 2.399963 * k, radial = radius * Math.sqrt(1 - h * h);
          const p: Point = [r[0] + radial * Math.cos(a), r[1] + radius * h, r[2] + radial * Math.sin(a)];
          if (collider.classifyPoint(...p) === POINT_OPEN) offer(p);
        }
        if (candidates.length) break;
      }
    }
    const frame = race?.[start + i];
    if (frame?.handoff) {
      // Include common vantage points outside both individual follow orbits.
      const center = mix(r, frame.handoff, 0.5);
      const radius = Math.max(220, distance(r, frame.handoff) * 0.85);
      for (let k = 0; k < 12; k++) {
        const az = k * Math.PI / 6;
        for (const height of [-0.35, 0.25, 0.8]) {
          buffered([center[0] + radius * Math.cos(az), center[1] + radius * height, center[2] + radius * Math.sin(az)]);
        }
      }
    }
    const options: State[] = [];
    const partner = frame?.handoff ?? frame?.partner;
    for (const p of candidates) {
      const visible = collider.hasLineOfSight(...p, ...r);
      if (!parents && !visible && collider.classifyPoint(...p) !== POINT_OPEN) continue;
      const gap = clearance(p, tuning.wallBuffer);
      const distToR = distance(p, r);
      // Only relax runner follow tether while approaching/passing the pin; restore full follow on exit
      const pinRelaxW = pinSignedSec > 0.05 ? activePinW * 0.25 : activePinW;
      const pinTetherRelax = activePin && activePin.strict ? 1 - 0.78 * pinRelaxW : 1 - 0.35 * pinRelaxW;
      const angleTetherRelax = activeAngle !== 'auto' ? 1 - 0.7 * activeAngleW : 1;
      const desiredRelax = Math.min(pinTetherRelax, angleTetherRelax);
      let cost = distance(p, desired) ** 2 * 0.003 * desiredRelax
        + distanceCost(distToR, tuning) * pinTetherRelax
        + surfaceCost(gap, tuning) + (visible ? 0 : 24000);

      // Gentle under-shot penalty in open air so long jumps prefer level/high angles over staring up from underneath
      if (!confined && !pinWantsLow && activeAngle === 'auto' && p[1] < r[1] - 44) {
        const under = (r[1] - 44 - p[1]) / Math.max(96, distToR);
        cost += 2600 * under * under;
      }

      // Guided Drone Pin attraction cost (sharp asymmetric bell: pulls cleanly into pin, releases fast on exit)
      if (activePin && activePinW > 0.001) {
        const pinPull = activePin.strict ? 1.15 : 0.22;
        const dPin = distance(p, activePin.pos);
        cost += pinPull * activePinW * dPin * dPin;
      }

      // Section Angle / Elevation override cost
      if (activeAngle !== 'auto' && activeAngleW > 0.01) {
        const relX = p[0] - r[0];
        const relY = p[1] - r[1];
        const relZ = p[2] - r[2];
        const hLen = Math.hypot(relX, relZ);
        if (activeAngle === 'above') {
          const elevErr = Math.max(0, (160 - relY) / 120);
          cost += 16000 * activeAngleW * elevErr * elevErr;
        } else if (activeAngle === 'level') {
          const elevErr = (relY - 26) / 110;
          cost += 6500 * activeAngleW * elevErr * elevErr;
        } else if (hLen > 1) {
          let txDir = -fwdX, tzDir = -fwdZ;
          if (activeAngle === 'side-left') { txDir = -rightX; tzDir = -rightZ; }
          else if (activeAngle === 'side-right') { txDir = rightX; tzDir = rightZ; }
          else if (activeAngle === 'front') { txDir = fwdX; tzDir = fwdZ; }
          const align = (relX * txDir + relZ * tzDir) / hLen; // -1..1
          const misalign = Math.max(0, 1 - align); // 0..2
          const underErr = Math.max(0, (16 - relY) / 120);
          cost += activeAngleW * (7500 * misalign * misalign + 3200 * underErr * underErr);
        }
      }
      if (v4 && !confined) {
        // A small lateral displacement almost directly below the lens can
        // reverse azimuth. Prefer a shoulder with a stable horizontal bearing.
        const subject = partner ? mix(r, partner, 0.5) : r;
        const horizontal = Math.hypot(p[0] - subject[0], p[2] - subject[2]);
        const ratio = horizontal / Math.max(1, distance(p, subject));
        cost += 5000 * Math.max(0, 0.62 - ratio) ** 2;
      }
      if (partner) {
        // Prefer a clear shot of both runners with room for their bodies at the edges.
        const d = distance(p, partner), span = distance(r, partner);
        if (frame?.handoff) {
          const target = distance(p, r);
          const cosine = (target * target + d * d - span * span) / Math.max(1, 2 * target * d);
          cost += 30000 * Math.max(0, 0.6 - cosine) ** 2 + 0.5 * Math.max(0, 158 - Math.min(target, d)) ** 2;
        }
        cost += (collider.hasLineOfSight(...p, ...partner) ? 0 : 3500)
          + 0.12 * Math.max(0, span + 100 - d - distance(p, r)) ** 2
          + 0.04 * Math.max(0, 130 - d) ** 2;
      }
      if (frame && !parents && crowdClearance(frame, p, p) < V3_PLAYER_CLEARANCE) cost += 1e7;
      let best = Infinity, parent = -1, velocity: Point = [0, 0, 0];
      if (parents) for (let k = 0;k < parents.length;k++) {
        const prev = parents[k], length = distance(prev.pos, p);
        if (length > limit + 0.01) continue;
        const v: Point = [(p[0] - prev.pos[0]) / dt, (p[1] - prev.pos[1]) / dt, (p[2] - prev.pos[2]) / dt];
        const ax = prev.pos[0] - prevR[0], ay = prev.pos[1] - prevR[1], az = prev.pos[2] - prevR[2];
        const vx = p[0] - r[0] - ax, vy = p[1] - r[1] - ay, vz = p[2] - r[2] - az;
        const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy + az * vz) / (vx * vx + vy * vy + vz * vz || 1)));
        const approach = Math.hypot(ax + t * vx, ay + t * vy, az + t * vz);
        const edge = 0.00016 * tuning.paceWeight * (length / dt - routeSpeed) ** 2 + 0.00009 * (length / dt) ** 2 + 0.0012 * distance(v, prev.velocity) ** 2
          + (approach < V3_PLAYER_CLEARANCE ? 1e7 : 0)
          // Leave space to pan before the runner sweeps past the lens.
          + (v4 ? 160 * Math.max(0, 98 - approach) ** 2 + 5 * Math.max(0, 132 - approach) ** 2 : 0)
          + (confined ? 6 : 500) * Math.max(0, V3_PLAYER_CLEARANCE + 24 - approach) ** 2;
        let estimate = prev.cost + dt * (cost + edge);
        if (frame?.others.length && estimate < best) {
          const gap = crowdClearance(frame, prev.pos, p);
          estimate += dt * ((gap < V3_PLAYER_CLEARANCE ? 1e7 : 0) + 160 * Math.max(0, 98 - gap) ** 2);
        }
        if (estimate >= best || !flyable(prev.pos, p, length)) continue;
        const mid = mix(prev.pos,p,0.5);
        const midGap = clearance(mid, tuning.wallBuffer);
        const hidden = visible && !collider.hasLineOfSight(...mid,...mix(prevR,r,0.5));
        const total = estimate + dt * (surfaceCost(midGap,tuning) + (hidden ? 12000 : 0));
        if (total < best) { best = total; parent = k; velocity = v; }
      }
      if (!parents || parent >= 0) options.push({ pos: p, cost: parents ? best : dt * cost, parent, velocity });
    }
    // Retain diverse top frontier routes (keeps opposite bend shoulders while preventing O(N^2) blowup).
    options.sort((a, b) => a.cost - b.cost);
    const row: State[] = [];
    const MAX_FRONTIER = 16;
    for (let k = 0; k < options.length && row.length < MAX_FRONTIER; k++) {
      const opt = options[k];
      if (row.length < 5 || !row.some((kept) => distance(kept.pos, opt.pos) < 28)) {
        row.push(opt);
      }
    }
    if (!row.length) {
      if (parents) row.push({ ...parents[0], parent: 0, velocity: [0, 0, 0] });
      else row.push({ pos: candidates[0] ?? desired, cost: 0, parent: -1, velocity: [0, 0, 0] });
    }
    const stored = new Float32Array(row.length * 4);
    for (let k = 0;k < row.length;k++) {
      stored.set(row[k].pos, 4 * k);
      stored[4 * k + 3] = row[k].parent;
    }
    history.push(stored);
    parents = row;
  }
  let choice = 0;
  for (let i = count - 1;i >= 0;i--) {
    const row = history[i], k = 4 * choice;
    x[i] = row[k];
    y[i] = row[k + 1];
    z[i] = row[k + 2];
    choice = row[k + 3];
  }
}
