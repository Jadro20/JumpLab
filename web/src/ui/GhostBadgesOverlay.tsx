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
  MapPin,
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
import { DroneV4Controls } from './DroneV4Controls';
import { DronePathStyleControls, DronePinsEditor } from './DronePinsEditor';
import type { DronePin } from '../engine/DroneV3';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { CameraKeyframe } from '../engine/CameraPath';
import { DronePlanMetrics, DronePreset, DroneVersion } from '../engine/DroneCamera';
import { MAX_RUN_SLOTS } from '../engine/MasterClock';
import { ShotCadenceEvent, ShotTechniqueTag, SyncCameraCue } from '../engine/RunAnalytics';
import {
  FLAG_ATTACKING,
  FLAG_DUCKING,
  FLAG_IN_WATER,
  FLAG_ON_GROUND,
  RunMetadata,
  SampledPlayerState,
} from '../engine/RunTrack';
import type { SampledTelemetry } from '../engine/JumpTelemetry';
import {
  DualPovRenderer,
  ProjectedGhostBadge,
  SharedCameraMode,
  SLOT_LETTERS,
  SlotModelOverride,
  ViewMode,
} from '../modes/DualPovRenderer';
import {
  CHAMS_CATEGORIES,
  CHAMS_STYLE_CATALOG,
  getChamsStyleDef,
} from '../render/ChamsStyles';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import { getHudAnchorStyle, type JumpHudConfig } from '../engine/JumpHudConfig';
import { formatRunTime, HudDragBox, PovVitalsPill } from './JumpHud';
import { JumpInputKeys } from './JumpInputKeys';
import { SpeedoHeighto } from './SpeedoHeighto';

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
  cachedW: number;
  cachedH: number;
  sizeDirty: boolean;
}

function getSlotModelShortLabel(ov: SlotModelOverride): string {
  if (ov === 'global') return 'Global';
  if (ov === 'silhouette') return 'Silh.';
  if (ov === 'xray') return 'X-Ray';
  if (ov === 'xray-glow') return 'X+Glow';
  return getChamsStyleDef(ov).shortLabel;
}

interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ShotCadencePillProps {
  event: ShotCadenceEvent;
  slotIndex: number;
  slotColors: string[];
  className?: string;
}

