import * as THREE from 'three';

export const MAX_DYNAMIC_LIGHTS = 8;

export interface LightingConfig {
  /** Enhanced cinematic lighting (ACES filmic tonemap, micro-bump relief, specular sheen, sky/ground bounce). */
  enhancedLighting: boolean;
  /** Cast real-time dynamic point light from flying rockets & explosions onto map walls and players. */
  dynamicRocketLights: boolean;
  /** Subtle atmospheric depth haze for scale on large jump maps. */
  atmosphericFog: boolean;
  /** Scene brightness / exposure multiplier (0.60 .. 1.80, default 1.12). */
  lightingExposure: number;
  /** Shadow ambient lift (0.0 .. 0.60, default 0.16) to keep dark jump corridors readable. */
  lightingAmbientLift: number;
}

/**
 * Shared uniform-object references consumed by BOTH BSP map shaders and TF2 player/weapon/viewmodel shaders.
 * Updating `.value` or mutating the pooled `Vector4` arrays updates every material in O(1) with ZERO allocations.
 */
export interface SharedLightingUniforms {
  uEnhanced: { value: number };
  uExposure: { value: number };
  uAmbientLift: { value: number };
  uFogEnabled: { value: number };
  uDynLightCount: { value: number };
  /** xyz = Three.js world pos, w = falloff radius */
  uDynLightPos: { value: THREE.Vector4[] };
  /** rgb = linear light color, a = intensity */
  uDynLightCol: { value: THREE.Vector4[] };
}

export function createSharedLightingUniforms(): SharedLightingUniforms {
  const posArr: THREE.Vector4[] = [];
  const colArr: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_DYNAMIC_LIGHTS; i++) {
    posArr.push(new THREE.Vector4(0, 0, 0, 1));
    colArr.push(new THREE.Vector4(0, 0, 0, 0));
  }
  return {
    uEnhanced: { value: 1.0 },
    uExposure: { value: 1.12 },
    uAmbientLift: { value: 0.16 },
    uFogEnabled: { value: 1.0 },
    uDynLightCount: { value: 0 },
    uDynLightPos: { value: posArr },
    uDynLightCol: { value: colArr },
  };
}

export function applyLightingConfigToUniforms(
  u: SharedLightingUniforms,
  cfg: LightingConfig,
): void {
  u.uEnhanced.value = cfg.enhancedLighting ? 1.0 : 0.0;
  u.uExposure.value = Math.max(0.5, Math.min(2.2, cfg.lightingExposure));
  u.uAmbientLift.value = Math.max(0.0, Math.min(0.65, cfg.lightingAmbientLift));
  u.uFogEnabled.value = cfg.atmosphericFog ? 1.0 : 0.0;
  if (!cfg.dynamicRocketLights) {
    u.uDynLightCount.value = 0;
  }
}
