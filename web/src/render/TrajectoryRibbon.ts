import * as THREE from 'three';
import { RunTrack } from '../engine/RunTrack';
import { lookupTimeGapSec, RunComparisonAnalysis } from '../engine/RunAnalytics';
import { buildThickSegmentGeometry, createThickLineMaterial } from './ThickLines';

export type TrailWindowMode = '10s' | 'full' | 'none';
export type TrailColorMode = 'speed' | 'time-gap' | 'solid';

export interface TrailStyleConfig {
  /** Multiplier for trail ribbon width (0.5x .. 5.0x, default 1.0x -> ~3.2 HU). */
  widthScale: number;
  /** Ribbon opacity (0.15 .. 1.0, default 0.85). */
  opacity: number;
  /** Render trails through map geometry (X-Ray overview mode). */
  xray: boolean;
  /** Auto-boost ribbon width at far camera distances so trails stay legible from afar. */
  distanceBoost: boolean;
}

/**
 * Maps TF2 horizontal speed (u/s) to a vivid RGB color ramp.
 */
function speedToColor(hSpeed: number, out: THREE.Color): void {
  const t = Math.min(1, Math.max(0, hSpeed / 1350));
  if (t < 0.25) {
    const k = t / 0.25;
    out.setRGB(0.22, 0.62 + k * 0.26, 0.96 - k * 0.14);
  } else if (t < 0.55) {
    const k = (t - 0.25) / 0.3;
    out.setRGB(0.22 + k * 0.74, 0.88 - k * 0.18, 0.82 - k * 0.74);
  } else {
    const k = (t - 0.55) / 0.45;
    out.setRGB(0.96 + k * 0.04, 0.70 - k * 0.48, 0.08 + k * 0.44);
  }
}

/**
 * Maps time gap vs REF (seconds) to emerald (ahead) -> amber (even) -> rose (behind).
 */
function timeGapToColor(gapSec: number, out: THREE.Color): void {
  const t = Math.max(-1, Math.min(1, gapSec / 2.5));
  if (t <= 0) {
    const k = -t;
    out.setRGB(0.92 - k * 0.72, 0.94 - k * 0.06, 0.78 - k * 0.24);
  } else {
    const k = t;
    out.setRGB(0.95 + k * 0.03, 0.88 - k * 0.62, 0.65 - k * 0.38);
  }
}

/**
 * GPU-billboarded volumetric 3D trajectory ribbon with real scalable thickness on WebGL/ANGLE,
 * zero-allocation `setDrawRange` rolling `10s` / `full` window, Speed / Time-Gap / Solid coloring,
 * optional X-Ray see-through walls, and click-to-seek ray picking.
 */
export class TrajectoryRibbon {
  readonly group = new THREE.Group();
  readonly track: RunTrack;

  private accentHex: number;
  private mesh: THREE.Mesh;
  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;

  // Per-segment metadata for O(log N) rolling window slicing & recoloring
  private segRelTicks: Float32Array;
  private segSpeedA: Float32Array;
  private segSpeedB: Float32Array;
  private segTickA: Float32Array;
  private segTickB: Float32Array;
  private segmentCount: number;

  // Pickable sample cache in Three.js Y-up coords
  private samplePos: Float32Array;
  private sampleRelTicks: Float32Array;
  private sampleCount: number;

  private activeMinTick = -Infinity;
  private activeMaxTick = Infinity;

