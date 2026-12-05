import * as THREE from 'three';
import { WeaponAppearance, WeaponSurface } from './WeaponSurface';
import {
  WEAPON_GRENADE_LAUNCHER,
  WEAPON_ORIGINAL,
  WEAPON_ROCKET_LAUNCHER,
  WEAPON_STICKYBOMB,
} from '../engine/RunTrack';
import { SharedLightingUniforms } from './DynamicLights';
import {
  createTf2ViewmodelMaterials,
  loadTf2Model,
  LoadedTf2Model,
  Tf2ModelKey,
} from './Tf2AssetLoader';

export type ViewmodelStyle = 'right' | 'left' | 'original' | 'hidden';

interface WeaponMeshEntry {
  surface: WeaponSurface;
  mesh: THREE.Mesh;
  model: LoadedTf2Model;
  world: THREE.Matrix4[];
  skin: THREE.Matrix4[];
  materials: THREE.ShaderMaterial[];
}

/**
 * First-person weapon viewmodel attached to a POV camera.
 * Uses real local TF2 Rocket Launcher / Original / Stickybomb / Grenade Launcher
 * models when Steam TF2 VPKs are available, with clean stylized primitive fallback.
 */
export class ViewmodelOverlay {
  readonly root = new THREE.Group();

  // Stylized fallback meshes
  private fallbackGroup = new THREE.Group();
  private barrel: THREE.Mesh;
  private collar: THREE.Mesh;

  // Real TF2 weapon meshes
  private tf2Group = new THREE.Group();
  private weaponMeshes = new Map<Tf2ModelKey, WeaponMeshEntry>();
  private requestedKeys = new Set<Tf2ModelKey>();

  private playerClass = 'soldier';
  private useTf2Models = true;
  private recoil = 0;
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private nextQuat = new THREE.Quaternion();
  private unit = new THREE.Vector3(1,1,1);
  private sourceToCamera = new THREE.Matrix4().set(0,-1,0,0, 0,0,1,0, -1,0,0,0, 0,0,0,1);
  private accent: number;
  appearance!: WeaponAppearance;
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

