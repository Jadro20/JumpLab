import * as THREE from 'three';
import {
  createDronePose,
  type DroneTrackData,
  evaluateDroneTrack,
} from '../engine/DroneCamera';
import {
  DEFAULT_DRONE_PATH_STYLE,
  type DronePathStyle,
  type DronePin,
} from '../engine/DroneV3';

const TUBE_SIDES = 6;

function lerpColor(
  r1: number, g1: number, b1: number,
  r2: number, g2: number, b2: number,
  t: number,
  out: [number, number, number],
): void {
  const c = Math.max(0, Math.min(1, t));
  out[0] = r1 + (r2 - r1) * c;
  out[1] = g1 + (g2 - g1) * c;
  out[2] = b1 + (b2 - b1) * c;
}

function sampleSpeedColor(speed: number, out: [number, number, number]): void {
  const t = Math.max(0, Math.min(1, speed / 1400));
  if (t < 0.35) {
    lerpColor(0.13, 0.83, 0.93, 0.20, 0.83, 0.60, t / 0.35, out); // cyan -> emerald
  } else if (t < 0.7) {
    lerpColor(0.20, 0.83, 0.60, 0.96, 0.62, 0.04, (t - 0.35) / 0.35, out); // emerald -> amber
  } else {
    lerpColor(0.96, 0.62, 0.04, 0.96, 0.25, 0.37, (t - 0.7) / 0.3, out); // amber -> rose
  }
}

function sampleHeightColor(normY: number, out: [number, number, number]): void {
  const t = Math.max(0, Math.min(1, normY));
  if (t < 0.5) {
    lerpColor(0.39, 0.40, 0.95, 0.13, 0.83, 0.93, t * 2, out); // indigo -> cyan
  } else {
    lerpColor(0.13, 0.83, 0.93, 0.98, 0.75, 0.14, (t - 0.5) * 2, out); // cyan -> amber
  }
}

interface PolyPoint {
  x: number;
  y: number;
  z: number;
  speed: number;
}

/**
 * Customizable 3D Drone Flight Path visualizer:
 * - True world-space cylindrical ribbon mesh (avoids WebGL's 1px GL_LINES limit on Windows).
 * - Supports width, opacity, solid/speed/height color modes, X-ray mode, direction chevrons,
 *   and glowing 3D Drone Pin beacons with tethers to the solved path.
 */
export class DronePathVisual {
  readonly group = new THREE.Group();
  private tubeMesh: THREE.Mesh | null = null;
  private chevronMesh: THREE.InstancedMesh | null = null;
  private pinGroup = new THREE.Group();

  private lastPlan: DroneTrackData | undefined;
  private lastStyleKey = '';
  private lastPinsKey = '';
  private lastVisible = false;

  constructor(parent: THREE.Scene) {
    this.group.name = 'DronePathVisual';
    this.group.visible = false;
    this.group.add(this.pinGroup);
    parent.add(this.group);
  }

  update(
    plan: DroneTrackData | undefined,
    visible: boolean,
    style: DronePathStyle = DEFAULT_DRONE_PATH_STYLE,
    pins: DronePin[] = [],
    pinTickOffset = 0,
    tickRate = 66.666667,
  ): void {
    if (!visible || (!plan && pins.length === 0)) {
      if (this.lastVisible) {
        this.group.visible = false;
        this.lastVisible = false;
      }
      return;
    }

    this.group.visible = true;
    this.lastVisible = true;

    const styleKey = `${style.width}|${style.opacity}|${style.colorMode}|${style.color}|${style.xray ? 1 : 0}|${style.showMarkers ? 1 : 0}`;
    const pinsKey = pins
      .map((p) => `${p.id}:${p.tick}:${p.x}:${p.y}:${p.z}:${p.strength}:${p.windowSec}`)
      .join('|') + `@${pinTickOffset}`;

    const planChanged = this.lastPlan !== plan;
    const styleChanged = this.lastStyleKey !== styleKey;
    const pinsChanged = this.lastPinsKey !== pinsKey;

    if (planChanged || styleChanged) {
      this.rebuildTube(plan, style, tickRate);
    }
    if (planChanged || styleChanged || pinsChanged) {
      this.rebuildPins(plan, style, pins, pinTickOffset);
    }

    this.lastPlan = plan;
    this.lastStyleKey = styleKey;
    this.lastPinsKey = pinsKey;
  }

