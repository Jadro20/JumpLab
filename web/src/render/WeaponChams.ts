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
  /** Independent Weapon Chams animation speed (0.1..3.0). */
  weaponChamsAnimSpeed: number;
  /** Independent Weapon Chams pattern scale (0.3..3.0). */
  weaponChamsPatternScale: number;
  /** Independent Weapon Chams base tint strength (0..1). */
  weaponChamsTintStrength: number;
  /** Independent Weapon Chams rim/edge glow intensity (0..1.5). */
  weaponChamsRimGlow: number;
  /** Independent Weapon Chams opacity (0.2..1.0). */
  weaponChamsOpacity: number;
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
  /** Independent Rocket/Projectile Chams animation speed (0.1..3.0). */
  rocketChamsAnimSpeed: number;
  /** Independent Rocket/Projectile Chams pattern scale (0.3..3.0). */
  rocketChamsPatternScale: number;
  /** Independent Rocket/Projectile Chams base tint strength (0..1). */
  rocketChamsTintStrength: number;
  /** Independent Rocket/Projectile Chams rim/edge glow intensity (0..1.5). */
  rocketChamsRimGlow: number;
  /** Independent Rocket/Projectile Chams opacity (0.2..1.0). */
  rocketChamsOpacity: number;
}

export interface ChamsLookPreset {
  id: string;
  label: string;
  style: GhostChamsMode;
  color: string;
  color2: string;
  animSpeed: number;
  patternScale: number;
  tintStrength: number;
  rimGlow: number;
  opacity: number;
}

export const ITEM_CHAMS_PRESETS: ReadonlyArray<ChamsLookPreset> = [
  {
    id: 'neon-cyber',
    label: 'Neon Cyber',
    style: 'neon',
    color: '#22d3ee',
    color2: '#f43f5e',
    animSpeed: 1.25,
    patternScale: 1.1,
    tintStrength: 0.6,
    rimGlow: 1.15,
    opacity: 1.0,
  },
  {
    id: 'cosmic-galaxy',
    label: 'Galaxy',
    style: 'galaxy',
    color: '#8b5cf6',
    color2: '#38bdf8',
    animSpeed: 0.85,
    patternScale: 1.25,
    tintStrength: 0.55,
    rimGlow: 0.9,
    opacity: 1.0,
  },
  {
    id: 'iridescent-pearl',
    label: 'Iridescent',
    style: 'iridescent',
    color: '#f59e0b',
    color2: '#ec4899',
    animSpeed: 1.0,
    patternScale: 1.0,
    tintStrength: 0.5,
    rimGlow: 1.0,
    opacity: 1.0,
  },
  {
    id: 'plasma-energy',
    label: 'Energy',
    style: 'energy',
    color: '#f59e0b',
    color2: '#22d3ee',
    animSpeed: 1.5,
    patternScale: 1.3,
    tintStrength: 0.65,
    rimGlow: 1.25,
    opacity: 0.9,
  },
  {
    id: 'toxic-acid',
    label: 'Toxic',
    style: 'toxic',
    color: '#84cc16',
    color2: '#10b981',
    animSpeed: 1.15,
    patternScale: 1.1,
    tintStrength: 0.6,
    rimGlow: 1.0,
    opacity: 1.0,
  },
  {
    id: 'clean-glow',
    label: 'Clean Glow',
    style: 'glow',
    color: '#f59e0b',
    color2: '#fde68a',
    animSpeed: 1.0,
    patternScale: 1.0,
    tintStrength: 0.4,
    rimGlow: 1.1,
    opacity: 0.85,
  },
  {
    id: 'matte-gold',
    label: 'Glossy Gold',
    style: 'glossy',
    color: '#fbbf24',
    color2: '#fffbeb',
    animSpeed: 1.0,
    patternScale: 1.0,
    tintStrength: 0.7,
    rimGlow: 0.85,
    opacity: 1.0,
  },
];

