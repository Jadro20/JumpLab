/**
 * Single source of truth for JumpLab Chams styles, shader indices, UI metadata,
 * validation helpers, and curated visual presets.
 */

export type ChamsCategory = 'classic' | 'material' | 'luminous' | 'animated';

/** All 20 canonical Chams visual styles rendered by the unified GLSL shader. */
export type CanonicalChamsMode =
  | 'standard'
  | 'normal'
  | 'solid'
  | 'shaded'
  | 'glow'
  | 'glow-outline'
  | 'iridescent'
  | 'pearl'
  | 'glossy'
  | 'latex'
  | 'water-flow'
  | 'scanline'
  | 'rainbow'
  | 'neon'
  | 'plasma'
  | 'galaxy'
  | 'circuit'
  | 'toxic'
  | 'glitch'
  | 'energy';

/** Legacy Chams mode IDs preserved for full backwards compatibility with saved settings. */
export type LegacyChamsMode = 'xray' | 'flat-glow' | 'xray-glow';

/** Full GhostChamsMode union accepted across renderer, storage, and UI. */
export type GhostChamsMode = CanonicalChamsMode | LegacyChamsMode;

export interface ChamsStyleDef {
  id: CanonicalChamsMode;
  label: string;
  shortLabel: string;
  category: ChamsCategory;
  description: string;
  /** Rich CSS gradient string for Chams Studio swatch cards. */
  previewGradient: string;
  /** Whether the shader actively blends the user-chosen secondary accent color. */
  usesSecondaryColor: boolean;
  /** Whether the shader animates over time (responds to animSpeed). */
  animated: boolean;
  /** Whether the shader has spatial procedural detail (responds to patternScale). */
  usesPatternScale: boolean;
  /** Curated default secondary accent hex color for this style. */
  defaultColor2: string;
  /** Integer index passed to GLSL `uniform int uChamsStyle`. */
  shaderIndex: number;
  /** Search keywords for SettingsNavigator quick jump. */
  keywords: string[];
}

export interface ChamsCategoryMeta {
  id: ChamsCategory;
  label: string;
}

export const CHAMS_CATEGORIES: readonly ChamsCategoryMeta[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'material', label: 'Material' },
  { id: 'luminous', label: 'Luminous' },
  { id: 'animated', label: 'Animated' },
] as const;

export const DEFAULT_CHAMS_COLOR2 = '#22d3ee';
export const DEFAULT_CHAMS_ANIM_SPEED = 1.0;
export const DEFAULT_CHAMS_PATTERN_SCALE = 1.0;
export const DEFAULT_CHAMS_XRAY_OPACITY = 0.55;

/** Curated secondary accent color swatches for Chams Studio. */
export const CHAMS_ACCENT_SWATCHES: readonly { label: string; hex: string }[] = [
  { label: 'Cyan', hex: '#22d3ee' },
  { label: 'Magenta', hex: '#ec4899' },
  { label: 'Violet', hex: '#a855f7' },
  { label: 'Acid Lime', hex: '#a3e635' },
  { label: 'Amber Gold', hex: '#f59e0b' },
  { label: 'Coral', hex: '#fb7185' },
  { label: 'Ice White', hex: '#e0f2fe' },
  { label: 'Deep Indigo', hex: '#6366f1' },
] as const;

/**
 * Unified shader integer indices (`uniform int uChamsStyle`).
 * Must stay strictly in sync with `TF2_GHOST_FRAG` and `GHOST_FRAG`.
 */
export const CHAMS_SHADER_INDEX: Readonly<Record<CanonicalChamsMode, number>> = {
  standard: 0,
  normal: 1,
  solid: 2,
  shaded: 3,
  glow: 4,
  'glow-outline': 5,
  iridescent: 6,
  pearl: 7,
  glossy: 8,
  latex: 9,
  'water-flow': 10,
  scanline: 11,
  rainbow: 12,
  neon: 13,
  plasma: 14,
  galaxy: 15,
  circuit: 16,
  toxic: 17,
  glitch: 18,
  energy: 19,
};

