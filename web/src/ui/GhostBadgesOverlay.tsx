import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Compass,
  Crosshair,
  Crown,
  Eye,
  Loader2,
  Navigation,
  Play,
  Plus,
  Rocket,
  RotateCcw,
  Square,
  Trash2,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { DroneV3Settings } from './DroneV3Settings';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { CameraKeyframe } from '../engine/CameraPath';
import { DronePlanMetrics, DronePreset, DroneVersion } from '../engine/DroneCamera';
import { MAX_RUN_SLOTS } from '../engine/MasterClock';
import { ShotCadenceEvent, ShotTechniqueTag, SyncCameraCue } from '../engine/RunAnalytics';
import {
  FLAG_ATTACKING,
  FLAG_DUCKING,
  FLAG_ON_GROUND,
  RunMetadata,
  SampledPlayerState,
} from '../engine/RunTrack';
import {
  DualPovRenderer,
  ProjectedGhostBadge,
  SharedCameraMode,
  SLOT_LETTERS,
  SlotModelOverride,
  ViewMode,
} from '../modes/DualPovRenderer';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import { formatRunTime } from './JumpHud';

const QUICK_COLOR_SWATCHES = [
  '#f59e0b',
  '#38bdf8',
  '#34d399',
  '#a78bfa',
  '#fb7185',
  '#facc15',
  '#22d3ee',
  '#fb923c',
  '#e879f9',
  '#ffffff',
];

function tagBadgeClass(tag: ShotTechniqueTag): string {
  switch (tag) {
    case 'SYNC':
      return 'border-fuchsia-400/60 bg-fuchsia-500/25 text-fuchsia-200';
    case 'WALLSHOT':
      return 'border-sky-400/60 bg-sky-500/25 text-sky-200';
    case 'C-TAP':
      return 'border-amber-400/60 bg-amber-500/25 text-amber-200';
    case 'POGO':
      return 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200';
    case 'SPEEDSHOT':
      return 'border-cyan-400/60 bg-cyan-500/25 text-cyan-200';
    case 'SETUP':
      return 'border-violet-400/50 bg-violet-500/20 text-violet-200';
    default:
      return 'border-zinc-700 bg-zinc-800/80 text-zinc-200';
  }
}

const MAX_BADGE_POOL = MAX_RUN_SLOTS;

interface BadgeDomEntry {
  root: HTMLDivElement | null;
  dot: HTMLSpanElement | null;
  name: HTMLSpanElement | null;
  gap: HTMLSpanElement | null;
  speed: HTMLSpanElement | null;
  dist: HTMLSpanElement | null;
  visible: boolean;
  lastColor: string;
  lastName: string;
  lastGap: string;
  lastGapPositive: boolean;
  lastSpeed: string;
  lastDist: string;
}

const SLOT_MODEL_LABELS: Record<SlotModelOverride, string> = {
  global: 'Global',
  standard: 'TF2',
  normal: 'Ghost',
  xray: 'X-Ray',
  'flat-glow': 'Glow',
  'xray-glow': 'X+Glow',
  silhouette: 'Silh.',
};

interface GhostBadgesOverlayProps {
  renderer: DualPovRenderer | null;
  viewMode: ViewMode;
  showNametags: boolean;
  nametagScale: number;
  nametagCompact: boolean;
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  slotModelOverrides: SlotModelOverride[];
  refSlot: number;
  states: SampledPlayerState[];
  liveTimeGaps: (number | null)[];
  relativeTick: number;
  offsets: number[];
  tickRate: number;
  povSlot: number;
  sharedCameraMode: SharedCameraMode;
  chaseSlot: number;
  pointerLocked: boolean;
  freeCamSpeed: number;
  trailsActive: boolean;
  cameraKeyframes: CameraKeyframe[];
  cameraPathActive: boolean;
  recentShotEvent: ShotCadenceEvent | null;
  recentShotSlot: number;
  settings: ViewerSettings;
  onSettings: (update: Partial<ViewerSettings>) => void;
  droneVersion: DroneVersion;
  dronePreset: DronePreset;
  droneStatus: 'idle' | 'planning' | 'ready';
  droneMetrics: DronePlanMetrics | null;
  droneHasNudge: boolean;
  rocketPovEnabled: boolean;
  rocketPovFraming: 'classic' | 'wide';
  onRocketPovFramingChange: (framing: 'classic' | 'wide') => void;
  rocketPovDisabledCues: string[];
  activeSyncCues: SyncCameraCue[];
  activeSyncRunId: string | null;
  rocketPovActive: boolean;
  onEnterPovSlot: (idx: number) => void;
  onSelectSharedCameraMode: (mode: SharedCameraMode) => void;
  onChaseSlot: (idx: number) => void;
  onDroneSlot: (idx: number) => void;
  onTeleportToSlot: (idx: number) => void;
  onRemoveSlot: (idx: number) => void;
  onSetRefSlot: (idx: number) => void;
  onChangeSlotColor: (idx: number, hex: string) => void;
  onChangeSlotModelOverride: (idx: number, ov: SlotModelOverride) => void;
  onAddCameraKeyframe: () => void;
  onRemoveCameraKeyframe: (id: string) => void;
  onJumpCameraKeyframe: (id: string) => void;
  onClearCameraKeyframes: () => void;
  onToggleCameraPath: (active: boolean) => void;
  onChangeDroneVersion: (ver: DroneVersion) => void;
  onChangeDronePreset: (preset: DronePreset) => void;
  onResetDroneNudge: () => void;
  onToggleRocketPov: (enabled: boolean) => void;
  onToggleRocketPovCue: (cueKey: string) => void;
  onSetAllRocketPovCues: (runId: string, cues: SyncCameraCue[], enableAll: boolean) => void;
  onJumpToSyncCue: (cue: SyncCameraCue) => void;
}

