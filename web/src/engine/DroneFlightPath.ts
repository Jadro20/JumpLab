import { BspCollider, createClosestPointHit, createRayHit, TRI_BLOCK_LOS, TRI_COLLIDE } from './BspCollider';
import type { DronePose } from './DroneCamera';
import type { DroneRouteGuide } from './DroneRouteGuide';
import { crowdClearance, type RaceFrame } from './DroneRace';
import { planContinuousFlight } from './ContinuousDroneFlight';
import { DroneV3Tuning, V3_PLAYER_CLEARANCE } from './DroneV3';

type Point = [number, number, number];
interface Shot {
  pos: Point;
  cost: number;
  parent: number;
  cut: boolean;
}
const CLEARANCE = 24;
const MIN_FLIGHT_DIST = 100;
const MIN_COMFORT_DIST = 118;
const sightHit = createRayHit();
const clearanceHit = createClosestPointHit();
const rescue: Point = [0, 0, 0];

/** Resolve a newly occluded fractional-tick view using only this tick's camera and player. */
export function guardDroneSightline(collider: BspCollider, pose: DronePose, x: number, y: number, z: number): void {
  const dx = pose.x - x, dy = pose.y - y, dz = pose.z - z;
  const length = Math.hypot(dx, dy, dz);
  if (length < 0.001) return;
  const blocked = collider.raycast(x, y, z, dx / length, dy / length, dz / length, length, TRI_BLOCK_LOS, sightHit);
  if (!blocked && !collider.closestPoint(pose.x, pose.y, pose.z, CLEARANCE - 0.1, TRI_COLLIDE, clearanceHit)) return;
  const distance = blocked ? Math.max(sightHit.t * 0.5, sightHit.t - CLEARANCE - 2) : length;
  rescue[0] = x + dx * distance / length;
  rescue[1] = y + dy * distance / length;
  rescue[2] = z + dz * distance / length;
  collider.spherePushOut(rescue, CLEARANCE, 5);
  // A pillar or thin ledge can leave the shortened boom inside the player's body,
  // or push the camera back to the occluded side. Try a visible shoulder in open space.
  if (Math.hypot(rescue[0] - x, rescue[1] - y, rescue[2] - z) < 96 ||
    !collider.hasLineOfSight(...rescue, x, y, z)) {
    const azimuth = Math.atan2(dz, dx);
    let best = Infinity;
    for (const radius of [110, 88]) {
      for (const height of [20, 84, -64]) {
        for (let i = 0; i < 8; i++) {
          const angle = azimuth + i * Math.PI / 4;
          const cx = x + radius * Math.cos(angle), cy = y + height, cz = z + radius * Math.sin(angle);
          const delta = (cx - pose.x) ** 2 + (cy - pose.y) ** 2 + (cz - pose.z) ** 2;
          if (delta < best && !collider.closestPoint(cx, cy, cz, CLEARANCE, TRI_COLLIDE, clearanceHit) &&
            collider.hasLineOfSight(cx, cy, cz, x, y, z)) {
            rescue[0] = cx;
            rescue[1] = cy;
            rescue[2] = cz;
            best = delta;
          }
        }
      }
      if (best < Infinity) break;
    }
    // If geometry encloses the recorded torso, keep the wider shot while the runner emerges.
    if (best === Infinity && !collider.closestPoint(pose.x, pose.y, pose.z, CLEARANCE, TRI_COLLIDE, clearanceHit)) return;
  }
  pose.x = rescue[0];
  pose.y = rescue[1];
  pose.z = rescue[2];
}

