export type HudPositionPreset =
  | 'default'
  | 'below-crosshair'
  | 'above-crosshair'
  | 'bottom-center'
  | 'top-center'
  | 'bottom-left'
  | 'bottom-right'
  | 'mid-left'
  | 'mid-right';

export type SpeedoMetricMode = 'horizontal' | 'abs' | 'vertical';
export type SpeedoColorMode = 'dynamic' | 'white' | 'amber' | 'cyan' | 'emerald' | 'custom';
export type KeysLayoutStyle = 'standard' | 'compact' | 'inline';
export type CrosshairStyle = 'cross' | 'dot' | 'cross-dot' | 'circle' | 'none';

export interface JumpHudConfig {
  // Speedo & Heighto
  showSpeedo: boolean;
  showHeighto: boolean;
  speedoMetric: SpeedoMetricMode;
  speedoShowBar: boolean;
  speedoShowSubStats: boolean;
  speedoShowPeak: boolean;
  heightoShowBar: boolean;
  heightoShowPeak: boolean;
  speedoBarMax: number;
  heightoBarMax: number;
  speedoColorMode: SpeedoColorMode;
  speedoCustomColor: string;
  speedoScale: number;
  speedoBgOpacity: number;
  speedoPosition: HudPositionPreset;
  speedoOffsetX: number;
  speedoOffsetY: number;

  // Input Keys Visualizer
  keysScale: number;
  keysBgOpacity: number;
  keysPosition: HudPositionPreset;
  keysOffsetX: number;
  keysOffsetY: number;
  keysLayout: KeysLayoutStyle;
  keysShowMouse: boolean;
  keysShowStickyPanel: boolean;
  keysActiveColor: string; // 'auto' or #rrggbb

  // Crosshair
  crosshairStyle: CrosshairStyle;
  crosshairSize: number;
  crosshairThickness: number;
  crosshairGap: number;
  crosshairColor: string;
  crosshairOutline: boolean;
}

export const DEFAULT_JUMP_HUD_CONFIG: JumpHudConfig = {
  showSpeedo: true,
  showHeighto: true,
  speedoMetric: 'horizontal',
  speedoShowBar: true,
  speedoShowSubStats: true,
  speedoShowPeak: true,
  heightoShowBar: true,
  heightoShowPeak: true,
  speedoBarMax: 2000,
  heightoBarMax: 600,
  speedoColorMode: 'dynamic',
  speedoCustomColor: '#f59e0b',
  speedoScale: 1.0,
  speedoBgOpacity: 0.8,
  speedoPosition: 'default',
  speedoOffsetX: 0,
  speedoOffsetY: 0,

  keysScale: 1.0,
  keysBgOpacity: 0.82,
  keysPosition: 'default',
  keysOffsetX: 0,
  keysOffsetY: 0,
  keysLayout: 'standard',
  keysShowMouse: true,
  keysShowStickyPanel: true,
  keysActiveColor: 'auto',

  crosshairStyle: 'cross',
  crosshairSize: 19,
  crosshairThickness: 1,
  crosshairGap: 3,
  crosshairColor: '#ffffff',
  crosshairOutline: true,
};

export interface JumpHudPresetDef {
  id: string;
  label: string;
  description: string;
  patch: Partial<JumpHudConfig>;
}

