import * as THREE from 'three';
import {
  ActiveDetonationSample,
  ActiveProjectileSample,
  PROJ_KIND_PIPE,
  PROJ_KIND_ROCKET,
  PROJ_KIND_STICKY,
} from '../engine/RunTrack';
import { sourceToThree } from '../engine/coords';
import { SharedLightingUniforms } from './DynamicLights';
import {
  applyChamsToShaderMaterial,
  resolveRocketChamsUniforms,
  type WeaponAndProjectileChamsConfig,
} from './WeaponChams';
import {
  createStickyOutlineMaterial,
  createStickyXRayMaterial,
  createTf2ProjectileMaterials,
  LoadedTf2Model,
  loadTf2Model,
  Tf2ModelKey,
} from './Tf2AssetLoader';

export type StickyOutlineMode = 'runner' | 'custom' | 'team' | 'rainbow';

export interface ProjectileFxConfig {
  useTf2Models: boolean;
  showStickyOutlines: boolean;
  stickyOutlineMode: StickyOutlineMode;
  stickyOutlineColor: string;
  stickyOutlineWidth: number; // 0.5 .. 2.5
  stickyOutlineXRay: boolean;
}

const MAX_PROJECTILES = 32;
const MAX_DETONATIONS = 16;

const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _target = new THREE.Vector3();
const _alignOffset = new THREE.Vector3();
const _chamsCol1 = new THREE.Color();
const _chamsCol2 = new THREE.Color();

function parseCssHex(css: string, fallback: number): number {
  const clean = css.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

/**
 * Inspects a TF2 `w_rocket.mdl` geometry to align its long axis to Three.js `+Z`
 * with the tapered warhead nose pointing forward (`+Z`) and wide tail fins at `-Z`.
 */
function computeRocketAlignment(model: LoadedTf2Model): {
  euler: THREE.Euler;
  offset: THREE.Vector3;
  halfLength: number;
} {
  const bMin = model.boundsMin;
  const bMax = model.boundsMax;
  const cx = (bMin[0] + bMax[0]) * 0.5;
  const cy = (bMin[1] + bMax[1]) * 0.5;
  const cz = (bMin[2] + bMax[2]) * 0.5;
  const extX = bMax[0] - bMin[0];
  const extY = bMax[1] - bMin[1];
  const extZ = bMax[2] - bMin[2];

  let longAxis: 0 | 1 | 2 = 0;
  let maxExt = extX;
  if (extY > maxExt) {
    longAxis = 1;
    maxExt = extY;
  }
  if (extZ > maxExt) {
    longAxis = 2;
    maxExt = extZ;
  }

  // Compare average cross-sectional radius near the +end vs -end of the long axis.
  // The TF2 rocket's tapered warhead tip has a smaller radius than its 4 wide tail fins!
  const posAttr = model.geometry.getAttribute('position');
  let posRadSum = 0;
  let posCount = 0;
  let negRadSum = 0;
  let negCount = 0;
  const minL = bMin[longAxis];
  const maxL = bMax[longAxis];
  const spanL = Math.max(0.01, maxL - minL);
  const center = [cx, cy, cz];

  if (posAttr) {
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const p0 = arr[i];
      const p1 = arr[i + 1];
      const p2 = arr[i + 2];
      const vLong = longAxis === 0 ? p0 : longAxis === 1 ? p1 : p2;
      const frac = (vLong - minL) / spanL;
      const d0 = longAxis === 0 ? 0 : p0 - center[0];
      const d1 = longAxis === 1 ? 0 : p1 - center[1];
      const d2 = longAxis === 2 ? 0 : p2 - center[2];
      const rad = Math.hypot(d0, d1, d2);
      if (frac > 0.78) {
        posRadSum += rad;
        posCount++;
      } else if (frac < 0.22) {
        negRadSum += rad;
        negCount++;
      }
    }
  }

  // Default to +axis forward if ambiguous; flip if the -axis end is clearly the tapered nose
  const posAvgRad = posCount > 0 ? posRadSum / posCount : 1;
  const negAvgRad = negCount > 0 ? negRadSum / negCount : 1;
  const noseIsPositive = posAvgRad <= negAvgRad * 1.05;

  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  if (longAxis === 0) {
    // Rotate +X -> +Z via Y = -PI/2; -X -> +Z via Y = +PI/2
    euler.set(0, noseIsPositive ? -Math.PI / 2 : Math.PI / 2, 0);
  } else if (longAxis === 1) {
    // Rotate +Y -> +Z via X = +PI/2; -Y -> +Z via X = -PI/2
    euler.set(noseIsPositive ? Math.PI / 2 : -Math.PI / 2, 0, 0);
  } else {
    // Long axis is already Z
    euler.set(0, noseIsPositive ? 0 : Math.PI, 0);
  }

  const offset = new THREE.Vector3(-cx, -cy, -cz).applyEuler(euler);
  return { euler, offset, halfLength: Math.max(6, maxExt * 0.5) };
}

interface RocketSlot {
  root: THREE.Group;
  fallback: THREE.Mesh;
  tf2Mesh: THREE.Mesh | null;
  flame: THREE.Mesh;
}