export const DEFAULT_WEAPON_CHAMS_CONFIG: WeaponAndProjectileChamsConfig = {
  weaponChamsEnabled: false,
  weaponChamsStyle: 'neon',
  weaponChamsColor: '#f59e0b',
  weaponChamsColor2: '#22d3ee',
  weaponChamsAnimSpeed: DEFAULT_CHAMS_ANIM_SPEED,
  weaponChamsPatternScale: DEFAULT_CHAMS_PATTERN_SCALE,
  weaponChamsTintStrength: 0.45,
  weaponChamsRimGlow: 0.85,
  weaponChamsOpacity: 1.0,
  weaponChamsApplyPov: true,
  weaponChamsApplyThirdPerson: true,
  rocketChamsEnabled: false,
  rocketChamsStyle: 'glow',
  rocketChamsColor: '#f59e0b',
  rocketChamsColor2: '#ec4899',
  rocketChamsAnimSpeed: DEFAULT_CHAMS_ANIM_SPEED,
  rocketChamsPatternScale: DEFAULT_CHAMS_PATTERN_SCALE,
  rocketChamsTintStrength: 0.55,
  rocketChamsRimGlow: 0.95,
  rocketChamsOpacity: 1.0,
};

export interface ResolvedChamsUniforms {
  enabled: boolean;
  styleIndex: number;
  color: THREE.Color;
  color2: THREE.Color;
  animSpeed: number;
  patternScale: number;
  tintStrength: number;
  rimGlow: number;
  opacity: number;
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
    animSpeed: cfg?.weaponChamsAnimSpeed ?? DEFAULT_CHAMS_ANIM_SPEED,
    patternScale: cfg?.weaponChamsPatternScale ?? DEFAULT_CHAMS_PATTERN_SCALE,
    tintStrength: cfg?.weaponChamsTintStrength ?? 0.45,
    rimGlow: cfg?.weaponChamsRimGlow ?? 0.85,
    opacity: cfg?.weaponChamsOpacity ?? 1.0,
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
    animSpeed: cfg?.rocketChamsAnimSpeed ?? DEFAULT_CHAMS_ANIM_SPEED,
    patternScale: cfg?.rocketChamsPatternScale ?? DEFAULT_CHAMS_PATTERN_SCALE,
    tintStrength: cfg?.rocketChamsTintStrength ?? 0.55,
    rimGlow: cfg?.rocketChamsRimGlow ?? 0.95,
    opacity: cfg?.rocketChamsOpacity ?? 1.0,
  };
}

export function applyChamsToShaderMaterial(
  mat: THREE.ShaderMaterial,
  resolved: ResolvedChamsUniforms,
  time: number,
  opacityScale = 1.0,
): void {
  const u = mat.uniforms;
  if (u.uChamsStyle) u.uChamsStyle.value = resolved.styleIndex;
  if (u.uColor) u.uColor.value.copy(resolved.color);
  if (u.uColor2) u.uColor2.value.copy(resolved.color2);
  if (u.uTime) u.uTime.value = time;
  if (u.uAnimSpeed) u.uAnimSpeed.value = resolved.animSpeed;
  if (u.uPatternScale) u.uPatternScale.value = resolved.patternScale;
  if (u.uTintStrength) u.uTintStrength.value = resolved.tintStrength;
  if (u.uRimGlow) u.uRimGlow.value = resolved.rimGlow;
  if (u.uOpacity) u.uOpacity.value = Math.max(0.05, Math.min(1.0, resolved.opacity * opacityScale));
}

/** TF2 4:3 horizontal viewmodel FOV (54..100 deg) to vertical viewmodel projection scale. */
export function viewmodelFovToProjScale(vmFovDeg: number): number {
  const clamped = Math.max(45, Math.min(115, Number.isFinite(vmFovDeg) ? vmFovDeg : 54));
  const halfRad = (clamped * Math.PI) / 360;
  // Convert 4:3 horizontal FOV -> vertical FOV scale (matches existing 2.60 constant at 54°)
  const tanVertHalf = Math.tan(halfRad) * 0.75;
  return 1.0 / Math.max(0.1, tanVertHalf);
}
