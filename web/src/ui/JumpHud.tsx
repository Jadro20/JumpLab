import React from 'react';
import { Crown } from 'lucide-react';
import {
  FLAG_ATTACKING,
  FLAG_DUCKING,
  FLAG_IN_WATER,
  FLAG_ON_GROUND,
  RunMetadata,
  SampledPlayerState,
} from '../engine/RunTrack';
import { DualLayout, ViewMode } from '../modes/DualPovRenderer';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';

interface JumpHudProps {
  viewMode: ViewMode;
  layout: DualLayout;
  povSlot: number;
  refSlot: number;
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  states: SampledPlayerState[];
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

const CrosshairReticle: React.FC<{ opacityClass?: string }> = ({ opacityClass = 'opacity-80' }) => (
  <div className={`relative h-4 w-4 ${opacityClass}`}>
    <div className="absolute left-1/2 top-0 h-1.5 w-[1.5px] -translate-x-1/2 bg-white shadow" />
    <div className="absolute bottom-0 left-1/2 h-1.5 w-[1.5px] -translate-x-1/2 bg-white shadow" />
    <div className="absolute left-0 top-1/2 h-[1.5px] w-1.5 -translate-y-1/2 bg-white shadow" />
    <div className="absolute right-0 top-1/2 h-[1.5px] w-1.5 -translate-y-1/2 bg-white shadow" />
  </div>
);

interface JumpCrosshairOverlayProps {
  viewMode: ViewMode;
  layout: DualLayout;
  povSlot: number;
  slotMetas: (RunMetadata | null)[];
  states: SampledPlayerState[];
}

/**
 * Canvas-aligned reticles & split divider (always aligned with the full-bleed WebGL canvas,
 * strictly below HUD overlays at z-10).
 */
export const JumpCrosshairOverlay: React.FC<JumpCrosshairOverlayProps> = ({
  viewMode,
  layout,
  povSlot,
  slotMetas,
  states,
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
    const hSpeed = Math.round(activeState.horizontalSpeed);
    const aSpeed = Math.round(activeState.absSpeed);
    const vSpeed = Math.round(activeState.verticalSpeed);

    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center">
        <CrosshairReticle opacityClass="opacity-85" />
        <div
          data-hud-panel="pov-speed"
          className="mt-2 rounded bg-zinc-950/75 px-2 py-0.5 font-mono text-xs font-bold text-zinc-100 backdrop-blur-sm tabular-nums"
        >
          {hSpeed} u/s
        </div>
        <div className="mt-0.5 font-mono text-[10px] text-zinc-300 drop-shadow tabular-nums">
          A {aSpeed} · V {vSpeed >= 0 ? `+${vSpeed}` : vSpeed}
        </div>
      </div>
    );
  }

  const showSingleA = layout === 'single-a' || (metaA && !metaB && layout !== 'single-b');
  const showSingleB = layout === 'single-b' || (!metaA && metaB);

  if (showSingleA || showSingleB) {
    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
        <CrosshairReticle />
      </div>
    );
  }

  const isStacked = layout === 'stacked';

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {isStacked ? (
        <>
          <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-zinc-800" />
          <div className="absolute inset-x-0 top-0 bottom-1/2 flex items-center justify-center">
            <CrosshairReticle />
          </div>
          <div className="absolute inset-x-0 top-1/2 bottom-0 flex items-center justify-center">
            <CrosshairReticle />
          </div>
        </>
      ) : (
        <>
          <div className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-zinc-800" />
          <div className="absolute inset-y-0 left-0 right-1/2 flex items-center justify-center">
            <CrosshairReticle />
          </div>
          <div className="absolute inset-y-0 left-1/2 right-0 flex items-center justify-center">
            <CrosshairReticle />
          </div>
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
  const ducking = (state.flags & FLAG_DUCKING) !== 0;
  const inWater = (state.flags & FLAG_IN_WATER) !== 0;
  const attacking = (state.flags & FLAG_ATTACKING) !== 0;

  const hSpeed = Math.round(state.horizontalSpeed);
  const aSpeed = Math.round(state.absSpeed);
  const vSpeed = Math.round(state.verticalSpeed);
  const hDelta = otherState.valid ? Math.round(state.horizontalSpeed - otherState.horizontalSpeed) : null;

  return (
    <div className={`pointer-events-none absolute ${positionClass} flex flex-col justify-between overflow-hidden p-2.5`}>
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

        <div className="flex items-end justify-between gap-2 min-w-0">
          {/* State flags */}
          <div data-hud-panel={`pane-${slot}-flags`} className="flex flex-wrap items-center gap-1">
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                onGround
                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
                  : 'bg-zinc-900/75 text-zinc-500 border border-zinc-800'
              }`}
            >
              {onGround ? 'GND' : 'AIR'}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                ducking
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                  : 'bg-zinc-900/75 text-zinc-500 border border-zinc-800'
              }`}
            >
              DUCK
            </span>
            {inWater && (
              <span className="rounded border border-sky-500/40 bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                WTR
              </span>
            )}
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                attacking
                  ? 'bg-rose-500/35 text-rose-200 border border-rose-400/60'
                  : 'bg-zinc-900/75 text-zinc-500 border border-zinc-800'
              }`}
            >
              M1
            </span>
          </div>

          {/* Center Speedometer */}
          <div
            data-hud-panel={`pane-${slot}-speedo`}
            className="shrink-0 rounded-md border border-zinc-800/80 bg-zinc-950/80 px-2.5 py-1 text-center backdrop-blur-sm tabular-nums"
          >
            <div className="flex items-baseline justify-center gap-1.5">
              <span className="text-[10px] font-medium text-zinc-400">H</span>
              <span className="text-base font-bold leading-none text-zinc-50">{hSpeed}</span>
              {hDelta !== null && (
                <span
                  className={`text-xs font-semibold ${
                    hDelta > 5
                      ? 'text-emerald-400'
                      : hDelta < -5
                        ? 'text-rose-400'
                        : 'text-zinc-400'
                  }`}
                >
                  {hDelta >= 0 ? `+${hDelta}` : hDelta}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center justify-center gap-2.5 text-[10px] text-zinc-400">
              <span>A {aSpeed}</span>
              <span>V {vSpeed >= 0 ? `+${vSpeed}` : vSpeed}</span>
            </div>
          </div>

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
