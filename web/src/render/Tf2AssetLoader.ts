import { weaponUniforms } from './WeaponSurface';
import { trackRenderAsset } from '../engine/ExportReadiness';
import * as THREE from 'three';
import {
  createSharedLightingUniforms,
  MAX_DYNAMIC_LIGHTS,
  SharedLightingUniforms,
} from './DynamicLights';
import {
  DEFAULT_CHAMS_ANIM_SPEED,
  DEFAULT_CHAMS_COLOR2,
  DEFAULT_CHAMS_PATTERN_SCALE,
  DEFAULT_CHAMS_XRAY_OPACITY,
} from './ChamsStyles';

export const MAX_SHADER_BONES = 96;

export type Tf2ModelKey =
  | 'soldier'
  | 'soldier_blu'
  | 'demo'
  | 'demo_blu'
  | 'pov_soldier_arms'
  | 'pov_demo_arms'
  | 'pov_rocketlauncher'
  | 'pov_stickybomb'
  | 'pov_grenadelauncher'
  | 'rocketlauncher'
  | 'original'
  | 'rocketjumper'
  | 'cowmangler'
  | 'cowmangler_blu'
  | 'beggars'
  | 'directhit'
  | 'blackbox'
  | 'libertylauncher'
  | 'airstrike'
  | 'shotgun'
  | 'reserveshooter'
  | 'panicattack'
  | 'shovel'
  | 'marketgardener'
  | 'stickybomb'
  | 'stickyjumper'
  | 'scottishresistance'
  | 'quickiebomb'
  | 'grenadelauncher'
  | 'ironbomber'
  | 'loosecannon'
  | 'lochnload'
  | 'bottle'
  | 'w_rocket'
  | 'w_airstrike_rocket'
  | 'w_stickybomb'
  | 'w_stickybomb_blu'
  | 'w_pipe'
  | 'w_pipe_blu'
  | 'w_cannonball';

export interface StandaloneModelMaterialFlags {
  noCull: boolean;
  alphaTest: boolean;
  alphaTestReference: number;
  translucent: boolean;
  additive: boolean;
}

interface StandaloneModelMaterial {
  id: number;
  name: string;
  textureUrl: string | null;
  fallbackColor: [number, number, number];
  noCull?: boolean;
  alphaTest?: boolean;
  alphaTestReference?: number;
  translucent?: boolean;
  additive?: boolean;
}

export interface StandaloneMeshGroup {
  materialId: number;
  bodypartName: string;
  indexOffset: number;
  indexCount: number;
}

interface StandaloneBoneManifest {
  name: string;
  parent: number;
  pos: [number, number, number];
  quat: [number, number, number, number];
  poseToBone: number[];
}

export interface StandaloneAnimClip {
  name: string;
  fps: number;
  frameCount: number;
  floatOffset: number;
}

interface StandaloneModelManifest {
  version: number;
  key: string;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  vertexCount: number;
  indexCount: number;
  materials: StandaloneModelMaterial[];
  meshGroups: StandaloneMeshGroup[];
  bones?: StandaloneBoneManifest[];
  animations?: StandaloneAnimClip[];
  animationsUrl?: string | null;
  hideBodygroups?: string[];
}

export interface ModelBoneInfo {
  name: string;
  lowerName: string;
  parent: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  restLocalMat: THREE.Matrix4;
  poseToBoneMat: THREE.Matrix4;
}

export interface LoadedTf2Model {
  key: string;
  geometry: THREE.BufferGeometry;
  meshGroups: StandaloneMeshGroup[];
  textures: (THREE.Texture | null)[];
  materialNames: string[];
  fallbackColors: [number, number, number][];
  materialFlags: StandaloneModelMaterialFlags[];
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  hasSkin: boolean;
  bones: ModelBoneInfo[];
  boneNameToIndex: Map<string, number>;
  animations: Map<string, StandaloneAnimClip>;
  animFloats: Float32Array | null;
  animBoneCount: number;
  hideBodygroups: string[];
  hasHideBodygroupsMeta: boolean;
}

const modelCache = new Map<string, Promise<LoadedTf2Model | null>>();
let tf2AssetsAvailablePromise: Promise<boolean> | null = null;

export function checkTf2AssetsAvailable(): Promise<boolean> {
  if (!tf2AssetsAvailablePromise) {
    tf2AssetsAvailablePromise = fetch('/api/tf2/assets/status')
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((d) => Boolean(d?.available))
      .catch(() => false);
  }
  return tf2AssetsAvailablePromise;
}

function makeSolidTexture(rgb: [number, number, number]): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([rgb[0], rgb[1], rgb[2], 255]), 1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function poseToBoneToMatrix4(p: number[]): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  if (p.length >= 12) {
    // Source poseToBone is row-major 3x4; THREE.Matrix4.set takes row-major arguments!
    m.set(
      p[0], p[1], p[2], p[3],
      p[4], p[5], p[6], p[7],
      p[8], p[9], p[10], p[11],
      0, 0, 0, 1,
    );
  }
  return m;
}

async function fetchAndDecodeModelBundle(
  manifestUrl: string,
): Promise<LoadedTf2Model | null> {
  try {
    const ok = await checkTf2AssetsAvailable();
    if (!ok) return null;

    const manResp = await fetch(manifestUrl, { cache: 'no-cache' });
    if (!manResp.ok) return null;
    const manifest = (await manResp.json()) as StandaloneModelManifest;
    const vq = `v=${manifest.version}&m=${manifest.materials.length}`;

    const geoResp = await fetch(
      `/api/tf2/models/${encodeURIComponent(manifest.key)}/geometry.bin?${vq}`,
      { cache: 'no-cache' },
    );
    if (!geoResp.ok) return null;
    const geoBuf = await geoResp.arrayBuffer();
    const view = new DataView(geoBuf);
    const magic = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3),
    );
    if (magic !== 'SYNP') return null;

    const version = view.getUint32(4, true);
    const vertexCount = view.getUint32(8, true);
    const indexCount = view.getUint32(12, true);
    const hasSkin = version >= 2 ? view.getUint32(16, true) === 1 : false;
    let off = version >= 2 ? 20 : 16;

    const positions = new Float32Array(geoBuf.slice(off, off + vertexCount * 3 * 4));
    off += vertexCount * 3 * 4;
    const normals = new Float32Array(geoBuf.slice(off, off + vertexCount * 3 * 4));
    off += vertexCount * 3 * 4;
    const uvs = new Float32Array(geoBuf.slice(off, off + vertexCount * 2 * 4));
    off += vertexCount * 2 * 4;

    let skinIndicesFloat: Float32Array | null = null;
    let skinWeightsFloat: Float32Array | null = null;
    if (hasSkin) {
      const rawIdx = new Uint8Array(geoBuf, off, vertexCount * 4);
      off += vertexCount * 4;
      skinIndicesFloat = new Float32Array(vertexCount * 4);
      for (let i = 0; i < rawIdx.length; i++) {
        skinIndicesFloat[i] = rawIdx[i];
      }
      skinWeightsFloat = new Float32Array(geoBuf.slice(off, off + vertexCount * 4 * 4));
      off += vertexCount * 4 * 4;
    }

    const indices = new Uint32Array(geoBuf.slice(off, off + indexCount * 4));

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (skinIndicesFloat && skinWeightsFloat) {
      geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndicesFloat, 4));
      geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeightsFloat, 4));
    } else {
      // Dummy identity skinning attributes so shader always binds valid attributes
      const dummyIdx = new Float32Array(vertexCount * 4);
      const dummyWt = new Float32Array(vertexCount * 4);
      for (let i = 0; i < vertexCount; i++) dummyWt[i * 4] = 1.0;
      geometry.setAttribute('skinIndex', new THREE.BufferAttribute(dummyIdx, 4));
      geometry.setAttribute('skinWeight', new THREE.BufferAttribute(dummyWt, 4));
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    for (const grp of manifest.meshGroups) {
      geometry.addGroup(grp.indexOffset, grp.indexCount, grp.materialId);
    }
    geometry.computeBoundingSphere();

    // Parse skeleton bones
    const bones: ModelBoneInfo[] = [];
    const boneNameToIndex = new Map<string, number>();
    const oneScale = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < (manifest.bones?.length ?? 0); i++) {
      const b = manifest.bones![i];
      const pos = new THREE.Vector3(b.pos[0], b.pos[1], b.pos[2]);
      const quat = new THREE.Quaternion(b.quat[0], b.quat[1], b.quat[2], b.quat[3]).normalize();
      const restLocalMat = new THREE.Matrix4().compose(pos, quat, oneScale);
      const poseToBoneMat = poseToBoneToMatrix4(b.poseToBone);
      const lowerName = b.name.toLowerCase();
      bones.push({
        name: b.name,
        lowerName,
        parent: b.parent,
        pos,
        quat,
        restLocalMat,
        poseToBoneMat,
      });
      if (!boneNameToIndex.has(lowerName)) {
        boneNameToIndex.set(lowerName, i);
      }
    }

    // Load animations.bin if present (soldier / demo)
    const animations = new Map<string, StandaloneAnimClip>();
    let animFloats: Float32Array | null = null;
    let animBoneCount = 0;
    if (manifest.animationsUrl && manifest.animations && manifest.animations.length > 0) {
      try {
        const aResp = await fetch(manifest.animationsUrl);
        if (aResp.ok) {
          const aBuf = await aResp.arrayBuffer();
          const av = new DataView(aBuf);
          const amagic = String.fromCharCode(
            av.getUint8(0),
            av.getUint8(1),
            av.getUint8(2),
            av.getUint8(3),
          );
          if (amagic === 'SYNA') {
            animBoneCount = av.getUint32(8, true);
            animFloats = new Float32Array(aBuf.slice(12));
            for (const clip of manifest.animations) {
              animations.set(clip.name, clip);
            }
          }
        }
      } catch {
        // Animations unavailable; falls back cleanly to rest pose
      }
    }

    const texLoader = new THREE.TextureLoader();
    const textures = await Promise.all(
      manifest.materials.map(
        (m) =>
          new Promise<THREE.Texture | null>((resolve) => {
            if (!m.textureUrl) {
              resolve(makeSolidTexture(m.fallbackColor));
              return;
            }
            const texUrl = m.textureUrl.includes('?')
              ? `${m.textureUrl}&${vq}`
              : `${m.textureUrl}?${vq}`;
            texLoader.load(
              texUrl,
              (tex) => {
                tex.flipY = false;
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
                tex.colorSpace = THREE.SRGBColorSpace;
                tex.anisotropy = 4;
                tex.needsUpdate = true;
                resolve(tex);
              },
              undefined,
              () => resolve(makeSolidTexture(m.fallbackColor)),
            );
          }),
      ),
    );

    return {
      key: manifest.key,
      geometry,
      meshGroups: manifest.meshGroups,
      textures,
      materialNames: manifest.materials.map(m => m.name),
      fallbackColors: manifest.materials.map((m) => m.fallbackColor),
      materialFlags: manifest.materials.map((m) => ({
        noCull: Boolean(m.noCull),
        alphaTest: Boolean(m.alphaTest),
        alphaTestReference:
          typeof m.alphaTestReference === 'number' && m.alphaTestReference > 0
            ? m.alphaTestReference
            : m.alphaTest
              ? 0.5
              : 0,
        translucent: Boolean(m.translucent),
        additive: Boolean(m.additive),
      })),
      boundsMin: manifest.boundsMin,
      boundsMax: manifest.boundsMax,
      hasSkin,
      bones,
      boneNameToIndex,
      animations,
      animFloats,
      animBoneCount,
      hideBodygroups: Array.isArray(manifest.hideBodygroups)
        ? manifest.hideBodygroups.map((s) => s.toLowerCase())
        : [],
      hasHideBodygroupsMeta: Array.isArray(manifest.hideBodygroups),
    };
  } catch {
    return null;
  }
}

