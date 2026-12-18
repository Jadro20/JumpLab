import * as THREE from 'three';

export type CameraEasing =
  | 'smooth'
  | 'linear'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'cubic';

export const CAMERA_EASING_OPTIONS: ReadonlyArray<{
  id: CameraEasing;
  label: string;
  hint: string;
}> = [
  { id: 'smooth', label: 'Smooth', hint: 'Balanced smoothstep S-curve' },
  { id: 'linear', label: 'Linear', hint: 'Constant speed between keyframes' },
  { id: 'ease-in', label: 'Ease In', hint: 'Start gently, accelerate out' },
  { id: 'ease-out', label: 'Ease Out', hint: 'Fast entry, soft landing' },
  { id: 'ease-in-out', label: 'Ease In-Out', hint: 'Strong slow-fast-slow easing' },
  { id: 'cubic', label: 'Cubic', hint: 'Snappy cubic deceleration curve' },
];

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
  /** Camera roll / Dutch angle (radians around local Z, YXZ Euler order). */
  roll?: number;
  /** TF2 horizontal 4:3 FOV at this keyframe (default 90). */
  fov: number;
  /** Easing curve leaving this keyframe toward the next keyframe. */
  easing?: CameraEasing;
  /** Optional runner slot index to track with Look-At. `null`/`undefined` uses manual yaw/pitch. */
  lookAtSlot?: number | null;
  /** Height offset in Source units above the runner's origin for Look-At (default 44). */
  lookAtHeight?: number;
  /** When true, holds this keyframe pose and hard-cuts at the next keyframe (no interpolation across gap). */
  hardCut?: boolean;
}

export interface CameraPathData {
  keyframes: CameraKeyframe[];
  defaultLookAtSlot: number | null;
  defaultLookAtHeight: number;
  showGizmos: boolean;
}

export interface EvaluateCameraPathOptions {
  /** Optional resolver returning true and populating `outTarget` (Three.js Y-up) for a runner slot. */
  resolveLookAt?: (slotIndex: number, heightOffset: number, outTarget: THREE.Vector3) => boolean;
  /** Path-level default Look-At runner slot when a keyframe does not specify one. */
  defaultLookAtSlot?: number | null;
  /** Path-level default Look-At height offset (Source units). */
  defaultLookAtHeight?: number;
}

export interface EvaluatedCameraPose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  fov: number;
}

const DEFAULT_LOOK_AT_HEIGHT = 44;
const CAMERA_PATH_STORAGE_PREFIX = 'jumplab.cameraPath.v1.';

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
const _qRoll = new THREE.Quaternion();
const _qLook = new THREE.Quaternion();
const _lookTarget = new THREE.Vector3();
const _lookMat = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function applyCameraEasing(t: number, easing: CameraEasing = 'smooth'): number {
  const u = clamp(t, 0, 1);
  switch (easing) {
    case 'linear':
      return u;
    case 'ease-in':
      return u * u * u;
    case 'ease-out': {
      const inv = 1 - u;
      return 1 - inv * inv * inv;
    }
    case 'ease-in-out':
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    case 'cubic':
      return u * u * u * (u * (u * 6 - 15) + 10);
    case 'smooth':
    default:
      return u * u * (3 - 2 * u);
  }
}

function poseToQuat(
  yaw: number,
  pitch: number,
  roll: number,
  out: THREE.Quaternion,
): THREE.Quaternion {
  _e.set(pitch, yaw, roll, 'YXZ');
  return out.setFromEuler(_e);
}

/**
 * Computes orientation quaternion looking from `camPos` toward `targetPos`,
 * optionally applying a roll angle around the camera's local forward axis.
 */
export function computeLookAtQuat(
  camPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  roll: number,
  out: THREE.Quaternion,
): THREE.Quaternion {
  const dx = targetPos.x - camPos.x;
  const dy = targetPos.y - camPos.y;
  const dz = targetPos.z - camPos.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-4) {
    return out.identity();
  }
  _lookMat.lookAt(camPos, targetPos, _upVec);
  out.setFromRotationMatrix(_lookMat);
  if (Math.abs(roll) > 1e-5) {
    _qRoll.setFromAxisAngle(_zAxis, roll);
    out.multiply(_qRoll);
  }
  return out.normalize();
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