  private clearTube(): void {
    if (this.tubeMesh) {
      this.group.remove(this.tubeMesh);
      this.tubeMesh.geometry.dispose();
      (this.tubeMesh.material as THREE.Material).dispose();
      this.tubeMesh = null;
    }
    if (this.chevronMesh) {
      this.group.remove(this.chevronMesh);
      this.chevronMesh.geometry.dispose();
      (this.chevronMesh.material as THREE.Material).dispose();
      this.chevronMesh = null;
    }
  }

  private clearPins(): void {
    while (this.pinGroup.children.length > 0) {
      const child = this.pinGroup.children[0];
      this.pinGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    }
  }

  private rebuildTube(plan: DroneTrackData | undefined, style: DronePathStyle, rawTickRate: number): void {
    this.clearTube();
    if (!plan || plan.tickCount < 2) return;

    // 1. Sample continuous flight polylines separated by segId/flightCuts
    const chains: PolyPoint[][] = [];
    let current: PolyPoint[] = [];
    const pose = createDronePose();
    const tickRate = Math.max(1, rawTickRate || 66.666667);
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 1; i < plan.tickCount; i++) {
      const cut = plan.segId[i] !== plan.segId[i - 1] || Boolean(plan.flightCuts?.[i]);
      if (cut) {
        if (current.length >= 2) chains.push(current);
        current = [];
        continue;
      }
      const t0 = plan.ticks[i - 1];
      const span = plan.ticks[i] - t0;
      const dtSub = Math.max(0.004, (span / 3) / tickRate);
      if (current.length === 0) {
        evaluateDroneTrack(plan, t0, pose);
        current.push({ x: pose.x, y: pose.y, z: pose.z, speed: 0 });
        if (pose.y < minY) minY = pose.y;
        if (pose.y > maxY) maxY = pose.y;
      }
      for (let sub = 1; sub <= 3; sub++) {
        evaluateDroneTrack(plan, t0 + (span * sub) / 3, pose);
        const prev = current[current.length - 1];
        const dist = Math.hypot(pose.x - prev.x, pose.y - prev.y, pose.z - prev.z);
        if (dist < 1.5 && sub < 3) continue;
        const speed = dist / dtSub;
        if (current.length === 1) prev.speed = speed;
        current.push({ x: pose.x, y: pose.y, z: pose.z, speed });
        if (pose.y < minY) minY = pose.y;
        if (pose.y > maxY) maxY = pose.y;
      }
    }
    if (current.length >= 2) chains.push(current);
    if (chains.length === 0) return;

    // 2. Build one single merged 6-sided parallel-transport tube geometry
    const radius = Math.max(1.2, style.width * 0.5);
    const solidCol = new THREE.Color(style.color);
    const yRange = Math.max(64, maxY - minY);

    let totalVerts = 0;
    let totalIndices = 0;
    for (const ch of chains) {
      totalVerts += ch.length * TUBE_SIDES;
      totalIndices += (ch.length - 1) * TUBE_SIDES * 6;
    }

    const positions = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const indices = new Uint32Array(totalIndices);

    const tangent = new THREE.Vector3();
    const prevTangent = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const binormal = new THREE.Vector3();
    const rotAxis = new THREE.Vector3();
    const qStep = new THREE.Quaternion();
    const upRef = new THREE.Vector3(0, 1, 0);
    const altRef = new THREE.Vector3(1, 0, 0);
    const rgb: [number, number, number] = [0, 0, 0];

    const chevronTransforms: { pos: THREE.Vector3; dir: THREE.Vector3; color: THREE.Color }[] = [];

    let vCursor = 0;
    let iCursor = 0;