interface PipeSlot {
  root: THREE.Group;
  fallback: THREE.Mesh;
  tf2Mesh: THREE.Mesh | null;
}

interface StickySlot {
  root: THREE.Group;
  fallback: THREE.Mesh;
  fallbackOutline: THREE.Mesh;
  fallbackXRay: THREE.Mesh;
  tf2Mesh: THREE.Mesh | null;
  tf2Outline: THREE.Mesh | null;
  tf2XRay: THREE.Mesh | null;
}

/**
 * Pooled Three.js renderer for a single run's TF2 rockets, pipes, stickybombs (with JumpHUD
 * silhouette + X-Ray outlines), and detonation rings. Zero allocations per frame.
 */
export class ProjectileRenderer {
  readonly group = new THREE.Group();

  private rocketSlots: RocketSlot[] = [];
  private pipeSlots: PipeSlot[] = [];
  private stickySlots: StickySlot[] = [];
  private readonly burstGeo = new THREE.PlaneGeometry(2, 2);
  private readonly bursts: THREE.ShaderMaterial[] = [];
  private detMeshes: THREE.Mesh[] = [];

  private rocketGeo: THREE.BufferGeometry;
  private rocketFlameGeo: THREE.BufferGeometry;
  private pipeGeo: THREE.BufferGeometry;
  private stickyGeo: THREE.BufferGeometry;
  private detGeo: THREE.BufferGeometry;

  private rocketMat: THREE.MeshBasicMaterial;
  private rocketFlameMat: THREE.MeshBasicMaterial;
  private pipeMat: THREE.MeshBasicMaterial;
  private stickyMat: THREE.MeshBasicMaterial;
  private detMaterials: THREE.MeshBasicMaterial[] = [];

  // JumpHUD sticky outline materials (fallback octahedron & real w_stickybomb.mdl)
  private fallbackStickyOutlineMat: THREE.ShaderMaterial;
  private fallbackStickyXRayMat: THREE.ShaderMaterial;
  private tf2StickyOutlineMat: THREE.ShaderMaterial | null = null;
  private tf2StickyXRayMat: THREE.ShaderMaterial | null = null;

  // Real TF2 projectile model assets (lazily loaded on demand)
  private sharedLighting?: SharedLightingUniforms;
  private rocketTf2Model: LoadedTf2Model | null = null;
  private rocketTf2Mats: THREE.ShaderMaterial[] = [];
  private rocketTf2Requested = false;
  private rocketFlameTailZ = -14.5;

  private stickyTf2Model: LoadedTf2Model | null = null;
  private stickyTf2Mats: THREE.ShaderMaterial[] = [];
  private stickyTf2KeyLoaded: Tf2ModelKey | null = null;
  private stickyTf2RequestedKey: Tf2ModelKey | null = null;

  private pipeTf2Model: LoadedTf2Model | null = null;
  private pipeTf2Mats: THREE.ShaderMaterial[] = [];
  private pipeTf2KeyLoaded: Tf2ModelKey | null = null;
  private pipeTf2RequestedKey: Tf2ModelKey | null = null;

  private accentHex: number;
  private useBluSkin = true;
  private isStandardStyle = false;
  private isGhostStyle = false;
  private ghostOpacity = 0.45;
  private projectileScale = 1.0;
  private isXRay = false;
  private disposed = false;
  private chamsConfig?: WeaponAndProjectileChamsConfig;

  private fxConfig: ProjectileFxConfig = {
    useTf2Models: true,
    showStickyOutlines: true,
    stickyOutlineMode: 'runner',
    stickyOutlineColor: '#22d3ee',
    stickyOutlineWidth: 1.2,
    stickyOutlineXRay: true,
  };

