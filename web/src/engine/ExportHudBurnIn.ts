import {
  DEFAULT_JUMP_HUD_CONFIG,
  type JumpHudConfig,
  type SpeedoColorMode,
} from './JumpHudConfig';
import type { SampledTelemetry } from './JumpTelemetry';
import type { ShotCadenceEvent, ShotTechniqueTag } from './RunAnalytics';
import {
  FLAG_IN_WATER,
  FLAG_ON_GROUND,
  type RunMetadata,
  type SampledPlayerState,
} from './RunTrack';
import {
  computeRaceStandings,
  formatStandingsDelta,
} from './RaceStandings';
import {
  drawSyncViewWatermark,
  loadExportWatermarkPreference,
  saveExportWatermarkPreference,
} from './ExportWatermark';
import type { DualLayout, ProjectedGhostBadge, ViewMode } from '../modes/DualPovRenderer';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';

export interface ExportBurnInOptions {
  /** Burn in JumpHUD: Speedo/Heighto, Input Keys, Crosshair, Shot Cadence */
  jumpHud: boolean;
  /** Burn in Dual POV player headers, clock, HP/AMMO, and split divider */
  dualPovReadouts: boolean;
  /** Burn in 3D projected runner nametags */
  nametags: boolean;
  /** Burn in F1-style Live Race Standings Tower */
  standingsTower: boolean;
  /** Burn in subtle JumpLab corner watermark */
  watermark: boolean;
}

export const DEFAULT_EXPORT_BURN_IN: ExportBurnInOptions = {
  jumpHud: false,
  dualPovReadouts: false,
  nametags: false,
  standingsTower: false,
  watermark: false,
};

export function hasAnyBurnIn(opts?: Partial<ExportBurnInOptions> | null): boolean {
  if (!opts) return false;
  return Boolean(
    opts.jumpHud ||
      opts.dualPovReadouts ||
      opts.nametags ||
      opts.standingsTower ||
      opts.watermark,
  );
}

export interface PersistedExportSettings {
  resolution: 'viewport' | '720p' | '1080p' | '1440p' | '4k';
  fps: 30 | 60 | 120;
  codec: 'vp9' | 'av1' | 'h264-mp4';
  quality: 'standard' | 'high' | 'ultra';
  renderScale: 1 | 1.5;
  includeAudio: boolean;
  includeLeadIn: boolean;
  includeWatermark: boolean;
  burnIn: ExportBurnInOptions;
  thumbnailBurnIn: boolean;
  liveResolution: 'viewport' | '1080p' | '1440p';
  liveFps: 30 | 60;
  liveBitrateMbps: number;
  liveCodec: 'auto' | 'vp9' | 'av1' | 'h264-mp4';
}

const EXPORT_SETTINGS_KEY = 'jumplab.exportSettings.v1';

export function getDefaultExportSettings(): PersistedExportSettings {
  const wm = loadExportWatermarkPreference();
  return {
    resolution: '1440p',
    fps: 60,
    codec: 'vp9',
    quality: 'high',
    renderScale: 1,
    includeAudio: true,
    includeLeadIn: false,
    includeWatermark: wm,
    burnIn: {
      ...DEFAULT_EXPORT_BURN_IN,
      watermark: wm,
    },
    thumbnailBurnIn: false,
    liveResolution: '1440p',
    liveFps: 60,
    liveBitrateMbps: 28,
    liveCodec: 'auto',
  };
}

