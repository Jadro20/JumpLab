import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Clapperboard,
  Compass,
  Download,
  Eye,
  EyeOff,
  Gauge,
  MapPin,
  Navigation,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  CAMERA_EASING_OPTIONS,
  CameraEasing,
  CameraKeyframe,
  CameraPathData,
  exportCameraPathJson,
  importCameraPathJson,
} from '../engine/CameraPath';
import type { DroneBakeDensity, DroneBakeResult } from '../engine/DroneBaker';
import { DroneVersion } from '../engine/DroneCamera';
import type { DronePathStyle, DronePin, DroneSection } from '../engine/DroneV3';
import type { RunMetadata } from '../engine/RunTrack';
import {
  estimateSpeedRampDurationSec,
  evaluateSpeedRamp,
  MAX_RAMP_SPEED,
  MIN_RAMP_SPEED,
  sanitizeSpeedRampConfig,
  SPEED_RAMP_EASING_OPTIONS,
  SPEED_RAMP_PRESETS,
  SpeedRampConfig,
  SpeedRampEasing,
  SpeedRampKeyframe,
} from '../engine/SpeedRamp';
import { type SharedCameraMode, SLOT_LETTERS } from '../modes/DualPovRenderer';
import { DronePathStyleControls, DronePinsEditor } from './DronePinsEditor';
import { DroneSectionsEditor } from './DroneSectionsEditor';

export type DirectorTab = 'guide' | 'angles' | 'path' | 'ramp' | 'bake';

export interface DirectorRunnerOption {
  slotIndex: number;
  label: string;
  colorHex: string;
}

export interface CinematicsDirectorPanelProps {
  open: boolean;
  initialTab?: DirectorTab;
  onClose: () => void;
  mapName: string | null;
  tickRate: number;
  relativeTick: number;
  minRelativeTick: number;
  maxRelativeTick: number;
  loopA: number | null;
  loopB: number | null;
  runners: DirectorRunnerOption[];
  // Keyframe path state
  keyframes: CameraKeyframe[];
  cameraPathActive: boolean;
  selectedKeyframeId: string | null;
  defaultLookAtSlot: number | null;
  defaultLookAtHeight: number;
  showGizmos: boolean;
  onAddKeyframe: () => void;
  onUpdateKeyframe: (id: string, patch: Partial<CameraKeyframe>) => void;
  onRemoveKeyframe: (id: string) => void;
  onClearKeyframes: () => void;
  onJumpToKeyframe: (id: string) => void;
  onSelectKeyframe: (id: string | null) => void;
  onTogglePathActive: (active: boolean) => void;
  onChangeDefaultLookAt: (slot: number | null, height?: number) => void;
  onToggleGizmos: (show: boolean) => void;
  onApplyCameraPathData: (data: CameraPathData) => void;
  // Speed ramp state
  speedRamp: SpeedRampConfig;
  effectiveSpeed: number;
  onChangeSpeedRamp: (config: SpeedRampConfig) => void;
  // Bake drone state
  droneVersion: DroneVersion;
  droneStatus: 'idle' | 'planning' | 'ready';
  droneFocusSlot: number;
  onBakeDrone: (opts: {
    startRelTick: number;
    endRelTick: number;
    density: DroneBakeDensity;
    lookAtSlot: number | null;
    activateAfterBake: boolean;
  }) => DroneBakeResult | null;
  // Guided Auto Drone (Pins, Angles & 3D Path) state
  sharedCameraMode?: SharedCameraMode;
  activeDroneRun?: RunMetadata | null;
  activeDroneTick?: number;
  dronePins?: DronePin[];
  droneSections?: DroneSection[];
  showDronePath?: boolean;
  dronePathStyle?: DronePathStyle;
  pinPlacementActive?: boolean;
  onSaveDronePins?: (pins: DronePin[]) => void;
  onSaveDroneSections?: (sections: DroneSection[]) => void;
  onToggleDronePath?: (show: boolean) => void;
  onChangeDronePathStyle?: (style: DronePathStyle) => void;
  onCaptureCameraPos?: () => [number, number, number] | null;
  onStartFlyPlacePin?: () => void;
  onDropPinAndPreview?: () => void;
  onDropPinStayFree?: () => void;
  onSwitchCameraMode?: (mode: SharedCameraMode) => void;
  onJumpToDronePin?: (pin: DronePin) => void;
  onPreviewDronePin?: (pin: DronePin) => void;
}

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