/**
 * Loads and caches a stock TF2 player or weapon model (`soldier`, `demo`, `rocketlauncher`, etc.).
 */
export function loadTf2Model(key: Tf2ModelKey): Promise<LoadedTf2Model | null> {
  const cacheKey = `stock:${key}`;
  const cached = modelCache.get(cacheKey);
  if (cached) return cached;

  const promise = trackRenderAsset(fetchAndDecodeModelBundle(`/api/tf2/models/${encodeURIComponent(key)}/manifest`));
  modelCache.set(cacheKey, promise);
  return promise;
}

/**
 * Loads and caches any TF2 wearable cosmetic `.mdl` (hat, misc, Gunboats, Mantreads, etc.)
 * compiled on demand from the user's local Steam TF2 VPKs.
 */
export function loadTf2CosmeticModel(
  modelPath: string,
  skin = 0,
  itemDef = 0,
  playerClass = 'soldier',
): Promise<LoadedTf2Model | null> {
  const clean = modelPath.trim().replace(/\\/g, '/').toLowerCase();
  if ((!clean || !clean.endsWith('.mdl')) && itemDef <= 0) return Promise.resolve(null);
  const cacheKey = `cosmetic:${clean}|${skin}|${itemDef}|${playerClass}`;
  const cached = modelCache.get(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams();
  if (clean) params.set('path', clean);
  params.set('skin', String(skin));
  if (itemDef > 0) params.set('itemDef', String(itemDef));
  if (playerClass) params.set('class', playerClass);
  const url = `/api/tf2/cosmetic/manifest?${params.toString()}`;
  const promise = trackRenderAsset(fetchAndDecodeModelBundle(url));
  modelCache.set(cacheKey, promise);
  return promise;
}

export function createIdentityBoneMatrices(): THREE.Matrix4[] {
  const arr: THREE.Matrix4[] = [];
  for (let i = 0; i < MAX_SHADER_BONES; i++) {
    arr.push(new THREE.Matrix4());
  }
  return arr;
}

export interface Tf2ChamsMaterialOptions {
  chamsStyleIndex?: number;
  secondaryColorHex?: string | number;
  animSpeed?: number;
  patternScale?: number;
}

/**
 * Shared procedural GLSL Chams shader library implementing all 20 JumpLab Chams styles
 * (`uChamsStyle` 0..19) for both GPU-skinned TF2 models/cosmetics and the Classic Silhouette fallback.
 */
export const CHAMS_GLSL_LIBRARY = /* glsl */ `
  vec3 chamsLinearToSrgb(vec3 c) {
    return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  }

  vec3 chamsSrgbToLinear(vec3 c) {
    return pow(max(c, vec3(0.0)), vec3(2.2));
  }

  vec3 chamsSoftBloom(vec3 c) {
    vec3 a = max(c, vec3(0.0));
    float excess = dot(max(a - vec3(1.0), vec3(0.0)), vec3(0.28, 0.38, 0.24));
    a += vec3(excess * 0.24);
    vec3 over = max(a - vec3(0.76), vec3(0.0));
    return min(a, vec3(0.76)) + over / (over + vec3(0.24)) * 0.24;
  }

  vec3 chamsHsvToLinear(vec3 c) {
    vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
    vec3 srgb = c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
    return chamsSrgbToLinear(srgb);
  }

  float chamsHash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  vec2 chamsHash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float chamsHash31(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  float chamsNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = chamsHash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = chamsHash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = chamsHash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = chamsHash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = chamsHash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = chamsHash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = chamsHash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = chamsHash31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  float chamsFbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    v += a * chamsNoise3(p); p = p * 2.03 + vec3(13.1, 7.7, 5.3); a *= 0.5;
    v += a * chamsNoise3(p); p = p * 2.02 + vec3(4.9, 19.3, 11.7); a *= 0.5;
    v += a * chamsNoise3(p);
    return v;
  }

  vec3 chamsTriplanarWeights(vec3 n) {
    vec3 w = pow(max(abs(n), vec3(0.0001)), vec3(4.0));
    return w / max(w.x + w.y + w.z, 0.0001);
  }

  // Returns vec2(minCellDist, cellEdgeDist)
  vec2 chamsVoronoi(vec2 p, float t) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float md = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = chamsHash22(n + g);
        o = 0.5 + 0.40 * sin(t + 6.28318 * o);
        vec2 r = g + o - f;
        float d = length(r);
        if (d < md) {
          md2 = md;
          md = d;
        } else if (d < md2) {
          md2 = d;
        }
      }
    }
    return vec2(md, md2 - md);
  }

  // Returns vec3(edgeDist 0..0.5, cellHash 0..1, centerDist)
  vec3 chamsHexGrid(vec2 p) {
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = vec2(0.5, 0.8660254);
    vec2 a = mod(p, r) - h;
    vec2 b = mod(p - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    vec2 id = p - gv;
    vec2 ag = abs(gv);
    float hexDist = max(dot(ag, vec2(0.5, 0.8660254)), ag.x);
    float edgeDist = 0.5 - hexDist;
    float cellHash = chamsHash21(floor(id * 2.0 + 0.5));
    return vec3(edgeDist, cellHash, length(gv));
  }

  // Seamless Truchet PCB traces + glowing solder via pads + travelling data packet
  vec3 chamsCircuit2D(vec2 p, float t, float aa) {
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    float rnd = chamsHash21(id);
    float rnd2 = chamsHash21(id + vec2(41.7, 19.3));

    vec2 ft = f;
    if (rnd > 0.5) ft.x = -ft.x;
    float d1 = abs(ft.y - ft.x - 0.5) * 0.70710678;
    float d2 = abs(ft.x - ft.y - 0.5) * 0.70710678;
    float dTrace = min(d1, d2);

    if (rnd2 > 0.62) {
      float dBus = min(abs(f.x), abs(f.y));
      dTrace = min(dTrace, dBus + 0.015);
    }

    float w = 0.055 + aa * 0.65;
    float traceMask = 1.0 - smoothstep(w * 0.25, w, dTrace);

    vec2 padPos = vec2(rnd > 0.5 ? -0.25 : 0.25, rnd2 > 0.5 ? 0.25 : -0.25);
    float dPad = length(f - padPos);
    float padRing = (1.0 - smoothstep(0.06, 0.11 + aa * 0.5, dPad)) * smoothstep(0.025, 0.055, dPad);
    float padDot = (1.0 - smoothstep(0.02, 0.075 + aa * 0.4, dPad)) * step(0.42, rnd2);
    float nodeMask = clamp(padRing + padDot, 0.0, 1.0);

    float packetPhase = fract((p.y * 0.35 + p.x * 0.22) - t * 0.55 + floor(rnd * 3.0) * 0.33);
    float pd = (packetPhase - 0.5) * 8.5;
    float pulse = exp(-(pd * pd)) * 1.25;
    float nodeBlink = 0.5 + 0.5 * sin(t * 4.2 + rnd2 * 6.28318);
    return vec3(traceMask, nodeMask, pulse + nodeMask * nodeBlink * 0.65);
  }

  vec3 chamsStarLayer(vec2 p, float t, vec3 tint) {
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    vec2 rnd = chamsHash22(id);
    float present = step(0.52, rnd.x);
    vec2 offset = (rnd - 0.5) * 0.68;
    float d = length(f - offset);
    float core = 1.0 - smoothstep(0.01, 0.085, d);
    float halo = exp(-d * d * 48.0) * 0.55;
    float twinkle = 0.55 + 0.45 * sin(t * (2.6 + rnd.y * 4.2) + rnd.x * 62.8318);
    float bright = present * (core + halo) * twinkle * (0.45 + 0.75 * rnd.y);
    vec3 starCol = mix(vec3(0.78, 0.89, 1.0), vec3(1.0, 0.90, 0.72), fract(rnd.x * 7.3));
    starCol = mix(starCol, mix(tint, vec3(1.0), 0.55), 0.28);
    return starCol * bright;
  }

  vec3 chamsStarfield2D(vec2 p, float t, vec3 tint) {
    return chamsStarLayer(p, t, tint)
         + chamsStarLayer(p * 1.85 + vec2(31.4, 17.8), t * 1.2, tint) * 0.65;
  }

  // Unified stylized Chams evaluator (styles 1..19). Returns vec4(linearRgb, alpha).
  vec4 chamsEvaluateStyle(
    int style,
    vec3 n,
    vec3 localN,
    vec3 localPos,
    vec3 viewDir,
    vec3 localViewDir,
    float dist,
    vec3 texLin,
    vec3 dynLight,
    float hasTex,
    vec3 col1,
    vec3 col2,
    float tintStrength,
    float rimGlow,
    float opacity,
    float time,
    float animSpeed,
    float patternScale
  ) {
    vec3 sunDir = normalize(vec3(0.45, 0.82, 0.36));
    vec3 fillDir = normalize(vec3(-0.62, 0.32, -0.58));
    float ndl = max(dot(n, sunDir), 0.0);
    float halfLambert = dot(n, sunDir) * 0.5 + 0.5;
    halfLambert = halfLambert * halfLambert;
    float fillDiff = max(dot(n, fillDir), 0.0);
    float hemi = n.y * 0.5 + 0.5;
    float ndv = clamp(abs(dot(n, viewDir)), 0.0, 1.0);
    float oneMinusNdv = max(1.0 - ndv, 0.0001);
    float fresnel = pow(oneMinusNdv, 1.9);
    float rimAmt = clamp(fresnel * rimGlow, 0.0, 1.4);
    float t = time * animSpeed;
    float ps = max(0.25, patternScale);
    float aa = clamp(dist * 0.00042, 0.008, 0.14);

    float texLuma = dot(texLin, vec3(0.2126, 0.7152, 0.0722));
    float detailMod = mix(1.0, clamp(0.68 + texLuma * 0.82, 0.65, 1.25), hasTex * (1.0 - tintStrength) * 0.45);
    vec3 hKey = normalize(sunDir + viewDir);
    vec3 hFill = normalize(fillDir + viewDir);
    float ndhKey = max(dot(n, hKey), 0.0001);
    float ndhFill = max(dot(n, hFill), 0.0001);

    // 1: Ghost Tint (classic JumpLab textured ghost + Fresnel rim)
    if (style == 1) {
      if (hasTex > 0.5) {
        vec3 light = mix(vec3(0.45, 0.48, 0.56), vec3(0.95, 0.96, 1.0), hemi) * 0.76 + vec3(ndl * 0.34);
        vec3 texRgb = texLin * (light + dynLight * 0.65);
        float rimClamped = clamp(rimAmt, 0.0, 1.0);
        float scan = 0.94 + 0.06 * sin(localPos.y * 0.45 - t * 4.0);
        float tintMix = clamp(tintStrength + rimClamped * 0.65, 0.0, 0.92);
        vec3 tinted = mix(texRgb, col1 * 1.15, tintMix);
        vec3 c = mix(tinted, vec3(1.0), rimClamped * 0.32);
        float a = (0.62 + rimClamped * 0.34) * opacity * scan;
        return vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 0.98));
      } else {
        float fSil = pow(oneMinusNdv, 2.1);
        float scan = 0.90 + 0.10 * sin(localPos.y * 0.45 - t * 4.5);
        vec3 c = mix(col1 * 0.65, vec3(1.0), clamp(fSil * max(0.5, rimGlow), 0.0, 0.85) * 0.65);
        float a = (0.28 + fSil * 0.66) * opacity * scan;
        return vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 0.94));
      }
    }

    // 2: Solid (clean vibrant flat matte fill)
    if (style == 2) {
      float softForm = 0.92 + hemi * 0.12;
      vec3 base = col1 * softForm * mix(1.0, detailMod, 0.32);
      vec3 rimCol = mix(col1, vec3(1.0), 0.35);
      vec3 c = mix(base, rimCol, clamp(fresnel * rimGlow * 0.22, 0.0, 0.32));
      return vec4(clamp(c, 0.0, 1.0), clamp(0.95 * opacity, 0.0, 0.99));
    }

    // 3: Shaded (crisp 3-point clay/studio lighting + soft rim)
    if (style == 3) {
      vec3 amb = mix(vec3(0.24, 0.27, 0.35), vec3(0.56, 0.62, 0.72), hemi);
      vec3 key = vec3(1.05, 0.99, 0.92) * (halfLambert * 0.78);
      vec3 fill = vec3(0.55, 0.70, 0.95) * (fillDiff * 0.32);
      float spec = pow(ndhKey, 18.0) * 0.14;
      vec3 lit = col1 * detailMod * (amb + key + fill + dynLight * 0.45) + vec3(spec);
      vec3 rimCol = mix(col1 * 1.25, vec3(0.95, 0.98, 1.0), 0.48);
      float softRim = pow(oneMinusNdv, 2.6) * clamp(rimGlow * 0.75, 0.0, 1.0);
      vec3 c = lit + rimCol * (softRim * 0.42);
      return vec4(chamsSoftBloom(c), clamp(0.96 * opacity, 0.0, 0.99));
    }

    // 4: Glow (luminous inner core + strong Fresnel bloom; also legacy flat-glow/xray-glow)
    if (style == 4) {
      vec3 core = col1 * (0.76 + hemi * 0.32 + ndl * 0.24);
      if (hasTex > 0.5) {
        vec3 texLight = texLin * (0.60 + hemi * 0.45 + ndl * 0.25);
        core = mix(core, texLight * 1.15, (1.0 - tintStrength) * 0.14);
      }
      float bloomEdge = pow(oneMinusNdv, 1.55);
      float rStrength = clamp(bloomEdge * max(0.75, rimGlow), 0.0, 1.55);
      vec3 halo = col1 * 1.85 + vec3(0.42);
      vec3 c = mix(core, halo, clamp(rStrength * 0.82, 0.0, 1.0)) + col1 * (bloomEdge * bloomEdge * 0.70);
      float a = (0.84 + clamp(rStrength, 0.0, 1.0) * 0.16) * opacity;
      return vec4(chamsSoftBloom(c), clamp(a, 0.0, 0.99));
    }

    // 5: Glow Outline (translucent smoked dark glass core + razor-bright glowing silhouette)
    if (style == 5) {
      float spec = pow(ndhKey, 56.0) * 0.32;
      vec3 glassCore = col1 * (0.10 + hemi * 0.08) + vec3(0.015, 0.02, 0.03) + vec3(spec) * mix(col1, vec3(1.0), 0.5);
      float edgeWide = smoothstep(0.30, 0.78, oneMinusNdv);
      float edgeSharp = pow(oneMinusNdv, 3.0);
      float rimBoost = max(0.65, rimGlow);
      vec3 edgeColor = mix(col1, col2, 0.30 * smoothstep(0.2, 0.85, hemi));
      vec3 c = glassCore
             + edgeColor * (edgeWide * 1.15 * rimBoost)
             + mix(edgeColor, vec3(1.0), 0.55) * (edgeSharp * 1.35 * rimBoost);
      float a = clamp((0.20 + edgeWide * 0.55 + edgeSharp * 0.45) * opacity, 0.0, 0.98);
      return vec4(chamsSoftBloom(c), a);
    }

    // 6: Iridescent (silky thin-film chameleon interference shift by view angle)
    if (style == 6) {
      float filmPhase = oneMinusNdv * 1.08 + dot(n, vec3(0.24, 0.52, 0.30)) * 0.32 + t * 0.12;
      vec3 filmSrgb = 0.52 + 0.48 * cos(6.28318 * (filmPhase + vec3(0.0, 0.33, 0.67)));
      vec3 filmLin = chamsSrgbToLinear(clamp(filmSrgb, 0.0, 1.0));
      vec3 baseCoat = mix(col1, col2, smoothstep(0.12, 0.85, oneMinusNdv));
      vec3 chroma = mix(baseCoat, filmLin * 1.25, 0.54 + 0.34 * oneMinusNdv);
      vec3 shade = vec3(0.32 + hemi * 0.40 + halfLambert * 0.50) + dynLight * 0.3;
      float clearSpec = pow(ndhKey, 64.0) * 1.25 + pow(ndhFill, 28.0) * 0.45;
      float chromeRim = pow(oneMinusNdv, 2.2) * max(0.60, rimGlow);
      vec3 c = chroma * detailMod * shade + mix(filmLin, vec3(1.0), 0.48) * (clearSpec + chromeRim * 0.82);
      return vec4(chamsSoftBloom(c), clamp(0.96 * opacity, 0.0, 0.99));
    }

    // 7: Pearl (silky opalescent pearlescent coat with soft pastel highlights)
    if (style == 7) {
      vec3 pearlBase = mix(vec3(0.76, 0.79, 0.84), col1, 0.26 + tintStrength * 0.24);
      float opalPhase = oneMinusNdv * 1.65 + n.y * 0.42;
      vec3 opalSrgb = 0.76 + 0.24 * cos(6.28318 * (opalPhase + vec3(0.08, 0.38, 0.72)));
      vec3 opalLin = chamsSrgbToLinear(clamp(opalSrgb, 0.0, 1.0));
      vec3 pastelSheen = mix(opalLin, mix(col2, vec3(0.95, 0.92, 0.98), 0.45), 0.42);
      float wrap = dot(n, sunDir) * 0.42 + 0.58;
      vec3 body = mix(pearlBase, pastelSheen, 0.35 + oneMinusNdv * 0.52) * (0.48 + wrap * 0.48 + hemi * 0.16);
      float satinSpec = pow(ndhKey, 22.0) * 0.42 + pow(ndhFill, 14.0) * 0.18;
      float softRim = pow(oneMinusNdv, 2.2) * max(0.45, rimGlow) * 0.55;
      vec3 c = body * mix(1.0, detailMod, 0.45) + mix(pastelSheen, vec3(1.0), 0.62) * (satinSpec + softRim);
      return vec4(chamsSoftBloom(c), clamp(0.96 * opacity, 0.0, 0.99));
    }

    // 8: Glossy (mirror-slick clearcoat specular + crisp studio environment sheen)
    if (style == 8) {
      vec3 R = reflect(-viewDir, n);
      float skyT = smoothstep(-0.25, 0.85, R.y);
      vec3 envCol = mix(vec3(0.04, 0.05, 0.08), vec3(0.36, 0.50, 0.72), skyT);
      float softbox1 = smoothstep(0.45, 0.82, R.y) * smoothstep(0.05, 0.68, R.x * 0.7 + R.z * 0.7);
      float softbox2 = smoothstep(-0.15, 0.55, R.y) * smoothstep(0.52, 0.92, -R.x * 0.82 + R.z * 0.55);
      float rxStrip = R.x * 4.2 - 1.1;
      float vertStrip = exp(-(rxStrip * rxStrip)) * smoothstep(-0.3, 0.7, R.y) * 0.72;
      float horizonStrip = exp(-abs(R.y - 0.08) * 11.0) * 0.82;
      envCol += vec3(1.25, 1.28, 1.35) * (softbox1 + vertStrip)
              + vec3(0.90, 0.98, 1.20) * softbox2
              + mix(col1, vec3(1.0), 0.62) * horizonStrip;

      vec3 paint = col1 * detailMod * (0.20 + halfLambert * 0.62 + fillDiff * 0.22 + dynLight * 0.35);
      float schlick = 0.14 + 0.86 * pow(oneMinusNdv, 3.1);
      float specSharp = pow(ndhKey, 88.0) * 1.65 + pow(ndhFill, 32.0) * 0.72;
      vec3 c = mix(
        paint,
        envCol * mix(vec3(1.0), col1 * 1.30 + vec3(0.35), 0.28),
        clamp(schlick * (0.76 + rimGlow * 0.24), 0.0, 0.94)
      );
      c += vec3(1.0, 0.99, 0.97) * specSharp;
      return vec4(chamsSoftBloom(c), clamp(0.97 * opacity, 0.0, 0.99));
    }

    // 9: Latex (deep velvety dark core + razor-tight wet-rubber specular & rim)
    if (style == 9) {
      vec3 darkCore = col1 * (0.032 + halfLambert * 0.065) + vec3(0.008, 0.008, 0.014);
      float wetSpec1 = pow(ndhKey, 78.0) * 1.65;
      float wetSpec2 = pow(ndhFill, 34.0) * 0.82;
      float wetSheen = pow(ndhKey, 16.0) * 0.20;
      float tightRim = pow(oneMinusNdv, 2.55) * max(0.75, rimGlow);
      vec3 rimCol = mix(col1 * 1.65, vec3(1.0), 0.28);
      vec3 specCol = mix(col1, vec3(1.0), 0.78);
      vec3 c = darkCore * mix(1.0, detailMod, 0.30)
             + col1 * wetSheen
             + rimCol * (tightRim * 1.15)
             + specCol * (wetSpec1 + wetSpec2);
      return vec4(chamsSoftBloom(c), clamp(0.97 * opacity, 0.0, 0.99));
    }

    // 10: Water Flow (animated flowing liquid ripples + sparkling caustic highlights)
    if (style == 10) {
      vec3 wp = localPos * (0.078 * ps);
      vec3 wTri = chamsTriplanarWeights(localN);
      vec2 flow1 = vec2(t * 0.28, -t * 0.62);
      vec2 flow2 = vec2(-t * 0.36, -t * 0.44);
      float caustics = 0.0;
      float ripple = 0.0;
      if (wTri.z > 0.05) {
        vec2 uv = wp.xy;
        vec2 v1 = chamsVoronoi(uv + flow1, t * 1.15);
        float r1 = sin(uv.x * 5.2 + uv.y * 3.1 + t * 2.8) * cos(uv.y * 4.7 - t * 2.1);
        caustics += wTri.z * pow(max(1.0 - v1.y * 2.1, 0.0001), 2.6);
        ripple += wTri.z * r1;
      }
      if (wTri.x > 0.05) {
        vec2 uv = wp.zy;
        vec2 v2 = chamsVoronoi(uv + flow2, t * 1.15 + 1.7);
        float r2 = sin(uv.x * 5.2 + uv.y * 3.1 + t * 2.8) * cos(uv.y * 4.7 - t * 2.1);
        caustics += wTri.x * pow(max(1.0 - v2.y * 2.1, 0.0001), 2.6);
        ripple += wTri.x * r2;
      }
      if (wTri.y > 0.05) {
        vec2 uv = wp.xz;
        vec2 v3 = chamsVoronoi(uv + flow1 * 0.8, t * 1.15 + 3.1);
        float r3 = sin(uv.x * 4.8 + uv.y * 4.8 + t * 2.5);
        caustics += wTri.y * pow(max(1.0 - v3.y * 2.1, 0.0001), 2.6);
        ripple += wTri.y * r3;
      }
      float sparkle = pow(clamp(caustics, 0.0001, 1.0), 2.2);
      vec3 deepWater = col1 * (0.28 + hemi * 0.32 + halfLambert * 0.28);
      vec3 shallowWater = mix(col1, col2, 0.62) * (0.65 + ripple * 0.18);
      vec3 waterBody = mix(deepWater, shallowWater, clamp(0.35 + oneMinusNdv * 0.55 + ripple * 0.14, 0.0, 1.0));
      float wetSpec = pow(max(dot(normalize(n + vec3(ripple * 0.18, 0.0, ripple * 0.14)), hKey), 0.0001), 44.0) * 1.05;
      float rimW = pow(oneMinusNdv, 2.2) * max(0.55, rimGlow);
      vec3 c = waterBody * mix(1.0, detailMod, 0.35)
             + mix(col2, vec3(0.95, 0.99, 1.0), 0.45) * (caustics * 0.78 + sparkle * 0.85)
             + vec3(0.95, 0.99, 1.0) * wetSpec
             + mix(col1, col2, 0.5) * (rimW * 0.72);
      float a = (0.76 + clamp(oneMinusNdv * 0.24 + caustics * 0.18, 0.0, 0.24)) * opacity;
      return vec4(chamsSoftBloom(c), clamp(a, 0.0, 0.98));
    }

    // 11: Scanline (crisp sci-fi hologram with animated sweeping scanlines + edge glow)
    if (style == 11) {
      float yCoord = localPos.y * ps;
      float lineWave = 0.5 + 0.5 * sin(yCoord * 2.15 - t * 6.5);
      float fineLine = smoothstep(0.18 - aa, 0.76 + aa, lineWave);
      float sweepPhase = fract(yCoord * 0.015 - t * 0.32);
      float sd = (sweepPhase - 0.5) * 9.5;
      float sweepBeam = exp(-(sd * sd));
      float shimmer = 0.92 + 0.08 * sin(t * 17.0 + floor(yCoord * 0.25) * 3.7);
      float holoEdge = pow(oneMinusNdv, 1.85) * max(0.65, rimGlow);
      vec3 holoCol = mix(col1, col2, clamp(sweepBeam * 0.75 + holoEdge * 0.35, 0.0, 1.0));
      vec3 body = holoCol * (0.24 + fineLine * 0.62 + sweepBeam * 1.15) * shimmer;
      vec3 c = body + mix(holoCol, vec3(1.0), 0.48) * (holoEdge * 1.15);
      float a = (0.26 + fineLine * 0.34 + sweepBeam * 0.28 + clamp(holoEdge * 0.62, 0.0, 0.62)) * opacity;
      return vec4(chamsSoftBloom(c), clamp(a, 0.0, 0.96));
    }

    // 12: Rainbow (smooth animated HSV prism wave flowing vertically/diagonally)
    if (style == 12) {
      float diag = (localPos.y * 0.0135 + (localPos.x + localPos.z) * 0.0065) * ps;
      float hue = fract(diag - t * 0.24);
      vec3 prism = chamsHsvToLinear(vec3(hue, 0.86, 1.0));
      vec3 prismRim = chamsHsvToLinear(vec3(fract(hue + 0.14), 0.82, 1.0));
      vec3 studio = vec3(0.36 + hemi * 0.38 + halfLambert * 0.44) + dynLight * 0.28;
      float spec = pow(ndhKey, 36.0) * 0.48;
      float rimR = pow(oneMinusNdv, 2.1) * max(0.55, rimGlow);
      vec3 c = prism * detailMod * studio + prismRim * (rimR * 0.88) + vec3(1.0) * spec;
      return vec4(chamsSoftBloom(c), clamp(0.95 * opacity, 0.0, 0.99));
    }

    // 13: Neon (dark cyber core + hyper-saturated pulsing dual-tone neon edge aura)
    if (style == 13) {
      float pulse = 0.88 + 0.16 * sin(t * 3.1 - localPos.y * 0.07);
      float split = smoothstep(-0.35, 0.65, n.y + 0.28 * sin(t * 1.4 + localPos.x * 0.04));
      vec3 neonCol = mix(col1, col2, split);
      vec3 darkShell = mix(vec3(0.010, 0.012, 0.032), neonCol * 0.06, 0.45) * (0.60 + halfLambert * 0.45);
      float rimWide = pow(oneMinusNdv, 1.75) * max(0.80, rimGlow);
      float rimCore = pow(oneMinusNdv, 3.4) * max(0.85, rimGlow);
      float spec = pow(ndhKey, 52.0) * 0.40;
      vec3 c = darkShell * mix(1.0, detailMod, 0.20)
             + neonCol * (rimWide * 1.75 * pulse + spec)
             + mix(neonCol, vec3(1.0), 0.55) * (rimCore * 1.85 * pulse);
      float a = clamp((0.88 + clamp(rimWide * 0.12, 0.0, 0.12)) * opacity, 0.0, 0.99);
      return vec4(chamsSoftBloom(c), a);
    }

    // 14: Plasma (animated swirling dual-color interference plasma waves)
    if (style == 14) {
      vec3 p = localPos * (0.068 * ps);
      float warp = chamsFbm3(p * 0.85 + vec3(0.0, -t * 0.55, t * 0.32));
      vec3 q = p + vec3(warp * 2.1, -t * 0.72, warp * 1.6);
      float w1 = sin(q.x * 2.4 + q.y * 1.9 + t * 1.8);
      float w2 = cos(q.z * 2.3 - q.y * 2.1 + t * 1.5);
      float w3 = sin((q.x + q.z) * 1.7 + warp * 4.5 - t * 2.1);
      float field = (w1 + w2 + w3) * 0.3333;
      float band = 0.5 + 0.5 * field;
      float filament = pow(max(1.0 - abs(field) * 2.2, 0.0001), 2.5);
      vec3 plasmaBase = mix(col1 * 0.24, col1 * 1.15, smoothstep(0.05, 0.62, band));
      plasmaBase = mix(plasmaBase, col2 * 1.25, smoothstep(0.45, 0.95, band));
      vec3 hotCore = mix(col2, vec3(1.0, 0.97, 0.92), 0.62);
      float rimP = pow(oneMinusNdv, 2.0) * max(0.55, rimGlow);
      vec3 c = plasmaBase * (0.72 + hemi * 0.28)
             + hotCore * (filament * 1.05)
             + mix(col1, col2, band) * (rimP * 0.85);
      return vec4(chamsSoftBloom(c), clamp(0.96 * opacity, 0.0, 0.99));
    }

    // 15: Galaxy (deep 3D parallax cosmic nebula swirl + twinkling starfield + rim glow)
    if (style == 15) {
      vec3 parallaxP = localPos * (0.048 * ps) - localViewDir * (0.85 * ps);
      float neb1 = chamsFbm3(parallaxP + vec3(t * 0.08, -t * 0.10, t * 0.06));
      float neb2 = chamsFbm3(parallaxP * 1.75 + vec3(neb1 * 1.6 - t * 0.12, t * 0.09, -neb1 * 1.2));
      vec3 voidBg = vec3(0.008, 0.010, 0.032);
      vec3 nebula = mix(voidBg, col1 * 0.72, smoothstep(0.28, 0.78, neb1));
      nebula = mix(nebula, col2 * 0.95, smoothstep(0.36, 0.84, neb2) * 0.82);
      float gasCrest = pow(clamp(neb1 * neb2 * 1.9, 0.0001, 1.0), 2.4);
      nebula += mix(col1, col2, 0.5) * (gasCrest * 0.75);

      vec3 starP = localPos * (0.22 * ps) - localViewDir * (2.6 * ps);
      vec3 wTri = chamsTriplanarWeights(localN);
      vec3 stars = vec3(0.0);
      if (wTri.z > 0.05) stars += wTri.z * chamsStarfield2D(starP.xy, t, col2);
      if (wTri.x > 0.05) stars += wTri.x * chamsStarfield2D(starP.zy + vec2(17.3, 9.1), t, col2);
      if (wTri.y > 0.05) stars += wTri.y * chamsStarfield2D(starP.xz + vec2(5.7, 23.4), t, col2);

      float cosmicRim = pow(oneMinusNdv, 2.2) * max(0.60, rimGlow);
      vec3 rimCol = mix(col1, col2, 0.55) + vec3(0.22, 0.25, 0.35);
      vec3 c = nebula + stars * 1.45 + rimCol * (cosmicRim * 0.82);
      return vec4(chamsSoftBloom(c), clamp(0.98 * opacity, 0.0, 0.99));
    }

    // 16: Circuit (metallic dark shell with animated glowing PCB traces & pulsing nodes)
    if (style == 16) {
      vec3 cp = localPos * (0.14 * ps);
      vec3 wTri = chamsTriplanarWeights(localN);
      vec3 pcb = vec3(0.0);
      if (wTri.z > 0.05) pcb += wTri.z * chamsCircuit2D(cp.xy, t, aa);
      if (wTri.x > 0.05) pcb += wTri.x * chamsCircuit2D(cp.zy + vec2(11.0, 3.0), t, aa);
      if (wTri.y > 0.05) pcb += wTri.y * chamsCircuit2D(cp.xz + vec2(5.0, 19.0), t, aa);
      float traces = clamp(pcb.x, 0.0, 1.0);
      float nodes = clamp(pcb.y, 0.0, 1.0);
      float pulse = clamp(pcb.z, 0.0, 1.5);

      vec3 metalShell = (vec3(0.028, 0.036, 0.052) + col1 * 0.045) * (0.48 + hemi * 0.42 + halfLambert * 0.55);
      float metalSpec = pow(ndhKey, 42.0) * 0.36;
      vec3 traceCol = mix(col1, col2, clamp(pulse * 0.72, 0.0, 1.0));
      vec3 nodeCol = mix(col2, vec3(1.0), 0.45);
      float rimC = pow(oneMinusNdv, 2.3) * max(0.55, rimGlow);
      vec3 c = metalShell * mix(1.0, detailMod, 0.4)
             + vec3(0.75, 0.82, 0.92) * metalSpec
             + traceCol * (traces * (0.75 + pulse * 1.15))
             + nodeCol * (nodes * (0.95 + pulse * 0.95))
             + mix(col1, col2, 0.4) * (rimC * 0.72);
      return vec4(chamsSoftBloom(c), clamp(0.97 * opacity, 0.0, 0.99));
    }

    // 17: Toxic (bubbling radioactive acid veins + glowing toxic fumes rim)
    if (style == 17) {
      vec3 tp = localPos * (0.088 * ps);
      vec3 wTri = chamsTriplanarWeights(localN);
      vec2 drift = vec2(0.0, -t * 0.48);
      float veins = 0.0;
      float bubbles = 0.0;
      if (wTri.z > 0.05) {
        vec2 v = chamsVoronoi(tp.xy + drift, t * 1.35);
        veins += wTri.z * (1.0 - smoothstep(0.02, 0.24 + aa, v.y));
        bubbles += wTri.z * (1.0 - smoothstep(0.05, 0.32, v.x));
      }
      if (wTri.x > 0.05) {
        vec2 v = chamsVoronoi(tp.zy + drift + vec2(4.3, 1.7), t * 1.35 + 1.2);
        veins += wTri.x * (1.0 - smoothstep(0.02, 0.24 + aa, v.y));
        bubbles += wTri.x * (1.0 - smoothstep(0.05, 0.32, v.x));
      }
      if (wTri.y > 0.05) {
        vec2 v = chamsVoronoi(tp.xz + vec2(t * 0.2, -t * 0.2), t * 1.35 + 2.4);
        veins += wTri.y * (1.0 - smoothstep(0.02, 0.24 + aa, v.y));
        bubbles += wTri.y * (1.0 - smoothstep(0.05, 0.32, v.x));
      }
      float fumeNoise = chamsNoise3(localPos * (0.09 * ps) + vec3(0.0, -t * 1.25, 0.0));
      float acidPulse = 0.82 + 0.24 * sin(t * 3.6 + localPos.y * 0.14);
      vec3 bioCore = mix(vec3(0.012, 0.032, 0.012), col1 * 0.22, 0.65) * (0.55 + halfLambert * 0.50);
      vec3 acidVeinCol = mix(col1 * 1.1, col2 * 1.45, clamp(veins * 0.72 + acidPulse * 0.2, 0.0, 1.0));
      float fumeRim = pow(oneMinusNdv, 1.85) * max(0.65, rimGlow) * (0.62 + 0.58 * fumeNoise);
      vec3 c = bioCore * mix(1.0, detailMod, 0.35)
             + acidVeinCol * (veins * 1.15 * acidPulse)
             + mix(col2, vec3(0.95, 1.0, 0.72), 0.45) * (bubbles * bubbles * 0.62)
             + mix(col1, col2, 0.65) * (fumeRim * 0.95);
      return vec4(chamsSoftBloom(c), clamp(0.95 * opacity, 0.0, 0.99));
    }

    // 18: Glitch (animated chromatic RGB-split horizontal glitch bands + digital noise)
    if (style == 18) {
      float stepT = floor(t * 7.5);
      float bandId = floor(localPos.y * (0.28 * ps));
      float bandRnd = chamsHash21(vec2(bandId, stepT));
      float burstGate = step(0.64, chamsHash21(vec2(bandId * 0.37, floor(t * 3.5))));
      float glitchActive = step(0.55, bandRnd) * (0.45 + 0.55 * burstGate);
      float shift = (bandRnd - 0.5) * 2.2 * glitchActive;

      vec2 blockCoord = floor(vec2((localPos.x + localPos.z) * 0.35 * ps + shift * 6.0, localPos.y * 0.45 * ps));
      float blockNoise = chamsHash21(blockCoord + vec2(stepT * 0.73, 1.9));
      float staticFlash = glitchActive * step(0.72, blockNoise);

      float fineScan = 0.88 + 0.12 * sin(localPos.y * (2.6 * ps) + t * 14.0);
      float waveR = sin((localPos.x + localPos.z) * 0.16 * ps + shift * 8.0 + t * 5.0);
      float waveB = sin((localPos.x + localPos.z) * 0.16 * ps - shift * 8.0 + t * 5.0);
      vec3 cyberBase = mix(vec3(0.03, 0.035, 0.065), col1 * 0.48, 0.58 + 0.28 * halfLambert) * fineScan;

      vec3 splitLeft = col1 * (0.7 + 0.3 * waveR);
      vec3 splitRight = col2 * (0.7 + 0.3 * waveB);
      vec3 rgbTear = mix(splitLeft, splitRight, smoothstep(-0.3, 0.3, sin(localPos.y * 0.55 * ps + stepT))) * (glitchActive * 1.15);

      float rimG = pow(oneMinusNdv, 2.0) * max(0.65, rimGlow);
      vec3 rimSplit = mix(col1, col2, step(0.5, fract(bandId * 0.5 + stepT * 0.25)));
      vec3 c = cyberBase * mix(1.0, detailMod, 0.3)
             + rgbTear
             + mix(col2, vec3(1.0), 0.65) * (staticFlash * 1.05)
             + rimSplit * (rimG * 1.15);
      float a = clamp((0.84 + glitchActive * 0.12 + clamp(rimG * 0.16, 0.0, 0.16)) * opacity, 0.0, 0.99);
      return vec4(chamsSoftBloom(c), a);
    }

    // 19: Energy (glowing triplanar hex-grid energy shield pulsing across the silhouette)
    vec3 ep = localPos * (0.21 * ps);
    vec3 wTri = chamsTriplanarWeights(localN);
    float hexEdge = 0.0;
    float hexCell = 0.0;
    if (wTri.z > 0.05) {
      vec3 h = chamsHexGrid(ep.xy);
      hexEdge += wTri.z * (1.0 - smoothstep(0.015, 0.11 + aa, h.x));
      hexCell += wTri.z * h.y;
    }
    if (wTri.x > 0.05) {
      vec3 h = chamsHexGrid(ep.zy);
      hexEdge += wTri.x * (1.0 - smoothstep(0.015, 0.11 + aa, h.x));
      hexCell += wTri.x * h.y;
    }
    if (wTri.y > 0.05) {
      vec3 h = chamsHexGrid(ep.xz);
      hexEdge += wTri.y * (1.0 - smoothstep(0.015, 0.11 + aa, h.x));
      hexCell += wTri.y * h.y;
    }
    float wavePhase = fract(localPos.y * (0.014 * ps) - t * 0.42);
    float wd = (wavePhase - 0.5) * 7.5;
    float shieldWave = exp(-(wd * wd));
    float cellShimmer = 0.5 + 0.5 * sin(t * 2.8 + hexCell * 6.28318);
    float rimE = pow(oneMinusNdv, 1.85) * max(0.65, rimGlow);

    vec3 fieldCore = col1 * (0.14 + cellShimmer * 0.14 + shieldWave * 0.35);
    vec3 gridCol = mix(col1 * 1.15, col2 * 1.45, clamp(0.42 + shieldWave * 0.58, 0.0, 1.0));
    vec3 c = fieldCore
           + gridCol * (hexEdge * (0.85 + shieldWave * 1.15))
           + mix(col1, col2, 0.55) * (rimE * 1.15)
           + vec3(0.92, 0.98, 1.0) * (hexEdge * shieldWave * 0.55);
    float a = clamp((0.28 + hexEdge * 0.44 + shieldWave * 0.20 + clamp(rimE * 0.55, 0.0, 0.55)) * opacity, 0.0, 0.97);
    return vec4(chamsSoftBloom(c), a);
  }
`;

const TF2_GHOST_VERT = /* glsl */ `
  #ifdef WEAPON_SURFACE
    varying float vSweep;
  #endif
  attribute vec4 skinIndex;
  attribute vec4 skinWeight;

  uniform float uUseSkin;
  uniform mat4 uBoneMatrices[${MAX_SHADER_BONES}];

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vLocalViewDir;

  void main() {
    vUv = uv;
    vec4 localPos = vec4(position, 1.0);
    #ifdef WEAPON_SURFACE
      vSweep = position.x * .025;
    #endif
    vec3 localNorm = normal;

    if (uUseSkin > 0.5) {
      int i0 = clamp(int(skinIndex.x + 0.5), 0, ${MAX_SHADER_BONES - 1});
      int i1 = clamp(int(skinIndex.y + 0.5), 0, ${MAX_SHADER_BONES - 1});
      int i2 = clamp(int(skinIndex.z + 0.5), 0, ${MAX_SHADER_BONES - 1});
      int i3 = clamp(int(skinIndex.w + 0.5), 0, ${MAX_SHADER_BONES - 1});

      mat4 skinMat =
          uBoneMatrices[i0] * skinWeight.x +
          uBoneMatrices[i1] * skinWeight.y +
          uBoneMatrices[i2] * skinWeight.z +
          uBoneMatrices[i3] * skinWeight.w;

      localPos = skinMat * localPos;
      localNorm = normalize(mat3(skinMat) * localNorm);
    }

    vLocalPos = localPos.xyz;
    vLocalNormal = normalize(localNorm);
    vec4 wp = modelMatrix * localPos;
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * localNorm);
    vec3 worldToCam = cameraPosition - wp.xyz;
    vec3 localToCam = vec3(
      dot(modelMatrix[0].xyz, worldToCam),
      dot(modelMatrix[1].xyz, worldToCam),
      dot(modelMatrix[2].xyz, worldToCam)
    );
    vLocalViewDir = normalize(localToCam + vec3(0.00001));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TF2_GHOST_FRAG = /* glsl */ `
  ${weaponUniforms}
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform vec3 uColor2;
  uniform int uChamsStyle;
  uniform float uOpacity;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uTime;
  uniform float uAnimSpeed;
  uniform float uPatternScale;
  uniform float uTintStrength;
  uniform float uRimGlow;
  uniform float uFlatChams;
  uniform float uStandardMode;
  uniform float uEnhanced;
  uniform float uExposure;
  uniform float uAlphaTest;
  uniform float uUseTexAlpha;
  uniform int uDynLightCount;
  uniform vec4 uDynLightPos[${MAX_DYNAMIC_LIGHTS}];
  uniform vec4 uDynLightCol[${MAX_DYNAMIC_LIGHTS}];

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vLocalViewDir;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  ${CHAMS_GLSL_LIBRARY}

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.0001);

    float distFade = smoothstep(uFadeNear, uFadeFar, dist);
    if (distFade <= 0.01) {
      discard;
    }

    // uMap uses SRGBColorSpace -> already hardware-decoded linear RGB!
    vec4 texSample = texture2D(uMap, vUv);
    if (uAlphaTest > 0.001 && texSample.a < uAlphaTest) {
      discard;
    }
    vec3 texLin = texSample.rgb;
    #ifdef WEAPON_SURFACE
      texLin = weaponSurface(texLin, vUv, normalize(mat3(viewMatrix)*vWorldNormal));
    #endif
    float texAlpha = uUseTexAlpha > 0.5 ? texSample.a : 1.0;

    // Flip normal on back faces for $nocull / double-sided cosmetics (e.g. feathers, capes, brims)
    vec3 n = normalize(vWorldNormal);
    vec3 localN = normalize(vLocalNormal);
    #ifndef KEEP_BODY_NORMAL
      if (!gl_FrontFacing) {
        n = -n;
        localN = -localN;
      }
    #endif
    vec3 sunDir = normalize(vec3(0.45, 0.82, 0.36));
    float hemi = n.y * 0.5 + 0.5;

    // Dynamic rocket & explosion flash illumination on the player model
    vec3 dynLight = vec3(0.0);
    for (int i = 0; i < ${MAX_DYNAMIC_LIGHTS}; i++) {
      if (i >= uDynLightCount) break;
      vec3 toL = uDynLightPos[i].xyz - vWorldPos;
      float rad = uDynLightPos[i].w;
      float d2 = dot(toL, toL);
      if (d2 < rad * rad) {
        float d = sqrt(max(d2, 1.0));
        vec3 lDir = toL / d;
        float atten = 1.0 - d / rad;
        atten = atten * atten;
        float wrapDiff = max(dot(n, lDir), 0.0) * 0.72 + 0.28;
        dynLight += uDynLightCol[i].rgb * (uDynLightCol[i].a * atten * wrapDiff);
      }
    }

    if (uChamsStyle == 0 || uStandardMode > 0.5) {
      // Authentic TF2 Valve Half-Lambert wrapped diffuse + cool sky fill + crisp neutral rim (linear -> sRGB!)
      float halfLambert = dot(n, sunDir) * 0.5 + 0.5;
      halfLambert = halfLambert * halfLambert;
      vec3 keyLight = vec3(1.04, 1.00, 0.94) * (halfLambert * 0.82);
      vec3 ambientLight = mix(vec3(0.28, 0.31, 0.38), vec3(0.56, 0.61, 0.70), hemi);
      float rimTerm = pow(max(1.0 - max(dot(n, viewDir), 0.0), 0.0001), 3.0) * smoothstep(-0.2, 0.75, n.y);
      vec3 rimCol = mix(texLin, vec3(0.85, 0.91, 1.0), 0.45) * (rimTerm * 0.28);
      vec3 litLin = (texLin * (ambientLight + keyLight + dynLight) + rimCol) * uExposure;
      vec3 mapped = uEnhanced > 0.5 ? acesFilmic(litLin) : clamp(litLin, 0.0, 1.0);
      gl_FragColor = vec4(chamsLinearToSrgb(mapped), texAlpha);
      return;
    }

    int activeStyle = uChamsStyle;
    if (activeStyle == 1 && uFlatChams > 0.5) {
      activeStyle = 4;
    }

    vec4 chamsRes = chamsEvaluateStyle(
      activeStyle,
      n,
      localN,
      vLocalPos,
      viewDir,
      normalize(vLocalViewDir),
      dist,
      texLin,
      dynLight,
      1.0,
      uColor,
      uColor2,
      uTintStrength,
      uRimGlow,
      uOpacity,
      uTime,
      uAnimSpeed,
      uPatternScale
    );

    gl_FragColor = vec4(
      chamsLinearToSrgb(clamp(chamsRes.rgb, 0.0, 1.0)),
      clamp(chamsRes.a * distFade * texAlpha, 0.0, 0.99)
    );
  }
