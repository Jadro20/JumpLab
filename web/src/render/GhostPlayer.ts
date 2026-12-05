import * as THREE from 'three';
import { WeaponAppearance, WeaponSurface } from './WeaponSurface';
import {
  FLAG_ATTACKING,
  FLAG_DUCKING,
  FLAG_ON_GROUND,
  SampledPlayerState,
  WearableInfo,
  WEAPON_GRENADE_LAUNCHER,
  WEAPON_ORIGINAL,
  WEAPON_STICKYBOMB,
} from '../engine/RunTrack';
import { sourceToThree } from '../engine/coords';
import { SharedLightingUniforms } from './DynamicLights';
import { UnusualEffectAura } from './UnusualEffects';
import {
  createIdentityBoneMatrices,
  createTf2GhostMaterials,
  createTf2XRayChamsMaterial,
  LoadedTf2Model,
  loadTf2CosmeticModel,
  loadTf2Model,
  MAX_SHADER_BONES,
  Tf2ModelKey,
} from './Tf2AssetLoader';

export type GhostModelStyle = 'tf2' | 'silhouette';
export type GhostChamsMode = 'standard' | 'normal' | 'xray' | 'flat-glow' | 'xray-glow';
export type Tf2TeamSkin = 'blu' | 'red' | 'versus';

export interface GhostChamsConfig {
  mode: GhostChamsMode;
  /** Tint blend toward slot color (0.0 authentic TF2 -> 1.0 full chams tint). */
  tintStrength: number;
  /** Fresnel rim glow intensity (0.0 .. 1.5). */
  rimGlow: number;
  /** Uniform model scale multiplier (0.75 .. 2.0) for far-away viewing. */
  scale: number;
}

const DEG2RAD = Math.PI / 180;

// Converts Source Z-up (+X forward, +Y left, +Z up) to Three.js Y-up (+X forward, +Y up, -Z left)
const SOURCE_TO_THREE_MAT = new THREE.Matrix4().set(
  1, 0, 0, 0,
  0, 0, 1, 0,
  0, -1, 0, 0,
  0, 0, 0, 1,
);

const GHOST_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const GHOST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uTime;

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
    float fresnel = pow(1.0 - abs(dot(n, viewDir)), 2.1);
    float scan = 0.90 + 0.10 * sin(vWorldPos.y * 0.45 - uTime * 4.5);

    vec3 coreColor = mix(uColor * 0.65, vec3(1.0), fresnel * 0.65);
    float alpha = (0.24 + fresnel * 0.68) * uOpacity * distFade * scan;

    gl_FragColor = vec4(coreColor, clamp(alpha, 0.0, 0.92));
  }