  constructor(accentHex: number, sharedLighting?: SharedLightingUniforms) {
    this.accentHex = accentHex;
    this.sharedLighting = sharedLighting;

    // Fallback rocket cone oriented along +Z so lookAt aims nose forward
    this.rocketGeo = new THREE.ConeGeometry(4.5, 22, 8);
    this.rocketGeo.rotateX(Math.PI / 2);

    this.rocketFlameGeo = new THREE.ConeGeometry(2.1, 8.5, 8);
    this.rocketFlameGeo.rotateX(-Math.PI / 2);

    this.pipeGeo = new THREE.CylinderGeometry(4.2, 4.2, 11, 10);
    this.pipeGeo.rotateX(Math.PI / 2);

    this.stickyGeo = new THREE.OctahedronGeometry(6.5, 0);
    this.detGeo = new THREE.SphereGeometry(1, 14, 10);

    this.rocketMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 1.0 });
    this.rocketFlameMat = new THREE.MeshBasicMaterial({
      color: 0xffa73b,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.pipeMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 1.0 });
    this.stickyMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 1.0 });

    this.fallbackStickyOutlineMat = createStickyOutlineMaterial(accentHex);
    this.fallbackStickyXRayMat = createStickyXRayMaterial(accentHex);

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      // Rocket slot
      const rRoot = new THREE.Group();
      const rFallback = new THREE.Mesh(this.rocketGeo, this.rocketMat);
      const flame = new THREE.Mesh(this.rocketFlameGeo, this.rocketFlameMat);
      flame.position.set(0, 0, -14.5);
      flame.visible = false;
      rRoot.add(rFallback, flame);
      rRoot.visible = false;
      this.group.add(rRoot);
      this.rocketSlots.push({ root: rRoot, fallback: rFallback, tf2Mesh: null, flame });

      // Pipe slot
      const pRoot = new THREE.Group();
      const pFallback = new THREE.Mesh(this.pipeGeo, this.pipeMat);
      pRoot.add(pFallback);
      pRoot.visible = false;
      this.group.add(pRoot);
      this.pipeSlots.push({ root: pRoot, fallback: pFallback, tf2Mesh: null });

      // Sticky slot (with JumpHUD outline + occluded X-Ray pass)
      const sRoot = new THREE.Group();
      const sFallback = new THREE.Mesh(this.stickyGeo, this.stickyMat);
      const sFallbackOutline = new THREE.Mesh(this.stickyGeo, this.fallbackStickyOutlineMat);
      sFallbackOutline.renderOrder = 4;
      const sFallbackXRay = new THREE.Mesh(this.stickyGeo, this.fallbackStickyXRayMat);
      sFallbackXRay.renderOrder = 13;
      sRoot.add(sFallback, sFallbackOutline, sFallbackXRay);
      sRoot.visible = false;
      this.group.add(sRoot);
      this.stickySlots.push({
        root: sRoot,
        fallback: sFallback,
        fallbackOutline: sFallbackOutline,
        fallbackXRay: sFallbackXRay,
        tf2Mesh: null,
        tf2Outline: null,
        tf2XRay: null,
      });
    }

    for (let i = 0; i < MAX_DETONATIONS; i++) {
      const m = new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.45,
        wireframe: false,
        depthWrite: false,
      });
      this.detMaterials.push(m);
      const d = new THREE.Mesh(this.detGeo, m);
      d.visible = false;
      this.group.add(d);
      this.detMeshes.push(d);
    }

    this.applyColorPalette();
    this.syncVisibilityFlags();
  }

  prepareModels(projectiles: readonly { kind: number }[]): void {
    if (projectiles.some(p => p.kind === PROJ_KIND_ROCKET)) this.ensureRocketModelLoaded();
    if (projectiles.some(p => p.kind === PROJ_KIND_STICKY)) this.ensureStickyModelLoaded();
    if (projectiles.some(p => p.kind === PROJ_KIND_PIPE)) this.ensurePipeModelLoaded();
  }

  private ensureRocketModelLoaded(): void {
    if (!this.fxConfig.useTf2Models || this.rocketTf2Requested || this.disposed) return;
    this.rocketTf2Requested = true;
    loadTf2Model('w_rocket').then((model) => {
      if (this.disposed || !model) return;
      this.rocketTf2Model = model;
      this.rocketTf2Mats = createTf2ProjectileMaterials(
        model,
        this.accentHex,
        this.isStandardStyle,
        this.sharedLighting,
      );
      const align = computeRocketAlignment(model);
      this.rocketFlameTailZ = -(align.halfLength + 1.9);

      for (const slot of this.rocketSlots) {
        const mesh = new THREE.Mesh(model.geometry, this.rocketTf2Mats);
        mesh.rotation.copy(align.euler);
        mesh.position.copy(align.offset);
        mesh.frustumCulled = false;
        slot.root.add(mesh);
        slot.tf2Mesh = mesh;
      }
      this.applyColorPalette();
      this.applyXRayAndGhostToMaterials();
      this.syncVisibilityFlags();
    });
  }

  private ensureStickyModelLoaded(): void {
    if (!this.fxConfig.useTf2Models || this.disposed) return;
    const desiredKey: Tf2ModelKey = this.useBluSkin ? 'w_stickybomb_blu' : 'w_stickybomb';
    if (this.stickyTf2KeyLoaded === desiredKey || this.stickyTf2RequestedKey === desiredKey) return;
    this.stickyTf2RequestedKey = desiredKey;

    loadTf2Model(desiredKey).then((model) => {
      if (this.disposed || !model) return;
      if (this.stickyTf2RequestedKey !== desiredKey) return;

      // Remove previous skin meshes/materials cleanly
      this.disposeStickyTf2Resources();

      this.stickyTf2Model = model;
      this.stickyTf2KeyLoaded = desiredKey;
      this.stickyTf2Mats = createTf2ProjectileMaterials(
        model,
        this.accentHex,
        this.isStandardStyle,
        this.sharedLighting,
      );

      const cx = (model.boundsMin[0] + model.boundsMax[0]) * 0.5;
      const cy = (model.boundsMin[1] + model.boundsMax[1]) * 0.5;
      const cz = (model.boundsMin[2] + model.boundsMax[2]) * 0.5;
      const outlineHex = this.resolveStickyOutlineHex();
      this.tf2StickyOutlineMat = createStickyOutlineMaterial(outlineHex, [cx, cy, cz]);
      this.tf2StickyXRayMat = createStickyXRayMaterial(outlineHex, [cx, cy, cz]);

      _alignOffset.set(-cx, -cy, -cz);
      for (const slot of this.stickySlots) {
        const mesh = new THREE.Mesh(model.geometry, this.stickyTf2Mats);
        mesh.position.copy(_alignOffset);
        mesh.frustumCulled = false;

        const outlineMesh = new THREE.Mesh(model.geometry, this.tf2StickyOutlineMat);
        outlineMesh.position.copy(_alignOffset);
        outlineMesh.frustumCulled = false;
        outlineMesh.renderOrder = 4;

        const xrayMesh = new THREE.Mesh(model.geometry, this.tf2StickyXRayMat);
        xrayMesh.position.copy(_alignOffset);
        xrayMesh.frustumCulled = false;
        xrayMesh.renderOrder = 13;

        slot.root.add(mesh, outlineMesh, xrayMesh);
        slot.tf2Mesh = mesh;
        slot.tf2Outline = outlineMesh;
        slot.tf2XRay = xrayMesh;
      }

      this.applyColorPalette();
      this.applyXRayAndGhostToMaterials();
      this.syncVisibilityFlags();
    });
  }

  private ensurePipeModelLoaded(): void {
    if (!this.fxConfig.useTf2Models || this.disposed) return;
    const desiredKey: Tf2ModelKey = this.useBluSkin ? 'w_pipe_blu' : 'w_pipe';
    if (this.pipeTf2KeyLoaded === desiredKey || this.pipeTf2RequestedKey === desiredKey) return;
    this.pipeTf2RequestedKey = desiredKey;

    loadTf2Model(desiredKey).then((model) => {
      if (this.disposed || !model) return;
      if (this.pipeTf2RequestedKey !== desiredKey) return;

      this.disposePipeTf2Resources();

      this.pipeTf2Model = model;
      this.pipeTf2KeyLoaded = desiredKey;
      this.pipeTf2Mats = createTf2ProjectileMaterials(
        model,
        this.accentHex,
        this.isStandardStyle,
        this.sharedLighting,
      );

      const cx = (model.boundsMin[0] + model.boundsMax[0]) * 0.5;
      const cy = (model.boundsMin[1] + model.boundsMax[1]) * 0.5;
      const cz = (model.boundsMin[2] + model.boundsMax[2]) * 0.5;
      _alignOffset.set(-cx, -cy, -cz);

      for (const slot of this.pipeSlots) {
        const mesh = new THREE.Mesh(model.geometry, this.pipeTf2Mats);
        mesh.position.copy(_alignOffset);
        mesh.frustumCulled = false;
        slot.root.add(mesh);
        slot.tf2Mesh = mesh;
      }

      this.applyColorPalette();
      this.applyXRayAndGhostToMaterials();
      this.syncVisibilityFlags();
    });
  }

  private disposeStickyTf2Resources(): void {
    for (const slot of this.stickySlots) {
      if (slot.tf2Mesh) {
        slot.root.remove(slot.tf2Mesh);
        slot.tf2Mesh = null;
      }
      if (slot.tf2Outline) {
        slot.root.remove(slot.tf2Outline);
        slot.tf2Outline = null;
      }
      if (slot.tf2XRay) {
        slot.root.remove(slot.tf2XRay);
        slot.tf2XRay = null;
      }
    }
    for (const m of this.stickyTf2Mats) m.dispose();
    this.stickyTf2Mats = [];
    if (this.tf2StickyOutlineMat) {
      this.tf2StickyOutlineMat.dispose();
      this.tf2StickyOutlineMat = null;
    }
    if (this.tf2StickyXRayMat) {
      this.tf2StickyXRayMat.dispose();
      this.tf2StickyXRayMat = null;
    }
    this.stickyTf2Model = null;
    this.stickyTf2KeyLoaded = null;
  }

  private disposePipeTf2Resources(): void {
    for (const slot of this.pipeSlots) {
      if (slot.tf2Mesh) {
        slot.root.remove(slot.tf2Mesh);
        slot.tf2Mesh = null;
      }
    }
    for (const m of this.pipeTf2Mats) m.dispose();
    this.pipeTf2Mats = [];
    this.pipeTf2Model = null;
    this.pipeTf2KeyLoaded = null;
  }

  private resolveStickyOutlineHex(): number {
    switch (this.fxConfig.stickyOutlineMode) {
      case 'custom':
        return parseCssHex(this.fxConfig.stickyOutlineColor, 0x22d3ee);
      case 'team':
        return this.useBluSkin ? 0x38bdf8 : 0xf43f5e;
      case 'runner':
      case 'rainbow':
      default:
        return this.accentHex;
    }
  }

  private syncVisibilityFlags(): void {
    const useTf2Rocket = this.fxConfig.useTf2Models && this.rocketTf2Model !== null;
    const useTf2Sticky = this.fxConfig.useTf2Models && this.stickyTf2Model !== null;
    const useTf2Pipe = this.fxConfig.useTf2Models && this.pipeTf2Model !== null;

    const showFlame = useTf2Rocket || this.isStandardStyle;
    const flameZ = useTf2Rocket ? this.rocketFlameTailZ : -14.5;

    for (const s of this.rocketSlots) {
      s.fallback.visible = !useTf2Rocket;
      if (s.tf2Mesh) s.tf2Mesh.visible = useTf2Rocket;
      s.flame.visible = showFlame;
      s.flame.position.z = flameZ;
    }

    for (const s of this.pipeSlots) {
      s.fallback.visible = !useTf2Pipe;
      if (s.tf2Mesh) s.tf2Mesh.visible = useTf2Pipe;
    }

    const showOutline = this.fxConfig.showStickyOutlines;
    const showStickyXRay = showOutline && this.fxConfig.stickyOutlineXRay && !this.isXRay;

    for (const s of this.stickySlots) {
      s.fallback.visible = !useTf2Sticky;
      s.fallbackOutline.visible = !useTf2Sticky && showOutline;
      s.fallbackXRay.visible = !useTf2Sticky && showStickyXRay;
      if (s.tf2Mesh) s.tf2Mesh.visible = useTf2Sticky;
      if (s.tf2Outline) s.tf2Outline.visible = useTf2Sticky && showOutline;
      if (s.tf2XRay) s.tf2XRay.visible = useTf2Sticky && showStickyXRay;
    }
  }

  update(
    active: ActiveProjectileSample[],
    activeCount: number,
    detonations: ActiveDetonationSample[],
    detonationCount: number,
    elapsedSec = 0,
    blastStyle: 'burst' | 'classic' = 'burst',
  ): void {
    // Advance animated uniforms (JumpHUD sticky outline pulse & rainbow)
    this.fallbackStickyOutlineMat.uniforms.uTime.value = elapsedSec;
    this.fallbackStickyXRayMat.uniforms.uTime.value = elapsedSec;
    if (this.tf2StickyOutlineMat) {
      this.tf2StickyOutlineMat.uniforms.uTime.value = elapsedSec;
    }
    if (this.tf2StickyXRayMat) {
      this.tf2StickyXRayMat.uniforms.uTime.value = elapsedSec;
    }

    // Update Rocket / Projectile Chams uniforms (reuses all 20 Chams Studio styles)
    const projOp = this.isGhostStyle ? this.ghostOpacity : 1.0;
    const resolvedProjChams = resolveRocketChamsUniforms(
      this.chamsConfig,
      this.accentHex,
      _chamsCol1,
      _chamsCol2,
    );
    if (resolvedProjChams.enabled) {
      const wantsTrans =
        projOp < 0.99 ||
        resolvedProjChams.opacity < 0.99 ||
        resolvedProjChams.styleIndex === 1 ||
        resolvedProjChams.styleIndex === 5 ||
        resolvedProjChams.styleIndex === 10 ||
        resolvedProjChams.styleIndex === 11 ||
        resolvedProjChams.styleIndex === 19;
      for (const list of [this.rocketTf2Mats, this.stickyTf2Mats, this.pipeTf2Mats]) {
        for (const m of list) {
          applyChamsToShaderMaterial(m, resolvedProjChams, elapsedSec, projOp);
          if (m.transparent !== wantsTrans) {
            m.transparent = wantsTrans;
            m.needsUpdate = true;
          }
        }
      }
      this.rocketMat.color.copy(resolvedProjChams.color);
      this.pipeMat.color.copy(resolvedProjChams.color);
      this.stickyMat.color.copy(resolvedProjChams.color);
    } else {
      for (const m of this.rocketTf2Mats) {
        if (m.uniforms.uChamsStyle) m.uniforms.uChamsStyle.value = 0;
        if (m.uniforms.uTime) m.uniforms.uTime.value = elapsedSec;
      }
      for (const m of this.stickyTf2Mats) {
        if (m.uniforms.uChamsStyle) m.uniforms.uChamsStyle.value = 0;
        if (m.uniforms.uTime) m.uniforms.uTime.value = elapsedSec;
      }
      for (const m of this.pipeTf2Mats) {
        if (m.uniforms.uChamsStyle) m.uniforms.uChamsStyle.value = 0;
        if (m.uniforms.uTime) m.uniforms.uTime.value = elapsedSec;
      }
    }

    // Subtle thruster flame flicker
    const flicker = 0.85 + 0.25 * Math.sin(elapsedSec * 48.0);

    let rIdx = 0;
    let pIdx = 0;
    let sIdx = 0;

    for (let i = 0; i < activeCount; i++) {
      const item = active[i];
      sourceToThree(item.x, item.y, item.z, _pos);

      if (item.kind === PROJ_KIND_ROCKET && rIdx < MAX_PROJECTILES) {
        if (this.fxConfig.useTf2Models && !this.rocketTf2Requested) {
          this.ensureRocketModelLoaded();
        }
        const slot = this.rocketSlots[rIdx++];
        slot.root.visible = true;
        slot.root.position.copy(_pos);
        slot.root.scale.setScalar(this.projectileScale);
        if (slot.flame.visible) {
          slot.flame.scale.set(1.0, 1.0, flicker);
        }
        sourceToThree(item.vx, item.vy, item.vz, _dir);
        if (_dir.lengthSq() > 1e-6) {
          _dir.normalize();
          _target.copy(_pos).addScaledVector(_dir, 100);
          slot.root.lookAt(_target);
        }
      } else if (item.kind === PROJ_KIND_PIPE && pIdx < MAX_PROJECTILES) {
        if (this.fxConfig.useTf2Models && this.pipeTf2RequestedKey === null) {
          this.ensurePipeModelLoaded();
        }
        const slot = this.pipeSlots[pIdx++];
        slot.root.visible = true;
        slot.root.position.copy(_pos);
        slot.root.scale.setScalar(this.projectileScale);
        sourceToThree(item.vx, item.vy, item.vz, _dir);
        if (_dir.lengthSq() > 0.01) {
          _dir.normalize();
          _target.copy(_pos).addScaledVector(_dir, 100);
          slot.root.lookAt(_target);
          slot.root.rotateZ(elapsedSec * 7.5 + pIdx * 1.3);
        }
      } else if (item.kind === PROJ_KIND_STICKY && sIdx < MAX_PROJECTILES) {
        if (this.fxConfig.useTf2Models && this.stickyTf2RequestedKey === null) {
          this.ensureStickyModelLoaded();
        }
        const slot = this.stickySlots[sIdx++];
        slot.root.visible = true;
        slot.root.position.copy(_pos);
        slot.root.scale.setScalar(this.projectileScale);
        sourceToThree(item.vx, item.vy, item.vz, _dir);
        if (_dir.lengthSq() > 25.0) {
          // Spinning through the air
          slot.root.rotation.set(
            elapsedSec * 6.5 + sIdx * 1.1,
            elapsedSec * 5.0 + sIdx * 0.7,
            0,
          );
        } else {
          // Planted on a wall/floor: deterministic resting angle so spikes look natural & steady
          const seed = Math.abs(Math.floor(item.x * 0.25) * 73 + Math.floor(item.y * 0.25) * 19 + Math.floor(item.z * 0.25) * 37);
          slot.root.rotation.set(
            (seed % 628) * 0.01,
            ((seed * 7) % 628) * 0.01,
            ((seed * 13) % 628) * 0.01,
          );
        }
      } else if (rIdx < MAX_PROJECTILES) {
        if (this.fxConfig.useTf2Models && !this.rocketTf2Requested) {
          this.ensureRocketModelLoaded();
        }
        const slot = this.rocketSlots[rIdx++];
        slot.root.visible = true;
        slot.root.position.copy(_pos);
        slot.root.scale.setScalar(this.projectileScale);
        if (slot.flame.visible) {
          slot.flame.scale.set(1.0, 1.0, flicker);
        }
        sourceToThree(item.vx, item.vy, item.vz, _dir);
        if (_dir.lengthSq() > 1e-6) {
          _dir.normalize();
          _target.copy(_pos).addScaledVector(_dir, 100);
          slot.root.lookAt(_target);
        }
      }
    }

    for (let i = rIdx; i < MAX_PROJECTILES; i++) this.rocketSlots[i].root.visible = false;
    for (let i = pIdx; i < MAX_PROJECTILES; i++) this.pipeSlots[i].root.visible = false;
    for (let i = sIdx; i < MAX_PROJECTILES; i++) this.stickySlots[i].root.visible = false;

    const dCount = Math.min(detonationCount, MAX_DETONATIONS);
    const detOpScale = this.isGhostStyle ? this.ghostOpacity : 1.0;
    for (let i = 0; i < dCount; i++) {
      const det = detonations[i];
      const mesh = this.detMeshes[i];
      const mat = this.detMaterials[i];
      sourceToThree(det.x, det.y, det.z, _pos);
      mesh.visible = detOpScale > 0.02;
      mesh.position.copy(_pos);
      if (blastStyle === 'burst' && det.kind === PROJ_KIND_ROCKET) {
        const burst = this.burstMaterial(i);
        burst.uniforms.uAge.value = det.ageNormalized;
        burst.uniforms.uOpacity.value = detOpScale;
        burst.uniforms.uSeed.value = (det.x + det.z * 3) % 6.28;
        burst.depthTest = !this.isXRay;
        mesh.material = burst;
        mesh.geometry = this.burstGeo;
        mesh.scale.setScalar(16 + 65 * Math.sqrt(det.ageNormalized));
        continue;
      }
      mesh.geometry = this.detGeo;
      mesh.material = mat;
      const radius = 14 + det.ageNormalized * 90;
      mesh.scale.setScalar(radius);
      mat.opacity = Math.max(0, (1 - det.ageNormalized) * 0.42 * detOpScale);
    }
    for (let i = dCount; i < MAX_DETONATIONS; i++) {
      this.detMeshes[i].visible = false;
    }
  }

  private burstMaterial(index: number): THREE.ShaderMaterial {
    if (this.bursts[index]) return this.bursts[index];
    const mat = new THREE.ShaderMaterial({
      uniforms: { uAge: { value: 0 }, uOpacity: { value: 1 }, uSeed: { value: 0 } },
      transparent: true, depthWrite: false,
      vertexShader: `
        varying vec2 vPoint;
        void main() {
          vPoint = position.xy;
          vec4 center = modelViewMatrix * vec4(0.,0.,0.,1.);
          center.xy += position.xy * length(modelViewMatrix[0].xyz);
          gl_Position = projectionMatrix * center;
        }`,
      fragmentShader: `
        varying vec2 vPoint;
        uniform float uAge, uOpacity, uSeed;
        void main() {
          vec2 p = vPoint;
          float angle = atan(p.y, p.x + 0.00001) + uSeed;
          float radial = length(p);
          float lobes = 0.74 + .10*sin(5.*angle) + .07*sin(8.*angle + uAge);
          float cloud = 1. - smoothstep(lobes-.28,lobes,radial);
          float heat = (1.-smoothstep(.05,.8,uAge)) * (1.-smoothstep(.03,lobes,radial));
          vec3 color = mix(vec3(.30,.26,.23), vec3(1.,.40,.08), smoothstep(.0,.38,heat));
          color = mix(color, vec3(1.,.92,.60), smoothstep(.4,.85,heat));
          float sparks = pow(max(0.,cos(angle*11.+sin(angle*4.))),18.)
                       * smoothstep(.38,.68,radial)*(1.-smoothstep(.7,1.,radial))*(1.-uAge);
          float alpha = max(cloud,sparks)*(1.-smoothstep(.3,1.,uAge))*uOpacity;
          if (alpha < .008) discard;
          gl_FragColor = vec4(mix(color,vec3(1.,.69,.19),sparks),alpha);
        }`,
    });
    this.bursts[index] = mat;
    return mat;
  }

  private applyColorPalette(): void {
    const stdVal = this.isStandardStyle ? 1.0 : 0.0;
    const useTf2Rocket = this.fxConfig.useTf2Models && this.rocketTf2Model !== null;

    if (this.isStandardStyle || useTf2Rocket) {
      this.rocketMat.color.setHex(0x5b6156);
      this.pipeMat.color.setHex(0x4b515c);
      this.stickyMat.color.setHex(0x3f434b);
      for (const m of this.detMaterials) {
        m.color.setHex(this.isStandardStyle ? 0xff9436 : this.accentHex);
      }
    } else {
      this.rocketMat.color.setHex(this.accentHex);
      this.pipeMat.color.setHex(0xf97316);
      this.stickyMat.color.setHex(this.accentHex);
      for (const m of this.detMaterials) {
        m.color.setHex(this.accentHex);
      }
    }

    for (const m of this.rocketTf2Mats) {
      m.uniforms.uColor.value.setHex(this.accentHex);
      m.uniforms.uStandardMode.value = stdVal;
    }
    for (const m of this.stickyTf2Mats) {
      m.uniforms.uColor.value.setHex(this.accentHex);
      m.uniforms.uStandardMode.value = stdVal;
    }
    for (const m of this.pipeTf2Mats) {
      m.uniforms.uColor.value.setHex(this.accentHex);
      m.uniforms.uStandardMode.value = stdVal;
    }

    // Update JumpHUD stickybomb outline uniforms
    const outlineHex = this.resolveStickyOutlineHex();
    const isRainbow = this.fxConfig.stickyOutlineMode === 'rainbow' ? 1.0 : 0.0;
    const widthVal = Math.max(0.4, Math.min(3.5, this.fxConfig.stickyOutlineWidth)) * 1.15;

    const updateOutlineMat = (mat: THREE.ShaderMaterial | null, widthScale: number) => {
      if (!mat) return;
      mat.uniforms.uColor.value.setHex(outlineHex);
      mat.uniforms.uRainbow.value = isRainbow;
      mat.uniforms.uOutlineWidth.value = widthVal * widthScale;
    };
    updateOutlineMat(this.fallbackStickyOutlineMat, 1.0);
    updateOutlineMat(this.fallbackStickyXRayMat, 0.85);
    updateOutlineMat(this.tf2StickyOutlineMat, 1.0);
    updateOutlineMat(this.tf2StickyXRayMat, 0.85);
  }

  private applyXRayAndGhostToMaterials(): void {
    const dt = !this.isXRay;
    const op = this.isGhostStyle ? this.ghostOpacity : 1.0;
    const dw = op >= 0.99;
    const ro = this.isXRay ? 14 : 0;

    this.rocketMat.depthTest = dt;
    this.rocketMat.opacity = op;
    this.rocketMat.depthWrite = dw;
    this.rocketMat.needsUpdate = true;

    this.rocketFlameMat.depthTest = dt;
    this.rocketFlameMat.opacity = 0.92 * op;
    this.rocketFlameMat.needsUpdate = true;

    this.pipeMat.depthTest = dt;
    this.pipeMat.opacity = op;
    this.pipeMat.depthWrite = dw;
    this.pipeMat.needsUpdate = true;

    this.stickyMat.depthTest = dt;
    this.stickyMat.opacity = op;
    this.stickyMat.depthWrite = dw;
    this.stickyMat.needsUpdate = true;

    const applyShaderList = (mats: THREE.ShaderMaterial[]) => {
      for (const m of mats) {
        m.depthTest = dt;
        m.depthWrite = dw;
        m.uniforms.uOpacity.value = op;
        m.needsUpdate = true;
      }
    };
    applyShaderList(this.rocketTf2Mats);
    applyShaderList(this.stickyTf2Mats);
    applyShaderList(this.pipeTf2Mats);

    const outlineOp = (this.isGhostStyle ? 0.68 : 0.95) * op;
    const xrayOp = (this.isGhostStyle ? 0.52 : 0.78) * op;
    const syncOutlineDepth = (mat: THREE.ShaderMaterial | null, baseOp: number, forceDepthTest?: boolean) => {
      if (!mat) return;
      const targetDt = forceDepthTest !== undefined ? forceDepthTest : dt;
      if (mat.depthTest !== targetDt) {
        mat.depthTest = targetDt;
        mat.needsUpdate = true;
      }
      mat.uniforms.uOpacity.value = baseOp;
    };
    syncOutlineDepth(this.fallbackStickyOutlineMat, outlineOp);
    syncOutlineDepth(this.tf2StickyOutlineMat, outlineOp);
    syncOutlineDepth(this.fallbackStickyXRayMat, xrayOp, true);
    syncOutlineDepth(this.tf2StickyXRayMat, xrayOp, true);

    for (const s of this.rocketSlots) {
      s.fallback.renderOrder = ro;
      if (s.tf2Mesh) s.tf2Mesh.renderOrder = ro;
      s.flame.renderOrder = ro + 1;
    }
    for (const s of this.pipeSlots) {
      s.fallback.renderOrder = ro;
      if (s.tf2Mesh) s.tf2Mesh.renderOrder = ro;
    }
    for (const s of this.stickySlots) {
      s.fallback.renderOrder = ro;
      if (s.tf2Mesh) s.tf2Mesh.renderOrder = ro;
      s.fallbackOutline.renderOrder = this.isXRay ? ro - 1 : 4;
      if (s.tf2Outline) s.tf2Outline.renderOrder = this.isXRay ? ro - 1 : 4;
    }
  }

  setTeamSkin(useBlu: boolean): void {
    if (this.useBluSkin === useBlu) return;
    this.useBluSkin = useBlu;
    // Reload team-colored TF2 sticky/pipe models if they were already requested
    if (this.stickyTf2RequestedKey !== null) {
      this.ensureStickyModelLoaded();
    }
    if (this.pipeTf2RequestedKey !== null) {
      this.ensurePipeModelLoaded();
    }
    this.applyColorPalette();
  }

  setFxConfig(cfg: ProjectileFxConfig): void {
    const prevTf2 = this.fxConfig.useTf2Models;
    this.fxConfig = { ...cfg };
    if (cfg.useTf2Models && !prevTf2) {
      // Allow models to load immediately on next active projectile
      if (this.rocketTf2Model === null) this.rocketTf2Requested = false;
    }
    this.applyColorPalette();
    this.syncVisibilityFlags();
  }

  setStandardStyle(standard: boolean): void {
    if (this.isStandardStyle === standard) return;
    this.isStandardStyle = standard;
    this.applyColorPalette();
    this.syncVisibilityFlags();
  }

  setColor(colorHex: number): void {
    this.accentHex = colorHex;
    this.applyColorPalette();
  }

  setChamsConfig(cfg?: WeaponAndProjectileChamsConfig): void {
    this.chamsConfig = cfg;
    this.applyColorPalette();
  }

  setVisualConfig(scale: number, xray: boolean): void {
    this.projectileScale = Math.max(0.5, Math.min(3.5, scale));
    if (this.isXRay !== xray) {
      this.isXRay = xray;
      this.applyXRayAndGhostToMaterials();
      this.syncVisibilityFlags();
    }
  }

  setGhostStyle(ghost: boolean): void {
    if (this.isGhostStyle === ghost) return;
    this.isGhostStyle = ghost;
    this.applyXRayAndGhostToMaterials();
  }

  setGhostOpacity(opacity: number): void {
    const clamped = Math.max(0, Math.min(1, opacity));
    if (Math.abs(this.ghostOpacity - clamped) < 0.001) return;
    this.ghostOpacity = clamped;
    if (this.isGhostStyle) {
      this.applyXRayAndGhostToMaterials();
    }
  }

  hideAll(): void {
    for (const s of this.rocketSlots) {
      s.root.visible = false;
      s.root.quaternion.identity();
    }
    for (const s of this.pipeSlots) {
      s.root.visible = false;
      s.root.quaternion.identity();
    }
    for (const s of this.stickySlots) {
      s.root.visible = false;
      s.root.quaternion.identity();
    }
    for (const m of this.detMeshes) m.visible = false;
  }

  dispose(): void {
    this.disposed = true;
    this.rocketGeo.dispose();
    this.rocketFlameGeo.dispose();
    this.pipeGeo.dispose();
    this.stickyGeo.dispose();
    this.detGeo.dispose();
    this.burstGeo.dispose();
    this.bursts.forEach(mat => mat.dispose());
    this.rocketMat.dispose();
    this.rocketFlameMat.dispose();
    this.pipeMat.dispose();
    this.stickyMat.dispose();
    this.fallbackStickyOutlineMat.dispose();
    this.fallbackStickyXRayMat.dispose();
    for (const m of this.rocketTf2Mats) m.dispose();
    this.disposeStickyTf2Resources();
    this.disposePipeTf2Resources();
    for (const m of this.detMaterials) m.dispose();
  }
}