export const ShotCadencePill: React.FC<ShotCadencePillProps> = ({
  event,
  slotIndex,
  slotColors,
  className = '',
}) => (
  <div
    data-hud-panel="shot-cadence"
    className={`pointer-events-none max-w-full rounded-lg border border-zinc-800/90 bg-zinc-950/88 px-3 py-1.5 text-[11px] shadow-xl tabular-nums ${className}`}
  >
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{
          backgroundColor: slotColors[slotIndex] ?? SLOT_CSS_HEX[slotIndex % SLOT_CSS_HEX.length],
        }}
      />
      <span className="font-mono font-bold text-zinc-100">Shot #{event.index}</span>
      <span
        className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-[1px] text-[9px] font-bold uppercase ${tagBadgeClass(
          event.tag,
        )}`}
      >
        {event.tag === 'SYNC' && <Zap className="h-2.5 w-2.5" />}
        {event.tag}
      </span>
      {event.syncSpreadMs !== null && (
        <span className="font-mono font-bold text-fuchsia-300">
          Sync Δ{event.syncSpreadTicks}t ({event.syncSpreadMs}ms)
        </span>
      )}
      {event.deltaPrevTicks !== null && (
        <span className="font-mono text-zinc-300">
          Prev Δ{event.deltaPrevTicks}t ({event.deltaPrevMs}ms)
        </span>
      )}
      {event.flightMs !== null && (
        <span className="font-mono text-zinc-400">Flight {event.flightMs}ms</span>
      )}
      <span
        className={`font-mono font-semibold ${
          event.speedGain >= 100
            ? 'text-emerald-400'
            : event.speedGain < -40
              ? 'text-rose-400'
              : 'text-zinc-300'
        }`}
      >
        {event.speedGain >= 0 ? `+${event.speedGain}` : event.speedGain} u/s
      </span>
      <span className="font-mono text-zinc-500">Pitch {event.eyePitch}°</span>
    </div>
  </div>
);

interface GhostBadges3DLayerProps {
  renderer: DualPovRenderer | null;
  showNametags: boolean;
  nametagScale: number;
  nametagCompact: boolean;
  syncLabActive?: boolean;
  selectedSyncSlot?: number | null;
  onSelectSyncSlot?: (slotIndex: number) => void;
}

/**
 * Full-bleed 3D-projected floating ghost nametags (z-10, directly over the WebGL canvas).
 * Clamps tags cleanly inside the viewport bounds and hides tags that would intersect
 * any active `[data-hud-panel]` overlay so badges never clip off-screen or overlap HUDs.
 */
export const GhostBadges3DLayer: React.FC<GhostBadges3DLayerProps> = ({
  renderer,
  showNametags,
  nametagScale,
  nametagCompact,
  syncLabActive = false,
  selectedSyncSlot = null,
  onSelectSyncSlot,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hudRectsRef = useRef<RectBox[]>([]);
  const slotByPoolIdxRef = useRef<number[]>(new Array(MAX_BADGE_POOL).fill(-1));
  const selectedSyncSlotRef = useRef<number | null>(selectedSyncSlot);
  selectedSyncSlotRef.current = selectedSyncSlot;
  const syncLabActiveRef = useRef<boolean>(syncLabActive);
  syncLabActiveRef.current = syncLabActive;
  const onSelectSyncSlotRef = useRef(onSelectSyncSlot);
  onSelectSyncSlotRef.current = onSelectSyncSlot;
  const containerSizeRef = useRef<{ left: number; top: number; width: number; height: number }>({
    left: 0,
    top: 0,
    width: 1280,
    height: 600,
  });
  const lastMeasureMsRef = useRef<number>(0);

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
      cachedW: 120,
      cachedH: 22,
      sizeDirty: true,
    })),
  );

  // Direct-DOM 60/144/240 FPS lockstep nametag sync (zero React re-renders per frame!)
  useEffect(() => {
    if (!renderer) return;
    const scaleVal = nametagScale || 1;
    const scaleStr = scaleVal !== 1 ? ` scale(${scaleVal.toFixed(2)})` : '';

    const refreshHudRects = () => {
      const container = containerRef.current;
      if (!container) return;
      const cRect = container.getBoundingClientRect();
      containerSizeRef.current = {
        left: cRect.left,
        top: cRect.top,
        width: cRect.width,
        height: cRect.height,
      };
      const parent = container.parentElement ?? document;
      const nodes = parent.querySelectorAll<HTMLElement>('[data-hud-panel]');
      const boxes: RectBox[] = [];
      for (let i = 0; i < nodes.length; i++) {
        const r = nodes[i].getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        boxes.push({
          left: r.left - cRect.left - 4,
          top: r.top - cRect.top - 4,
          right: r.right - cRect.left + 4,
          bottom: r.bottom - cRect.top + 4,
        });
      }
      hudRectsRef.current = boxes;
    };

    const onResize = () => {
      lastMeasureMsRef.current = 0;
    };
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(onResize);
      ro.observe(containerRef.current);
    }

    const handleFrame = (badges: ProjectedGhostBadge[]) => {
      const pool = poolRef.current;
      const count = showNametags ? Math.min(badges.length, MAX_BADGE_POOL) : 0;

      const now = performance.now();
      if (count > 0 && now - lastMeasureMsRef.current > 180) {
        lastMeasureMsRef.current = now;
        refreshHudRects();
      }

      const { width: viewW, height: viewH } = containerSizeRef.current;
      const hudBoxes = hudRectsRef.current;

      for (let i = 0; i < count; i++) {
        const b = badges[i];
        const entry = pool[i];
        const root = entry.root;
        if (!root) continue;

        slotByPoolIdxRef.current[i] = b.slotIndex;
        const isSyncSelected = syncLabActiveRef.current && selectedSyncSlotRef.current === b.slotIndex;
        const desiredBorder = isSyncSelected ? '#22d3ee' : `${b.colorHex}99`;
        const desiredShadow = isSyncSelected
          ? '0 0 0 1.5px rgba(34,211,238,0.85), 0 0 12px rgba(34,211,238,0.45)'
          : '';
        if (root.style.boxShadow !== desiredShadow) {
          root.style.boxShadow = desiredShadow;
        }
        if (entry.lastColor !== desiredBorder) {
          entry.lastColor = desiredBorder;
          root.style.borderColor = desiredBorder;
          if (entry.dot) entry.dot.style.backgroundColor = b.colorHex;
        }
        if (entry.name && entry.lastName !== b.playerName) {
          entry.lastName = b.playerName;
          entry.name.textContent = b.playerName;
          entry.sizeDirty = true;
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
            entry.sizeDirty = true;
          }
        }
        if (entry.speed) {
          const spdText = nametagCompact ? '' : `${b.horizontalSpeed} u/s`;
          if (entry.lastSpeed !== spdText) {
            entry.lastSpeed = spdText;
            entry.speed.textContent = spdText;
            entry.speed.style.display = spdText ? '' : 'none';
            entry.sizeDirty = true;
          }
        }
        if (entry.dist) {
          const distText = nametagCompact ? '' : `· ${b.distanceUnits}u`;
          if (entry.lastDist !== distText) {
            entry.lastDist = distText;
            entry.dist.textContent = distText;
            entry.dist.style.display = distText ? '' : 'none';
            entry.sizeDirty = true;
          }
        }

        // Measure once when text changes (never every frame)
        if (entry.sizeDirty) {
          if (!entry.visible) {
            root.style.visibility = 'hidden';
            root.style.display = 'block';
          }
          const w = root.offsetWidth * scaleVal;
          const h = root.offsetHeight * scaleVal;
          if (w > 0 && h > 0) {
            entry.cachedW = w;
            entry.cachedH = h;
            entry.sizeDirty = false;
          }
          if (!entry.visible) {
            root.style.display = 'none';
            root.style.visibility = '';
          }
        }

        const halfW = entry.cachedW * 0.5;
        const badgeH = entry.cachedH;

        // Skip badges projected completely outside the viewport
        if (b.x < -halfW || b.x > viewW + halfW || b.y < 0 || b.y > viewH + badgeH) {
          if (entry.visible) {
            root.style.display = 'none';
            entry.visible = false;
          }
          continue;
        }

        // Clamp cleanly inside viewport margins so badges never clip at viewport edges
        const minX = halfW + 6;
        const maxX = Math.max(minX, viewW - halfW - 6);
        const minY = badgeH + 6;
        const maxY = Math.max(minY, viewH - 6);
        const cx = Math.min(maxX, Math.max(minX, b.x));
        const cy = Math.min(maxY, Math.max(minY, b.y));

        const left = cx - halfW;
        const right = cx + halfW;
        const top = cy - badgeH;
        const bottom = cy;

        // Hide badge cleanly while occluded behind any active HUD panel / drawer
        let occluded = false;
        for (let hIdx = 0; hIdx < hudBoxes.length; hIdx++) {
          const box = hudBoxes[hIdx];
          if (left < box.right && right > box.left && top < box.bottom && bottom > box.top) {
            occluded = true;
            break;
          }
        }

        if (occluded) {
          if (entry.visible) {
            root.style.display = 'none';
            entry.visible = false;
          }
          continue;
        }

        if (!entry.visible) {
          root.style.display = 'block';
          entry.visible = true;
        }
        root.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -100%)${scaleStr}`;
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
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      renderer.setBadgeFrameListener(null);
      for (const entry of poolRef.current) {
        if (entry.visible && entry.root) {
          entry.root.style.display = 'none';
          entry.visible = false;
        }
      }
    };
  }, [renderer, showNametags, nametagScale, nametagCompact]);

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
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
          onClick={
            syncLabActive
              ? (e) => {
                  e.stopPropagation();
                  const sIdx = slotByPoolIdxRef.current[i];
                  if (sIdx >= 0) onSelectSyncSlotRef.current?.(sIdx);
                }
              : undefined
          }
          title={syncLabActive ? 'Click to select this runner in Sync Lab' : undefined}
          className={`absolute left-0 top-0 rounded-md border bg-zinc-950/88 px-2 py-0.5 text-[10px] shadow-lg whitespace-nowrap tabular-nums ${
            syncLabActive ? 'pointer-events-auto cursor-pointer hover:bg-zinc-900' : ''
          }`}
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
  );
};