`;

const TF2_XRAY_CHAMS_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uXRayOpacity;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uTime;
  uniform float uAnimSpeed;
  uniform float uRimGlow;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vLocalViewDir;

  vec3 xrayLinearToSrgb(vec3 c) {
    return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  }

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.0001);

    float distFade = smoothstep(uFadeNear, uFadeFar, dist);
    if (distFade <= 0.01) {
      discard;
    }

    vec3 n = normalize(vWorldNormal);
    float ndv = clamp(abs(dot(n, viewDir)), 0.0, 1.0);
    float fresnel = pow(max(1.0 - ndv, 0.0001), 1.65);
    float rim = clamp(fresnel * max(0.65, uRimGlow), 0.0, 1.0);
    float t = uTime * uAnimSpeed;
    float scan = 0.88 + 0.12 * sin(vLocalPos.y * 0.45 - t * 4.5);

    vec3 colLin = mix(uColor * 0.72, uColor * 1.38 + vec3(0.28), rim * 0.78);
    vec3 over = max(colLin - vec3(0.76), vec3(0.0));
    colLin = min(colLin, vec3(0.76)) + over / (over + vec3(0.24)) * 0.24;

    float alpha = (0.34 + rim * 0.62) * uOpacity * uXRayOpacity * distFade * scan;
    gl_FragColor = vec4(xrayLinearToSrgb(clamp(colLin, 0.0, 1.0)), clamp(alpha, 0.0, 0.90));
  }
`;