export function loadExportSettings(): PersistedExportSettings {
  const d = getDefaultExportSettings();
  try {
    const raw = window.localStorage.getItem(EXPORT_SETTINGS_KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<PersistedExportSettings>;
    if (!p || typeof p !== 'object') return d;

    const validRes = new Set(['viewport', '720p', '1080p', '1440p', '4k']);
    const validFps = new Set([30, 60, 120]);
    const validCodec = new Set(['vp9', 'av1', 'h264-mp4']);
    const validQuality = new Set(['standard', 'high', 'ultra']);
    const validLiveRes = new Set(['viewport', '1080p', '1440p']);
    const validLiveCodec = new Set(['auto', 'vp9', 'av1', 'h264-mp4']);

    const includeWatermark =
      typeof p.includeWatermark === 'boolean' ? p.includeWatermark : d.includeWatermark;

    const burnRaw = (p.burnIn ?? {}) as Partial<ExportBurnInOptions>;
    const burnIn: ExportBurnInOptions = {
      jumpHud: typeof burnRaw.jumpHud === 'boolean' ? burnRaw.jumpHud : d.burnIn.jumpHud,
      dualPovReadouts:
        typeof burnRaw.dualPovReadouts === 'boolean'
          ? burnRaw.dualPovReadouts
          : d.burnIn.dualPovReadouts,
      nametags: typeof burnRaw.nametags === 'boolean' ? burnRaw.nametags : d.burnIn.nametags,
      standingsTower:
        typeof burnRaw.standingsTower === 'boolean'
          ? burnRaw.standingsTower
          : d.burnIn.standingsTower,
      watermark: includeWatermark,
    };

    return {
      resolution:
        typeof p.resolution === 'string' && validRes.has(p.resolution)
          ? (p.resolution as PersistedExportSettings['resolution'])
          : d.resolution,
      fps: typeof p.fps === 'number' && validFps.has(p.fps) ? (p.fps as 30 | 60 | 120) : d.fps,
      codec:
        typeof p.codec === 'string' && validCodec.has(p.codec)
          ? (p.codec as PersistedExportSettings['codec'])
          : d.codec,
      quality:
        typeof p.quality === 'string' && validQuality.has(p.quality)
          ? (p.quality as PersistedExportSettings['quality'])
          : d.quality,
      renderScale: p.renderScale === 1.5 ? 1.5 : 1,
      includeAudio: typeof p.includeAudio === 'boolean' ? p.includeAudio : d.includeAudio,
      includeLeadIn: typeof p.includeLeadIn === 'boolean' ? p.includeLeadIn : d.includeLeadIn,
      includeWatermark,
      burnIn,
      thumbnailBurnIn:
        typeof p.thumbnailBurnIn === 'boolean' ? p.thumbnailBurnIn : d.thumbnailBurnIn,
      liveResolution:
        typeof p.liveResolution === 'string' && validLiveRes.has(p.liveResolution)
          ? (p.liveResolution as PersistedExportSettings['liveResolution'])
          : d.liveResolution,
      liveFps: p.liveFps === 30 ? 30 : 60,
      liveBitrateMbps:
        typeof p.liveBitrateMbps === 'number' && Number.isFinite(p.liveBitrateMbps)
          ? Math.max(4, Math.min(120, Math.round(p.liveBitrateMbps)))
          : d.liveBitrateMbps,
      liveCodec:
        typeof p.liveCodec === 'string' && validLiveCodec.has(p.liveCodec)
          ? (p.liveCodec as PersistedExportSettings['liveCodec'])
          : d.liveCodec,
    };
  } catch {
    return d;
  }
}

export function saveExportSettings(settings: PersistedExportSettings): void {
  try {
    window.localStorage.setItem(EXPORT_SETTINGS_KEY, JSON.stringify(settings));
    saveExportWatermarkPreference(settings.includeWatermark);
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Snapshot of all frame state needed by the 2D export burn-in compositor.
 * Built lazily by `DualPovRenderer.getBurnInFrameData(w, h)` only during export/thumbnail capture.
 */
export interface BurnInFrameData {
  viewMode: ViewMode;
  layout: DualLayout;
  povSlot: number;
  refSlot: number;
  focusSlot: number;
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  states: SampledPlayerState[];
  telemetry: SampledTelemetry[];
  liveTimeGaps: (number | null)[];
  relativeTick: number;
  offsets: number[];
  tickRate: number;
  jumpHud: JumpHudConfig;
  showSpeedoHeighto: boolean;
  showInputKeys: boolean;
  showShotCadenceHud: boolean;
  nametagScale: number;
  nametagCompact: boolean;
  recentShotEvent: ShotCadenceEvent | null;
  recentShotSlot: number;
  badges: ProjectedGhostBadge[];
}

// --- Shared drawing utilities ---

const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function formatRunTimeLocal(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const abs = Math.abs(seconds);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return `${sign}${mins}:${secs < 10 ? '0' : ''}${secs.toFixed(2)}`;
}

function formatSigned(val: number): string {
  const n = Math.round(val);
  return n >= 0 ? `+${n}` : `${n}`;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) {
    s = s.slice(0, -1);
  }
  return s + '…';
}

function resolveSpeedHex(speedVal: number, mode: SpeedoColorMode, customHex: string): string {
  if (mode === 'white') return '#fafafa';
  if (mode === 'amber') return '#fbbf24';
  if (mode === 'cyan') return '#22d3ee';
  if (mode === 'emerald') return '#34d399';
  if (mode === 'custom') return customHex || '#f59e0b';
  const absVal = Math.abs(speedVal);
  if (absVal >= 2200) return '#e879f9';
  if (absVal >= 1600) return '#fb923c';
  if (absVal >= 1100) return '#fbbf24';
  if (absVal >= 700) return '#22d3ee';
  if (absVal >= 350) return '#34d399';
  return '#fafafa';
}

function tagColors(tag: ShotTechniqueTag): { bg: string; border: string; fg: string } {
  switch (tag) {
    case 'SYNC':
      return { bg: 'rgba(217,70,239,0.28)', border: 'rgba(232,121,249,0.65)', fg: '#f5d0fe' };
    case 'WALLSHOT':
      return { bg: 'rgba(14,165,233,0.28)', border: 'rgba(56,189,248,0.65)', fg: '#bae6fd' };
    case 'C-TAP':
      return { bg: 'rgba(245,158,11,0.28)', border: 'rgba(251,191,36,0.65)', fg: '#fde68a' };
    case 'POGO':
      return { bg: 'rgba(16,185,129,0.28)', border: 'rgba(52,211,153,0.65)', fg: '#a7f3d0' };
    case 'SPEEDSHOT':
      return { bg: 'rgba(6,182,212,0.28)', border: 'rgba(34,211,238,0.65)', fg: '#a5f3fc' };
    case 'SETUP':
      return { bg: 'rgba(139,92,246,0.26)', border: 'rgba(167,139,250,0.6)', fg: '#ddd6fe' };
    default:
      return { bg: 'rgba(39,39,42,0.85)', border: 'rgba(82,82,91,0.8)', fg: '#e4e4e7' };
  }
}

// --- 1. Crosshair ---

function drawCrosshair(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  cfg: JumpHudConfig,
): void {
  if (cfg.crosshairStyle === 'none') return;
  const s = Math.max(0.75, scale);
  const t = Math.max(1, Math.round(Math.max(1, Math.min(4, cfg.crosshairThickness)) * s));
  const size = Math.max(7, Math.min(35, cfg.crosshairSize)) * s;
  const gap = Math.max(0, Math.min(10, cfg.crosshairGap)) * s;
  const armLen = Math.max(2 * s, (size - t) / 2 - gap);
  const color = cfg.crosshairColor || '#ffffff';
  const outline = cfg.crosshairOutline;

  const showCross = cfg.crosshairStyle === 'cross' || cfg.crosshairStyle === 'cross-dot';
  const showDot =
    cfg.crosshairStyle === 'dot' ||
    cfg.crosshairStyle === 'cross-dot' ||
    cfg.crosshairStyle === 'circle';
  const showCircle = cfg.crosshairStyle === 'circle';

  ctx.save();
  if (showCircle) {
    const r = Math.max(3 * s, size / 2 - s);
    if (outline) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = t + 2 * s;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = t;
    ctx.stroke();
  }

  if (showCross && armLen > 0) {
    const rects: Array<[number, number, number, number]> = [
      [cx - t / 2, cy - t / 2 - gap - armLen, t, armLen],
      [cx - t / 2, cy + t / 2 + gap, t, armLen],
      [cx - t / 2 - gap - armLen, cy - t / 2, armLen, t],
      [cx + t / 2 + gap, cy - t / 2, armLen, t],
    ];
    if (outline) {
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      const pad = Math.max(1, s);
      for (const [rx, ry, rw, rh] of rects) {
        ctx.fillRect(rx - pad, ry - pad, rw + pad * 2, rh + pad * 2);
      }
    }
    ctx.fillStyle = color;
    for (const [rx, ry, rw, rh] of rects) {
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  if (showDot) {
    const ds = Math.max(2 * s, t + (cfg.crosshairStyle === 'dot' ? 2 * s : s));
    if (outline) {
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(cx - ds / 2 - s, cy - ds / 2 - s, ds + s * 2, ds + s * 2);
    }
    ctx.fillStyle = color;
    ctx.fillRect(cx - ds / 2, cy - ds / 2, ds, ds);
  }
  ctx.restore();
}

// --- 2. Speedo & Heighto Card ---

function drawSpeedoHeighto(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  anchorY: number,
  anchorMode: 'top' | 'bottom',
  scale: number,
  cfg: JumpHudConfig,
  telemetry: SampledTelemetry,
  hDelta: number | null = null,
): void {
  if (!cfg.showSpeedo && !cfg.showHeighto) return;
  const s = scale * Math.max(0.65, Math.min(1.8, cfg.speedoScale || 1));
  const sp = telemetry.speedo;
  const bgAlpha = Math.max(0, Math.min(1, cfg.speedoBgOpacity));
  const borderless = bgAlpha <= 0.04;

  const padX = 12 * s;
  const padY = 8 * s;
  const gap = 10 * s;
  const speedW = cfg.showSpeedo
    ? (cfg.speedoShowBar || cfg.speedoShowSubStats ? 148 : 82) * s
    : 0;
  const heightW = cfg.showHeighto ? 74 * s : 0;
  const sepW = cfg.showSpeedo && cfg.showHeighto && !borderless ? 1 * s + gap : cfg.showSpeedo && cfg.showHeighto ? gap * 0.6 : 0;
  const w = padX * 2 + speedW + sepW + heightW;
  const h = 60 * s;

  const x = Math.round(centerX - w / 2);
  const y = Math.round(anchorMode === 'top' ? anchorY : anchorY - h);

  ctx.save();
  if (!borderless) {
    roundRectPath(ctx, x, y, w, h, 8 * s);
    ctx.fillStyle = `rgba(9,9,11,${Math.min(0.95, bgAlpha).toFixed(2)})`;
    ctx.fill();
    ctx.lineWidth = Math.max(1, s);
    ctx.strokeStyle = `rgba(63,63,70,${Math.min(0.95, bgAlpha + 0.1).toFixed(2)})`;
    ctx.stroke();
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4 * s;
    ctx.shadowOffsetY = 1 * s;
  }

  let cursorX = x + padX;

  if (cfg.showSpeedo) {
    const primaryRaw =
      cfg.speedoMetric === 'abs'
        ? sp.absSpeed
        : cfg.speedoMetric === 'vertical'
          ? sp.vSpeed
          : sp.hSpeed;
    const primaryText =
      cfg.speedoMetric === 'vertical' ? formatSigned(primaryRaw) : `${Math.round(primaryRaw)}`;
    const unitText = cfg.speedoMetric === 'abs' ? '3D' : cfg.speedoMetric === 'vertical' ? 'V' : 'u/s';
    const spdColor = resolveSpeedHex(primaryRaw, cfg.speedoColorMode, cfg.speedoCustomColor);

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `900 ${Math.round(21 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = spdColor;
    ctx.fillText(primaryText, cursorX, y + padY + 19 * s);
    const numW = ctx.measureText(primaryText).width;

    ctx.font = `600 ${Math.round(10 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText(unitText, cursorX + numW + 4 * s, y + padY + 19 * s);

    if (hDelta !== null && cfg.speedoMetric === 'horizontal') {
      ctx.font = `700 ${Math.round(10 * s)}px ${FONT_MONO}`;
      ctx.fillStyle = hDelta > 5 ? '#34d399' : hDelta < -5 ? '#fb7185' : '#71717a';
      ctx.fillText(formatSigned(hDelta), cursorX + numW + 28 * s, y + padY + 19 * s);
    }

    if (cfg.speedoShowPeak && cfg.speedoMetric === 'horizontal' && sp.peakHSpeed > 80) {
      ctx.textAlign = 'right';
      ctx.font = `700 ${Math.round(9 * s)}px ${FONT_MONO}`;
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(`PK ${Math.round(sp.peakHSpeed)}`, cursorX + speedW, y + padY + 13 * s);
    }

    if (cfg.speedoShowBar) {
      const barY = y + padY + 25 * s;
      const barH = 6 * s;
      const barMax = Math.max(400, cfg.speedoBarMax);
      const fillRatio = Math.max(0, Math.min(1, Math.abs(primaryRaw) / barMax));
      roundRectPath(ctx, cursorX, barY, speedW, barH, 3 * s);
      ctx.fillStyle = borderless ? 'rgba(9,9,11,0.6)' : 'rgba(39,39,42,0.92)';
      ctx.fill();
      if (fillRatio > 0.01) {
        roundRectPath(ctx, cursorX, barY, speedW * fillRatio, barH, 3 * s);
        ctx.fillStyle = spdColor;
        ctx.fill();
      }
      if (cfg.speedoShowPeak && cfg.speedoMetric === 'horizontal' && sp.peakHSpeed > 80) {
        const pkRatio = Math.max(0, Math.min(1, sp.peakHSpeed / barMax));
        if (pkRatio > fillRatio + 0.01) {
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.fillRect(cursorX + speedW * pkRatio - s, barY, 2 * s, barH);
        }
      }
    }

    if (cfg.speedoShowSubStats) {
      ctx.font = `600 ${Math.round(9.5 * s)}px ${FONT_MONO}`;
      ctx.fillStyle = '#d4d4d8';
      ctx.textAlign = 'left';
      const subY = y + h - padY + 1 * s;
      ctx.fillText(
        cfg.speedoMetric === 'abs' ? `H ${Math.round(sp.hSpeed)}` : `A ${Math.round(sp.absSpeed)}`,
        cursorX,
        subY,
      );
      ctx.textAlign = 'right';
      ctx.fillText(
        cfg.speedoMetric === 'vertical'
          ? `H ${Math.round(sp.hSpeed)}`
          : `V ${formatSigned(sp.vSpeed)}`,
        cursorX + speedW,
        subY,
      );
    }
    cursorX += speedW;
  }

  if (cfg.showSpeedo && cfg.showHeighto) {
    if (!borderless) {
      cursorX += gap * 0.5;
      ctx.fillStyle = 'rgba(63,63,70,0.85)';
      ctx.fillRect(cursorX, y + padY, Math.max(1, s), h - padY * 2);
      cursorX += gap * 0.5 + 1 * s;
    } else {
      cursorX += gap * 0.6;
    }
  }

  if (cfg.showHeighto) {
    const barW = 7 * s;
    const barH = h - padY * 2;
    const barX = cursorX;
    const barY = y + padY;
    const heightColor = !sp.airborne
      ? '#a1a1aa'
      : sp.vSpeed > 45
        ? '#34d399'
        : sp.vSpeed < -45
          ? '#38bdf8'
          : sp.heightDelta > 20
            ? '#fbbf24'
            : '#e4e4e7';

    if (cfg.heightoShowBar) {
      const hMax = Math.max(150, cfg.heightoBarMax);
      const hFill = Math.max(0, Math.min(1, sp.heightDelta / hMax));
      roundRectPath(ctx, barX, barY, barW, barH, 3.5 * s);
      ctx.fillStyle = borderless ? 'rgba(9,9,11,0.6)' : 'rgba(39,39,42,0.92)';
      ctx.fill();
      if (hFill > 0.01) {
        const fh = barH * hFill;
        roundRectPath(ctx, barX, barY + barH - fh, barW, fh, 3.5 * s);
        ctx.fillStyle = heightColor;
        ctx.fill();
      }
      if (cfg.heightoShowPeak && sp.peakHeightDelta > 16) {
        const pk = Math.max(0, Math.min(1, sp.peakHeightDelta / hMax));
        ctx.fillStyle = '#fcd34d';
        ctx.fillRect(barX, barY + barH - barH * pk - s, barW, 2 * s);
      }
    }

    const tx = cursorX + (cfg.heightoShowBar ? barW + 8 * s : 0);
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(8.5 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText('HEIGHTO', tx, y + padY + 9 * s);

    ctx.font = `800 ${Math.round(12.5 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = heightColor;
    ctx.fillText(`${formatSigned(sp.heightDelta)}u`, tx, y + padY + 27 * s);

    if (cfg.heightoShowPeak) {
      ctx.font = `600 ${Math.round(9 * s)}px ${FONT_MONO}`;
      ctx.fillStyle = '#fcd34d';
      ctx.fillText(`PK +${Math.round(Math.max(0, sp.peakHeightDelta))}u`, tx, y + h - padY + 1 * s);
    }
  }

  ctx.restore();
}

// --- 3. Input Keys ---

function drawKeyCap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  active: boolean,
  tone: 'move' | 'mod' | 'm1' | 'm1-charge' | 'm2',
  s: number,
  borderless: boolean,
  customActive: string | null,
): void {
  let fill = borderless ? 'rgba(9,9,11,0.35)' : 'rgba(24,24,27,0.85)';
  let stroke = borderless ? 'rgba(161,161,170,0.45)' : 'rgba(63,63,70,0.9)';
  let text = borderless ? 'rgba(212,212,216,0.75)' : '#71717a';

  if (active) {
    if (customActive) {
      fill = customActive;
      stroke = customActive;
      text = '#09090b';
    } else if (tone === 'm1') {
      fill = 'rgba(244,63,94,0.42)';
      stroke = 'rgba(251,113,133,0.9)';
      text = '#ffe4e6';
    } else if (tone === 'm1-charge') {
      fill = 'rgba(245,158,11,0.45)';
      stroke = 'rgba(251,146,60,0.95)';
      text = '#fef3c7';
    } else if (tone === 'm2') {
      fill = 'rgba(6,182,212,0.42)';
      stroke = 'rgba(34,211,238,0.9)';
      text = '#cffafe';
    } else if (tone === 'mod') {
      fill = 'rgba(245,158,11,0.36)';
      stroke = 'rgba(251,191,36,0.85)';
      text = '#fef3c7';
    } else {
      fill = 'rgba(16,185,129,0.34)';
      stroke = 'rgba(52,211,153,0.85)';
      text = '#d1fae5';
    }
  }

  roundRectPath(ctx, x, y, w, h, 4 * s);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, s);
  ctx.strokeStyle = stroke;
  ctx.stroke();

  ctx.font = `800 ${Math.round(Math.min(10, h * 0.48) * 1)}px ${FONT_MONO}`;
  ctx.fillStyle = text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 0.5 * s);
}

function drawInputKeys(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottomY: number,
  scale: number,
  cfg: JumpHudConfig,
  telemetry: SampledTelemetry,
  inWater: boolean,
): void {
  const s = scale * Math.max(0.65, Math.min(1.6, cfg.keysScale || 1));
  const bgAlpha = Math.max(0, Math.min(1, cfg.keysBgOpacity));
  const borderless = bgAlpha <= 0.04;
  const customActive = cfg.keysActiveColor !== 'auto' ? cfg.keysActiveColor : null;
  const { keys, isDemoman, stickyCharge, activeStickies } = telemetry;
  const charging = isDemoman && stickyCharge > 0.015;
  const showSticky = isDemoman && cfg.keysShowStickyPanel;

  const kw = 24 * s;
  const kh = 20 * s;
  const kg = 3 * s;
  const clusterW = kw * 3 + kg * 2;
  const rows = cfg.keysShowMouse ? 4 : 3;
  const clusterH = kh * rows + kg * (rows - 1);
  const sideW = showSticky ? 82 * s : inWater ? 40 * s : 0;
  const pad = 8 * s;
  const boxW = pad * 2 + clusterW + (sideW > 0 ? 10 * s + sideW : 0);
  const boxH = pad * 2 + clusterH;
  const topY = Math.round(bottomY - boxH);

  ctx.save();
  if (!borderless) {
    roundRectPath(ctx, x, topY, boxW, boxH, 8 * s);
    ctx.fillStyle = `rgba(9,9,11,${Math.min(0.95, bgAlpha).toFixed(2)})`;
    ctx.fill();
    ctx.lineWidth = Math.max(1, s);
    ctx.strokeStyle = `rgba(63,63,70,${Math.min(0.95, bgAlpha + 0.1).toFixed(2)})`;
    ctx.stroke();
  }

  const kx = x + pad;
  const ky = topY + pad;
  drawKeyCap(ctx, kx + kw + kg, ky, kw, kh, 'W', keys.w, 'move', s, borderless, customActive);
  drawKeyCap(ctx, kx, ky + kh + kg, kw, kh, 'A', keys.a, 'move', s, borderless, customActive);
  drawKeyCap(ctx, kx + kw + kg, ky + kh + kg, kw, kh, 'S', keys.s, 'move', s, borderless, customActive);
  drawKeyCap(ctx, kx + (kw + kg) * 2, ky + kh + kg, kw, kh, 'D', keys.d, 'move', s, borderless, customActive);

  const halfW = (clusterW - kg) / 2;
  const r2y = ky + (kh + kg) * 2;
  drawKeyCap(ctx, kx, r2y, halfW, kh, 'DUCK', keys.duck, 'mod', s, borderless, customActive);
  drawKeyCap(ctx, kx + halfW + kg, r2y, halfW, kh, 'JUMP', keys.jump, 'mod', s, borderless, customActive);

  if (cfg.keysShowMouse) {
    const r3y = ky + (kh + kg) * 3;
    drawKeyCap(
      ctx,
      kx,
      r3y,
      halfW,
      kh,
      'M1',
      keys.m1 || charging,
      charging ? 'm1-charge' : 'm1',
      s,
      borderless,
      customActive,
    );
    drawKeyCap(ctx, kx + halfW + kg, r3y, halfW, kh, 'M2', keys.m2, 'm2', s, borderless, customActive);
  }

  if (showSticky) {
    const sx = kx + clusterW + 10 * s;
    if (!borderless) {
      ctx.fillStyle = 'rgba(63,63,70,0.85)';
      ctx.fillRect(sx - 5 * s, ky, Math.max(1, s), clusterH);
    }
    const pct = Math.max(0, Math.min(100, Math.round(stickyCharge * 100)));
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(8.5 * s)}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText('CHARGE', sx, ky + 2 * s);
    ctx.textAlign = 'right';
    ctx.fillStyle = charging ? '#fcd34d' : '#71717a';
    ctx.fillText(`${pct}%`, sx + sideW, ky + 2 * s);

    const barY = ky + 16 * s;
    roundRectPath(ctx, sx, barY, sideW, 6 * s, 3 * s);
    ctx.fillStyle = 'rgba(39,39,42,0.95)';
    ctx.fill();
    if (pct > 0) {
      roundRectPath(ctx, sx, barY, (sideW * pct) / 100, 6 * s, 3 * s);
      ctx.fillStyle = pct >= 75 ? '#fb923c' : '#fbbf24';
      ctx.fill();
    }

    const stickies = Math.max(0, Math.min(8, Math.round(activeStickies)));
    const stY = ky + 34 * s;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText('STICKIES', sx, stY);
    ctx.textAlign = 'right';
    ctx.fillStyle = stickies > 0 ? '#67e8f9' : '#71717a';
    ctx.fillText(`${stickies}/8`, sx + sideW, stY);

    const pipGap = 2.5 * s;
    const pipW = (sideW - pipGap * 7) / 8;
    const pipY = stY + 13 * s;
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i < stickies ? (keys.m2 ? '#67e8f9' : '#fbbf24') : 'rgba(39,39,42,0.95)';
      ctx.fillRect(sx + i * (pipW + pipGap), pipY, pipW, 8 * s);
    }
  } else if (inWater) {
    const sx = kx + clusterW + 8 * s;
    roundRectPath(ctx, sx, topY + boxH - pad - 18 * s, 34 * s, 18 * s, 4 * s);
    ctx.fillStyle = 'rgba(14,165,233,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56,189,248,0.6)';
    ctx.stroke();
    ctx.font = `700 ${Math.round(9 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WTR', sx + 17 * s, topY + boxH - pad - 9 * s);
  }
  ctx.restore();
}

// --- 4. Shot Cadence Pill ---

function drawShotCadencePill(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  topY: number,
  scale: number,
  event: ShotCadenceEvent,
  colorHex: string,
): void {
  const s = scale;
  ctx.save();
  const h = 28 * s;
  const padX = 12 * s;
  const parts: Array<{ text: string; color: string; bold?: boolean; badge?: ShotTechniqueTag }> = [
    { text: `Shot #${event.index}`, color: '#f4f4f5', bold: true },
    { text: event.tag, color: '#f4f4f5', badge: event.tag },
  ];
  if (event.syncSpreadMs !== null) {
    parts.push({
      text: `Sync Δ${event.syncSpreadTicks}t (${event.syncSpreadMs}ms)`,
      color: '#f0abfc',
      bold: true,
    });
  }
  if (event.deltaPrevTicks !== null) {
    parts.push({ text: `Prev Δ${event.deltaPrevTicks}t (${event.deltaPrevMs}ms)`, color: '#d4d4d8' });
  }
  if (event.flightMs !== null) {
    parts.push({ text: `Flight ${event.flightMs}ms`, color: '#a1a1aa' });
  }
  parts.push({
    text: `${event.speedGain >= 0 ? `+${event.speedGain}` : event.speedGain} u/s`,
    color: event.speedGain >= 100 ? '#34d399' : event.speedGain < -40 ? '#fb7185' : '#d4d4d8',
    bold: true,
  });
  parts.push({ text: `Pitch ${event.eyePitch}°`, color: '#71717a' });

  ctx.font = `700 ${Math.round(11 * s)}px ${FONT_MONO}`;
  const dotW = 8 * s;
  const gap = 8 * s;
  let totalW = padX * 2 + dotW + gap;
  const widths: number[] = [];
  for (const p of parts) {
    const tw = ctx.measureText(p.text).width + (p.badge ? 12 * s : 0);
    widths.push(tw);
    totalW += tw + gap;
  }
  totalW -= gap;

  const x = Math.round(centerX - totalW / 2);
  roundRectPath(ctx, x, topY, totalW, h, 8 * s);
  ctx.fillStyle = 'rgba(9,9,11,0.88)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, s);
  ctx.strokeStyle = 'rgba(63,63,70,0.9)';
  ctx.stroke();

  let cx = x + padX;
  const cy = topY + h / 2;
  ctx.beginPath();
  ctx.arc(cx + 4 * s, cy, 4 * s, 0, Math.PI * 2);
  ctx.fillStyle = colorHex;
  ctx.fill();
  cx += dotW + gap;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const pw = widths[i];
    if (p.badge) {
      const tc = tagColors(p.badge);
      roundRectPath(ctx, cx, cy - 8.5 * s, pw, 17 * s, 4 * s);
      ctx.fillStyle = tc.bg;
      ctx.fill();
      ctx.strokeStyle = tc.border;
      ctx.stroke();
      ctx.font = `800 ${Math.round(9.5 * s)}px ${FONT_MONO}`;
      ctx.fillStyle = tc.fg;
      ctx.textAlign = 'center';
      ctx.fillText(p.text, cx + pw / 2, cy + 0.5 * s);
      ctx.textAlign = 'left';
    } else {
      ctx.font = `${p.bold ? 700 : 600} ${Math.round(11 * s)}px ${FONT_MONO}`;
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, cx, cy + 0.5 * s);
    }
    cx += pw + gap;
  }
  ctx.restore();
}

// --- 5. Dual POV Pane Readouts ---

function drawDualPaneReadouts(
  ctx: CanvasRenderingContext2D,
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
  slotLabel: 'A' | 'B',
  meta: RunMetadata | null,
  state: SampledPlayerState | undefined,
  runTimeSec: number,
  accentHex: string,
  isRef: boolean,
  scale: number,
): void {
  if (!meta || !state) return;
  const s = scale;
  const margin = Math.round(14 * s);

  ctx.save();
  // Top-left player card
  const cardH = 44 * s;
  ctx.font = `700 ${Math.round(13 * s)}px ${FONT_SANS}`;
  const nameW = Math.min(220 * s, ctx.measureText(meta.playerName).width);
  const cardW = Math.min(rectW * 0.62, Math.max(185 * s, 68 * s + nameW + (isRef ? 48 * s : 0)));
  roundRectPath(ctx, rectX + margin, rectY + margin, cardW, cardH, 7 * s);
  ctx.fillStyle = 'rgba(9,9,11,0.78)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, s);
  ctx.strokeStyle = `${accentHex}99`;
  ctx.stroke();

  // Slot letter pill
  roundRectPath(ctx, rectX + margin + 8 * s, rectY + margin + 8 * s, 18 * s, 18 * s, 4 * s);
  ctx.fillStyle = accentHex;
  ctx.fill();
  ctx.font = `900 ${Math.round(11 * s)}px ${FONT_SANS}`;
  ctx.fillStyle = '#09090b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(slotLabel, rectX + margin + 17 * s, rectY + margin + 17.5 * s);

  // Player name
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(13 * s)}px ${FONT_SANS}`;
  ctx.fillStyle = '#f4f4f5';
  const truncName = truncateText(ctx, meta.playerName, cardW - (isRef ? 92 * s : 44 * s));
  ctx.fillText(truncName, rectX + margin + 33 * s, rectY + margin + 17 * s);

  if (isRef) {
    const rx = rectX + margin + cardW - 44 * s;
    roundRectPath(ctx, rx, rectY + margin + 9 * s, 36 * s, 15 * s, 4 * s);
    ctx.fillStyle = 'rgba(245,158,11,0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245,158,11,0.6)';
    ctx.stroke();
    ctx.font = `800 ${Math.round(9 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = '#fcd34d';
    ctx.textAlign = 'center';
    ctx.fillText('REF', rx + 18 * s, rectY + margin + 17 * s);
  }

  ctx.textAlign = 'left';
  ctx.font = `500 ${Math.round(10.5 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#a1a1aa';
  const subInfo = `${meta.playerClass.toUpperCase()} · ${meta.mapName}${meta.recordId ? ` #${meta.recordId}` : ''} · ${formatRunTimeLocal(meta.durationSeconds)}`;
  ctx.fillText(truncateText(ctx, subInfo, cardW - 18 * s), rectX + margin + 9 * s, rectY + margin + 34 * s);

  // Top-right run clock card
  const clkW = 104 * s;
  const clkH = 42 * s;
  const clkX = rectX + rectW - margin - clkW;
  roundRectPath(ctx, clkX, rectY + margin, clkW, clkH, 7 * s);
  ctx.fillStyle = 'rgba(9,9,11,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(63,63,70,0.85)';
  ctx.stroke();
  ctx.textAlign = 'right';
  ctx.font = `800 ${Math.round(16 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = accentHex;
  ctx.fillText(formatRunTimeLocal(runTimeSec), clkX + clkW - 10 * s, rectY + margin + 16 * s);
  ctx.font = `500 ${Math.round(10 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.fillText(`tick ${Math.round(state.demoTick)}`, clkX + clkW - 10 * s, rectY + margin + 31 * s);

  // Bottom-right HP / AMMO pill
  const hpW = 128 * s;
  const hpH = 30 * s;
  const hpX = rectX + rectW - margin - hpW;
  const hpY = rectY + rectH - margin - hpH;
  roundRectPath(ctx, hpX, hpY, hpW, hpH, 6 * s);
  ctx.fillStyle = 'rgba(9,9,11,0.8)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(63,63,70,0.85)';
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(10 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#71717a';
  ctx.fillText('HP', hpX + 10 * s, hpY + hpH / 2 + 0.5 * s);
  ctx.font = `800 ${Math.round(13 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#34d399';
  ctx.fillText(`${state.health}`, hpX + 28 * s, hpY + hpH / 2 + 0.5 * s);

  ctx.fillStyle = 'rgba(63,63,70,0.8)';
  ctx.fillRect(hpX + 60 * s, hpY + 7 * s, Math.max(1, s), hpH - 14 * s);

  ctx.font = `600 ${Math.round(10 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#71717a';
  ctx.fillText('AMMO', hpX + 69 * s, hpY + hpH / 2 + 0.5 * s);
  ctx.font = `800 ${Math.round(13 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#f4f4f5';
  ctx.fillText(`${state.ammoClip}`, hpX + 105 * s, hpY + hpH / 2 + 0.5 * s);

  ctx.restore();
}

// --- 6. 3D Projected Runner Nametags ---

function drawProjectedNametags(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
  badges: ProjectedGhostBadge[],
  nametagScale: number,
  compact: boolean,
): void {
  if (!badges.length) return;
  const s = scale * Math.max(0.6, Math.min(2.0, nametagScale || 1));

  ctx.save();
  for (let i = 0; i < badges.length; i++) {
    const b = badges[i];
    if (b.x < -80 * s || b.x > width + 80 * s || b.y < 0 || b.y > height + 40 * s) {
      continue;
    }

    const gapStr =
      b.timeGapSec !== null
        ? b.timeGapSec >= 0
          ? `+${b.timeGapSec.toFixed(2)}s`
          : `${b.timeGapSec.toFixed(2)}s`
        : '';
    const spdStr = compact ? '' : `${Math.round(b.horizontalSpeed)} u/s`;
    const distStr = compact ? '' : `· ${Math.round(b.distanceUnits)}u`;

    const padX = 7 * s;
    const h = 21 * s;
    const dotSize = 7 * s;
    const gap = 5 * s;

    ctx.font = `700 ${Math.round(10.5 * s)}px ${FONT_SANS}`;
    const nameW = ctx.measureText(b.playerName).width;
    ctx.font = `700 ${Math.round(10 * s)}px ${FONT_MONO}`;
    const gapW = gapStr ? ctx.measureText(gapStr).width + gap : 0;
    const spdW = spdStr ? ctx.measureText(spdStr).width + gap : 0;
    const distW = distStr ? ctx.measureText(distStr).width + gap : 0;

    const pillW = padX * 2 + dotSize + gap + nameW + gapW + spdW + distW;
    const minX = 6 * s;
    const maxX = Math.max(minX, width - pillW - 6 * s);
    const minY = 6 * s;
    const maxY = Math.max(minY, height - h - 6 * s);
    const px = Math.min(maxX, Math.max(minX, b.x - pillW / 2));
    const py = Math.min(maxY, Math.max(minY, b.y - h));

    roundRectPath(ctx, px, py, pillW, h, 5 * s);
    ctx.fillStyle = 'rgba(9,9,11,0.88)';
    ctx.fill();
    ctx.lineWidth = Math.max(1, s);
    ctx.strokeStyle = `${b.colorHex}aa`;
    ctx.stroke();

    let cx = px + padX;
    const cy = py + h / 2;
    ctx.beginPath();
    ctx.arc(cx + dotSize / 2, cy, dotSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = b.colorHex;
    ctx.fill();
    cx += dotSize + gap;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(10.5 * s)}px ${FONT_SANS}`;
    ctx.fillStyle = '#f4f4f5';
    ctx.fillText(b.playerName, cx, cy + 0.5 * s);
    cx += nameW + gap;

    ctx.font = `700 ${Math.round(10 * s)}px ${FONT_MONO}`;
    if (gapStr) {
      ctx.fillStyle = (b.timeGapSec ?? 0) > 0 ? '#fb7185' : '#34d399';
      ctx.fillText(gapStr, cx, cy + 0.5 * s);
      cx += gapW;
    }
    if (spdStr) {
      ctx.fillStyle = '#d4d4d8';
      ctx.fillText(spdStr, cx, cy + 0.5 * s);
      cx += spdW;
    }
    if (distStr) {
      ctx.fillStyle = '#71717a';
      ctx.fillText(distStr, cx, cy + 0.5 * s);
    }
  }
  ctx.restore();
}

// --- 7. F1-style Live Race Standings Tower ---

function drawStandingsTower(
  ctx: CanvasRenderingContext2D,
  width: number,
  topY: number,
  scale: number,
  data: BurnInFrameData,
): void {
  const rows = computeRaceStandings({
    slotMetas: data.slotMetas,
    slotColors: data.slotColors,
    states: data.states,
    liveTimeGaps: data.liveTimeGaps,
    relativeTick: data.relativeTick,
    offsets: data.offsets,
    tickRate: data.tickRate,
    refSlot: data.refSlot,
    focusSlot: data.focusSlot,
  });
  if (rows.length === 0) return;

  const s = scale;
  const maxVisible = Math.min(12, rows.length);
  const w = 258 * s;
  const headerH = 24 * s;
  const rowH = 23 * s;
  const pad = 4 * s;
  const h = headerH + maxVisible * rowH + pad;
  const x = width - Math.round(16 * s) - w;
  const y = Math.round(topY);

  ctx.save();
  roundRectPath(ctx, x, y, w, h, 8 * s);
  ctx.fillStyle = 'rgba(9,9,11,0.88)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, s);
  ctx.strokeStyle = 'rgba(63,63,70,0.9)';
  ctx.stroke();

  // Header accent strip
  roundRectPath(ctx, x, y, w, headerH, 8 * s);
  ctx.fillStyle = 'rgba(24,24,27,0.95)';
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(x, y + 6 * s, 3 * s, headerH - 12 * s);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `900 ${Math.round(9.5 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('LIVE STANDINGS', x + 11 * s, y + headerH / 2 + 0.5 * s);
  ctx.textAlign = 'right';
  ctx.font = `600 ${Math.round(9 * s)}px ${FONT_MONO}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.fillText(`${rows.length} RUNNERS`, x + w - 10 * s, y + headerH / 2 + 0.5 * s);

  for (let i = 0; i < maxVisible; i++) {
    const r = rows[i];
    const ry = y + headerH + i * rowH;

    if (r.isFocused) {
      ctx.fillStyle = 'rgba(245,158,11,0.14)';
      ctx.fillRect(x + 2 * s, ry + 1 * s, w - 4 * s, rowH - 2 * s);
    }

    // Subtle progress underline
    const barW = (w - 8 * s) * (r.progressPct / 100);
    ctx.fillStyle = `${r.colorHex}44`;
    ctx.fillRect(x + 4 * s, ry + rowH - 2.5 * s, barW, 2 * s);

    // Rank pill
    const rankColor =
      r.rank === 1 ? '#fbbf24' : r.rank === 2 ? '#e4e4e7' : r.rank === 3 ? '#fb923c' : '#a1a1aa';
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(10.5 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = rankColor;
    ctx.fillText(`${r.rank}`, x + 15 * s, ry + rowH / 2);

    // Runner color bar
    ctx.fillStyle = r.colorHex;
    ctx.fillRect(x + 26 * s, ry + 5 * s, 3 * s, rowH - 10 * s);

    // Player name
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(10.5 * s)}px ${FONT_SANS}`;
    ctx.fillStyle = '#f4f4f5';
    const nameLabel = truncateText(ctx, r.playerName, 102 * s);
    ctx.fillText(nameLabel, x + 34 * s, ry + rowH / 2);

    // Split delta / status
    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.round(9.5 * s)}px ${FONT_MONO}`;
    let deltaText: string;
    let deltaColor: string;
    if (r.rank === 1) {
      deltaText = r.finished ? 'FIN' : 'LEAD';
      deltaColor = '#fbbf24';
    } else if (r.splitDeltaSec !== null) {
      deltaText = formatStandingsDelta(r.splitDeltaSec);
      deltaColor = r.splitDeltaSec <= 0 ? '#34d399' : '#fb7185';
    } else {
      deltaText = r.finished ? 'FIN' : `${Math.round(r.progressPct)}%`;
      deltaColor = r.finished ? '#34d399' : '#a1a1aa';
    }
    ctx.fillStyle = deltaColor;
    ctx.fillText(deltaText, x + w - 58 * s, ry + rowH / 2);

    // Speed
    ctx.font = `600 ${Math.round(9.5 * s)}px ${FONT_MONO}`;
    ctx.fillStyle = '#d4d4d8';
    ctx.fillText(`${r.horizontalSpeed}`, x + w - 9 * s, ry + rowH / 2);
  }
  ctx.restore();
}

// --- Master Compositor Entry Point ---

/**
 * Composites selected HUD overlays onto a 2D canvas frame for Studio Render,
 * Quick Live Record, and 4K PNG Thumbnail capture.
 */
export function drawExportHudBurnIn(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: BurnInFrameData,
  opts: ExportBurnInOptions,
): void {
  if (!hasAnyBurnIn(opts) || width < 160 || height < 120) return;

  const scale = Math.max(0.6, Math.min(2.6, height / 1080));
  const margin = Math.round(16 * scale);
  const hudCfg = data.jumpHud ?? DEFAULT_JUMP_HUD_CONFIG;
  const metaA = data.slotMetas[0] ?? null;
  const metaB = data.slotMetas[1] ?? null;
  const colorA = data.slotColors[0] ?? SLOT_CSS_HEX[0];
  const colorB = data.slotColors[1] ?? SLOT_CSS_HEX[1];

  // 1. 3D projected runner nametags (drawn below HUD chrome)
  if (opts.nametags && data.badges.length > 0) {
    drawProjectedNametags(
      ctx,
      width,
      height,
      scale,
      data.badges,
      data.nametagScale,
      data.nametagCompact,
    );
  }

  // 2. Dual POV split divider + headers + JumpHUD per pane
  if (data.viewMode === 'dual-pov') {
    const showSingleA = data.layout === 'single-a' || (metaA && !metaB && data.layout !== 'single-b');
    const showSingleB = data.layout === 'single-b' || (!metaA && metaB);

    const drawPane = (
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      slotIdx: 0 | 1,
      otherIdx: 0 | 1,
      paneScale: number,
    ) => {
      const meta = data.slotMetas[slotIdx] ?? null;
      const st = data.states[slotIdx];
      const otherSt = data.states[otherIdx];
      const tel = data.telemetry[slotIdx];
      const accent = slotIdx === 0 ? colorA : colorB;
      const runSec = (data.relativeTick + (data.offsets[slotIdx] ?? 0)) / (data.tickRate || 66.666667);

      if (opts.dualPovReadouts) {
        drawDualPaneReadouts(
          ctx,
          rx,
          ry,
          rw,
          rh,
          slotIdx === 0 ? 'A' : 'B',
          meta,
          st,
          runSec,
          accent,
          data.refSlot === slotIdx,
          paneScale,
        );
      }

      if (opts.jumpHud) {
        drawCrosshair(ctx, rx + rw / 2, ry + rh / 2, paneScale, hudCfg);
        if (data.showSpeedoHeighto && tel?.valid) {
          const hDelta =
            otherSt?.valid && st?.valid
              ? Math.round(st.horizontalSpeed - otherSt.horizontalSpeed)
              : null;
          drawSpeedoHeighto(
            ctx,
            rx + rw / 2,
            ry + rh - Math.round(14 * paneScale),
            'bottom',
            paneScale,
            hudCfg,
            tel,
            hDelta,
          );
        }
        if (data.showInputKeys && tel?.valid) {
          const inWater = st ? (st.flags & FLAG_IN_WATER) !== 0 : false;
          drawInputKeys(
            ctx,
            rx + Math.round(14 * paneScale),
            ry + rh - Math.round(14 * paneScale),
            paneScale,
            hudCfg,
            tel,
            inWater,
          );
        }
        if (
          data.showShotCadenceHud &&
          data.recentShotEvent &&
          data.recentShotSlot === slotIdx
        ) {
          drawShotCadencePill(
            ctx,
            rx + rw / 2,
            ry + rh - Math.round(112 * paneScale),
            paneScale,
            data.recentShotEvent,
            accent,
          );
        }
      }
    };

    if (showSingleA) {
      drawPane(0, 0, width, height, 0, 1, scale);
    } else if (showSingleB) {
      drawPane(0, 0, width, height, 1, 0, scale);
    } else if (data.layout === 'stacked') {
      if (opts.dualPovReadouts || opts.jumpHud) {
        ctx.fillStyle = '#27272a';
        ctx.fillRect(0, Math.round(height / 2 - scale), width, Math.max(2, Math.round(2 * scale)));
      }
      drawPane(0, 0, width, height / 2, 0, 1, scale * 0.78);
      drawPane(0, height / 2, width, height / 2, 1, 0, scale * 0.78);
    } else {
      if (opts.dualPovReadouts || opts.jumpHud) {
        ctx.fillStyle = '#27272a';
        ctx.fillRect(Math.round(width / 2 - scale), 0, Math.max(2, Math.round(2 * scale)), height);
      }
      drawPane(0, 0, width / 2, height, 0, 1, scale * 0.85);
      drawPane(width / 2, 0, width / 2, height, 1, 0, scale * 0.85);
    }
  } else {
    // Shared Race or POV+Ghost
    let activeIdx = data.viewMode === 'pov-ghost' ? data.povSlot : data.focusSlot;
    if (!data.slotMetas[activeIdx]) {
      const found = data.slotMetas.findIndex((m) => m !== null);
      activeIdx = found >= 0 ? found : 0;
    }
    const activeTel = data.telemetry[activeIdx];
    const activeState = data.states[activeIdx];
    const activeColor = data.slotColors[activeIdx] ?? SLOT_CSS_HEX[activeIdx % SLOT_CSS_HEX.length];

    if (opts.jumpHud) {
      if (data.viewMode === 'pov-ghost') {
        drawCrosshair(ctx, width / 2, height / 2, scale, hudCfg);
      }

      if (data.showSpeedoHeighto && activeTel?.valid) {
        const useBelowCrosshair =
          data.viewMode === 'pov-ghost' &&
          (hudCfg.speedoPosition === 'default' ||
            hudCfg.speedoPosition === 'below-crosshair' ||
            hudCfg.speedoPosition === 'above-crosshair');
        if (useBelowCrosshair) {
          const isAbove = hudCfg.speedoPosition === 'above-crosshair';
          drawSpeedoHeighto(
            ctx,
            width / 2,
            isAbove ? height / 2 - 28 * scale : height / 2 + 28 * scale,
            isAbove ? 'bottom' : 'top',
            scale,
            hudCfg,
            activeTel,
          );
        } else {
          drawSpeedoHeighto(
            ctx,
            width / 2,
            height - margin - 4 * scale,
            'bottom',
            scale,
            hudCfg,
            activeTel,
          );
        }
      }

      if (data.showInputKeys && activeTel?.valid) {
        const inWater = activeState ? (activeState.flags & FLAG_IN_WATER) !== 0 : false;
        drawInputKeys(
          ctx,
          margin,
          height - margin,
          scale,
          hudCfg,
          activeTel,
          inWater,
        );
      }

      if (data.showShotCadenceHud && data.recentShotEvent) {
        const shotColor =
          data.slotColors[data.recentShotSlot] ??
          SLOT_CSS_HEX[data.recentShotSlot % SLOT_CSS_HEX.length];
        drawShotCadencePill(
          ctx,
          width / 2,
          height - Math.round(118 * scale),
          scale,
          data.recentShotEvent,
          shotColor,
        );
      }
    }

    // Optional Dual POV-style focus pill in POV+Ghost / Shared Race when dualPovReadouts checked
    if (opts.dualPovReadouts && activeState && data.slotMetas[activeIdx]) {
      const meta = data.slotMetas[activeIdx]!;
      const runSec =
        (data.relativeTick + (data.offsets[activeIdx] ?? 0)) / (data.tickRate || 66.666667);
      const onGround = (activeState.flags & FLAG_ON_GROUND) !== 0;
      const pillH = 28 * scale;
      const pillY = margin;
      ctx.save();
      ctx.font = `700 ${Math.round(12 * scale)}px ${FONT_SANS}`;
      const label = `${meta.playerName}  ·  ${formatRunTimeLocal(runSec)}  ·  HP ${activeState.health}  ·  AMMO ${activeState.ammoClip}  ·  ${onGround ? 'GND' : 'AIR'}`;
      const pw = ctx.measureText(label).width + 32 * scale;
      roundRectPath(ctx, margin, pillY, pw, pillH, 6 * scale);
      ctx.fillStyle = 'rgba(9,9,11,0.82)';
      ctx.fill();
      ctx.strokeStyle = `${activeColor}99`;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(margin + 12 * scale, pillY + pillH / 2, 4 * scale, 0, Math.PI * 2);
      ctx.fillStyle = activeColor;
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f4f4f5';
      ctx.fillText(label, margin + 22 * scale, pillY + pillH / 2 + 0.5 * scale);
      ctx.restore();
    }
  }

  // 3. Live Race Standings Tower (offset cleanly below Dual POV clock when both are active)
  if (opts.standingsTower) {
    const towerTop = data.viewMode === 'dual-pov' && opts.dualPovReadouts ? Math.round(70 * scale) : margin;
    drawStandingsTower(ctx, width, towerTop, scale, data);
  }

  // 4. Watermark badge (bottom-right)
  if (opts.watermark) {
    drawSyncViewWatermark(ctx, width, height);
  }
}