`;

// Pre-allocated scratch math objects (zero per-frame heap allocations!)
const _posThree = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qSample1 = new THREE.Quaternion();
const _oneScale = new THREE.Vector3(1, 1, 1);
const _localMat = new THREE.Matrix4();
const _pitchPivot = new THREE.Vector3();
const _pitchMat = new THREE.Matrix4();
const _tmpMat1 = new THREE.Matrix4();
const _tmpMat2 = new THREE.Matrix4();
const _recoilMat = new THREE.Matrix4();
const _yAxis = new THREE.Vector3(0, 1, 0);

export const SLOT_COLORS: number[] = [
  0xf59e0b, //  1: Amber
  0x38bdf8, //  2: Sky Blue
  0x34d399, //  3: Emerald
  0xa78bfa, //  4: Violet
  0xfb7185, //  5: Rose
  0xfacc15, //  6: Yellow
  0x22d3ee, //  7: Cyan
  0xfb923c, //  8: Orange
  0xe879f9, //  9: Fuchsia
  0x4ade80, // 10: Green
  0x60a5fa, // 11: Blue
  0xf87171, // 12: Red
  0xc084fc, // 13: Purple
  0x2dd4bf, // 14: Teal
  0xa3e635, // 15: Lime
  0xf472b6, // 16: Pink
  0x818cf8, // 17: Indigo
  0xfdba74, // 18: Peach
  0x67e8f9, // 19: Ice
  0xe4e4e7, // 20: Silver
  0xd97706, // 21: Gold
  0x0284c7, // 22: Ocean
  0x10b981, // 23: Jade
  0x8b5cf6, // 24: Amethyst
  0xf43f5e, // 25: Crimson
  0xeab308, // 26: Mustard
  0x06b6d4, // 27: Aqua
  0xea580c, // 28: Tangerine
  0xd946ef, // 29: Magenta
  0x22c55e, // 30: Leaf
  0x3b82f6, // 31: Cobalt
  0xef4444, // 32: Scarlet
  0x9333ea, // 33: Orchid
  0x14b8a6, // 34: Seafoam
  0x84cc16, // 35: Chartreuse
  0xec4899, // 36: Berry
  0x6366f1, // 37: Periwinkle
  0xfde047, // 38: Lemon
  0x93c5fd, // 39: Powder Blue
  0xfda4af, // 40: Coral
];

export const SLOT_CSS_HEX: string[] = [
  '#f59e0b',
  '#38bdf8',
  '#34d399',
  '#a78bfa',
  '#fb7185',
  '#facc15',
  '#22d3ee',
  '#fb923c',
  '#e879f9',
  '#4ade80',
  '#60a5fa',
  '#f87171',
  '#c084fc',
  '#2dd4bf',
  '#a3e635',
  '#f472b6',
  '#818cf8',
  '#fdba74',
  '#67e8f9',
  '#e4e4e7',
  '#d97706',
  '#0284c7',
  '#10b981',
  '#8b5cf6',
  '#f43f5e',
  '#eab308',
  '#06b6d4',
  '#ea580c',
  '#d946ef',
  '#22c55e',
  '#3b82f6',
  '#ef4444',
  '#9333ea',
  '#14b8a6',
  '#84cc16',
  '#ec4899',
  '#6366f1',
  '#fde047',
  '#93c5fd',
  '#fda4af',
];

interface BonemergedAttachment {
  model: LoadedTf2Model;
  mesh: THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial[]>;
  materials: THREE.ShaderMaterial[];
  xrayMesh: THREE.Mesh;
  xrayMat: THREE.ShaderMaterial;
  skinMatrices: THREE.Matrix4[];
  worldMats: THREE.Matrix4[];
  /** Maps attachment bone index -> player bone index (-1 if attachment-only child bone). */
  boneMap: Int16Array;
  touchesHead: boolean;
  touchesFeet: boolean;
}

/**
 * Animated TF2 jumper ghost renderer supporting:
 *   1. GPU-skinned real TF2 Soldier / Demoman models driven by real `soldier_animations.mdl`
 *      / `demo_animations.mdl` clips (stand, run, airwalk, crouch, crouch-walk) + live upper-body
 *      pitch aiming + `EF_BONEMERGE` held weapons & player cosmetics!
 *   2. Classic stylized Fresnel capsule silhouette fallback.
 */
export class GhostPlayer {
  readonly root = new THREE.Group();
  readonly material: THREE.ShaderMaterial;

  private colorHex: number;
  private sharedLighting?: SharedLightingUniforms;
  private silhouetteRoot = new THREE.Group();
  private silhouetteBodyGroup = new THREE.Group();
  private headMesh: THREE.Mesh;
  private silhouetteAimPivot = new THREE.Group();
  private ringMesh: THREE.Mesh;
  private geometries: THREE.BufferGeometry[] = [];
  private ringMat: THREE.MeshBasicMaterial;

  // Real animated TF2 model state
  private modelStyle: GhostModelStyle = 'tf2';
  private playerClassKey: 'soldier' | 'demo' = 'soldier';
  private useBluSkin = true;
  private tf2Root = new THREE.Group();
  private tf2BodyModel: LoadedTf2Model | null = null;
  private tf2BodyGeometry: THREE.BufferGeometry | null = null;
  private tf2BodyMesh: THREE.Mesh | null = null;
  private tf2BodyMats: THREE.ShaderMaterial[] = [];
  private tf2BodyXRayMesh: THREE.Mesh | null = null;
  private tf2BodyXRayMat: THREE.ShaderMaterial | null = null;
  private tf2BodyLoadedKey: Tf2ModelKey | null = null;

  // Chams & scale customization
  private chamsMode: GhostChamsMode = 'normal';
  private chamsTint = 0.22;
  private chamsRimGlow = 0.72;
  private ghostScale = 1.0;

  // Skeletal animation state (zero-alloc buffers)
  private playerSourceWorldMats: THREE.Matrix4[] = createIdentityBoneMatrices();
  private playerSkinMatrices: THREE.Matrix4[] = createIdentityBoneMatrices();
  private isUpperBodyBone = new Uint8Array(MAX_SHADER_BONES);
  private spinePivotBoneIdx = -1;
  private weaponBoneIdx = -1;
  private headBoneIdx = -1;
  private unusualAuras: UnusualEffectAura[] = [];

  private activeClipName = 'stand';
  private prevClipName = 'stand';
  private clipBlend = 1.0;
  private lastElapsed = 0;
  private recoilAmount = 0;

  // EF_BONEMERGE held weapon & equipped cosmetics
  private weaponAttach: BonemergedAttachment | null = null;
  weaponAppearance?: WeaponAppearance;
  private weaponSurface?: WeaponSurface;
  private weaponRequestedKey: Tf2ModelKey | null = null;
  private currentCosmetics: WearableInfo[] = [];
  private cosmeticAttaches: BonemergedAttachment[] = [];
  private cosmeticLoadGen = 0;
  private bodyMask = 0;
  private showCosmetics = true;
  private showUnusuals = true;

  private currentOpacity = 0.9;
  private currentFadeNear = 42.0;
  private currentFadeFar = 125.0;
  private disposed = false;

  readonly headWorldPos = new THREE.Vector3();

  constructor(colorHex: number, sharedLighting?: SharedLightingUniforms) {
    this.colorHex = colorHex;
    this.sharedLighting = sharedLighting;
    this.material = new THREE.ShaderMaterial({
      vertexShader: GHOST_VERT,
      fragmentShader: GHOST_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: this.currentOpacity },
        uFadeNear: { value: this.currentFadeNear },
        uFadeFar: { value: this.currentFadeFar },
        uTime: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Classic silhouette fallback
    const torsoGeo = new THREE.CylinderGeometry(11.5, 13.5, 34, 14);
    this.geometries.push(torsoGeo);
    const torso = new THREE.Mesh(torsoGeo, this.material);
    torso.position.y = 43;
    this.silhouetteBodyGroup.add(torso);

    const legGeo = new THREE.CylinderGeometry(4.8, 4.2, 26, 10);
    this.geometries.push(legGeo);
    const leftLeg = new THREE.Mesh(legGeo, this.material);
    leftLeg.position.set(-5.8, 13, 0);
    const rightLeg = new THREE.Mesh(legGeo, this.material);
    rightLeg.position.set(5.8, 13, 0);
    this.silhouetteBodyGroup.add(leftLeg, rightLeg);

    const shoulderGeo = new THREE.BoxGeometry(28, 7, 12);
    this.geometries.push(shoulderGeo);
    const shoulders = new THREE.Mesh(shoulderGeo, this.material);
    shoulders.position.y = 57;
    this.silhouetteBodyGroup.add(shoulders);

    this.silhouetteRoot.add(this.silhouetteBodyGroup);

    const headGeo = new THREE.SphereGeometry(8.5, 14, 12);
    this.geometries.push(headGeo);
    this.headMesh = new THREE.Mesh(headGeo, this.material);
    this.headMesh.position.y = 68;
    this.silhouetteRoot.add(this.headMesh);

    const barrelGeo = new THREE.CylinderGeometry(2.0, 2.4, 28, 10);
    barrelGeo.rotateX(Math.PI / 2);
    this.geometries.push(barrelGeo);
    const barrel = new THREE.Mesh(barrelGeo, this.material);
    barrel.position.set(6, -3.5, 14);
    this.silhouetteAimPivot.add(barrel);

    const visorGeo = new THREE.ConeGeometry(3.2, 9, 8);
    visorGeo.rotateX(Math.PI / 2);
    this.geometries.push(visorGeo);
    const visor = new THREE.Mesh(visorGeo, this.material);
    visor.position.set(0, 0, 10);
    this.silhouetteAimPivot.add(visor);
    this.silhouetteRoot.add(this.silhouetteAimPivot);

    this.root.add(this.silhouetteRoot);
    this.root.add(this.tf2Root);

    // Ground/feet ring halo
    const ringGeo = new THREE.RingGeometry(12, 16, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.geometries.push(ringGeo);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 1.5;
    this.root.add(this.ringMesh);

    this.root.visible = false;
    this.refreshVisualMode();
  }

  private resolveBodyModelKey(): 'soldier' | 'soldier_blu' | 'demo' | 'demo_blu' {
    if (this.playerClassKey === 'demo') {
      return this.useBluSkin ? 'demo_blu' : 'demo';
    }
    return this.useBluSkin ? 'soldier_blu' : 'soldier';
  }

  setTeamSkin(useBlu: boolean): void {
    if (this.useBluSkin === useBlu) return;
    this.useBluSkin = useBlu;
    if (this.modelStyle === 'tf2') {
      this.ensureTf2BodyLoaded(this.resolveBodyModelKey());
    }
    if (this.currentCosmetics.length > 0) {
      this.reloadCosmetics();
    }
  }

  setModelStyle(style: GhostModelStyle): void {
    if (this.modelStyle === style) return;
    this.modelStyle = style;
    if (style === 'tf2') {
      this.ensureTf2BodyLoaded(this.resolveBodyModelKey());
      this.ensureTf2WeaponLoaded(
        this.playerClassKey === 'demo' ? 'stickybomb' : 'rocketlauncher',
      );
    }
    this.refreshVisualMode();
  }

  setPlayerClass(playerClass: string): void {
    const key: 'soldier' | 'demo' = playerClass.toLowerCase().includes('demo')
      ? 'demo'
      : 'soldier';
    this.playerClassKey = key;
    if (this.modelStyle === 'tf2') {
      this.ensureTf2BodyLoaded(this.resolveBodyModelKey());
      this.ensureTf2WeaponLoaded(key === 'demo' ? 'stickybomb' : 'rocketlauncher');
    }
  }

  setCosmetics(cosmetics: WearableInfo[], bodyMask: number): void {
    this.bodyMask = bodyMask;
    this.currentCosmetics = cosmetics;
    this.reloadCosmetics();
  }

  setCosmeticsEnabled(enabled: boolean): void {
    if (this.showCosmetics === enabled) return;
    this.showCosmetics = enabled;
    if (enabled && this.currentCosmetics.length > 0 && this.cosmeticAttaches.length === 0) {
      this.reloadCosmetics();
      return;
    }
    const wantXRay = this.isXRayMode();
    for (const c of this.cosmeticAttaches) {
      c.mesh.visible = enabled;
      c.xrayMesh.visible = enabled && wantXRay;
    }
    this.rebuildBodyGroups();
  }

  setUnusualsEnabled(enabled: boolean): void {
    if (this.showUnusuals === enabled) return;
    this.showUnusuals = enabled;
    if (enabled && this.unusualAuras.length === 0 && this.currentCosmetics.some((w) => (w.unusualEffect ?? 0) > 0)) {
      this.spawnUnusualAuras();
      return;
    }
    for (const aura of this.unusualAuras) {
      aura.object.visible = enabled;
    }
  }

  private spawnUnusualAuras(): void {
    for (const aura of this.unusualAuras) {
      this.tf2Root.remove(aura.object);
      aura.dispose();
    }
    this.unusualAuras = [];
    if (!this.showUnusuals) return;
    for (const w of this.currentCosmetics) {
      if (w.unusualEffect && w.unusualEffect > 0) {
        const aura = new UnusualEffectAura(w.unusualEffect);
        aura.setNearFade(this.currentFadeNear, this.currentFadeFar);
        aura.object.visible = true;
        this.unusualAuras.push(aura);
        this.tf2Root.add(aura.object);
      }
    }
  }

  private reloadCosmetics(): void {
    const gen = ++this.cosmeticLoadGen;
    this.clearCosmetics();
    this.rebuildBodyGroups();

    if (this.currentCosmetics.length === 0) return;

    this.spawnUnusualAuras();
    if (!this.showCosmetics) return;

    for (const w of this.currentCosmetics) {
      if (!w.modelPath && (!w.itemDefIndex || w.itemDefIndex <= 0)) continue;
      // TF2 team-colored cosmetics pair RED/BLU on even/odd skin indices (0/1, 2/3, ...).
      // Preserve any alternate style pair while matching the active RED/BLU team skin.
      const baseStyle = Math.max(0, w.skin | 0) & ~1;
      const effectiveSkin = baseStyle + (this.useBluSkin ? 1 : 0);
      loadTf2CosmeticModel(w.modelPath, effectiveSkin, w.itemDefIndex, this.playerClassKey).then(
        (model) => {
          if (this.disposed || gen !== this.cosmeticLoadGen || !model) return;
          const attach = this.buildBonemergedAttachment(model);
          attach.mesh.visible = this.showCosmetics;
          attach.xrayMesh.visible = this.showCosmetics && this.isXRayMode();
          this.cosmeticAttaches.push(attach);
          this.tf2Root.add(attach.mesh, attach.xrayMesh);
          this.rebuildBodyGroups();
        },
      );
    }
  }

  private clearCosmetics(): void {
    for (const c of this.cosmeticAttaches) {
      this.tf2Root.remove(c.mesh, c.xrayMesh);
      for (const m of c.materials) m.dispose();
      c.xrayMat.dispose();
    }
    this.cosmeticAttaches = [];
    for (const aura of this.unusualAuras) {
      this.tf2Root.remove(aura.object);
      aura.dispose();
    }
    this.unusualAuras = [];
  }

  private isStandardMode(): boolean {
    return this.chamsMode === 'standard';
  }

  private isXRayMode(): boolean {
    return this.chamsMode === 'xray' || this.chamsMode === 'xray-glow';
  }

  private isFlatGlowMode(): boolean {
    return this.chamsMode === 'flat-glow' || this.chamsMode === 'xray-glow';
  }

  setColor(colorHex: number): void {
    if (this.colorHex === colorHex) return;
    this.colorHex = colorHex;
    const col = new THREE.Color(colorHex);
    this.material.uniforms.uColor.value.copy(col);
    this.ringMat.color.copy(col);
    this.forEachTf2Material((m) => {
      if (m.uniforms.uColor) m.uniforms.uColor.value.copy(col);
    });
  }

  setChamsConfig(cfg: GhostChamsConfig): void {
    this.chamsMode = cfg.mode;
    this.chamsTint = Math.max(0, Math.min(1, cfg.tintStrength));
    this.chamsRimGlow = Math.max(0, Math.min(1.5, cfg.rimGlow));
    this.ghostScale = Math.max(0.75, Math.min(2.0, cfg.scale));

    const wantStandard = this.isStandardMode();
    const wantXRay = this.isXRayMode();
    const wantFlat = this.isFlatGlowMode();
    const meshOrder = wantStandard ? 0 : 9;

    this.forEachTf2Material((m) => {
      if (m.uniforms.uTintStrength) m.uniforms.uTintStrength.value = this.chamsTint;
      if (m.uniforms.uRimGlow) m.uniforms.uRimGlow.value = this.chamsRimGlow;
      if (m.uniforms.uFlatChams) m.uniforms.uFlatChams.value = wantFlat ? 1.0 : 0.0;
      if (m.uniforms.uStandardMode) {
        m.uniforms.uStandardMode.value = wantStandard ? 1.0 : 0.0;
        const vmtTrans = Boolean(m.userData.vmtTranslucent);
        const vmtAdd = Boolean(m.userData.vmtAdditive);
        const wantTrans = !wantStandard || vmtTrans;
        const wantDepthWrite = wantStandard ? !vmtTrans : true;
        const wantBlending = wantStandard && vmtAdd ? THREE.AdditiveBlending : THREE.NormalBlending;
        if (
          m.transparent !== wantTrans ||
          m.depthWrite !== wantDepthWrite ||
          m.blending !== wantBlending
        ) {
          m.transparent = wantTrans;
          m.depthWrite = wantDepthWrite;
          m.blending = wantBlending;
          m.needsUpdate = true;
        }
      }
    });

    if (this.tf2BodyMesh) this.tf2BodyMesh.renderOrder = meshOrder;
    if (this.weaponAttach) this.weaponAttach.mesh.renderOrder = meshOrder;
    for (const c of this.cosmeticAttaches) c.mesh.renderOrder = meshOrder;

    if (this.tf2BodyXRayMesh) this.tf2BodyXRayMesh.visible = wantXRay;
    if (this.weaponAttach) this.weaponAttach.xrayMesh.visible = wantXRay;
    for (const c of this.cosmeticAttaches) {
      c.mesh.visible = this.showCosmetics;
      c.xrayMesh.visible = this.showCosmetics && wantXRay;
    }

    // Also allow silhouette & foot ring to see through walls in X-Ray mode; hide ring in Standard TF2 mode
    const silDepth = !wantXRay;
    if (this.material.depthTest !== silDepth) {
      this.material.depthTest = silDepth;
      this.material.needsUpdate = true;
    }
    if (this.ringMat.depthTest !== silDepth) {
      this.ringMat.depthTest = silDepth;
      this.ringMat.needsUpdate = true;
    }
    this.ringMesh.visible = !wantStandard;
    this.ringMesh.renderOrder = wantXRay ? 11 : 1;
    this.ringMesh.scale.setScalar(this.ghostScale);
  }

  private buildBonemergedAttachment(model: LoadedTf2Model): BonemergedAttachment {
    const skinMatrices = createIdentityBoneMatrices();
    const worldMats = createIdentityBoneMatrices();
    const isStd = this.isStandardMode();
    const materials = createTf2GhostMaterials(
      model,
      this.colorHex,
      this.currentOpacity,
      this.currentFadeNear,
      this.currentFadeFar,
      skinMatrices,
      model.hasSkin,
      this.chamsTint,
      this.chamsRimGlow,
      this.isFlatGlowMode(),
      isStd,
      this.sharedLighting,
    );
    const mesh = new THREE.Mesh(model.geometry, materials);
    mesh.frustumCulled = false;
    mesh.renderOrder = isStd ? 0 : 9;

    const hasDoubleSided = model.materialFlags.some(
      (f) => f.noCull || f.alphaTest || f.translucent || f.additive,
    );
    const xrayMat = createTf2XRayChamsMaterial(
      this.colorHex,
      this.currentOpacity,
      this.currentFadeNear,
      this.currentFadeFar,
      skinMatrices,
      model.hasSkin,
      this.chamsRimGlow,
      hasDoubleSided,
    );
    const xrayMesh = new THREE.Mesh(model.geometry, xrayMat);
    xrayMesh.frustumCulled = false;
    xrayMesh.renderOrder = 8;
    xrayMesh.visible = this.isXRayMode();

    const boneMap = new Int16Array(Math.min(model.bones.length, MAX_SHADER_BONES));
    let touchesHead = false;
    let touchesFeet = false;
    for (let i = 0; i < boneMap.length; i++) {
      const bn = model.bones[i].lowerName;
      if (bn.includes('head')) touchesHead = true;
      if (bn.includes('foot') || bn.includes('toe')) touchesFeet = true;
      const pIdx = this.tf2BodyModel?.boneNameToIndex.get(bn);
      boneMap[i] = pIdx !== undefined ? pIdx : -1;
    }

    return {
      model,
      mesh,
      materials,
      xrayMesh,
      xrayMat,
      skinMatrices,
      worldMats,
      boneMap,
      touchesHead,
      touchesFeet,
    };
  }

  private remapAllAttachmentsToBody(): void {
    const body = this.tf2BodyModel;
    if (!body) return;
    const remap = (a: BonemergedAttachment) => {
      for (let i = 0; i < a.boneMap.length; i++) {
        const pIdx = body.boneNameToIndex.get(a.model.bones[i].lowerName);
        a.boneMap[i] = pIdx !== undefined ? pIdx : -1;
      }
    };
    if (this.weaponAttach) remap(this.weaponAttach);
    for (const c of this.cosmeticAttaches) remap(c);
  }

  /**
   * Hides stock player bodygroups (Soldier `"hat"` / `"grenades"`, Demoman `"shoes"`, etc.)
   * according to authentic TF2 `items_game.txt` `player_bodygroups` + `bodyMask` to prevent clipping.
   */
  private rebuildBodyGroups(): void {
    const model = this.tf2BodyModel;
    const geo = this.tf2BodyGeometry;
    if (!model || !geo) return;

    const hiddenParts = new Set<string>();
    if (this.showCosmetics) {
      if ((this.bodyMask & 2) !== 0) {
        hiddenParts.add(this.playerClassKey === 'demo' ? 'shoes' : 'hat');
      }
      for (const c of this.cosmeticAttaches) {
        if (c.model.hasHideBodygroupsMeta) {
          for (const bg of c.model.hideBodygroups) hiddenParts.add(bg);
        } else {
          if (this.playerClassKey === 'soldier' && c.touchesHead) hiddenParts.add('hat');
          if (this.playerClassKey === 'demo' && c.touchesFeet) hiddenParts.add('shoes');
        }
      }
    }

    geo.clearGroups();
    for (const grp of model.meshGroups) {
      if (hiddenParts.has(grp.bodypartName.toLowerCase())) continue;
      geo.addGroup(grp.indexOffset, grp.indexCount, grp.materialId);
    }
  }

  private ensureTf2BodyLoaded(key: 'soldier' | 'soldier_blu' | 'demo' | 'demo_blu'): void {
    if (this.tf2BodyLoadedKey === key && this.tf2BodyMesh) return;
    this.tf2BodyLoadedKey = key;

    loadTf2Model(key).then((model) => {
      if (this.disposed || this.tf2BodyLoadedKey !== key) return;
      if (!model) {
        this.refreshVisualMode();
        return;
      }

      if (this.tf2BodyMesh) {
        this.tf2Root.remove(this.tf2BodyMesh);
        this.tf2BodyMesh = null;
      }
      if (this.tf2BodyXRayMesh) {
        this.tf2Root.remove(this.tf2BodyXRayMesh);
        this.tf2BodyXRayMesh = null;
      }
      if (this.tf2BodyXRayMat) {
        this.tf2BodyXRayMat.dispose();
        this.tf2BodyXRayMat = null;
      }
      if (this.tf2BodyGeometry) {
        this.tf2BodyGeometry.dispose();
        this.tf2BodyGeometry = null;
      }
      for (const m of this.tf2BodyMats) m.dispose();

      this.tf2BodyModel = model;

      // Clone lightweight BufferGeometry wrapper sharing vertex attributes so per-ghost bodygroup
      // hiding (e.g. hiding Soldier's stock helmet when wearing a hat) never affects other slots!
      const geo = new THREE.BufferGeometry();
      geo.setIndex(model.geometry.getIndex());
      for (const attrName of Object.keys(model.geometry.attributes)) {
        geo.setAttribute(attrName, model.geometry.attributes[attrName]);
      }
      this.tf2BodyGeometry = geo;
      this.rebuildBodyGroups();

      // Precompute upper-body mask for live pitch aiming
      this.isUpperBodyBone.fill(0);
      this.spinePivotBoneIdx =
        model.boneNameToIndex.get('bip_spine_1') ??
        model.boneNameToIndex.get('bip_spine_0') ??
        -1;
      this.weaponBoneIdx = model.boneNameToIndex.get('weapon_bone') ?? -1;
      this.headBoneIdx = model.boneNameToIndex.get('bip_head') ?? -1;

      if (this.spinePivotBoneIdx >= 0) {
        for (let i = 0; i < Math.min(model.bones.length, MAX_SHADER_BONES); i++) {
          let cur = i;
          let guard = 0;
          while (cur >= 0 && guard < 64) {
            if (cur === this.spinePivotBoneIdx) {
              this.isUpperBodyBone[i] = 1;
              break;
            }
            cur = model.bones[cur].parent;
            guard++;
          }
        }
      }

      const useSkin = model.hasSkin && model.animations.size > 0;
      const isStd = this.isStandardMode();
      this.tf2BodyMats = createTf2GhostMaterials(
        model,
        this.colorHex,
        this.currentOpacity,
        this.currentFadeNear,
        this.currentFadeFar,
        this.playerSkinMatrices,
        useSkin,
        this.chamsTint,
        this.chamsRimGlow,
        this.isFlatGlowMode(),
        isStd,
        this.sharedLighting,
      );
      this.tf2BodyMesh = new THREE.Mesh(geo, this.tf2BodyMats);
      this.tf2BodyMesh.frustumCulled = false;
      this.tf2BodyMesh.renderOrder = isStd ? 0 : 9;
      this.tf2Root.add(this.tf2BodyMesh);

      this.tf2BodyXRayMat = createTf2XRayChamsMaterial(
        this.colorHex,
        this.currentOpacity,
        this.currentFadeNear,
        this.currentFadeFar,
        this.playerSkinMatrices,
        useSkin,
        this.chamsRimGlow,
      );
      this.tf2BodyXRayMesh = new THREE.Mesh(geo, this.tf2BodyXRayMat);
      this.tf2BodyXRayMesh.frustumCulled = false;
      this.tf2BodyXRayMesh.renderOrder = 8;
      this.tf2BodyXRayMesh.visible = this.isXRayMode();
      this.tf2Root.add(this.tf2BodyXRayMesh);

      this.remapAllAttachmentsToBody();
      this.refreshVisualMode();
    });
  }

  private ensureTf2WeaponLoaded(key: Tf2ModelKey): void {
    if (this.weaponRequestedKey === key && this.weaponAttach) return;
    this.weaponRequestedKey = key;

    loadTf2Model(key).then((model) => {
      if (this.disposed || this.weaponRequestedKey !== key || !model) return;

      if (this.weaponAttach) {
        this.weaponSurface?.dispose();
        this.tf2Root.remove(this.weaponAttach.mesh, this.weaponAttach.xrayMesh);
        for (const m of this.weaponAttach.materials) m.dispose();
        this.weaponAttach.xrayMat.dispose();
        this.weaponAttach = null;
      }

      this.weaponAttach = this.buildBonemergedAttachment(model);
      this.weaponSurface = new WeaponSurface(this.weaponAttach.mesh, model.materialNames, false);
      this.tf2Root.add(this.weaponAttach.mesh, this.weaponAttach.xrayMesh);
      this.refreshVisualMode();
    });
  }

  private refreshVisualMode(): void {
    const showTf2 = this.modelStyle === 'tf2' && this.tf2BodyMesh !== null;
    this.tf2Root.visible = showTf2;
    this.silhouetteRoot.visible = !showTf2;
  }

  private forEachTf2Material(fn: (m: THREE.ShaderMaterial) => void): void {
    for (let i = 0; i < this.tf2BodyMats.length; i++) fn(this.tf2BodyMats[i]);
    if (this.tf2BodyXRayMat) fn(this.tf2BodyXRayMat);
    if (this.weaponAttach) {
      for (let i = 0; i < this.weaponAttach.materials.length; i++) {
        fn(this.weaponAttach.materials[i]);
      }
      fn(this.weaponAttach.xrayMat);
    }
    for (let c = 0; c < this.cosmeticAttaches.length; c++) {
      const mats = this.cosmeticAttaches[c].materials;
      for (let i = 0; i < mats.length; i++) fn(mats[i]);
      fn(this.cosmeticAttaches[c].xrayMat);
    }
  }

  setNearFade(near: number, far: number): void {
    for (const aura of this.unusualAuras) aura.setNearFade(near, far);
    this.currentFadeNear = near;
    this.currentFadeFar = far;
    this.material.uniforms.uFadeNear.value = near;
    this.material.uniforms.uFadeFar.value = far;
    this.forEachTf2Material((m) => {
      m.uniforms.uFadeNear.value = near;
      m.uniforms.uFadeFar.value = far;
    });
  }

  setOpacity(opacity: number): void {
    this.currentOpacity = opacity;
    this.material.uniforms.uOpacity.value = opacity;
    this.ringMat.opacity = 0.48 * opacity;
    this.forEachTf2Material((m) => {
      m.uniforms.uOpacity.value = opacity;
    });
  }

  private sampleClipBone(
    model: LoadedTf2Model,
    clipName: string,
    demoTimeSec: number,
    boneIdx: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ): void {
    const clip = model.animations.get(clipName) ?? model.animations.get('stand');
    const floats = model.animFloats;
    const stride = model.animBoneCount * 7;
    if (!clip || !floats || stride === 0 || boneIdx >= model.animBoneCount) {
      const b = model.bones[boneIdx];
      outPos.copy(b.pos);
      outQuat.copy(b.quat);
      return;
    }

    const totalFrames = clip.frameCount;
    const rawFrame = demoTimeSec * clip.fps;
    const wrapped = ((rawFrame % totalFrames) + totalFrames) % totalFrames;
    const f0 = Math.floor(wrapped);
    const f1 = (f0 + 1) % totalFrames;
    const frac = wrapped - f0;

    const o0 = clip.floatOffset + f0 * stride + boneIdx * 7;
    const o1 = clip.floatOffset + f1 * stride + boneIdx * 7;

    outPos.set(
      floats[o0] + (floats[o1] - floats[o0]) * frac,
      floats[o0 + 1] + (floats[o1 + 1] - floats[o0 + 1]) * frac,
      floats[o0 + 2] + (floats[o1 + 2] - floats[o0 + 2]) * frac,
    );
    _qSample1.set(floats[o1 + 3], floats[o1 + 4], floats[o1 + 5], floats[o1 + 6]);
    outQuat.set(floats[o0 + 3], floats[o0 + 4], floats[o0 + 5], floats[o0 + 6]);
    outQuat.slerp(_qSample1, frac);
  }

  private updateSkeletalAnimation(
    state: SampledPlayerState,
    dt: number,
    tickRate: number,
  ): void {
    const model = this.tf2BodyModel;
    if (!model || !model.hasSkin || model.animations.size === 0) return;

    const inAir = (state.flags & FLAG_ON_GROUND) === 0;
    const ducking =
      (state.flags & FLAG_DUCKING) !== 0 ||
      (state.viewOffsetZ > 10 && state.viewOffsetZ < 54);
    const moving = state.horizontalSpeed > 26;
    const attacking = (state.flags & FLAG_ATTACKING) !== 0;

    let desiredClip = 'stand';
    if (ducking && moving) {
      // Matches TF2's authentic ground & mid-air crouch-walk leg cycling when moving while crouched
      desiredClip = 'crouch_walk';
    } else if (ducking) {
      desiredClip = 'crouch_idle';
    } else if (inAir) {
      desiredClip = 'airwalk';
    } else if (moving) {
      desiredClip = 'run';
    }

    if (desiredClip !== this.activeClipName) {
      this.prevClipName = this.activeClipName;
      this.activeClipName = desiredClip;
      this.clipBlend = 0.0;
    }
    if (this.clipBlend < 1.0) {
      this.clipBlend = Math.min(1.0, this.clipBlend + Math.max(0.01, dt) * 12.0);
    }

    if (attacking) {
      this.recoilAmount = 1.0;
    } else {
      this.recoilAmount = Math.max(0, this.recoilAmount - dt * 7.0);
    }

    const demoTimeSec = state.demoTick / Math.max(1, tickRate);
    const numBones = Math.min(model.bones.length, MAX_SHADER_BONES);

    // 1. Evaluate animated local transforms and accumulate Source Z-up world matrices
    for (let i = 0; i < numBones; i++) {
      this.sampleClipBone(model, this.activeClipName, demoTimeSec, i, _vA, _qA);
      if (this.clipBlend < 0.999) {
        this.sampleClipBone(model, this.prevClipName, demoTimeSec, i, _vB, _qB);
        _vA.lerpVectors(_vB, _vA, this.clipBlend);
        _qB.slerp(_qA, this.clipBlend);
        _qA.copy(_qB);
      }
      _localMat.compose(_vA, _qA, _oneScale);
      const parent = model.bones[i].parent;
      if (parent >= 0 && parent < i) {
        this.playerSourceWorldMats[i].multiplyMatrices(this.playerSourceWorldMats[parent], _localMat);
      } else {
        this.playerSourceWorldMats[i].copy(_localMat);
      }
    }

    // 2. Apply live upper-body aim pitch around spine pivot along Source +Y axis
    if (this.spinePivotBoneIdx >= 0 && this.spinePivotBoneIdx < numBones) {
      const pitchRad = Math.max(-1.25, Math.min(1.25, state.eyePitch * DEG2RAD * 0.72));
      if (Math.abs(pitchRad) > 0.002) {
        _pitchPivot.setFromMatrixPosition(this.playerSourceWorldMats[this.spinePivotBoneIdx]);
        _tmpMat1.makeTranslation(_pitchPivot.x, _pitchPivot.y, _pitchPivot.z);
        _tmpMat2.makeRotationAxis(_yAxis, pitchRad);
        _pitchMat.multiplyMatrices(_tmpMat1, _tmpMat2);
        _tmpMat1.makeTranslation(-_pitchPivot.x, -_pitchPivot.y, -_pitchPivot.z);
        _pitchMat.multiply(_tmpMat1);

        for (let i = 0; i < numBones; i++) {
          if (this.isUpperBodyBone[i]) {
            this.playerSourceWorldMats[i].premultiply(_pitchMat);
          }
        }
      }
    }

    // 3. Apply crisp recoil kick along the live firing axis on weapon_bone
    if (this.recoilAmount > 0.01 && this.weaponBoneIdx >= 0 && this.weaponBoneIdx < numBones) {
      const aimPitch = Math.max(-1.45, Math.min(1.45, state.eyePitch * DEG2RAD));
      const kick = this.recoilAmount * 4.8;
      _recoilMat.makeTranslation(-Math.cos(aimPitch) * kick, 0, Math.sin(aimPitch) * kick + this.recoilAmount * 0.9);
      this.playerSourceWorldMats[this.weaponBoneIdx].premultiply(_recoilMat);
    }

    // 4. Final GPU skin matrices: S * playerSourceWorldMats[i] * poseToBone[i]
    for (let i = 0; i < numBones; i++) {
      _tmpMat1.multiplyMatrices(this.playerSourceWorldMats[i], model.bones[i].poseToBoneMat);
      this.playerSkinMatrices[i].multiplyMatrices(SOURCE_TO_THREE_MAT, _tmpMat1);
    }

    // 5. Update EF_BONEMERGE held weapon & all equipped cosmetics in exact lockstep!
    if (this.weaponAttach) {
      this.updateBonemergedAttachment(this.weaponAttach);
    }
    if (this.showCosmetics) {
      for (let c = 0; c < this.cosmeticAttaches.length; c++) {
        this.updateBonemergedAttachment(this.cosmeticAttaches[c]);
      }
    }
  }

  private updateBonemergedAttachment(att: BonemergedAttachment): void {
    const n = att.boneMap.length;
    for (let j = 0; j < n; j++) {
      const pIdx = att.boneMap[j];
      if (pIdx >= 0) {
        att.worldMats[j].copy(this.playerSourceWorldMats[pIdx]);
      } else {
        const parent = att.model.bones[j].parent;
        if (parent >= 0 && parent < j) {
          att.worldMats[j].multiplyMatrices(att.worldMats[parent], att.model.bones[j].restLocalMat);
        } else {
          att.worldMats[j].copy(att.model.bones[j].restLocalMat);
        }
      }
      _tmpMat1.multiplyMatrices(att.worldMats[j], att.model.bones[j].poseToBoneMat);
      att.skinMatrices[j].multiplyMatrices(SOURCE_TO_THREE_MAT, _tmpMat1);
    }
  }

  update(state: SampledPlayerState, elapsedSeconds: number, tickRate = 200 / 3): void {
    if (!state.valid) {
      this.root.visible = false;
      return;
    }

    const dt = Math.min(0.1, Math.max(0, elapsedSeconds - this.lastElapsed));
    this.lastElapsed = elapsedSeconds;

    this.root.visible = true;
    this.material.uniforms.uTime.value = elapsedSeconds;
    this.forEachTf2Material((m) => {
      m.uniforms.uTime.value = elapsedSeconds;
    });

    if (this.modelStyle === 'tf2') {
      if (this.weaponAppearance) this.weaponSurface?.update(this.weaponAppearance, state.demoTick/tickRate, this.useBluSkin, this.currentOpacity);
      let desiredWeapon: Tf2ModelKey =
        this.playerClassKey === 'demo' ? 'stickybomb' : 'rocketlauncher';
      if (state.activeWeaponId === WEAPON_ORIGINAL) desiredWeapon = 'original';
      else if (state.activeWeaponId === WEAPON_STICKYBOMB) desiredWeapon = 'stickybomb';
      else if (state.activeWeaponId === WEAPON_GRENADE_LAUNCHER) desiredWeapon = 'grenadelauncher';
      if (desiredWeapon !== this.weaponRequestedKey) {
        this.ensureTf2WeaponLoaded(desiredWeapon);
      }
    }

    sourceToThree(state.originX, state.originY, state.originZ, _posThree);
    this.root.position.copy(_posThree);

    const ducking =
      (state.flags & FLAG_DUCKING) !== 0 ||
      (state.viewOffsetZ > 10 && state.viewOffsetZ < 54);
    const eyeH = state.viewOffsetZ > 10 ? state.viewOffsetZ : ducking ? 45 : 68;
    const yawRad = state.eyeYaw * DEG2RAD;
    const pitchRad = state.eyePitch * DEG2RAD;

    const gs = this.ghostScale;
    if (this.tf2Root.visible && this.tf2BodyModel) {
      if (this.tf2BodyModel.animations.size > 0) {
        // Animated Source Z-up -> Three.js Y-up faces +X -> rotation.y = yawRad matches Source eyeYaw!
        this.tf2Root.rotation.y = yawRad;
        this.tf2Root.scale.set(gs, gs, gs);
        this.updateSkeletalAnimation(state, dt, tickRate);
      } else {
        // Unanimated rest-pose fallback (faces +Z)
        this.tf2Root.rotation.y = yawRad + Math.PI / 2;
        this.tf2Root.scale.set(gs, (ducking ? 0.72 : 1.0) * gs, gs);
      }
      // Track animated bip_head position in exact lockstep for Unusual Hat Particle Auras
      if (this.showUnusuals && this.unusualAuras.length > 0) {
        if (this.headBoneIdx >= 0 && this.tf2BodyModel.animations.size > 0) {
          _vA.setFromMatrixPosition(this.playerSourceWorldMats[this.headBoneIdx]);
          // Source Z-up (x, y, z) -> Three.js Y-up local to tf2Root (x, z, -y)
          _vB.set(_vA.x, _vA.z, -_vA.y);
        } else {
          _vB.set(0, eyeH, 0);
        }
        const auraOpacity = this.isStandardMode() ? 1.0 : this.currentOpacity;
        for (let u = 0; u < this.unusualAuras.length; u++) {
          this.unusualAuras[u].object.position.copy(_vB);
          this.unusualAuras[u].update(elapsedSeconds, auraOpacity);
        }
      }
    } else {
      const bodyScaleY = ducking ? 0.72 : 1.0;
      this.silhouetteRoot.scale.set(gs, gs, gs);
      this.silhouetteBodyGroup.rotation.y = yawRad + Math.PI / 2;
      this.silhouetteBodyGroup.scale.set(1, bodyScaleY, 1);
      this.headMesh.position.y = eyeH;
      this.silhouetteAimPivot.position.set(0, eyeH, 0);

      const cp = Math.cos(pitchRad);
      _aimDir.set(cp * Math.cos(yawRad), -Math.sin(pitchRad), -cp * Math.sin(yawRad));
      _aimTarget.copy(_posThree).add(this.silhouetteAimPivot.position).add(_aimDir);
      this.silhouetteAimPivot.lookAt(_aimTarget);
    }

    this.headWorldPos.set(_posThree.x, _posThree.y + eyeH * gs + 22 * gs, _posThree.z);
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.ringMat.dispose();
    this.weaponSurface?.dispose();
    if (this.tf2BodyGeometry) this.tf2BodyGeometry.dispose();
    for (const m of this.tf2BodyMats) m.dispose();
    if (this.tf2BodyXRayMat) this.tf2BodyXRayMat.dispose();
    if (this.weaponAttach) {
      for (const m of this.weaponAttach.materials) m.dispose();
      this.weaponAttach.xrayMat.dispose();
    }
    this.clearCosmetics();
  }
}