const TF2_VM_VERT = /* glsl */ `
  #ifdef WEAPON_SURFACE
    varying float vSweep;
  #endif
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vViewPos;
  uniform float uVmFovScale;
  uniform vec3 uVmOffset;
  #ifdef POV_BONES
    attribute vec4 skinWeight;
    attribute vec4 skinIndex;
    uniform mat4 uBones[POV_BONES];
  #endif
  void main() {
    vUv = uv;
    vec4 p = vec4(position, 1.);
    vec3 n = normal;
    #ifdef POV_BONES
      int i0 = clamp(int(skinIndex.x + 0.5), 0, POV_BONES - 1);
      int i1 = clamp(int(skinIndex.y + 0.5), 0, POV_BONES - 1);
      int i2 = clamp(int(skinIndex.z + 0.5), 0, POV_BONES - 1);
      int i3 = clamp(int(skinIndex.w + 0.5), 0, POV_BONES - 1);
      mat4 skin = uBones[i0] * skinWeight.x + uBones[i1] * skinWeight.y
                + uBones[i2] * skinWeight.z + uBones[i3] * skinWeight.w;
      p = skin * p;
      n = normalize(mat3(skin) * n + vec3(0.00001));
    #endif
    vLocalPos = p.xyz;
    vLocalNormal = n;
    vec4 mvPos = modelViewMatrix * (p + vec4(uVmOffset, 0.0));
    vViewPos = mvPos.xyz;
    vViewNormal = normalize(normalMatrix * n + vec3(0.00001));
    #ifdef WEAPON_SURFACE
      vSweep = -mvPos.z * .032;
    #endif
    gl_Position = projectionMatrix * mvPos;
    #ifdef POV_BONES
      // Separate viewmodel FOV lens; keeps hands framed inside narrow split-screen panes.
      float fovScale = max(0.85, uVmFovScale);
      gl_Position.xy *= min(fovScale / max(projectionMatrix[1][1], 0.01), (fovScale * 0.75) / max(projectionMatrix[0][0], 0.01));
    #endif
    gl_Position.z = -0.999 * gl_Position.w + gl_Position.z * 0.0005;
  }
`;

