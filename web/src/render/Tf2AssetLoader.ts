import { weaponUniforms } from './WeaponSurface';
import { trackRenderAsset } from '../engine/ExportReadiness';
import * as THREE from 'three';
import {
  createSharedLightingUniforms,
  MAX_DYNAMIC_LIGHTS,
  SharedLightingUniforms,
} from './DynamicLights';

export const MAX_SHADER_BONES = 96;

export type Tf2ModelKey =
  | 'soldier'
  | 'soldier_blu'
  | 'demo'
  | 'demo_blu'
  | 'pov_rocketlauncher' | 'pov_stickybomb' | 'pov_grenadelauncher'
  | 'rocketlauncher'
  | 'original'
  | 'stickybomb'
  | 'grenadelauncher'
  | 'w_rocket'
  | 'w_stickybomb'
  | 'w_stickybomb_blu'
  | 'w_pipe'
  | 'w_pipe_blu';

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

    vec4 wp = modelMatrix * localPos;
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * localNorm);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TF2_GHOST_FRAG = /* glsl */ `
  ${weaponUniforms}
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uTime;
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

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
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
    #ifndef KEEP_BODY_NORMAL
      if (!gl_FrontFacing) n = -n;
    #endif
    vec3 sunDir = normalize(vec3(0.45, 0.82, 0.36));
    float ndl = max(dot(n, sunDir), 0.0);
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

    if (uStandardMode > 0.5) {
      // Authentic TF2 Valve Half-Lambert wrapped diffuse + cool sky fill + crisp neutral rim (linear -> sRGB!)
      float halfLambert = dot(n, sunDir) * 0.5 + 0.5;
      halfLambert = halfLambert * halfLambert;
      vec3 keyLight = vec3(1.04, 1.00, 0.94) * (halfLambert * 0.82);
      vec3 ambientLight = mix(vec3(0.28, 0.31, 0.38), vec3(0.56, 0.61, 0.70), hemi);
      float rimTerm = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0) * smoothstep(-0.2, 0.75, n.y);
      vec3 rimCol = mix(texLin, vec3(0.85, 0.91, 1.0), 0.45) * (rimTerm * 0.28);
      vec3 litLin = (texLin * (ambientLight + keyLight + dynLight) + rimCol) * uExposure;
      vec3 mapped = uEnhanced > 0.5 ? acesFilmic(litLin) : clamp(litLin, 0.0, 1.0);
      gl_FragColor = vec4(linearToSrgb(mapped), texAlpha);
      return;
    }

    vec3 light = mix(vec3(0.45, 0.48, 0.56), vec3(0.95, 0.96, 1.0), hemi) * 0.76 + vec3(ndl * 0.34);
    vec3 texRgb = texLin * (light + dynLight * 0.65);
    float fresnel = pow(1.0 - abs(dot(n, viewDir)), 1.9);
    float rimAmount = clamp(fresnel * uRimGlow, 0.0, 1.0);
    float scan = 0.94 + 0.06 * sin(vWorldPos.y * 0.5 - uTime * 4.0);

    vec3 finalLin;
    float alpha;
    if (uFlatChams > 0.5) {
      // High-visibility vibrant solid/glow chams for far-distance & race readability
      vec3 shadedChams = uColor * (0.70 + hemi * 0.34 + ndl * 0.24);
      vec3 withTex = mix(shadedChams, texRgb * 1.15, (1.0 - uTintStrength) * 0.38);
      finalLin = mix(withTex, min(vec3(1.2), uColor * 1.35 + vec3(0.32)), rimAmount * 0.85);
      alpha = (0.76 + rimAmount * 0.24) * uOpacity * distFade;
    } else {
      // Blend iconic TF2 class/cosmetic texture with customizable slot tint & Fresnel rim halo
      float tintMix = clamp(uTintStrength + rimAmount * 0.65, 0.0, 0.92);
      vec3 tinted = mix(texRgb, uColor * 1.15, tintMix);
      finalLin = mix(tinted, vec3(1.0), rimAmount * 0.32);
      alpha = (0.62 + rimAmount * 0.34) * uOpacity * distFade * scan;
    }

    gl_FragColor = vec4(linearToSrgb(clamp(finalLin, 0.0, 1.0)), clamp(alpha * texAlpha, 0.0, 0.98));
  }
`;