    // TF2 weapon MDLs point +Z at muzzle -> rotate PI around Y so muzzle aims down camera -Z!
    this.tf2Group.rotation.y = Math.PI;
    this.root.add(this.tf2Group);
    this.root.renderOrder = 999;
  }

  setPlayerClass(playerClass: string): void {
    this.playerClass = playerClass.toLowerCase();
  }

  setUseTf2Models(enabled: boolean): void {
    this.useTf2Models = enabled;
  }

  private ensureWeaponLoaded(key: Tf2ModelKey): WeaponMeshEntry | null {
    const existing = this.weaponMeshes.get(key);
    if (existing) return existing;

    if (!this.requestedKeys.has(key)) {
      this.requestedKeys.add(key);
      loadTf2Model(key).then((model) => {
        if (this.disposed || !model) return;
        const materials = createTf2ViewmodelMaterials(model, this.sharedLighting);
        const mesh = new THREE.Mesh(model.geometry, materials);
        const skin = model.bones.map(() => new THREE.Matrix4());
        const world = model.bones.map(() => new THREE.Matrix4());
        if (key.startsWith('pov_') && model.animations.has('idle')) {
          for (const mat of materials) {
            mat.defines = { POV_BONES: skin.length };
            mat.uniforms.uBones = { value: skin };
          }
        }
        mesh.renderOrder = 999;
        mesh.frustumCulled = false;
        mesh.visible = false;
        this.tf2Group.add(mesh);
        const surface = new WeaponSurface(mesh, model.materialNames, true);
        this.weaponMeshes.set(key, { mesh, materials, model, skin, world, surface });
      });
    }
    return null;
  }

  private pose(entry: WeaponMeshEntry, time: number, sinceShot: number) {
    const {model, world, skin} = entry;
    const fire = model.animations.get('fire');
    const firing = fire && sinceShot >= 0 && sinceShot * fire.fps < fire.frameCount;
    const clip = firing ? fire : model.animations.get('idle');
    const data = model.animFloats;
    if (!clip || !data) return;
    const frame = ((firing ? sinceShot : time) * clip.fps) % clip.frameCount;
    const a = Math.floor(frame), b = firing ? Math.min(a+1,clip.frameCount-1) : (a+1)%clip.frameCount;
    for (let i=0; i<world.length; i++) {
      const at = clip.floatOffset + (a*model.animBoneCount+i)*7;
      const next = clip.floatOffset + (b*model.animBoneCount+i)*7;
      const t = frame-a;
      this.pos.set(data[at]+t*(data[next]-data[at]), data[at+1]+t*(data[next+1]-data[at+1]), data[at+2]+t*(data[next+2]-data[at+2]));
      this.quat.fromArray(data,at+3).slerp(this.nextQuat.fromArray(data,next+3),t);
      world[i].compose(this.pos,this.quat,this.unit);
      const bone = model.bones[i];
      if (bone.parent >= 0) world[i].premultiply(world[bone.parent]);
      skin[i].multiplyMatrices(world[i],bone.poseToBoneMat).premultiply(this.sourceToCamera);
    }
  }

  private resolveWeaponKey(style: ViewmodelStyle, weaponId: number): Tf2ModelKey {
    if (weaponId === WEAPON_STICKYBOMB) return 'pov_stickybomb';
    if (weaponId === WEAPON_GRENADE_LAUNCHER) return 'pov_grenadelauncher';
    if (style === 'original' || weaponId === WEAPON_ORIGINAL) return 'original';
    return this.playerClass.includes('demo') && weaponId !== WEAPON_ROCKET_LAUNCHER ? 'pov_stickybomb' : 'pov_rocketlauncher';
  }

  update(style: ViewmodelStyle, weaponId: number, attacking: boolean, dt: number, time: number, sinceShot: number): void {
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

    const effectiveStyle =
      style === 'original' || weaponId === WEAPON_ORIGINAL ? 'original' : style;

    const kickZ = this.recoil * 3.6;
    const kickPitch = this.recoil * 0.14;

    const weaponKey = this.resolveWeaponKey(style, weaponId);
    const tf2Entry = this.useTf2Models ? this.ensureWeaponLoaded(weaponKey) : null;

    if (tf2Entry) {
      this.fallbackGroup.visible = false;
      this.tf2Group.visible = true;
      for (const [k, entry] of this.weaponMeshes) {
        entry.mesh.visible = k === weaponKey;
      }

      tf2Entry.surface.update(this.appearance, time, this.blue);
      const finish = this.appearance.weaponSkinsEnabled
        ? Math.max(0, ['stock','brass','arctic','tiger'].indexOf(this.appearance.weaponFinish)) : 0;
      tf2Entry.materials.forEach((m,i) => {
        m.uniforms.uFinish.value = tf2Entry.model.materialNames[i].includes('weapons/') ? finish : 0;
      });
      if (tf2Entry.model.animations.has('idle')) {
        this.pose(tf2Entry, time, sinceShot);
        this.tf2Group.rotation.y = 0;
        this.tf2Group.scale.set(style === 'left' ? -1 : 1,1,1);
        this.root.position.set(0,0,0);
        this.root.rotation.set(0,0,0);
        return;
      }
      this.tf2Group.rotation.y = Math.PI;
      // Scale & place real TF2 launcher inside near..wall range (z ~ -6..-22) so it never clips walls
      const baseScale = weaponKey === 'stickybomb' || weaponKey === 'grenadelauncher' ? 0.36 : 0.38;

      if (effectiveStyle === 'original') {
        this.tf2Group.scale.set(baseScale, baseScale, baseScale);
        this.root.position.set(0, -8.2, -13.5 + kickZ);
        this.root.rotation.set(kickPitch, 0, 0);
      } else if (effectiveStyle === 'left') {
        this.tf2Group.scale.set(-baseScale, baseScale, baseScale);
        this.root.position.set(-7.6, -7.2, -13.5 + kickZ);
        this.root.rotation.set(kickPitch, -0.06, 0);
      } else {
        this.tf2Group.scale.set(baseScale, baseScale, baseScale);
        this.root.position.set(7.6, -7.2, -13.5 + kickZ);
        this.root.rotation.set(kickPitch, 0.06, 0);
      }
      return;
    }

    const lowColor = {stock:this.accent, brass:0xac813c, arctic:0xbacbd0, tiger:0xc27733,
      australium:0xe1af54, jungle:0x75855b, desert:0xbca579}[this.appearance.weaponSkinsEnabled ? this.appearance.weaponFinish : 'stock'];
    (this.collar.material as THREE.MeshBasicMaterial).color.setHex(lowColor);
    // Stylized primitive fallback
    this.tf2Group.visible = false;
    this.fallbackGroup.visible = true;

    if (effectiveStyle === 'original') {
      this.root.position.set(0, -7.8, -14.5 + kickZ);
      this.root.rotation.set(kickPitch, 0, 0);
    } else if (effectiveStyle === 'left') {
      this.root.position.set(-8.5, -6.6, -15.5 + kickZ);
      this.root.rotation.set(kickPitch, -0.06, 0);
    } else {
      this.root.position.set(8.5, -6.6, -15.5 + kickZ);
      this.root.rotation.set(kickPitch, 0.06, 0);
    }

    if (weaponId === WEAPON_STICKYBOMB) {
      this.barrel.scale.set(1.25, 1.25, 0.72);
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
    for (const entry of this.weaponMeshes.values()) {
      entry.surface.dispose();
      for (const m of entry.materials) m.dispose();
    }
    this.weaponMeshes.clear();
  }
}
