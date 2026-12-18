import * as THREE from 'three';
import {
  DEFAULT_CHAMS_ANIM_SPEED,
  DEFAULT_CHAMS_COLOR2,
  DEFAULT_CHAMS_PATTERN_SCALE,
  getChamsShaderIndex,
  type GhostChamsMode,
} from './ChamsStyles';

export interface WeaponAndProjectileChamsConfig {
  /** Enable custom Chams shader override on weapons (POV and/or 3rd-person). */
  weaponChamsEnabled: boolean;
  /** Chams Studio style ID for weapons (reuses all 20 canonical Chams styles). */
  weaponChamsStyle: GhostChamsMode;
  /** Primary hex color for weapon chams ('' = match runner accent color). */
  weaponChamsColor: string;
  /** Secondary hex color for dual-tone / animated weapon chams styles. */
  weaponChamsColor2: string;
  /** Apply Weapon Chams to first-person POV viewmodels. */
  weaponChamsApplyPov: boolean;
  /** Apply Weapon Chams to third-person held weapons on player models. */
  weaponChamsApplyThirdPerson: boolean;
  /** Enable custom Chams shader override on rockets, pipes, and stickybombs. */
  rocketChamsEnabled: boolean;
  /** Chams Studio style ID for rockets & projectiles. */
  rocketChamsStyle: GhostChamsMode;
  /** Primary hex color for projectile chams ('' = match runner accent color). */
  rocketChamsColor: string;
  /** Secondary hex color for dual-tone / animated projectile chams styles. */
  rocketChamsColor2: string;
  /** Optional animation speed / pattern scale shared from Chams Studio. */
  animSpeed?: number;
  patternScale?: number;
}

export const DEFAULT_WEAPON_CHAMS_CONFIG: WeaponAndProjectileChamsConfig = {
  weaponChamsEnabled: false,
  weaponChamsStyle: 'neon',
  weaponChamsColor: '#f59e0b',
  weaponChamsColor2: '#22d3ee',
  weaponChamsApplyPov: true,
  weaponChamsApplyThirdPerson: true,
  rocketChamsEnabled: false,
  rocketChamsStyle: 'glow',
  rocketChamsColor: '#f59e0b',
  rocketChamsColor2: '#ec4899',
  animSpeed: DEFAULT_CHAMS_ANIM_SPEED,
  patternScale: DEFAULT_CHAMS_PATTERN_SCALE,
};

export interface ResolvedChamsUniforms {
  enabled: boolean;
  styleIndex: number;
  color: THREE.Color;
  color2: THREE.Color;
  animSpeed: number;
  patternScale: number;
}

export function safeHexColor(css: string | undefined, fallbackHex: number, out: THREE.Color): THREE.Color {
  const clean = (css ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return out.set(clean);
  }
  return out.setHex(fallbackHex);
}

export function resolveWeaponChamsUniforms(
  cfg: WeaponAndProjectileChamsConfig | undefined,
  isPov: boolean,
  runnerAccentHex: number,
  outColor: THREE.Color,
  outColor2: THREE.Color,
): ResolvedChamsUniforms {
  const applies = Boolean(
    cfg &&
      cfg.weaponChamsEnabled &&
      (isPov ? cfg.weaponChamsApplyPov : cfg.weaponChamsApplyThirdPerson),
  );
  const styleIndex = applies && cfg ? getChamsShaderIndex(cfg.weaponChamsStyle) : 0;
  return {
    enabled: applies && styleIndex > 0,
    styleIndex,
    color: safeHexColor(cfg?.weaponChamsColor, runnerAccentHex, outColor),
    color2: safeHexColor(cfg?.weaponChamsColor2 || DEFAULT_CHAMS_COLOR2, 0x22d3ee, outColor2),
    animSpeed: cfg?.animSpeed ?? DEFAULT_CHAMS_ANIM_SPEED,
    patternScale: cfg?.patternScale ?? DEFAULT_CHAMS_PATTERN_SCALE,
  };
}

export function resolveRocketChamsUniforms(
  cfg: WeaponAndProjectileChamsConfig | undefined,
  runnerAccentHex: number,
  outColor: THREE.Color,
  outColor2: THREE.Color,
): ResolvedChamsUniforms {
  const applies = Boolean(cfg && cfg.rocketChamsEnabled);
  const styleIndex = applies && cfg ? getChamsShaderIndex(cfg.rocketChamsStyle) : 0;
  return {
    enabled: applies && styleIndex > 0,
    styleIndex,
    color: safeHexColor(cfg?.rocketChamsColor, runnerAccentHex, outColor),
    color2: safeHexColor(cfg?.rocketChamsColor2 || DEFAULT_CHAMS_COLOR2, 0xec4899, outColor2),
    animSpeed: cfg?.animSpeed ?? DEFAULT_CHAMS_ANIM_SPEED,
    patternScale: cfg?.patternScale ?? DEFAULT_CHAMS_PATTERN_SCALE,
  };
}

export function applyChamsToShaderMaterial(
  mat: THREE.ShaderMaterial,
  resolved: ResolvedChamsUniforms,
  time: number,
  opacity = 1.0,
): void {
  const u = mat.uniforms;
  if (u.uChamsStyle) u.uChamsStyle.value = resolved.styleIndex;
  if (u.uColor) u.uColor.value.copy(resolved.color);
  if (u.uColor2) u.uColor2.value.copy(resolved.color2);
  if (u.uTime) u.uTime.value = time;
  if (u.uAnimSpeed) u.uAnimSpeed.value = resolved.animSpeed;
  if (u.uPatternScale) u.uPatternScale.value = resolved.patternScale;
  if (u.uOpacity) u.uOpacity.value = opacity;
}

/** TF2 4:3 horizontal viewmodel FOV (54..100 deg) to vertical viewmodel projection scale. */
export function viewmodelFovToProjScale(vmFovDeg: number): number {
  const clamped = Math.max(45, Math.min(115, Number.isFinite(vmFovDeg) ? vmFovDeg : 54));
  const halfRad = (clamped * Math.PI) / 360;
  // Convert 4:3 horizontal FOV -> vertical FOV scale (matches existing 2.60 constant at 54°)
  const tanVertHalf = Math.tan(halfRad) * 0.75;
  return 1.0 / Math.max(0.1, tanVertHalf);
}
