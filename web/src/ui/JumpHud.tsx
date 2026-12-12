import React, { useRef } from 'react';
import { Crown } from 'lucide-react';
import { DEFAULT_JUMP_HUD_CONFIG, type JumpHudConfig } from '../engine/JumpHudConfig';
import {
  FLAG_IN_WATER,
  FLAG_ON_GROUND,
  RunMetadata,
  SampledPlayerState,
} from '../engine/RunTrack';
import type { SampledTelemetry } from '../engine/JumpTelemetry';
import { DualLayout, ViewMode } from '../modes/DualPovRenderer';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import { JumpInputKeys } from './JumpInputKeys';
import { SpeedoHeighto } from './SpeedoHeighto';

interface JumpHudProps {
  viewMode: ViewMode;
  layout: DualLayout;
  povSlot: number;
  refSlot: number;
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  states: SampledPlayerState[];
  telemetry?: SampledTelemetry[];
  showSpeedoHeighto?: boolean;
  showInputKeys?: boolean;
  jumpHud?: JumpHudConfig;
  relativeTick: number;
  offsets: number[];
  tickRate: number;
  onSetRefSlot?: (idx: number) => void;
  shotCadenceNode?: React.ReactNode;
}

export function formatRunTime(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const abs = Math.abs(seconds);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return `${sign}${mins}:${secs < 10 ? '0' : ''}${secs.toFixed(2)}`;
}

export interface HudDragBoxProps {
  dragMode: boolean;
  label: string;
  offsetX: number;
  offsetY: number;
  onDragOffset: (nextX: number, nextY: number) => void;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Wraps a HUD widget so it becomes directly draggable on the viewport whenever
 * "Drag HUD" mode is toggled on in Settings. Zero pointer interference when off.
 */
export const HudDragBox: React.FC<HudDragBoxProps> = ({
  dragMode,
  label,
  offsetX,
  offsetY,
  onDragOffset,
  className = '',
  style,
  children,
}) => {
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  if (!dragMode) {
    return (
      <div className={`pointer-events-none ${className}`} style={style}>
        {children}
      </div>
    );
  }

  return (
    <div
      style={{ ...style, pointerEvents: 'auto' }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          origX: offsetX,
          origY: offsetY,
        };
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d) return;
        e.stopPropagation();
        const nextX = Math.max(-600, Math.min(600, Math.round(d.origX + (e.clientX - d.startX))));
        const nextY = Math.max(-400, Math.min(400, Math.round(d.origY + (e.clientY - d.startY))));
        onDragOffset(nextX, nextY);
      }}
      onPointerUp={(e) => {
        if (!dragRef.current) return;
        e.stopPropagation();
        dragRef.current = null;
      }}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
      className={`pointer-events-auto cursor-grab select-none rounded-lg ring-1 ring-dashed ring-amber-400/80 active:cursor-grabbing ${className}`}
      title={`Drag to reposition ${label}`}
    >
      <div className="relative">
        <span className="pointer-events-none absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-amber-500 px-1.5 py-[1px] font-mono text-[8px] font-bold uppercase text-zinc-950 shadow">
          Drag {label}
        </span>
        {children}
      </div>
    </div>
  );
};

/**
 * Pixel-perfect symmetric crosshair centered at exact SVG midpoint.
 * Supports JumpHUD styles (cross, cross-dot, dot, circle, none), size, thickness, gap, color & outline.
 */
