import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { DronePreset, DroneVersion } from '../engine/DroneCamera';
import { AudioSettings } from './AudioSettings';
import { DroneV3Settings } from './DroneV3Settings';
import { JumpHudSettingsSection } from './JumpHudSettingsSection';
import type { JumpHudConfig } from '../engine/JumpHudConfig';
import { MAX_RUN_SLOTS } from '../engine/MasterClock';
import { RunMetadata } from '../engine/RunTrack';
import {
  AspectPreset,
  DualLayout,
  SlotModelOverride,
  ViewerSettings,
} from '../modes/DualPovRenderer';
import {
  GhostChamsMode,
  GhostModelStyle,
  SLOT_CSS_HEX,
  Tf2TeamSkin,
} from '../render/GhostPlayer';
import { StickyOutlineMode } from '../render/ProjectileRenderer';
import { RocketSmokeColorMode } from '../render/RocketSmokeRenderer';
import { finishes, sheens, weaponEffects } from '../render/WeaponSurface';
import { ExplosionMarkStyle } from '../render/ShotMarksRenderer';
import { TrailColorMode, TrailWindowMode } from '../render/TrajectoryRibbon';
import { ViewmodelStyle } from '../render/ViewmodelOverlay';
import { CacheStats, clearCache, fetchConfig, patchConfig } from './api';