export const JUMP_HUD_PRESETS: JumpHudPresetDef[] = [
  {
    id: 'jumplab',
    label: 'JumpLab Default',
    description: 'Balanced dark glass cards with horizontal speedo, heighto, and keys',
    patch: { ...DEFAULT_JUMP_HUD_CONFIG },
  },
  {
    id: 'jumphud-classic',
    label: 'JumpHUD Classic',
    description: 'Borderless floating JumpHUD text & bars with transparent keycaps',
    patch: {
      showSpeedo: true,
      showHeighto: true,
      speedoMetric: 'horizontal',
      speedoShowBar: true,
      speedoShowSubStats: true,
      speedoShowPeak: true,
      heightoShowBar: true,
      heightoShowPeak: true,
      speedoColorMode: 'dynamic',
      speedoScale: 1.1,
      speedoBgOpacity: 0,
      speedoPosition: 'below-crosshair',
      speedoOffsetX: 0,
      speedoOffsetY: 0,
      keysScale: 0.95,
      keysBgOpacity: 0,
      keysPosition: 'bottom-center',
      keysOffsetX: 0,
      keysOffsetY: -12,
      keysLayout: 'compact',
      keysShowMouse: true,
      keysShowStickyPanel: true,
      keysActiveColor: 'auto',
      crosshairStyle: 'cross-dot',
      crosshairSize: 17,
      crosshairThickness: 1,
      crosshairGap: 3,
      crosshairColor: '#4ade80',
      crosshairOutline: true,
    },
  },
  {
    id: 'minimal-speedo',
    label: 'Minimal Speedo',
    description: 'Clean borderless horizontal speed number only — ideal for movies',
    patch: {
      showSpeedo: true,
      showHeighto: false,
      speedoMetric: 'horizontal',
      speedoShowBar: false,
      speedoShowSubStats: false,
      speedoShowPeak: false,
      speedoColorMode: 'dynamic',
      speedoScale: 1.15,
      speedoBgOpacity: 0,
      speedoPosition: 'below-crosshair',
      speedoOffsetX: 0,
      speedoOffsetY: 0,
      keysScale: 0.85,
      keysBgOpacity: 0.35,
      keysPosition: 'bottom-right',
      keysOffsetX: 0,
      keysOffsetY: 0,
      keysLayout: 'inline',
      keysShowMouse: true,
      keysShowStickyPanel: true,
      keysActiveColor: 'auto',
      crosshairStyle: 'dot',
      crosshairSize: 13,
      crosshairThickness: 2,
      crosshairGap: 2,
      crosshairColor: '#ffffff',
      crosshairOutline: true,
    },
  },
  {
    id: 'stream-coaching',
    label: 'Stream / Coaching',
    description: 'Larger readable speedo, heighto & side keycaps for YouTube / Twitch',
    patch: {
      showSpeedo: true,
      showHeighto: true,
      speedoMetric: 'horizontal',
      speedoShowBar: true,
      speedoShowSubStats: true,
      speedoShowPeak: true,
      heightoShowBar: true,
      heightoShowPeak: true,
      speedoColorMode: 'dynamic',
      speedoScale: 1.25,
      speedoBgOpacity: 0.86,
      speedoPosition: 'bottom-center',
      speedoOffsetX: 0,
      speedoOffsetY: -8,
      keysScale: 1.2,
      keysBgOpacity: 0.86,
      keysPosition: 'mid-left',
      keysOffsetX: 8,
      keysOffsetY: 40,
      keysLayout: 'standard',
      keysShowMouse: true,
      keysShowStickyPanel: true,
      keysActiveColor: 'auto',
      crosshairStyle: 'cross',
      crosshairSize: 21,
      crosshairThickness: 2,
      crosshairGap: 3,
      crosshairColor: '#ffffff',
      crosshairOutline: true,
    },
  },
];

const VALID_POSITIONS = new Set<HudPositionPreset>([
  'default',
  'below-crosshair',
  'above-crosshair',
  'bottom-center',
  'top-center',
  'bottom-left',
  'bottom-right',
  'mid-left',
  'mid-right',
]);

