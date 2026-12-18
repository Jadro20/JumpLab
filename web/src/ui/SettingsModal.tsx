import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { SettingsNavigator, type SettingsPage } from './SettingsNavigator';
import { DronePreset, DroneVersion } from '../engine/DroneCamera';
import { AudioSettings } from './AudioSettings';
import { DroneV3Settings } from './DroneV3Settings';
import { DroneV4Controls } from './DroneV4Controls';
import { PerformanceSettings } from './PerformanceSettings';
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
  CHAMS_ACCENT_SWATCHES,
  CHAMS_CATEGORIES,
  CHAMS_OVERLAY_PRESETS,
  CHAMS_STYLE_CATALOG,
  type CanonicalChamsMode,
  type ChamsCategory,
  type ChamsOverlayPreset,
  getChamsStyleDef,
  modeImpliesXRay,
  resolveCanonicalChamsMode,
} from '../render/ChamsStyles';
import {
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
import {
  RocketChamsSection,
  ViewmodelTuningSection,
  WeaponChamsSection,
} from './WeaponAndRocketChamsSection';
import { CacheStats, clearCache, fetchConfig, patchConfig, type UpdateInfo } from './api';

interface SettingsModalProps {
  onServerConfigSaved: () => void;
  previewAudio: () => Promise<string>;
  page: SettingsPage;
  request?: {focusSearch: boolean};
  onPage: (page: SettingsPage) => void;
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
  updateInfo?: UpdateInfo | null;
  updateBusy?: boolean;
  onCheckUpdates?: () => void;
  onOpenUpdateDetails?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  page,
  request,
  onPage,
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
  updateInfo = null,
  updateBusy = false,
  onCheckUpdates,
  onOpenUpdateDetails,
}) => {
  const [internalDockLeft, setInternalDockLeft] = useState(false);
  const dockLeft = dockLeftProp ?? internalDockLeft;
  const toggleDock = onToggleDock ?? (() => setInternalDockLeft((p) => !p));
  const [serverError, setServerError] = useState('');
  const [steamPath, setSteamPath] = useState('');
  const [mirrorsText, setMirrorsText] = useState('');
  const [checkUpdates, setCheckUpdates] = useState(true);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [serverBusy, setServerBusy] = useState(false);
  const [clearScope, setClearScope] = useState<'demos' | 'maps' | 'all' | null>(null);
  const [showAllSlots, setShowAllSlots] = useState(false);
  const [chamsFilter, setChamsFilter] = useState<'all' | ChamsCategory>('all');
  const [userPickedAccent, setUserPickedAccent] = useState(false);

  useEffect(() => { setClearScope(null); }, [page]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setServerError('');
    fetchConfig()
      .then((res) => {
        if (!current) return;
        setSteamPath(res.config.steamTf2Path ?? '');
        setMirrorsText(res.config.fastdlMirrors.join('\n'));
        setCheckUpdates(res.config.checkUpdates !== false);
        setCacheStats(res.cacheStats);
      })
      .catch(() => { if (current) setServerError('Could not read the server configuration. Reopen settings to retry.'); });
    return () => { current = false; };
  }, [open]);

  if (!open) return null;

  const handleSaveServerConfig = async () => {
    const mirrors = mirrorsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    setServerError('');
    setServerBusy(true);
    try {
      const res = await patchConfig({
        steamTf2Path: steamPath.trim() ? steamPath.trim() : null,
        fastdlMirrors: mirrors,
        checkUpdates,
      });
      setCacheStats(res.cacheStats);
      onServerConfigSaved();
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Could not save server settings.');
    } finally {
      setServerBusy(false);
    }
  };

  const handleClearCache = async () => {
    if (!clearScope) return;
    setServerBusy(true);
    setServerError('');
    try {
      setCacheStats(await clearCache(clearScope));
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Could not clear the cache.');
    } finally {
      setClearScope(null);
      setServerBusy(false);
    }
  };

  const canonicalChamsMode = resolveCanonicalChamsMode(viewerSettings.ghostChamsMode);
  const activeStyleDef = getChamsStyleDef(viewerSettings.ghostChamsMode);
  const isXRayActive = viewerSettings.ghostChamsXRay || modeImpliesXRay(viewerSettings.ghostChamsMode);
  const loadedSlotCount = slotMetas.filter(Boolean).length;
  const customOverrideCount = viewerSettings.slotModelOverrides.filter(
    (ov) => ov && ov !== 'global',
  ).length;
  const hasSecondaryOverride = viewerSettings.slotModelOverrides.some(
    (ov) => ov !== 'global' && ov !== 'silhouette' && getChamsStyleDef(ov).usesSecondaryColor,
  );
  const hasAnimatedOverride = viewerSettings.slotModelOverrides.some(
    (ov) => ov !== 'global' && ov !== 'silhouette' && getChamsStyleDef(ov).animated,
  );
  const hasPatternOverride = viewerSettings.slotModelOverrides.some(
    (ov) => ov !== 'global' && ov !== 'silhouette' && getChamsStyleDef(ov).usesPatternScale,
  );
  const visibleChamsStyles =
    chamsFilter === 'all'
      ? CHAMS_STYLE_CATALOG
      : CHAMS_STYLE_CATALOG.filter((s) => s.category === chamsFilter);

  const selectChamsStyle = (id: CanonicalChamsMode) => {
    const nextDef = getChamsStyleDef(id);
    const patch: Partial<ViewerSettings> = {
      ghostChamsMode: id,
    };
    if (id !== 'normal' && id !== 'standard') {
      // Stylized chams should immediately apply to REF too so all runners show the picked style.
      patch.refStandardModel = false;
    }
    if (id === 'standard') {
      patch.slotModelOverrides = new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global');
    }
    if (!userPickedAccent && nextDef.usesSecondaryColor) {
      patch.ghostChamsColor2 = nextDef.defaultColor2;
    }
    onChangeViewerSettings(patch);
  };

  const applyChamsPreset = (preset: ChamsOverlayPreset) => {
    setUserPickedAccent(false);
    if (chamsFilter !== 'all' && getChamsStyleDef(preset.mode).category !== chamsFilter) {
      setChamsFilter('all');
    }
    const basePatch: Partial<ViewerSettings> = {
      ghostModelStyle: 'tf2',
      ghostChamsMode: preset.mode,
      refStandardModel: preset.refStandardModel,
      slotModelOverrides: new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global'),
      ghostTintStrength: preset.tintStrength,
      ghostRimGlow: preset.rimGlow,
      ghostOpacity: preset.opacity,
      ghostScale: preset.scale,
      ghostChamsXRay: preset.xray,
      ghostChamsXRayOpacity: preset.xrayOpacity,
      ghostChamsXRayColor: preset.xrayColor,
      ghostChamsColor2: preset.secondaryColor,
      ghostChamsAnimSpeed: preset.animSpeed,
      ghostChamsPatternScale: preset.patternScale,
    };
    if (preset.id === 'cinematic-tf2') {
      Object.assign(basePatch, {
        trailWidth: 1.0,
        trailOpacity: 0.85,
        trailXRay: false,
        tracerWidth: 1.0,
        tracerOpacity: 0.75,
        explosionMarkScale: 1.0,
        tracersXRay: false,
        projectileScale: 1.0,
        distanceThicknessBoost: true,
      });
    } else if (preset.id === 'ghost-tint') {
      Object.assign(basePatch, {
        ghostTintStrength: 0.28,
        ghostRimGlow: 0.72,
        ghostOpacity: 0.78,
        trailWidth: 0.6,
        trailOpacity: 0.8,
        trailXRay: false,
        tracerWidth: 0.6,
        tracerOpacity: 0.7,
        explosionMarkScale: 0.8,
        tracersXRay: false,
        projectileScale: 1.0,
        distanceThicknessBoost: true,
      });
    } else if (preset.id === 'far-overview') {
      Object.assign(basePatch, {
        trailWidth: 2.8,
        trailOpacity: 0.95,
        trailXRay: false,
        tracerWidth: 2.6,
        tracerOpacity: 0.9,
        explosionMarkScale: 2.0,
        tracersXRay: false,
        projectileScale: 1.6,
        distanceThicknessBoost: true,
      });
    } else if (preset.id === 'xray-chams') {
      Object.assign(basePatch, {
        trailWidth: 2.0,
        trailOpacity: 0.9,
        trailXRay: true,
        tracerWidth: 2.2,
        tracerOpacity: 0.88,
        explosionMarkScale: 1.6,
        tracersXRay: true,
        projectileScale: 1.4,
        distanceThicknessBoost: true,
      });
    }
    onChangeViewerSettings(basePatch);
  };

  return (
    <SettingsNavigator page={page} onPage={onPage} request={request} dockLeft={dockLeft} onDock={toggleDock}
      onClose={onClose} onReset={onResetDefaults}>
      {serverError && (page === 'files' || page === 'cache') && <p role="alert" className="mb-3 text-rose-300">{serverError}</p>}
      {page === 'view' && <section>
        <label className="block">Replay mode
          <select value={viewerSettings.viewMode} onChange={event => onChangeViewerSettings({viewMode: event.target.value as ViewerSettings['viewMode']})}>
            <option value="dual-pov">Dual POV</option>
            <option value="pov-ghost">POV + Ghost</option>
            <option value="shared-world">Shared Race</option>
          </select>
        </label>
        <div>
          <div className="mb-1 flex justify-between text-zinc-400">
            <span>TF2 Field of View (fov_desired)</span>
            <span className="font-mono font-semibold text-amber-400">
              {viewerSettings.fovDesired}°
            </span>
          </div>
          <input
            type="range"
            aria-label="Field of view"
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
        <h4>Dual POV</h4>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-zinc-400">Dual Layout</label>
            <select
              aria-label="Dual layout"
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
              aria-label="Pane aspect ratio"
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
      </section>}

      <section hidden={page !== 'drone'}>
        <p>Follow a runner in Shared Race. V4 can follow the race leader and frame close rivals together.</p>
        {(viewerSettings.viewMode !== 'shared-world' || viewerSettings.sharedCameraMode !== 'drone') &&
          <button className="settings-action" onClick={() => onChangeViewerSettings({viewMode:'shared-world', sharedCameraMode:'drone'})}>Switch to Drone</button>}
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="mb-1 block text-zinc-400">Drone Algorithm Version</label>
            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  ['v3', 'Drone v3 (Director)', 'Wall buffer, runner distance zones and adjustable shot angle'],
                  ['v4', 'Drone v4 (Race)', 'Follow one player or first place with smooth handoffs and two-runner framing'],
                ] as [DroneVersion, string, string][]
              ).map(([ver, title, desc]) => (
                <button
                  key={ver}
                  type="button"
                  onClick={() => onChangeViewerSettings({ droneVersion: ver })}
                  className={`rounded border px-2.5 py-1.5 text-left transition ${
                    viewerSettings.droneVersion === ver
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <div className="text-[11px] font-semibold">{title}</div>
                  <div className="mt-0.5 text-[10px] text-zinc-400">{desc}</div>
                </button>
              ))}
            </div>
          </div>

          {viewerSettings.droneVersion === 'v4' && (
            <DroneV4Controls settings={viewerSettings} onChange={onChangeViewerSettings} />
          )}
          <div className="col-span-2">
            <label className="mb-1 block text-zinc-400">Drone Framing Preset</label>
            <div className="flex flex-wrap items-center gap-1">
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

          <div className="col-span-2">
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
              aria-label="Follow distance"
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
        </div>
      </section>

      {page === 'rocket' && <section>
        <label className="flex items-start gap-2 cursor-pointer text-zinc-200 border-t border-zinc-800/80 pt-2">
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
        <label className="block">Rocket POV framing
          <select value={viewerSettings.rocketPovFraming} onChange={e => onChangeViewerSettings({rocketPovFraming: e.target.value === 'wide' ? 'wide' : 'classic'})}>
            <option value="classic">Original</option><option value="wide">Wide</option>
          </select>
        </label>
        <p>Choose Wide to show more of the smoke trail. Pick individual shots in Shared Race → Drone.</p>
      </section>}

      {page === 'models' && <section>
        {/* Curated One-Click Visual Presets */}
        <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold uppercase tracking-wider text-zinc-300">
              Visual Presets
            </span>
            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              {activeStyleDef.label}{isXRayActive ? ' · X-Ray' : ''}
            </span>
          </div>
          <div className="chams-preset-grid">
            {CHAMS_OVERLAY_PRESETS.map((preset) => {
              const presetLabel = preset.id === 'xray-chams' ? 'X-Ray Chams' : preset.label;
              const presetActive =
                canonicalChamsMode === resolveCanonicalChamsMode(preset.mode) &&
                isXRayActive === preset.xray &&
                (!getChamsStyleDef(preset.mode).usesSecondaryColor ||
                  viewerSettings.ghostChamsColor2.toLowerCase() === preset.secondaryColor.toLowerCase());
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-active={presetActive}
                  title={preset.description}
                  onClick={() => applyChamsPreset(preset)}
                  className="chams-preset-btn"
                >
                  <span
                    className="chams-preset-dot"
                    style={{ background: preset.previewGradient }}
                  />
                  <span className="truncate">{presetLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Chams Studio Visual Style Gallery */}
        <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold uppercase tracking-wider text-zinc-300">
              Chams Studio
            </span>
            <span className="text-[10px] text-zinc-400">
              {CHAMS_STYLE_CATALOG.length} live styles
            </span>
          </div>

          {(customOverrideCount > 0 || (viewerSettings.refStandardModel && canonicalChamsMode !== 'standard')) && (
            <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-amber-500/35 bg-amber-950/30 px-2 py-1 text-[10px] text-amber-200">
              <span>
                {customOverrideCount > 0
                  ? `${customOverrideCount} runner${customOverrideCount === 1 ? '' : 's'} using custom overrides`
                  : 'REF runner stays Standard TF2'}
              </span>
              <button
                type="button"
                onClick={() =>
                  onChangeViewerSettings({
                    refStandardModel: false,
                    slotModelOverrides: new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global'),
                  })
                }
                className="rounded border border-amber-400/50 bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-100 hover:bg-amber-500/35"
              >
                Apply to all
              </button>
            </div>
          )}

          <div className="chams-filter-bar" role="group" aria-label="Chams category filter">
            <button
              type="button"
              aria-pressed={chamsFilter === 'all'}
              onClick={() => setChamsFilter('all')}
            >
              All
            </button>
            {CHAMS_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={chamsFilter === cat.id}
                onClick={() => setChamsFilter(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="chams-gallery" role="radiogroup" aria-label="Chams style">
            {visibleChamsStyles.map((style) => {
              const selected = canonicalChamsMode === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={`${style.label} — ${style.description}`}
                  onClick={() => selectChamsStyle(style.id)}
                  className="chams-card"
                >
                  <span
                    className="chams-swatch"
                    style={{ background: style.previewGradient }}
                  >
                    {style.animated && <span className="chams-anim-dot" title="Animated shader" />}
                  </span>
                  <span className="chams-card-label">{style.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-start gap-2 rounded-md border border-zinc-800/70 bg-zinc-950/60 px-2.5 py-1.5 text-[11px]">
            <span
              className="mt-0.5 h-3 w-3 shrink-0 rounded-full border border-white/25"
              style={{ background: activeStyleDef.previewGradient }}
            />
            <span className="leading-snug text-zinc-300">
              <strong className="text-zinc-100">{activeStyleDef.label}:</strong>{' '}
              {activeStyleDef.description}
            </span>
          </div>

          {/* Through-Walls X-Ray (compatible with ANY chams style!) */}
          <div className="space-y-2 border-t border-zinc-800/70 pt-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                <input
                  type="checkbox"
                  aria-label="Through-walls X-Ray"
                  checked={isXRayActive}
                  onChange={(e) =>
                    onChangeViewerSettings({
                      ghostChamsXRay: e.target.checked,
                      ...(modeImpliesXRay(viewerSettings.ghostChamsMode)
                        ? { ghostChamsMode: canonicalChamsMode }
                        : {}),
                    })
                  }
                />
                <span className="font-medium">Through-Walls X-Ray (X)</span>
              </label>
              <span className="text-[10px] text-cyan-300/90">
                {isXRayActive ? 'Works with any style' : 'Off'}
              </span>
            </div>

            {isXRayActive && (
              <div className="space-y-2 rounded-md border border-cyan-500/25 bg-cyan-950/15 p-2">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>X-Ray Behind-Wall Opacity</span>
                    <span className="font-mono font-semibold text-cyan-300">
                      {Math.round(viewerSettings.ghostChamsXRayOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1.0}
                    step={0.05}
                    aria-label="X-Ray opacity"
                    value={viewerSettings.ghostChamsXRayOpacity}
                    onChange={(e) =>
                      onChangeViewerSettings({ ghostChamsXRayOpacity: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                    <input
                      type="color"
                      aria-label="X-Ray color"
                      value={viewerSettings.ghostChamsXRayColor || '#22d3ee'}
                      onChange={(e) =>
                        onChangeViewerSettings({ ghostChamsXRayColor: e.target.value })
                      }
                      className="runner-color"
                    />
                    <span>
                      Behind-Wall Color:{' '}
                      <strong className="font-mono text-zinc-200">
                        {viewerSettings.ghostChamsXRayColor || 'Runner'}
                      </strong>
                    </span>
                  </label>
                  {viewerSettings.ghostChamsXRayColor && (
                    <button
                      type="button"
                      onClick={() => onChangeViewerSettings({ ghostChamsXRayColor: '' })}
                      className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                    >
                      Match Runner
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Secondary Accent Color, Animation Speed & Pattern Scale */}
          {(activeStyleDef.usesSecondaryColor ||
            activeStyleDef.animated ||
            activeStyleDef.usesPatternScale ||
            hasSecondaryOverride ||
            hasAnimatedOverride ||
            hasPatternOverride) && (
            <div className="space-y-2.5 border-t border-zinc-800/70 pt-2">
              {(activeStyleDef.usesSecondaryColor || hasSecondaryOverride) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400">Accent / Secondary Color</span>
                    <button
                      type="button"
                      onClick={() => {
                        setUserPickedAccent(false);
                        onChangeViewerSettings({
                          ghostChamsColor2: activeStyleDef.defaultColor2,
                        });
                      }}
                      className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                    >
                      Style Default
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="color"
                      aria-label="Secondary chams color"
                      value={viewerSettings.ghostChamsColor2}
                      onChange={(e) => {
                        setUserPickedAccent(true);
                        onChangeViewerSettings({ ghostChamsColor2: e.target.value });
                      }}
                      className="runner-color"
                    />
                    {CHAMS_ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={`${sw.label} (${sw.hex})`}
                        aria-label={`Accent ${sw.label}`}
                        aria-pressed={
                          viewerSettings.ghostChamsColor2.toLowerCase() === sw.hex.toLowerCase()
                        }
                        onClick={() => {
                          setUserPickedAccent(true);
                          onChangeViewerSettings({ ghostChamsColor2: sw.hex });
                        }}
                        style={{ backgroundColor: sw.hex }}
                        className="chams-accent-dot"
                      />
                    ))}
                  </div>
                </div>
              )}

              {(activeStyleDef.animated ||
                activeStyleDef.usesPatternScale ||
                hasAnimatedOverride ||
                hasPatternOverride) && (
                <div className="grid grid-cols-2 gap-3">
                  {(activeStyleDef.animated || hasAnimatedOverride) && (
                    <div>
                      <div className="mb-1 flex justify-between text-zinc-400">
                        <span>Anim Speed</span>
                        <span className="font-mono text-cyan-300">
                          {viewerSettings.ghostChamsAnimSpeed <= 0.01
                            ? 'Paused'
                            : `${viewerSettings.ghostChamsAnimSpeed.toFixed(2)}×`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={3}
                        step={0.05}
                        aria-label="Chams animation speed"
                        value={viewerSettings.ghostChamsAnimSpeed}
                        onChange={(e) =>
                          onChangeViewerSettings({ ghostChamsAnimSpeed: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </div>
                  )}
                  {(activeStyleDef.usesPatternScale || hasPatternOverride) && (
                    <div>
                      <div className="mb-1 flex justify-between text-zinc-400">
                        <span>Pattern Scale</span>
                        <span className="font-mono text-amber-300">
                          {viewerSettings.ghostChamsPatternScale.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.5}
                        step={0.05}
                        aria-label="Chams pattern scale"
                        value={viewerSettings.ghostChamsPatternScale}
                        onChange={(e) =>
                          onChangeViewerSettings({
                            ghostChamsPatternScale: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Core Player Model Tuning, Team Skin, REF & Cosmetics */}
        <div className="space-y-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-zinc-400">Ghost Player Model</label>
              <select
                aria-label="Ghost player model"
                value={viewerSettings.ghostModelStyle}
                onChange={(e) =>
                  onChangeViewerSettings({
                    ghostModelStyle: e.target.value as GhostModelStyle,
                  })
                }
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-100"
              >
                <option value="tf2">TF2 Soldier / Demoman</option>
                <option value="silhouette">Classic Silhouette</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-zinc-400">TF2 Team Skin</label>
              <select
                aria-label="TF2 team skin"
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
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-zinc-800/70 bg-zinc-950/50 px-2.5 py-1.5 text-[11px] text-zinc-300">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={viewerSettings.refStandardModel}
              onChange={(e) =>
                onChangeViewerSettings({ refStandardModel: e.target.checked })
              }
            />
            <span>
              Keep <strong className="text-amber-300">REF</strong> runner as Standard TF2
              {viewerSettings.refStandardModel && canonicalChamsMode !== 'standard' && (
                <span className="block text-[10px] text-zinc-400">
                  {loadedSlotCount > 1
                    ? `Rivals wear ${activeStyleDef.label} while REF stays Standard TF2`
                    : canonicalChamsMode === 'normal'
                      ? 'Solo run stays Standard TF2; added rivals render as Ghosts'
                      : `Solo run previews ${activeStyleDef.label}; REF stays Standard TF2 in multi-runner races`}
                </span>
              )}
            </span>
          </label>

          <div className="grid grid-cols-2 gap-3">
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
                aria-label="Ghost tint strength"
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
                aria-label="Rim glow"
                value={viewerSettings.ghostRimGlow}
                onChange={(e) =>
                  onChangeViewerSettings({ ghostRimGlow: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>Ghost Opacity</span>
                <span className="font-mono font-semibold text-sky-400">
                  {canonicalChamsMode === 'standard' && customOverrideCount === 0
                    ? '100%'
                    : `${Math.round(viewerSettings.ghostOpacity * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                disabled={canonicalChamsMode === 'standard' && customOverrideCount === 0}
                aria-label="Ghost opacity"
                value={viewerSettings.ghostOpacity}
                onChange={(e) =>
                  onChangeViewerSettings({ ghostOpacity: Number(e.target.value) })
                }
                className="w-full disabled:opacity-40"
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
                aria-label="Model scale"
                value={viewerSettings.ghostScale}
                onChange={(e) =>
                  onChangeViewerSettings({ ghostScale: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>
            <div className="col-span-2">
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
                aria-label="Ghost projectile opacity"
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
      </section>}

      {page === 'runners' && <section>
        <div className="grid grid-cols-2 items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-3 py-2">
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
          <div className="col-span-2">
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
              aria-label="Tag size"
              value={viewerSettings.nametagScale}
              onChange={(e) =>
                onChangeViewerSettings({ nametagScale: Number(e.target.value) })
              }
              className="w-full disabled:opacity-40"
            />
          </div>
        </div>
        <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-300">
                Runner Colors &amp; Per-Runner Chams
              </span>
              {customOverrideCount > 0 && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                  {customOverrideCount} custom
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onChangeViewerSettings({
                    ghostChamsMode: 'normal',
                    ghostChamsXRay: false,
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
                Reset overrides
              </button>
              <button
                type="button"
                onClick={() => onChangeViewerSettings({ slotColors: [...SLOT_CSS_HEX] })}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
              >
                Reset colors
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
              Show the reference runner (<strong className="text-amber-300">REF</strong>) with a standard TF2 model
            </span>
          </label>

          <div
            className={
              showAllSlots
                ? 'grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto pr-1'
                : 'grid grid-cols-1 gap-1.5'
            }
          >
            {Array.from({ length: MAX_RUN_SLOTS }, (_, idx) => idx)
              .filter((idx) => showAllSlots || idx < 5 || Boolean(slotMetas[idx]))
              .map((idx) => {
                const meta = slotMetas[idx] ?? null;
                const hex =
                  viewerSettings.slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];
                const runner = meta?.playerName ?? `Slot ${idx + 1}`;
                const val = viewerSettings.slotModelOverrides[idx] ?? 'global';
                const isCustom = val !== 'global';
                const stylePreview =
                  val !== 'global' && val !== 'silhouette'
                    ? getChamsStyleDef(val).previewGradient
                    : null;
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
                      <input
                        type="color"
                        value={hex}
                        title={`Change ${runner}’s color`}
                        aria-label={`Slot ${idx + 1} color`}
                        className="runner-color"
                        onChange={(event) => {
                          const next = [...viewerSettings.slotColors];
                          while (next.length < MAX_RUN_SLOTS) {
                            next.push(SLOT_CSS_HEX[next.length % SLOT_CSS_HEX.length]);
                          }
                          next[idx] = event.target.value;
                          onChangeViewerSettings({ slotColors: next });
                        }}
                      />
                      <span className="truncate text-[11px] text-zinc-200" title={runner}>
                        {meta ? `${idx + 1} · ${runner}` : runner}
                      </span>
                      {idx === refSlot && meta && (
                        <span className="rounded bg-amber-500/20 px-1 text-[8px] font-bold text-amber-300">
                          REF
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {stylePreview && (
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-white/25"
                          style={{ background: stylePreview }}
                        />
                      )}
                      <select
                        aria-label={`Slot ${idx + 1} model`}
                        value={val}
                        onChange={(e) => {
                          const next = [...viewerSettings.slotModelOverrides];
                          while (next.length < MAX_RUN_SLOTS) next.push('global');
                          next[idx] = e.target.value as SlotModelOverride;
                          onChangeViewerSettings({ slotModelOverrides: next });
                        }}
                        className={`rounded border px-1.5 py-0.5 text-[10px] text-zinc-100 ${
                          isCustom
                            ? 'border-amber-500/50 bg-amber-950/30'
                            : 'border-zinc-700 bg-zinc-900'
                        }`}
                      >
                        <option value="global">Global ({activeStyleDef.shortLabel})</option>
                        <option value="silhouette">Classic Silhouette</option>
                        {CHAMS_CATEGORIES.map((cat) => (
                          <optgroup key={cat.id} label={cat.label}>
                            {CHAMS_STYLE_CATALOG.filter((s) => s.category === cat.id).map(
                              (style) => (
                                <option key={style.id} value={style.id}>
                                  {style.label}
                                </option>
                              ),
                            )}
                          </optgroup>
                        ))}
                        {(val === 'xray' || val === 'flat-glow' || val === 'xray-glow') && (
                          <optgroup label="Legacy">
                            <option value={val}>{val} (Legacy)</option>
                          </optgroup>
                        )}
                      </select>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </section>}

      {page === 'weapons' && <section>
        <div>
          <label className="mb-1 block text-zinc-400">Viewmodel</label>
          <select
            aria-label="Viewmodel"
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
        {/* Viewmodel FOV, Minmode & Weapon Chams Studio */}
        <ViewmodelTuningSection
          viewerSettings={viewerSettings}
          onChangeViewerSettings={onChangeViewerSettings}
        />
        <WeaponChamsSection
          viewerSettings={viewerSettings}
          onChangeViewerSettings={onChangeViewerSettings}
        />
      </section>}

      {page === 'projectiles' && <section>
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
        {/* Rocket & Projectile Chams Studio */}
        <RocketChamsSection
          viewerSettings={viewerSettings}
          onChangeViewerSettings={onChangeViewerSettings}
        />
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
            aria-label="Rocket and sticky size"
            value={viewerSettings.projectileScale}
            onChange={(e) =>
              onChangeViewerSettings({ projectileScale: Number(e.target.value) })
            }
            className="w-full"
          />
        </div>
        <h4>Smoke and outline presets</h4>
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
      </section>}

      {page === 'smoke' && <section>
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
        <div className="space-y-2 rounded border border-zinc-800/70 bg-zinc-950/40 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-300">
              Rocket Smoke Color (JumpHUD)
            </span>
            <div className="flex items-center gap-1.5">
              <select
                disabled={!viewerSettings.showRocketSmoke}
                aria-label="Smoke color mode"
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
                    aria-label="Custom smoke color"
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
                aria-label="Smoke opacity"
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
                aria-label="Smoke size"
                value={viewerSettings.rocketSmokeScale}
                onChange={(e) =>
                  onChangeViewerSettings({ rocketSmokeScale: Number(e.target.value) })
                }
                className="w-full disabled:opacity-40"
              />
            </div>
          </div>
        </div>
      </section>}

      {page === 'stickies' && <section>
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
                aria-label="Sticky outline mode"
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
                    aria-label="Sticky outline color"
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
              aria-label="Sticky outline width"
              value={viewerSettings.stickyOutlineWidth}
              onChange={(e) =>
                onChangeViewerSettings({ stickyOutlineWidth: Number(e.target.value) })
              }
              className="w-full disabled:opacity-40"
            />
          </div>
        </div>
      </section>}

      {page === 'trails' && <section>
        <div>
          <label className="mb-1 block text-zinc-400">Player trail</label>
          <select
            aria-label="Movement trails"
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
        <div>
          <label className="mb-1 block text-zinc-400">Trail Color</label>
          <select
            aria-label="Trail color"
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
            aria-label="Trail width"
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
            aria-label="Trail opacity"
            value={viewerSettings.trailOpacity}
            onChange={(e) =>
              onChangeViewerSettings({ trailOpacity: Number(e.target.value) })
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
      </section>}

      {page === 'tracers' && <section>
        <label>Shot tracers and marks
          <select className="block w-full rounded bg-zinc-900 p-1" value={viewerSettings.tracerMode}
            onChange={e=>onChangeViewerSettings({tracerMode:e.target.value as TrailWindowMode})}>
            <option value="10s">Last 10 seconds</option><option value="full">Full run</option><option value="none">Hidden</option>
          </select>
        </label>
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
        <div>
          <label className="mb-1 block text-zinc-400">Explosion Mark</label>
          <select
            aria-label="Explosion mark"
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
        <div className="grid grid-cols-2 gap-3">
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
            aria-label="Tracer and aim line width"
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
            aria-label="Tracer opacity"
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
            aria-label="Explosion mark size"
            value={viewerSettings.explosionMarkScale}
            onChange={(e) =>
              onChangeViewerSettings({ explosionMarkScale: Number(e.target.value) })
            }
            className="w-full"
          />
        </div>
        </div>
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
                aria-label="Tracer mark duration"
                value={viewerSettings.tracerMarkLinger}
                onChange={(e) =>
                  onChangeViewerSettings({ tracerMarkLinger: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>
          )}
        </div>
      </section>}

      {page === 'timeline' && <section>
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
        <p>Compare Run B with the reference runner along the playback timeline.</p>
        <label className="mt-4 flex cursor-pointer items-center gap-2 text-zinc-300">
          <input type="checkbox" checked={viewerSettings.showHighlights}
            onChange={e => onChangeViewerSettings({ showHighlights: e.target.checked })} />
          Show highlight markers
        </label>
        <p>Use Highlights beside the timeline to find passes, battles, peak speeds, sync jumps and close finishes.</p>
      </section>}

      {page === 'lighting' && <section>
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
                aria-label="Exposure"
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
                aria-label="Ambient lift"
                value={viewerSettings.lightingAmbientLift}
                onChange={(e) =>
                  onChangeViewerSettings({ lightingAmbientLift: Number(e.target.value) })
                }
                className="w-full disabled:opacity-40"
              />
            </div>
          </div>
        </div>

        {/* Render Engine 2.0 Post-Processing (Selective Bloom & Cinematic Depth of Field) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <span className="font-semibold uppercase tracking-wider text-zinc-400">
            Render Engine 2.0 Post-FX
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onChangeViewerSettings({
                  bloomEnabled: true,
                  bloomIntensity: 0.55,
                  bloomThreshold: 0.78,
                  dofEnabled: true,
                  dofAperture: 0.65,
                  dofAutoFocus: true,
                })
              }
              className="rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              Cinematic FX
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeViewerSettings({
                  bloomEnabled: false,
                  dofEnabled: false,
                })
              }
              className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700"
            >
              Clean (Off)
            </button>
          </div>
        </div>

        <div className="space-y-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
          <div className="grid grid-cols-1 gap-2.5">
            <label className="flex items-start gap-2 cursor-pointer text-zinc-200">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={viewerSettings.bloomEnabled}
                onChange={(e) =>
                  onChangeViewerSettings({ bloomEnabled: e.target.checked })
                }
              />
              <span>
                <span className="font-medium text-amber-200">Selective Bloom</span>
                <span className="block text-[10px] text-zinc-400">
                  Makes rocket blasts, trails &amp; Neon/Energy/Galaxy chams glow without washing out TF2 lighting (0 overhead when off)
                </span>
              </span>
            </label>

            {viewerSettings.bloomEnabled && (
              <div className="grid grid-cols-2 gap-4 pl-5">
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Bloom Intensity</span>
                    <span className="font-mono font-semibold text-amber-300">
                      {viewerSettings.bloomIntensity.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.0}
                    step={0.05}
                    aria-label="Bloom intensity"
                    value={viewerSettings.bloomIntensity}
                    onChange={(e) =>
                      onChangeViewerSettings({ bloomIntensity: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-zinc-400">
                    <span>Bloom Threshold</span>
                    <span className="font-mono font-semibold text-sky-300">
                      {viewerSettings.bloomThreshold.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1.4}
                    step={0.02}
                    aria-label="Bloom threshold"
                    value={viewerSettings.bloomThreshold}
                    onChange={(e) =>
                      onChangeViewerSettings({ bloomThreshold: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
              </div>
            )}

            <label className="flex items-start gap-2 cursor-pointer text-zinc-200 pt-1">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={viewerSettings.dofEnabled}
                onChange={(e) =>
                  onChangeViewerSettings({ dofEnabled: e.target.checked })
                }
              />
              <span>
                <span className="font-medium text-amber-200">Cinematic Depth of Field</span>
                <span className="block text-[10px] text-zinc-400">
                  Optical bokeh blur backed by WebGL2 depth buffer (offline Motion Blur is in Export Video)
                </span>
              </span>
            </label>

            {viewerSettings.dofEnabled && (
              <div className="space-y-2.5 pl-5">
                <label className="flex items-center gap-2 cursor-pointer text-zinc-300 text-[11px]">
                  <input
                    type="checkbox"
                    checked={viewerSettings.dofAutoFocus}
                    onChange={(e) =>
                      onChangeViewerSettings({ dofAutoFocus: e.target.checked })
                    }
                  />
                  Auto-focus on target runner
                </label>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="mb-1 flex justify-between text-zinc-400">
                      <span>Focus Distance</span>
                      <span className="font-mono font-semibold text-amber-300">
                        {Math.round(viewerSettings.dofFocusDistance)}u
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={2500}
                      step={10}
                      disabled={viewerSettings.dofAutoFocus}
                      aria-label="DoF focus distance"
                      value={viewerSettings.dofFocusDistance}
                      onChange={(e) =>
                        onChangeViewerSettings({ dofFocusDistance: Number(e.target.value) })
                      }
                      className="w-full disabled:opacity-40"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-zinc-400">
                      <span>Aperture Blur</span>
                      <span className="font-mono font-semibold text-sky-300">
                        {viewerSettings.dofAperture.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2.0}
                      step={0.05}
                      aria-label="DoF aperture"
                      value={viewerSettings.dofAperture}
                      onChange={(e) =>
                        onChangeViewerSettings({ dofAperture: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>}

      {page === 'map' && <section>
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/50 p-2.5">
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
      </section>}

      {(page === 'speedo' || page === 'keys' || page === 'crosshair') && <section>
        <JumpHudSettingsSection
          tab={page}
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
      </section>}

      {page === 'audio' && <section>
        <AudioSettings settings={viewerSettings} onChange={onChangeViewerSettings} preview={previewAudio}/>
      </section>}

      {page === 'performance' && <PerformanceSettings settings={viewerSettings} onChange={onChangeViewerSettings}/>}
      {page === 'files' && <section>
          <div className="space-y-2.5 rounded-lg border border-zinc-800/90 bg-zinc-900/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold uppercase tracking-wider text-zinc-300">
                  JumpLab Updates
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                  v{updateInfo?.currentVersion ?? '1.3.0'}
                </span>
              </div>
              {updateInfo?.updateAvailable && updateInfo.latestVersion ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  v{updateInfo.latestVersion} available
                </span>
              ) : updateInfo?.status === 'up-to-date' ? (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  Up to date
                </span>
              ) : updateInfo?.status === 'offline' ? (
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                  Offline
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={updateBusy || !onCheckUpdates}
                onClick={() => onCheckUpdates?.()}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${updateBusy ? 'animate-spin' : ''}`} />
                {updateBusy ? 'Checking…' : 'Check for updates'}
              </button>
              {updateInfo?.updateAvailable && updateInfo.latestVersion && (
                <>
                  <a
                    href={updateInfo.downloadUrl ?? updateInfo.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-400"
                  >
                    <Download className="h-3 w-3" />
                    Download v{updateInfo.latestVersion}
                  </a>
                  {onOpenUpdateDetails && (
                    <button
                      type="button"
                      onClick={onOpenUpdateDetails}
                      className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
                    >
                      What’s new
                    </button>
                  )}
                </>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={checkUpdates}
                onChange={(e) => {
                  const next = e.target.checked;
                  setCheckUpdates(next);
                  void patchConfig({ checkUpdates: next }).catch(() => {});
                }}
              />
              Check GitHub Releases for new versions on startup
            </label>
          </div>

          <div className="font-semibold uppercase tracking-wider text-zinc-400">
            Steam TF2 & FastDL Mirrors
          </div>

          <div>
            <label className="mb-1 block text-zinc-400">
              Steam TF2 <code>tf/</code> Directory (auto-detected for maps & VPK textures)
            </label>
            <input
              type="text"
              aria-label="Steam TF2 directory"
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
              aria-label="FastDL mirrors"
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
              disabled={!cacheStats || serverBusy}
              className="rounded-md bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
            >
              Save Server Config
            </button>
          </div>
      </section>}

      {page === 'cache' && <section>
        {!cacheStats && !serverError && <p>Loading cache usage…</p>}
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
                disabled={serverBusy}
                onClick={() => setClearScope('demos')}
                className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-300 hover:bg-zinc-800"
              >
                <Trash2 className="h-3 w-3" /> Clear Raw .dem Cache
              </button>
              <button
                type="button"
                disabled={serverBusy}
                onClick={() => setClearScope('maps')}
                className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-300 hover:bg-zinc-800"
              >
                <Trash2 className="h-3 w-3" /> Clear Map Cache
              </button>
              <button
                type="button"
                disabled={serverBusy}
                onClick={() => setClearScope('all')}
                className="flex items-center gap-1 rounded border border-rose-500/30 bg-rose-950/30 px-2.5 py-1 text-rose-300 hover:bg-rose-950/60"
              >
                <Trash2 className="h-3 w-3" /> Clear All Cache
              </button>
            </div>
            {clearScope && <div className="rounded-md border border-rose-400/40 p-3">
              <p>Delete {clearScope === 'all' ? 'all cached runs, maps and demos' :
                clearScope === 'maps' ? 'all cached maps' : 'all cached raw demos'} from disk?</p>
              <div className="mt-2 flex gap-4">
                <button disabled={serverBusy} onClick={() => setClearScope(null)}>Cancel</button>
                <button disabled={serverBusy} className="text-rose-300" onClick={handleClearCache}>Confirm deletion</button>
              </div>
            </div>}
          </div>
        )}
      </section>}
    </SettingsNavigator>
  );
};
