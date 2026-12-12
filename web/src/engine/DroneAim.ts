import type { BspCollider } from './BspCollider';
import type { DronePose, DroneTrackData, DroneTrackInput } from './DroneCamera';
import { bodyFrustumSlope, frameDronePlayer } from './DroneFraming';
import type { RacePlan } from './DroneRace';

const aspect = 16 / 9;
const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));

/** Plan the lens in replay time after the camera's speed has been adjusted.
 * The runners don't advance or rewind with the camera's arc-length clock. */
export function solveV4Aim(plan: DroneTrackData, input: DroneTrackInput, collider: BspCollider | null,
  race: RacePlan | undefined, sample: (t: number) => DronePose) {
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
  for (let i = 0; i < n; i++) {
    const p = race?.frames[i].partner;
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
    if (i && segId[i - 1] === segId[i]) yaw[i] = yaw[i - 1] + wrap(yaw[i] - yaw[i - 1]);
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
  for (let pass = 0; pass < 18; pass++) {
    for (let k = 0; k < n; k++) {
      const i = pass % 2 ? n - 1 - k : k;
      const smooth = i > 0 && i + 1 < n && segId[i - 1] === segId[i + 1];
      const t = smooth ? (ticks[i] - ticks[i - 1]) / (ticks[i + 1] - ticks[i - 1]) : 0;
      pose.x = x[i]; pose.y = y[i]; pose.z = z[i]; pose.roll = roll[i]; pose.fov = fov[i];
      pose.yaw = smooth ? yaw[i - 1] + t * (yaw[i + 1] - yaw[i - 1]) : yaw[i];
      pose.pitch = smooth ? pitch[i - 1] + t * (pitch[i + 1] - pitch[i - 1]) : pitch[i];
      if (partner[i] >= 0) {
        const limit = 0.75 * 0.93 * Math.tan(fov[i] * Math.PI / 360);
        for (let j = 0; j < 8 && Math.max(slope(i, false), slope(i, true)) > limit; j++) {
          pose.yaw = (pose.yaw + yaw[i]) * 0.5;
          pose.pitch = (pose.pitch + pitch[i]) * 0.5;
        }
      } else {
        frameDronePlayer(pose, input.originX[i], input.originZ[i], -input.originY[i],
          input.originZ[i] + (input.viewOffsetZ[i] || 64) + 8, aspect);
      }
      yaw[i] = pose.yaw;
      pitch[i] = pose.pitch;
      fov[i] = pose.fov;
    }
  }
  return { x, y, z };
}
