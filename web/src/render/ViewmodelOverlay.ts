import * as THREE from 'three';
import { WeaponAppearance, WeaponSurface } from './WeaponSurface';
import {
  DEFAULT_CHAMS_ANIM_SPEED,
  DEFAULT_CHAMS_COLOR2,
  DEFAULT_CHAMS_PATTERN_SCALE,
  getChamsShaderIndex,
  type GhostChamsMode,
} from './ChamsStyles';
import {
  applyChamsToShaderMaterial,
  type ResolvedChamsUniforms,
  resolveWeaponChamsUniforms,
  safeHexColor,
  viewmodelFovToProjScale,
  type WeaponAndProjectileChamsConfig,
} from './WeaponChams';
import { resolveWeaponDef, resolveWeaponModelKey, type WeaponDef } from './WeaponCatalog';
import { SharedLightingUniforms } from './DynamicLights';
import {
  createTf2ViewmodelMaterials,
  loadTf2Model,
  LoadedTf2Model,
  Tf2ModelKey,
} from './Tf2AssetLoader';

export type ViewmodelStyle = 'right' | 'left' | 'original' | 'hidden';

export interface PovHandsChamsConfig {
  mode: GhostChamsMode;
  color: number;
  color2: string;
  animSpeed: number;
  patternScale: number;
  tintStrength: number;
  rimGlow: number;
  opacity: number;
}

interface ArmsEntry {
  model: LoadedTf2Model;
  mesh: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  world: THREE.Matrix4[];
  skin: THREE.Matrix4[];
}

interface BonemergedWeaponEntry {
  key: Tf2ModelKey;
  armsKey: 'pov_soldier_arms' | 'pov_demo_arms';
  model: LoadedTf2Model;
  mesh: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  surface: WeaponSurface;
  world: THREE.Matrix4[];
  skin: THREE.Matrix4[];
  boneMap: Int16Array;
}

const DEFAULT_VM_FOV = 70;
/** Matches TF2 left-arm/left-hand bones on c_soldier_arms (used to hide the floating Original left hand at high FOV). */
const LEFT_ARM_BONE_RE = /(?:^|_)l(?:_|$)|left/;
const _chamsCol1 = new THREE.Color();
const _chamsCol2 = new THREE.Color();
const _armsCol1 = new THREE.Color();
const _armsCol2 = new THREE.Color();

/**
 * First-person TF2 weapon viewmodel attached to a POV camera.
 *
 * Uses authentic TF2 `c_soldier_arms` / `c_demo_arms` rigs with `c_models` weapon
 * bonemerging for every jump loadout weapon (Rocket Launcher, The Original, Rocket Jumper,
 * Cow Mangler 5000, Beggar's Bazooka, Direct Hit, Black Box, Liberty Launcher, Air Strike,
 * Stock Shotgun, Reserve Shooter, Panic Attack, Stickybomb Launcher, Sticky Jumper,
 * Scottish Resistance, Quickiebomb Launcher, Grenade Launcher, Iron Bomber, Loose Cannon,
 * Loch-n-Load, Market Gardener, Shovel, Bottle), with full draw/idle/fire/reload animations,
 * configurable Viewmodel FOV, Minmode offset, and Chams Studio shaders.
 */
export class ViewmodelOverlay {
  readonly root = new THREE.Group();

  // Stylized primitive fallback meshes
  private fallbackGroup = new THREE.Group();
  private barrel: THREE.Mesh;
  private collar: THREE.Mesh;

  // Real TF2 arms + bonemerged c_* weapon meshes
  private tf2Group = new THREE.Group();
  private armsEntries = new Map<'pov_soldier_arms' | 'pov_demo_arms', ArmsEntry>();
  private armsRequested = new Set<'pov_soldier_arms' | 'pov_demo_arms'>();
  private weaponEntries = new Map<string, BonemergedWeaponEntry>();
  private weaponRequested = new Set<string>();

  private playerClass = 'soldier';
  private useTf2Models = true;
  private viewmodelFov = DEFAULT_VM_FOV;
  private viewmodelMinmode = false;
  private recoil = 0;

  // Animation state tracking (draw / fire / reload transitions)
  private lastWeaponId = -1;
  private lastAmmoClip = -1;
  private drawTimer = -1;
  private reloadTimer = -1;
  private reloadHoldTime = 0;
  private hitscanSinceShot = -1;
  private lastAttacking = false;