const TF2_VM_FRAG = /* glsl */ `
  ${weaponUniforms}
  uniform int uFinish;
  uniform sampler2D uMap;
  uniform float uExposure;
  uniform float uEnhanced;
  // Weapon Chams Studio uniforms (0 = Standard TF2 weapon rendering)
  uniform int uChamsStyle;
  uniform vec3 uColor;
  uniform vec3 uColor2;
  uniform float uTime;
  uniform float uAnimSpeed;
  uniform float uPatternScale;
  uniform float uTintStrength;
  uniform float uRimGlow;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vViewPos;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  ${CHAMS_GLSL_LIBRARY}

  void main() {
    vec3 n = normalize(vViewNormal);
    vec3 localN = normalize(vLocalNormal);
    if (!gl_FrontFacing) {
      n = -n;
      localN = -localN;
    }
    vec3 texLin = texture2D(uMap, vUv).rgb;
    if (uFinish != 0) {
      float detail = dot(texLin, vec3(0.23,0.67,0.10));
      float band = sin(vUv.x * 62.0 + vUv.y * 24.0 + 3.0 * sin(vUv.y * 19.0));
      float edge = max(fwidth(band), 0.02);
      float stripe = smoothstep(-edge, edge, band);
      vec3 paint = uFinish == 1 ? vec3(.69,.43,.12) :
        uFinish == 2 ? mix(vec3(.12,.19,.22), vec3(.74,.84,.85), stripe) :
                       mix(vec3(.07,.055,.04), vec3(.78,.27,.055), stripe);
      texLin = mix(texLin, paint * (0.12 + 1.55 * detail), 0.82);
    }
    #ifdef WEAPON_SURFACE
      texLin = weaponSurface(texLin, vUv, n);
    #endif

    if (uChamsStyle > 0) {
      vec3 viewDir = normalize(-vViewPos + vec3(0.00001));
      float dist = max(length(vViewPos), 1.0);
      vec4 chamsRes = chamsEvaluateStyle(
        uChamsStyle,
        n,
        localN,
        vLocalPos * 2.2,
        viewDir,
        viewDir,
        dist,
        texLin,
        vec3(0.0),
        1.0,
        uColor,
        uColor2,
        uTintStrength,
        uRimGlow,
        uOpacity,
        uTime,
        uAnimSpeed,
        uPatternScale
      );
      gl_FragColor = vec4(chamsLinearToSrgb(clamp(chamsRes.rgb, 0.0, 1.0)), clamp(chamsRes.a, 0.0, 1.0));
      return;
    }

    float keyLight = max(dot(n, normalize(vec3(0.35, 0.75, 0.6))), 0.0);
    float fillLight = max(dot(n, normalize(vec3(-0.5, 0.2, 0.4))), 0.0);
    float rim = pow(1.0 - abs(n.z), 2.5);
    vec3 shade = vec3(0.38) + vec3(keyLight * 0.68 + fillLight * 0.24 + rim * 0.18);
    vec3 litLin = texLin * shade * clamp(uExposure, 0.75, 1.5);
    vec3 mapped = uEnhanced > 0.5 ? acesFilmic(litLin) : clamp(litLin, 0.0, 1.0);
    gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
  }
`;