const VALID_METRICS = new Set<SpeedoMetricMode>(['horizontal', 'abs', 'vertical']);
const VALID_COLOR_MODES = new Set<SpeedoColorMode>([
  'dynamic',
  'white',
  'amber',
  'cyan',
  'emerald',
  'custom',
]);
const VALID_KEYS_LAYOUTS = new Set<KeysLayoutStyle>(['standard', 'compact', 'inline']);
const VALID_CROSSHAIR_STYLES = new Set<CrosshairStyle>([
  'cross',
  'dot',
  'cross-dot',
  'circle',
  'none',
]);

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function sanitizeJumpHudConfig(raw: unknown): JumpHudConfig {
  const d = DEFAULT_JUMP_HUD_CONFIG;
  if (!raw || typeof raw !== 'object') return { ...d };
  const p = raw as Partial<JumpHudConfig>;

  return {
    showSpeedo: typeof p.showSpeedo === 'boolean' ? p.showSpeedo : d.showSpeedo,
    showHeighto: typeof p.showHeighto === 'boolean' ? p.showHeighto : d.showHeighto,
    speedoMetric:
      typeof p.speedoMetric === 'string' && VALID_METRICS.has(p.speedoMetric as SpeedoMetricMode)
        ? (p.speedoMetric as SpeedoMetricMode)
        : d.speedoMetric,
    speedoShowBar: typeof p.speedoShowBar === 'boolean' ? p.speedoShowBar : d.speedoShowBar,
    speedoShowSubStats:
      typeof p.speedoShowSubStats === 'boolean' ? p.speedoShowSubStats : d.speedoShowSubStats,
    speedoShowPeak: typeof p.speedoShowPeak === 'boolean' ? p.speedoShowPeak : d.speedoShowPeak,
    heightoShowBar: typeof p.heightoShowBar === 'boolean' ? p.heightoShowBar : d.heightoShowBar,
    heightoShowPeak:
      typeof p.heightoShowPeak === 'boolean' ? p.heightoShowPeak : d.heightoShowPeak,
    speedoBarMax: Math.round(clampNum(p.speedoBarMax, 800, 4000, d.speedoBarMax)),
    heightoBarMax: Math.round(clampNum(p.heightoBarMax, 200, 2000, d.heightoBarMax)),
    speedoColorMode:
      typeof p.speedoColorMode === 'string' &&
      VALID_COLOR_MODES.has(p.speedoColorMode as SpeedoColorMode)
        ? (p.speedoColorMode as SpeedoColorMode)
        : d.speedoColorMode,
    speedoCustomColor:
      typeof p.speedoCustomColor === 'string' && HEX_RE.test(p.speedoCustomColor)
        ? p.speedoCustomColor
        : d.speedoCustomColor,
    speedoScale: clampNum(p.speedoScale, 0.6, 2.0, d.speedoScale),
    speedoBgOpacity: clampNum(p.speedoBgOpacity, 0, 1, d.speedoBgOpacity),
    speedoPosition:
      typeof p.speedoPosition === 'string' &&
      VALID_POSITIONS.has(p.speedoPosition as HudPositionPreset)
        ? (p.speedoPosition as HudPositionPreset)
        : d.speedoPosition,
    speedoOffsetX: Math.round(clampNum(p.speedoOffsetX, -600, 600, d.speedoOffsetX)),
    speedoOffsetY: Math.round(clampNum(p.speedoOffsetY, -400, 400, d.speedoOffsetY)),

    keysScale: clampNum(p.keysScale, 0.6, 2.0, d.keysScale),
    keysBgOpacity: clampNum(p.keysBgOpacity, 0, 1, d.keysBgOpacity),
    keysPosition:
      typeof p.keysPosition === 'string' &&
      VALID_POSITIONS.has(p.keysPosition as HudPositionPreset)
        ? (p.keysPosition as HudPositionPreset)
        : d.keysPosition,
    keysOffsetX: Math.round(clampNum(p.keysOffsetX, -600, 600, d.keysOffsetX)),
    keysOffsetY: Math.round(clampNum(p.keysOffsetY, -400, 400, d.keysOffsetY)),
    keysLayout:
      typeof p.keysLayout === 'string' &&
      VALID_KEYS_LAYOUTS.has(p.keysLayout as KeysLayoutStyle)
        ? (p.keysLayout as KeysLayoutStyle)
        : d.keysLayout,
    keysShowMouse: typeof p.keysShowMouse === 'boolean' ? p.keysShowMouse : d.keysShowMouse,
    keysShowStickyPanel:
      typeof p.keysShowStickyPanel === 'boolean' ? p.keysShowStickyPanel : d.keysShowStickyPanel,
    keysActiveColor:
      p.keysActiveColor === 'auto' ||
      (typeof p.keysActiveColor === 'string' && HEX_RE.test(p.keysActiveColor))
        ? p.keysActiveColor
        : d.keysActiveColor,

    crosshairStyle:
      typeof p.crosshairStyle === 'string' &&
      VALID_CROSSHAIR_STYLES.has(p.crosshairStyle as CrosshairStyle)
        ? (p.crosshairStyle as CrosshairStyle)
        : d.crosshairStyle,
    crosshairSize: Math.round(clampNum(p.crosshairSize, 7, 35, d.crosshairSize)),
    crosshairThickness: Math.round(clampNum(p.crosshairThickness, 1, 4, d.crosshairThickness)),
    crosshairGap: Math.round(clampNum(p.crosshairGap, 0, 10, d.crosshairGap)),
    crosshairColor:
      typeof p.crosshairColor === 'string' && HEX_RE.test(p.crosshairColor)
        ? p.crosshairColor
        : d.crosshairColor,
    crosshairOutline:
      typeof p.crosshairOutline === 'boolean' ? p.crosshairOutline : d.crosshairOutline,
  };
}