  // Reusable scratch math (zero per-frame heap allocations)
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private nextQuat = new THREE.Quaternion();
  private unit = new THREE.Vector3(1, 1, 1);
  private vmOffset = new THREE.Vector3();
  // Source (+X fwd, +Y left, +Z up) -> Three.js Camera (+X right, +Y up, -Z fwd)
  private sourceToCamera = new THREE.Matrix4().set(
    0, -1, 0, 0,
    0, 0, 1, 0,
    -1, 0, 0, 0,
    0, 0, 0, 1,
  );

  private accent: number;
  appearance!: WeaponAppearance;
  chamsConfig?: WeaponAndProjectileChamsConfig;
  playerChams?: PovHandsChamsConfig;
  blue = false;
  private disposed = false;
  private sharedLighting?: SharedLightingUniforms;

  constructor(accentColor: number, sharedLighting?: SharedLightingUniforms) {
    this.accent = accentColor;
    this.sharedLighting = sharedLighting;
    const bodyMat = new THREE.MeshBasicMaterial({ color: 0x3f434a });
    const collarMat = new THREE.MeshBasicMaterial({ color: accentColor });

    const barrelGeo = new THREE.CylinderGeometry(2.1, 2.5, 24, 12);
    barrelGeo.rotateX(Math.PI / 2);
    this.barrel = new THREE.Mesh(barrelGeo, bodyMat);

    const collarGeo = new THREE.CylinderGeometry(2.8, 2.8, 3.2, 12);
    collarGeo.rotateX(Math.PI / 2);
    this.collar = new THREE.Mesh(collarGeo, collarMat);
    this.collar.position.set(0, 0, -9.5);

    this.fallbackGroup.add(this.barrel, this.collar);
    this.root.add(this.fallbackGroup);
    this.root.add(this.tf2Group);
    this.root.renderOrder = 999;
  }

  setPlayerClass(playerClass: string): void {
    this.playerClass = playerClass.toLowerCase();
  }

  setUseTf2Models(enabled: boolean): void {
    this.useTf2Models = enabled;
  }

  setViewmodelFov(fovDeg: number): void {
    this.viewmodelFov = Math.max(54, Math.min(100, Number.isFinite(fovDeg) ? fovDeg : DEFAULT_VM_FOV));
  }

  setViewmodelMinmode(minmode: boolean): void {
    this.viewmodelMinmode = Boolean(minmode);
  }

  setAccentColor(hex: number): void {
    this.accent = hex;
  }

  setChamsConfig(cfg?: WeaponAndProjectileChamsConfig): void {
    this.chamsConfig = cfg;
  }

  setPlayerChams(cfg?: PovHandsChamsConfig): void {
    this.playerChams = cfg;
  }

  private ensureArmsLoaded(armsKey: 'pov_soldier_arms' | 'pov_demo_arms'): ArmsEntry | null {
    const existing = this.armsEntries.get(armsKey);
    if (existing) return existing;

    if (!this.armsRequested.has(armsKey)) {
      this.armsRequested.add(armsKey);
      loadTf2Model(armsKey).then((model) => {
        if (this.disposed || !model) return;
        const materials = createTf2ViewmodelMaterials(model, this.sharedLighting);
        const skin = model.bones.map(() => new THREE.Matrix4());
        const world = model.bones.map(() => new THREE.Matrix4());
        for (const mat of materials) {
          mat.defines = { ...mat.defines, POV_BONES: Math.max(1, skin.length) };
          mat.uniforms.uBones = { value: skin };
        }
        const mesh = new THREE.Mesh(model.geometry, materials);
        mesh.renderOrder = 998;
        mesh.frustumCulled = false;
        mesh.visible = false;
        this.tf2Group.add(mesh);
        this.armsEntries.set(armsKey, { model, mesh, materials, world, skin });
        // Remap any weapons already loaded for these arms
        for (const wep of this.weaponEntries.values()) {
          if (wep.armsKey === armsKey) {
            this.remapWeaponBones(wep, model);
          }
        }
      });
    }
    return null;
  }

