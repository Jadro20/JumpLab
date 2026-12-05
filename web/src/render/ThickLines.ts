import * as THREE from 'three';

const THICK_LINE_VERT = /* glsl */ `
  attribute vec3 aOther;
  attribute float aSide;
  attribute vec3 aColor;
  attribute vec3 aCenter;
  attribute float aEnd;
  attribute vec2 aSegT;
  attribute vec2 aLife;
  attribute float aDetT;

  uniform float uHalfWidth;
  uniform float uDistBoost;
  uniform float uMarkScale;
  uniform float uUseCenterScale;
  uniform float uTimeMode;   // 0 = static/none, 1 = rocket trail, 2 = aim line, 3 = det mark
  uniform float uNow;
  uniform float uLeadOnly;   // 1 = lead-only (ahead of rocket), 0 = full history
  uniform float uWinMin;
  uniform float uLinger;     // detonation mark linger in ticks (lead-only mode)

  varying vec3 vColor;
  varying float vSide;
  varying float vFade;

  void main() {
    vColor = aColor;
    vSide = aSide;
    vFade = 1.0;

    vec3 pos = position;
    vec3 other = aOther;
    float markScale = uMarkScale;

    if (uTimeMode > 0.5 && uTimeMode < 1.5) {
      // Mode 1: Rocket / projectile flight trail
      vec3 A = aEnd < 0.5 ? position : aOther;
      vec3 B = aEnd < 0.5 ? aOther : position;
      float tA = aSegT.x;
      float tB = aSegT.y;
      float s = clamp((uNow - tA) / max(tB - tA, 1e-3), 0.0, 1.0);
      bool hide = false;

      if (uLeadOnly > 0.5) {
        float flight = aLife.y - aLife.x;
        float visEnd = flight < 4.0 ? aLife.x + 10.0 : aLife.y;
        hide = uNow < aLife.x || uNow > visEnd || (flight >= 4.0 && s >= 1.0);
        if (flight >= 4.0) {
          A = mix(A, B, s); // Erase flown path behind the rocket smoothly sub-tick
        } else {
          vFade = 1.0 - smoothstep(aLife.y, visEnd, uNow);
        }
      } else {
        hide = uNow < tA || tB < uWinMin;
        B = mix(A, B, s); // Full history mode: head grows smoothly sub-tick
      }

      if (hide || distance(A, B) < 0.05) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vFade = 0.0;
        return;
      }
      pos = aEnd < 0.5 ? A : B;
      other = aEnd < 0.5 ? B : A;
    } else if (uTimeMode > 1.5 && uTimeMode < 2.5) {
      // Mode 2: Aim lines (eye -> det)
      float flight = aLife.y - aLife.x;
      bool hide = false;
      if (uLeadOnly > 0.5) {
        // In lead-only mode, show a brief 10-tick flash only for point-blank shots (< 4 ticks)
        float visEnd = aLife.x + 10.0;
        hide = flight >= 4.0 || uNow < aLife.x || uNow > visEnd;
        vFade = 1.0 - smoothstep(aLife.y, visEnd, uNow);
      } else {
        hide = uNow < aLife.x || aLife.x < uWinMin;
      }
      if (hide) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vFade = 0.0;
        return;
      }
    } else if (uTimeMode > 2.5) {
      // Mode 3: Detonation impact marks (cross / circle)
      float age = uNow - aDetT;
      bool hide = false;
      if (uLeadOnly > 0.5) {
        hide = age < 0.0 || age > uLinger;
        vFade = 1.0 - smoothstep(uLinger * 0.25, uLinger, age);
        float pop = 1.0 + 0.35 * (1.0 - smoothstep(0.0, 6.0, age));
        markScale = uMarkScale * pop;
      } else {
        hide = age < 0.0 || aDetT < uWinMin;
      }
      if (hide) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vFade = 0.0;
        return;
      }
    }

    if (uUseCenterScale > 0.5) {
      pos = aCenter + (pos - aCenter) * markScale;
      other = aCenter + (other - aCenter) * markScale;
    }

    vec3 seg = other - pos;
    float segLen = length(seg);
    vec3 dir = segLen > 0.0001 ? (seg / segLen) : vec3(0.0, 1.0, 0.0);

    vec3 toCam = cameraPosition - pos;
    float camDist = length(toCam);
    vec3 viewDir = camDist > 0.0001 ? (toCam / camDist) : vec3(0.0, 0.0, 1.0);

    vec3 c = cross(dir, viewDir);
    float cLen = length(c);
    vec3 sideDir;
    if (cLen > 0.001) {
      sideDir = c / cLen;
    } else {
      vec3 fallback = abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      sideDir = normalize(cross(dir, fallback));
    }

    float halfW = uHalfWidth + camDist * uDistBoost;
    // Slight end-cap overlap seals V-notches cleanly at curved ribbon & ring joints
    float capExt = min(halfW * 0.45, segLen * 0.35);
    vec3 worldPos = pos + sideDir * (aSide * halfW) - dir * capExt;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const THICK_LINE_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uTint;
  uniform float uUseVertexColor;

  varying vec3 vColor;
  varying float vSide;
  varying float vFade;

  void main() {
    if (vFade <= 0.01) discard;
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
    if (edge <= 0.01) discard;
    vec3 baseCol = uUseVertexColor > 0.5 ? vColor : uTint;
    // Slight bright core highlight along center of ribbon for crisp readability
    float core = 1.0 - smoothstep(0.0, 0.45, abs(vSide));
    vec3 rgb = mix(baseCol, min(vec3(1.0), baseCol * 1.25 + vec3(0.12)), core * 0.45);
    gl_FragColor = vec4(rgb, clamp(uOpacity * edge * vFade, 0.0, 1.0));
  }
`;