    for (const ch of chains) {
      const baseV = vCursor;
      let chainDistAccum = 0;
      let nextChevronDist = 260;

      for (let i = 0; i < ch.length; i++) {
        const p = ch[i];
        const pPrev = ch[Math.max(0, i - 1)];
        const pNext = ch[Math.min(ch.length - 1, i + 1)];
        tangent.set(pNext.x - pPrev.x, pNext.y - pPrev.y, pNext.z - pPrev.z);
        const tLen = tangent.length();
        if (tLen > 1e-4) tangent.divideScalar(tLen);
        else tangent.set(0, 0, 1);

        if (i === 0) {
          const ref = Math.abs(tangent.dot(upRef)) > 0.92 ? altRef : upRef;
          normal.crossVectors(tangent, ref).normalize();
          binormal.crossVectors(tangent, normal).normalize();
          prevTangent.copy(tangent);
        } else {
          const segDist = Math.hypot(p.x - pPrev.x, p.y - pPrev.y, p.z - pPrev.z);
          chainDistAccum += segDist;
          // Parallel-transport frame avoids pinching/twisting on vertical climbs
          rotAxis.crossVectors(prevTangent, tangent);
          const sinA = rotAxis.length();
          if (sinA > 1e-5) {
            rotAxis.divideScalar(sinA);
            const cosA = Math.max(-1, Math.min(1, prevTangent.dot(tangent)));
            qStep.setFromAxisAngle(rotAxis, Math.atan2(sinA, cosA));
            normal.applyQuaternion(qStep).normalize();
          }
          // Re-orthogonalize
          normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
          binormal.crossVectors(tangent, normal).normalize();
          prevTangent.copy(tangent);
        }

        if (style.colorMode === 'speed') {
          sampleSpeedColor(p.speed, rgb);
        } else if (style.colorMode === 'height') {
          sampleHeightColor((p.y - minY) / yRange, rgb);
        } else {
          rgb[0] = solidCol.r;
          rgb[1] = solidCol.g;
          rgb[2] = solidCol.b;
        }

        if (style.showMarkers && i > 0 && i < ch.length - 1 && chainDistAccum >= nextChevronDist) {
          nextChevronDist = chainDistAccum + 420;
          chevronTransforms.push({
            pos: new THREE.Vector3(p.x, p.y, p.z),
            dir: tangent.clone(),
            color: new THREE.Color(rgb[0], rgb[1], rgb[2]),
          });
        }

        for (let s = 0; s < TUBE_SIDES; s++) {
          const ang = (s / TUBE_SIDES) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const vx = p.x + (normal.x * ca + binormal.x * sa) * radius;
          const vy = p.y + (normal.y * ca + binormal.y * sa) * radius;
          const vz = p.z + (normal.z * ca + binormal.z * sa) * radius;

          // Subtle top-lit shading around cylinder circumference so the tube reads cleanly in 3D
          const shade = 0.78 + 0.22 * (0.5 + 0.5 * (normal.y * ca + binormal.y * sa));
          const vo = (vCursor + s) * 3;
          positions[vo] = vx;
          positions[vo + 1] = vy;
          positions[vo + 2] = vz;
          colors[vo] = Math.min(1, rgb[0] * shade);
          colors[vo + 1] = Math.min(1, rgb[1] * shade);
          colors[vo + 2] = Math.min(1, rgb[2] * shade);
        }

        if (i > 0) {
          const ringA = baseV + (i - 1) * TUBE_SIDES;
          const ringB = baseV + i * TUBE_SIDES;
          for (let s = 0; s < TUBE_SIDES; s++) {
            const sNext = (s + 1) % TUBE_SIDES;
            indices[iCursor++] = ringA + s;
            indices[iCursor++] = ringB + s;
            indices[iCursor++] = ringB + sNext;
            indices[iCursor++] = ringA + s;
            indices[iCursor++] = ringB + sNext;
            indices[iCursor++] = ringA + sNext;
          }
        }
        vCursor += TUBE_SIDES;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: style.opacity < 0.99 || style.xray,
      opacity: style.xray ? Math.min(style.opacity, 0.72) : style.opacity,
      depthTest: !style.xray,
      depthWrite: !style.xray && style.opacity >= 0.99,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    this.tubeMesh = new THREE.Mesh(geometry, material);
    this.tubeMesh.renderOrder = style.xray ? 900 : 12;
    this.tubeMesh.frustumCulled = false;
    this.group.add(this.tubeMesh);

    // 3. Instanced directional cone chevrons along the trajectory
    if (style.showMarkers && chevronTransforms.length > 0) {
      const coneR = Math.max(4.5, radius * 2.1);
      const coneH = Math.max(12, radius * 4.4);
      const coneGeo = new THREE.ConeGeometry(coneR, coneH, 6);
      // ConeGeometry points +Y by default; rotate so +Z is forward for lookAt/quaternion
      coneGeo.rotateX(Math.PI / 2);
      const coneMat = new THREE.MeshBasicMaterial({
        transparent: style.opacity < 0.99 || style.xray,
        opacity: Math.min(1, style.opacity + 0.1),
        depthTest: !style.xray,
        depthWrite: !style.xray,
        toneMapped: false,
      });
      const inst = new THREE.InstancedMesh(coneGeo, coneMat, chevronTransforms.length);
      const dummy = new THREE.Object3D();
      const zAxis = new THREE.Vector3(0, 0, 1);
      const q = new THREE.Quaternion();
      for (let k = 0; k < chevronTransforms.length; k++) {
        const c = chevronTransforms[k];
        dummy.position.copy(c.pos);
        q.setFromUnitVectors(zAxis, c.dir);
        dummy.quaternion.copy(q);
        dummy.updateMatrix();
        inst.setMatrixAt(k, dummy.matrix);
        inst.setColorAt(k, c.color);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.renderOrder = style.xray ? 905 : 14;
      inst.frustumCulled = false;
      this.chevronMesh = inst;
      this.group.add(inst);
    }
  }

  private rebuildPins(
    plan: DroneTrackData | undefined,
    style: DronePathStyle,
    pins: DronePin[],
    pinTickOffset: number,
  ): void {
    this.clearPins();
    if (!style.showMarkers || pins.length === 0) return;

    const pose = createDronePose();
    for (const pin of pins) {
      const isStrict = pin.strength === 'strict';
      const hex = isStrict ? 0xf59e0b : 0x22d3ee;

      // Glowing octahedron core at pinned camera spot
      const coreGeo = new THREE.OctahedronGeometry(14, 0);
      const coreMat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.95,
        depthTest: !style.xray,
        toneMapped: false,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.set(pin.x, pin.y, pin.z);
      core.renderOrder = style.xray ? 915 : 18;
      this.pinGroup.add(core);

      // Outer wireframe beacon ring
      const ringGeo = new THREE.TorusGeometry(24, 2.2, 6, 20);
      const ringMat = new THREE.MeshBasicMaterial({
        color: isStrict ? 0xfde68a : 0xa5f3fc,
        transparent: true,
        opacity: 0.85,
        depthTest: !style.xray,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(pin.x, pin.y, pin.z);
      ring.rotation.x = Math.PI / 2;
      ring.renderOrder = style.xray ? 916 : 19;
      this.pinGroup.add(ring);

      // Tether line from pinned target to the solved drone position at pin.tick
      if (plan && plan.tickCount >= 2) {
        const evalTick = pin.tick - pinTickOffset;
        evaluateDroneTrack(plan, evalTick, pose);
        const dist = Math.hypot(pose.x - pin.x, pose.y - pin.y, pose.z - pin.z);
        if (dist > 4) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(pin.x, pin.y, pin.z),
            new THREE.Vector3(pose.x, pose.y, pose.z),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 0.7,
            depthTest: !style.xray,
            toneMapped: false,
          });
          const tether = new THREE.Line(lineGeo, lineMat);
          tether.renderOrder = style.xray ? 914 : 17;
          this.pinGroup.add(tether);
        }
      }
    }
  }

  dispose(): void {
    this.clearTube();
    this.clearPins();
    this.group.parent?.remove(this.group);
    this.lastPlan = undefined;
    this.lastStyleKey = '';
    this.lastPinsKey = '';
    this.lastVisible = false;
  }
}
