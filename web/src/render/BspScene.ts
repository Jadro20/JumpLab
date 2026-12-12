import * as THREE from 'three';
import { beginRenderAsset } from '../engine/ExportReadiness';
import { identifyDroneBrushGroups, DroneBrushFaces } from '../engine/ReplayDoors';
import {
  createSharedLightingUniforms,
  MAX_DYNAMIC_LIGHTS,
  SharedLightingUniforms,
} from './DynamicLights';

export interface MapCheckpoint {
  name: string;
  origin: [number, number, number];
}

export interface MapMaterialManifest {
  id: number;
  name: string;
  textureUrl: string | null;
  fallbackColor: [number, number, number];
  translucent: boolean;
  alphaTest: boolean;
  noCull?: boolean;
  shaderKind?: 'standard' | 'water' | 'unlit';
}

export interface MeshGroupManifest {
  door?: number;
  materialId: number;
  indexOffset: number;
  indexCount: number;
}

export interface MapBundleManifest {
  version: number;
  mapName: string;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  lightmapWidth: number;
  lightmapHeight: number;
  hasLightmap: boolean;
  materials: MapMaterialManifest[];
  meshGroups: MeshGroupManifest[];
  vertexCount: number;
  indexCount: number;
  skyboxVertexCount?: number;
  skyboxIndexCount?: number;
  triggerVertexCount: number;
  bspSource: string;
  skyboxName?: string | null;
  skyboxUrls?: [string, string, string, string, string, string] | null;
  checkpoints?: MapCheckpoint[];
  staticPropCount?: number;
}

const SKYBOX_OCCLUDER_VERT = /* glsl */ `
  varying vec3 vWorldPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKYBOX_OCCLUDER_CUBE_FRAG = /* glsl */ `
  uniform samplerCube uSkybox;
  uniform vec3 uFallbackColor;
  uniform float uUseSkybox;

  varying vec3 vWorldPos;

  void main() {
    if (uUseSkybox > 0.5) {
      vec3 toFrag = vWorldPos - cameraPosition;
      vec3 dir = toFrag / max(length(toFrag), 1e-5);
      // Match Three.js backgroundCube sampling orientation (flipEnvMap = -1.0)
      gl_FragColor = vec4(textureCube(uSkybox, vec3(-dir.x, dir.y, dir.z)).rgb, 1.0);
    } else {
      gl_FragColor = vec4(uFallbackColor, 1.0);
    }
    #include <colorspace_fragment>
  }
`;

const SKYBOX_OCCLUDER_SOLID_FRAG = /* glsl */ `
  uniform vec3 uFallbackColor;

  void main() {
    gl_FragColor = vec4(uFallbackColor, 1.0);
    #include <colorspace_fragment>
  }