function formatSec(sec: number): string {
  const neg = sec < 0;
  const abs = Math.abs(sec);
  const mins = Math.floor(abs / 60);
  const rem = abs - mins * 60;
  const body = mins > 0 ? `${mins}:${rem.toFixed(2).padStart(5, '0')}` : `${rem.toFixed(2)}s`;
  return neg ? `-${body}` : body;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// Log-like vertical mapping so 0.1x..1.0x has generous precision alongside 1.0x..4.0x
const RAMP_MIN_VIS = 0.05;
const RAMP_MAX_VIS = 4.0;
function speedToY(speed: number, height: number): number {
  const s = clamp(speed, RAMP_MIN_VIS, RAMP_MAX_VIS);
  const norm = Math.log(s / RAMP_MIN_VIS) / Math.log(RAMP_MAX_VIS / RAMP_MIN_VIS);
  const pad = 10;
  return height - pad - norm * (height - pad * 2);
}
function yToSpeed(y: number, height: number): number {
  const pad = 10;
  const norm = clamp((height - pad - y) / (height - pad * 2), 0, 1);
  const s = RAMP_MIN_VIS * Math.pow(RAMP_MAX_VIS / RAMP_MIN_VIS, norm);
  return Math.round(clamp(s, MIN_RAMP_SPEED, MAX_RAMP_SPEED) * 100) / 100;
}

export const CinematicsDirectorPanel: React.FC<CinematicsDirectorPanelProps> = ({
  open,
  initialTab = 'guide',
  onClose,
  mapName,
  tickRate,
  relativeTick,
  minRelativeTick,
  maxRelativeTick,
  loopA,
  loopB,
  runners,
  keyframes,
  cameraPathActive,
  selectedKeyframeId,
  defaultLookAtSlot,
  defaultLookAtHeight,
  showGizmos,
  onAddKeyframe,
  onUpdateKeyframe,
  onRemoveKeyframe,
  onClearKeyframes,
  onJumpToKeyframe,
  onSelectKeyframe,
  onTogglePathActive,
  onChangeDefaultLookAt,
  onToggleGizmos,
  onApplyCameraPathData,
  speedRamp,
  effectiveSpeed,
  onChangeSpeedRamp,
  droneVersion,
  droneStatus,
  droneFocusSlot,
  onBakeDrone,
  sharedCameraMode = 'drone',
  activeDroneRun = null,
  activeDroneTick,
  dronePins = [],
  droneSections = [],
  showDronePath = false,
  dronePathStyle,
  pinPlacementActive = false,
  onSaveDronePins,
  onSaveDroneSections,
  onToggleDronePath,
  onChangeDronePathStyle,
  onCaptureCameraPos,
  onStartFlyPlacePin,
  onDropPinAndPreview,
  onDropPinStayFree,
  onSwitchCameraMode,
  onJumpToDronePin,
  onPreviewDronePin,
}) => {
  const [tab, setTab] = useState<DirectorTab>(initialTab);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [selectedRampId, setSelectedRampId] = useState<string | null>(null);
  const [bakeRange, setBakeRange] = useState<'full' | 'loop' | 'custom'>('full');
  const [bakeStartSec, setBakeStartSec] = useState<string>('0');
  const [bakeEndSec, setBakeEndSec] = useState<string>('10');
  const [bakeDensity, setBakeDensity] = useState<DroneBakeDensity>('balanced');
  const [bakeAttachLookAt, setBakeAttachLookAt] = useState<boolean>(false);
  const [bakeActivate, setBakeActivate] = useState<boolean>(true);
  const [lastBake, setLastBake] = useState<DroneBakeResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRampIdRef = useRef<string | null>(null);

  const safeRate = Math.max(1, tickRate);
  const tickSpan = Math.max(1, maxRelativeTick - minRelativeTick);
  const hasLoop = loopA !== null && loopB !== null && Math.abs(loopB - loopA) > 1;

  const selectedKf = useMemo(
    () => keyframes.find((k) => k.id === selectedKeyframeId) ?? keyframes[0] ?? null,
    [keyframes, selectedKeyframeId],
  );

  const selectedRampKf = useMemo(
    () =>
      speedRamp.keyframes.find((k) => k.id === selectedRampId) ??
      speedRamp.keyframes[0] ??
      null,
    [speedRamp.keyframes, selectedRampId],
  );

  const rampDurationSec = useMemo(
    () =>
      estimateSpeedRampDurationSec(
        speedRamp,
        Math.max(0, minRelativeTick),
        maxRelativeTick,
        safeRate,
        1.0,
      ),
    [speedRamp, minRelativeTick, maxRelativeTick, safeRate],
  );

  const curveWidth = 312;
  const curveHeight = 132;
  const curvePathD = useMemo(() => {
    const samples = 96;
    let d = '';
    for (let i = 0; i <= samples; i++) {
      const f = i / samples;
      const tick = minRelativeTick + f * tickSpan;
      const spd = evaluateSpeedRamp({ ...speedRamp, enabled: true }, tick, 1.0);
      const x = f * curveWidth;
      const y = speedToY(spd, curveHeight);
      d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  }, [speedRamp, minRelativeTick, tickSpan]);

  const curveAreaD = `${curvePathD} L ${curveWidth} ${curveHeight} L 0 ${curveHeight} Z`;

  if (!open) return null;

  const showToast = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 3200);
  };

  const handleExportJson = () => {
    const payload = exportCameraPathJson(
      {
        keyframes,
        defaultLookAtSlot,
        defaultLookAtHeight,
        showGizmos,
      },
      { speedRamp, mapName: mapName ?? undefined },
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = (mapName || 'run').replace(/[^a-zA-Z0-9_-]+/g, '-');
    a.href = url;
    a.download = `${slug}.jumplab-cinematics.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Exported path & speed ramp JSON');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = importCameraPathJson(text);
      if (!parsed) {
        showToast('Invalid cinematics JSON file');
        return;
      }
      onApplyCameraPathData(parsed.cameraPath);
      if (parsed.rawObject.speedRamp) {
        onChangeSpeedRamp(sanitizeSpeedRampConfig(parsed.rawObject.speedRamp));
      }
      showToast(`Imported ${parsed.cameraPath.keyframes.length} keyframes`);
    } catch {
      showToast('Failed to read JSON file');
    }
  };

  const applyRampPreset = (presetId: string) => {
    const preset = SPEED_RAMP_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const startT = Math.max(0, minRelativeTick);
    const built = preset.build(startT, maxRelativeTick);
    onChangeSpeedRamp({
      enabled: presetId !== 'flat',
      keyframes: built,
    });
    setSelectedRampId(built[0]?.id ?? null);
    showToast(`Applied "${preset.label}" ramp`);
  };

  const addRampKfAt = (tick: number, speed: number) => {
    const rounded = Math.round(clamp(tick, minRelativeTick, maxRelativeTick));
    const kf: SpeedRampKeyframe = {
      id: `sr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      relTick: rounded,
      speed: clamp(Math.round(speed * 100) / 100, MIN_RAMP_SPEED, MAX_RAMP_SPEED),
      easing: 'smoothstep',
    };
    const next = [...speedRamp.keyframes];
    const existing = next.findIndex((k) => Math.abs(k.relTick - rounded) <= 3);
    if (existing >= 0) next[existing] = kf;
    else next.push(kf);
    next.sort((a, b) => a.relTick - b.relTick);
    onChangeSpeedRamp({ enabled: true, keyframes: next });
    setSelectedRampId(kf.id);
  };

  const updateRampKf = (id: string, patch: Partial<SpeedRampKeyframe>) => {
    const next = speedRamp.keyframes.map((k) => (k.id === id ? { ...k, ...patch } : k));
    next.sort((a, b) => a.relTick - b.relTick);
    onChangeSpeedRamp({ ...speedRamp, keyframes: next });
  };

  const removeRampKf = (id: string) => {
    const next = speedRamp.keyframes.filter((k) => k.id !== id);
    onChangeSpeedRamp({ ...speedRamp, keyframes: next });
    if (selectedRampId === id) setSelectedRampId(next[0]?.id ?? null);
  };

  const svgPointToTickSpeed = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
    return {
      relTick: Math.round(minRelativeTick + nx * tickSpan),
      speed: yToSpeed(ny * curveHeight, curveHeight),
    };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).getAttribute('data-ramp-node')) return;
    const pt = svgPointToTickSpeed(e.clientX, e.clientY);
    if (!pt) return;
    addRampKfAt(pt.relTick, pt.speed);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const id = dragRampIdRef.current;
    if (!id) return;
    const pt = svgPointToTickSpeed(e.clientX, e.clientY);
    if (!pt) return;
    updateRampKf(id, { relTick: pt.relTick, speed: pt.speed });
  };

  const handleSvgPointerUp = () => {
    dragRampIdRef.current = null;
  };

  const handleBakeClick = () => {
    let startRelTick = Math.max(0, minRelativeTick);
    let endRelTick = maxRelativeTick;
    if (bakeRange === 'loop' && hasLoop && loopA !== null && loopB !== null) {
      startRelTick = Math.min(loopA, loopB);
      endRelTick = Math.max(loopA, loopB);
    } else if (bakeRange === 'custom') {
      const s = Number(bakeStartSec);
      const e = Number(bakeEndSec);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
        startRelTick = clamp(s * safeRate, minRelativeTick, maxRelativeTick);
        endRelTick = clamp(e * safeRate, minRelativeTick, maxRelativeTick);
      }
    }
    const res = onBakeDrone({
      startRelTick,
      endRelTick,
      density: bakeDensity,
      lookAtSlot: bakeAttachLookAt ? droneFocusSlot : null,
      activateAfterBake: bakeActivate,
    });
    if (!res) {
      showToast('Drone path is still planning or unavailable');
      return;
    }
    setLastBake(res);
    setTab('path');
    showToast(`Baked ${res.keyframes.length} editable keyframes`);
  };

  const playheadX = clamp(((relativeTick - minRelativeTick) / tickSpan) * curveWidth, 0, curveWidth);

  return (
    <aside
      data-panel="cinematics-director"
      className="director-drawer"
      aria-label="Cinematics Director"
    >
      {/* Header */}
      <div className="director-head">
        <div className="flex items-center gap-2">
          <Clapperboard className="h-4 w-4 text-[#ffb02e]" />
          <strong>Drone Studio</strong>
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-300">
            {droneVersion}
          </span>
          {droneStatus === 'planning' && (
            <span className="font-mono text-[9px] text-cyan-300 animate-pulse">Solving…</span>
          )}
        </div>
        <button
          type="button"
          className="director-icon-btn"
          title="Close Drone Studio"
          aria-label="Close Drone Studio"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="director-tabs" role="tablist" aria-label="Drone Studio sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'guide'}
          className={tab === 'guide' ? 'active' : ''}
          onClick={() => setTab('guide')}
        >
          <MapPin className="h-3 w-3" /> Pins
          {dronePins.length > 0 && <span className="director-pill amber">{dronePins.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'angles'}
          className={tab === 'angles' ? 'active' : ''}
          onClick={() => setTab('angles')}
        >
          <Compass className="h-3 w-3" /> Angles
          {droneSections.length > 0 && <span className="director-pill">{droneSections.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'path'}
          className={tab === 'path' ? 'active' : ''}
          onClick={() => setTab('path')}
        >
          <Camera className="h-3 w-3" /> Keys
          {keyframes.length > 0 && <span className="director-pill">{keyframes.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ramp'}
          className={tab === 'ramp' ? 'active' : ''}
          onClick={() => setTab('ramp')}
        >
          <Gauge className="h-3 w-3" /> Ramp
          {speedRamp.enabled && <span className="director-pill amber">{effectiveSpeed.toFixed(1)}×</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'bake'}
          className={tab === 'bake' ? 'active' : ''}
          onClick={() => setTab('bake')}
        >
          <Sparkles className="h-3 w-3" /> Bake
        </button>
      </div>

      {statusMsg && <div className="director-toast">{statusMsg}</div>}

      {/* Body */}
      <div className="director-body">
        {tab === 'guide' && (
          <div className="flex flex-col gap-2.5">
            {/* Instant Watch Drone <-> Fly Free Cam switcher (always visible!) */}
            {onSwitchCameraMode && (
              <div className="grid grid-cols-2 gap-1 rounded-md border border-zinc-800 bg-zinc-950/80 p-1">
                <button
                  type="button"
                  onClick={() => onSwitchCameraMode('drone')}
                  className={
                    sharedCameraMode === 'drone'
                      ? 'inline-flex items-center justify-center gap-1.5 rounded bg-emerald-500/20 py-1 text-[11px] font-semibold text-emerald-200 border border-emerald-500/40'
                      : 'inline-flex items-center justify-center gap-1.5 rounded py-1 text-[11px] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }
                >
                  <Video className="h-3.5 w-3.5" />
                  Watch Drone
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchCameraMode('freecam')}
                  className={
                    sharedCameraMode === 'freecam'
                      ? 'inline-flex items-center justify-center gap-1.5 rounded bg-amber-500/20 py-1 text-[11px] font-semibold text-amber-200 border border-amber-500/40'
                      : 'inline-flex items-center justify-center gap-1.5 rounded py-1 text-[11px] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }
                >
                  <Navigation className="h-3.5 w-3.5" />
                  Fly Free Cam
                </button>
              </div>
            )}

            {/* Primary 1-Click Guided Pin Workflow */}
            {activeDroneRun ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2.5 space-y-2">
                {sharedCameraMode !== 'freecam' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartFlyPlacePin?.()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-400/60 bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-bold text-amber-100 hover:bg-amber-500/30"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Fly &amp; Place Pin (P)
                    </button>
                    <p className="text-[10px] leading-snug text-zinc-400">
                      Pauses here and spawns Free Cam at the drone&apos;s exact spot. Move to your angle and press <b className="text-amber-200">P</b> again to drop &amp; auto-preview in Drone.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onDropPinAndPreview?.()}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-emerald-400/60 bg-emerald-500/20 px-2 py-1.5 text-[11px] font-bold text-emerald-100 hover:bg-emerald-500/30"
                        title="Drop pin at camera, switch straight back to Drone, rewind 2.5s and play"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Drop &amp; Preview (P)
                      </button>
                      <button
                        type="button"
                        onClick={() => onDropPinStayFree?.()}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                        title="Drop pin and stay in Free Cam to place another pin"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Drop
                      </button>
                    </div>
                    <p className="text-[10px] leading-snug text-zinc-400">
                      {pinPlacementActive
                        ? 'Pin mode active — fly to your desired vantage point, then press P to drop & watch the drone curve through it.'
                        : 'Click Drop & Preview (or press P) to bend the drone here and immediately watch the shot.'}
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="rounded border border-zinc-800 p-2 text-[11px] text-zinc-400">
                Load a run to place Drone Pins.
              </div>
            )}

            {/* Saved Pins List (always visible, zero nested dropdowns) */}
            {activeDroneRun && onSaveDronePins && onCaptureCameraPos && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  <span>Pins for {activeDroneRun.playerName}</span>
                  {dronePins.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSaveDronePins([])}
                      className="text-[10px] font-normal normal-case text-zinc-500 hover:text-rose-300"
                    >
                      Clear all ({dronePins.length})
                    </button>
                  )}
                </div>
                <DronePinsEditor
                  key={activeDroneRun.runId}
                  run={activeDroneRun}
                  tick={activeDroneTick ?? activeDroneRun.runStartTick}
                  pins={dronePins}
                  onSave={onSaveDronePins}
                  onCaptureCameraPos={onCaptureCameraPos}
                  onJumpToPin={onJumpToDronePin}
                  onPreviewPin={onPreviewDronePin}
                  onEnsurePathVisible={() => {
                    if (!showDronePath) onToggleDronePath?.(true);
                  }}
                  hideAddRow
                />
              </div>
            )}

            {/* Always-Visible 3D Drone Path Styling */}
            {onToggleDronePath && (
              <div className="border-t border-zinc-800 pt-2">
                <label className="flex cursor-pointer items-center justify-between text-[11px] font-semibold text-zinc-200">
                  <span>Show 3D planned drone path</span>
                  <input
                    type="checkbox"
                    className="accent-amber-400"
                    checked={showDronePath}
                    onChange={(e) => onToggleDronePath(e.target.checked)}
                  />
                </label>
                {showDronePath && dronePathStyle && onChangeDronePathStyle && (
                  <DronePathStyleControls
                    style={dronePathStyle}
                    onChange={onChangeDronePathStyle}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'angles' && (
          <div className="flex flex-col gap-2.5 text-[11px] text-zinc-200">
            <p className="text-[10px] leading-snug text-zinc-400">
              Force a preferred camera angle (e.g. <b className="text-amber-200">High / Above</b>, <b className="text-amber-200">Side Left</b>, <b className="text-amber-200">Front Catch</b>) or follow distance across any marked section of the run.
            </p>
            {activeDroneRun && onSaveDroneSections ? (
              <DroneSectionsEditor
                key={activeDroneRun.runId}
                run={activeDroneRun}
                tick={activeDroneTick ?? activeDroneRun.runStartTick}
                sections={droneSections}
                onSave={onSaveDroneSections}
              />
            ) : (
              <div className="rounded border border-zinc-800 p-2 text-zinc-400">
                Load a run to edit drone angle sections.
              </div>
            )}
          </div>
        )}

        {tab === 'path' && (
          <div className="flex flex-col gap-2.5">
            {/* Primary controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="director-btn primary"
                onClick={onAddKeyframe}
                title="Drop keyframe at current camera pose & timestamp (Key K)"
              >
                <Plus className="h-3.5 w-3.5" /> Key (K)
              </button>
              <button
                type="button"
                disabled={keyframes.length < 2}
                className={`director-btn ${cameraPathActive ? 'amber-solid' : ''}`}
                onClick={() => onTogglePathActive(!cameraPathActive)}
              >
                {cameraPathActive ? (
                  <>
                    <Square className="h-3 w-3 fill-current" /> Active
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 fill-current" /> Play Path
                  </>
                )}
              </button>
              <button
                type="button"
                className={`director-btn ${showGizmos ? 'amber-outline' : ''}`}
                title="Toggle 3D spline path & camera frustum gizmos while editing"
                onClick={() => onToggleGizmos(!showGizmos)}
              >
                {showGizmos ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                3D
              </button>
              {keyframes.length > 0 && (
                <button
                  type="button"
                  className="director-btn danger ml-auto"
                  title="Clear all keyframes"
                  onClick={onClearKeyframes}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Global Look-At defaults */}
            <div className="director-card">
              <div className="director-row">
                <label htmlFor="dir-default-lookat">Default Look-At</label>
                <select
                  id="dir-default-lookat"
                  value={defaultLookAtSlot === null ? '' : String(defaultLookAtSlot)}
                  onChange={(e) =>
                    onChangeDefaultLookAt(e.target.value === '' ? null : Number(e.target.value))
                  }
                >
                  <option value="">Manual orientation</option>
                  {runners.map((r) => (
                    <option key={r.slotIndex} value={r.slotIndex}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              {defaultLookAtSlot !== null && (
                <div className="director-row mt-1.5">
                  <label htmlFor="dir-lookat-h">Target Height</label>
                  <input
                    id="dir-lookat-h"
                    type="range"
                    min={-16}
                    max={128}
                    step={2}
                    value={defaultLookAtHeight}
                    onChange={(e) => onChangeDefaultLookAt(defaultLookAtSlot, Number(e.target.value))}
                  />
                  <span className="director-val">{Math.round(defaultLookAtHeight)}u</span>
                </div>
              )}
            </div>

            {/* Keyframe list */}
            {keyframes.length === 0 ? (
              <div className="director-empty">
                Move the Free Cam and click <strong>Key (K)</strong> to start a 3D camera path, or switch to{' '}
                <strong>Bake Drone</strong> to convert Auto Drone into editable keyframes.
              </div>
            ) : (
              <div className="director-kf-list">
                {keyframes.map((kf, idx) => {
                  const sel = selectedKf?.id === kf.id;
                  const rollDeg = Math.round((kf.roll ?? 0) * RAD2DEG);
                  const lookSlot = kf.lookAtSlot !== undefined ? kf.lookAtSlot : defaultLookAtSlot;
                  return (
                    <div
                      key={kf.id}
                      className={`director-kf-row ${sel ? 'selected' : ''}`}
                      onClick={() => {
                        onSelectKeyframe(kf.id);
                        onJumpToKeyframe(kf.id);
                      }}
                    >
                      <span className="font-mono font-semibold text-[#ffb02e]">K{idx + 1}</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {formatSec(kf.relTick / safeRate)}
                      </span>
                      <span className="text-[10px] text-zinc-400">{kf.easing ?? 'smooth'}</span>
                      {lookSlot !== null && lookSlot >= 0 && (
                        <span className="director-badge-sm fuchsia">
                          ◎{SLOT_LETTERS[lookSlot] ?? lookSlot + 1}
                        </span>
                      )}
                      {rollDeg !== 0 && (
                        <span className="director-badge-sm">{rollDeg}°</span>
                      )}
                      {kf.hardCut && <span className="director-badge-sm rose">CUT</span>}
                      <button
                        type="button"
                        className="ml-auto rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
                        title="Delete keyframe"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveKeyframe(kf.id);
                        }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Selected keyframe inspector */}
            {selectedKf && (
              <div className="director-card">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#ffc259]">
                    Edit Keyframe K{keyframes.findIndex((k) => k.id === selectedKf.id) + 1}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    tick {Math.round(selectedKf.relTick)}
                  </span>
                </div>

                <div className="director-row">
                  <label>Time (s)</label>
                  <input
                    type="number"
                    step={0.05}
                    value={(selectedKf.relTick / safeRate).toFixed(2)}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        onUpdateKeyframe(selectedKf.id, {
                          relTick: clamp(Math.round(v * safeRate), minRelativeTick, maxRelativeTick),
                        });
                      }
                    }}
                  />
                </div>

                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                    <label key={axis} className="director-num-col">
                      <span>{axis}</span>
                      <input
                        type="number"
                        step={4}
                        value={Math.round(selectedKf.pos[i])}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v)) return;
                          const nextPos: [number, number, number] = [...selectedKf.pos];
                          nextPos[i] = v;
                          onUpdateKeyframe(selectedKf.id, { pos: nextPos });
                        }}
                      />
                    </label>
                  ))}
                </div>

                <div className="director-row mt-2">
                  <label>Roll</label>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={0.5}
                    value={Math.round((selectedKf.roll ?? 0) * RAD2DEG * 2) / 2}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { roll: Number(e.target.value) * DEG2RAD })
                    }
                  />
                  <span className="director-val">
                    {((selectedKf.roll ?? 0) * RAD2DEG).toFixed(1)}°
                  </span>
                  <button
                    type="button"
                    title="Reset roll to 0°"
                    className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                    onClick={() => onUpdateKeyframe(selectedKf.id, { roll: 0 })}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>

                <div className="director-row mt-1.5">
                  <label>FOV</label>
                  <input
                    type="range"
                    min={30}
                    max={130}
                    step={1}
                    value={Math.round(selectedKf.fov)}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { fov: Number(e.target.value) })
                    }
                  />
                  <span className="director-val">{Math.round(selectedKf.fov)}°</span>
                </div>

                <div className="director-row mt-1.5">
                  <label>Easing</label>
                  <select
                    value={selectedKf.easing ?? 'smooth'}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { easing: e.target.value as CameraEasing })
                    }
                  >
                    {CAMERA_EASING_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="director-row mt-1.5">
                  <label>Look-At</label>
                  <select
                    value={
                      selectedKf.lookAtSlot === undefined
                        ? 'inherit'
                        : selectedKf.lookAtSlot === null
                          ? 'none'
                          : String(selectedKf.lookAtSlot)
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdateKeyframe(selectedKf.id, {
                        lookAtSlot:
                          val === 'inherit' ? undefined : val === 'none' ? null : Number(val),
                      });
                    }}
                  >
                    <option value="inherit">Inherit default</option>
                    <option value="none">Manual (no lock)</option>
                    {runners.map((r) => (
                      <option key={r.slotIndex} value={r.slotIndex}>
                        Track {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="mt-2 flex items-center gap-2 text-[11px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedKf.hardCut)}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { hardCut: e.target.checked })
                    }
                  />
                  Hard cut after this keyframe (skip spline)
                </label>
              </div>
            )}

            {/* Persistence / JSON Import-Export */}
            <div className="flex items-center gap-1.5 pt-1">
              <button type="button" className="director-btn flex-1" onClick={handleExportJson}>
                <Download className="h-3.5 w-3.5" /> Export JSON
              </button>
              <button
                type="button"
                className="director-btn flex-1"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
            <div className="text-center text-[10px] text-zinc-500">
              {mapName ? `Auto-saved locally for ${mapName}` : 'Load a map to auto-save paths'}
            </div>
          </div>
        )}

        {tab === 'ramp' && (
          <div className="flex flex-col gap-2.5">
            <div className="director-card flex items-center justify-between">
              <label className="flex items-center gap-2 font-medium text-zinc-100">
                <input
                  type="checkbox"
                  checked={speedRamp.enabled}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    if (enabled && speedRamp.keyframes.length === 0) {
                      applyRampPreset('slowmo-dip');
                    } else {
                      onChangeSpeedRamp({ ...speedRamp, enabled });
                    }
                  }}
                />
                Enable Speed Ramp
              </label>
              <span className="font-mono text-xs font-semibold text-[#ffb02e]">
                {effectiveSpeed.toFixed(2)}×
              </span>
            </div>

            {/* Interactive SVG Curve Editor */}
            <div className="director-card p-2">
              <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-400">
                <span>Click to add · Drag nodes to shape</span>
                <span className="font-mono">est. {rampDurationSec.toFixed(1)}s out</span>
              </div>
              <svg
                ref={svgRef}
                viewBox={`0 0 ${curveWidth} ${curveHeight}`}
                className="w-full cursor-crosshair rounded border border-[#32343a] bg-[#0e0f12] select-none touch-none"
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerCancel={handleSvgPointerUp}
              >
                {/* Reference speed lines */}
                {[0.25, 0.5, 1.0, 2.0, 4.0].map((spd) => {
                  const y = speedToY(spd, curveHeight);
                  return (
                    <g key={spd}>
                      <line
                        x1={0}
                        x2={curveWidth}
                        y1={y}
                        y2={y}
                        stroke={spd === 1.0 ? '#52525b' : '#26272e'}
                        strokeDasharray={spd === 1.0 ? '4 3' : undefined}
                        strokeWidth={1}
                      />
                      <text x={4} y={y - 2} fill="#71717a" fontSize="9" fontFamily="ui-monospace, monospace">
                        {spd}×
                      </text>
                    </g>
                  );
                })}

                {/* Filled curve & stroke */}
                <path d={curveAreaD} fill="rgba(255,176,46,0.14)" />
                <path
                  d={curvePathD}
                  fill="none"
                  stroke={speedRamp.enabled ? '#ffb02e' : '#71717a'}
                  strokeWidth={2}
                />

                {/* Playhead line */}
                <line
                  x1={playheadX}
                  x2={playheadX}
                  y1={0}
                  y2={curveHeight}
                  stroke="#38bdf8"
                  strokeWidth={1.5}
                />

                {/* Draggable nodes */}
                {speedRamp.keyframes.map((kf) => {
                  const cx = clamp(((kf.relTick - minRelativeTick) / tickSpan) * curveWidth, 0, curveWidth);
                  const cy = speedToY(kf.speed, curveHeight);
                  const isSel = selectedRampKf?.id === kf.id;
                  return (
                    <circle
                      key={kf.id}
                      data-ramp-node="1"
                      cx={cx}
                      cy={cy}
                      r={isSel ? 6 : 4.5}
                      fill={isSel ? '#38bdf8' : '#ffb02e'}
                      stroke="#0e0f12"
                      strokeWidth={1.5}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedRampId(kf.id);
                        dragRampIdRef.current = kf.id;
                        svgRef.current?.setPointerCapture?.(e.pointerId);
                      }}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Presets */}
            <div className="flex flex-wrap gap-1">
              {SPEED_RAMP_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.description}
                  className="director-btn text-[10px]"
                  onClick={() => applyRampPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Quick add & selected node editor */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="director-btn primary flex-1"
                onClick={() => addRampKfAt(relativeTick, evaluateSpeedRamp(speedRamp, relativeTick, 1.0))}
              >
                <Plus className="h-3.5 w-3.5" /> Add Node at Playhead
              </button>
              {speedRamp.keyframes.length > 0 && (
                <button
                  type="button"
                  className="director-btn danger"
                  title="Clear speed ramp keyframes"
                  onClick={() => onChangeSpeedRamp({ enabled: false, keyframes: [] })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {selectedRampKf && (
              <div className="director-card">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#ffc259]">Selected Node</span>
                  <button
                    type="button"
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
                    onClick={() => removeRampKf(selectedRampKf.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                <div className="director-row">
                  <label>Time (s)</label>
                  <input
                    type="number"
                    step={0.05}
                    value={(selectedRampKf.relTick / safeRate).toFixed(2)}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateRampKf(selectedRampKf.id, {
                          relTick: clamp(Math.round(v * safeRate), minRelativeTick, maxRelativeTick),
                        });
                      }
                    }}
                  />
                </div>
                <div className="director-row mt-1.5">
                  <label>Speed</label>
                  <input
                    type="range"
                    min={MIN_RAMP_SPEED}
                    max={MAX_RAMP_SPEED}
                    step={0.05}
                    value={selectedRampKf.speed}
                    onChange={(e) =>
                      updateRampKf(selectedRampKf.id, { speed: Number(e.target.value) })
                    }
                  />
                  <span className="director-val">{selectedRampKf.speed.toFixed(2)}×</span>
                </div>
                <div className="director-row mt-1.5">
                  <label>Easing</label>
                  <select
                    value={selectedRampKf.easing}
                    onChange={(e) =>
                      updateRampKf(selectedRampKf.id, {
                        easing: e.target.value as SpeedRampEasing,
                      })
                    }
                  >
                    {SPEED_RAMP_EASING_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'bake' && (
          <div className="flex flex-col gap-2.5">
            <div className="director-card">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-400">Active Auto Drone</span>
                <span className="font-semibold text-[#ffb02e]">
                  Drone {droneVersion.toUpperCase()} · {droneStatus}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                Sample the active wall-aware Auto Drone path and simplify it into clean, editable 3D
                keyframes you can fine-tune manually. Shot cuts are preserved automatically.
              </p>
            </div>

            <div className="director-card flex flex-col gap-2">
              <span className="text-[11px] font-semibold text-zinc-200">Time Range</span>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  className={`director-btn ${bakeRange === 'full' ? 'amber-outline' : ''}`}
                  onClick={() => setBakeRange('full')}
                >
                  Full Run
                </button>
                <button
                  type="button"
                  disabled={!hasLoop}
                  className={`director-btn ${bakeRange === 'loop' ? 'amber-outline' : ''}`}
                  onClick={() => setBakeRange('loop')}
                >
                  A–B Loop
                </button>
                <button
                  type="button"
                  className={`director-btn ${bakeRange === 'custom' ? 'amber-outline' : ''}`}
                  onClick={() => setBakeRange('custom')}
                >
                  Custom
                </button>
              </div>
              {bakeRange === 'custom' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="director-num-col">
                    <span>Start (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      value={bakeStartSec}
                      onChange={(e) => setBakeStartSec(e.target.value)}
                    />
                  </label>
                  <label className="director-num-col">
                    <span>End (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      value={bakeEndSec}
                      onChange={(e) => setBakeEndSec(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="director-card flex flex-col gap-2">
              <span className="text-[11px] font-semibold text-zinc-200">Keyframe Density</span>
              <div className="grid grid-cols-3 gap-1">
                {(['sparse', 'balanced', 'detailed'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`director-btn capitalize ${bakeDensity === d ? 'amber-outline' : ''}`}
                    onClick={() => setBakeDensity(d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={bakeAttachLookAt}
                  onChange={(e) => setBakeAttachLookAt(e.target.checked)}
                />
                Attach Look-At tracking to active runner
              </label>
              <label className="flex items-center gap-2 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={bakeActivate}
                  onChange={(e) => setBakeActivate(e.target.checked)}
                />
                Switch to Free Cam & activate path after bake
              </label>
            </div>

            <button
              type="button"
              disabled={droneStatus !== 'ready'}
              className="director-btn amber-solid py-2 text-xs font-semibold"
              onClick={handleBakeClick}
            >
              <Sparkles className="h-4 w-4" /> Bake Auto Drone → Keyframes
            </button>

            {lastBake && (
              <div className="director-card text-[11px] text-zinc-300">
                Baked <strong className="text-[#ffb02e]">{lastBake.keyframes.length}</strong>{' '}
                keyframes from {lastBake.rawSampleCount} drone samples ({lastBake.simplifiedPct}%
                simplified
                {lastBake.cutCount > 0 ? `, ${lastBake.cutCount} hard cuts preserved` : ''}).
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