const CrosshairReticle: React.FC<{
  opacityClass?: string;
  positionClass?: string;
  config?: JumpHudConfig;
}> = ({
  opacityClass = 'opacity-90',
  positionClass = 'left-1/2 top-1/2',
  config = DEFAULT_JUMP_HUD_CONFIG,
}) => {
  if (config.crosshairStyle === 'none') return null;

  const thickness = Math.max(1, Math.min(4, Math.round(config.crosshairThickness)));
  const rawSize = Math.max(7, Math.min(35, Math.round(config.crosshairSize)));
  const size = rawSize % 2 === thickness % 2 ? rawSize : rawSize + 1;
  const viewSize = size + 4;
  const c = viewSize / 2;
  const halfT = thickness / 2;
  const gap = Math.max(0, Math.min(10, Math.round(config.crosshairGap)));
  const armLen = Math.max(2, Math.floor((size - thickness) / 2) - gap);
  const color = config.crosshairColor || '#ffffff';
  const outline = config.crosshairOutline;

  const showCross = config.crosshairStyle === 'cross' || config.crosshairStyle === 'cross-dot';
  const showDot =
    config.crosshairStyle === 'dot' ||
    config.crosshairStyle === 'cross-dot' ||
    config.crosshairStyle === 'circle';
  const showCircle = config.crosshairStyle === 'circle';
  const dotSize = Math.max(2, thickness + (config.crosshairStyle === 'dot' ? 2 : 1));
  const circleR = Math.max(3, Math.floor(size / 2) - 1);

  return (
    <div
      data-crosshair-reticle="true"
      className={`pointer-events-none absolute ${positionClass} -translate-x-1/2 -translate-y-1/2 ${opacityClass}`}
    >
      <svg
        width={viewSize}
        height={viewSize}
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        fill="none"
        aria-hidden="true"
        shapeRendering={showCircle ? 'geometricPrecision' : 'crispEdges'}
        className="block"
      >
        {showCircle && (
          <>
            {outline && (
              <circle
                cx={c}
                cy={c}
                r={circleR}
                stroke="rgba(0,0,0,0.75)"
                strokeWidth={thickness + 2}
              />
            )}
            <circle cx={c} cy={c} r={circleR} stroke={color} strokeWidth={thickness} />
          </>
        )}

        {showCross && armLen > 0 && (
          <>
            {outline && (
              <>
                <rect x={c - halfT - 1} y={c - halfT - gap - armLen - 1} width={thickness + 2} height={armLen + 2} fill="rgba(0,0,0,0.75)" />
                <rect x={c - halfT - 1} y={c + halfT + gap - 1} width={thickness + 2} height={armLen + 2} fill="rgba(0,0,0,0.75)" />
                <rect x={c - halfT - gap - armLen - 1} y={c - halfT - 1} width={armLen + 2} height={thickness + 2} fill="rgba(0,0,0,0.75)" />
                <rect x={c + halfT + gap - 1} y={c - halfT - 1} width={armLen + 2} height={thickness + 2} fill="rgba(0,0,0,0.75)" />
              </>
            )}
            <rect x={c - halfT} y={c - halfT - gap - armLen} width={thickness} height={armLen} fill={color} />
            <rect x={c - halfT} y={c + halfT + gap} width={thickness} height={armLen} fill={color} />
            <rect x={c - halfT - gap - armLen} y={c - halfT} width={armLen} height={thickness} fill={color} />
            <rect x={c + halfT + gap} y={c - halfT} width={armLen} height={thickness} fill={color} />
          </>
        )}

        {showDot && (
          <>
            {outline && (
              <rect
                x={c - dotSize / 2 - 1}
                y={c - dotSize / 2 - 1}
                width={dotSize + 2}
                height={dotSize + 2}
                fill="rgba(0,0,0,0.75)"
              />
            )}
            <rect
              x={c - dotSize / 2}
              y={c - dotSize / 2}
              width={dotSize}
              height={dotSize}
              fill={color}
            />
          </>
        )}
      </svg>
    </div>
  );
};

interface JumpCrosshairOverlayProps {
  viewMode: ViewMode;
  layout: DualLayout;
  povSlot: number;
  slotMetas: (RunMetadata | null)[];
  states: SampledPlayerState[];
  jumpHud?: JumpHudConfig;
}

/**
 * Canvas-aligned reticles & split divider (always aligned with the full-bleed WebGL canvas,
 * strictly below HUD overlays at z-10). Crosshairs are anchored independently at exact
 * viewport/pane optical centers and never shifted by speedo or HUD elements.
 */
