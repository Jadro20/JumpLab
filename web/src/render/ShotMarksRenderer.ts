import * as THREE from 'three';
import { createEmptySample, RunTrack } from '../engine/RunTrack';
import { buildThickSegmentGeometry, createThickLineMaterial } from './ThickLines';
import { TrailWindowMode } from './TrajectoryRibbon';

export type ExplosionMarkStyle = 'cross' | 'circle' | 'dot';

export interface ShotMarksConfig {
  windowMode: TrailWindowMode;
  showAimLines: boolean;
  showRocketTrails: boolean;
  showExplosionMarks: boolean;
  markStyle: ExplosionMarkStyle;
  /** Lead-only mode (default ON): erases the tracer behind each rocket so only its remaining flight path ahead is shown. */
  leadOnly: boolean;
  /** How long explosion impact marks linger in seconds when `leadOnly` is enabled (default 1.5s). */
  markLingerSec: number;
  /** Tracer & aim line thickness multiplier (0.5x .. 5.0x, default 1.0x). */
  tracerWidth: number;
  /** Tracer & aim line opacity (0.15 .. 1.0, default 0.75). */
  tracerOpacity: number;
  /** Explosion impact mark radius & dot size multiplier (0.5x .. 4.0x, default 1.0x). */
  markScale: number;
  /** Render tracers & explosion marks through walls (X-Ray mode). */
  xray: boolean;
  /** Auto-boost thickness at far camera distances for overview clarity. */
  distanceBoost: boolean;
}

const MARK_DOT_VERT = /* glsl */ `
  attribute float aDetT;

  uniform float uNow;
  uniform float uLeadOnly;
  uniform float uWinMin;
  uniform float uLinger;
  uniform float uPointSize;

  varying float vFade;

  void main() {
    float age = uNow - aDetT;
    bool hide = false;
    float pop = 1.0;
    vFade = 1.0;

    if (uLeadOnly > 0.5) {
      hide = age < 0.0 || age > uLinger;
      vFade = 1.0 - smoothstep(uLinger * 0.25, uLinger, age);
      pop = 1.0 + 0.35 * (1.0 - smoothstep(0.0, 6.0, age));
    } else {
      hide = age < 0.0 || aDetT < uWinMin;
    }

    if (hide) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vFade = 0.0;
      return;
    }

    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPointSize * pop;
  }
`;

const MARK_DOT_FRAG = /* glsl */ `
  uniform vec3 uTint;
  uniform float uOpacity;

  varying float vFade;

  void main() {
    if (vFade <= 0.01) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float edge = 1.0 - smoothstep(0.55, 1.0, r);
    float core = 1.0 - smoothstep(0.0, 0.45, r);
    vec3 rgb = mix(uTint, min(vec3(1.0), uTint * 1.25 + vec3(0.18)), core * 0.6);
    gl_FragColor = vec4(rgb, clamp(uOpacity * edge * vFade, 0.0, 1.0));
  }
`;

/**
 * Renders per-shot Aim Lines (eye -> detonation), Rocket Flight Trails,
 * and 3D Explosion Marks (Cross / Circle / Dot) for a RunTrack using
 * static GPU-billboarded volumetric ribbons + GPU vertex-shader time clipping
 * (zero CPU work & zero buffer uploads per frame, sub-tick smooth under scrub/reverse).
 */
export class ShotMarksRenderer {
  readonly group = new THREE.Group();

  private aimLinesMesh: THREE.Mesh;
  private aimGeo: THREE.BufferGeometry;
  private aimMat: THREE.ShaderMaterial;
  private aimSpawnRelTicks: Float32Array;
  private aimPrefixMaxEnd: Float32Array;

  private rocketTrailsMesh: THREE.Mesh;
  private rocketTrailGeo: THREE.BufferGeometry;
  private rocketTrailMat: THREE.ShaderMaterial;
  // Per-projectile contiguous draw-range metadata (sorted by spawnTick; monotonic prefixMaxEnd fixes overlap bug)
  private projSpawnRelTicks: Float32Array;
  private projPrefixMaxEnd: Float32Array;
  private projSegStart: Uint32Array; // length = projCount + 1 (sentinel at end)

  private crossMesh: THREE.Mesh;
  private crossGeo: THREE.BufferGeometry;
  private circleMesh: THREE.Mesh;
  private circleGeo: THREE.BufferGeometry;
  private dotMesh: THREE.Points;
  private dotGeo: THREE.BufferGeometry;
  private markLineMat: THREE.ShaderMaterial;
  private markDotMat: THREE.ShaderMaterial;
  private detEndRelTicks: Float32Array; // Strictly sorted by detonation tick