/** Finalize the actual playback polyline after smoothing and projecting the planned shots. */
export function repairDroneFlight(
  collider: BspCollider, start: number, x: Float32Array, y: Float32Array, z: Float32Array,
  tx: Float32Array, ty: Float32Array, tz: Float32Array, time: Float32Array, cuts: Uint8Array,
  smoothEdges?: Uint8Array, v3?: DroneV3Tuning, guide?: DroneRouteGuide, v4 = false, race?: RaceFrame[],
): void {
  const n = x.length;
  const hit = createClosestPointHit();
  const point = (i: number): Point => [x[i], y[i], z[i]];
  const clear = (p: Point, radius: number) => !collider.closestPoint(...p, radius, TRI_COLLIDE, hit);
  const visible = (i: number, p: Point) => {
    const g = start + i;
    return (!v3 || Math.hypot(p[0] - tx[g], p[1] - ty[g], p[2] - tz[g]) >= V3_PLAYER_CLEARANCE) &&
      collider.hasLineOfSight(...p, tx[g], ty[g], tz[g]);
  };
  function canFly(i: number, a: Point, b: Point, extra = 0): boolean {
    const g = start + i;
    if (race && crowdClearance(race[g], a, b) < 96 + extra) return false;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    if (v3) {
      // Closest approach of two moving centers over the entire sample interval.
      const ax = a[0] - tx[g - 1], ay = a[1] - ty[g - 1], az = a[2] - tz[g - 1];
      const vx = dx - (tx[g] - tx[g - 1]), vy = dy - (ty[g] - ty[g - 1]), vz = dz - (tz[g] - tz[g - 1]);
      const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy + az * vz) / (vx * vx + vy * vy + vz * vz || 1)));
      if (Math.hypot(ax + t * vx, ay + t * vy, az + t * vz) < (v4 ? 96 : V3_PLAYER_CLEARANCE) + extra) return false;
    }
    const length = Math.hypot(dx, dy, dz);
    const steps = Math.max(1, Math.ceil(length / (v4 ? 10 : 24)));
    const halfStep = length / (2 * steps);
    // A midpoint sphere with this larger radius encloses its entire cylindrical slice.
    const radius = (v3 ? CLEARANCE + halfStep : Math.hypot(CLEARANCE, halfStep)) + extra;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      const cx = a[0] + t * dx, cy = a[1] + t * dy, cz = a[2] + t * dz;
      if (collider.closestPoint(cx, cy, cz, radius, TRI_COLLIDE, hit)) return false;
      if (!collider.hasLineOfSight(tx[g - 1] + t * (tx[g] - tx[g - 1]), ty[g - 1] + t * (ty[g] - ty[g - 1]),
        tz[g - 1] + t * (tz[g] - tz[g - 1]), cx, cy, cz)) return false;
    }
    return true;
  }

  if (v3) {
    planContinuousFlight(collider, start, x, y, z, tx, ty, tz, time, v3, guide, race, v4);
  } else {
    repairWindows();
  }

  function repairWindows() {
    // Include time on both sides of a bad shot so the camera can move before a corner.
    const windows: { lo: number; hi: number }[] = [];
    for (let i = 0; i < n; i++) {
      const p = point(i), g = start + i;
      const distance = Math.hypot(p[0] - tx[g], p[1] - ty[g], p[2] - tz[g]);
      if (distance >= MIN_FLIGHT_DIST && clear(p, CLEARANCE) && visible(i, p) && (!i || canFly(i, point(i - 1), p))) continue;
      let lo = Math.max(0, i - 1), hi = i;
      while (lo > 0 && time[g] - time[start + lo] < 0.32) lo--;
      while (hi + 1 < n && time[start + hi] - time[g] < 0.32) hi++;
      const last = windows[windows.length - 1];
      if (last && lo <= last.hi + 1) last.hi = Math.max(last.hi, hi);
      else windows.push({ lo, hi });
    }

    for (const { lo, hi } of windows) {
      const rows: Shot[][] = [];
      for (let i = lo; i <= hi; i++) {
        const g = start + i, preferred = point(i);
        const candidates: Point[] = [];
        if (clear(preferred, CLEARANCE) && visible(i, preferred)) candidates.push(preferred);
        // Keep the joins to the untouched flight fixed.
        const fixedJoin = (i === lo && lo > 0) || (i === hi && hi < n - 1);
        if (!fixedJoin || !candidates.length) {
          const az = Math.atan2(preferred[2] - tz[g], preferred[0] - tx[g]);
          const dist = Math.hypot(preferred[0] - tx[g], preferred[2] - tz[g]);
          // Bridge from the entry shot to the exit shot in world and player-relative space.
          const t = (time[g] - time[start + lo]) / Math.max(0.001, time[start + hi] - time[start + lo]);
          const playerOffset = (axis: Float32Array) => axis[g] - (axis[start + lo] * (1 - t) + axis[start + hi] * t);
          for (const follow of [0, 0.5, 1]) {
            const p: Point = [x[lo] * (1 - t) + x[hi] * t + follow * playerOffset(tx), y[lo] * (1 - t) + y[hi] * t + follow * playerOffset(ty),
            z[lo] * (1 - t) + z[hi] * t + follow * playerOffset(tz)];
            if (clear(p, CLEARANCE) && visible(i, p)) candidates.push(p);
          }
          // Sample behind, in front, and wide shoulders first — keeping a healthy minimal distance from the runner!
          const beforeCount = candidates.length;
          for (const radius of [Math.max(114, Math.min(320, dist)), 104, 92]) {
            for (let side = 0; side < 8; side++) {
              const angle = az + side * Math.PI / 4;
              const p: Point = [tx[g] + radius * Math.cos(angle),
              ty[g] + Math.max(-36, Math.min(radius * 0.65, preferred[1] - ty[g])), tz[g] + radius * Math.sin(angle)];
              if (clear(p, CLEARANCE) && visible(i, p)) candidates.push(p);
            }
          }
          // Only fall back to a tighter 68u ring if an ultra-narrow alcove rejected every wider candidate.
          if (candidates.length === beforeCount) {
            for (let side = 0; side < 8; side++) {
              const angle = az + side * Math.PI / 4;
              const p: Point = [tx[g] + 68 * Math.cos(angle),
              ty[g] + Math.max(-28, Math.min(44, preferred[1] - ty[g])), tz[g] + 68 * Math.sin(angle)];
              if (clear(p, CLEARANCE) && visible(i, p)) candidates.push(p);
            }
          }
        }
        // Last resort for a player inside geometry or a space narrower than the camera.
        if (!candidates.length) candidates.push(preferred);
        const previous = rows.at(-1);
        const row: Shot[] = [];
        for (const p of candidates) {
          const distance = Math.hypot(p[0] - tx[g], p[1] - ty[g], p[2] - tz[g]);
          const dt = i > 0 ? Math.max(0.008, time[g] - time[g - 1]) : 0.05;
          const deviation = Math.hypot(p[0] - preferred[0], p[1] - preferred[1], p[2] - preferred[2]);
          const unary = dt * (deviation ** 2 + 48 * Math.max(0, MIN_COMFORT_DIST - distance) ** 2);
          let cost = Infinity, parent = 0, cut = false;
          if (previous) {
            const rBx = p[0] - tx[g], rBz = p[2] - tz[g];
            const rBLen = Math.hypot(rBx, rBz);
            for (let k = 0; k < previous.length; k++) {
              const a = previous[k];
              const step = Math.hypot(p[0] - a.pos[0], p[1] - a.pos[1], p[2] - a.pos[2]);
              let flickPen = 0;
              const rAx = a.pos[0] - tx[g - 1], rAz = a.pos[2] - tz[g - 1];
              const rALen = Math.hypot(rAx, rAz);
              if (rALen > 1 && rBLen > 1) {
                const cosH = (rAx * rBx + rAz * rBz) / (rALen * rBLen);
                if (cosH < 0.25) {
                  flickPen = 18000 * (0.25 - cosH) ** 2;
                }
              }
              const next = a.cost + 0.16 * step ** 2 / dt + flickPen;
              if (next < cost && canFly(i, a.pos, p)) {
                cost = next;
                parent = k;
              }
            }
            if (!Number.isFinite(cost)) {
              parent = previous.reduce((best, s, k) => s.cost < previous[best].cost ? k : best, 0);
              cost = previous[parent].cost + 1e9;
              cut = true;
            }
          } else cost = 0;
          row.push({ pos: p, cost: cost + unary, parent, cut });
        }
        rows.push(row);
      }
      const last = rows[rows.length - 1];
      let chosen = last.reduce((best, s, k) => s.cost < last[best].cost ? k : best, 0);
      for (let i = hi; i >= lo; i--) {
        const shot = rows[i - lo][chosen];
        [x[i], y[i], z[i]] = shot.pos;
        if (shot.cut) cuts[start + i] = 1;
        chosen = shot.parent;
      }
      // Relax repaired corners toward constant velocity. Recheck both edges after each move.
      for (let pass = 0; pass < 8; pass++) {
        for (let i = lo + 1; i < hi; i++) {
          if (cuts[start + i] || cuts[start + i + 1]) continue;
          const g = start + i;
          const t = (time[g] - time[g - 1]) / Math.max(0.001, time[g + 1] - time[g - 1]);
          const midpoint = (v: Float32Array) => v[i - 1] * (1 - t) + v[i + 1] * t;
          const p: Point = [midpoint(x), midpoint(y), midpoint(z)];
          if (Math.hypot(p[0] - tx[g], p[1] - ty[g], p[2] - tz[g]) < MIN_FLIGHT_DIST) continue;
          if (clear(p, CLEARANCE) && visible(i, p) && canFly(i, point(i - 1), p) && canFly(i + 1, p, point(i + 1))) {
            [x[i], y[i], z[i]] = p;
          }
        }
      }
    }

  }

  if (!smoothEdges) return;
  // A collision projection can arrest the boom for one snapshot and release it
  // on the next. Redistribute that movement across replay time before interpolation.
  const originalX = x.slice(), originalY = y.slice(), originalZ = z.slice();
  const anchor = v4 ? 0.08 : 0.15;
  for (let pass = 0; pass < (v4 ? 12 : 6); pass++) {
    for (let j = 1; j < n - 1; j++) {
      // Alternate directions to avoid biasing a long series of bends towards the entry.
      const i = v4 && pass % 2 ? n - 1 - j : j;
      const g = start + i;
      if (cuts[g] || cuts[g + 1]) continue;
      const t = (time[g] - time[g - 1]) / (time[g + 1] - time[g - 1]);
      const relaxed = (v: Float32Array, original: Float32Array) =>
        (1 - anchor) * ((1 - t) * v[i - 1] + t * v[i + 1]) + anchor * original[i];
      const p: Point = [relaxed(x, originalX), relaxed(y, originalY), relaxed(z, originalZ)];
      if (Math.hypot(p[0] - tx[g], p[1] - ty[g], p[2] - tz[g]) < MIN_FLIGHT_DIST) continue;
      if (clear(p, CLEARANCE) && visible(i, p) && canFly(i, point(i - 1), p) && canFly(i + 1, p, point(i + 1))) {
        [x[i], y[i], z[i]] = p;
      }
    }
  }

  for (let i = 1; i < n; i++) {
    const g = start + i;
    if (cuts[g]) continue;
    const a = i - 1;
    const before = a > 0 && !cuts[g - 1] ? a - 1 : a;
    const after = i + 1 < n && !cuts[g + 1] ? i + 1 : i;
    const dt = time[g] - time[g - 1];
    if (dt <= 0) continue;
    // The difference between the Hermite curve and its chord is itself a Bezier
    // curve. Its four controls are zero, these two offsets, and zero.
    function offset(v: Float32Array, atStart: boolean) {
      const lo = atStart ? before : a, hi = atStart ? i : after;
      const tangent = (v[hi] - v[lo]) * dt / (time[start + hi] - time[start + lo]);
      return (tangent - (v[i] - v[a])) / 3;
    }
    const bound = Math.max(Math.hypot(offset(x, true), offset(y, true), offset(z, true)),
      Math.hypot(offset(x, false), offset(y, false), offset(z, false))) + 0.02;
    if (clear(point(a), CLEARANCE + bound) && clear(point(i), CLEARANCE + bound) &&
        canFly(i, point(a), point(i), bound)) smoothEdges[g] = 1;
  }
}