export const JumpCrosshairOverlay: React.FC<JumpCrosshairOverlayProps> = ({
  viewMode,
  layout,
  povSlot,
  slotMetas,
  states,
  jumpHud = DEFAULT_JUMP_HUD_CONFIG,
}) => {
  if (viewMode === 'shared-world') return null;

  const metaA = slotMetas[0] ?? null;
  const metaB = slotMetas[1] ?? null;

  if (viewMode === 'pov-ghost') {
    let activeIdx = povSlot;
    if (!slotMetas[activeIdx]) {
      const found = slotMetas.findIndex((m) => m !== null);
      activeIdx = found >= 0 ? found : 0;
    }
    const activeState = states[activeIdx] ?? states[0];
    if (!activeState) return null;

    return (
      <div className="pointer-events-none absolute inset-0 z-10">
        <CrosshairReticle opacityClass="opacity-95" positionClass="left-1/2 top-1/2" config={jumpHud} />
      </div>
    );
  }

  const showSingleA = layout === 'single-a' || (metaA && !metaB && layout !== 'single-b');
  const showSingleB = layout === 'single-b' || (!metaA && metaB);

  if (showSingleA || showSingleB) {
    return (
      <div className="pointer-events-none absolute inset-0 z-10">
        <CrosshairReticle positionClass="left-1/2 top-1/2" config={jumpHud} />
      </div>
    );
  }

  const isStacked = layout === 'stacked';

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {isStacked ? (
        <>
          <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-zinc-800" />
          <CrosshairReticle positionClass="left-1/2 top-1/4" config={jumpHud} />
          <CrosshairReticle positionClass="left-1/2 top-3/4" config={jumpHud} />
        </>
      ) : (
        <>
          <div className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-zinc-800" />
          <CrosshairReticle positionClass="left-1/4 top-1/2" config={jumpHud} />
          <CrosshairReticle positionClass="left-3/4 top-1/2" config={jumpHud} />
        </>
      )}
    </div>
  );
};

export const PovVitalsPill: React.FC<{
  povSlot: number;
  slotMetas: (RunMetadata | null)[];
  states: SampledPlayerState[];
}> = ({ povSlot, slotMetas, states }) => {
  let activeIdx = povSlot;
  if (!slotMetas[activeIdx]) {
    const found = slotMetas.findIndex((m) => m !== null);
    activeIdx = found >= 0 ? found : 0;
  }
  const activeState = states[activeIdx] ?? states[0];
  if (!activeState) return null;

  return (
    <div
      data-hud-panel="pov-vitals"
      className="pointer-events-auto flex shrink-0 items-center gap-2.5 rounded-md border border-zinc-800/80 bg-zinc-950/80 px-3 py-1.5 text-xs backdrop-blur-sm tabular-nums"
    >
      <div>
        <span className="text-[10px] text-zinc-500">HP </span>
        <span className="font-bold text-emerald-400">{activeState.health}</span>
      </div>
      <div className="h-3.5 w-px bg-zinc-800" />
      <div>
        <span className="text-[10px] text-zinc-500">AMMO </span>
        <span className="font-bold text-zinc-100">{activeState.ammoClip}</span>
      </div>
    </div>
  );
};

interface PaneHudProps {
  slot: string;
  slotIndex: number;
  meta: RunMetadata | null;
  state: SampledPlayerState;
  otherState: SampledPlayerState;
  telemetry?: SampledTelemetry;
  showSpeedoHeighto: boolean;
  showInputKeys: boolean;
  jumpHud: JumpHudConfig;
  runTimeSec: number;
  accentHex: string;
  isRef: boolean;
  canSetRef: boolean;
  onSetRef?: () => void;
  positionClass: string;
  shotCadenceNode?: React.ReactNode;
}