export const CHAMS_STYLE_CATALOG: readonly ChamsStyleDef[] = [
  // ── Classic ─────────────────────────────────────────────────────────────────
  {
    id: 'standard',
    label: 'Standard TF2',
    shortLabel: 'TF2',
    category: 'classic',
    description: 'Authentic opaque Valve Half-Lambert TF2 shading & textures.',
    previewGradient: 'linear-gradient(135deg, #3b5978 0%, #647f99 48%, #c98a5b 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#93c5fd',
    shaderIndex: CHAMS_SHADER_INDEX.standard,
    keywords: ['standard', 'authentic', 'tf2', 'opaque', 'vanilla', 'classic'],
  },
  {
    id: 'normal',
    label: 'Ghost Tint',
    shortLabel: 'Ghost',
    category: 'classic',
    description: 'Textured TF2 runner with translucent color tint and soft Fresnel rim.',
    previewGradient: 'linear-gradient(135deg, #1e293b 0%, #38bdf8 55%, #bae6fd 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#38bdf8',
    shaderIndex: CHAMS_SHADER_INDEX.normal,
    keywords: ['normal', 'ghost', 'tint', 'translucent', 'fresnel', 'classic'],
  },
  {
    id: 'solid',
    label: 'Solid',
    shortLabel: 'Solid',
    category: 'classic',
    description: 'Clean vibrant flat matte silhouette fill with ultra-clear readability.',
    previewGradient: 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 55%, #fde68a 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#fde68a',
    shaderIndex: CHAMS_SHADER_INDEX.solid,
    keywords: ['solid', 'flat', 'matte', 'clean', 'unlit', 'minimal'],
  },
  {
    id: 'shaded',
    label: 'Shaded',
    shortLabel: 'Shaded',
    category: 'classic',
    description: 'Crisp clay-like studio key/fill lighting with sculpted 3D depth & soft rim.',
    previewGradient: 'linear-gradient(135deg, #1e3a5f 0%, #3b82f6 52%, #dbeafe 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#93c5fd',
    shaderIndex: CHAMS_SHADER_INDEX.shaded,
    keywords: ['shaded', 'studio', 'clay', 'lighting', 'sculpted', '3d'],
  },

  // ── Material ────────────────────────────────────────────────────────────────
  {
    id: 'glossy',
    label: 'Glossy',
    shortLabel: 'Glossy',
    category: 'material',
    description: 'Mirror-slick clearcoat shell with razor specular highlights & studio reflections.',
    previewGradient: 'linear-gradient(135deg, #0f172a 0%, #2563eb 38%, #e0f2fe 54%, #1d4ed8 72%, #93c5fd 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#e0f2fe',
    shaderIndex: CHAMS_SHADER_INDEX.glossy,
    keywords: ['glossy', 'shiny', 'chrome', 'clearcoat', 'mirror', 'specular', 'wet'],
  },
  {
    id: 'latex',
    label: 'Latex',
    shortLabel: 'Latex',
    category: 'material',
    description: 'Deep velvety dark core with tight wet-rubber sheen and sharp rim reflections.',
    previewGradient: 'linear-gradient(135deg, #09090b 0%, #27272a 42%, #e11d48 76%, #ffe4e6 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#fda4af',
    shaderIndex: CHAMS_SHADER_INDEX.latex,
    keywords: ['latex', 'rubber', 'velvet', 'dark', 'sleek', 'gloss'],
  },
  {
    id: 'pearl',
    label: 'Pearl',
    shortLabel: 'Pearl',
    category: 'material',
    description: 'Silky opalescent pearlescent coat with soft pastel mother-of-pearl sheen.',
    previewGradient: 'linear-gradient(135deg, #f8fafc 0%, #fbcfe8 34%, #bae6fd 66%, #e9d5ff 100%)',
    usesSecondaryColor: true,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#f9a8d4',
    shaderIndex: CHAMS_SHADER_INDEX.pearl,
    keywords: ['pearl', 'pearlescent', 'opal', 'pastel', 'silky', 'mother of pearl'],
  },
  {
    id: 'iridescent',
    label: 'Iridescent',
    shortLabel: 'Iridescent',
    category: 'material',
    description: 'Thin-film chameleon interference that shifts across spectrum colors by view angle.',
    previewGradient: 'linear-gradient(135deg, #06b6d4 0%, #8b5cf6 35%, #ec4899 68%, #f59e0b 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: false,
    defaultColor2: '#c084fc',
    shaderIndex: CHAMS_SHADER_INDEX.iridescent,
    keywords: ['iridescent', 'chameleon', 'thin-film', 'oil-slick', 'holo', 'prism'],
  },

  // ── Luminous ────────────────────────────────────────────────────────────────
  {
    id: 'glow',
    label: 'Glow',
    shortLabel: 'Glow',
    category: 'luminous',
    description: 'Luminous radiant core with intense Fresnel bloom for effortless tracking.',
    previewGradient: 'radial-gradient(circle at 35% 35%, #fef08a 0%, #f59e0b 48%, #78350f 100%)',
    usesSecondaryColor: false,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#fef08a',
    shaderIndex: CHAMS_SHADER_INDEX.glow,
    keywords: ['glow', 'bloom', 'bright', 'luminous', 'radiant', 'flat-glow'],
  },
  {
    id: 'glow-outline',
    label: 'Glow Outline',
    shortLabel: 'Outline',
    category: 'luminous',
    description: 'Smoky translucent glass core framed by a razor-bright glowing silhouette.',
    previewGradient: 'radial-gradient(circle at 50% 50%, #090d16 0%, #0f172a 56%, #22d3ee 86%, #ecfeff 100%)',
    usesSecondaryColor: true,
    animated: false,
    usesPatternScale: false,
    defaultColor2: '#22d3ee',
    shaderIndex: CHAMS_SHADER_INDEX['glow-outline'],
    keywords: ['glow-outline', 'outline', 'glass', 'hollow', 'edge', 'wire', 'rim'],
  },
  {
    id: 'neon',
    label: 'Neon',
    shortLabel: 'Neon',
    category: 'luminous',
    description: 'Dark cybernetic core with hyper-saturated pulsing dual-tone neon edge aura.',
    previewGradient: 'linear-gradient(135deg, #09051a 0%, #1e1b4b 38%, #ec4899 72%, #22d3ee 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: false,
    defaultColor2: '#ec4899',
    shaderIndex: CHAMS_SHADER_INDEX.neon,
    keywords: ['neon', 'cyber', 'cyberpunk', 'synthwave', 'dual-tone', 'aura'],
  },
  {
    id: 'scanline',
    label: 'Scanline',
    shortLabel: 'Scanline',
    category: 'luminous',
    description: 'Crisp sci-fi hologram projection with sweeping scanlines and edge luminescence.',
    previewGradient: 'repeating-linear-gradient(180deg, #083344 0px, #083344 4px, #22d3ee 5px, #06b6d4 7px)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#67e8f9',
    shaderIndex: CHAMS_SHADER_INDEX.scanline,
    keywords: ['scanline', 'hologram', 'holo', 'sci-fi', 'crt', 'lines'],
  },

  // ── Animated ────────────────────────────────────────────────────────────────
  {
    id: 'water-flow',
    label: 'Water Flow',
    shortLabel: 'Water',
    category: 'animated',
    description: 'Animated flowing liquid surface with shimmering refraction and caustic sparkles.',
    previewGradient: 'linear-gradient(135deg, #0369a1 0%, #0ea5e9 40%, #67e8f9 65%, #0284c7 85%, #e0f2fe 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#67e8f9',
    shaderIndex: CHAMS_SHADER_INDEX['water-flow'],
    keywords: ['water', 'water-flow', 'liquid', 'caustic', 'ocean', 'wave', 'ripple'],
  },
  {
    id: 'rainbow',
    label: 'Rainbow',
    shortLabel: 'Rainbow',
    category: 'animated',
    description: 'Silky animated HSV prism wave gliding diagonally across the full silhouette.',
    previewGradient: 'linear-gradient(135deg, #ef4444 0%, #f59e0b 20%, #22c55e 45%, #06b6d4 68%, #8b5cf6 85%, #ec4899 100%)',
    usesSecondaryColor: false,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#ec4899',
    shaderIndex: CHAMS_SHADER_INDEX.rainbow,
    keywords: ['rainbow', 'rgb', 'prism', 'spectrum', 'chroma', 'hsv'],
  },
  {
    id: 'plasma',
    label: 'Plasma',
    shortLabel: 'Plasma',
    category: 'animated',
    description: 'Swirling dual-color interference plasma currents with incandescent hot crests.',
    previewGradient: 'linear-gradient(135deg, #4c1d95 0%, #db2777 45%, #f97316 78%, #fef08a 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#f43f5e',
    shaderIndex: CHAMS_SHADER_INDEX.plasma,
    keywords: ['plasma', 'swirl', 'fire', 'magma', 'lava', 'waves'],
  },
  {
    id: 'galaxy',
    label: 'Galaxy',
    shortLabel: 'Galaxy',
    category: 'animated',
    description: 'Deep cosmic nebula clouds studded with twinkling procedural stars and stardust rim.',
    previewGradient: 'radial-gradient(circle at 30% 35%, #c084fc 0%, #4c1d95 36%, #0f172a 72%, #020617 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#a855f7',
    shaderIndex: CHAMS_SHADER_INDEX.galaxy,
    keywords: ['galaxy', 'space', 'cosmic', 'nebula', 'stars', 'starfield'],
  },
  {
    id: 'circuit',
    label: 'Circuit',
    shortLabel: 'Circuit',
    category: 'animated',
    description: 'Metallic dark shell etched with animated glowing PCB traces and pulsing data nodes.',
    previewGradient: 'linear-gradient(135deg, #052e16 0%, #0f172a 44%, #10b981 74%, #6ee7b7 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#34d399',
    shaderIndex: CHAMS_SHADER_INDEX.circuit,
    keywords: ['circuit', 'pcb', 'tech', 'cyber', 'matrix', 'grid', 'tron'],
  },
  {
    id: 'toxic',
    label: 'Toxic',
    shortLabel: 'Toxic',
    category: 'animated',
    description: 'Bubbling radioactive acid veins with corroded core and glowing toxic fume rim.',
    previewGradient: 'linear-gradient(135deg, #052e16 0%, #15803d 42%, #84cc16 74%, #d9f99d 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#a3e635',
    shaderIndex: CHAMS_SHADER_INDEX.toxic,
    keywords: ['toxic', 'acid', 'radioactive', 'slime', 'venom', 'biohazard'],
  },
  {
    id: 'glitch',
    label: 'Glitch',
    shortLabel: 'Glitch',
    category: 'animated',
    description: 'Animated chromatic RGB-split horizontal glitch tears with digital static bursts.',
    previewGradient: 'linear-gradient(135deg, #09090b 0%, #ec4899 34%, #18181b 52%, #22d3ee 72%, #a855f7 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#f43f5e',
    shaderIndex: CHAMS_SHADER_INDEX.glitch,
    keywords: ['glitch', 'rgb', 'chromatic', 'corrupt', 'static', 'digital', 'cyber'],
  },
  {
    id: 'energy',
    label: 'Energy',
    shortLabel: 'Energy',
    category: 'animated',
    description: 'Glowing hexagonal force-field shield pulsing with travelling energy waves.',
    previewGradient: 'linear-gradient(135deg, #0c4a6e 0%, #0284c7 45%, #38bdf8 75%, #e0f2fe 100%)',
    usesSecondaryColor: true,
    animated: true,
    usesPatternScale: true,
    defaultColor2: '#38bdf8',
    shaderIndex: CHAMS_SHADER_INDEX.energy,
    keywords: ['energy', 'hex', 'hexagon', 'shield', 'forcefield', 'halo'],
  },
] as const;