/**
 * Builds GPU-skinned ShaderMaterials for a TF2 ghost player, bonemerged weapon, or cosmetic.
 */
export function createTf2GhostMaterials(
  model: LoadedTf2Model,
  colorHex: number,
  initialOpacity: number,
  fadeNear: number,
  fadeFar: number,
  boneMatrices: THREE.Matrix4[],
  useSkin: boolean,
  tintStrength = 0.22,
  rimGlow = 0.72,
  flatChams = false,
  standardMode = false,
  sharedLighting?: SharedLightingUniforms,
  chamsOpts?: Tf2ChamsMaterialOptions,
): THREE.ShaderMaterial[] {
  const lighting = sharedLighting ?? createSharedLightingUniforms();
  const color = new THREE.Color(colorHex);
  const color2 = new THREE.Color(chamsOpts?.secondaryColorHex ?? DEFAULT_CHAMS_COLOR2);
  const styleIdx =
    chamsOpts?.chamsStyleIndex !== undefined
      ? chamsOpts.chamsStyleIndex
      : standardMode
        ? 0
        : flatChams
          ? 4
          : 1;
  const isStd = styleIdx === 0 || standardMode;
  const animSpeed = chamsOpts?.animSpeed ?? DEFAULT_CHAMS_ANIM_SPEED;
  const patternScale = chamsOpts?.patternScale ?? DEFAULT_CHAMS_PATTERN_SCALE;

  return model.textures.map((tex, idx) => {
    const map = tex ?? makeSolidTexture(model.fallbackColors[idx] ?? [150, 150, 155]);
    const mf = model.materialFlags[idx];
    const doubleSided = Boolean(mf?.noCull || mf?.alphaTest || mf?.translucent || mf?.additive);
    const alphaTestRef = mf?.alphaTest ? (mf.alphaTestReference > 0 ? mf.alphaTestReference : 0.5) : 0.0;
    const useTexAlpha = Boolean(mf?.translucent || mf?.additive);
    const isAdditive = Boolean(mf?.additive);

    const mat = new THREE.ShaderMaterial({
      vertexShader: TF2_GHOST_VERT,
      fragmentShader: TF2_GHOST_FRAG,
      uniforms: {
        uMap: { value: map },
        uColor: { value: color.clone() },
        uColor2: { value: color2.clone() },
        uChamsStyle: { value: styleIdx },
        uOpacity: { value: initialOpacity },
        uFadeNear: { value: fadeNear },
        uFadeFar: { value: fadeFar },
        uTime: { value: 0.0 },
        uAnimSpeed: { value: animSpeed },
        uPatternScale: { value: patternScale },
        uTintStrength: { value: tintStrength },
        uRimGlow: { value: rimGlow },
        uFlatChams: { value: flatChams ? 1.0 : 0.0 },
        uStandardMode: { value: isStd ? 1.0 : 0.0 },
        uEnhanced: lighting.uEnhanced,
        uExposure: lighting.uExposure,
        uAlphaTest: { value: alphaTestRef },
        uUseTexAlpha: { value: useTexAlpha ? 1.0 : 0.0 },
        uDynLightCount: lighting.uDynLightCount,
        uDynLightPos: lighting.uDynLightPos,
        uDynLightCol: lighting.uDynLightCol,
        uUseSkin: { value: useSkin ? 1.0 : 0.0 },
        uBoneMatrices: { value: boneMatrices },
      },
      transparent: !isStd || useTexAlpha,
      depthWrite: isStd ? !useTexAlpha : true,
      depthFunc: THREE.LessEqualDepth,
      blending: isStd && isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    // Thin coat/sleeve panels can face away from the camera as the shoulder folds.
    // Keep their authored lighting and leave cosmetic alpha/culling rules alone.
    if (!doubleSided && ['soldier','soldier_blu','demo','demo_blu'].includes(model.key)) {
      mat.side = THREE.DoubleSide;
      mat.forceSinglePass = true;
      mat.defines = { KEEP_BODY_NORMAL: 1 };
    }
    mat.userData.vmtTranslucent = useTexAlpha;
    mat.userData.vmtAdditive = isAdditive;
    return mat;
  });
}

/**
 * Builds an occluded-only (`THREE.GreaterDepth`) X-Ray chams material that renders
 * ONLY pixels hidden behind map walls — giving classic two-pass TF2 demo-viewer wallhack chams!
 */
export function createTf2XRayChamsMaterial(
  colorHex: number | string,
  initialOpacity: number,
  fadeNear: number,
  fadeFar: number,
  boneMatrices: THREE.Matrix4[],
  useSkin: boolean,
  rimGlow = 0.72,
  doubleSided = false,
  xrayOpacity = DEFAULT_CHAMS_XRAY_OPACITY,
  animSpeed = DEFAULT_CHAMS_ANIM_SPEED,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: TF2_GHOST_VERT,
    fragmentShader: TF2_XRAY_CHAMS_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: initialOpacity },
      uXRayOpacity: { value: xrayOpacity },
      uFadeNear: { value: fadeNear },
      uFadeFar: { value: fadeFar },
      uTime: { value: 0.0 },
      uAnimSpeed: { value: animSpeed },
      uRimGlow: { value: rimGlow },
      uUseSkin: { value: useSkin ? 1.0 : 0.0 },
      uBoneMatrices: { value: boneMatrices },
    },
    transparent: true,
    depthTest: true,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/**
 * Builds crisp opaque view-lit materials for first-person TF2 weapon viewmodels.
 */
export function createTf2ViewmodelMaterials(
  model: LoadedTf2Model,
  sharedLighting?: SharedLightingUniforms,
): THREE.ShaderMaterial[] {
  const lighting = sharedLighting ?? createSharedLightingUniforms();
  return model.textures.map((tex, idx) => {
    const map = tex ?? makeSolidTexture(model.fallbackColors[idx] ?? [140, 142, 148]);
    return new THREE.ShaderMaterial({
      vertexShader: TF2_VM_VERT,
      fragmentShader: TF2_VM_FRAG,
      uniforms: {
        uFinish: { value: 0 },
        uMap: { value: map },
        uExposure: lighting.uExposure,
        uEnhanced: lighting.uEnhanced,
        uVmFovScale: { value: 2.6 },
        uVmOffset: { value: new THREE.Vector3(0, 0, 0) },
        uChamsStyle: { value: 0 },
        uColor: { value: new THREE.Color(0xf59e0b) },
        uColor2: { value: new THREE.Color(DEFAULT_CHAMS_COLOR2) },
        uTime: { value: 0.0 },
        uAnimSpeed: { value: DEFAULT_CHAMS_ANIM_SPEED },
        uPatternScale: { value: DEFAULT_CHAMS_PATTERN_SCALE },
        uTintStrength: { value: 0.78 },
        uRimGlow: { value: 1.05 },
        uOpacity: { value: 1.0 },
      },
      side: THREE.DoubleSide,
    });
  });
}

const TF2_PROJ_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;

  void main() {
    vUv = uv;
    vLocalPos = position;
    vLocalNormal = normalize(normal + vec3(0.00001));
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal + vec3(0.00001));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TF2_PROJ_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform vec3 uColor2;
  uniform int uChamsStyle;
  uniform float uOpacity;
  uniform float uStandardMode;
  uniform float uEnhanced;
  uniform float uExposure;
  uniform float uTime;
  uniform float uAnimSpeed;
  uniform float uPatternScale;
  uniform float uTintStrength;
  uniform float uRimGlow;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  ${CHAMS_GLSL_LIBRARY}

  void main() {
    vec3 n = normalize(vWorldNormal);
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.0001);
    vec3 sunDir = normalize(vec3(0.45, 0.82, 0.36));
    float halfLambert = dot(n, sunDir) * 0.5 + 0.5;
    halfLambert = halfLambert * halfLambert;
    float hemi = n.y * 0.5 + 0.5;
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4);

    // uMap uses SRGBColorSpace -> already linear RGB
    vec3 texLin = texture2D(uMap, vUv).rgb;

    if (uChamsStyle > 0) {
      vec3 localN = normalize(vLocalNormal);
      vec4 chamsRes = chamsEvaluateStyle(
        uChamsStyle,
        n,
        localN,
        vLocalPos * 2.5,
        viewDir,
        viewDir,
        dist,
        texLin,
        vec3(0.0),
        1.0,
        uColor,
        uColor2,
        uTintStrength,
        uRimGlow,
        uOpacity,
        uTime,
        uAnimSpeed,
        uPatternScale
      );
      gl_FragColor = vec4(chamsLinearToSrgb(clamp(chamsRes.rgb, 0.0, 1.0)), clamp(chamsRes.a, 0.0, 1.0));
      return;
    }

    vec3 keyCol = vec3(1.04, 1.00, 0.94) * (halfLambert * 0.84);
    vec3 ambCol = mix(vec3(0.32, 0.35, 0.42), vec3(0.62, 0.66, 0.74), hemi);
    vec3 litLin = texLin * (ambCol + keyCol) + mix(texLin, vec3(0.95), 0.4) * (fresnel * 0.25);

    if (uStandardMode < 0.5) {
      // Subtle runner-color tint + bright rim in Chams/Ghost mode so multi-runner projectiles stay distinct
      litLin = mix(litLin, uColor * (0.75 + halfLambert * 0.45), 0.35 + fresnel * 0.45);
    }

    litLin *= clamp(uExposure, 0.75, 1.65);
    vec3 mapped = uEnhanced > 0.5 ? acesFilmic(litLin) : clamp(litLin, 0.0, 1.0);
    gl_FragColor = vec4(pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2)), uOpacity);
  }