const TF2_XRAY_CHAMS_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uTime;
  uniform float uRimGlow;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.0001);

    float distFade = smoothstep(uFadeNear, uFadeFar, dist);
    if (distFade <= 0.01) {
      discard;
    }

    vec3 n = normalize(vWorldNormal);
    float fresnel = pow(1.0 - abs(dot(n, viewDir)), 1.65);
    float rim = clamp(fresnel * max(0.5, uRimGlow), 0.0, 1.0);
    float scan = 0.88 + 0.12 * sin(vWorldPos.y * 0.55 - uTime * 5.0);

    vec3 col = mix(uColor * 0.82, min(vec3(1.0), uColor * 1.35 + vec3(0.38)), rim * 0.78);
    float alpha = (0.28 + rim * 0.52) * uOpacity * distFade * scan;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
  }
`;

const TF2_VM_VERT = /* glsl */ `
  #ifdef WEAPON_SURFACE
    varying float vSweep;
  #endif
  varying vec2 vUv;
  varying vec3 vViewNormal;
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
      mat4 skin = uBones[int(skinIndex.x)] * skinWeight.x + uBones[int(skinIndex.y)] * skinWeight.y
                + uBones[int(skinIndex.z)] * skinWeight.z + uBones[int(skinIndex.w)] * skinWeight.w;
      p = skin * p;
      n = mat3(skin) * n;
    #endif
    vViewNormal = normalize(normalMatrix * n);
    #ifdef WEAPON_SURFACE
      vSweep = -(modelViewMatrix * p).z * .032;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * p;
    #ifdef POV_BONES
      // Separate weapon lens; keep the hands inside narrow split-screen panes.
      gl_Position.xy *= min(2.60 / projectionMatrix[1][1], 1.96 / projectionMatrix[0][0]);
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
  varying vec2 vUv;
  varying vec3 vViewNormal;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec3 n = normalize(vViewNormal);
    float keyLight = max(dot(n, normalize(vec3(0.35, 0.75, 0.6))), 0.0);
    float fillLight = max(dot(n, normalize(vec3(-0.5, 0.2, 0.4))), 0.0);
    float rim = pow(1.0 - abs(n.z), 2.5);
    vec3 shade = vec3(0.38) + vec3(keyLight * 0.68 + fillLight * 0.24 + rim * 0.18);
    // uMap is SRGBColorSpace -> already linear; encode back to sRGB cleanly!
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
): THREE.ShaderMaterial[] {
  const lighting = sharedLighting ?? createSharedLightingUniforms();
  const color = new THREE.Color(colorHex);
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
        uOpacity: { value: initialOpacity },
        uFadeNear: { value: fadeNear },
        uFadeFar: { value: fadeFar },
        uTime: { value: 0.0 },
        uTintStrength: { value: tintStrength },
        uRimGlow: { value: rimGlow },
        uFlatChams: { value: flatChams ? 1.0 : 0.0 },
        uStandardMode: { value: standardMode ? 1.0 : 0.0 },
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
      transparent: !standardMode || useTexAlpha,
      depthWrite: standardMode ? !useTexAlpha : true,
      depthFunc: THREE.LessEqualDepth,
      blending: standardMode && isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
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
  colorHex: number,
  initialOpacity: number,
  fadeNear: number,
  fadeFar: number,
  boneMatrices: THREE.Matrix4[],
  useSkin: boolean,
  rimGlow = 0.72,
  doubleSided = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: TF2_GHOST_VERT,
    fragmentShader: TF2_XRAY_CHAMS_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: initialOpacity },
      uFadeNear: { value: fadeNear },
      uFadeFar: { value: fadeFar },
      uTime: { value: 0.0 },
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
      },
      side: THREE.DoubleSide,
    });
  });
}

const TF2_PROJ_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TF2_PROJ_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uStandardMode;
  uniform float uEnhanced;
  uniform float uExposure;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec3 n = normalize(vWorldNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 sunDir = normalize(vec3(0.45, 0.82, 0.36));
    float halfLambert = dot(n, sunDir) * 0.5 + 0.5;
    halfLambert = halfLambert * halfLambert;
    float hemi = n.y * 0.5 + 0.5;
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4);

    // uMap uses SRGBColorSpace -> already linear RGB
    vec3 texLin = texture2D(uMap, vUv).rgb;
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
        uOpacity: { value: 1.0 },
        uStandardMode: { value: standardMode ? 1.0 : 0.0 },
        uEnhanced: lighting.uEnhanced,
        uExposure: lighting.uExposure,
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