export const GhostBadgesOverlay: React.FC<GhostBadgesOverlayProps> = ({
  renderer,
  viewMode,
  showNametags,
  nametagScale,
  nametagCompact,
  slotMetas,
  slotColors,
  slotModelOverrides,
  refSlot,
  states,
  liveTimeGaps,
  relativeTick,
  offsets,
  tickRate,
  povSlot,
  sharedCameraMode,
  chaseSlot,
  pointerLocked,
  freeCamSpeed,
  trailsActive,
  cameraKeyframes,
  cameraPathActive,
  recentShotEvent,
  recentShotSlot,
  settings, onSettings,
  droneVersion,
  dronePreset,
  droneStatus,
  droneMetrics,
  droneHasNudge,
  rocketPovEnabled,
  rocketPovFraming,
  onRocketPovFramingChange,
  rocketPovDisabledCues,
  activeSyncCues,
  activeSyncRunId,
  rocketPovActive,
  onEnterPovSlot,
  onSelectSharedCameraMode,
  onChaseSlot,
  onDroneSlot,
  onTeleportToSlot,
  onRemoveSlot,
  onSetRefSlot,
  onChangeSlotColor,
  onChangeSlotModelOverride,
  onAddCameraKeyframe,
  onRemoveCameraKeyframe,
  onJumpCameraKeyframe,
  onClearCameraKeyframes,
  onToggleCameraPath,
  onChangeDroneVersion,
  onChangeDronePreset,
  onResetDroneNudge,
  onToggleRocketPov,
  onToggleRocketPovCue,
  onSetAllRocketPovCues,
  onJumpToSyncCue,
}) => {
  const [colorPickerSlot, setColorPickerSlot] = useState<number | null>(null);
  const [syncPickerOpen, setSyncPickerOpen] = useState(false);
  const [rosterCollapsed, setRosterCollapsed] = useState(false);
  const poolRef = useRef<BadgeDomEntry[]>(
    Array.from({ length: MAX_BADGE_POOL }, () => ({
      root: null,
      dot: null,
      name: null,
      gap: null,
      speed: null,
      dist: null,
      visible: false,
      lastColor: '',
      lastName: '',
      lastGap: '',
      lastGapPositive: false,
      lastSpeed: '',
      lastDist: '',
    })),
  );

  // Direct-DOM 60/144/240 FPS lockstep nametag sync (zero React re-renders per frame!)
  useEffect(() => {
    if (!renderer) return;
    const scaleStr = nametagScale !== 1 ? ` scale(${nametagScale.toFixed(2)})` : '';

    const handleFrame = (badges: ProjectedGhostBadge[]) => {
      const pool = poolRef.current;
      const count = showNametags ? Math.min(badges.length, MAX_BADGE_POOL) : 0;

      for (let i = 0; i < count; i++) {
        const b = badges[i];
        const entry = pool[i];
        const root = entry.root;
        if (!root) continue;

        if (!entry.visible) {
          root.style.display = 'block';
          entry.visible = true;
        }
        root.style.transform = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) translate(-50%, -100%)${scaleStr}`;

        if (entry.lastColor !== b.colorHex) {
          entry.lastColor = b.colorHex;
          root.style.borderColor = `${b.colorHex}99`;
          if (entry.dot) entry.dot.style.backgroundColor = b.colorHex;
        }
        if (entry.name && entry.lastName !== b.playerName) {
          entry.lastName = b.playerName;
          entry.name.textContent = b.playerName;
        }
        if (entry.gap) {
          const gapText =
            b.timeGapSec !== null
              ? b.timeGapSec >= 0
                ? `+${b.timeGapSec.toFixed(2)}s`
                : `${b.timeGapSec.toFixed(2)}s`
              : '';
          const gapPos = (b.timeGapSec ?? 0) > 0;
          if (entry.lastGap !== gapText || entry.lastGapPositive !== gapPos) {
            entry.lastGap = gapText;
            entry.lastGapPositive = gapPos;
            entry.gap.textContent = gapText;
            entry.gap.style.display = gapText ? '' : 'none';
            entry.gap.style.color = gapPos ? '#fb7185' : '#34d399';
          }
        }
        if (entry.speed) {
          const spdText = nametagCompact ? '' : `${b.horizontalSpeed} u/s`;
          if (entry.lastSpeed !== spdText) {
            entry.lastSpeed = spdText;
            entry.speed.textContent = spdText;
            entry.speed.style.display = spdText ? '' : 'none';
          }
        }
        if (entry.dist) {
          const distText = nametagCompact ? '' : `· ${b.distanceUnits}u`;
          if (entry.lastDist !== distText) {
            entry.lastDist = distText;
            entry.dist.textContent = distText;
            entry.dist.style.display = distText ? '' : 'none';
          }
        }
      }

      for (let i = count; i < MAX_BADGE_POOL; i++) {
        const entry = pool[i];
        if (entry.visible && entry.root) {
          entry.root.style.display = 'none';
          entry.visible = false;
        }
      }
    };

    renderer.setBadgeFrameListener(handleFrame);
    return () => {
      renderer.setBadgeFrameListener(null);
      for (const entry of poolRef.current) {
        if (entry.visible && entry.root) {
          entry.root.style.display = 'none';
          entry.visible = false;
        }
      }
    };
  }, [renderer, showNametags, nametagScale, nametagCompact]);

  const activeSlots = slotMetas
    .map((meta, idx) => (meta ? { idx, meta } : null))
    .filter((x): x is { idx: number; meta: RunMetadata } => x !== null);

  return (
    <>
      {/* 3D-Projected Floating Ghost Badges (GPU-composited every WebGL frame, zero lag!) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {Array.from({ length: MAX_BADGE_POOL }, (_, i) => (
          <div
            key={i}
            ref={(el) => {
              poolRef.current[i].root = el;
            }}
            style={{
              display: 'none',
              willChange: 'transform',
              transformOrigin: 'center bottom',
            }}
            className="absolute left-0 top-0 rounded-md border bg-zinc-950/88 px-2 py-0.5 text-[10px] shadow-lg whitespace-nowrap tabular-nums"
          >
            <div className="flex items-center gap-1.5">
              <span
                ref={(el) => {
                  poolRef.current[i].dot = el;
                }}
                className="inline-block h-2 w-2 shrink-0 rounded-full"
              />
              <span
                ref={(el) => {
                  poolRef.current[i].name = el;
                }}
                className="font-semibold text-zinc-100"
              />
              <span
                ref={(el) => {
                  poolRef.current[i].gap = el;
                }}
                className="font-mono font-bold"
              />
              <span
                ref={(el) => {
                  poolRef.current[i].speed = el;
                }}
                className="text-zinc-300"
              />
              <span
                ref={(el) => {
                  poolRef.current[i].dist = el;
                }}
                className="text-zinc-500"
              />
            </div>
          </div>
        ))}
      </div>

      {/* Top Player Telemetry Strip (in POV + Ghost & Shared Race) */}
      {(viewMode === 'pov-ghost' || viewMode === 'shared-world') && activeSlots.length > 0 && (
        <div className="pointer-events-none absolute inset-x-3 top-2.5 z-20 flex items-start justify-between gap-2">
          <div className="pointer-events-auto flex max-w-[calc(100%-220px)] flex-col items-start gap-1.5">
            {activeSlots.length > 4 && (
              <button
                type="button"
                onClick={() => setRosterCollapsed((p) => !p)}
                className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 shadow backdrop-blur hover:border-amber-500/50"
              >
                <span>
                  Runners ({activeSlots.length}/{MAX_RUN_SLOTS})
                </span>
                {rosterCollapsed ? (
                  <ChevronDown className="h-3 w-3 text-zinc-400" />
                ) : (
                  <ChevronUp className="h-3 w-3 text-zinc-400" />
                )}
              </button>
            )}
            {!rosterCollapsed && (
              <div
                className={`flex flex-wrap items-center gap-1.5 ${
                  activeSlots.length > 5
                    ? 'max-h-36 overflow-y-auto pr-1 pb-1'
                    : ''
                }`}
              >
                {activeSlots.map(({ idx, meta }) => {
              const color = slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];
              const st = states[idx];
              const gap = liveTimeGaps[idx];
              const isRef = idx === refSlot;
              const isPovActive = viewMode === 'pov-ghost' && idx === povSlot;
              const isChaseActive =
                viewMode === 'shared-world' &&
                sharedCameraMode === 'chase' &&
                idx === chaseSlot;
              const isDroneActive =
                viewMode === 'shared-world' &&
                sharedCameraMode === 'drone' &&
                idx === chaseSlot;
              const isFollowed = isPovActive || isChaseActive || isDroneActive;
              const inAir = st ? (st.flags & FLAG_ON_GROUND) === 0 : false;
              const crouching = st ? (st.flags & FLAG_DUCKING) !== 0 : false;
              const shooting = st ? (st.flags & FLAG_ATTACKING) !== 0 : false;
              const runSec = (relativeTick + (offsets[idx] ?? 0)) / tickRate;

              return (
                <div
                  key={meta.runId + '-' + idx}
                  style={{
                    borderColor: isFollowed ? color : `${color}55`,
                  }}
                  className={`relative flex flex-col rounded-lg border bg-zinc-950/85 px-2 py-1 text-xs shadow-lg backdrop-blur-sm transition ${
                    activeSlots.length > 5 ? 'min-w-[148px]' : 'min-w-[172px] px-2.5 py-1.5'
                  } ${
                    isFollowed ? 'ring-1 ring-white/25' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <button
                        type="button"
                        title={`Customize ${meta.playerName}'s color (chams, trail, tracers & nametag)`}
                        onClick={() =>
                          setColorPickerSlot((prev) => (prev === idx ? null : idx))
                        }
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-black text-zinc-950 ring-1 ring-white/20 hover:scale-110 transition"
                        style={{ backgroundColor: color }}
                      >
                        {idx + 1}
                      </button>
                      <span className="max-w-[92px] truncate font-semibold text-zinc-100">
                        {meta.playerName}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {isRef ? (
                        <span
                          title="Current Reference Run (all deltas compared to this runner)"
                          className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-300"
                        >
                          <Crown className="h-2.5 w-2.5" /> REF
                        </span>
                      ) : (
                        <>
                          {gap !== null && (
                            <span
                              className={`font-mono text-[11px] font-bold tabular-nums ${
                                gap <= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {gap >= 0 ? `+${gap.toFixed(2)}` : gap.toFixed(2)}
                            </span>
                          )}
                          <button
                            type="button"
                            title={`Set ${meta.playerName} as Reference Run (REF)`}
                            onClick={() => onSetRefSlot(idx)}
                            className="rounded p-0.5 text-zinc-500 hover:bg-amber-500/20 hover:text-amber-300 transition"
                          >
                            <Crown className="h-3 w-3" />
                          </button>
                        </>
                      )}

                      {/* Eye button ALWAYS enters First-Person POV of this runner */}
                      <button
                        type="button"
                        title={`First-Person POV: ${meta.playerName} (Key ${idx + 1})`}
                        onClick={() => onEnterPovSlot(idx)}
                        className={`rounded p-0.5 transition ${
                          isPovActive
                            ? 'bg-amber-500 text-zinc-950'
                            : 'text-zinc-400 hover:bg-zinc-800 hover:text-amber-300'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>

                      {/* Predictive Drone Follow button */}
                      <button
                        type="button"
                        title={`Predictive Drone Cam: ${meta.playerName}`}
                        onClick={() => onDroneSlot(idx)}
                        className={`rounded p-0.5 transition ${
                          isDroneActive
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'text-zinc-400 hover:bg-zinc-800 hover:text-emerald-300'
                        }`}
                      >
                        <Compass className="h-3.5 w-3.5" />
                      </button>

                      {/* Third-Person Chase button */}
                      <button
                        type="button"
                        title={`Third-Person Chase Cam: ${meta.playerName}`}
                        onClick={() => onChaseSlot(idx)}
                        className={`rounded p-0.5 transition ${
                          isChaseActive
                            ? 'bg-sky-500 text-zinc-950'
                            : 'text-zinc-400 hover:bg-zinc-800 hover:text-sky-300'
                        }`}
                      >
                        <Video className="h-3.5 w-3.5" />
                      </button>

                      {/* In Free-Cam, dedicated Teleport button to jump Free-Cam behind runner */}
                      {viewMode === 'shared-world' && sharedCameraMode === 'freecam' && (
                        <button
                          type="button"
                          title={`Teleport Free-Cam behind ${meta.playerName}`}
                          onClick={() => onTeleportToSlot(idx)}
                          className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-emerald-300"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {/* Allow removing any run and compacting remaining slots 1..N */}
                      <button
                        type="button"
                        title={`Remove ${meta.playerName}`}
                        onClick={() => onRemoveSlot(idx)}
                        className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Time & Speed */}
                  <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
                    <span className="font-mono text-sm font-bold leading-none text-zinc-50">
                      {formatRunTime(runSec)}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-zinc-200">
                      {st ? Math.round(st.horizontalSpeed) : 0} u/s
                    </span>
                  </div>

                  {/* Live AIR / CROUCH / SHOT Pills */}
                  <div className="mt-1 flex items-center gap-1">
                    <span
                      className={`rounded px-1 py-[1px] text-[9px] font-bold uppercase ${
                        inAir
                          ? 'bg-emerald-500/25 text-emerald-300'
                          : 'bg-zinc-900 text-zinc-600'
                      }`}
                    >
                      AIR
                    </span>
                    <span
                      className={`rounded px-1 py-[1px] text-[9px] font-bold uppercase ${
                        crouching
                          ? 'bg-amber-500/25 text-amber-300'
                          : 'bg-zinc-900 text-zinc-600'
                      }`}
                    >
                      CROUCH
                    </span>
                    <span
                      className={`rounded px-1 py-[1px] text-[9px] font-bold uppercase ${
                        shooting
                          ? 'bg-rose-500/35 text-rose-200'
                          : 'bg-zinc-900 text-zinc-600'
                      }`}
                    >
                      SHOT
                    </span>
                    <span className="ml-auto flex items-center gap-1 font-mono text-[9px] text-zinc-500">
                      {(slotModelOverrides[idx] ?? 'global') !== 'global' && (
                        <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1 py-[0.5px] font-sans text-[8px] font-semibold text-emerald-300">
                          {SLOT_MODEL_LABELS[slotModelOverrides[idx] ?? 'global']}
                        </span>
                      )}
                      {SLOT_LETTERS[idx]}
                    </span>
                  </div>

                  {/* Per-Runner Color & Player Model Popover */}
                  {colorPickerSlot === idx && (
                    <div className="absolute left-0 top-full z-40 mt-1.5 w-52 rounded-lg border border-zinc-700 bg-zinc-950/95 p-2.5 shadow-2xl">
                      <div className="mb-1.5 flex items-center justify-between text-[10px] text-zinc-400">
                        <span className="font-semibold text-zinc-200">
                          Runner {idx + 1} Style
                        </span>
                        <button
                          type="button"
                          onClick={() => setColorPickerSlot(null)}
                          className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {QUICK_COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw}
                            type="button"
                            onClick={() => onChangeSlotColor(idx, sw)}
                            style={{ backgroundColor: sw }}
                            className={`h-5 w-full rounded border transition hover:scale-105 ${
                              color.toLowerCase() === sw.toLowerCase()
                                ? 'border-white ring-1 ring-white'
                                : 'border-zinc-700'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-zinc-800 pt-1.5">
                        <label className="flex items-center gap-1.5 text-[10px] text-zinc-400 cursor-pointer">
                          <input
                            type="color"
                            value={color}
                            onChange={(e) => onChangeSlotColor(idx, e.target.value)}
                            className="h-5 w-7 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                          />
                          <span>Custom</span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlotColor(idx, SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length])
                          }
                          className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700"
                        >
                          Reset
                        </button>
                      </div>
                      <div className="mt-2 border-t border-zinc-800 pt-2">
                        <label className="mb-1 block text-[10px] font-medium text-zinc-400">
                          Player Model Override
                        </label>
                        <select
                          value={slotModelOverrides[idx] ?? 'global'}
                          onChange={(e) =>
                            onChangeSlotModelOverride(idx, e.target.value as SlotModelOverride)
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                        >
                          <option value="global">Inherit Global Setting</option>
                          <option value="standard">Standard TF2 (Opaque)</option>
                          <option value="normal">TF2 Ghost Tint</option>
                          <option value="xray">X-Ray Chams</option>
                          <option value="flat-glow">Solid Glow Chams</option>
                          <option value="xray-glow">X-Ray + Glow Chams</option>
                          <option value="silhouette">Fresnel Silhouette</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
              </div>
            )}
          </div>

          {/* Right Column: Camera Perspective Pill + Drone / Keyframe Path Dock */}
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-1.5">
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950/90 p-1 text-[11px] shadow-lg backdrop-blur">
              <button
                type="button"
                title="First-Person POV (Key C cycles camera)"
                onClick={() => onEnterPovSlot(povSlot)}
                className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${
                  viewMode === 'pov-ghost'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Eye className="h-3.5 w-3.5" /> POV
              </button>
              <button
                type="button"
                title="Predictive Wall-Aware Cinematic Drone Follow Cam (Key C cycles camera)"
                onClick={() => onSelectSharedCameraMode('drone')}
                className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${
                  viewMode === 'shared-world' && sharedCameraMode === 'drone'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Compass className="h-3.5 w-3.5" /> Drone
              </button>
              <button
                type="button"
                title="Third-Person Chase Cam (Key C cycles camera)"
                onClick={() => onSelectSharedCameraMode('chase')}
                className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${
                  viewMode === 'shared-world' && sharedCameraMode === 'chase'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Video className="h-3.5 w-3.5" /> Chase
              </button>
              <button
                type="button"
                title="Free-Fly Spectator Cam (Key C cycles camera)"
                onClick={() => onSelectSharedCameraMode('freecam')}
                className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${
                  viewMode === 'shared-world' && sharedCameraMode === 'freecam'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Navigation className="h-3.5 w-3.5" /> Free
              </button>
            </div>

            {/* Predictive Drone Camera Dock (Shared Race -> Drone Cam) */}
            {viewMode === 'shared-world' && sharedCameraMode === 'drone' && (() => {
              const followed = activeSlots.find(s=>s.idx === chaseSlot) ?? activeSlots[0];
              const disabledSet = new Set(rocketPovDisabledCues);
              const enabledCueCount = activeSyncRunId
                ? activeSyncCues.filter((c) => !disabledSet.has(`${activeSyncRunId}:${c.id}`)).length
                : 0;
              return (
                <div className="flex min-w-[248px] max-w-[300px] flex-col gap-1.5 rounded-lg border border-emerald-500/35 bg-zinc-950/92 p-2 text-[11px] shadow-lg backdrop-blur">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="flex items-center gap-1.5 whitespace-nowrap font-semibold text-emerald-300"
                      title={
                        droneMetrics
                          ? `Predictive BSP Drone (${droneVersion}) · Open ${droneMetrics.openPct.toFixed(1)}% · LOS ${droneMetrics.losPct.toFixed(1)}% · Full body in 16:9 plan samples ${droneMetrics.inFovPct.toFixed(1)}% (OOF: ${droneMetrics.outOfFovCount}) · Max ω ${droneMetrics.maxAngularVelDeg.toFixed(0)}°/s · ${droneMetrics.segmentCount} seg · solved in ${Math.round(droneMetrics.solveMs)}ms`
                          : 'Solving wall-aware predictive drone trajectory...'
                      }
                    >
                      {droneStatus === 'planning' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                          <span className="text-amber-200">Planning...</span>
                        </>
                      ) : (
                        <>
                          <Compass className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Auto Drone</span>
                        </>
                      )}
                    </span>

                    {/* Drone algorithm selector */}
                    <div className="flex items-center rounded border border-zinc-800 bg-zinc-900 p-0.5">
                      {(
                        [
                          ['v1', 'v1', 'Drone v1: Classic tight follow'],
                          [
                            'v2',
                            'v2',
                            'Drone v2: Predictive follow with checked wall clearance and full-body framing',
                          ],
                          ['v3', 'v3', 'Drone v3: Wall buffer, player distance zones and tunable shot angle'],
                        ] as [DroneVersion, string, string][]
                      ).map(([ver, label, tip]) => (
                        <button
                          key={ver}
                          type="button"
                          title={tip}
                          onClick={() => onChangeDroneVersion(ver)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold transition ${
                            droneVersion === ver
                              ? ver === 'v2'
                                ? 'bg-cyan-500/30 text-cyan-200'
                                : 'bg-emerald-500/30 text-emerald-200'
                              : 'text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {droneVersion === 'v3' && followed && <DroneV3Settings settings={settings} onChange={onSettings}
                    run={followed.meta} tick={followed.meta.runStartTick+relativeTick+(offsets[followed.idx] ?? 0)}/>}
                  {droneMetrics && droneStatus !== 'planning' && (
                    <div className="flex items-center gap-1 font-mono text-[9px]">
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                        Open {droneMetrics.openPct.toFixed(0)}%
                      </span>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                        LOS {Math.round(droneMetrics.losPct)}%
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          droneMetrics.outOfFovCount === 0
                            ? 'bg-cyan-500/15 text-cyan-300'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        FOV {droneMetrics.inFovPct.toFixed(1)}%
                        {droneMetrics.outOfFovCount > 0
                          ? ` (${droneMetrics.outOfFovCount} oof)`
                          : ''}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-1">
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
                          onClick={() => onChangeDronePreset(preset)}
                          className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition ${
                            dronePreset === preset
                              ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-200'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {droneHasNudge && (
                      <button
                        type="button"
                        title="Reset manual orbit / zoom nudge back to automatic drone framing"
                        onClick={onResetDroneNudge}
                        className="flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 hover:bg-amber-500/25"
                      >
                        <RotateCcw className="h-2.5 w-2.5" /> Reset
                      </button>
                    )}
                  </div>

                  {/* Cinematic Sync / Prespeed Rocket POV Toggle + Picker */}
                  <div className="border-t border-zinc-800/90 pt-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        title="Mostly-static Rocket POV during selected Prespeeds & Syncs, transitioning smoothly back to Drone follow"
                        onClick={() => onToggleRocketPov(!rocketPovEnabled)}
                        className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition ${
                          rocketPovEnabled
                            ? 'border-fuchsia-400/70 bg-fuchsia-500/25 text-fuchsia-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Rocket className="h-3 w-3" />
                        <span>Rocket POV</span>
                        {rocketPovActive && (
                          <span className="ml-0.5 rounded bg-fuchsia-500 px-1 text-[8px] font-black text-zinc-950 animate-pulse">
                            LIVE
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={activeSyncCues.length === 0}
                        onClick={() => setSyncPickerOpen((v) => !v)}
                        title={
                          activeSyncCues.length === 0
                            ? 'No prespeeds or sync rockets detected in this run'
                            : 'Choose which prespeeds & syncs trigger Rocket POV'
                        }
                        className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-fuchsia-500/40 hover:text-fuchsia-200 disabled:opacity-40"
                      >
                        <span className="font-mono">
                          {activeSyncCues.length > 0
                            ? `${enabledCueCount}/${activeSyncCues.length} syncs`
                            : '0 syncs'}
                        </span>
                        {syncPickerOpen ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    </div>

                    {rocketPovEnabled && (
                      <label className="mt-1 flex items-center justify-between gap-2 text-[10px] text-zinc-300">
                        Rocket POV framing
                        <select className="rounded border border-zinc-800 bg-zinc-900 px-1"
                          value={rocketPovFraming}
                          onChange={(e) => onRocketPovFramingChange(e.target.value === 'wide' ? 'wide' : 'classic')}>
                          <option value="classic">Original</option>
                          <option value="wide">Wide</option>
                        </select>
                      </label>
                    )}

                    {syncPickerOpen && activeSyncCues.length > 0 && activeSyncRunId && (
                      <div className="mt-1.5 space-y-1 rounded border border-zinc-800 bg-zinc-900/80 p-1.5">
                        <div className="flex items-center justify-between text-[9px] text-zinc-400">
                          <span>Pick syncs / prespeeds:</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onSetAllRocketPovCues(activeSyncRunId, activeSyncCues, true)
                              }
                              className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-200 hover:bg-zinc-700"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSetAllRocketPovCues(activeSyncRunId, activeSyncCues, false)
                              }
                              className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-400 hover:bg-zinc-700"
                            >
                              None
                            </button>
                          </div>
                        </div>
                        <div className="max-h-36 space-y-0.5 overflow-y-auto pr-0.5">
                          {activeSyncCues.map((cue) => {
                            const key = `${activeSyncRunId}:${cue.id}`;
                            const checked = !disabledSet.has(key);
                            return (
                              <div
                                key={cue.id}
                                className="flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-zinc-800/80"
                              >
                                <label className="flex min-w-0 flex-1 items-center gap-1.5 cursor-pointer text-[10px]">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => onToggleRocketPovCue(key)}
                                  />
                                  <span
                                    className={`truncate ${
                                      cue.kind === 'prespeed'
                                        ? 'text-amber-300'
                                        : 'text-fuchsia-200'
                                    }`}
                                  >
                                    {cue.label}
                                  </span>
                                </label>
                                <button
                                  type="button"
                                  title="Jump timeline right before this sync/prespeed"
                                  onClick={() => onJumpToSyncCue(cue)}
                                  className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300 hover:bg-fuchsia-500/30 hover:text-fuchsia-100"
                                >
                                  Go
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Cinematic Freecam Keyframe Path Dock (Shared Race -> Free Cam) */}
            {viewMode === 'shared-world' && sharedCameraMode === 'freecam' && (
              <div className="flex max-w-[300px] flex-col gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 p-2 text-[11px] shadow-lg backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 font-semibold text-fuchsia-300">
                    <Clapperboard className="h-3.5 w-3.5" />
                    Cam Path
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Drop camera keyframe at current timestamp & pose (Key K)"
                      onClick={onAddCameraKeyframe}
                      className="flex items-center gap-0.5 rounded bg-fuchsia-500/20 border border-fuchsia-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/35"
                    >
                      <Plus className="h-3 w-3" /> Key (K)
                    </button>
                    <button
                      type="button"
                      disabled={cameraKeyframes.length < 2}
                      title={
                        cameraKeyframes.length < 2
                          ? 'Drop at least 2 keyframes to play smooth fly-through path'
                          : cameraPathActive
                            ? 'Stop following camera path'
                            : 'Fly smoothly along keyframe path during playback & clip recording'
                      }
                      onClick={() => onToggleCameraPath(!cameraPathActive)}
                      className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold transition disabled:opacity-35 ${
                        cameraPathActive
                          ? 'bg-fuchsia-500 text-zinc-950'
                          : 'border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                      }`}
                    >
                      {cameraPathActive ? (
                        <>
                          <Square className="h-2.5 w-2.5 fill-current" /> Active
                        </>
                      ) : (
                        <>
                          <Play className="h-2.5 w-2.5 fill-current" /> Play Path
                        </>
                      )}
                    </button>
                    {cameraKeyframes.length > 0 && (
                      <button
                        type="button"
                        title="Clear all camera keyframes"
                        onClick={onClearCameraKeyframes}
                        className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {cameraKeyframes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {cameraKeyframes.map((kf, kIdx) => (
                      <span
                        key={kf.id}
                        className="inline-flex items-center gap-1 rounded border border-fuchsia-500/35 bg-fuchsia-950/40 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-200"
                      >
                        <button
                          type="button"
                          title={`Jump to Keyframe ${kIdx + 1} (${formatRunTime(kf.relTick / tickRate)})`}
                          onClick={() => onJumpCameraKeyframe(kf.id)}
                          className="hover:underline"
                        >
                          K{kIdx + 1} {formatRunTime(kf.relTick / tickRate)}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveCameraKeyframe(kf.id)}
                          className="text-fuchsia-400/70 hover:text-rose-300"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Sync-Rocket / Wallpogo / C-Tap Shot Cadence Overlay Pill */}
      {recentShotEvent && (
        <div className="pointer-events-none absolute bottom-12 left-3 z-20 rounded-lg border border-zinc-800/90 bg-zinc-950/88 px-3 py-1.5 text-[11px] shadow-xl tabular-nums">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  slotColors[recentShotSlot] ?? SLOT_CSS_HEX[recentShotSlot % SLOT_CSS_HEX.length],
              }}
            />
            <span className="font-mono font-bold text-zinc-100">
              Shot #{recentShotEvent.index}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-[1px] text-[9px] font-bold uppercase ${tagBadgeClass(
                recentShotEvent.tag,
              )}`}
            >
              {recentShotEvent.tag === 'SYNC' && <Zap className="h-2.5 w-2.5" />}
              {recentShotEvent.tag}
            </span>
            {recentShotEvent.syncSpreadMs !== null && (
              <span className="font-mono font-bold text-fuchsia-300">
                Sync Δ{recentShotEvent.syncSpreadTicks}t ({recentShotEvent.syncSpreadMs}ms)
              </span>
            )}
            {recentShotEvent.deltaPrevTicks !== null && (
              <span className="font-mono text-zinc-300">
                Prev Δ{recentShotEvent.deltaPrevTicks}t ({recentShotEvent.deltaPrevMs}ms)
              </span>
            )}
            {recentShotEvent.flightMs !== null && (
              <span className="font-mono text-zinc-400">
                Flight {recentShotEvent.flightMs}ms
              </span>
            )}
            <span
              className={`font-mono font-semibold ${
                recentShotEvent.speedGain >= 100
                  ? 'text-emerald-400'
                  : recentShotEvent.speedGain < -40
                    ? 'text-rose-400'
                    : 'text-zinc-300'
              }`}
            >
              {recentShotEvent.speedGain >= 0
                ? `+${recentShotEvent.speedGain}`
                : recentShotEvent.speedGain}{' '}
              u/s
            </span>
            <span className="font-mono text-zinc-500">Pitch {recentShotEvent.eyePitch}°</span>
          </div>
        </div>
      )}

      {/* Bottom Camera Controls Hint in Shared World */}
      {viewMode === 'shared-world' && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-zinc-800/90 bg-zinc-950/85 px-3.5 py-1 text-[11px] text-zinc-300 shadow-lg backdrop-blur">
          {sharedCameraMode === 'freecam' ? (
            cameraPathActive ? (
              <span className="flex items-center gap-2 text-fuchsia-200">
                <Clapperboard className="h-3.5 w-3.5 text-fuchsia-400" />
                <span>
                  Playing smooth cinematic camera path ({cameraKeyframes.length} keyframes) · Click{' '}
                  <b>Active</b> to resume Free-Cam
                </span>
              </span>
            ) : pointerLocked ? (
              <span className="flex items-center gap-2">
                <Crosshair className="h-3.5 w-3.5 text-amber-400" />
                <span>
                  <b>WASD</b> Fly · <b>Space/Ctrl</b> Up/Down · <b>Shift</b> Fast · <b>K</b> Drop
                  Cam Key · <b>Scroll</b> Speed ({freeCamSpeed} u/s) · <b>Esc</b> Unlock
                </span>
              </span>
            ) : (
              <span>
                Click viewport to fly · <b>K</b> Drop Cam Keyframe · <b>X</b> X-Ray · <b>1–5</b>{' '}
                POV · <b>C</b> Cycle Cam{trailsActive ? ' · Click 3D trail to seek' : ''}
              </span>
            )
          ) : sharedCameraMode === 'drone' ? (
            <span>
              <b className="text-emerald-300">Predictive Drone Cam</b> · Drag to nudge orbit ·
              Scroll distance · <b>1–5</b> Switch runner · <b>C</b> Cycle Cam
              {trailsActive ? ' · Click 3D trail to seek' : ''}
            </span>
          ) : (
            <span>
              Drag to orbit Chase Cam · Scroll to zoom · <b>X</b> X-Ray · <b>1–5</b> Switch runner ·{' '}
              <b>C</b> Cycle Cam{trailsActive ? ' · Click 3D trail to seek' : ''}
            </span>
          )}
        </div>
      )}
    </>
  );
};