  private remapWeaponBones(wep: BonemergedWeaponEntry, armsModel: LoadedTf2Model): void {
    for (let i = 0; i < wep.boneMap.length; i++) {
      const idx = armsModel.boneNameToIndex.get(wep.model.bones[i].lowerName);
      wep.boneMap[i] = idx !== undefined ? idx : -1;
    }
  }

  private ensureWeaponLoaded(
    key: Tf2ModelKey,
    armsKey: 'pov_soldier_arms' | 'pov_demo_arms',
  ): BonemergedWeaponEntry | null {
    const cacheId = `${armsKey}:${key}`;
    const existing = this.weaponEntries.get(cacheId);
    if (existing) return existing;

    if (!this.weaponRequested.has(cacheId)) {
      this.weaponRequested.add(cacheId);
      loadTf2Model(key).then((model) => {
        if (this.disposed || !model) return;
        const materials = createTf2ViewmodelMaterials(model, this.sharedLighting);
        const skin = model.bones.map(() => new THREE.Matrix4());
        const world = model.bones.map(() => new THREE.Matrix4());
        for (const mat of materials) {
          mat.defines = { ...mat.defines, POV_BONES: Math.max(1, skin.length) };
          mat.uniforms.uBones = { value: skin };
        }
        const mesh = new THREE.Mesh(model.geometry, materials);
        mesh.renderOrder = 999;
        mesh.frustumCulled = false;
        mesh.visible = false;
        this.tf2Group.add(mesh);
        const surface = new WeaponSurface(mesh, model.materialNames, true);
        const boneMap = new Int16Array(model.bones.length).fill(-1);
        const entry: BonemergedWeaponEntry = {
          key,
          armsKey,
          model,
          mesh,
          materials,
          surface,
          world,
          skin,
          boneMap,
        };
        const arms = this.armsEntries.get(armsKey);
        if (arms) this.remapWeaponBones(entry, arms.model);
        this.weaponEntries.set(cacheId, entry);
      });
    }
    return null;
  }

  private sampleArmsClip(
    arms: ArmsEntry,
    clipName: string,
    clipTime: number,
    loop: boolean,
  ): boolean {
    const clip = arms.model.animations.get(clipName);
    const data = arms.model.animFloats;
    if (!clip || !data || arms.model.animBoneCount <= 0) return false;

    const rawFrame = Math.max(0, clipTime * clip.fps);
    const frame = loop
      ? rawFrame % clip.frameCount
      : Math.min(rawFrame, Math.max(0, clip.frameCount - 1.001));
    const a = Math.floor(frame);
    const b = loop
      ? (a + 1) % clip.frameCount
      : Math.min(a + 1, clip.frameCount - 1);
    const t = frame - a;
    const stride = arms.model.animBoneCount * 7;

    for (let i = 0; i < arms.world.length; i++) {
      const at = clip.floatOffset + a * stride + i * 7;
      const next = clip.floatOffset + b * stride + i * 7;
      this.pos.set(
        data[at] + t * (data[next] - data[at]),
        data[at + 1] + t * (data[next + 1] - data[at + 1]),
        data[at + 2] + t * (data[next + 2] - data[at + 2]),
      );
      this.quat.fromArray(data, at + 3).slerp(this.nextQuat.fromArray(data, next + 3), t);
      arms.world[i].compose(this.pos, this.quat, this.unit);
      const bone = arms.model.bones[i];
      if (bone.parent >= 0 && bone.parent < i) {
        arms.world[i].premultiply(arms.world[bone.parent]);
      }
      arms.skin[i]
        .multiplyMatrices(arms.world[i], bone.poseToBoneMat)
        .premultiply(this.sourceToCamera);
    }
    return true;
  }

  private bonemergeWeapon(wep: BonemergedWeaponEntry, arms: ArmsEntry): void {
    const n = wep.boneMap.length;
    for (let j = 0; j < n; j++) {
      const pIdx = wep.boneMap[j];
      if (pIdx >= 0 && pIdx < arms.world.length) {
        wep.world[j].copy(arms.world[pIdx]);
      } else {
        const bone = wep.model.bones[j];
        if (bone.parent >= 0 && bone.parent < j) {
          wep.world[j].multiplyMatrices(wep.world[bone.parent], bone.restLocalMat);
        } else {
          wep.world[j].copy(bone.restLocalMat);
        }
      }
      wep.skin[j]
        .multiplyMatrices(wep.world[j], wep.model.bones[j].poseToBoneMat)
        .premultiply(this.sourceToCamera);
    }
  }