interface SettingsModalProps {
  onServerConfigSaved: () => void;
  previewAudio: () => Promise<string>;
  open: boolean;
  onClose: () => void;
  dockLeft?: boolean;
  onToggleDock?: () => void;
  viewerSettings: ViewerSettings;
  onChangeViewerSettings: (partial: Partial<ViewerSettings>) => void;
  onResetDefaults?: () => void;
  hudDragMode?: boolean;
  onToggleHudDragMode?: (enabled: boolean) => void;
  slotMetas?: (RunMetadata | null)[];
  refSlot?: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  previewAudio,
  onServerConfigSaved,
  onClose,
  dockLeft: dockLeftProp,
  onToggleDock,
  viewerSettings,
  onChangeViewerSettings,
  onResetDefaults,
  hudDragMode = false,
  onToggleHudDragMode,
  slotMetas = [],
  refSlot = 0,
}) => {
  const [internalDockLeft, setInternalDockLeft] = useState(false);
  const dockLeft = dockLeftProp ?? internalDockLeft;
  const toggleDock = onToggleDock ?? (() => setInternalDockLeft((p) => !p));
  const [steamPath, setSteamPath] = useState('');
  const [mirrorsText, setMirrorsText] = useState('');
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showAllSlots, setShowAllSlots] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetchConfig()
      .then((res) => {
        setSteamPath(res.config.steamTf2Path ?? '');
        setMirrorsText(res.config.fastdlMirrors.join('\n'));
        setCacheStats(res.cacheStats);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveServerConfig = async () => {
    const mirrors = mirrorsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await patchConfig({
      steamTf2Path: steamPath.trim() ? steamPath.trim() : null,
      fastdlMirrors: mirrors,
    });
    setCacheStats(res.cacheStats);
    onServerConfigSaved();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleClearCache = async (scope: 'all' | 'runs' | 'maps' | 'demos') => {
    const stats = await clearCache(scope);
    setCacheStats(stats);
  };

  return (
    <div
      data-hud-panel="settings-drawer"
      className="pointer-events-auto flex h-full w-[min(376px,85vw)] flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/96 shadow-2xl backdrop-blur-md"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
        <h2 className="text-sm font-semibold text-zinc-100">Viewer &amp; Server Settings</h2>
        <div className="ml-auto flex items-center gap-2.5">
          {onResetDefaults && (
            <button
              type="button"
              title="Reset all visual, lighting, trail, and drone settings to clean defaults"
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-amber-500/50 hover:text-amber-200"
              onClick={onResetDefaults}
            >
              Reset Defaults
            </button>
          )}
          <button
            type="button"
            className="text-xs text-cyan-300 hover:text-cyan-200"
            onClick={toggleDock}
          >
            Dock {dockLeft ? 'right' : 'left'}
          </button>
        </div>
        <button
          type="button"
          aria-label="Close settings"
          onClick={onClose}
          className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {/* 3D Camera & Display */}
          <div className="space-y-3">
            <div className="font-semibold uppercase tracking-wider text-zinc-400">
              Viewport & Camera
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-zinc-400">Dual Layout</label>
                <select
                  value={viewerSettings.layout}
                  onChange={(e) =>
                    onChangeViewerSettings({ layout: e.target.value as DualLayout })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="side-by-side">Side-by-Side (Left / Right)</option>
                  <option value="stacked">Stacked (Top / Bottom)</option>
                  <option value="single-a">Single POV — Run A</option>
                  <option value="single-b">Single POV — Run B</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">Pane Aspect Ratio</label>
                <select
                  value={viewerSettings.aspect}
                  onChange={(e) =>
                    onChangeViewerSettings({ aspect: e.target.value as AspectPreset })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="fill">Fill Pane</option>
                  <option value="16:9">16:9 Letterbox</option>
                  <option value="21:9">21:9 Ultrawide</option>
                </select>
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>TF2 Field of View (fov_desired)</span>
                <span className="font-mono font-semibold text-amber-400">
                  {viewerSettings.fovDesired}°
                </span>
              </div>
              <input
                type="range"
                min={70}
                max={120}
                step={1}
                value={viewerSettings.fovDesired}
                onChange={(e) =>
                  onChangeViewerSettings({ fovDesired: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>

            {/* Player Models, Chams, Glow & Scale */}
            <div className="space-y-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold uppercase tracking-wider text-zinc-300">
                  Player Models &amp; Visual Presets
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeViewerSettings({
                        ghostModelStyle: 'tf2',
                        ghostChamsMode: 'standard',
                        ghostOpacity: 1.0,
                        ghostScale: 1.0,
                        trailWidth: 1.0,
                        trailOpacity: 0.85,
                        trailXRay: false,
                        tracerWidth: 1.0,
                        tracerOpacity: 0.75,
                        explosionMarkScale: 1.0,
                        tracersXRay: false,
                        projectileScale: 1.0,
                        distanceThicknessBoost: true,
                      })
                    }
                    className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Cinematic TF2
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeViewerSettings({
                        ghostChamsMode: 'normal',
                        refStandardModel: true,
                        ghostTintStrength: 0.28,
                        ghostRimGlow: 0.72,
                        ghostOpacity: 0.78,
                        ghostScale: 1.0,
                        trailWidth: 0.6,
                        trailOpacity: 0.8,
                        trailXRay: false,
                        tracerWidth: 0.6,
                        tracerOpacity: 0.7,
                        explosionMarkScale: 0.8,
                        tracersXRay: false,
                        projectileScale: 1.0,
                        distanceThicknessBoost: true,
                      })
                    }
                    className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    Ghost Tint
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeViewerSettings({
                        ghostChamsMode: 'flat-glow',
                        ghostTintStrength: 0.85,
                        ghostRimGlow: 1.25,
                        ghostOpacity: 1.0,
                        ghostScale: 1.25,
                        trailWidth: 2.8,
                        trailOpacity: 0.95,
                        trailXRay: false,
                        tracerWidth: 2.6,
                        tracerOpacity: 0.9,
                        explosionMarkScale: 2.0,
                        tracersXRay: false,
                        projectileScale: 1.6,
                        distanceThicknessBoost: true,
                      })
                    }
                    className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                  >
                    Far Overview
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeViewerSettings({
                        ghostChamsMode: 'xray-glow',
                        ghostTintStrength: 0.65,
                        ghostRimGlow: 1.15,
                        ghostOpacity: 0.95,
                        ghostScale: 1.1,
                        trailWidth: 2.0,
                        trailOpacity: 0.9,
                        trailXRay: true,
                        tracerWidth: 2.2,
                        tracerOpacity: 0.88,
                        explosionMarkScale: 1.6,
                        tracersXRay: true,
                        projectileScale: 1.4,
                        distanceThicknessBoost: true,
                      })
                    }
                    className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/25"
                  >
                    X-Ray Chams
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-zinc-400">Shading / Chams Mode</label>
                  <select
                    value={viewerSettings.ghostChamsMode}
                    onChange={(e) =>
                      onChangeViewerSettings({
                        ghostChamsMode: e.target.value as GhostChamsMode,
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-100"
                  >
                    <option value="standard">Standard TF2 (Opaque / Cinematic)</option>
                    <option value="normal">Ghost Tint (Textured + Rim)</option>
                    <option value="xray">X-Ray Chams (Through Walls)</option>
                    <option value="flat-glow">Solid Glow Chams</option>
                    <option value="xray-glow">X-Ray + Solid Glow Chams</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-zinc-400">TF2 Team Skin</label>
                  <select
                    value={viewerSettings.tf2TeamSkin}
                    onChange={(e) =>
                      onChangeViewerSettings({
                        tf2TeamSkin: e.target.value as Tf2TeamSkin,
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-100"
                  >
                    <option value="blu">BLU (Tempus Jump)</option>
                    <option value="red">RED</option>
                    <option value="versus">BLU vs RED (Alternating)</option>
                  </select>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Ghost Opacity</span>
                    <span className="font-mono font-semibold text-sky-400">
                      {viewerSettings.ghostChamsMode === 'standard'
                        ? '100%'
                        : `${Math.round(viewerSettings.ghostOpacity * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.0}
                    step={0.05}
                    disabled={viewerSettings.ghostChamsMode === 'standard'}
                    value={viewerSettings.ghostOpacity}
                    onChange={(e) =>
                      onChangeViewerSettings({ ghostOpacity: Number(e.target.value) })
                    }
                    className="w-full disabled:opacity-40"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span title="Controls opacity of rockets, flames, smoke & stickies fired by ghost / secondary runners">
                      Ghost Rockets
                    </span>
                    <span className="font-mono font-semibold text-amber-300">
                      {viewerSettings.ghostProjectileOpacity <= 0.01
                        ? 'Hidden'
                        : `${Math.round(viewerSettings.ghostProjectileOpacity * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.0}
                    step={0.05}
                    value={viewerSettings.ghostProjectileOpacity}
                    onChange={(e) =>
                      onChangeViewerSettings({
                        ghostProjectileOpacity: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Color Tint</span>
                    <span className="font-mono text-zinc-200">
                      {Math.round(viewerSettings.ghostTintStrength * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={viewerSettings.ghostTintStrength}
                    onChange={(e) =>
                      onChangeViewerSettings({ ghostTintStrength: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Rim Glow</span>
                    <span className="font-mono text-zinc-200">
                      {Math.round(viewerSettings.ghostRimGlow * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={viewerSettings.ghostRimGlow}
                    onChange={(e) =>
                      onChangeViewerSettings({ ghostRimGlow: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Model Scale</span>
                    <span className="font-mono text-amber-300">
                      {viewerSettings.ghostScale.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={2.0}
                    step={0.05}
                    value={viewerSettings.ghostScale}
                    onChange={(e) =>
                      onChangeViewerSettings({ ghostScale: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-zinc-800/70 pt-2">
                <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.showCosmetics}
                    onChange={(e) =>
                      onChangeViewerSettings({ showCosmetics: e.target.checked })
                    }
                    className="rounded border-zinc-700 bg-zinc-900 text-amber-500"
                  />
                  Show Cosmetics (Hats &amp; Miscs)
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.showUnusuals}
                    onChange={(e) =>
                      onChangeViewerSettings({ showUnusuals: e.target.checked })
                    }
                    className="rounded border-zinc-700 bg-zinc-900 text-amber-500"
                  />
                  Show Unusual Effects
                </label>
                <span className="text-[10px] text-zinc-500">
                  Disabling boosts FPS in 50–100 player races
                </span>
              </div>
            </div>

            {/* Per-Run Player Model Overrides (e.g., Main = Standard TF2, Others = Ghosts) */}
            <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-300">
                  Per-Run Player Model Overrides
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeViewerSettings({
                        ghostChamsMode: 'normal',
                        refStandardModel: true,
                        slotModelOverrides: new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global'),
                      });
                    }}
                    className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Main (REF) = TF2, Others = Ghost
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeViewerSettings({
                        slotModelOverrides: new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global'),
                      })
                    }
                    className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700"
                  >
                    All Global
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllSlots((p) => !p)}
                    className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-200"
                  >
                    {showAllSlots ? 'Active Slots' : `All ${MAX_RUN_SLOTS}`}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.refStandardModel}
                  onChange={(e) =>
                    onChangeViewerSettings({ refStandardModel: e.target.checked })
                  }
                />
                <span>
                  Keep <strong className="text-amber-300">REF</strong> runner as Standard TF2 model (other runners render as Ghosts)
                </span>
              </label>

              <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {Array.from({ length: MAX_RUN_SLOTS }, (_, idx) => idx)
                  .filter((idx) => showAllSlots || idx < 5 || Boolean(slotMetas[idx]))
                  .map((idx) => {
                  const meta = slotMetas[idx] ?? null;
                  const hex =
                    viewerSettings.slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];
                  const val = viewerSettings.slotModelOverrides[idx] ?? 'global';
                  return (
                    <div
                      key={idx}
                      className={`flex items-center justify-between gap-2 rounded border px-2 py-1 ${
                        meta
                          ? 'border-zinc-800 bg-zinc-950/70'
                          : 'border-zinc-800/50 bg-zinc-950/30 opacity-65'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] font-black text-zinc-950"
                          style={{ backgroundColor: hex }}
                        >
                          {idx + 1}
                        </span>
                        <span className="truncate text-[11px] text-zinc-200">
                          {meta ? meta.playerName : `Slot ${idx + 1}`}
                        </span>
                        {idx === refSlot && meta && (
                          <span className="rounded bg-amber-500/20 px-1 text-[8px] font-bold text-amber-300">
                            REF
                          </span>
                        )}
                      </div>
                      <select
                        value={val}
                        onChange={(e) => {
                          const next = [...viewerSettings.slotModelOverrides];
                          while (next.length < MAX_RUN_SLOTS) next.push('global');
                          next[idx] = e.target.value as SlotModelOverride;
                          onChangeViewerSettings({ slotModelOverrides: next });
                        }}
                        className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-100"
                      >
                        <option value="global">Global</option>
                        <option value="standard">Standard TF2</option>
                        <option value="normal">Ghost Tint</option>
                        <option value="xray">X-Ray Chams</option>
                        <option value="flat-glow">Solid Glow</option>
                        <option value="xray-glow">X-Ray + Glow</option>
                        <option value="silhouette">Silhouette</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Nametags */}
            <div className="grid grid-cols-3 items-center gap-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-3 py-2">
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showNametags}
                  onChange={(e) =>
                    onChangeViewerSettings({ showNametags: e.target.checked })
                  }
                />
                3D Nametags (N)
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  disabled={!viewerSettings.showNametags}
                  checked={viewerSettings.nametagCompact}
                  onChange={(e) =>
                    onChangeViewerSettings({ nametagCompact: e.target.checked })
                  }
                />
                Compact Tags
              </label>
              <div>
                <div className="mb-0.5 flex justify-between text-[11px] text-zinc-400">
                  <span>Tag Size</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(viewerSettings.nametagScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  disabled={!viewerSettings.showNametags}
                  value={viewerSettings.nametagScale}
                  onChange={(e) =>
                    onChangeViewerSettings({ nametagScale: Number(e.target.value) })
                  }
                  className="w-full disabled:opacity-40"
                />
              </div>
            </div>

            {/* Per-Runner Custom Slot Colors + Shot Cadence HUD */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-zinc-400">Runner Colors:</span>
                {SLOT_CSS_HEX.map((defHex, idx) => {
                  if (!showAllSlots && idx >= 5 && !slotMetas[idx]) return null;
                  const cur = viewerSettings.slotColors[idx] ?? defHex;
                  return (
                    <label
                      key={idx}
                      title={`Slot ${idx + 1} Color (click to customize)`}
                      className="flex items-center gap-1 cursor-pointer"
                    >
                      <input
                        type="color"
                        value={cur}
                        onChange={(e) => {
                          const next = [...viewerSettings.slotColors];
                          while (next.length < MAX_RUN_SLOTS) {
                            next.push(SLOT_CSS_HEX[next.length % SLOT_CSS_HEX.length]);
                          }
                          next[idx] = e.target.value;
                          onChangeViewerSettings({ slotColors: next });
                        }}
                        className="h-5 w-6 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                      />
                    </label>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onChangeViewerSettings({ slotColors: [...SLOT_CSS_HEX] })}
                  className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700"
                >
                  Reset
                </button>
              </div>
              <div className="w-full border-t border-zinc-800/70 pt-2">
                <JumpHudSettingsSection
                  showSpeedoHeighto={viewerSettings.showSpeedoHeighto}
                  showInputKeys={viewerSettings.showInputKeys}
                  showShotCadenceHud={viewerSettings.showShotCadenceHud}
                  config={viewerSettings.jumpHud}
                  dragMode={hudDragMode}
                  onToggleDragMode={(enabled) => onToggleHudDragMode?.(enabled)}
                  onChangeShowSpeedoHeighto={(enabled) =>
                    onChangeViewerSettings({ showSpeedoHeighto: enabled })
                  }
                  onChangeShowInputKeys={(enabled) =>
                    onChangeViewerSettings({ showInputKeys: enabled })
                  }
                  onChangeShowShotCadenceHud={(enabled) =>
                    onChangeViewerSettings({ showShotCadenceHud: enabled })
                  }
                  onChangeConfig={(patch: Partial<JumpHudConfig>) =>
                    onChangeViewerSettings({
                      jumpHud: { ...viewerSettings.jumpHud, ...patch },
                    })
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2.5">
                <div>
                  <label className="mb-1 block text-zinc-400">Viewmodel</label>
                  <select
                    value={viewerSettings.viewmodel}
                    onChange={(e) =>
                      onChangeViewerSettings({ viewmodel: e.target.value as ViewmodelStyle })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                  >
                    <option value="right">Right-handed</option>
                    <option value="left">Left-handed</option>
                    <option value="original">Original (Centered)</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-zinc-400">Ghost Player Model</label>
                  <select
                    value={viewerSettings.ghostModelStyle}
                    onChange={(e) =>
                      onChangeViewerSettings({
                        ghostModelStyle: e.target.value as GhostModelStyle,
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                  >
                    <option value="tf2">TF2 Soldier / Demoman (Local VPK)</option>
                    <option value="silhouette">Classic Fresnel Silhouette</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.useTf2Viewmodels}
                    onChange={(e) =>
                      onChangeViewerSettings({ useTf2Viewmodels: e.target.checked })
                    }
                  />
                  Detailed TF2 POV weapons (off for low-spec models)
                </label>
                <label><input type="checkbox" checked={viewerSettings.weaponSkinsEnabled}
                  onChange={e=>onChangeViewerSettings({weaponSkinsEnabled:e.target.checked})}/> Enable weapon skins</label>
                <label>Weapon finish
                  <select value={viewerSettings.weaponFinish} disabled={!viewerSettings.weaponSkinsEnabled} className="block rounded bg-zinc-900 p-1"
                    onChange={e=>onChangeViewerSettings({ weaponFinish:e.target.value as ViewerSettings['weaponFinish'] })}>
                    {Object.entries(finishes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label>Killstreak sheen
                  <select value={viewerSettings.weaponSheen} className="block rounded bg-zinc-900 p-1"
                    onChange={e=>onChangeViewerSettings({weaponSheen:e.target.value as ViewerSettings['weaponSheen']})}>
                    {Object.entries(sheens).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label>Weapon unusual
                  <select value={viewerSettings.weaponUnusual} className="block rounded bg-zinc-900 p-1"
                    onChange={e=>onChangeViewerSettings({weaponUnusual:e.target.value as ViewerSettings['weaponUnusual']})}>
                    {Object.entries(weaponEffects).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>

              <div className="flex flex-col justify-end gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.showGhostInDual}
                    onChange={(e) =>
                      onChangeViewerSettings({ showGhostInDual: e.target.checked })
                    }
                  />
                  Show Opponent Ghost in Dual POV
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.showProjectiles}
                    onChange={(e) =>
                      onChangeViewerSettings({ showProjectiles: e.target.checked })
                    }
                  />
                  Show Rockets / Stickies / Pipes
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.showSkybox}
                    onChange={(e) =>
                      onChangeViewerSettings({ showSkybox: e.target.checked })
                    }
                  />
                  Render TF2 Skybox Cubemap
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.fullbright}
                    onChange={(e) =>
                      onChangeViewerSettings({ fullbright: e.target.checked })
                    }
                  />
                  Fullbright Lighting (mat_fullbright 1)
                </label>
              </div>
            </div>

            {/* Map Wireframe Overlays */}
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/50 p-2.5">
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showTriggers}
                  onChange={(e) =>
                    onChangeViewerSettings({ showTriggers: e.target.checked })
                  }
                />
                <span>
                  Triggers <span className="text-[10px] text-sky-400">(cyan/green)</span>
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showPlayerclips}
                  onChange={(e) =>
                    onChangeViewerSettings({ showPlayerclips: e.target.checked })
                  }
                />
                <span>
                  Playerclips <span className="text-[10px] text-pink-400">(pink)</span>
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showCheckpoints}
                  onChange={(e) =>
                    onChangeViewerSettings({ showCheckpoints: e.target.checked })
                  }
                />
                <span>
                  Checkpoints <span className="text-[10px] text-yellow-400">(gold)</span>
                </span>
              </label>
            </div>
          </div>

          {/* Lighting & Atmosphere */}
          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold uppercase tracking-wider text-zinc-400">
                Lighting &amp; Atmosphere
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onChangeViewerSettings({
                      enhancedLighting: true,
                      dynamicRocketLights: true,
                      atmosphericFog: true,
                      lightingExposure: 1.15,
                      lightingAmbientLift: 0.18,
                      fullbright: false,
                    })
                  }
                  className="rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                >
                  Cinematic
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeViewerSettings({
                      enhancedLighting: false,
                      dynamicRocketLights: false,
                      atmosphericFog: false,
                      lightingExposure: 1.0,
                      lightingAmbientLift: 0.08,
                      fullbright: false,
                    })
                  }
                  className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  Classic TF2
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeViewerSettings({
                      enhancedLighting: true,
                      dynamicRocketLights: true,
                      atmosphericFog: false,
                      lightingExposure: 1.35,
                      lightingAmbientLift: 0.34,
                      fullbright: false,
                    })
                  }
                  className="rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/25"
                >
                  Bright
                </button>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex items-start gap-2 cursor-pointer text-zinc-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={viewerSettings.enhancedLighting}
                    onChange={(e) =>
                      onChangeViewerSettings({ enhancedLighting: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium text-amber-200">Enhanced Lighting</span>
                    <span className="block text-[10px] text-zinc-400">
                      ACES filmic tone map, micro-bump relief, specular sheen &amp; sky bounce
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer text-zinc-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={viewerSettings.dynamicRocketLights}
                    onChange={(e) =>
                      onChangeViewerSettings({ dynamicRocketLights: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium text-orange-200">Dynamic Rocket Lights</span>
                    <span className="block text-[10px] text-zinc-400">
                      Flying rockets &amp; blasts cast warm real-time light onto walls &amp; players
                    </span>
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.atmosphericFog}
                    onChange={(e) =>
                      onChangeViewerSettings({ atmosphericFog: e.target.checked })
                    }
                  />
                  Atmospheric Depth Haze
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                  <input
                    type="checkbox"
                    checked={viewerSettings.fullbright}
                    onChange={(e) =>
                      onChangeViewerSettings({ fullbright: e.target.checked })
                    }
                  />
                  Fullbright (mat_fullbright 1)
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Exposure / Brightness</span>
                    <span className="font-mono font-semibold text-amber-300">
                      {viewerSettings.lightingExposure.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.8}
                    step={0.04}
                    value={viewerSettings.lightingExposure}
                    onChange={(e) =>
                      onChangeViewerSettings({ lightingExposure: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Shadow Ambient Lift</span>
                    <span className="font-mono font-semibold text-sky-300">
                      {Math.round(viewerSettings.lightingAmbientLift * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.6}
                    step={0.02}
                    disabled={viewerSettings.fullbright}
                    value={viewerSettings.lightingAmbientLift}
                    onChange={(e) =>
                      onChangeViewerSettings({ lightingAmbientLift: Number(e.target.value) })
                    }
                    className="w-full disabled:opacity-40"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* JumpHUD & TF2 Projectile FX */}
          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold uppercase tracking-wider text-zinc-400">
                TF2 Projectiles &amp; JumpHUD FX
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onChangeViewerSettings({
                      useTf2Projectiles: true,
                      showRocketSmoke: true,
                      rocketSmokeColorMode: 'tf2',
                      rocketSmokeOpacity: 0.78,
                      rocketSmokeScale: 1.0,
                      showStickyOutlines: true,
                      stickyOutlineMode: 'team',
                      stickyOutlineWidth: 1.2,
                      stickyOutlineXRay: true,
                    })
                  }
                  className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  Classic TF2
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeViewerSettings({
                      useTf2Projectiles: true,
                      showRocketSmoke: true,
                      rocketSmokeColorMode: 'rainbow',
                      rocketSmokeOpacity: 0.85,
                      rocketSmokeScale: 1.15,
                      showStickyOutlines: true,
                      stickyOutlineMode: 'rainbow',
                      stickyOutlineWidth: 1.4,
                      stickyOutlineXRay: true,
                    })
                  }
                  className="rounded border border-fuchsia-500/50 bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300 hover:bg-fuchsia-500/25"
                >
                  JumpHUD Rainbow
                </button>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex items-start gap-2 cursor-pointer text-zinc-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={viewerSettings.useTf2Projectiles}
                    onChange={(e) =>
                      onChangeViewerSettings({ useTf2Projectiles: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium text-amber-200">Real TF2 Projectile Models</span>
                    <span className="block text-[10px] text-zinc-400">
                      Authentic VPK rocket, stickybomb &amp; grenade meshes
                    </span>
                  </span>
                </label>

                <label className="block">Rocket smoke style
                  <select className="block w-full rounded bg-zinc-900 p-1" value={viewerSettings.rocketSmokeStyle}
                    onChange={e=>onChangeViewerSettings({rocketSmokeStyle:e.target.value as ViewerSettings['rocketSmokeStyle']})}>
                    <option value="plume">Dense plume</option><option value="classic">Classic smoke</option>
                  </select>
                </label>
                <label className="block">Rocket explosion style
                  <select className="block w-full rounded bg-zinc-900 p-1" value={viewerSettings.rocketBlastStyle}
                    onChange={e=>onChangeViewerSettings({rocketBlastStyle:e.target.value as ViewerSettings['rocketBlastStyle']})}>
                    <option value="burst">Fire and smoke burst</option><option value="classic">Classic sphere</option>
                  </select>
                </label>
                <label className="flex items-start gap-2 cursor-pointer text-zinc-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={viewerSettings.showRocketSmoke}
                    onChange={(e) =>
                      onChangeViewerSettings({ showRocketSmoke: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium text-sky-200">TF2 Rocket Smoke Trails</span>
                    <span className="block text-[10px] text-zinc-400">
                      Billowing exhaust plume + fiery nozzle sparks (scrub-accurate)
                    </span>
                  </span>
                </label>
              </div>

              {/* JumpHUD Rocket Smoke Customization */}
              <div className="space-y-2 rounded border border-zinc-800/70 bg-zinc-950/40 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-300">
                    Rocket Smoke Color (JumpHUD)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      disabled={!viewerSettings.showRocketSmoke}
                      value={viewerSettings.rocketSmokeColorMode}
                      onChange={(e) =>
                        onChangeViewerSettings({
                          rocketSmokeColorMode: e.target.value as RocketSmokeColorMode,
                        })
                      }
                      className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100 disabled:opacity-40"
                    >
                      <option value="tf2">TF2 Classic Smoke</option>
                      <option value="runner">Runner Slot Color</option>
                      <option value="custom">Custom Color</option>
                      <option value="rainbow">JumpHUD Rainbow</option>
                    </select>
                    {viewerSettings.rocketSmokeColorMode === 'custom' && (
                      <>
                        <input
                          type="color"
                          disabled={!viewerSettings.showRocketSmoke}
                          value={viewerSettings.rocketSmokeCustomColor}
                          onChange={(e) =>
                            onChangeViewerSettings({ rocketSmokeCustomColor: e.target.value })
                          }
                          className="h-6 w-7 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                        />
                        {['#38bdf8', '#f43f5e', '#4ade80', '#facc15', '#c084fc'].map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            title={hex}
                            onClick={() =>
                              onChangeViewerSettings({ rocketSmokeCustomColor: hex })
                            }
                            style={{ backgroundColor: hex }}
                            className="h-4 w-4 rounded-full border border-zinc-700 transition hover:scale-110"
                          />
                        ))}
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                      <span>Smoke Opacity</span>
                      <span className="font-mono text-zinc-200">
                        {Math.round(viewerSettings.rocketSmokeOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1.0}
                      step={0.05}
                      disabled={!viewerSettings.showRocketSmoke}
                      value={viewerSettings.rocketSmokeOpacity}
                      onChange={(e) =>
                        onChangeViewerSettings({ rocketSmokeOpacity: Number(e.target.value) })
                      }
                      className="w-full disabled:opacity-40"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                      <span>Smoke Plume Size</span>
                      <span className="font-mono text-sky-300">
                        {viewerSettings.rocketSmokeScale.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      disabled={!viewerSettings.showRocketSmoke}
                      value={viewerSettings.rocketSmokeScale}
                      onChange={(e) =>
                        onChangeViewerSettings({ rocketSmokeScale: Number(e.target.value) })
                      }
                      className="w-full disabled:opacity-40"
                    />
                  </div>
                </div>
              </div>

              {/* JumpHUD Demoman Stickybomb Outlines */}
              <div className="space-y-2 rounded border border-zinc-800/70 bg-zinc-950/40 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 cursor-pointer text-[11px] font-medium text-zinc-200">
                      <input
                        type="checkbox"
                        checked={viewerSettings.showStickyOutlines}
                        onChange={(e) =>
                          onChangeViewerSettings({ showStickyOutlines: e.target.checked })
                        }
                      />
                      JumpHUD Stickybomb Outlines
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        disabled={!viewerSettings.showStickyOutlines}
                        checked={viewerSettings.stickyOutlineXRay}
                        onChange={(e) =>
                          onChangeViewerSettings({ stickyOutlineXRay: e.target.checked })
                        }
                      />
                      X-Ray Through Walls
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      disabled={!viewerSettings.showStickyOutlines}
                      value={viewerSettings.stickyOutlineMode}
                      onChange={(e) =>
                        onChangeViewerSettings({
                          stickyOutlineMode: e.target.value as StickyOutlineMode,
                        })
                      }
                      className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100 disabled:opacity-40"
                    >
                      <option value="runner">Runner Color</option>
                      <option value="custom">Custom Color</option>
                      <option value="team">Team Color (BLU/RED)</option>
                      <option value="rainbow">JumpHUD Rainbow</option>
                    </select>
                    {viewerSettings.stickyOutlineMode === 'custom' && (
                      <>
                        <input
                          type="color"
                          disabled={!viewerSettings.showStickyOutlines}
                          value={viewerSettings.stickyOutlineColor}
                          onChange={(e) =>
                            onChangeViewerSettings({ stickyOutlineColor: e.target.value })
                          }
                          className="h-6 w-7 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                        />
                        {['#22d3ee', '#fde047', '#4ade80', '#f43f5e', '#e879f9'].map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            title={hex}
                            onClick={() =>
                              onChangeViewerSettings({ stickyOutlineColor: hex })
                            }
                            style={{ backgroundColor: hex }}
                            className="h-4 w-4 rounded-full border border-zinc-700 transition hover:scale-110"
                          />
                        ))}
                      </>
                    )}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>Sticky Outline Thickness</span>
                    <span className="font-mono font-semibold text-cyan-300">
                      {viewerSettings.stickyOutlineWidth.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.05}
                    disabled={!viewerSettings.showStickyOutlines}
                    value={viewerSettings.stickyOutlineWidth}
                    onChange={(e) =>
                      onChangeViewerSettings({ stickyOutlineWidth: Number(e.target.value) })
                    }
                    className="w-full disabled:opacity-40"
                  />
                </div>
              </div>
            </div>
          </div>

          <section className="space-y-3 border-t border-zinc-800 pt-4">
            <h3 className="font-semibold uppercase tracking-wider text-zinc-400">Audio mixer</h3>
            <AudioSettings settings={viewerSettings} onChange={onChangeViewerSettings} preview={previewAudio}/>
          </section>

          {/* Trails, Shot Aim Lines & Explosion Marks */}
          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <div className="font-semibold uppercase tracking-wider text-zinc-400">
              Trails, Shot Analysis & Timeline
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-zinc-400">Player trail</label>
                <select
                  value={viewerSettings.trailMode}
                  onChange={(e) =>
                    onChangeViewerSettings({ trailMode: e.target.value as TrailWindowMode })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-100"
                >
                  <option value="10s">Last 10 seconds</option>
                  <option value="full">Full run</option>
                  <option value="none">Hidden</option>
                </select>
              </div>

              <label>Shot tracers and marks
                <select className="block w-full rounded bg-zinc-900 p-1" value={viewerSettings.tracerMode}
                  onChange={e=>onChangeViewerSettings({tracerMode:e.target.value as TrailWindowMode})}>
                  <option value="10s">Last 10 seconds</option><option value="full">Full run</option><option value="none">Hidden</option>
                </select>
              </label>
              <div>
                <label className="mb-1 block text-zinc-400">Trail Color</label>
                <select
                  value={viewerSettings.trailColorMode}
                  onChange={(e) =>
                    onChangeViewerSettings({
                      trailColorMode: e.target.value as TrailColorMode,
                    })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-100"
                >
                  <option value="speed">Speed (u/s)</option>
                  <option value="time-gap">Time Gap vs REF</option>
                  <option value="solid">Player Color</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">Explosion Mark</label>
                <select
                  value={viewerSettings.explosionMarkStyle}
                  onChange={(e) =>
                    onChangeViewerSettings({
                      explosionMarkStyle: e.target.value as ExplosionMarkStyle,
                    })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-100"
                >
                  <option value="cross">3D Cross</option>
                  <option value="circle">Rings</option>
                  <option value="dot">Dot</option>
                </select>
              </div>
            </div>

            {/* Thick Ribbon, Tracer, Mark & Projectile Sliders */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Trail Width</span>
                  <span className="font-mono font-semibold text-amber-300">
                    {viewerSettings.trailWidth.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={5.0}
                  step={0.1}
                  value={viewerSettings.trailWidth}
                  onChange={(e) =>
                    onChangeViewerSettings({ trailWidth: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Trail Opacity</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(viewerSettings.trailOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1.0}
                  step={0.05}
                  value={viewerSettings.trailOpacity}
                  onChange={(e) =>
                    onChangeViewerSettings({ trailOpacity: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Tracer &amp; Aim Line Width</span>
                  <span className="font-mono font-semibold text-sky-300">
                    {viewerSettings.tracerWidth.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={5.0}
                  step={0.1}
                  value={viewerSettings.tracerWidth}
                  onChange={(e) =>
                    onChangeViewerSettings({ tracerWidth: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Tracer Opacity</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(viewerSettings.tracerOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1.0}
                  step={0.05}
                  value={viewerSettings.tracerOpacity}
                  onChange={(e) =>
                    onChangeViewerSettings({ tracerOpacity: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Explosion Mark Size</span>
                  <span className="font-mono text-zinc-200">
                    {viewerSettings.explosionMarkScale.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={4.0}
                  step={0.1}
                  value={viewerSettings.explosionMarkScale}
                  onChange={(e) =>
                    onChangeViewerSettings({ explosionMarkScale: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Rocket / Sticky Size</span>
                  <span className="font-mono text-zinc-200">
                    {viewerSettings.projectileScale.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={viewerSettings.projectileScale}
                  onChange={(e) =>
                    onChangeViewerSettings({ projectileScale: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.trailXRay}
                  onChange={(e) =>
                    onChangeViewerSettings({ trailXRay: e.target.checked })
                  }
                />
                X-Ray Trails (See Through Walls)
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.tracersXRay}
                  onChange={(e) =>
                    onChangeViewerSettings({ tracersXRay: e.target.checked })
                  }
                />
                X-Ray Tracers, Marks &amp; Rockets
              </label>
              <label className="col-span-2 flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.distanceThicknessBoost}
                  onChange={(e) =>
                    onChangeViewerSettings({ distanceThicknessBoost: e.target.checked })
                  }
                />
                Distance Visibility Boost (auto-thicken trails &amp; tracers when viewing from far away)
              </label>
            </div>

            {/* Lead-Only Rocket Tracers (Sync De-Clutter) */}
            <div className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
              <div className="flex items-start justify-between gap-3">
                <label className="flex items-start gap-2 cursor-pointer text-zinc-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={viewerSettings.tracerLeadOnly}
                    onChange={(e) =>
                      onChangeViewerSettings({ tracerLeadOnly: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-semibold text-sky-200">Lead-only rocket tracers</span>
                    <span className="mt-0.5 block text-[11px] text-zinc-400">
                      Deletes the tracer behind each rocket so you only see where it&apos;s going
                      (keeps multi-ghost sync maps clean). Turn off to show full historical trails.
                    </span>
                  </span>
                </label>
              </div>
              {viewerSettings.tracerLeadOnly && (
                <div className="pt-1">
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>Impact Mark Linger</span>
                    <span className="font-mono font-semibold text-sky-300">
                      {viewerSettings.tracerMarkLinger.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={5.0}
                    step={0.25}
                    value={viewerSettings.tracerMarkLinger}
                    onChange={(e) =>
                      onChangeViewerSettings({ tracerMarkLinger: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showAimLines}
                  onChange={(e) =>
                    onChangeViewerSettings({ showAimLines: e.target.checked })
                  }
                />
                Shot Aim Lines (eye → impact)
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showRocketTrails}
                  onChange={(e) =>
                    onChangeViewerSettings({ showRocketTrails: e.target.checked })
                  }
                />
                Rocket / Projectile Flight Trails
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showExplosionMarks}
                  onChange={(e) =>
                    onChangeViewerSettings({ showExplosionMarks: e.target.checked })
                  }
                />
                Explosion Impact Marks
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.showTimelineHeatmap}
                  onChange={(e) =>
                    onChangeViewerSettings({ showTimelineHeatmap: e.target.checked })
                  }
                />
                Gain / Loss Heatmap on Timeline
              </label>
            </div>
          </div>

          {/* Predictive Drone Camera */}
          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-zinc-400">
                Predictive Drone Camera (Shared Race)
              </span>
              <span className="text-[10px] text-emerald-400/90">
                BSP Wall-Avoidance + Future Look-Ahead
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
              <div className="col-span-2">
                <label className="mb-1 block text-zinc-400">Drone Algorithm Version</label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      [
                        'v1',
                        'Drone v1 (Classic)',
                        'Original smooth behind-runner Viterbi follow cam',
                      ],
                      [
                        'v2',
                        'Drone v2 (Spiral + Wall-Safe)',
                        'Backs out & leads vertical spirals/climbs with stricter wall & corner caution',
                      ],
                      ['v3', 'Drone v3 (Director)', 'Wall buffer, runner distance zones and adjustable shot angle'],
                    ] as [DroneVersion, string, string][]
                  ).map(([ver, title, desc]) => (
                    <button
                      key={ver}
                      type="button"
                      onClick={() => onChangeViewerSettings({ droneVersion: ver })}
                      className={`rounded border px-2.5 py-1.5 text-left transition ${
                        viewerSettings.droneVersion === ver
                          ? ver === 'v2'
                            ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-100'
                            : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">{title}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400">{desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">Drone Framing Preset</label>
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['cinematic', 'Cinematic'],
                      ['tight', 'Tight'],
                      ['wide', 'Wide'],
                    ] as [DronePreset, string][]
                  ).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChangeViewerSettings({ dronePreset: preset })}
                      className={`flex-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
                        viewerSettings.dronePreset === preset
                          ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-zinc-400">
                  <span>Follow Distance</span>
                  <span className="font-mono font-semibold text-emerald-300">
                    {viewerSettings.droneDistanceScale.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={viewerSettings.droneDistanceScale}
                  onChange={(e) =>
                    onChangeViewerSettings({ droneDistanceScale: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              {viewerSettings.droneVersion === 'v3' && (
                <DroneV3Settings key={viewerSettings.dronePreset} settings={viewerSettings} onChange={onChangeViewerSettings} />
              )}
              <label className="col-span-2 flex items-center gap-2 cursor-pointer text-zinc-300">
                <input
                  type="checkbox"
                  checked={viewerSettings.droneDynamicFov}
                  onChange={(e) =>
                    onChangeViewerSettings({ droneDynamicFov: e.target.checked })
                  }
                />
                Dynamic Speed FOV (smoothly widens up to +8° during fast jumps &amp; wallclimbs)
              </label>

              <label className="col-span-2 flex items-start gap-2 cursor-pointer text-zinc-200 border-t border-zinc-800/80 pt-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={viewerSettings.rocketPovEnabled}
                  onChange={(e) =>
                    onChangeViewerSettings({ rocketPovEnabled: e.target.checked })
                  }
                />
                <span>
                  <span className="font-medium text-fuchsia-200">
                    Cinematic Rocket POV on Syncs &amp; Prespeeds
                  </span>
                  <span className="block text-[10px] text-zinc-400">
                    Holds a mostly-static wall-safe angle following sync/prespeed rockets into the
                    impact, then smoothly glides back into Drone follow. Pick individual syncs in
                    the Drone Dock.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Local Server Asset Paths */}
          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <div className="font-semibold uppercase tracking-wider text-zinc-400">
              Steam TF2 & FastDL Mirrors
            </div>

            <div>
              <label className="mb-1 block text-zinc-400">
                Steam TF2 <code>tf/</code> Directory (auto-detected for maps & VPK textures)
              </label>
              <input
                type="text"
                value={steamPath}
                onChange={(e) => setSteamPath(e.target.value)}
                placeholder="e.g. C:\Program Files (x86)\Steam\steamapps\common\Team Fortress 2\tf"
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-zinc-400">FastDL Mirrors (one URL per line)</label>
              <textarea
                rows={3}
                value={mirrorsText}
                onChange={(e) => setMirrorsText(e.target.value)}
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              {savedNotice && <span className="text-emerald-400">Saved!</span>}
              <button
                type="button"
                onClick={handleSaveServerConfig}
                className="rounded-md bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Save Server Config
              </button>
            </div>
          </div>

          {/* Disk Cache */}
          {cacheStats && (
            <div className="space-y-2 border-t border-zinc-800 pt-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold uppercase tracking-wider text-zinc-400">
                  Disk Cache ({formatBytes(cacheStats.totalBytes)})
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {cacheStats.cachedRuns} runs · {cacheStats.cachedMaps} maps ·{' '}
                  {cacheStats.cachedDemos} raw demos
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleClearCache('demos')}
                  className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-300 hover:bg-zinc-800"
                >
                  <Trash2 className="h-3 w-3" /> Clear Raw .dem Cache
                </button>
                <button
                  type="button"
                  onClick={() => handleClearCache('maps')}
                  className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-300 hover:bg-zinc-800"
                >
                  <Trash2 className="h-3 w-3" /> Clear Map Cache
                </button>
                <button
                  type="button"
                  onClick={() => handleClearCache('all')}
                  className="flex items-center gap-1 rounded border border-rose-500/30 bg-rose-950/30 px-2.5 py-1 text-rose-300 hover:bg-rose-950/60"
                >
                  <Trash2 className="h-3 w-3" /> Clear All Cache
                </button>
              </div>
            </div>
          )}
        </div>
    </div>
  );
};