`;

const SOURCE_LIGHTMAP_VERT = /* glsl */ `
  attribute vec2 uv2;
  varying vec2 vUv;
  varying vec2 vUv2;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vUv2 = uv2;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SOURCE_LIGHTMAP_FRAG = /* glsl */ `
  uniform sampler2D uDiffuseMap;
  uniform sampler2D uLightmap;
  uniform vec3 uTint;
  uniform float uHasLightmap;
  uniform float uUseAlphaTest;
  uniform float uIsTranslucent;
  uniform float uOpacity;
  uniform float uIsUnlit;
  uniform float uIsWater;
  uniform float uFullbright;
  uniform float uEnhanced;
  uniform float uExposure;
  uniform float uAmbientLift;
  uniform float uFogEnabled;
  uniform int uDynLightCount;
  uniform vec4 uDynLightPos[${MAX_DYNAMIC_LIGHTS}];
  uniform vec4 uDynLightCol[${MAX_DYNAMIC_LIGHTS}];

  varying vec2 vUv;
  varying vec2 vUv2;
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
    vec4 tex = texture2D(uDiffuseMap, vUv);
    if (uUseAlphaTest > 0.5 && tex.a < 0.45) {
      discard;
    }
    // uDiffuseMap uses SRGBColorSpace -> WebGL2 hardware-decodes to linear RGB automatically
    vec3 albedoLin = tex.rgb * uTint;

    if (uIsUnlit > 0.5) {
      vec3 unlitLin = albedoLin * max(0.85, uExposure);
      vec3 mapped = uEnhanced > 0.5 ? acesFilmic(unlitLin) : clamp(unlitLin, 0.0, 1.0);
      float outAlpha = uIsTranslucent > 0.5 ? tex.a * uOpacity : 1.0;
      gl_FragColor = vec4(linearToSrgb(mapped), outAlpha);
      return;
    }

    vec3 n = normalize(vWorldNormal);
    vec3 toCam = cameraPosition - vWorldPos;
    float camDist = length(toCam);
    vec3 viewDir = toCam / max(camDist, 0.0001);

    // Subtle derivative-map micro-bump from texture luminance in Enhanced mode (zero extra textures!)
    if (uEnhanced > 0.5 && uIsWater < 0.5 && camDist < 2200.0) {
      vec3 dpdx = dFdx(vWorldPos);
      vec3 dpdy = dFdy(vWorldPos);
      float luma = dot(albedoLin, vec3(0.299, 0.587, 0.114));
      float dlx = dFdx(luma);
      float dly = dFdy(luma);
      vec3 r1 = cross(dpdy, n);
      vec3 r2 = cross(n, dpdx);
      float det = dot(dpdx, r1);
      if (abs(det) > 1e-4) {
        vec3 surfGrad = sign(det) * (dlx * r1 + dly * r2) / max(abs(det), 0.5);
        float gLen = length(surfGrad);
        if (gLen > 0.32) surfGrad *= 0.32 / gLen;
        float distFade = 1.0 - smoothstep(1000.0, 2200.0, camDist);
        n = normalize(n - surfGrad * (0.45 * distFade));
      }
    }

    vec3 sunDir = normalize(vec3(0.42, 0.86, 0.32));
    float ndl = max(dot(n, sunDir), 0.0);
    float halfLambert = dot(n, sunDir) * 0.5 + 0.5;
    halfLambert = halfLambert * halfLambert;
    float hemi = n.y * 0.5 + 0.5;

    // World-space sky/ground ambient bounce color
    vec3 skyBounce = mix(vec3(0.30, 0.33, 0.40), vec3(0.76, 0.81, 0.90), hemi);
    vec3 warmSun = vec3(1.04, 0.99, 0.91);

    // Accumulate real-time dynamic rocket & explosion point lights
    vec3 dynLight = vec3(0.0);
    vec3 dynSpec = vec3(0.0);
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
        float wrapDiff = max(dot(n, lDir), 0.0) * 0.78 + 0.22;
        vec3 lCol = uDynLightCol[i].rgb * (uDynLightCol[i].a * atten);
        dynLight += lCol * wrapDiff;
        if (uEnhanced > 0.5) {
          vec3 hVec = normalize(lDir + viewDir);
          float sp = pow(max(dot(n, hVec), 0.0), 24.0);
          dynSpec += lCol * (sp * 0.25);
        }
      }
    }

    // Static props encode uv2.x < -0.5 to use world-space directional + hemisphere lighting
    bool isStaticProp = vUv2.x < -0.5;
    vec3 baseLight;
    vec3 specAccum = dynSpec;

    if (uFullbright > 0.5 || uHasLightmap < 0.5 || isStaticProp) {
      if (uEnhanced > 0.5) {
        baseLight = skyBounce * 0.62 + warmSun * (halfLambert * 0.62);
      } else {
        baseLight = mix(vec3(0.50, 0.52, 0.56), vec3(0.88, 0.90, 0.94), hemi) * 0.78 + vec3(ndl * 0.28);
      }
    } else {
      // uLightmap uses SRGBColorSpace -> already linear RGB!
      vec3 lmLin = texture2D(uLightmap, vUv2).rgb;
      if (uEnhanced > 0.5) {
        // Rich Source lightmap + subtle sky/ground bounce shadow recovery + directional bump relief
        vec3 liftedLm = lmLin * 1.38 + skyBounce * (uAmbientLift * 0.45);
        float relief = 0.84 + halfLambert * 0.24 + hemi * 0.08;
        baseLight = liftedLm * relief;

        // Soft grazing Blinn-Phong sheen weighted by local lightmap illumination
        vec3 halfVec = normalize(sunDir + viewDir);
        float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
        float specPow = uIsWater > 0.5 ? 42.0 : 20.0;
        float specStr = uIsWater > 0.5 ? 0.55 : 0.16;
        float lmEnergy = clamp(dot(lmLin, vec3(0.333)) * 1.4, 0.05, 1.2);
        float spec = pow(max(dot(n, halfVec), 0.0), specPow) * (0.35 + fresnel * 0.65);
        specAccum += warmSun * (spec * specStr * lmEnergy);
      } else {
        // Clean, faithful Classic Source lightmap (properly gamma-correct!)
        baseLight = lmLin * 1.32 + vec3(uAmbientLift * 0.22);
      }
    }

    vec3 litLin = (albedoLin * (baseLight + dynLight) + specAccum) * uExposure;

    // Subtle atmospheric depth haze (toggleable in Settings)
    if (uFogEnabled > 0.5) {
      float fogFrac = smoothstep(950.0, 9500.0, camDist) * 0.38;
      vec3 fogColor = mix(vec3(0.11, 0.14, 0.19), vec3(0.19, 0.24, 0.32), clamp(viewDir.y * 0.5 + 0.5, 0.0, 1.0));
      litLin = mix(litLin, fogColor * max(0.75, uExposure * 0.85), fogFrac);
    }

    // Filmic tone mapping (Enhanced) or gentle Source highlight shoulder (Classic)
    vec3 toneMapped = uEnhanced > 0.5
      ? acesFilmic(litLin)
      : (litLin / (1.0 + max(litLin - vec3(0.92), vec3(0.0)) * 0.45));

    float outAlpha = uIsTranslucent > 0.5 ? tex.a * uOpacity : 1.0;
    gl_FragColor = vec4(linearToSrgb(toneMapped), outAlpha);
  }
`;

