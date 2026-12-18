import * as THREE from 'three';
import {
  CameraKeyframe,
  evaluateCameraPath,
  EvaluateCameraPathOptions,
} from '../engine/CameraPath';
import { tf2FovToVerticalFov } from '../engine/coords';

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _corner = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

const COLOR_SPLINE = 0xffb02e; // JumpLab dark-amber
const COLOR_SPLINE_LOOKAT = 0xe879f9; // Fuchsia accent for Look-At tracking segments
const COLOR_MARKER = 0xffb02e;
const COLOR_MARKER_SELECTED = 0x38bdf8; // Sky-cyan highlight for active edited keyframe
const COLOR_MARKER_CUT = 0xfb7185; // Rose marker for hard-cut keyframes
const COLOR_FRUSTUM = 0xfde68a;
const COLOR_FRUSTUM_SELECTED = 0x7dd3fc;
const COLOR_LOOK_RAY = 0xe879f9;

/**
 * Renders an editable 3D camera path inside the Three.js scene:
 * - Smooth spline curve (amber for manual orientation, fuchsia for Look-At tracking, breaks on hard cuts)
 * - Keyframe diamond markers (highlights selected keyframe & hard-cut nodes)
 * - Directional camera frustum wireframes (reflects exact yaw, pitch, roll & FOV)
 * - Optional Look-At rays toward tracked runner targets
 *
 * Automatically hidden during playback/export by `DualPovRenderer`.
 */
export class CameraPathVisual {
  readonly group = new THREE.Group();

  private splineLine: THREE.LineSegments | null = null;
  private frustumLine: THREE.LineSegments | null = null;
  private lookRayLine: THREE.LineSegments | null = null;
  private markersGroup = new THREE.Group();
  private markerGeo = new THREE.OctahedronGeometry(9, 0);
  private matNormal = new THREE.MeshBasicMaterial({
    color: COLOR_MARKER,
    depthTest: true,
    transparent: true,
    opacity: 0.92,
  });
  private matSelected = new THREE.MeshBasicMaterial({
    color: COLOR_MARKER_SELECTED,
    depthTest: false,
    transparent: true,
    opacity: 0.98,
  });
  private matCut = new THREE.MeshBasicMaterial({
    color: COLOR_MARKER_CUT,
    depthTest: true,
    transparent: true,
    opacity: 0.95,
  });

