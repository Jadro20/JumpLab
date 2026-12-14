import { createClosestPointHit, TRI_COLLIDE, type BspCollider } from './BspCollider';
import type { DroneTrackData, DroneTrackInput } from './DroneCamera';
import { crowdClearance, type RacePlan } from './DroneRace';
import { movingTeleport } from './DroneMotion';

type Point = [number, number, number];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix = (a: Point, b: Point, u: number): Point =>
  [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), a[2] + u * (b[2] - a[2])];

/** Match the shot across a moving runner's room teleport. Search in runner-relative
 * coordinates, then check each approach in its own room. Never connect the rooms. */
export function matchRoomShots(plan: DroneTrackData, input: DroneTrackInput, collider: BspCollider,
  race?: RacePlan): Uint8Array {
  const { ticks, segId, x, y, z, yaw, pitch, roll, smoothEdges } = plan;
  const rate = input.tickRate, n = ticks.length;
  const matched = new Uint8Array(n);
  const hit = createClosestPointHit();
  const camera = (i: number): Point => [x[i], y[i], z[i]];
  const body = (i: number): Point => [input.originX[i], input.originZ[i] + ((input.viewOffsetZ[i] || 64) + 8) / 2, -input.originY[i]];
  const offset = (i: number) => subtract(camera(i), body(i));
  const gap = (p: Point) => collider.closestPoint(...p, 120, TRI_COLLIDE, hit) ? hit.dist : 120;
  const direction = (i: number): Point => [input.velX[i], input.velZ[i], -input.velY[i]];

  let previousEnd = -Infinity;
  // Return a tapered edit in order of increasing distance from the cut.
  function approach(end: number, dir: number, goal: Point, seconds: number): Point[] | undefined {
    const delta = subtract(goal, offset(end));
    if (segId[end + dir] !== segId[end]) return;
    const velocity = direction(end);
    const dt = (ticks[end + dir] - ticks[end]) / rate;
    const original = subtract(camera(end + dir), camera(end));
    const path: Point[] = [];
    for (let i = end; i >= 0 && i < n && segId[i] === segId[end]; i += dir) {
      if (dir < 0 && ticks[i] <= previousEnd) return;
      if (race && race.focus[i] !== race.focus[end]) return;
      const t = Math.min(1, Math.abs(ticks[i] - ticks[end]) / (seconds * rate));
      const w = (1 - t) ** 2 * (1 + 2 * t);
      // Enter and leave the seam at the local running speed. Fade the
      // derivative correction sooner than the position correction.
      const elapsed = (ticks[i] - ticks[end]) / rate;
      const drift = elapsed * Math.exp(-Math.abs(elapsed) / 0.16);
      const move = (axis: number) => w * (delta[axis] + drift * (velocity[axis] - original[axis] / dt));
      const p: Point = [x[i] + move(0), y[i] + move(1), z[i] + move(2)];
      if (gap(p) < 38 || distance(p, body(i)) < 110 || !collider.hasLineOfSight(...p, ...body(i))) return;
      path.push(p);
      if (t === 1) break;
    }
    if (path.length < 3 || Math.abs(ticks[end] - ticks[end + dir * (path.length - 1)]) < seconds * rate) return;
    for (let k = 1; k < path.length; k++) {
      const i = end + dir * k, j = i - dir;
      const a = path[k - 1], b = path[k], length = distance(a, b);
      if (length * rate > 3600 * Math.abs(ticks[i] - ticks[j])) return;
      // The Hermite curve differs from the chord by a cubic Bezier with
      // endpoint controls zero and inner controls (tangent - chord) / 3.
      const bend = (l: number, r: number) => {
        const s = (ticks[i] - ticks[j]) / (ticks[end + dir * r] - ticks[end + dir * l]);
        return distance(subtract(b, a), subtract(path[r], path[l]).map(v => s * v) as Point) / 3;
      };
      const extra = k === path.length - 1 ? 0 : Math.max(bend(Math.max(0, k - 2), k), bend(k - 1, k + 1));
      if (race && crowdClearance(race.frames[Math.max(i, j)], dir > 0 ? a : b, dir > 0 ? b : a) < 96 + extra) return;
      const l = body(j), r = body(i);
      const steps = Math.max(1, Math.ceil((length + distance(l, r)) / 20));
      const margin = extra + (length + distance(l, r)) / (2 * steps) + 0.02;
      for (let h = 0; h < steps; h++) {
        const u = (h + 0.5) / steps, p = mix(a, b, u), target = mix(l, r, u);
        if (gap(p) < 32 + margin || distance(p, target) < 100 + margin ||
            !collider.hasLineOfSight(...p, ...target)) return;
      }
    }
    return path;
  }

  for (let b = 1; b < n; b++) {
    const a = b - 1;
    const isMoving = race?.movingCuts ? !!race.movingCuts[b] : movingTeleport(input, a, b);
    if (segId[a] === segId[b] || race?.focus[a] !== race?.focus[b] || !isMoving) continue;
    const cut = plan.cutTimes?.[b] ?? (ticks[a] + ticks[b]) / 2;
    const left = offset(a), right = offset(b);
    const options: { goal: Point; cost: number }[] = [];
    function offer(goal: Point) {
      const p = subtract(camera(a), subtract(left, goal)), q = subtract(camera(b), subtract(right, goal));
      const wall = Math.min(gap(p), gap(q));
      if (wall < 42) return;
      const preTravel = Math.hypot(...direction(a)) * (cut - ticks[a]) / rate;
      const postTravel = Math.hypot(...direction(b)) * (ticks[b] - cut) / rate;
      if (gap(p) < 32 + preTravel || gap(q) < 32 + postTravel) return;
      const partner = race?.frames[a].partner;
      const cost = distance(left, goal) ** 2 + distance(right, goal) ** 2 + 8 * (120 - wall) ** 2
        + (partner ? 15 * Math.max(0, 245 - distance(p, partner)) ** 2 : 0);
      options.push({ goal, cost });
    }
    for (const t of [0, 0.25, 0.5, 0.75, 1]) offer(mix(left, right, t));
    for (const d of [160, 220, 280, 340, 420]) for (let k = 0; k < 24; k++) {
      const angle = k * Math.PI / 12;
      for (const h of [0, 48, -48]) offer([d * Math.cos(angle), h, d * Math.sin(angle)]);
    }
    options.sort((l, r) => l.cost - r.cost);
    for (const { goal } of options.slice(0, 48)) {
      let joined = false;
      for (const duration of [0.85, 0.65, 0.45]) {
        if (ticks[a] - duration * rate <= previousEnd) continue;
        const pre = approach(a, -1, goal, duration);
        if (!pre) continue;
        const post = approach(b, 1, goal, duration);
        if (!post) continue;
        for (const [end, dir, path] of [[a, -1, pre], [b, 1, post]] as const) {
          for (let k = 0; k < path.length - 1; k++) {
            const i = end + dir * k;
            [x[i], y[i], z[i]] = path[k];
            const [dx, dy, dz] = offset(i);
            const w = 1 - Math.abs(ticks[i] - ticks[end]) / (duration * rate);
            const angle = Math.atan2(dx, dz) - yaw[i];
            yaw[i] += w * Math.atan2(Math.sin(angle), Math.cos(angle));
            pitch[i] += w * (Math.atan2(-dy, Math.hypot(dx, dz)) - pitch[i]);
            roll[i] *= 1 - w;
          }
          // The two edges at the outer join use the checked chords. The
          // incoming tangent there would otherwise depend on an edited knot.
          const outer = end + dir * (path.length - 1);
          if (smoothEdges) smoothEdges.fill(0, outer, outer + 2);
          (plan.roomVelocity ??= {})[end] = [input.velX[end] / rate, input.velZ[end] / rate, -input.velY[end] / rate];
        }
        previousEnd = ticks[b + post.length - 1];
        matched[b] = 1;
        joined = true;
        break;
      }
      if (joined) break;
    }
  }
  return matched;
}