function resolveKeyframeQuat(
  kf: CameraKeyframe,
  camPos: THREE.Vector3,
  rollOverride: number,
  out: THREE.Quaternion,
  options?: EvaluateCameraPathOptions,
): boolean {
  const slot = kf.lookAtSlot !== undefined ? kf.lookAtSlot : options?.defaultLookAtSlot ?? null;
  if (slot !== null && slot >= 0 && options?.resolveLookAt) {
    const height = kf.lookAtHeight ?? options.defaultLookAtHeight ?? DEFAULT_LOOK_AT_HEIGHT;
    if (options.resolveLookAt(slot, height, _lookTarget)) {
      computeLookAtQuat(camPos, _lookTarget, rollOverride, out);
      return true;
    }
  }
  poseToQuat(kf.yaw, kf.pitch, rollOverride, out);
  return false;
}

/**
 * Evaluates a smooth cinematic camera path (Catmull-Rom spline position + shortest-arc
 * quaternion Slerp with roll & optional runner Look-At tracking + eased FOV) at `relTick`.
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
  options?: EvaluateCameraPathOptions,
): number {
  const n = keyframes.length;
  if (n === 0) return fallbackFov;

  if (n === 1 || relTick <= keyframes[0].relTick) {
    const k = keyframes[0];
    outPos.set(k.pos[0], k.pos[1], k.pos[2]);
    resolveKeyframeQuat(k, outPos, k.roll ?? 0, outQuat, options);
    return k.fov || fallbackFov;
  }

  if (relTick >= keyframes[n - 1].relTick) {
    const k = keyframes[n - 1];
    outPos.set(k.pos[0], k.pos[1], k.pos[2]);
    resolveKeyframeQuat(k, outPos, k.roll ?? 0, outQuat, options);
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
  const k1 = keyframes[i1];
  const k2 = keyframes[i2];

  // Respect hard cuts (e.g. baked Auto Drone teleport/shot transitions)
  if (k1.hardCut) {
    outPos.set(k1.pos[0], k1.pos[1], k1.pos[2]);
    resolveKeyframeQuat(k1, outPos, k1.roll ?? 0, outQuat, options);
    return k1.fov || fallbackFov;
  }

  const i0 = i1 > 0 && !keyframes[i1 - 1].hardCut ? i1 - 1 : i1;
  const i3 = i2 + 1 < n && !k2.hardCut ? i2 + 1 : i2;

  const k0 = keyframes[i0];
  const k3 = keyframes[i3];

  const span = Math.max(0.0001, k2.relTick - k1.relTick);
  const rawU = clamp((relTick - k1.relTick) / span, 0, 1);
  const easing = k1.easing ?? 'smooth';
  const s = applyCameraEasing(rawU, easing);

  _p0.set(k0.pos[0], k0.pos[1], k0.pos[2]);
  _p1.set(k1.pos[0], k1.pos[1], k1.pos[2]);
  _p2.set(k2.pos[0], k2.pos[1], k2.pos[2]);
  _p3.set(k3.pos[0], k3.pos[1], k3.pos[2]);

  // Smooth Catmull-Rom 3D position evaluated with eased parameter `s`
  // (Linear keeps uniform rawU so linear sweeps truly travel at constant velocity)
  const posU = easing === 'linear' ? rawU : s;
  outPos.set(
    catmullRom1D(_p0.x, _p1.x, _p2.x, _p3.x, posU),
    catmullRom1D(_p0.y, _p1.y, _p2.y, _p3.y, posU),
    catmullRom1D(_p0.z, _p1.z, _p2.z, _p3.z, posU),
  );

  // Interpolate roll smoothly (catmull-rom damped by easing or smoothstep)
  const r0 = k0.roll ?? 0;
  const r1 = k1.roll ?? 0;
  const r2 = k2.roll ?? 0;
  const r3 = k3.roll ?? 0;
  const evalRoll = easing === 'linear' ? r1 + (r2 - r1) * rawU : catmullRom1D(r0, r1, r2, r3, s);

  const slot1 = k1.lookAtSlot !== undefined ? k1.lookAtSlot : options?.defaultLookAtSlot ?? null;
  const slot2 = k2.lookAtSlot !== undefined ? k2.lookAtSlot : options?.defaultLookAtSlot ?? null;
  const trackingBoth =
    slot1 !== null && slot1 >= 0 && slot1 === slot2 && options?.resolveLookAt !== undefined;

  if (trackingBoth && options?.resolveLookAt) {
    // Pure live Look-At tracking the runner with interpolated height & roll
    const h1 = k1.lookAtHeight ?? options.defaultLookAtHeight ?? DEFAULT_LOOK_AT_HEIGHT;
    const h2 = k2.lookAtHeight ?? options.defaultLookAtHeight ?? DEFAULT_LOOK_AT_HEIGHT;
    if (options.resolveLookAt(slot1, h1 + (h2 - h1) * s, _lookTarget)) {
      computeLookAtQuat(outPos, _lookTarget, evalRoll, outQuat);
    } else {
      poseToQuat(k1.yaw, k1.pitch, r1, _q1);
      poseToQuat(k2.yaw, k2.pitch, r2, _q2);
      if (_q1.dot(_q2) < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
      outQuat.copy(_q1).slerp(_q2, s).normalize();
    }
  } else {
    // Smooth C1 quaternion interpolation (two-level Squad-style smooth Slerp without gimbal flips)
    const hasLook1 = resolveKeyframeQuat(k1, outPos, r1, _q1, options);
    const hasLook2 = resolveKeyframeQuat(k2, outPos, r2, _q2, options);
    if (hasLook1 || hasLook2) {
      if (_q1.dot(_q2) < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
      outQuat.copy(_q1).slerp(_q2, s).normalize();
    } else {
      poseToQuat(k0.yaw, k0.pitch, r0, _q0);
      poseToQuat(k3.yaw, k3.pitch, r3, _q3);
      if (_q0.dot(_q1) < 0) _q0.set(-_q0.x, -_q0.y, -_q0.z, -_q0.w);
      if (_q1.dot(_q2) < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
      if (_q2.dot(_q3) < 0) _q3.set(-_q3.x, -_q3.y, -_q3.z, -_q3.w);

      _qA.copy(_q1).slerp(_q2, s);
      _qB.copy(_q0).slerp(_q3, s);
      const squadWeight = easing === 'linear' ? 0 : 0.12 * s * (1 - s);
      outQuat.copy(_qA).slerp(_qB, squadWeight).normalize();
    }
  }

  const f1 = k1.fov || fallbackFov;
  const f2 = k2.fov || fallbackFov;
  return f1 + (f2 - f1) * s;
}

/** Validates and normalizes a single untrusted keyframe object. */
export function sanitizeCameraKeyframe(raw: unknown, fallbackIdx = 0): CameraKeyframe | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const relTick = Number(r.relTick);
  if (!Number.isFinite(relTick)) return null;
  if (!Array.isArray(r.pos) || r.pos.length !== 3) return null;
  const px = Number(r.pos[0]);
  const py = Number(r.pos[1]);
  const pz = Number(r.pos[2]);
  if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return null;
  const yaw = Number(r.yaw);
  const pitch = Number(r.pitch);
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return null;
  const rollRaw = r.roll !== undefined ? Number(r.roll) : 0;
  const roll = Number.isFinite(rollRaw) ? clamp(rollRaw, -Math.PI, Math.PI) : 0;
  const fovRaw = r.fov !== undefined ? Number(r.fov) : 90;
  const fov = Number.isFinite(fovRaw) ? clamp(fovRaw, 20, 140) : 90;
  const validEasings: CameraEasing[] = [
    'smooth',
    'linear',
    'ease-in',
    'ease-out',
    'ease-in-out',
    'cubic',
  ];
  const easing = validEasings.includes(r.easing as CameraEasing)
    ? (r.easing as CameraEasing)
    : 'smooth';
  const lookAtSlot =
    r.lookAtSlot === null
      ? null
      : typeof r.lookAtSlot === 'number' && Number.isInteger(r.lookAtSlot) && r.lookAtSlot >= 0
        ? r.lookAtSlot
        : undefined;
  const lookAtHeight =
    typeof r.lookAtHeight === 'number' && Number.isFinite(r.lookAtHeight)
      ? clamp(r.lookAtHeight, -64, 256)
      : undefined;
  const kf: CameraKeyframe = {
    id:
      typeof r.id === 'string' && r.id.trim().length > 0
        ? r.id
        : `kf-${Math.round(relTick)}-${fallbackIdx}`,
    relTick: Math.round(relTick * 100) / 100,
    pos: [px, py, pz],
    yaw,
    pitch: clamp(pitch, -1.55, 1.55),
    roll,
    fov,
    easing,
  };
  if (lookAtSlot !== undefined) kf.lookAtSlot = lookAtSlot;
  if (lookAtHeight !== undefined) kf.lookAtHeight = lookAtHeight;
  if (r.hardCut === true) kf.hardCut = true;
  return kf;
}