`;

const STICKY_OUTLINE_VERT = /* glsl */ `
  uniform float uOutlineWidth;
  uniform vec3 uBoundsCenter;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 radial = position - uBoundsCenter;
    float rLen = length(radial);
    vec3 radialDir = rLen > 0.001 ? radial / rLen : normalize(normal);
    // Blend vertex normal + radial outward vector so hard-edge spikes expand seamlessly with zero cracks
    vec3 pushDir = normalize(mix(normalize(normal), radialDir, 0.55));
    vec3 expanded = position + pushDir * uOutlineWidth;
    vec4 wp = modelMatrix * vec4(expanded, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const STICKY_OUTLINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uRainbow;
  uniform float uFresnelMode; // 0 = solid crisp hull outline, 1 = occluded X-Ray glow

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  vec3 hsv2rgb(vec3 c) {
    vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
    return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
  }

  void main() {
    float pulse = 0.88 + 0.12 * sin(uTime * 5.2);
    vec3 col;
    if (uRainbow > 0.5) {
      float hue = fract(uTime * 0.38 + (vWorldPos.x + vWorldPos.z) * 0.0008);
      col = hsv2rgb(vec3(hue, 0.92, 1.0));
    } else {
      // Convert linear THREE.Color back to bright crisp sRGB outline
      col = pow(max(uColor, vec3(0.0)), vec3(1.0 / 2.2));
    }

    float alpha = uOpacity;
    if (uFresnelMode > 0.5) {
      vec3 n = normalize(vWorldNormal);
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float fresnel = pow(1.0 - abs(dot(n, viewDir)), 1.45);
      alpha = (0.34 + fresnel * 0.62) * uOpacity;
      col = mix(col * 0.85, min(vec3(1.0), col * 1.25 + vec3(0.22)), fresnel);
    }
    gl_FragColor = vec4(min(vec3(1.0), col * 1.12 * pulse), clamp(alpha, 0.0, 1.0));
  }
`;

/**
 * Builds crisp Half-Lambert shaded materials for real TF2 projectile models
 * (`w_rocket.mdl`, `w_stickybomb.mdl`, `w_grenade_grenadelauncher.mdl`).
 */
export function createTf2ProjectileMaterials(
  model: LoadedTf2Model,
  colorHex: number,
  standardMode: boolean,
  sharedLighting?: SharedLightingUniforms,
): THREE.ShaderMaterial[] {
  const lighting = sharedLighting ?? createSharedLightingUniforms();
  const col = new THREE.Color(colorHex);
  return model.textures.map((tex, idx) => {
    const map = tex ?? makeSolidTexture(model.fallbackColors[idx] ?? [120, 124, 130]);
    const mf = model.materialFlags[idx];
    const doubleSided = Boolean(mf?.noCull || mf?.alphaTest || mf?.translucent || mf?.additive);
    return new THREE.ShaderMaterial({
      vertexShader: TF2_PROJ_VERT,
      fragmentShader: TF2_PROJ_FRAG,
      uniforms: {
        uMap: { value: map },
        uColor: { value: col.clone() },
        uColor2: { value: new THREE.Color(DEFAULT_CHAMS_COLOR2) },
        uChamsStyle: { value: 0 },
        uOpacity: { value: 1.0 },
        uStandardMode: { value: standardMode ? 1.0 : 0.0 },
        uEnhanced: lighting.uEnhanced,
        uExposure: lighting.uExposure,
        uTime: { value: 0.0 },
        uAnimSpeed: { value: DEFAULT_CHAMS_ANIM_SPEED },
        uPatternScale: { value: DEFAULT_CHAMS_PATTERN_SCALE },
        uTintStrength: { value: 0.82 },
        uRimGlow: { value: 1.08 },
      },
      transparent: true,
      depthWrite: true,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
  });
}

/**
 * JumpHUD-style inverted-hull glowing silhouette outline material for Demoman stickybombs.
 */
export function createStickyOutlineMaterial(
  colorHex: number,
  boundsCenter?: [number, number, number],
): THREE.ShaderMaterial {
  const cx = boundsCenter ? boundsCenter[0] : 0;
  const cy = boundsCenter ? boundsCenter[1] : 0;
  const cz = boundsCenter ? boundsCenter[2] : 0;
  return new THREE.ShaderMaterial({
    vertexShader: STICKY_OUTLINE_VERT,
    fragmentShader: STICKY_OUTLINE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOutlineWidth: { value: 1.35 },
      uBoundsCenter: { value: new THREE.Vector3(cx, cy, cz) },
      uOpacity: { value: 0.94 },
      uTime: { value: 0.0 },
      uRainbow: { value: 0.0 },
      uFresnelMode: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.BackSide,
  });
}

/**
 * JumpHUD occluded-only (`THREE.GreaterDepth`) X-Ray glow pass for Demoman stickybombs
 * hidden behind walls or ledges so you can see planted traps through geometry without
 * obscuring the real TF2 stickybomb texture when visible.
 */
export function createStickyXRayMaterial(
  colorHex: number,
  boundsCenter?: [number, number, number],
): THREE.ShaderMaterial {
  const cx = boundsCenter ? boundsCenter[0] : 0;
  const cy = boundsCenter ? boundsCenter[1] : 0;
  const cz = boundsCenter ? boundsCenter[2] : 0;
  return new THREE.ShaderMaterial({
    vertexShader: STICKY_OUTLINE_VERT,
    fragmentShader: STICKY_OUTLINE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOutlineWidth: { value: 1.15 },
      uBoundsCenter: { value: new THREE.Vector3(cx, cy, cz) },
      uOpacity: { value: 0.78 },
      uTime: { value: 0.0 },
      uRainbow: { value: 0.0 },
      uFresnelMode: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.GreaterDepth,
    side: THREE.FrontSide,
  });
}