interface GhostBadgesOverlayProps {
  viewMode: ViewMode;
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  slotModelOverrides: SlotModelOverride[];
  refSlot: number;
  states: SampledPlayerState[];
  telemetry?: SampledTelemetry[];
  liveTimeGaps: (number | null)[];
  relativeTick: number;
  offsets: number[];
  tickRate: number;
  povSlot: number;
  sharedCameraMode: SharedCameraMode;
  chaseSlot: number;
  dronePartner: number;
  pointerLocked: boolean;
  freeCamSpeed: number;
  trailsActive: boolean;
  cameraKeyframes: CameraKeyframe[];
  cameraPathActive: boolean;
  recentShotEvent: ShotCadenceEvent | null;
  recentShotSlot: number;
  toastNode?: React.ReactNode;
  settings: ViewerSettings;
  onSettings: (update: Partial<ViewerSettings>) => void;
  hudDragMode?: boolean;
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
  onOpenDirector?: () => void;
  onCaptureCameraPos?: () => [number, number, number] | null;
  onJumpToDronePin?: (pin: DronePin, runStartTick: number, slotIndex: number) => void;
  onPreviewDronePin?: (pin: DronePin, runStartTick: number, slotIndex: number) => void;
  onStartFlyPlacePin?: () => void;
}