function createSolidTexture(rgb: [number, number, number]): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([rgb[0], rgb[1], rgb[2], 255]), 1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDevGridTexture(rgb: [number, number, number]): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, 0, size / 2, size / 2);
  ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  for (let i = 32; i < size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i + 0.5, 0);
    ctx.lineTo(i + 0.5, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i + 0.5);
    ctx.lineTo(size, i + 0.5);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface OverlayVisibility {
  showTriggers: boolean;
  showPlayerclips: boolean;
  showCheckpoints: boolean;
}

export interface BspCollisionSource {
  positions: Float32Array;
  indices: Uint32Array;
  meshGroups: MeshGroupManifest[];
  materials: MapMaterialManifest[];
  boundsMinThree: [number, number, number];
  boundsMaxThree: [number, number, number];
}

export interface LoadedBspWorld {
  manifest: MapBundleManifest;
  root: THREE.Group;
  skybox: THREE.CubeTexture | null;
  collisionSource: BspCollisionSource;
  setOpenDoors: (doors?: number[]) => void;
  setFullbright: (enabled: boolean) => void;
  setOverlayVisibility: (vis: OverlayVisibility) => void;
  dispose: () => void;
}

function makeWireframeFromSourceFloats(
  src: Float32Array,
  colorHex: number,
  opacity: number,
): THREE.LineSegments | null {
  if (src.length < 6) return null;
  const threePos = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    threePos[i] = src[i];
    threePos[i + 1] = src[i + 2];
    threePos[i + 2] = -src[i + 1];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(threePos, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthTest: true,
  });
  const segs = new THREE.LineSegments(geo, mat);
  segs.visible = false;
  segs.frustumCulled = false;
  return segs;
}

