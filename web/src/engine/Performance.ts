import type { ViewerSettings } from '../modes/DualPovRenderer';

export type Graphics = Pick<ViewerSettings, 'previewScale' | 'ghostModelStyle' | 'showCosmetics' | 'showUnusuals' |
  'useTf2Viewmodels' | 'useTf2Projectiles' | 'showRocketSmoke' | 'rocketSmokeStyle' | 'rocketBlastStyle' |
  'enhancedLighting' | 'dynamicRocketLights' | 'atmosphericFog'>;

// High matches the existing clean profile. Selecting a preset is always explicit.
const high: Graphics = {
  previewScale: 1, ghostModelStyle: 'tf2', showCosmetics: true, showUnusuals: true,
  useTf2Viewmodels: true, useTf2Projectiles: true, showRocketSmoke: true,
  rocketSmokeStyle: 'plume', rocketBlastStyle: 'burst',
  enhancedLighting: false, dynamicRocketLights: false, atmosphericFog: false,
};
export const graphicsPresets = {
  Low: { ...high, previewScale: 0.75, ghostModelStyle: 'silhouette', showCosmetics: false, showUnusuals: false,
    useTf2Viewmodels: false, useTf2Projectiles: false, showRocketSmoke: false, rocketSmokeStyle: 'classic', rocketBlastStyle: 'classic' },
  Balanced: { ...high, previewScale: 0.9, showUnusuals: false, useTf2Projectiles: false,
    rocketSmokeStyle: 'classic', rocketBlastStyle: 'classic' },
  High: high,
  Ultra: { ...high, previewScale: 1.25, enhancedLighting: true, dynamicRocketLights: true, atmosphericFog: true },
} satisfies Record<string, Graphics>;

export type GraphicsPreset = keyof typeof graphicsPresets;
export const graphicsNames = Object.keys(graphicsPresets) as GraphicsPreset[];
const keys = Object.keys(high) as (keyof Graphics)[];

export function readGraphics(input: unknown): Graphics | undefined {
  if (!input || typeof input !== 'object') return;
  const obj = input as Record<string, unknown>;
  if (!keys.every(k => k === 'previewScale'
    ? typeof obj[k] === 'number' && obj[k] >= 0.5 && obj[k] <= 1.5
    : typeof high[k] === 'boolean' ? typeof obj[k] === 'boolean'
    : graphicsNames.some(name => obj[k] === graphicsPresets[name][k]))) return;
  return Object.fromEntries(keys.map(k => [k, obj[k]])) as Graphics;
}

export function matchGraphics(settings: Graphics): GraphicsPreset | 'Custom' {
  return graphicsNames.find(name => keys.every(k => graphicsPresets[name][k] === settings[k])) ?? 'Custom';
}

export function previewRatio(deviceRatio: number, scale: number) {
  return Math.min(2, (deviceRatio || 1) * scale);
}