export const GhostBadgesOverlay: React.FC<GhostBadgesOverlayProps> = ({
  viewMode,
  slotMetas,
  slotColors,
  slotModelOverrides,
  refSlot,
  states,
  telemetry = [],
  liveTimeGaps,
  relativeTick,
  offsets,
  tickRate,
  povSlot,
  sharedCameraMode,
  chaseSlot,
  dronePartner,
  pointerLocked,
  freeCamSpeed,
  trailsActive,
  cameraKeyframes,
  cameraPathActive,
  recentShotEvent,
  recentShotSlot,
  toastNode,
  settings,
  onSettings,
  hudDragMode = false,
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
  onOpenDirector,
  onCaptureCameraPos,
  onJumpToDronePin,
  onPreviewDronePin,
  onStartFlyPlacePin,
}) => {
  const [colorPickerSlot, setColorPickerSlot] = useState<number | null>(null);
  const [syncPickerOpen, setSyncPickerOpen] = useState(false);
  const [rosterCollapsed, setRosterCollapsed] = useState(false);
  const [droneV3Open, setDroneV3Open] = useState(false);

  // Clear color picker if its runner slot was removed
  useEffect(() => {
    if (colorPickerSlot !== null && !slotMetas[colorPickerSlot]) {
      setColorPickerSlot(null);
    }
  }, [colorPickerSlot, slotMetas]);

  // Reset Drone v3 width state when leaving Drone v3
  useEffect(() => {
    if (viewMode !== 'shared-world' || sharedCameraMode !== 'drone' || droneVersion !== 'v3') {
      setDroneV3Open(false);
    }
  }, [viewMode, sharedCameraMode, droneVersion]);

  // Close color picker on Escape
  useEffect(() => {
    if (colorPickerSlot === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setColorPickerSlot(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [colorPickerSlot]);

  if (viewMode !== 'pov-ghost' && viewMode !== 'shared-world') {
    return null;
  }

  const activeSlots = slotMetas
    .map((meta, idx) => (meta ? { idx, meta } : null))
    .filter((x): x is { idx: number; meta: RunMetadata } => x !== null);

  const selectedStyleEntry =
    colorPickerSlot !== null ? activeSlots.find((s) => s.idx === colorPickerSlot) ?? null : null;

  const rosterMaxHeightClass =
    viewMode === 'pov-ghost'
      ? selectedStyleEntry
        ? 'max-h-[120px]'
        : 'max-h-[152px]'
      : selectedStyleEntry
        ? 'max-h-[144px]'
        : 'max-h-[176px]';

  return (
    <div className="pointer-events-none flex h-full w-full flex-col justify-between gap-2 overflow-hidden p-2.5">
      {/* TOP ROW: Left Rail (Runner Roster + In-Flow Style Picker) & Right Rail (Camera Pill + Auto Drone / Cam Path) */}
      {activeSlots.length > 0 ? (
        <div className="flex min-h-0 flex-1 items-start justify-between gap-2.5 overflow-hidden">
          {/* Left Rail */}
          <div className="flex max-h-full min-h-0 min-w-0 flex-1 flex-col items-start gap-1.5 overflow-hidden">
            {activeSlots.length > 4 && (
              <button
                type="button"
                data-hud-panel="roster-toggle"
                onClick={() => setRosterCollapsed((p) => !p)}
                className="pointer-events-auto flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 shadow backdrop-blur hover:border-amber-500/50"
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
                className={`pointer-events-auto flex w-full flex-wrap items-start gap-1.5 overflow-y-auto pr-1 pb-0.5 ${rosterMaxHeightClass}`}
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
                      data-hud-panel={`runner-card-${idx}`}
                      style={{
                        borderColor: isFollowed ? color : `${color}55`,
                      }}
                      className={`relative flex flex-col rounded-lg border bg-zinc-950/85 px-2 py-1 text-xs shadow-lg backdrop-blur-sm transition ${
                        activeSlots.length > 5 ? 'min-w-[148px]' : 'min-w-[168px] px-2.5 py-1.5'
                      } ${isFollowed ? 'ring-1 ring-white/25' : ''} ${
                        colorPickerSlot === idx ? 'ring-1 ring-amber-400/70' : ''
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
                              {getSlotModelShortLabel(slotModelOverrides[idx] ?? 'global')}
                            </span>
                          )}
                          {SLOT_LETTERS[idx]}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* In-Flow Per-Runner Color & Player Model Style Panel (NEVER clipped by roster scroll container!) */}
            {selectedStyleEntry && (() => {
              const { idx, meta } = selectedStyleEntry;
              const color = slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];
              return (
                <div
                  data-hud-panel="runner-style-picker"
                  className="pointer-events-auto w-60 max-w-full shrink-0 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950/95 p-2.5 shadow-2xl backdrop-blur"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                    <span className="truncate font-semibold text-zinc-200">
                      Runner {idx + 1} · {meta.playerName} Style
                    </span>
                    <button
                      type="button"
                      aria-label="Close runner style picker"
                      onClick={() => setColorPickerSlot(null)}
                      className="shrink-0 rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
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
                    <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-zinc-400">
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
                      <option value="silhouette">Classic Silhouette</option>
                      {CHAMS_CATEGORIES.map((cat) => (
                        <optgroup key={cat.id} label={cat.label}>
                          {CHAMS_STYLE_CATALOG.filter((s) => s.category === cat.id).map((style) => (
                            <option key={style.id} value={style.id}>
                              {style.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {(slotModelOverrides[idx] === 'xray' ||
                        slotModelOverrides[idx] === 'flat-glow' ||
                        slotModelOverrides[idx] === 'xray-glow') && (
                        <optgroup label="Legacy">
                          <option value={slotModelOverrides[idx]}>
                            {getSlotModelShortLabel(slotModelOverrides[idx])} (Legacy)
                          </option>
                        </optgroup>
                      )}
                    </select>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Right Rail: Camera Perspective Pill + Bounded Scrollable Drone / Keyframe Path Dock */}
          <div className="flex max-h-full min-h-0 shrink-0 flex-col items-end gap-1.5 overflow-hidden">
            <div
              data-hud-panel="camera-pill"
              className="pointer-events-auto flex shrink-0 items-center rounded-lg border border-zinc-800 bg-zinc-950/90 p-1 text-[11px] shadow-lg backdrop-blur"
            >
              <button
                type="button"
                title="First-Person POV (Key C cycles camera)"
                onClick={() => onEnterPovSlot(povSlot)}
                className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 font-semibold ${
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
                className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 font-semibold ${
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
                className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 font-semibold ${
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
                className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 font-semibold ${
                  viewMode === 'shared-world' && sharedCameraMode === 'freecam'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Navigation className="h-3.5 w-3.5" /> Free
              </button>
              {onOpenDirector && (
                <button
                  type="button"
                  title="Open Cinematics Director (3D Keyframe Paths, Speed Ramps, Bake Auto Drone)"
                  onClick={onOpenDirector}
                  className="flex items-center gap-1 whitespace-nowrap rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 font-semibold text-amber-300 hover:bg-amber-500/30"
                >
                  <MapPin className="h-3.5 w-3.5" /> Drone Studio
                </button>
              )}
            </div>

            {/* Predictive Drone Camera Dock (Shared Race -> Drone Cam) */}
            {viewMode === 'shared-world' &&
              sharedCameraMode === 'drone' &&
              (() => {
                const followed = activeSlots.find((s) => s.idx === chaseSlot) ?? activeSlots[0];
                const disabledSet = new Set(rocketPovDisabledCues);
                const enabledCueCount = activeSyncRunId
                  ? activeSyncCues.filter((c) => !disabledSet.has(`${activeSyncRunId}:${c.id}`))
                      .length
                  : 0;
                return (
                  <div
                    data-hud-panel="auto-drone"
                    className={`pointer-events-auto flex min-h-0 flex-col gap-1.5 overflow-y-auto rounded-lg border border-emerald-500/35 bg-zinc-950/92 p-2 text-[11px] shadow-lg backdrop-blur transition-[width] ${
                      droneV3Open ? 'w-[324px]' : 'w-[268px]'
                    }`}
                  >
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
                            [
                              'v3',
                              'v3',
                              'Drone v3: Wall buffer, player distance zones and tunable shot angle',
                            ],
                            ['v4', 'v4', 'Drone v4 · Follow a player or the race leader, with optional two-runner framing'],
                          ] as [DroneVersion, string, string][]
                        ).map(([ver, label, tip]) => (
                          <button
                            key={ver}
                            type="button"
                            title={tip}
                            onClick={() => onChangeDroneVersion(ver)}
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold transition ${
                              droneVersion === ver
                                ? 'bg-emerald-500/30 text-emerald-200'
                                : 'text-zinc-500 hover:text-zinc-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Always-visible 1-click Guided Drone action strip (no buried dropdowns!) */}
                    {followed && (
                      <div className="flex items-center gap-1">
                        {onStartFlyPlacePin && (
                          <button
                            type="button"
                            onClick={onStartFlyPlacePin}
                            title="Pause here, spawn Free Cam at drone's exact spot, fly to angle & press P to drop + auto-preview"
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                          >
                            <MapPin className="h-3 w-3" />
                            Pin Spot (P)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSettings({ showDroneV3Path: !settings.showDroneV3Path })}
                          title="Toggle thick 3D planned drone trajectory ribbon"
                          className={
                            settings.showDroneV3Path
                              ? 'rounded border border-cyan-400/50 bg-cyan-500/20 px-1.5 py-1 text-[10px] font-semibold text-cyan-200'
                              : 'rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[10px] text-zinc-300 hover:border-zinc-500'
                          }
                        >
                          Path
                        </button>
                        {onOpenDirector && (
                          <button
                            type="button"
                            onClick={onOpenDirector}
                            title="Open persistent Drone Studio panel (Pins, Path styling, Angles, Keyframes & Speed Ramp)"
                            className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[10px] font-semibold text-zinc-200 hover:border-amber-500/50 hover:text-amber-200"
                          >
                            Studio
                            {(settings.dronePins[followed.meta.runId]?.length ?? 0) > 0
                              ? ` (${settings.dronePins[followed.meta.runId].length})`
                              : ''}
                          </button>
                        )}
                      </div>
                    )}

                    {droneVersion === 'v4' && (
                      <DroneV4Controls
                        settings={settings}
                        onChange={onSettings}
                        runner={followed?.meta.playerName}
                        partner={slotMetas[dronePartner]?.playerName}
                        solo={activeSlots.filter(s => s.meta.zoneType === followed?.meta.zoneType &&
                          s.meta.zoneIndex === followed?.meta.zoneIndex).length < 2}
                        run={followed?.meta}
                        tick={
                          followed
                            ? followed.meta.runStartTick + relativeTick + (offsets[followed.idx] ?? 0)
                            : undefined
                        }
                        onCaptureCameraPos={onCaptureCameraPos}
                        onJumpToPin={
                          followed && onJumpToDronePin
                            ? (pin) => onJumpToDronePin(pin, followed.meta.runStartTick, followed.idx)
                            : undefined
                        }
                        onPreviewPin={
                          followed && onPreviewDronePin
                            ? (pin) => onPreviewDronePin(pin, followed.meta.runStartTick, followed.idx)
                            : undefined
                        }
                      />
                    )}
                    {droneMetrics && droneStatus !== 'planning' && (
                      <div className="flex flex-wrap items-center gap-1 font-mono text-[9px]">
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
                          <select
                            className="rounded border border-zinc-800 bg-zinc-900 px-1"
                            value={rocketPovFraming}
                            onChange={(e) =>
                              onRocketPovFramingChange(
                                e.target.value === 'wide' ? 'wide' : 'classic',
                              )
                            }
                          >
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
                          <div className="max-h-32 space-y-0.5 overflow-y-auto pr-0.5">
                            {activeSyncCues.map((cue) => {
                              const key = `${activeSyncRunId}:${cue.id}`;
                              const checked = !disabledSet.has(key);
                              return (
                                <div
                                  key={cue.id}
                                  className="flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-zinc-800/80"
                                >
                                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-[10px]">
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

                    {/* In-flow Drone v3 Settings & Sections Editor (never overlaps Auto Drone controls or Rocket POV cues) */}
                    {droneVersion === 'v3' && followed && (
                      <DroneV3Settings
                        settings={settings}
                        onChange={onSettings}
                        run={followed.meta}
                        tick={
                          followed.meta.runStartTick + relativeTick + (offsets[followed.idx] ?? 0)
                        }
                        onOpenChange={setDroneV3Open}
                        onCaptureCameraPos={onCaptureCameraPos}
                        onJumpToPin={
                          onJumpToDronePin
                            ? (pin) => onJumpToDronePin(pin, followed.meta.runStartTick, followed.idx)
                            : undefined
                        }
                        onPreviewPin={
                          onPreviewDronePin
                            ? (pin) => onPreviewDronePin(pin, followed.meta.runStartTick, followed.idx)
                            : undefined
                        }
                      />
                    )}
                  </div>
                );
              })()}

            {/* Cinematic Freecam Keyframe Path Dock (Shared Race -> Free Cam) */}
            {viewMode === 'shared-world' && sharedCameraMode === 'freecam' && (
              <div
                data-hud-panel="cam-path"
                className="pointer-events-auto flex min-h-0 w-[280px] max-w-full flex-col gap-1.5 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950/90 p-2 text-[11px] shadow-lg backdrop-blur"
              >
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
                      className="flex items-center gap-0.5 rounded border border-fuchsia-500/40 bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/35"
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
                    {onOpenDirector && (
                      <button
                        type="button"
                        title="Open Cinematics Director (roll, Look-At, easing, speed ramp & Auto Drone baker)"
                        onClick={onOpenDirector}
                        className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/30"
                      >
                        Director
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
                {(() => {
                  const targetRun = activeSlots.find((s) => s.idx === chaseSlot) ?? activeSlots[0];
                  if (!targetRun || !onCaptureCameraPos) return null;
                  const runPins = settings.dronePins[targetRun.meta.runId] ?? [];
                  return (
                    <details className="border-t border-zinc-800/90 pt-1.5">
                      <summary className="cursor-pointer font-semibold text-amber-300">
                        Guide Auto Drone
                        {runPins.length > 0 ? ` (${runPins.length} pins)` : ''}
                      </summary>
                      <div className="mt-1.5 space-y-2">
                        <DronePinsEditor
                          key={targetRun.meta.runId}
                          run={targetRun.meta}
                          tick={targetRun.meta.runStartTick + relativeTick + (offsets[targetRun.idx] ?? 0)}
                          pins={runPins}
                          onSave={(list) => {
                            const next = { ...settings.dronePins };
                            if (list.length) next[targetRun.meta.runId] = list;
                            else delete next[targetRun.meta.runId];
                            onSettings({ dronePins: next });
                          }}
                          onCaptureCameraPos={onCaptureCameraPos}
                          onJumpToPin={
                            onJumpToDronePin
                              ? (pin) => onJumpToDronePin(pin, targetRun.meta.runStartTick, targetRun.idx)
                              : undefined
                          }
                          onPreviewPin={
                            onPreviewDronePin
                              ? (pin) => onPreviewDronePin(pin, targetRun.meta.runStartTick, targetRun.idx)
                              : undefined
                          }
                          onEnsurePathVisible={() => {
                            if (!settings.showDroneV3Path) onSettings({ showDroneV3Path: true });
                          }}
                        />
                        <label className="flex cursor-pointer items-center gap-2 text-[10px] text-zinc-300">
                          <input
                            type="checkbox"
                            className="accent-amber-400"
                            checked={settings.showDroneV3Path}
                            onChange={(e) => onSettings({ showDroneV3Path: e.target.checked })}
                          />
                          Show planned drone path
                        </label>
                        {settings.showDroneV3Path && (
                          <DronePathStyleControls
                            style={settings.dronePathStyle}
                            onChange={(dronePathStyle) => onSettings({ dronePathStyle })}
                          />
                        )}
                      </div>
                    </details>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1" />
      )}

      {/* BOTTOM SAFE-AREA STACK: Toasts, Shot Cadence HUD, Speedo/Heighto, Input Keys, Camera Hint / POV Vitals */}
      <div className="flex shrink-0 flex-col gap-1.5 min-w-0">
        {toastNode && <div className="flex flex-col items-center gap-1.5">{toastNode}</div>}

        {viewMode === 'shared-world' ? (
          (() => {
            const isFollowing = sharedCameraMode === 'drone' || sharedCameraMode === 'chase';
            let followedIdx = chaseSlot;
            if (!slotMetas[followedIdx]) {
              const found = slotMetas.findIndex((m) => m !== null);
              followedIdx = found >= 0 ? found : 0;
            }
            const followedTelemetry = isFollowing ? telemetry[followedIdx] : undefined;
            const followedState = isFollowing ? states[followedIdx] : undefined;
            const followedInWater = followedState ? (followedState.flags & FLAG_IN_WATER) !== 0 : false;
            const jh = settings.jumpHud;
            const showSharedSpeedo =
              isFollowing && settings.showSpeedoHeighto && Boolean(followedTelemetry?.valid);
            const showSharedKeys =
              isFollowing && settings.showInputKeys && Boolean(followedTelemetry?.valid);
            const speedoFree =
              jh.speedoPosition !== 'default' || jh.speedoOffsetX !== 0 || jh.speedoOffsetY !== 0;
            const keysFree =
              jh.keysPosition !== 'default' || jh.keysOffsetX !== 0 || jh.keysOffsetY !== 0;
            const showDockedSpeedo = showSharedSpeedo && !speedoFree;
            const showDockedKeys = showSharedKeys && !keysFree;
            const showBottomTelemetryRow = Boolean(recentShotEvent) || showDockedSpeedo || showDockedKeys;

            const updateJh = (patch: Partial<JumpHudConfig>) =>
              onSettings({ jumpHud: { ...jh, ...patch } });

            return (
              <>
                {showSharedSpeedo && speedoFree && followedTelemetry && (
                  <HudDragBox
                    dragMode={hudDragMode}
                    label="Speedo"
                    offsetX={jh.speedoOffsetX}
                    offsetY={jh.speedoOffsetY}
                    onDragOffset={(nx, ny) =>
                      updateJh({
                        speedoPosition: jh.speedoPosition === 'default' ? 'bottom-right' : jh.speedoPosition,
                        speedoOffsetX: nx,
                        speedoOffsetY: ny,
                      })
                    }
                    className="absolute z-20"
                    style={getHudAnchorStyle(
                      jh.speedoPosition === 'default' ? 'bottom-right' : jh.speedoPosition,
                      jh.speedoOffsetX,
                      jh.speedoOffsetY,
                      jh.speedoScale,
                    )}
                  >
                    <SpeedoHeighto speedo={followedTelemetry.speedo} variant="pill" config={jh} />
                  </HudDragBox>
                )}

                {showSharedKeys && keysFree && followedTelemetry && (
                  <HudDragBox
                    dragMode={hudDragMode}
                    label="Keys"
                    offsetX={jh.keysOffsetX}
                    offsetY={jh.keysOffsetY}
                    onDragOffset={(nx, ny) =>
                      updateJh({
                        keysPosition: jh.keysPosition === 'default' ? 'bottom-right' : jh.keysPosition,
                        keysOffsetX: nx,
                        keysOffsetY: ny,
                      })
                    }
                    className="absolute z-20"
                    style={getHudAnchorStyle(
                      jh.keysPosition === 'default' ? 'bottom-right' : jh.keysPosition,
                      jh.keysOffsetX,
                      jh.keysOffsetY,
                      jh.keysScale,
                    )}
                  >
                    <JumpInputKeys
                      telemetry={followedTelemetry}
                      compact={jh.keysLayout === 'compact'}
                      inWater={followedInWater}
                      config={jh}
                    />
                  </HudDragBox>
                )}

                {showBottomTelemetryRow && (
                  <div className="flex items-end justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      {recentShotEvent && (
                        <ShotCadencePill
                          event={recentShotEvent}
                          slotIndex={recentShotSlot}
                          slotColors={slotColors}
                        />
                      )}
                    </div>
                    {(showDockedSpeedo || showDockedKeys) && followedTelemetry && (
                      <div className="flex shrink-0 items-end gap-2">
                        {showDockedSpeedo && (
                          <HudDragBox
                            dragMode={hudDragMode}
                            label="Speedo"
                            offsetX={jh.speedoOffsetX}
                            offsetY={jh.speedoOffsetY}
                            onDragOffset={(nx, ny) =>
                              updateJh({
                                speedoPosition: 'bottom-right',
                                speedoOffsetX: nx,
                                speedoOffsetY: ny,
                              })
                            }
                            style={{
                              transform: jh.speedoScale !== 1 ? `scale(${jh.speedoScale.toFixed(2)})` : undefined,
                              transformOrigin: 'bottom right',
                            }}
                          >
                            <SpeedoHeighto speedo={followedTelemetry.speedo} variant="pill" config={jh} />
                          </HudDragBox>
                        )}
                        {showDockedKeys && (
                          <HudDragBox
                            dragMode={hudDragMode}
                            label="Keys"
                            offsetX={jh.keysOffsetX}
                            offsetY={jh.keysOffsetY}
                            onDragOffset={(nx, ny) =>
                              updateJh({
                                keysPosition: 'bottom-right',
                                keysOffsetX: nx,
                                keysOffsetY: ny,
                              })
                            }
                            style={{
                              transform: jh.keysScale !== 1 ? `scale(${jh.keysScale.toFixed(2)})` : undefined,
                              transformOrigin: 'bottom right',
                            }}
                          >
                            <JumpInputKeys
                              telemetry={followedTelemetry}
                              compact
                              inWater={followedInWater}
                              config={jh}
                            />
                          </HudDragBox>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex justify-center min-w-0">
                  <div
                    data-hud-panel="camera-hint"
                    className="max-w-full rounded-full border border-zinc-800/90 bg-zinc-950/85 px-3.5 py-1 text-center text-[11px] text-zinc-300 shadow-lg backdrop-blur"
                  >
                    {sharedCameraMode === 'freecam' ? (
                      cameraPathActive ? (
                        <span className="inline-flex items-center gap-2 text-fuchsia-200">
                          <Clapperboard className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
                          <span>
                            Playing smooth cinematic camera path ({cameraKeyframes.length} keyframes) ·
                            Click <b>Active</b> to resume Free-Cam
                          </span>
                        </span>
                      ) : pointerLocked ? (
                        <span className="inline-flex items-center gap-2">
                          <Crosshair className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <span>
                            <b>WASD</b> Fly · <b>Space/Ctrl</b> Up/Down · <b>Shift</b> Fast · <b>K</b>{' '}
                            Drop Cam Key · <b>Scroll</b> Speed ({freeCamSpeed} u/s) · <b>Esc</b> Unlock
                          </span>
                        </span>
                      ) : (
                        <span>
                          Click viewport to fly · <b>K</b> Drop Cam Keyframe · <b>X</b> X-Ray ·{' '}
                          <b>1–5</b> POV · <b>C</b> Cycle Cam
                          {trailsActive ? ' · Click 3D trail to seek' : ''}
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
                        Drag to orbit Chase Cam · Scroll to zoom · <b>X</b> X-Ray · <b>1–5</b> Switch
                        runner · <b>C</b> Cycle Cam{trailsActive ? ' · Click 3D trail to seek' : ''}
                      </span>
                    )}
                  </div>
                </div>
              </>
            );
          })()
        ) : (
          (() => {
            let activePovIdx = povSlot;
            if (!slotMetas[activePovIdx]) {
              const found = slotMetas.findIndex((m) => m !== null);
              activePovIdx = found >= 0 ? found : 0;
            }
            const activePovTelemetry = telemetry[activePovIdx];
            const activePovState = states[activePovIdx];
            const povInWater = activePovState ? (activePovState.flags & FLAG_IN_WATER) !== 0 : false;
            const jh = settings.jumpHud;
            const updateJh = (patch: Partial<JumpHudConfig>) =>
              onSettings({ jumpHud: { ...jh, ...patch } });
            const keysFree =
              jh.keysPosition !== 'default' || jh.keysOffsetX !== 0 || jh.keysOffsetY !== 0;

            return (
              <>
                {/* POV Speedo & Heighto for edge-anchored presets (crosshair-anchored presets render canvas-aligned in App.tsx) */}
                {settings.showSpeedoHeighto &&
                  activePovTelemetry?.valid &&
                  jh.speedoPosition !== 'default' &&
                  jh.speedoPosition !== 'below-crosshair' &&
                  jh.speedoPosition !== 'above-crosshair' && (
                  <HudDragBox
                    dragMode={hudDragMode}
                    label="Speedo"
                    offsetX={jh.speedoOffsetX}
                    offsetY={jh.speedoOffsetY}
                    onDragOffset={(nx, ny) =>
                      updateJh({
                        speedoPosition: jh.speedoPosition,
                        speedoOffsetX: nx,
                        speedoOffsetY: ny,
                      })
                    }
                    className="absolute z-20"
                    style={getHudAnchorStyle(
                      jh.speedoPosition,
                      jh.speedoOffsetX,
                      jh.speedoOffsetY,
                      jh.speedoScale,
                    )}
                  >
                    <SpeedoHeighto speedo={activePovTelemetry.speedo} variant="pov" config={jh} />
                  </HudDragBox>
                )}

                {/* POV Input Keys (freely anchored when customized) */}
                {settings.showInputKeys && keysFree && activePovTelemetry?.valid && (
                  <HudDragBox
                    dragMode={hudDragMode}
                    label="Keys"
                    offsetX={jh.keysOffsetX}
                    offsetY={jh.keysOffsetY}
                    onDragOffset={(nx, ny) =>
                      updateJh({
                        keysPosition: jh.keysPosition === 'default' ? 'bottom-right' : jh.keysPosition,
                        keysOffsetX: nx,
                        keysOffsetY: ny,
                      })
                    }
                    className="absolute z-20"
                    style={getHudAnchorStyle(
                      jh.keysPosition === 'default' ? 'bottom-right' : jh.keysPosition,
                      jh.keysOffsetX,
                      jh.keysOffsetY,
                      jh.keysScale,
                    )}
                  >
                    <JumpInputKeys telemetry={activePovTelemetry} inWater={povInWater} config={jh} />
                  </HudDragBox>
                )}

                <div className="flex items-end justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    {recentShotEvent && (
                      <ShotCadencePill
                        event={recentShotEvent}
                        slotIndex={recentShotSlot}
                        slotColors={slotColors}
                      />
                    )}
                  </div>
                  <div className="flex shrink-0 items-end gap-2">
                    {settings.showInputKeys && !keysFree && activePovTelemetry?.valid && (
                      <HudDragBox
                        dragMode={hudDragMode}
                        label="Keys"
                        offsetX={jh.keysOffsetX}
                        offsetY={jh.keysOffsetY}
                        onDragOffset={(nx, ny) =>
                          updateJh({
                            keysPosition: 'bottom-right',
                            keysOffsetX: nx,
                            keysOffsetY: ny,
                          })
                        }
                        style={{
                          transform: jh.keysScale !== 1 ? `scale(${jh.keysScale.toFixed(2)})` : undefined,
                          transformOrigin: 'bottom right',
                        }}
                      >
                        <JumpInputKeys telemetry={activePovTelemetry} inWater={povInWater} config={jh} />
                      </HudDragBox>
                    )}
                    <PovVitalsPill povSlot={povSlot} slotMetas={slotMetas} states={states} />
                  </div>
                </div>
              </>
            );
          })()
        )}
      </div>
    </div>
  );
};