export interface ThickSegmentBufferResult {
  geometry: THREE.BufferGeometry;
  segmentCount: number;
}

/**
 * Builds an indexed camera-facing billboarded quad-strip BufferGeometry for N line segments
 * (`6` indices / `4` vertices per segment), compatible with `geometry.setDrawRange(segStart * 6, segCount * 6)`.
 *
 * Optional time attributes:
 * - `segTimes`: 4 floats per segment `[tA, tB, spawnRel, endRel]` for GPU-clipped rocket trails & aim lines.
 * - `segDetT`: 1 float per segment `[detRel]` for detonation mark fade/linger.
 */
export function buildThickSegmentGeometry(
  segPositions: number[],
  segColors?: number[],
  segCenters?: number[],
  segTimes?: number[],
  segDetT?: number[],
): ThickSegmentBufferResult {
  const segmentCount = Math.floor(segPositions.length / 6);
  const vertCount = segmentCount * 4;

  const pos = new Float32Array(vertCount * 3);
  const other = new Float32Array(vertCount * 3);
  const side = new Float32Array(vertCount);
  const col = new Float32Array(vertCount * 3);
  const center = new Float32Array(vertCount * 3);
  const endAttr = new Float32Array(vertCount);
  const segT = new Float32Array(vertCount * 2);
  const life = new Float32Array(vertCount * 2);
  const detT = new Float32Array(vertCount);
  const indices = new Uint32Array(segmentCount * 6);

  const hasCol = Boolean(segColors && segColors.length >= segmentCount * 6);
  const hasCenter = Boolean(segCenters && segCenters.length >= segmentCount * 3);
  const hasTimes = Boolean(segTimes && segTimes.length >= segmentCount * 4);
  const hasDetT = Boolean(segDetT && segDetT.length >= segmentCount);

  for (let s = 0; s < segmentCount; s++) {
    const pOff = s * 6;
    const ax = segPositions[pOff];
    const ay = segPositions[pOff + 1];
    const az = segPositions[pOff + 2];
    const bx = segPositions[pOff + 3];
    const by = segPositions[pOff + 4];
    const bz = segPositions[pOff + 5];

    const vBase = s * 4;
    const o0 = vBase * 3;
    const o1 = (vBase + 1) * 3;
    const o2 = (vBase + 2) * 3;
    const o3 = (vBase + 3) * 3;

    // v0, v1 at A -> other = B; v2, v3 at B -> other = A (sides flipped on B so quad is untwisted)
    pos[o0] = ax; pos[o0 + 1] = ay; pos[o0 + 2] = az;
    pos[o1] = ax; pos[o1 + 1] = ay; pos[o1 + 2] = az;
    pos[o2] = bx; pos[o2 + 1] = by; pos[o2 + 2] = bz;
    pos[o3] = bx; pos[o3 + 1] = by; pos[o3 + 2] = bz;

    other[o0] = bx; other[o0 + 1] = by; other[o0 + 2] = bz;
    other[o1] = bx; other[o1 + 1] = by; other[o1 + 2] = bz;
    other[o2] = ax; other[o2 + 1] = ay; other[o2 + 2] = az;
    other[o3] = ax; other[o3 + 1] = ay; other[o3 + 2] = az;

    side[vBase] = -1;
    side[vBase + 1] = 1;
    side[vBase + 2] = -1;
    side[vBase + 3] = 1;

    endAttr[vBase] = 0;
    endAttr[vBase + 1] = 0;
    endAttr[vBase + 2] = 1;
    endAttr[vBase + 3] = 1;

    if (hasCol && segColors) {
      const ar = segColors[pOff];
      const ag = segColors[pOff + 1];
      const ab = segColors[pOff + 2];
      const br = segColors[pOff + 3];
      const bg = segColors[pOff + 4];
      const bb = segColors[pOff + 5];
      col[o0] = ar; col[o0 + 1] = ag; col[o0 + 2] = ab;
      col[o1] = ar; col[o1 + 1] = ag; col[o1 + 2] = ab;
      col[o2] = br; col[o2 + 1] = bg; col[o2 + 2] = bb;
      col[o3] = br; col[o3 + 1] = bg; col[o3 + 2] = bb;
    } else {
      col.fill(1, o0, o3 + 3);
    }

    if (hasCenter && segCenters) {
      const cOff = s * 3;
      const cx = segCenters[cOff];
      const cy = segCenters[cOff + 1];
      const cz = segCenters[cOff + 2];
      center[o0] = cx; center[o0 + 1] = cy; center[o0 + 2] = cz;
      center[o1] = cx; center[o1 + 1] = cy; center[o1 + 2] = cz;
      center[o2] = cx; center[o2 + 1] = cy; center[o2 + 2] = cz;
      center[o3] = cx; center[o3 + 1] = cy; center[o3 + 2] = cz;
    }

    if (hasTimes && segTimes) {
      const tOff = s * 4;
      const tA = segTimes[tOff];
      const tB = segTimes[tOff + 1];
      const sp = segTimes[tOff + 2];
      const en = segTimes[tOff + 3];
      const b2 = vBase * 2;
      segT[b2] = tA; segT[b2 + 1] = tB;
      segT[b2 + 2] = tA; segT[b2 + 3] = tB;
      segT[b2 + 4] = tA; segT[b2 + 5] = tB;
      segT[b2 + 6] = tA; segT[b2 + 7] = tB;

      life[b2] = sp; life[b2 + 1] = en;
      life[b2 + 2] = sp; life[b2 + 3] = en;
      life[b2 + 4] = sp; life[b2 + 5] = en;
      life[b2 + 6] = sp; life[b2 + 7] = en;
    }

    if (hasDetT && segDetT) {
      const dtVal = segDetT[s];
      detT[vBase] = dtVal;
      detT[vBase + 1] = dtVal;
      detT[vBase + 2] = dtVal;
      detT[vBase + 3] = dtVal;
    }

    const iBase = s * 6;
    indices[iBase] = vBase;
    indices[iBase + 1] = vBase + 1;
    indices[iBase + 2] = vBase + 2;
    indices[iBase + 3] = vBase;
    indices[iBase + 4] = vBase + 2;
    indices[iBase + 5] = vBase + 3;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aOther', new THREE.BufferAttribute(other, 3));
  geometry.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geometry.setAttribute('aCenter', new THREE.BufferAttribute(center, 3));
  geometry.setAttribute('aEnd', new THREE.BufferAttribute(endAttr, 1));
  geometry.setAttribute('aSegT', new THREE.BufferAttribute(segT, 2));
  geometry.setAttribute('aLife', new THREE.BufferAttribute(life, 2));
  geometry.setAttribute('aDetT', new THREE.BufferAttribute(detT, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return { geometry, segmentCount };
}

export type ThickLineTimeMode = 'none' | 'trail' | 'aim' | 'mark';

export function createThickLineMaterial(opts: {
  colorHex?: number;
  useVertexColor?: boolean;
  halfWidth?: number;
  distBoost?: number;
  opacity?: number;
  useCenterScale?: boolean;
  xray?: boolean;
  timeMode?: ThickLineTimeMode;
}): THREE.ShaderMaterial {
  const modeNum =
    opts.timeMode === 'trail' ? 1.0 : opts.timeMode === 'aim' ? 2.0 : opts.timeMode === 'mark' ? 3.0 : 0.0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: THICK_LINE_VERT,
    fragmentShader: THICK_LINE_FRAG,
    uniforms: {
      uHalfWidth: { value: opts.halfWidth ?? 1.8 },
      uDistBoost: { value: opts.distBoost ?? 0.0012 },
      uMarkScale: { value: 1.0 },
      uUseCenterScale: { value: opts.useCenterScale ? 1.0 : 0.0 },
      uOpacity: { value: opts.opacity ?? 0.85 },
      uTint: { value: new THREE.Color(opts.colorHex ?? 0xffffff) },
      uUseVertexColor: { value: opts.useVertexColor ? 1.0 : 0.0 },
      uTimeMode: { value: modeNum },
      uNow: { value: 0.0 },
      uLeadOnly: { value: 1.0 },
      uWinMin: { value: -1e9 },
      uLinger: { value: 100.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: !(opts.xray ?? false),
    side: THREE.DoubleSide,
  });
  return mat;
}