/**
 * Loads a compiled map bundle (world brushes + displacements + static props + skybox
 * + typed trigger/playerclip/checkpoint wireframes) into ONE shared GPU scene.
 */
export async function loadBspWorld(
  mapName: string,
  sharedLighting?: SharedLightingUniforms,
): Promise<LoadedBspWorld> {
  const lighting = sharedLighting ?? createSharedLightingUniforms();
  const safe = encodeURIComponent(mapName);
  const manifestResp = await fetch(`/api/maps/${safe}/bundle`, { cache: 'no-cache' });
  if (!manifestResp.ok) {
    throw new Error(`Failed loading map manifest for ${mapName}`);
  }
  const manifest = (await manifestResp.json()) as MapBundleManifest;
  const vq = `v=${manifest.version}&m=${manifest.materials.length}`;

  const [geoResp, trigResp, droneBrushes] = await Promise.all([
    fetch(`/api/maps/${safe}/geometry.bin?${vq}`, { cache: 'no-cache' }),
    fetch(`/api/maps/${safe}/triggers.bin?${vq}`, { cache: 'no-cache' }),
    fetch(`/api/maps/${safe}/drone-brushes`).then(res=>res.ok ? res.json() as Promise<DroneBrushFaces[]> : []).catch(()=>[]),
  ]);

  if (!geoResp.ok) {
    throw new Error(`Failed loading map geometry for ${mapName}`);
  }

  const geoBuf = await geoResp.arrayBuffer();
  const trigBuf = trigResp.ok ? await trigResp.arrayBuffer() : new ArrayBuffer(0);

  const view = new DataView(geoBuf);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  if (magic !== 'SYNM') {
    throw new Error(`Invalid geometry.bin magic: ${magic}`);
  }
  const vertexCount = view.getUint32(8, true);
  const indexCount = view.getUint32(12, true);

  let offset = 16;
  const srcPos = new Float32Array(geoBuf, offset, vertexCount * 3);
  offset += vertexCount * 3 * 4;
  const srcNorm = new Float32Array(geoBuf, offset, vertexCount * 3);
  offset += vertexCount * 3 * 4;
  const uv1 = new Float32Array(geoBuf, offset, vertexCount * 2);
  offset += vertexCount * 2 * 4;
  const uv2 = new Float32Array(geoBuf, offset, vertexCount * 2);
  offset += vertexCount * 2 * 4;
  const indices = new Uint32Array(geoBuf, offset, indexCount);
  offset += indexCount * 4;

  // Optional trailing SKYO skybox-occluder section (kept separate from solid/collider geometry)
  let skyPosThree: Float32Array | null = null;
  let skyIndicesCopy: Uint32Array | null = null;
  if (offset + 12 <= geoBuf.byteLength) {
    const skyMagic = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    if (skyMagic === 'SKYO') {
      const skyVertCount = view.getUint32(offset + 4, true);
      const skyIdxCount = view.getUint32(offset + 8, true);
      const skyDataStart = offset + 12;
      const skyBytesNeeded = skyVertCount * 3 * 4 + skyIdxCount * 4;
      if (
        skyVertCount > 0 &&
        skyIdxCount > 0 &&
        skyDataStart + skyBytesNeeded <= geoBuf.byteLength
      ) {
        const srcSkyPos = new Float32Array(geoBuf, skyDataStart, skyVertCount * 3);
        const rawSkyIdx = new Uint32Array(
          geoBuf,
          skyDataStart + skyVertCount * 3 * 4,
          skyIdxCount,
        );
        skyPosThree = new Float32Array(skyVertCount * 3);
        for (let i = 0; i < skyVertCount; i++) {
          const i3 = i * 3;
          skyPosThree[i3] = srcSkyPos[i3];
          skyPosThree[i3 + 1] = srcSkyPos[i3 + 2];
          skyPosThree[i3 + 2] = -srcSkyPos[i3 + 1];
        }
        skyIndicesCopy = new Uint32Array(rawSkyIdx);
      }
    }
  }

  // Convert Source (x, y, z) -> Three.js Y-up (x, z, -y)
  const posThree = new Float32Array(vertexCount * 3);
  const normThree = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    const i3 = i * 3;
    posThree[i3] = srcPos[i3];
    posThree[i3 + 1] = srcPos[i3 + 2];
    posThree[i3 + 2] = -srcPos[i3 + 1];

    normThree[i3] = srcNorm[i3];
    normThree[i3 + 1] = srcNorm[i3 + 2];
    normThree[i3 + 2] = -srcNorm[i3 + 1];
  }

  const indicesCopy = new Uint32Array(indices);
  const posAttr = new THREE.BufferAttribute(posThree, 3);
  const normAttr = new THREE.BufferAttribute(normThree, 3);
  const uvAttr = new THREE.BufferAttribute(new Float32Array(uv1), 2);
  const uv2Attr = new THREE.BufferAttribute(new Float32Array(uv2), 2);
  const indexAttr = new THREE.BufferAttribute(indicesCopy, 1);

  const opaqueGeometry = new THREE.BufferGeometry();
  opaqueGeometry.setAttribute('position', posAttr);
  opaqueGeometry.setAttribute('normal', normAttr);
  opaqueGeometry.setAttribute('uv', uvAttr);
  opaqueGeometry.setAttribute('uv2', uv2Attr);
  opaqueGeometry.setIndex(indexAttr);

  const transparentGeometry = new THREE.BufferGeometry();
  transparentGeometry.setAttribute('position', posAttr);
  transparentGeometry.setAttribute('normal', normAttr);
  transparentGeometry.setAttribute('uv', uvAttr);
  transparentGeometry.setAttribute('uv2', uv2Attr);
  transparentGeometry.setIndex(indexAttr);

  let hasTransparentGroups = false;
  for (const grp of manifest.meshGroups) {
    const m = manifest.materials[grp.materialId];
    const isTrans = Boolean(m && (m.translucent || m.shaderKind === 'water'));
    if (isTrans) {
      transparentGeometry.addGroup(grp.indexOffset, grp.indexCount, grp.materialId);
      hasTransparentGroups = true;
    } else {
      opaqueGeometry.addGroup(grp.indexOffset, grp.indexCount, grp.materialId);
    }
  }
  opaqueGeometry.computeBoundingSphere();
  if (hasTransparentGroups) {
    transparentGeometry.computeBoundingSphere();
  }

  const textureLoader = new THREE.TextureLoader();
  const ownedTextures: THREE.Texture[] = [];

  const lightmapTex = await new Promise<THREE.Texture>((resolve) => {
    textureLoader.load(
      `/api/maps/${safe}/lightmap.png?${vq}`,
      (t) => {
        t.flipY = false;
        t.wrapS = THREE.ClampToEdgeWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
        t.minFilter = THREE.LinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.colorSpace = THREE.SRGBColorSpace;
        t.generateMipmaps = false;
        resolve(t);
      },
      undefined,
      () => {
        const fallback = new THREE.DataTexture(new Uint8Array([220, 220, 220, 255]), 1, 1);
        fallback.colorSpace = THREE.SRGBColorSpace;
        fallback.needsUpdate = true;
        resolve(fallback);
      },
    );
  });
  ownedTextures.push(lightmapTex);

  // Load 6-face TF2 Skybox cubemap if available
  let skybox: THREE.CubeTexture | null = null;
  if (manifest.skyboxUrls && manifest.skyboxUrls.length === 6) {
    const bustedSkyboxUrls = manifest.skyboxUrls.map((u) =>
      u.includes('?') ? `${u}&${vq}` : `${u}?${vq}`,
    );
    skybox = await new Promise<THREE.CubeTexture | null>((resolve) => {
      const cubeLoader = new THREE.CubeTextureLoader();
      cubeLoader.load(
        bustedSkyboxUrls,
        (cube) => {
          cube.colorSpace = THREE.SRGBColorSpace;
          resolve(cube);
        },
        undefined,
        () => resolve(null),
      );
    });
  }

  const materials: THREE.ShaderMaterial[] = manifest.materials.map((m) => {
    const isWater = m.shaderKind === 'water';
    const isUnlit = m.shaderKind === 'unlit';
    const baseTex =
      isWater || isUnlit
        ? createSolidTexture(m.fallbackColor)
        : createDevGridTexture(m.fallbackColor);
    ownedTextures.push(baseTex);

    const isTranslucent = m.translucent || isWater;
    const opacity = isWater ? 0.62 : m.translucent && !m.textureUrl ? 0.65 : 1.0;

    const mat = new THREE.ShaderMaterial({
      vertexShader: SOURCE_LIGHTMAP_VERT,
      fragmentShader: SOURCE_LIGHTMAP_FRAG,
      uniforms: {
        uDiffuseMap: { value: baseTex },
        uLightmap: { value: lightmapTex },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uHasLightmap: { value: manifest.hasLightmap ? 1.0 : 0.0 },
        uUseAlphaTest: { value: m.alphaTest ? 1.0 : 0.0 },
        uIsTranslucent: { value: isTranslucent ? 1.0 : 0.0 },
        uOpacity: { value: opacity },
        uIsUnlit: { value: isUnlit ? 1.0 : 0.0 },
        uIsWater: { value: isWater ? 1.0 : 0.0 },
        uFullbright: { value: 0.0 },
        // Shared lighting uniforms (updated in O(1) across all map materials!)
        uEnhanced: lighting.uEnhanced,
        uExposure: lighting.uExposure,
        uAmbientLift: lighting.uAmbientLift,
        uFogEnabled: lighting.uFogEnabled,
        uDynLightCount: lighting.uDynLightCount,
        uDynLightPos: lighting.uDynLightPos,
        uDynLightCol: lighting.uDynLightCol,
      },
      transparent: isTranslucent,
      depthWrite: !isTranslucent,
      side: isTranslucent || m.alphaTest || m.noCull ? THREE.DoubleSide : THREE.FrontSide,
    });

    if (m.textureUrl) {
      const texUrl = m.textureUrl.includes('?')
        ? `${m.textureUrl}&${vq}`
        : `${m.textureUrl}?${vq}`;
      const loaded = beginRenderAsset();
      textureLoader.load(texUrl, (tex) => {
        loaded();
        tex.flipY = false;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        ownedTextures.push(tex);
        mat.uniforms.uDiffuseMap.value = tex;
        mat.needsUpdate = true;
      }, undefined, loaded);
    }

    return mat;
  });

  const opaqueMesh = new THREE.Mesh(opaqueGeometry, materials);
  opaqueMesh.frustumCulled = false;
  opaqueMesh.renderOrder = 0;

  const root = new THREE.Group();
  root.name = `bsp:${mapName}`;
  root.add(opaqueMesh);

  if (hasTransparentGroups) {
    const transparentMesh = new THREE.Mesh(transparentGeometry, materials);
    transparentMesh.frustumCulled = false;
    transparentMesh.renderOrder = 2;
    root.add(transparentMesh);
  }

  // Decode typed triggers.bin (SYNT v1: teleports + other triggers + playerclips)
  const triggerMeshes: THREE.LineSegments[] = [];
  const clipMeshes: THREE.LineSegments[] = [];
  const disposableObjects: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];

  // Render Source SKY/SKY2D brush faces with depthWrite=true so stacked map rooms behind open skies
  // are occluded seamlessly, while keeping them completely outside BspCollider.
  if (skyPosThree && skyIndicesCopy) {
    const skyGeo = new THREE.BufferGeometry();
    skyGeo.setAttribute('position', new THREE.BufferAttribute(skyPosThree, 3));
    skyGeo.setIndex(new THREE.BufferAttribute(skyIndicesCopy, 1));
    skyGeo.computeBoundingSphere();

    const fallbackColor = new THREE.Color(0x111318);
    const skyMat = skybox
      ? new THREE.ShaderMaterial({
          vertexShader: SKYBOX_OCCLUDER_VERT,
          fragmentShader: SKYBOX_OCCLUDER_CUBE_FRAG,
          uniforms: {
            uSkybox: { value: skybox },
            uFallbackColor: { value: fallbackColor },
            uUseSkybox: { value: 1.0 },
          },
          depthTest: true,
          depthWrite: true,
          transparent: false,
          side: THREE.FrontSide,
          toneMapped: false,
        })
      : new THREE.ShaderMaterial({
          vertexShader: SKYBOX_OCCLUDER_VERT,
          fragmentShader: SKYBOX_OCCLUDER_SOLID_FRAG,
          uniforms: {
            uFallbackColor: { value: fallbackColor },
          },
          depthTest: true,
          depthWrite: true,
          transparent: false,
          side: THREE.FrontSide,
          toneMapped: false,
        });

    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.name = 'bsp-skybox-occluder';
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = 0;

    let lastUseCube = Boolean(skybox);
    let lastBgHex = fallbackColor.getHex();
    skyMesh.onBeforeRender = (_renderer, scene) => {
      let changed = false;
      if (skybox) {
        const useCube = scene.background === skybox;
        if (useCube !== lastUseCube) {
          lastUseCube = useCube;
          skyMat.uniforms.uUseSkybox.value = useCube ? 1.0 : 0.0;
          changed = true;
        }
      }
      if (scene.background instanceof THREE.Color) {
        const hex = scene.background.getHex();
        if (hex !== lastBgHex) {
          lastBgHex = hex;
          fallbackColor.copy(scene.background);
          changed = true;
        }
      }
      if (changed) {
        skyMat.uniformsNeedUpdate = true;
      }
    };

    root.add(skyMesh);
    disposableObjects.push({ geometry: skyGeo, material: skyMat });
  }

  if (trigBuf.byteLength >= 20) {
    const tv = new DataView(trigBuf);
    const tMagic = String.fromCharCode(
      tv.getUint8(0),
      tv.getUint8(1),
      tv.getUint8(2),
      tv.getUint8(3),
    );
    if (tMagic === 'SYNT') {
      const teleVerts = tv.getUint32(8, true);
      const otherVerts = tv.getUint32(12, true);
      const clipVerts = tv.getUint32(16, true);
      let tOff = 20;

      const teleSrc = new Float32Array(trigBuf, tOff, teleVerts * 3);
      tOff += teleVerts * 3 * 4;
      const otherSrc = new Float32Array(trigBuf, tOff, otherVerts * 3);
      tOff += otherVerts * 3 * 4;
      const clipSrc = new Float32Array(trigBuf, tOff, clipVerts * 3);

      const teleSegs = makeWireframeFromSourceFloats(teleSrc, 0x38bdf8, 0.55); // Cyan teleports
      const otherSegs = makeWireframeFromSourceFloats(otherSrc, 0x34d399, 0.55); // Emerald triggers
      const clipSegs = makeWireframeFromSourceFloats(clipSrc, 0xf472b6, 0.5); // Pink playerclips

      if (teleSegs) {
        root.add(teleSegs);
        triggerMeshes.push(teleSegs);
        disposableObjects.push({
          geometry: teleSegs.geometry,
          material: teleSegs.material as THREE.Material,
        });
      }
      if (otherSegs) {
        root.add(otherSegs);
        triggerMeshes.push(otherSegs);
        disposableObjects.push({
          geometry: otherSegs.geometry,
          material: otherSegs.material as THREE.Material,
        });
      }
      if (clipSegs) {
        root.add(clipSegs);
        clipMeshes.push(clipSegs);
        disposableObjects.push({
          geometry: clipSegs.geometry,
          material: clipSegs.material as THREE.Material,
        });
      }
    } else if (trigBuf.byteLength >= 24) {
      // Legacy untyped triggers.bin fallback
      const legacy = makeWireframeFromSourceFloats(new Float32Array(trigBuf), 0x38bdf8, 0.48);
      if (legacy) {
        root.add(legacy);
        triggerMeshes.push(legacy);
        disposableObjects.push({
          geometry: legacy.geometry,
          material: legacy.material as THREE.Material,
        });
      }
    }
  }

  // Build glowing gold checkpoint beacons for info_teleport_destination jump starts
  const checkpointGroup = new THREE.Group();
  checkpointGroup.visible = false;
  if (manifest.checkpoints && manifest.checkpoints.length > 0) {
    const ringGeo = new THREE.RingGeometry(20, 26, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillarGeo = new THREE.CylinderGeometry(2.2, 2.2, 84, 8);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    disposableObjects.push(
      { geometry: ringGeo, material: ringMat },
      { geometry: pillarGeo, material: pillarMat },
    );

    for (const cp of manifest.checkpoints) {
      const tx = cp.origin[0];
      const ty = cp.origin[2];
      const tz = -cp.origin[1];

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(tx, ty + 2, tz);
      checkpointGroup.add(ring);

      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(tx, ty + 42, tz);
      checkpointGroup.add(pillar);
    }
  }
  root.add(checkpointGroup);

  const boundsMinThree: [number, number, number] = [
    manifest.boundsMin[0],
    manifest.boundsMin[2],
    -manifest.boundsMax[1],
  ];
  const boundsMaxThree: [number, number, number] = [
    manifest.boundsMax[0],
    manifest.boundsMax[2],
    -manifest.boundsMin[1],
  ];

  const collisionSource: BspCollisionSource = {
    positions: posThree,
    indices: indicesCopy,
    meshGroups: identifyDroneBrushGroups({positions:posThree, indices:indicesCopy, meshGroups:manifest.meshGroups}, droneBrushes),
    materials: manifest.materials,
    boundsMinThree,
    boundsMaxThree,
  };

  let currentDoors: number[] | undefined;
  return {
    manifest,
    root,
    skybox,
    collisionSource,
    setOpenDoors(doors) {
      if (currentDoors === doors) return;
      currentDoors = doors;
      opaqueGeometry.clearGroups();
      transparentGeometry.clearGroups();
      for (const group of doors ? collisionSource.meshGroups : manifest.meshGroups) {
        if (group.door !== undefined && doors?.includes(group.door)) continue;
        const mat = manifest.materials[group.materialId];
        const geom = mat?.translucent || mat?.shaderKind === 'water' ? transparentGeometry : opaqueGeometry;
        geom.addGroup(group.indexOffset, group.indexCount, group.materialId);
      }
    },
    setFullbright: (enabled: boolean) => {
      const v = enabled ? 1.0 : 0.0;
      for (const mat of materials) {
        mat.uniforms.uFullbright.value = v;
      }
    },
    setOverlayVisibility: (vis: OverlayVisibility) => {
      for (const m of triggerMeshes) m.visible = vis.showTriggers;
      for (const m of clipMeshes) m.visible = vis.showPlayerclips;
      checkpointGroup.visible = vis.showCheckpoints;
    },
    dispose: () => {
      opaqueGeometry.dispose();
      transparentGeometry.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of ownedTextures) tex.dispose();
      if (skybox) skybox.dispose();
      for (const obj of disposableObjects) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
    },
  };
}
