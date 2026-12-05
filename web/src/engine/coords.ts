import * as THREE from 'three';

const DEG2RAD = Math.PI / 180;

/**
 * Converts Source Engine right-handed Z-up coordinates (x, y, z)
 * into Three.js right-handed Y-up coordinates (x, z, -y).
 * Determinant = +1, preserving triangle winding & handedness.
 */
export function sourceToThree(sx: number, sy: number, sz: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(sx, sz, -sy);
}

const _forward = new THREE.Vector3();
const _target = new THREE.Vector3();

/**
 * Applies Source Engine eye angles (pitch in [-89, 89] where + is down,
 * yaw in degrees where 0 = +X and 90 = +Y) to a Three.js PerspectiveCamera.
 */
export function applySourceEyeAngles(
  camera: THREE.PerspectiveCamera,
  eyePosThree: THREE.Vector3,
  pitchDeg: number,
  yawDeg: number,
): void {
  const pitch = pitchDeg * DEG2RAD;
  const yaw = yawDeg * DEG2RAD;
  const cp = Math.cos(pitch);

  // Source forward: (cp * cos(yaw), cp * sin(yaw), -sin(pitch))
  // Mapped via (x, y, z) -> (x, z, -y):
  _forward.set(cp * Math.cos(yaw), -Math.sin(pitch), -cp * Math.sin(yaw));
  _target.copy(eyePosThree).add(_forward);

  camera.position.copy(eyePosThree);
  camera.up.set(0, 1, 0);
  camera.lookAt(_target);
}

/**
 * Shortest-arc linear interpolation between two degree angles.
 */
export function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return a + diff * t;
}

/**
 * Converts TF2's 4:3 horizontal FOV (`fov_desired`, 70..120) to Three.js vertical FOV degrees.
 * In TF2/Source, `fov_desired 90` corresponds to ~73.74 deg vertical FOV across all aspect ratios.
 */
export function tf2FovToVerticalFov(fovDesired: number): number {
  const rad = fovDesired * DEG2RAD;
  const vRad = 2 * Math.atan(Math.tan(rad * 0.5) * 0.75);
  return vRad / DEG2RAD;
}