/**
 * Computes inline CSS positioning for a freely-positioned HUD widget inside the viewport overlay.
 */
export function getHudAnchorStyle(
  preset: HudPositionPreset,
  offsetX: number,
  offsetY: number,
  scale: number,
): React.CSSProperties {
  const ox = Math.round(offsetX);
  const oy = Math.round(offsetY);
  const s = scale.toFixed(3);

  switch (preset) {
    case 'below-crosshair':
      return {
        left: `calc(50% + ${ox}px)`,
        top: `calc(50% + ${26 + oy}px)`,
        transform: `translate(-50%, 0) scale(${s})`,
        transformOrigin: 'top center',
      };
    case 'above-crosshair':
      return {
        left: `calc(50% + ${ox}px)`,
        bottom: `calc(50% + ${26 - oy}px)`,
        transform: `translate(-50%, 0) scale(${s})`,
        transformOrigin: 'bottom center',
      };
    case 'top-center':
      return {
        left: `calc(50% + ${ox}px)`,
        top: `${16 + oy}px`,
        transform: `translate(-50%, 0) scale(${s})`,
        transformOrigin: 'top center',
      };
    case 'bottom-center':
      return {
        left: `calc(50% + ${ox}px)`,
        bottom: `${44 - oy}px`,
        transform: `translate(-50%, 0) scale(${s})`,
        transformOrigin: 'bottom center',
      };
    case 'bottom-left':
      return {
        left: `${16 + ox}px`,
        bottom: `${52 - oy}px`,
        transform: `scale(${s})`,
        transformOrigin: 'bottom left',
      };
    case 'bottom-right':
      return {
        right: `${16 - ox}px`,
        bottom: `${52 - oy}px`,
        transform: `scale(${s})`,
        transformOrigin: 'bottom right',
      };
    case 'mid-left':
      return {
        left: `${16 + ox}px`,
        top: `calc(50% + ${oy}px)`,
        transform: `translate(0, -50%) scale(${s})`,
        transformOrigin: 'center left',
      };
    case 'mid-right':
      return {
        right: `${16 - ox}px`,
        top: `calc(50% + ${oy}px)`,
        transform: `translate(0, -50%) scale(${s})`,
        transformOrigin: 'center right',
      };
    default:
      return {
        left: `calc(50% + ${ox}px)`,
        top: `calc(50% + ${26 + oy}px)`,
        transform: `translate(-50%, 0) scale(${s})`,
        transformOrigin: 'top center',
      };
  }
}