const STYLE_BY_ID = new Map<CanonicalChamsMode, ChamsStyleDef>(
  CHAMS_STYLE_CATALOG.map((def) => [def.id, def]),
);

const LEGACY_CANONICAL_MAP: Record<LegacyChamsMode, CanonicalChamsMode> = {
  xray: 'normal',
  'flat-glow': 'glow',
  'xray-glow': 'glow',
};

const VALID_MODE_SET = new Set<string>([
  ...CHAMS_STYLE_CATALOG.map((d) => d.id),
  'xray',
  'flat-glow',
  'xray-glow',
]);

/** Type guard verifying any persisted or dynamic value is a supported GhostChamsMode. */
export function isValidChamsMode(value: unknown): value is GhostChamsMode {
  return typeof value === 'string' && VALID_MODE_SET.has(value);
}

/** Resolves legacy aliases (`'xray'`, `'flat-glow'`, `'xray-glow'`) to their canonical gallery style ID. */
export function resolveCanonicalChamsMode(mode: GhostChamsMode): CanonicalChamsMode {
  if (mode === 'xray' || mode === 'flat-glow' || mode === 'xray-glow') {
    return LEGACY_CANONICAL_MAP[mode];
  }
  return STYLE_BY_ID.has(mode) ? mode : 'normal';
}

