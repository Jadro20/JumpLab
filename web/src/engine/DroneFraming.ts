import type { DronePose } from './DroneCamera';
import type { SampledPlayerState } from './RunTrack';

const RAD = Math.PI / 180;
const BODY_HALF_WIDTH = 16;
const FRAME_FILL = 0.90;

/** Vertical half-FOV tangent needed to contain all eight corners in the rendered YXZ camera. */
export function bodyFrustumSlope(
  dx: number, dy: number, dz: number, halfHeight: number,
  yaw: number, pitch: number, roll: number, aspect: number,
): number {
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const sr = Math.sin(roll), cr = Math.cos(roll);
  let slope = 0;
  for (const signX of SIGNS) {
    for (const signZ of SIGNS) {
      const x = dx + signX * BODY_HALF_WIDTH, z = dz + signZ * BODY_HALF_WIDTH;
      const right = cy * x - sy * z;
      const horizontalDepth = -sy * x - cy * z;
      for (const signY of SIGNS) {
        const y = dy + signY * halfHeight;
        const depth = cp * horizontalDepth + sp * y;
        if (depth <= 4) return Infinity; // world camera near plane
        const up = cp * y - sp * horizontalDepth;
        slope = Math.max(slope, Math.abs(cr * right + sr * up) / (aspect * depth),
          Math.abs(cr * up - sr * right) / depth);
      }
    }
  }
  return slope;
}
const SIGNS = [-1, 1];

/** Cover a fractional-tick or viewport-aspect discrepancy without pulling the lens
 * off the leader. A diverging runner beyond the lens limit leaves the shot. */
export function widenForPartner(pose: DronePose, other: SampledPlayerState, aspect: number): void {
  const half = ((other.viewOffsetZ || 64) + 8) / 2;
  const slope = bodyFrustumSlope(other.originX - pose.x, other.originZ + half - pose.y, -other.originY - pose.z,
    half, pose.yaw, pose.pitch, pose.roll, aspect);
  const needed = 2 * Math.atan(slope / (0.75 * 0.98)) / RAD;
  if (needed <= 116) pose.fov = Math.max(pose.fov, needed);
}

/** Keep the planned lead and banking until the player's footprint reaches the frame margin. */
export function frameDronePlayer(
  pose: DronePose, x: number, foot: number, z: number, head: number, aspect: number,
): void {
  const dx = x - pose.x, dz = z - pose.z;
  const halfHeight = (head - foot) / 2;
  const dy = foot + halfHeight - pose.y;
  const limit = FRAME_FILL * 0.75 * Math.tan(pose.fov * RAD / 2);
  if (bodyFrustumSlope(dx, dy, dz, halfHeight, pose.yaw, pose.pitch, pose.roll, aspect) <= limit) return;

  const horizontal = Math.hypot(dx, dz);
  const delta = horizontal < 0.001 ? 0 : Math.atan2(-dx, -dz) - pose.yaw;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  let yawStep = turn;
  let tilt = Math.atan2(dy, horizontal) - pose.pitch;
  // In overhead shots the azimuth can reverse in a single tick as the player passes under
  // the lens. Pitch toward the player in the existing heading whenever that fits the box.
  if (horizontal < Math.abs(dy)) {
    const depth = -Math.sin(pose.yaw) * dx - Math.cos(pose.yaw) * dz;
    const pitched = Math.atan2(dy, Math.max(0, depth));
    if (bodyFrustumSlope(dx, dy, dz, halfHeight, pose.yaw, pitched, pose.roll, aspect) <= limit) {
      yawStep = 0;
      tilt = pitched - pose.pitch;
    }
  }
  const centered = bodyFrustumSlope(dx, dy, dz, halfHeight, pose.yaw + yawStep, pose.pitch + tilt, pose.roll, aspect);
  let high = 1;
  if (centered <= limit) {
    let low = 0;
    for (let i = 0; i < 9; i++) {
      const mid = (low + high) / 2;
      if (bodyFrustumSlope(dx, dy, dz, halfHeight, pose.yaw + mid * yawStep,
        pose.pitch + mid * tilt, pose.roll, aspect) <= limit) high = mid;
      else low = mid;
    }
  } else {
    // A close shot may need extra lens width even with the runner centered.
    pose.fov = Math.max(pose.fov, Math.min(120, 2 * Math.atan(centered / (0.75 * FRAME_FILL)) / RAD));
  }
  pose.yaw += high * yawStep;
  pose.pitch += high * tilt;
}