  constructor(track: RunTrack, accentHex: number) {
    const runStart = track.metadata.runStartTick;
    const sample = createEmptySample();

    const aimPositions: number[] = [];
    const aimTimes: number[] = [];
    const aimSpawnTicks: number[] = [];
    const aimPrefixMax: number[] = [];

    const trailPositions: number[] = [];
    const trailTimes: number[] = [];
    const projSpawns: number[] = [];
    const projMaxEnds: number[] = [];
    const projSegStarts: number[] = [];

    interface DetRecord {
      tx: number;
      ty: number;
      tz: number;
      detRel: number;
    }
    const detRecords: DetRecord[] = [];

    const CIRCLE_SEGS = 12;
    const MARK_RADIUS = 16;

    // Sort a shallow list by spawnTick to guarantee monotonicity even on unusual demos
    const sortedProjs = [...track.projectiles].sort((a, b) => a.spawnTick - b.spawnTick);

    let runningAimMaxEnd = -Infinity;
    let runningProjMaxEnd = -Infinity;
    let totalTrailSegs = 0;

    for (const proj of sortedProjs) {
      if (proj.sampleCount === 0) continue;

      const sStart = proj.sampleOffset;
      const sEnd = sStart + proj.sampleCount - 1;

      const endX = proj.hasDetonation ? proj.detX : track.projSampleX[sEnd];
      const endY = proj.hasDetonation ? proj.detY : track.projSampleY[sEnd];
      const endZ = proj.hasDetonation ? proj.detZ : track.projSampleZ[sEnd];

      const spawnRel = proj.spawnTick - runStart;
      const lastSampleRel = track.projSampleTicks[sEnd] - runStart;
      const endRel = Math.max(spawnRel, proj.endTick - runStart, lastSampleRel);
      const flight = endRel - spawnRel;
      const lingerEnd = flight < 4 ? spawnRel + 10.5 : endRel + 1;

      // 1. Aim Line from player eye at spawnTick -> detonation/end point
      track.sampleAtDemoTick(proj.spawnTick, sample);
      if (sample.valid) {
        const eyeX = sample.originX;
        const eyeY = sample.originY;
        const eyeZ = sample.originZ + sample.viewOffsetZ;
        aimPositions.push(eyeX, eyeZ, -eyeY, endX, endZ, -endY);
        aimTimes.push(spawnRel, endRel, spawnRel, endRel);
        aimSpawnTicks.push(spawnRel);
        runningAimMaxEnd = Math.max(runningAimMaxEnd, lingerEnd);
        aimPrefixMax.push(runningAimMaxEnd);
      }

      // 2. Rocket/Projectile flight trail segments (including final stub to exact detonation point)
      const segStartForProj = totalTrailSegs;
      for (let k = sStart; k < sEnd; k++) {
        const ax = track.projSampleX[k];
        const ay = track.projSampleY[k];
        const az = track.projSampleZ[k];
        const bx = track.projSampleX[k + 1];
        const by = track.projSampleY[k + 1];
        const bz = track.projSampleZ[k + 1];
        const tA = track.projSampleTicks[k] - runStart;
        const tB = Math.max(tA + 0.01, track.projSampleTicks[k + 1] - runStart);
        trailPositions.push(ax, az, -ay, bx, bz, -by);
        trailTimes.push(tA, tB, spawnRel, endRel);
        totalTrailSegs++;
      }

      // Connect final recorded projectile sample all the way to the exact detonation point
      if (proj.hasDetonation) {
        const lx = track.projSampleX[sEnd];
        const ly = track.projSampleY[sEnd];
        const lz = track.projSampleZ[sEnd];
        const dx = endX - lx;
        const dy = endY - ly;
        const dz = endZ - lz;
        if (dx * dx + dy * dy + dz * dz > 1.0) {
          const tA = lastSampleRel;
          const tB = Math.max(tA + 0.5, endRel);
          trailPositions.push(lx, lz, -ly, endX, endZ, -endY);
          trailTimes.push(tA, tB, spawnRel, Math.max(endRel, tB));
          totalTrailSegs++;
        }
      }

      if (totalTrailSegs > segStartForProj) {
        projSegStarts.push(segStartForProj);
        projSpawns.push(spawnRel);
        runningProjMaxEnd = Math.max(runningProjMaxEnd, lingerEnd);
        projMaxEnds.push(runningProjMaxEnd);
      }

      // 3. Collect detonation mark records (sorted by detonation tick below)
      if (proj.hasDetonation) {
        detRecords.push({
          tx: endX,
          ty: endZ,
          tz: -endY,
          detRel: endRel,
        });
      }
    }
    projSegStarts.push(totalTrailSegs); // Sentinel end offset

    // Sort detonation marks strictly by detonation tick so binary search is exact on overlapping syncs/pipes
    detRecords.sort((a, b) => a.detRel - b.detRel);

    const crossPositions: number[] = [];
    const crossCenters: number[] = [];
    const crossDetT: number[] = [];

    const circlePositions: number[] = [];
    const circleCenters: number[] = [];
    const circleDetT: number[] = [];

    const dotPositions: number[] = [];
    const detTicks: number[] = [];

    const r = MARK_RADIUS;
    for (const d of detRecords) {
      const { tx, ty, tz, detRel } = d;

      // 3D XYZ cross (3 segments per detonation)
      crossPositions.push(
        tx - r, ty, tz, tx + r, ty, tz,
        tx, ty - r, tz, tx, ty + r, tz,
        tx, ty, tz - r, tx, ty, tz + r,
      );
      crossCenters.push(tx, ty, tz, tx, ty, tz, tx, ty, tz);
      crossDetT.push(detRel, detRel, detRel);

      // Horizontal + vertical circle rings (CIRCLE_SEGS * 2 = 24 segments per detonation)
      for (let c = 0; c < CIRCLE_SEGS; c++) {
        const a0 = (c / CIRCLE_SEGS) * Math.PI * 2;
        const a1 = ((c + 1) / CIRCLE_SEGS) * Math.PI * 2;
        const c0 = Math.cos(a0) * r;
        const s0 = Math.sin(a0) * r;
        const c1 = Math.cos(a1) * r;
        const s1 = Math.sin(a1) * r;
        circlePositions.push(tx + c0, ty + 1, tz + s0, tx + c1, ty + 1, tz + s1);
        circleCenters.push(tx, ty, tz);
        circleDetT.push(detRel);
        circlePositions.push(tx + c0, ty + s0, tz, tx + c1, ty + s1, tz);
        circleCenters.push(tx, ty, tz);
        circleDetT.push(detRel);
      }

      dotPositions.push(tx, ty, tz);
      detTicks.push(detRel);
    }

    this.aimSpawnRelTicks = new Float32Array(aimSpawnTicks);
    this.aimPrefixMaxEnd = new Float32Array(aimPrefixMax);

    this.projSpawnRelTicks = new Float32Array(projSpawns);
    this.projPrefixMaxEnd = new Float32Array(projMaxEnds);
    this.projSegStart = new Uint32Array(projSegStarts);

    this.detEndRelTicks = new Float32Array(detTicks);

    this.aimGeo = buildThickSegmentGeometry(aimPositions, undefined, undefined, aimTimes).geometry;
    this.aimMat = createThickLineMaterial({
      colorHex: accentHex,
      halfWidth: 1.0,
      distBoost: 0.001,
      opacity: 0.36,
      timeMode: 'aim',
    });
    this.aimLinesMesh = new THREE.Mesh(this.aimGeo, this.aimMat);
    this.aimLinesMesh.frustumCulled = false;
    this.aimLinesMesh.renderOrder = 3;

    this.rocketTrailGeo = buildThickSegmentGeometry(
      trailPositions,
      undefined,
      undefined,
      trailTimes,
    ).geometry;
    this.rocketTrailMat = createThickLineMaterial({
      colorHex: accentHex,
      halfWidth: 1.6,
      distBoost: 0.0015,
      opacity: 0.76,
      timeMode: 'trail',
    });
    this.rocketTrailsMesh = new THREE.Mesh(this.rocketTrailGeo, this.rocketTrailMat);
    this.rocketTrailsMesh.frustumCulled = false;
    this.rocketTrailsMesh.renderOrder = 3;

    this.markLineMat = createThickLineMaterial({
      colorHex: accentHex,
      halfWidth: 1.5,
      distBoost: 0.0014,
      opacity: 0.9,
      useCenterScale: true,
      timeMode: 'mark',
    });

    this.crossGeo = buildThickSegmentGeometry(
      crossPositions,
      undefined,
      crossCenters,
      undefined,
      crossDetT,
    ).geometry;
    this.crossMesh = new THREE.Mesh(this.crossGeo, this.markLineMat);
    this.crossMesh.frustumCulled = false;
    this.crossMesh.renderOrder = 4;

    this.circleGeo = buildThickSegmentGeometry(
      circlePositions,
      undefined,
      circleCenters,
      undefined,
      circleDetT,
    ).geometry;
    this.circleMesh = new THREE.Mesh(this.circleGeo, this.markLineMat);
    this.circleMesh.frustumCulled = false;
    this.circleMesh.renderOrder = 4;

    this.dotGeo = new THREE.BufferGeometry();
    this.dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(dotPositions, 3));
    this.dotGeo.setAttribute('aDetT', new THREE.Float32BufferAttribute(this.detEndRelTicks, 1));
    this.markDotMat = new THREE.ShaderMaterial({
      vertexShader: MARK_DOT_VERT,
      fragmentShader: MARK_DOT_FRAG,
      uniforms: {
        uTint: { value: new THREE.Color(accentHex) },
        uOpacity: { value: 0.92 },
        uPointSize: { value: 11.0 },
        uNow: { value: 0.0 },
        uLeadOnly: { value: 1.0 },
        uWinMin: { value: -1e9 },
        uLinger: { value: 100.0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.dotMesh = new THREE.Points(this.dotGeo, this.markDotMat);
    this.dotMesh.frustumCulled = false;
    this.dotMesh.renderOrder = 4;

    this.group.add(
      this.aimLinesMesh,
      this.rocketTrailsMesh,
      this.crossMesh,
      this.circleMesh,
      this.dotMesh,
    );
  }

  setColor(colorHex: number): void {
    const col = new THREE.Color(colorHex);
    this.aimMat.uniforms.uTint.value.copy(col);
    this.rocketTrailMat.uniforms.uTint.value.copy(col);
    this.markLineMat.uniforms.uTint.value.copy(col);
    this.markDotMat.uniforms.uTint.value.copy(col);
  }

  update(cfg: ShotMarksConfig, currentRelTick: number, tickRate: number): void {
    if (cfg.windowMode === 'none') {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    const tw = Math.max(0.3, Math.min(6.0, cfg.tracerWidth));
    const to = Math.max(0.1, Math.min(1.0, cfg.tracerOpacity));
    const ms = Math.max(0.4, Math.min(5.0, cfg.markScale));
    const boostMult = cfg.distanceBoost ? Math.sqrt(tw) : 0.0;
    const leadFlag = cfg.leadOnly ? 1.0 : 0.0;
    const lingerTicks = Math.max(8, Math.min(600, cfg.markLingerSec * tickRate));
    const winMin = cfg.windowMode === '10s' ? currentRelTick - tickRate * 10.0 : -1e9;

    this.aimMat.uniforms.uHalfWidth.value = 1.0 * tw;
    this.aimMat.uniforms.uDistBoost.value = 0.0011 * boostMult;
    this.aimMat.uniforms.uOpacity.value = Math.min(1.0, to * (cfg.leadOnly ? 0.65 : 0.52));
    this.aimMat.uniforms.uNow.value = currentRelTick;
    this.aimMat.uniforms.uLeadOnly.value = leadFlag;
    this.aimMat.uniforms.uWinMin.value = winMin;
    this.aimMat.uniforms.uLinger.value = lingerTicks;

    this.rocketTrailMat.uniforms.uHalfWidth.value = 1.6 * tw;
    this.rocketTrailMat.uniforms.uDistBoost.value = 0.0016 * boostMult;
    this.rocketTrailMat.uniforms.uOpacity.value = to;
    this.rocketTrailMat.uniforms.uNow.value = currentRelTick;
    this.rocketTrailMat.uniforms.uLeadOnly.value = leadFlag;
    this.rocketTrailMat.uniforms.uWinMin.value = winMin;
    this.rocketTrailMat.uniforms.uLinger.value = lingerTicks;

    this.markLineMat.uniforms.uHalfWidth.value = 1.45 * Math.max(0.8, Math.sqrt(ms * tw));
    this.markLineMat.uniforms.uDistBoost.value = 0.0014 * (cfg.distanceBoost ? Math.sqrt(ms) : 0.0);
    this.markLineMat.uniforms.uMarkScale.value = ms;
    this.markLineMat.uniforms.uOpacity.value = Math.min(1.0, to * 1.15);
    this.markLineMat.uniforms.uNow.value = currentRelTick;
    this.markLineMat.uniforms.uLeadOnly.value = leadFlag;
    this.markLineMat.uniforms.uWinMin.value = winMin;
    this.markLineMat.uniforms.uLinger.value = lingerTicks;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.markDotMat.uniforms.uPointSize.value = Math.round(11 * ms * dpr);
    this.markDotMat.uniforms.uOpacity.value = Math.min(1.0, to * 1.15);
    this.markDotMat.uniforms.uNow.value = currentRelTick;
    this.markDotMat.uniforms.uLeadOnly.value = leadFlag;
    this.markDotMat.uniforms.uWinMin.value = winMin;
    this.markDotMat.uniforms.uLinger.value = lingerTicks;

    const wantDepthTest = !cfg.xray;
    if (this.aimMat.depthTest !== wantDepthTest) {
      this.aimMat.depthTest = wantDepthTest;
      this.aimMat.needsUpdate = true;
      this.rocketTrailMat.depthTest = wantDepthTest;
      this.rocketTrailMat.needsUpdate = true;
      this.markLineMat.depthTest = wantDepthTest;
      this.markLineMat.needsUpdate = true;
      this.markDotMat.depthTest = wantDepthTest;
      this.markDotMat.needsUpdate = true;
      const ro = cfg.xray ? 13 : 3;
      this.aimLinesMesh.renderOrder = ro;
      this.rocketTrailsMesh.renderOrder = ro;
      this.crossMesh.renderOrder = ro + 1;
      this.circleMesh.renderOrder = ro + 1;
      this.dotMesh.renderOrder = ro + 1;
    }

    // 1. Aim lines (6 indices per segment)
    this.aimLinesMesh.visible = cfg.showAimLines && this.aimSpawnRelTicks.length > 0;
    if (this.aimLinesMesh.visible) {
      const s = cfg.leadOnly
        ? lowerBound(this.aimPrefixMaxEnd, currentRelTick)
        : lowerBound(this.aimSpawnRelTicks, winMin);
      const e = upperBound(this.aimSpawnRelTicks, currentRelTick);
      this.aimGeo.setDrawRange(s * 6, Math.max(0, e - s) * 6);
    }

    // 2. Rocket flight trails (monotonic per-projectile range, exact GPU per-segment clip)
    this.rocketTrailsMesh.visible = cfg.showRocketTrails && this.projSpawnRelTicks.length > 0;
    if (this.rocketTrailsMesh.visible) {
      const pLo = lowerBound(this.projPrefixMaxEnd, cfg.leadOnly ? currentRelTick : winMin);
      const pHi = upperBound(this.projSpawnRelTicks, currentRelTick);
      const segLo = this.projSegStart[pLo] ?? 0;
      const segHi = this.projSegStart[pHi] ?? segLo;
      this.rocketTrailGeo.setDrawRange(segLo * 6, Math.max(0, segHi - segLo) * 6);
    }

    // 3. Explosion marks (sorted by endTick)
    const showMarks = cfg.showExplosionMarks && this.detEndRelTicks.length > 0;
    this.crossMesh.visible = showMarks && cfg.markStyle === 'cross';
    this.circleMesh.visible = showMarks && cfg.markStyle === 'circle';
    this.dotMesh.visible = showMarks && cfg.markStyle === 'dot';

    if (showMarks) {
      const markMin = cfg.leadOnly ? currentRelTick - lingerTicks : winMin;
      const s = lowerBound(this.detEndRelTicks, markMin);
      const e = upperBound(this.detEndRelTicks, currentRelTick);
      const count = Math.max(0, e - s);
      if (cfg.markStyle === 'cross') {
        this.crossGeo.setDrawRange(s * 18, count * 18);
      } else if (cfg.markStyle === 'circle') {
        this.circleGeo.setDrawRange(s * 144, count * 144);
      } else {
        this.dotGeo.setDrawRange(s, count);
      }
    }
  }

  dispose(): void {
    this.aimGeo.dispose();
    this.aimMat.dispose();
    this.rocketTrailGeo.dispose();
    this.rocketTrailMat.dispose();
    this.crossGeo.dispose();
    this.circleGeo.dispose();
    this.dotGeo.dispose();
    this.markLineMat.dispose();
    this.markDotMat.dispose();
  }
}

function lowerBound(arr: Float32Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound(arr: Float32Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
