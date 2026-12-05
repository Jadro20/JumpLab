import * as THREE from 'three';

export interface CameraKeyframe {
  id: string;
  /** Timeline relative tick where this keyframe occurs. */
  relTick: number;
  /** Three.js Y-up world position [x, y, z]. */
  pos: [number, number, number];
  /** Free-cam yaw (radians around Y, YXZ Euler order). */
  yaw: number;
  /** Free-cam pitch (radians around X, YXZ Euler order). */
  pitch: number;
  /** TF2 horizontal 4:3 FOV at this keyframe (default 90). */
  fov: number;
}

export interface EvaluatedCameraPose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  fov: number;
}

const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _p3 = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();

function poseToQuat(yaw: number, pitch: number, out: THREE.Quaternion): THREE.Quaternion {
  _e.set(pitch, yaw, 0, 'YXZ');
  return out.setFromEuler(_e);
}

/**
 * Evaluates a single component of a 1D Catmull-Rom spline with uniform parameter `t` in [0, 1].
 */
function catmullRom1D(v0: number, v1: number, v2: number, v3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * v1 +
      (-v0 + v2) * t +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * t3)
  );
}

/**
 * Evaluates a smooth cinematic camera path (Catmull-Rom spline position + shortest-arc
 * quaternion Slerp orientation + smoothstep FOV) at the given timeline `relTick`.
 * Zero per-frame heap allocations.
 *
 * `keyframes` must be sorted ascending by `relTick`.
 */
export function evaluateCameraPath(
  keyframes: readonly CameraKeyframe[],
  relTick: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion,
  fallbackFov: number,
): number {
  const n = keyframes.length;
  if (n === 0) return fallbackFov;

  if (n === 1 || relTick <= keyframes[0].relTick) {
    const k = keyframes[0];
    outPos.set(k.pos[0], k.pos[1], k.pos[2]);
    poseToQuat(k.yaw, k.pitch, outQuat);
    return k.fov || fallbackFov;
  }

  if (relTick >= keyframes[n - 1].relTick) {
    const k = keyframes[n - 1];
    outPos.set(k.pos[0], k.pos[1], k.pos[2]);
    poseToQuat(k.yaw, k.pitch, outQuat);
    return k.fov || fallbackFov;
  }

  // Binary search segment [i1, i2] bracketing relTick
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid].relTick <= relTick) lo = mid;
    else hi = mid;
  }

  const i1 = lo;
  const i2 = hi;
  const i0 = Math.max(0, i1 - 1);
  const i3 = Math.min(n - 1, i2 + 1);

  const k0 = keyframes[i0];
  const k1 = keyframes[i1];
  const k2 = keyframes[i2];
  const k3 = keyframes[i3];

  const span = Math.max(0.0001, k2.relTick - k1.relTick);
  const u = Math.max(0, Math.min(1, (relTick - k1.relTick) / span));

  _p0.set(k0.pos[0], k0.pos[1], k0.pos[2]);
  _p1.set(k1.pos[0], k1.pos[1], k1.pos[2]);
  _p2.set(k2.pos[0], k2.pos[1], k2.pos[2]);
  _p3.set(k3.pos[0], k3.pos[1], k3.pos[2]);

  // Smooth Catmull-Rom 3D position
  outPos.set(
    catmullRom1D(_p0.x, _p1.x, _p2.x, _p3.x, u),
    catmullRom1D(_p0.y, _p1.y, _p2.y, _p3.y, u),
    catmullRom1D(_p0.z, _p1.z, _p2.z, _p3.z, u),
  );

  // Smooth C1 quaternion interpolation (two-level Squad-style smooth Slerp without gimbal flips)
  poseToQuat(k0.yaw, k0.pitch, _q0);
  poseToQuat(k1.yaw, k1.pitch, _q1);
  poseToQuat(k2.yaw, k2.pitch, _q2);
  poseToQuat(k3.yaw, k3.pitch, _q3);

  // Ensure consistent quaternion hemisphere across all 4 control frames
  if (_q0.dot(_q1) < 0) _q0.set(-_q0.x, -_q0.y, -_q0.z, -_q0.w);
  if (_q1.dot(_q2) < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
  if (_q2.dot(_q3) < 0) _q3.set(-_q3.x, -_q3.y, -_q3.z, -_q3.w);

  // Compute gentle inner tangent quaternions & blend via cubic-smoothed Slerp
  const s = u * u * (3 - 2 * u); // smoothstep easing for silkier camera turns
  _qA.copy(_q1).slerp(_q2, s);
  _qB.copy(_q0).slerp(_q3, s);
  outQuat.copy(_qA).slerp(_qB, 0.12 * u * (1 - u)).normalize();

  const f1 = k1.fov || fallbackFov;
  const f2 = k2.fov || fallbackFov;
  return f1 + (f2 - f1) * s;
}