  private selectAnimationClip(
    arms: ArmsEntry,
    def: WeaponDef,
    time: number,
    sinceShot: number,
  ): { name: string; t: number; loop: boolean } {
    const fireClip = arms.model.animations.get(def.clips.fire);
    const drawClip = arms.model.animations.get(def.clips.draw);
    const rStart = def.clips.reloadStart ? arms.model.animations.get(def.clips.reloadStart) : undefined;
    const rLoop = def.clips.reloadLoop ? arms.model.animations.get(def.clips.reloadLoop) : undefined;

    // 1. Fire animation takes priority right after a shot
    if (fireClip && sinceShot >= 0 && sinceShot * fireClip.fps < fireClip.frameCount) {
      this.reloadTimer = -1;
      return { name: def.clips.fire, t: sinceShot, loop: false };
    }
    // 2. Draw animation when switching weapons
    if (drawClip && this.drawTimer >= 0 && this.drawTimer * drawClip.fps < drawClip.frameCount) {
      return { name: def.clips.draw, t: this.drawTimer, loop: false };
    }
    // 3. Reload animation (start -> loop) triggered on ammo increase
    if (this.reloadTimer >= 0 && this.reloadTimer < this.reloadHoldTime) {
      if (rStart && this.reloadTimer * rStart.fps < rStart.frameCount && def.clips.reloadStart) {
        return { name: def.clips.reloadStart, t: this.reloadTimer, loop: false };
      }
      if (rLoop && def.clips.reloadLoop) {
        const startDur = rStart ? rStart.frameCount / rStart.fps : 0;
        return { name: def.clips.reloadLoop, t: Math.max(0, this.reloadTimer - startDur), loop: true };
      }
    }
    // 4. Default idle loop
    return { name: def.clips.idle, t: time, loop: true };
  }

  private hideAllTf2(): void {
    for (const a of this.armsEntries.values()) a.mesh.visible = false;
    for (const w of this.weaponEntries.values()) w.mesh.visible = false;
  }