  private splineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
  });
  private frustumMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
  });
  private lookRayMat = new THREE.LineBasicMaterial({
    color: COLOR_LOOK_RAY,
    transparent: true,
    opacity: 0.5,
  });

  private lastSignature = '';

  constructor() {
    this.group.name = 'CameraPathVisual';
    this.group.visible = false;
    this.group.add(this.markersGroup);
  }

  /**
   * Rebuilds the 3D path preview if the keyframes, selection, or Look-At targets changed.
   */
  update(
    keyframes: readonly CameraKeyframe[],
    selectedId: string | null,
    fallbackFov: number,
    visible: boolean,
    options?: EvaluateCameraPathOptions,
  ): void {
    this.group.visible = visible && keyframes.length > 0;
    if (!this.group.visible) return;

    const sig = this.computeSignature(keyframes, selectedId, fallbackFov, options);
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    this.clearGeometry();

    const cSpline = new THREE.Color(COLOR_SPLINE);
    const cLook = new THREE.Color(COLOR_SPLINE_LOOKAT);
    const cFrustum = new THREE.Color(COLOR_FRUSTUM);
    const cFrustumSel = new THREE.Color(COLOR_FRUSTUM_SELECTED);

    // 1. Spline curve segments
    if (keyframes.length >= 2) {
      const posArr: number[] = [];
      const colArr: number[] = [];
      for (let i = 0; i < keyframes.length - 1; i++) {
        const k1 = keyframes[i];
        const k2 = keyframes[i + 1];
        if (k1.hardCut) continue;

        const span = Math.max(1, k2.relTick - k1.relTick);
        const steps = Math.max(10, Math.min(48, Math.round(span / 4)));
        const slot1 = k1.lookAtSlot !== undefined ? k1.lookAtSlot : options?.defaultLookAtSlot ?? null;
        const slot2 = k2.lookAtSlot !== undefined ? k2.lookAtSlot : options?.defaultLookAtSlot ?? null;
        const segColor = slot1 !== null || slot2 !== null ? cLook : cSpline;

        evaluateCameraPath(keyframes, k1.relTick, _pos, _quat, fallbackFov, options);
        let prevX = _pos.x;
        let prevY = _pos.y;
        let prevZ = _pos.z;

        for (let s = 1; s <= steps; s++) {
          const tick = k1.relTick + (k2.relTick - k1.relTick) * (s / steps);
          evaluateCameraPath(keyframes, tick, _pos, _quat, fallbackFov, options);
          posArr.push(prevX, prevY, prevZ, _pos.x, _pos.y, _pos.z);
          colArr.push(
            segColor.r,
            segColor.g,
            segColor.b,
            segColor.r,
            segColor.g,
            segColor.b,
          );
          prevX = _pos.x;
          prevY = _pos.y;
          prevZ = _pos.z;
        }
      }
      if (posArr.length > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        this.splineLine = new THREE.LineSegments(geo, this.splineMat);
        this.splineLine.renderOrder = 10;
        this.group.add(this.splineLine);
      }
    }

    // 2. Keyframe markers, directional camera frustums & look-at indicator rays
    const frustPos: number[] = [];
    const frustCol: number[] = [];
    const rayPos: number[] = [];
    const aspect = 16 / 9;

    for (let i = 0; i < keyframes.length; i++) {
      const kf = keyframes[i];
      const isSelected = kf.id === selectedId;
      const evalFov = evaluateCameraPath(
        [kf],
        kf.relTick,
        _pos,
        _quat,
        fallbackFov,
        options,
      );

      // Diamond marker
      const mesh = new THREE.Mesh(
        this.markerGeo,
        isSelected ? this.matSelected : kf.hardCut ? this.matCut : this.matNormal,
      );
      mesh.position.set(kf.pos[0], kf.pos[1], kf.pos[2]);
      mesh.quaternion.copy(_quat);
      const scale = isSelected ? 1.45 : 1.0;
      mesh.scale.setScalar(scale);
      mesh.renderOrder = isSelected ? 15 : 11;
      this.markersGroup.add(mesh);

      // Camera frustum pyramid
      const depth = isSelected ? 52 : 34;
      const vFovRad = (tf2FovToVerticalFov(evalFov || fallbackFov) * Math.PI) / 180;
      const halfH = Math.tan(vFovRad * 0.5) * depth;
      const halfW = halfH * aspect;
      const col = isSelected ? cFrustumSel : cFrustum;

      const ox = kf.pos[0];
      const oy = kf.pos[1];
      const oz = kf.pos[2];

      const localCorners: [number, number, number][] = [
        [-halfW, halfH, -depth], // TL
        [halfW, halfH, -depth], // TR
        [halfW, -halfH, -depth], // BR
        [-halfW, -halfH, -depth], // BL
      ];
      const worldCorners: [number, number, number][] = [];
      for (let c = 0; c < 4; c++) {
        _corner.set(localCorners[c][0], localCorners[c][1], localCorners[c][2]);
        _corner.applyQuaternion(_quat);
        worldCorners.push([ox + _corner.x, oy + _corner.y, oz + _corner.z]);
      }

      const pushEdge = (a: [number, number, number], b: [number, number, number]) => {
        frustPos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
        frustCol.push(col.r, col.g, col.b, col.r, col.g, col.b);
      };
      const origin: [number, number, number] = [ox, oy, oz];
      for (let c = 0; c < 4; c++) {
        pushEdge(origin, worldCorners[c]);
        pushEdge(worldCorners[c], worldCorners[(c + 1) & 3]);
      }
      // Small "up" fin on top center so camera roll is immediately readable in 3D
      const upBase: [number, number, number] = [
        (worldCorners[0][0] + worldCorners[1][0]) * 0.5,
        (worldCorners[0][1] + worldCorners[1][1]) * 0.5,
        (worldCorners[0][2] + worldCorners[1][2]) * 0.5,
      ];
      _corner.set(0, halfH * 1.45, -depth).applyQuaternion(_quat);
      pushEdge(upBase, [ox + _corner.x, oy + _corner.y, oz + _corner.z]);

      // Optional Look-At ray to target runner
      const slot = kf.lookAtSlot !== undefined ? kf.lookAtSlot : options?.defaultLookAtSlot ?? null;
      if (slot !== null && slot >= 0 && options?.resolveLookAt) {
        const h = kf.lookAtHeight ?? options.defaultLookAtHeight ?? 44;
        if (options.resolveLookAt(slot, h, _lookTarget)) {
          rayPos.push(ox, oy, oz, _lookTarget.x, _lookTarget.y, _lookTarget.z);
        }
      }
    }

    if (frustPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(frustPos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(frustCol, 3));
      this.frustumLine = new THREE.LineSegments(geo, this.frustumMat);
      this.frustumLine.renderOrder = 12;
      this.group.add(this.frustumLine);
    }

    if (rayPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(rayPos, 3));
      this.lookRayLine = new THREE.LineSegments(geo, this.lookRayMat);
      this.lookRayLine.renderOrder = 9;
      this.group.add(this.lookRayLine);
    }
  }

  invalidate(): void {
    this.lastSignature = '';
  }

  private computeSignature(
    keyframes: readonly CameraKeyframe[],
    selectedId: string | null,
    fallbackFov: number,
    options?: EvaluateCameraPathOptions,
  ): string {
    let s = `${selectedId ?? ''}|${fallbackFov.toFixed(1)}|${options?.defaultLookAtSlot ?? ''}|${options?.defaultLookAtHeight ?? ''}`;
    for (let i = 0; i < keyframes.length; i++) {
      const k = keyframes[i];
      s += `;${k.id},${k.relTick},${k.pos[0].toFixed(1)},${k.pos[1].toFixed(1)},${k.pos[2].toFixed(1)},${k.yaw.toFixed(3)},${k.pitch.toFixed(3)},${(k.roll ?? 0).toFixed(3)},${k.fov.toFixed(1)},${k.easing ?? 'smooth'},${k.lookAtSlot ?? ''},${k.lookAtHeight ?? ''},${k.hardCut ? 1 : 0}`;
    }
    return s;
  }

  private clearGeometry(): void {
    if (this.splineLine) {
      this.group.remove(this.splineLine);
      this.splineLine.geometry.dispose();
      this.splineLine = null;
    }
    if (this.frustumLine) {
      this.group.remove(this.frustumLine);
      this.frustumLine.geometry.dispose();
      this.frustumLine = null;
    }
    if (this.lookRayLine) {
      this.group.remove(this.lookRayLine);
      this.lookRayLine.geometry.dispose();
      this.lookRayLine = null;
    }
    while (this.markersGroup.children.length > 0) {
      this.markersGroup.remove(this.markersGroup.children[0]);
    }
  }

  dispose(): void {
    this.clearGeometry();
    this.markerGeo.dispose();
    this.matNormal.dispose();
    this.matSelected.dispose();
    this.matCut.dispose();
    this.splineMat.dispose();
    this.frustumMat.dispose();
    this.lookRayMat.dispose();
  }
}