export function sanitizeCameraPathData(raw: unknown): CameraPathData {
  if (!raw || typeof raw !== 'object') {
    return {
      keyframes: [],
      defaultLookAtSlot: null,
      defaultLookAtHeight: DEFAULT_LOOK_AT_HEIGHT,
      showGizmos: true,
    };
  }
  const r = raw as Record<string, unknown>;
  const list = Array.isArray(r.keyframes) ? r.keyframes : Array.isArray(raw) ? raw : [];
  const keyframes: CameraKeyframe[] = [];
  for (let i = 0; i < list.length; i++) {
    const clean = sanitizeCameraKeyframe(list[i], i);
    if (clean) keyframes.push(clean);
  }
  keyframes.sort((a, b) => a.relTick - b.relTick);
  const defaultLookAtSlot =
    typeof r.defaultLookAtSlot === 'number' &&
    Number.isInteger(r.defaultLookAtSlot) &&
    r.defaultLookAtSlot >= 0
      ? r.defaultLookAtSlot
      : null;
  const defaultLookAtHeight =
    typeof r.defaultLookAtHeight === 'number' && Number.isFinite(r.defaultLookAtHeight)
      ? clamp(r.defaultLookAtHeight, -64, 256)
      : DEFAULT_LOOK_AT_HEIGHT;
  const showGizmos = typeof r.showGizmos === 'boolean' ? r.showGizmos : true;
  return { keyframes, defaultLookAtSlot, defaultLookAtHeight, showGizmos };
}

function storageKey(mapName: string): string {
  const safe = (mapName || 'default').toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
  return `${CAMERA_PATH_STORAGE_PREFIX}${safe}`;
}

export function saveCameraPath(mapName: string, data: CameraPathData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey(mapName), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCameraPath(mapName: string): CameraPathData | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(storageKey(mapName));
    if (!raw) return null;
    return sanitizeCameraPathData(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function exportCameraPathJson(data: CameraPathData, extra?: Record<string, unknown>): string {
  return JSON.stringify(
    {
      format: 'jumplab-cinematics',
      version: 1,
      cameraPath: data,
      ...extra,
    },
    null,
    2,
  );
}

export function importCameraPathJson(raw: string): {
  cameraPath: CameraPathData;
  rawObject: Record<string, unknown>;
} | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    const pathSource = obj.cameraPath ?? (Array.isArray(obj.keyframes) ? obj : null);
    if (!pathSource) return null;
    return {
      cameraPath: sanitizeCameraPathData(pathSource),
      rawObject: obj,
    };
  } catch {
    return null;
  }
}