const PaneHud: React.FC<PaneHudProps> = ({
  slot,
  meta,
  state,
  otherState,
  telemetry,
  showSpeedoHeighto,
  showInputKeys,
  jumpHud,
  runTimeSec,
  accentHex,
  isRef,
  canSetRef,
  onSetRef,
  positionClass,
  shotCadenceNode,
}) => {
  if (!meta) return null;

  const onGround = (state.flags & FLAG_ON_GROUND) !== 0;
  const inWater = (state.flags & FLAG_IN_WATER) !== 0;

  const hDelta = otherState.valid ? Math.round(state.horizontalSpeed - otherState.horizontalSpeed) : null;
  const fallbackSpeedo = {
    hSpeed: state.horizontalSpeed,
    vSpeed: state.verticalSpeed,
    absSpeed: state.absSpeed,
    takeoffZ: state.originZ,
    heightDelta: 0,
    peakHeightDelta: 0,
    peakHSpeed: state.horizontalSpeed,
    airborne: !onGround,
  };
  const activeSpeedo = telemetry?.valid ? telemetry.speedo : fallbackSpeedo;

  return (
    <div className={`dual-hud-pane pointer-events-none absolute ${positionClass} flex flex-col justify-between overflow-hidden p-2.5`}>
      {/* Top Bar: Player + Run Clock */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div
          data-hud-panel={`pane-${slot}-player`}
          className="pointer-events-auto min-w-0 rounded-md border bg-zinc-950/75 px-2.5 py-1.5 backdrop-blur-sm"
          style={{ borderColor: `${accentHex}66` }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold text-zinc-950"
              style={{ backgroundColor: accentHex }}
            >
              {slot}
            </span>
            <span className="max-w-[140px] truncate text-xs font-semibold text-zinc-100">
              {meta.playerName}
            </span>
            <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-300">
              {meta.playerClass}
            </span>
            {isRef ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                <Crown className="h-2.5 w-2.5" />
                REF
              </span>
            ) : (
              canSetRef &&
              onSetRef && (
                <button
                  type="button"
                  onClick={onSetRef}
                  title="Make this runner the Reference (REF) run for all time comparisons"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-700/80 bg-zinc-900/90 px-1.5 py-0.5 text-[9px] font-medium text-zinc-400 hover:border-amber-500/60 hover:text-amber-300"
                >
                  <Crown className="h-2.5 w-2.5" />
                  Set REF
                </button>
              )
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-2 truncate text-[11px] text-zinc-400 tabular-nums">
            <span className="truncate">{meta.mapName}</span>
            {meta.recordId && <span className="shrink-0">#{meta.recordId}</span>}
            <span className="shrink-0">· {formatRunTime(meta.durationSeconds)}</span>
          </div>
        </div>

        <div
          data-hud-panel={`pane-${slot}-clock`}
          className="shrink-0 rounded-md border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1 text-right backdrop-blur-sm tabular-nums"
        >
          <div className="text-sm font-bold leading-tight" style={{ color: accentHex }}>
            {formatRunTime(runTimeSec)}
          </div>
          <div className="text-[10px] text-zinc-400">
            tick {Math.round(state.demoTick)}
          </div>
        </div>
      </div>

      {/* Bottom Stack: optional in-flow Shot Cadence HUD cleanly above Speedometers + Flags + HP/Ammo */}
      <div className="flex flex-col gap-1.5 min-w-0">
        {shotCadenceNode && <div className="flex justify-start min-w-0">{shotCadenceNode}</div>}

        <div className="dual-hud-readouts flex items-end justify-between gap-2 min-w-0">
          {/* Bottom-Left: Input Keys (WASD / DUCK / JUMP / M1 / M2 + Demoman Sticky Charge/Stickies) or minimal GND/WTR fallback */}
          <div className="flex min-w-0 items-end gap-1">
            {showInputKeys && telemetry?.valid ? (
              <div
                style={{
                  transform:
                    jumpHud.keysScale !== 1
                      ? `scale(${Math.max(0.7, Math.min(1.25, jumpHud.keysScale)).toFixed(2)})`
                      : undefined,
                  transformOrigin: 'bottom left',
                }}
              >
                <JumpInputKeys
                  telemetry={telemetry}
                  compact
                  inWater={inWater}
                  config={jumpHud}
                  hudPanelId={`pane-${slot}-keys`}
                />
              </div>
            ) : (
              <div data-hud-panel={`pane-${slot}-flags`} className="flex items-center gap-1">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    onGround
                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
                      : 'bg-zinc-900/75 text-zinc-500 border border-zinc-800'
                  }`}
                >
                  {onGround ? 'GND' : 'AIR'}
                </span>
                {inWater && (
                  <span className="rounded border border-sky-500/40 bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                    WTR
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Bottom-Center: JumpHUD Horizontal Speedo + Vertical Heighto */}
          {showSpeedoHeighto ? (
            <SpeedoHeighto
              speedo={activeSpeedo}
              hDelta={hDelta}
              variant="dual"
              config={jumpHud}
              hudPanelId={`pane-${slot}-speedo`}
            />
          ) : (
            <div />
          )}

          {/* Health & Clip */}
          <div
            data-hud-panel={`pane-${slot}-hp`}
            className="flex shrink-0 items-center gap-2 rounded-md border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1.5 text-xs backdrop-blur-sm tabular-nums"
          >
            <div>
              <span className="text-[10px] text-zinc-500">HP </span>
              <span className="font-bold text-emerald-400">{state.health}</span>
            </div>
            <div className="h-3 w-px bg-zinc-800" />
            <div>
              <span className="text-[10px] text-zinc-500">AMMO </span>
              <span className="font-bold text-zinc-100">{state.ammoClip}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const JumpHud: React.FC<JumpHudProps> = ({
  viewMode,
  layout,
  refSlot,
  slotMetas,
  slotColors,
  states,
  telemetry = [],
  showSpeedoHeighto = true,
  showInputKeys = true,
  jumpHud = DEFAULT_JUMP_HUD_CONFIG,
  relativeTick,
  offsets,
  tickRate,
  onSetRefSlot,
  shotCadenceNode,
}) => {
  // In shared-world & pov-ghost, JumpCrosshairOverlay handles reticles and GhostBadgesOverlay handles HUD rails/vitals
  if (viewMode !== 'dual-pov') {
    return null;
  }

  const metaA = slotMetas[0] ?? null;
  const metaB = slotMetas[1] ?? null;
  const stateA = states[0];
  const stateB = states[1];
  const telemetryA = telemetry[0];
  const telemetryB = telemetry[1];
  const colorA = slotColors[0] ?? SLOT_CSS_HEX[0];
  const colorB = slotColors[1] ?? SLOT_CSS_HEX[1];
  const loadedCount = slotMetas.filter((m) => m !== null).length;

  const showSingleA = layout === 'single-a' || (metaA && !metaB && layout !== 'single-b');
  const showSingleB = layout === 'single-b' || (!metaA && metaB);

  const timeA = (relativeTick + (offsets[0] ?? 0)) / tickRate;
  const timeB = (relativeTick + (offsets[1] ?? 0)) / tickRate;

  if (showSingleA) {
    return (
      <PaneHud
        slot="A"
        slotIndex={0}
        meta={metaA}
        state={stateA}
        otherState={stateB}
        telemetry={telemetryA}
        showSpeedoHeighto={showSpeedoHeighto}
        showInputKeys={showInputKeys}
        jumpHud={jumpHud}
        runTimeSec={timeA}
        accentHex={colorA}
        isRef={refSlot === 0}
        canSetRef={loadedCount > 1}
        onSetRef={onSetRefSlot ? () => onSetRefSlot(0) : undefined}
        positionClass="inset-0"
        shotCadenceNode={shotCadenceNode}
      />
    );
  }

  if (showSingleB) {
    return (
      <PaneHud
        slot="B"
        slotIndex={1}
        meta={metaB}
        state={stateB}
        otherState={stateA}
        telemetry={telemetryB}
        showSpeedoHeighto={showSpeedoHeighto}
        showInputKeys={showInputKeys}
        jumpHud={jumpHud}
        runTimeSec={timeB}
        accentHex={colorB}
        isRef={refSlot === 1}
        canSetRef={loadedCount > 1}
        onSetRef={onSetRefSlot ? () => onSetRefSlot(1) : undefined}
        positionClass="inset-0"
        shotCadenceNode={shotCadenceNode}
      />
    );
  }

  const isStacked = layout === 'stacked';

  return (
    <>
      <PaneHud
        slot="A"
        slotIndex={0}
        meta={metaA}
        state={stateA}
        otherState={stateB}
        telemetry={telemetryA}
        showSpeedoHeighto={showSpeedoHeighto}
        showInputKeys={showInputKeys}
        jumpHud={jumpHud}
        runTimeSec={timeA}
        accentHex={colorA}
        isRef={refSlot === 0}
        canSetRef={loadedCount > 1}
        onSetRef={onSetRefSlot ? () => onSetRefSlot(0) : undefined}
        positionClass={isStacked ? 'inset-x-0 top-0 bottom-1/2' : 'inset-y-0 left-0 right-1/2'}
        shotCadenceNode={isStacked ? undefined : shotCadenceNode}
      />
      <PaneHud
        slot="B"
        slotIndex={1}
        meta={metaB}
        state={stateB}
        otherState={stateA}
        telemetry={telemetryB}
        showSpeedoHeighto={showSpeedoHeighto}
        showInputKeys={showInputKeys}
        jumpHud={jumpHud}
        runTimeSec={timeB}
        accentHex={colorB}
        isRef={refSlot === 1}
        canSetRef={loadedCount > 1}
        onSetRef={onSetRefSlot ? () => onSetRefSlot(1) : undefined}
        positionClass={isStacked ? 'inset-x-0 top-1/2 bottom-0' : 'inset-y-0 left-1/2 right-0'}
        shotCadenceNode={isStacked ? shotCadenceNode : undefined}
      />
    </>
  );
};