  constructor(track: RunTrack, accentHex: number) {
    this.track = track;
    this.accentHex = accentHex;

    const n = track.tickCount;
    const stride = n > 14000 ? 2 : 1;
    const maxSegs = Math.ceil(n / stride);

    const segPositions: number[] = [];
    const segColors: number[] = [];
    const segTicks: number[] = [];
    const segSpdA: number[] = [];
    const segSpdB: number[] = [];
    const segTA: number[] = [];
    const segTB: number[] = [];

    const colA = new THREE.Color();
    const colB = new THREE.Color();

    this.samplePos = new Float32Array(maxSegs * 3);
    this.sampleRelTicks = new Float32Array(maxSegs);
    let pickIdx = 0;

    const runStart = track.metadata.runStartTick;

    for (let i = 0; i < n; i += stride) {
      const sx = track.originX[i];
      const sy = track.originY[i];
      const sz = track.originZ[i] + 12;

      const tx = sx;
      const ty = sz;
      const tz = -sy;
      const relTickA = track.ticks[i] - runStart;

      this.samplePos[pickIdx * 3] = tx;
      this.samplePos[pickIdx * 3 + 1] = ty;
      this.samplePos[pickIdx * 3 + 2] = tz;
      this.sampleRelTicks[pickIdx] = relTickA;
      pickIdx++;

      const next = i + stride;
      if (next < n) {
        const nx = track.originX[next];
        const ny = track.originY[next];
        const nz = track.originZ[next] + 12;
        const dx = nx - sx;
        const dy = ny - sy;
        const dz = nz - sz;

        if (dx * dx + dy * dy + dz * dz < 240 * 240 * stride * stride) {
          const relTickB = track.ticks[next] - runStart;
          const spdA = Math.hypot(track.velX[i], track.velY[i]);
          const spdB = Math.hypot(track.velX[next], track.velY[next]);

          segPositions.push(tx, ty, tz, nx, nz, -ny);
          speedToColor(spdA, colA);
          speedToColor(spdB, colB);
          segColors.push(colA.r, colA.g, colA.b, colB.r, colB.g, colB.b);

          segTicks.push(relTickB);
          segSpdA.push(spdA);
          segSpdB.push(spdB);
          segTA.push(relTickA);
          segTB.push(relTickB);
        }
      }
    }

    this.sampleCount = pickIdx;
    this.segmentCount = segTicks.length;
    this.segRelTicks = new Float32Array(segTicks);
    this.segSpeedA = new Float32Array(segSpdA);
    this.segSpeedB = new Float32Array(segSpdB);
    this.segTickA = new Float32Array(segTA);
    this.segTickB = new Float32Array(segTB);

    const built = buildThickSegmentGeometry(segPositions, segColors);
    this.geometry = built.geometry;
    this.material = createThickLineMaterial({
      useVertexColor: true,
      halfWidth: 1.8,
      distBoost: 0.0014,
      opacity: 0.85,
      xray: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.group.add(this.mesh);
  }

  setAccentColor(colorHex: number): void {
    this.accentHex = colorHex;
  }

  setStyle(cfg: TrailStyleConfig): void {
    const w = Math.max(0.3, Math.min(6.0, cfg.widthScale));
    this.material.uniforms.uHalfWidth.value = 1.8 * w;
    this.material.uniforms.uDistBoost.value = cfg.distanceBoost ? 0.0016 * Math.sqrt(w) : 0.0;
    this.material.uniforms.uOpacity.value = Math.max(0.1, Math.min(1.0, cfg.opacity));
    const wantDepthTest = !cfg.xray;
    if (this.material.depthTest !== wantDepthTest) {
      this.material.depthTest = wantDepthTest;
      this.material.needsUpdate = true;
    }
    this.mesh.renderOrder = cfg.xray ? 12 : 2;
  }

  recolor(mode: TrailColorMode, analysis: RunComparisonAnalysis | null): void {
    const attr = this.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const colA = new THREE.Color();
    const colB = new THREE.Color();
    const solid = new THREE.Color(this.accentHex);

    for (let s = 0; s < this.segmentCount; s++) {
      if (mode === 'solid') {
        colA.copy(solid);
        colB.copy(solid);
      } else if (mode === 'time-gap' && analysis) {
        const gA = lookupTimeGapSec(analysis, this.segTickA[s]) ?? 0;
        const gB = lookupTimeGapSec(analysis, this.segTickB[s]) ?? 0;
        timeGapToColor(gA, colA);
        timeGapToColor(gB, colB);
      } else {
        speedToColor(this.segSpeedA[s], colA);
        speedToColor(this.segSpeedB[s], colB);
      }

      // 4 vertices per segment: v0,v1 use colA; v2,v3 use colB
      const o0 = s * 12;
      arr[o0] = colA.r; arr[o0 + 1] = colA.g; arr[o0 + 2] = colA.b;
      arr[o0 + 3] = colA.r; arr[o0 + 4] = colA.g; arr[o0 + 5] = colA.b;
      arr[o0 + 6] = colB.r; arr[o0 + 7] = colB.g; arr[o0 + 8] = colB.b;
      arr[o0 + 9] = colB.r; arr[o0 + 10] = colB.g; arr[o0 + 11] = colB.b;
    }

    attr.needsUpdate = true;
  }

  /**
   * Updates visible GPU draw range in O(log N) with zero allocations.
   */
  updateWindow(mode: TrailWindowMode, currentRelTick: number, tickRate: number): void {
    if (mode === 'none' || this.segmentCount === 0) {
      this.group.visible = false;
      this.activeMinTick = Infinity;
      this.activeMaxTick = -Infinity;
      return;
    }

    this.group.visible = true;

    if (mode === 'full') {
      this.geometry.setDrawRange(0, this.segmentCount * 6);
      this.activeMinTick = -Infinity;
      this.activeMaxTick = Infinity;
      return;
    }

    // 10-second rolling window ending at `currentRelTick`
    const windowTicks = tickRate * 10.0;
    const minTick = currentRelTick - windowTicks;
    const maxTick = currentRelTick;

    const startSeg = this.lowerBound(minTick);
    const endSeg = this.upperBound(maxTick);
    const countSeg = Math.max(0, endSeg - startSeg);

    this.geometry.setDrawRange(startSeg * 6, countSeg * 6);
    this.activeMinTick = minTick;
    this.activeMaxTick = maxTick;
  }

  private lowerBound(target: number): number {
    let lo = 0;
    let hi = this.segmentCount;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.segRelTicks[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private upperBound(target: number): number {
    let lo = 0;
    let hi = this.segmentCount;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.segRelTicks[mid] <= target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Finds the closest visible point along this trajectory to a 3D ray (click-to-seek).
   */
  pickClosestTick(
    ray: THREE.Ray,
    maxRayDist = 60,
  ): { relativeTick: number; distSq: number } | null {
    if (!this.group.visible) return null;
    const pt = new THREE.Vector3();
    let bestDistSq = maxRayDist * maxRayDist;
    let bestTick: number | null = null;

    for (let i = 0; i < this.sampleCount; i++) {
      const rt = this.sampleRelTicks[i];
      if (rt < this.activeMinTick || rt > this.activeMaxTick) continue;
      pt.set(
        this.samplePos[i * 3],
        this.samplePos[i * 3 + 1],
        this.samplePos[i * 3 + 2],
      );
      const dSq = ray.distanceSqToPoint(pt);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTick = rt;
      }
    }

    if (bestTick === null) return null;
    return { relativeTick: bestTick, distSq: bestDistSq };
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
