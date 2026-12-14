import type { BspCollider } from './BspCollider';
import type { DronePose, DroneTrackData, DroneTrackInput } from './DroneCamera';
import { bodyFrustumSlope, frameDronePlayer } from './DroneFraming';
import type { RacePlan } from './DroneRace';
import type { DroneMotion } from './DroneMotion';

const aspect = 16 / 9;
const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));

/** Plan the lens in replay time after the camera's speed has been adjusted.
 * The runners don't advance or rewind with the camera's arc-length clock. */
export function solveV4Aim(plan: DroneTrackData, input: DroneTrackInput, collider: BspCollider | null,
  race: RacePlan | undefined, sample: (t: number) => DronePose, motion: DroneMotion = 'steady', matched?: Uint8Array) {
  const { tickCount: n, ticks, segId, yaw, pitch, roll, fov } = plan;
  const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  const partner = new Int16Array(n).fill(-1);
  const pose = sample(ticks[0]);
  for (let i = 0; i < n; i++) {
    sample(ticks[i]);
    x[i] = pose.x; y[i] = pose.y; z[i] = pose.z;
  }
  if (race) {
    plan.focus = race.focus;
    plan.partner = partner;
  }
  const slope = (i: number, other: boolean) => {
    const p = other && race?.frames[i].partner;
    const half = p ? 45 : ((input.viewOffsetZ[i] || 64) + 8) / 2;
    return bodyFrustumSlope((p ? p[0] : input.originX[i]) - x[i],
      (p ? p[1] : input.originZ[i] + half) - y[i], (p ? p[2] : -input.originY[i]) - z[i],
      half, pose.yaw, pose.pitch, roll[i], aspect);
  };
  // Keep the original single-subject bearing when a rival only fits for a
  // couple of snapshots. A flash of two-person framing can spin the horizon,
  // especially as the runners pass directly under the camera.
  const soloYaw = race && yaw.slice(), soloPitch = race && pitch.slice(), soloFov = race && fov.slice();
  for (let i = 0; i < n; i++) {
    const p = race?.frames[i].partner;
    // Reserve room before a close pass. Waiting for the body to reach the
    // frame edge forces an abrupt pitch correction at playback time.
    const distance = Math.hypot(input.originX[i] - x[i], input.originZ[i] + 38 - y[i], -input.originY[i] - z[i]);
    fov[i] = Math.max(fov[i], Math.min(116, 116 - (distance - 94) * 0.46));
    if (p && (!collider || collider.hasLineOfSight(x[i], y[i], z[i], ...p))) {
      // Bisect the two viewing directions, so a nearer runner doesn't get crowded out.
      const ax = input.originX[i] - x[i], ay = input.originZ[i] + 37 - y[i], az = -input.originY[i] - z[i];
      const bx = p[0] - x[i], by = p[1] - y[i], bz = p[2] - z[i];
      const scale = Math.hypot(ax, ay, az) / Math.max(1, Math.hypot(bx, by, bz));
      const dx = ax + scale * bx, dz = az + scale * bz;
      pose.yaw = Math.atan2(-dx, -dz);
      pose.pitch = Math.atan2(ay + scale * by, Math.hypot(dx, dz));
      const needed = 360 / Math.PI * Math.atan(Math.max(slope(i, false), slope(i, true)) / (0.75 * 0.88));
      if (needed <= Math.max(112, fov[i])) {
        partner[i] = race!.frames[i].partnerSlot;
        yaw[i] = pose.yaw;
        pitch[i] = pose.pitch;
        fov[i] = Math.max(needed, fov[i]);
      }
    }
  }
  if (race && soloYaw && soloPitch && soloFov) {
    for (let start = 0, end = 0; start < n; start = end) {
      end = start + 1;
      if (partner[start] < 0) continue;
      const a = race.focus[start], b = partner[start];
      while (end < n && segId[end] === segId[start] &&
        ((race.focus[end] === a && partner[end] === b) || (race.focus[end] === b && partner[end] === a))) end++;
      if (ticks[end - 1] - ticks[start] >= 0.18 * input.tickRate) continue;
      for (let i = start; i < end; i++) {
        partner[i] = -1;
        yaw[i] = soloYaw[i]; pitch[i] = soloPitch[i]; fov[i] = soloFov[i];
      }
    }
  }
  // Carry the incoming composition into the next room even if the second
  // runner arrives later. Limit the bias so the leader stays in both views.
  if (matched && soloYaw && soloPitch) for (let b = 1; b < n; b++) {
    if (!matched[b]) continue;
    const a = b - 1;
    const pan = wrap(yaw[a] - soloYaw[a]), tilt = pitch[a] - soloPitch[a];
    for (let f = 1; f >= 0; f -= 0.25) {
      pose.yaw = soloYaw[a] + f * Math.max(-0.34, Math.min(0.34, pan));
      pose.pitch = soloPitch[a] + f * Math.max(-0.14, Math.min(0.14, tilt));
      if (f && (slope(a, false) > 0.65 * Math.tan(fov[a] * Math.PI / 360) ||
                slope(b, false) > 0.65 * Math.tan(fov[b] * Math.PI / 360))) continue;
      for (const i of [a, b]) {
        yaw[i] += wrap(pose.yaw - yaw[i]);
        pitch[i] = pose.pitch;
        if (partner[i] >= 0 && slope(i, true) > 0.7 * Math.tan(116 * Math.PI / 360)) partner[i] = -1;
      }
      break;
    }
  }
  for (let i = 1; i < n; i++) {
    if (matched?.[i] || segId[i - 1] === segId[i]) yaw[i] = yaw[i - 1] + wrap(yaw[i] - yaw[i - 1]);
  }

  // Anticipate a wider shot, then let it narrow gradually instead of pulsing the lens.
  for (const dir of [1, -1]) {
    for (let i = dir > 0 ? 1 : n - 2; i >= 0 && i < n; i += dir) {
      const j = i - dir;
      if (segId[i] === segId[j]) fov[i] = Math.max(fov[i], fov[j] - 34 * Math.abs(ticks[i] - ticks[j]) / input.tickRate);
    }
  }
  // Alternate forward and backward smoothing, projecting each edit back inside the
  // framing limits. Interpolate towards a known feasible pair angle if necessary.
  const passes = motion === 'responsive' ? 12 : motion === 'glide' ? 32 : 20;
  for (let pass = 0; pass < passes; pass++) {
    for (let k = 0; k < n; k++) {
      const i = pass % 2 ? n - 1 - k : k;
      const smooth = i > 0 && i + 1 < n && segId[i - 1] === segId[i + 1];
      const t = smooth ? (ticks[i] - ticks[i - 1]) / (ticks[i + 1] - ticks[i - 1]) : 0;
      pose.x = x[i]; pose.y = y[i]; pose.z = z[i]; pose.roll = roll[i]; pose.fov = fov[i];
      pose.yaw = smooth ? yaw[i - 1] + t * wrap(yaw[i + 1] - yaw[i - 1]) : yaw[i];
      pose.pitch = smooth ? pitch[i - 1] + t * (pitch[i + 1] - pitch[i - 1]) : pitch[i];
      if (partner[i] >= 0) {
        const limit = 0.75 * 0.93 * Math.tan(fov[i] * Math.PI / 360);
        for (let j = 0; j < 8 && Math.max(slope(i, false), slope(i, true)) > limit; j++) {
          pose.yaw += wrap(yaw[i] - pose.yaw) * 0.5;
          pose.pitch = (pose.pitch + pitch[i]) * 0.5;
        }
      } else {
        frameDronePlayer(pose, input.originX[i], input.originZ[i], -input.originY[i],
          input.originZ[i] + (input.viewOffsetZ[i] || 64) + 8, aspect);
      }
      yaw[i] += wrap(pose.yaw - yaw[i]);
      pitch[i] = pose.pitch;
      fov[i] = pose.fov;
    }
  }
  // Smooth in replay seconds. Near vertical views make
  // azimuth ill-conditioned, so draw on a longer stretch of the same shot.
  const heading = yaw.slice(), tilt = pitch.slice();
  const radius = motion === 'glide' ? 0.64 : motion === 'responsive' ? 0.32 : 0.48;
  for (let i = 0; i < n; i++) {
    if (matched?.[i] || matched?.[i + 1]) continue;
    const span = input.tickRate * radius * (1 + Math.max(0, Math.abs(tilt[i]) - 0.7));
    let sum = 0, pan = 0, elevation = 0;
    let first = i;
    while (first && segId[first - 1] === segId[i] && ticks[i] - ticks[first - 1] < span) first--;
    for (let j = first; j < n && segId[j] === segId[i] && ticks[j] - ticks[i] < span; j++) {
      const u = (ticks[j] - ticks[i]) / span;
      const start = j > 0 && segId[j - 1] === segId[i] ? j - 1 : j;
      const end = j + 1 < n && segId[j + 1] === segId[i] ? j + 1 : j;
      const w = (1 - u * u) ** 3 * Math.max(1, ticks[end] - ticks[start]);
      pan += w * heading[j]; elevation += w * tilt[j]; sum += w;
    }
    for (let f = 1; f >= 0.0625; f *= 0.5) {
      pose.yaw = heading[i] + f * (pan / sum - heading[i]);
      pose.pitch = tilt[i] + f * (elevation / sum - tilt[i]);
      const limit = 0.75 * Math.tan(Math.min(116, fov[i] + 8) * Math.PI / 360);
      if (slope(i, false) > 0.87 * limit || (partner[i] >= 0 && slope(i, true) > 0.92 * limit)) continue;
      yaw[i] = pose.yaw; pitch[i] = pose.pitch;
      break;
    }
  }
  // The runtime follows the closest knot's subjects, but the lens is interpolated.
  // Budget enough width on *both* sides of an entry/exit instead of suddenly
  // widening when the second runner first appears half way between two knots.
  function fitLens() {
    const width = fov.slice();
    // Include the knots themselves. Between-knot samples can miss a framing
    // constraint that only peaks for one tick, especially at a change of focus.
    for (let i = 0; i < n; i++) {
      pose.yaw = yaw[i]; pose.pitch = pitch[i];
      const needed = Math.max(slope(i, false) / 0.90, partner[i] < 0 ? 0 : slope(i, true) / 0.91);
      width[i] = Math.max(width[i], Math.min(116, 360 / Math.PI * Math.atan(needed / 0.75)));
    }
    for (let i = 1; i < n; i++) {
      if (matched?.[i] || segId[i] === segId[i - 1]) yaw[i] = yaw[i - 1] + wrap(yaw[i] - yaw[i - 1]);
    }
    for (let i = 1; i < n; i++) {
      if (segId[i] !== segId[i - 1]) continue;
      const a = i - 1;
      for (let sub = 1; sub < 6; sub++) {
        const t = sub / 6;
        sample(ticks[a] + (ticks[i] - ticks[a]) * t);
        const k = t < 0.5 ? a : i;
        const fit = (px: number, py: number, pz: number, half: number, margin: number) => {
          const slope = bodyFrustumSlope(px - pose.x, py - pose.y, pz - pose.z,
            half, pose.yaw, pose.pitch, pose.roll, aspect);
          const needed = Math.min(116, 360 / Math.PI * Math.atan(slope / (0.75 * margin)));
          width[a] = Math.max(width[a], needed);
          width[i] = Math.max(width[i], needed);
        };
        if (!race || race.focus[a] === race.focus[i]) {
          const lerp = (v: Float32Array) => v[a] + t * (v[i] - v[a]);
          const half = ((lerp(input.viewOffsetZ) || 64) + 8) / 2;
          fit(lerp(input.originX), lerp(input.originZ) + half, -lerp(input.originY), half, 0.90);
        }
        if (!race) continue;
        for (const runner of race.frames[i].others) {
          // Both subject lists must fit at the exact handoff between knots.
          const lead = runner.slot === race.focus[k] || (sub === 3 && runner.slot === race.focus[a]);
          if (!lead && runner.slot !== partner[k] && !(sub === 3 && runner.slot === partner[a])) continue;
          const { from, to } = runner;
          fit(from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1]),
            from[2] + t * (to[2] - from[2]), 45, lead ? 0.86 : 0.91);
        }
      }
    }
    // A bounded attack and release in seconds, independent of demo sample density.
    const slew = motion === 'glide' ? 14 : motion === 'responsive' ? 34 : 21;
    for (const dir of [1, -1]) {
      for (let i = dir > 0 ? 1 : n - 2; i >= 0 && i < n; i += dir) {
        const j = i - dir;
        if (matched?.[Math.max(i, j)]) width[i] = Math.max(width[i], width[j]);
        else if (segId[i] === segId[j]) width[i] = Math.max(width[i], width[j] - slew * Math.abs(ticks[i] - ticks[j]) / input.tickRate);
      }
    }
    fov.set(width);
  }
  fitLens();
  // With the final lens width known we can start a pan earlier. Keep a little
  // margin for the fractional-tick viewport check. No state carries over a cut.
  const panPasses = motion === 'glide' ? 16 : motion === 'responsive' ? 4 : 10;
  for (let pass = 0; pass < panPasses; pass++) {
    for (let j = 1; j + 1 < n; j++) {
      const i = pass % 2 ? n - 1 - j : j;
      if (segId[i - 1] !== segId[i + 1]) continue;
      const t = (ticks[i] - ticks[i - 1]) / (ticks[i + 1] - ticks[i - 1]);
      const dy = yaw[i - 1] + t * (yaw[i + 1] - yaw[i - 1]) - yaw[i];
      const dp = pitch[i - 1] + t * (pitch[i + 1] - pitch[i - 1]) - pitch[i];
      const limit = 0.75 * Math.tan(fov[i] * Math.PI / 360);
      for (let f = 1; f >= 0.0625; f *= 0.5) {
        pose.yaw = yaw[i] + f * dy;
        pose.pitch = pitch[i] + f * dp;
        if (slope(i, false) > 0.87 * limit || (partner[i] >= 0 && slope(i, true) > 0.92 * limit)) continue;
        yaw[i] = pose.yaw;
        pitch[i] = pose.pitch;
        break;
      }
    }
  }
  // The eased angle can expose a rival sooner at the start of a paired shot.
  if (race) fitLens();
  // Match angular velocity as well as bearing. Refit the entire pan on both
  // sides in replay time, without shortening the last interval before the cut.
  if (matched?.some(Boolean)) {
    for (let i = 1; i < n; i++) {
      if (matched[i] || segId[i - 1] === segId[i]) yaw[i] = yaw[i - 1] + wrap(yaw[i] - yaw[i - 1]);
    }
    const radius = input.tickRate * 0.32;
    for (let b = 1; b < n; b++) {
      if (!matched[b]) continue;
      const cut = plan.cutTimes?.[b] ?? (ticks[b - 1] + ticks[b]) / 2;
      for (let pass = 0; pass < 16; pass++) {
        for (const dir of [-1, 1]) {
          for (let i = dir < 0 ? b - 1 : b; i > 0 && i < n - 1 && Math.abs(ticks[i] - cut) < radius; i += dir) {
            if (segId[i] !== segId[i - 1] && !matched[i] || segId[i] !== segId[i + 1] && !matched[i + 1]) break;
            const t = (ticks[i] - ticks[i - 1]) / (ticks[i + 1] - ticks[i - 1]);
            const dy = yaw[i - 1] + t * (yaw[i + 1] - yaw[i - 1]) - yaw[i];
            const dp = pitch[i - 1] + t * (pitch[i + 1] - pitch[i - 1]) - pitch[i];
            const limit = 0.75 * Math.tan(fov[i] * Math.PI / 360);
            for (let f = 1; f >= 0.0625; f *= 0.5) {
              pose.yaw = yaw[i] + f * dy;
              pose.pitch = pitch[i] + f * dp;
              if (slope(i, false) <= 0.88 * limit && (partner[i] < 0 || slope(i, true) <= 0.93 * limit)) {
                yaw[i] = pose.yaw; pitch[i] = pose.pitch;
                break;
              }
            }
          }
        }
      }
    }
  }
  return { x, y, z };
}

/** Monotone cubic interpolation, with one derivative per knot in replay time.
 * The slope vanishes at reversals and never looks across an actual cut. */
export function v4Angle(v: Float32Array, ticks: Int32Array, before: number, a: number,
  b: number, after: number, t: number): number {
  const span = ticks[b] - ticks[a];
  const delta = v[b] - v[a];
  const leftSpan = ticks[a] - ticks[before];
  const rightSpan = ticks[after] - ticks[b];
  const left = a === before || leftSpan <= 0 ? delta : (v[a] - v[before]) * span / leftSpan;
  const right = b === after || rightSpan <= 0 ? delta : (v[after] - v[b]) * span / rightSpan;
  const da = left * delta > 0 ? 2 * left * delta / (left + delta) : 0;
  const db = right * delta > 0 ? 2 * right * delta / (right + delta) : 0;
  return v[a] + t * (delta + (1 - t) * ((da - delta) * (1 - t) + (delta - db) * t));
}