  update(
    style: ViewmodelStyle,
    weaponId: number,
    attacking: boolean,
    dt: number,
    time: number,
    sinceShot: number,
    ammoClip = -1,
  ): void {
    if (style === 'hidden') {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    if (attacking) {
      this.recoil = 1.0;
    } else {
      this.recoil = Math.max(0, this.recoil - dt * 6.5);
    }

    // Track weapon switch (triggers draw clip) and ammo increase (triggers reload clip)
    const def = resolveWeaponDef(weaponId, this.playerClass, style);
    if (weaponId !== this.lastWeaponId) {
      if (this.lastWeaponId !== -1) {
        this.drawTimer = 0;
      }
      this.reloadTimer = -1;
      this.hitscanSinceShot = -1;
      this.lastWeaponId = weaponId;
      this.lastAmmoClip = ammoClip;
      this.lastAttacking = attacking;
    } else {
      if (this.drawTimer >= 0) this.drawTimer += dt;
      if (ammoClip >= 0 && this.lastAmmoClip >= 0 && ammoClip < this.lastAmmoClip) {
        // Hitscan / shotgun shot fired (ammo decremented)
        this.hitscanSinceShot = 0;
        this.reloadTimer = -1;
      } else if ((def.animGroup === 'soldier_melee' || def.animGroup === 'demo_melee') && attacking && !this.lastAttacking) {
        // Melee swing rising edge
        this.hitscanSinceShot = 0;
      } else if (this.hitscanSinceShot >= 0) {
        this.hitscanSinceShot += dt;
      }
      if (ammoClip >= 0 && this.lastAmmoClip >= 0 && ammoClip > this.lastAmmoClip) {
        this.reloadTimer = 0;
        this.reloadHoldTime = 0.85;
      } else if (this.reloadTimer >= 0) {
        this.reloadTimer += dt;
      }
      if (ammoClip >= 0) this.lastAmmoClip = ammoClip;
      this.lastAttacking = attacking;
    }

    const effectiveSinceShot =
      sinceShot >= 0 && this.hitscanSinceShot >= 0
        ? Math.min(sinceShot, this.hitscanSinceShot)
        : sinceShot >= 0
          ? sinceShot
          : this.hitscanSinceShot;
    const effectiveStyle =
      style === 'original' || def.animGroup === 'orig' ? 'original' : style;
    const weaponKey = resolveWeaponModelKey(def, this.blue);

    const armsEntry = this.useTf2Models ? this.ensureArmsLoaded(def.armsKey) : null;
    const wepEntry = this.useTf2Models ? this.ensureWeaponLoaded(weaponKey, def.armsKey) : null;

    if (armsEntry && wepEntry) {
      this.fallbackGroup.visible = false;
      this.tf2Group.visible = true;
      this.hideAllTf2();
      armsEntry.mesh.visible = true;
      wepEntry.mesh.visible = true;

      // Evaluate animation clip on arms & bonemerge weapon onto arms skeleton
      const chosen = this.selectAnimationClip(armsEntry, def, time, effectiveSinceShot);
      if (!this.sampleArmsClip(armsEntry, chosen.name, chosen.t, chosen.loop)) {
        this.sampleArmsClip(armsEntry, def.clips.idle, time, true);
      }
      this.bonemergeWeapon(wepEntry, armsEntry);

      // Fix Valve's famous Original high-FOV floating left hand bug by collapsing left-arm skin matrices
      if (def.animGroup === 'orig') {
        for (let i = 0; i < armsEntry.skin.length; i++) {
          if (LEFT_ARM_BONE_RE.test(armsEntry.model.bones[i].lowerName)) {
            armsEntry.skin[i].makeScale(0, 0, 0);
            armsEntry.skin[i].setPosition(0, 0, 1000);
          }
        }
      }

      // Update viewmodel FOV scale & Minmode offset
      const fovScale = viewmodelFovToProjScale(this.viewmodelFov);
      if (this.viewmodelMinmode) {
        this.vmOffset.set(def.minmodeOffset[0], def.minmodeOffset[1], def.minmodeOffset[2]);
      } else {
        this.vmOffset.set(0, 0, 0);
      }

      // Apply the POV runner's Player Chams to first-person hands & sleeves
      const armsStyleIndex = this.playerChams ? getChamsShaderIndex(this.playerChams.mode) : 0;
      const armsOpacity =
        armsStyleIndex > 0 ? Math.max(0.25, Math.min(1.0, this.playerChams?.opacity ?? 1.0)) : 1.0;
      const armsChamsFull: ResolvedChamsUniforms = {
        enabled: armsStyleIndex > 0,
        styleIndex: armsStyleIndex,
        color: _armsCol1.setHex(this.playerChams?.color ?? this.accent),
        color2: safeHexColor(this.playerChams?.color2 || DEFAULT_CHAMS_COLOR2, 0x22d3ee, _armsCol2),
        animSpeed: this.playerChams?.animSpeed ?? DEFAULT_CHAMS_ANIM_SPEED,
        patternScale: this.playerChams?.patternScale ?? DEFAULT_CHAMS_PATTERN_SCALE,
        tintStrength: this.playerChams?.tintStrength ?? 0.28,
        rimGlow: this.playerChams?.rimGlow ?? 0.72,
        opacity: armsOpacity,
      };
      const armsTransparent =
        armsChamsFull.enabled &&
        (armsOpacity < 0.99 ||
          armsStyleIndex === 1 ||
          armsStyleIndex === 5 ||
          armsStyleIndex === 10 ||
          armsStyleIndex === 11 ||
          armsStyleIndex === 19);

      for (const m of armsEntry.materials) {
        m.uniforms.uVmFovScale.value = fovScale;
        m.uniforms.uVmOffset.value.copy(this.vmOffset);
        if (m.uniforms.uBlue) m.uniforms.uBlue.value = this.blue ? 1.0 : 0.0;
        applyChamsToShaderMaterial(m, armsChamsFull, time, 1.0);
        if (m.transparent !== armsTransparent) {
          m.transparent = armsTransparent;
          m.needsUpdate = true;
        }
      }

      // Weapon skins, sheen & unusuals
      wepEntry.surface.update(this.appearance, time, this.blue);
      const finish = this.appearance.weaponSkinsEnabled
        ? Math.max(0, ['stock', 'brass', 'arctic', 'tiger'].indexOf(this.appearance.weaponFinish))
        : 0;

      // Weapon Chams Studio shader override (reuses all 20 Chams styles)
      const resolvedChams = resolveWeaponChamsUniforms(
        this.chamsConfig,
        true,
        this.accent,
        _chamsCol1,
        _chamsCol2,
      );
      const wantsTransparent =
        resolvedChams.enabled &&
        (resolvedChams.opacity < 0.99 ||
          resolvedChams.styleIndex === 1 ||
          resolvedChams.styleIndex === 5 ||
          resolvedChams.styleIndex === 10 ||
          resolvedChams.styleIndex === 11 ||
          resolvedChams.styleIndex === 19);

      wepEntry.materials.forEach((m, i) => {
        m.uniforms.uVmFovScale.value = fovScale;
        m.uniforms.uVmOffset.value.copy(this.vmOffset);
        const isWepMat = (wepEntry.model.materialNames[i] ?? '').includes('weapons/');
        m.uniforms.uFinish.value = isWepMat && !resolvedChams.enabled ? finish : 0;
        applyChamsToShaderMaterial(m, resolvedChams, time, 1.0);
        if (m.transparent !== wantsTransparent) {
          m.transparent = wantsTransparent;
          m.needsUpdate = true;
        }
      });

      this.tf2Group.rotation.set(0, 0, 0);
      this.tf2Group.scale.set(effectiveStyle === 'left' ? -1 : 1, 1, 1);
      this.root.position.set(0, 0, 0);
      this.root.rotation.set(0, 0, 0);
      return;
    }

    // Stylized primitive fallback (when TF2 VPKs aren't mounted or still loading)
    const lowColor = {
      stock: this.accent,
      brass: 0xac813c,
      arctic: 0xbacbd0,
      tiger: 0xc27733,
      australium: 0xe1af54,
      jungle: 0x75855b,
      desert: 0xbca579,
    }[this.appearance.weaponSkinsEnabled ? this.appearance.weaponFinish : 'stock'];
    const fallbackChams = resolveWeaponChamsUniforms(
      this.chamsConfig,
      true,
      lowColor,
      _chamsCol1,
      _chamsCol2,
    );
    (this.collar.material as THREE.MeshBasicMaterial).color.copy(
      fallbackChams.enabled ? fallbackChams.color : _chamsCol1.setHex(lowColor),
    );
    (this.barrel.material as THREE.MeshBasicMaterial).color.setHex(
      fallbackChams.enabled ? fallbackChams.color2.getHex() : 0x3f434a,
    );

    this.tf2Group.visible = false;
    this.fallbackGroup.visible = true;

    const kickZ = this.recoil * 3.6;
    const kickPitch = this.recoil * 0.14;
    const minY = this.viewmodelMinmode ? -2.2 : 0;
    const minX = this.viewmodelMinmode ? 1.2 : 0;

    if (effectiveStyle === 'original') {
      this.root.position.set(0, -7.8 + minY, -14.5 + kickZ);
      this.root.rotation.set(kickPitch, 0, 0);
    } else if (effectiveStyle === 'left') {
      this.root.position.set(-8.5 + minX, -6.6 + minY, -15.5 + kickZ);
      this.root.rotation.set(kickPitch, -0.06, 0);
    } else {
      this.root.position.set(8.5 - minX, -6.6 + minY, -15.5 + kickZ);
      this.root.rotation.set(kickPitch, 0.06, 0);
    }

    if (def.fallbackShape === 'sticky') {
      this.barrel.scale.set(1.25, 1.25, 0.72);
    } else if (def.fallbackShape === 'shotgun') {
      this.barrel.scale.set(0.62, 0.68, 0.88);
    } else if (def.fallbackShape === 'grenade') {
      this.barrel.scale.set(1.1, 1.1, 0.82);
    } else if (def.fallbackShape === 'melee') {
      this.barrel.scale.set(0.32, 0.32, 0.65);
    } else {
      this.barrel.scale.set(1, 1, 1);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.barrel.geometry.dispose();
    (this.barrel.material as THREE.Material).dispose();
    this.collar.geometry.dispose();
    (this.collar.material as THREE.Material).dispose();
    for (const a of this.armsEntries.values()) {
      for (const m of a.materials) m.dispose();
    }
    this.armsEntries.clear();
    for (const w of this.weaponEntries.values()) {
      w.surface.dispose();
      for (const m of w.materials) m.dispose();
    }
    this.weaponEntries.clear();
  }
}