/** True for legacy mode IDs that inherently enable through-walls X-Ray. */
export function modeImpliesXRay(mode: GhostChamsMode): boolean {
  return mode === 'xray' || mode === 'xray-glow';
}

/** Looks up rich metadata for any GhostChamsMode (including legacy IDs). */
export function getChamsStyleDef(mode: GhostChamsMode): ChamsStyleDef {
  const canonical = resolveCanonicalChamsMode(mode);
  return STYLE_BY_ID.get(canonical) ?? CHAMS_STYLE_CATALOG[1];
}

/** Returns the integer shader index (`0..19`) for any GhostChamsMode. */
export function getChamsShaderIndex(mode: GhostChamsMode): number {
  return getChamsStyleDef(mode).shaderIndex;
}

/** Curated one-click Chams Studio presets combining style, X-Ray, accents, and scale. */
export interface ChamsOverlayPreset {
  id: string;
  label: string;
  description: string;
  previewGradient: string;
  mode: GhostChamsMode;
  refStandardModel: boolean;
  tintStrength: number;
  rimGlow: number;
  opacity: number;
  scale: number;
  xray: boolean;
  xrayOpacity: number;
  xrayColor: string;
  secondaryColor: string;
  animSpeed: number;
  patternScale: number;
}

export const CHAMS_OVERLAY_PRESETS: readonly ChamsOverlayPreset[] = [
  {
    id: 'cinematic-tf2',
    label: 'Cinematic TF2',
    description: 'Authentic Valve TF2 lighting and textures for all runners.',
    previewGradient: 'linear-gradient(135deg, #3b5978 0%, #647f99 50%, #c98a5b 100%)',
    mode: 'standard',
    refStandardModel: true,
    tintStrength: 0.0,
    rimGlow: 0.0,
    opacity: 1.0,
    scale: 1.0,
    xray: false,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#22d3ee',
    animSpeed: 1.0,
    patternScale: 1.0,
  },
  {
    id: 'ghost-tint',
    label: 'Ghost Tint',
    description: 'Classic translucent TF2 ghosts with runner-colored Fresnel rim.',
    previewGradient: 'linear-gradient(135deg, #1e293b 0%, #38bdf8 55%, #bae6fd 100%)',
    mode: 'normal',
    refStandardModel: true,
    tintStrength: 0.25,
    rimGlow: 0.72,
    opacity: 0.88,
    scale: 1.0,
    xray: false,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#38bdf8',
    animSpeed: 1.0,
    patternScale: 1.0,
  },
  {
    id: 'far-overview',
    label: 'Far Overview',
    description: 'High-visibility luminous glow chams with boosted runner scale.',
    previewGradient: 'radial-gradient(circle at 35% 35%, #fef08a 0%, #f59e0b 50%, #78350f 100%)',
    mode: 'glow',
    refStandardModel: false,
    tintStrength: 0.85,
    rimGlow: 1.2,
    opacity: 0.96,
    scale: 1.35,
    xray: false,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#fef08a',
    animSpeed: 1.0,
    patternScale: 1.0,
  },
  {
    id: 'xray-chams',
    label: 'X-Ray Wallhack',
    description: 'Bright glowing chams with through-walls X-Ray silhouette tracking.',
    previewGradient: 'linear-gradient(135deg, #0f172a 0%, #0284c7 45%, #38bdf8 80%, #e0f2fe 100%)',
    mode: 'glow',
    refStandardModel: false,
    tintStrength: 0.7,
    rimGlow: 1.1,
    opacity: 0.92,
    scale: 1.05,
    xray: true,
    xrayOpacity: 0.62,
    xrayColor: '',
    secondaryColor: '#22d3ee',
    animSpeed: 1.0,
    patternScale: 1.0,
  },
  {
    id: 'cyber-neon',
    label: 'Cyber Neon',
    description: 'Dark cybernetic core framed by pulsing dual-tone neon edge light.',
    previewGradient: 'linear-gradient(135deg, #09051a 0%, #1e1b4b 38%, #ec4899 72%, #22d3ee 100%)',
    mode: 'neon',
    refStandardModel: false,
    tintStrength: 0.9,
    rimGlow: 1.25,
    opacity: 0.96,
    scale: 1.0,
    xray: false,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#ec4899',
    animSpeed: 1.15,
    patternScale: 1.0,
  },
  {
    id: 'cosmic-galaxy',
    label: 'Cosmic Galaxy',
    description: 'Deep swirling space nebula studded with sparkling stars.',
    previewGradient: 'radial-gradient(circle at 30% 35%, #c084fc 0%, #4c1d95 36%, #0f172a 72%, #020617 100%)',
    mode: 'galaxy',
    refStandardModel: false,
    tintStrength: 0.92,
    rimGlow: 1.05,
    opacity: 0.98,
    scale: 1.0,
    xray: false,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#a855f7',
    animSpeed: 0.85,
    patternScale: 1.1,
  },
  {
    id: 'iridescent-pearl',
    label: 'Iridescent Pearl',
    description: 'Chameleon thin-film color shift shimmering smoothly across every angle.',
    previewGradient: 'linear-gradient(135deg, #06b6d4 0%, #8b5cf6 35%, #ec4899 68%, #f59e0b 100%)',
    mode: 'iridescent',
    refStandardModel: false,
    tintStrength: 0.85,
    rimGlow: 1.0,
    opacity: 0.96,
    scale: 1.0,
    xray: false,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#c084fc',
    animSpeed: 1.0,
    patternScale: 1.0,
  },
  {
    id: 'energy-shield',
    label: 'Energy Shield',
    description: 'Pulsing hexagonal energy barrier with see-through-walls tracking.',
    previewGradient: 'linear-gradient(135deg, #0c4a6e 0%, #0284c7 45%, #38bdf8 75%, #e0f2fe 100%)',
    mode: 'energy',
    refStandardModel: false,
    tintStrength: 0.88,
    rimGlow: 1.15,
    opacity: 0.92,
    scale: 1.0,
    xray: true,
    xrayOpacity: 0.55,
    xrayColor: '',
    secondaryColor: '#38bdf8',
    animSpeed: 1.1,
    patternScale: 1.0,
  },
] as const;
