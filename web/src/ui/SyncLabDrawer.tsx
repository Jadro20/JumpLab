import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  Lock,
  Play,
  RefreshCw,
  Repeat,
  SlidersHorizontal,
  Timer,
  Unlock,
  X,
} from 'lucide-react';
import { ClockStateSnapshot } from '../engine/MasterClock';
import { RunMetadata } from '../engine/RunTrack';
import { StratSplitEntry } from '../modes/DualPovRenderer';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import { formatRunTime } from './JumpHud';

export type SyncWindowPreset = '2s' | '5s' | '15s' | 'full';

const WINDOW_PRESETS: { id: SyncWindowPreset; label: string; halfSec: number | null }[] = [
  { id: '2s', label: '±2s', halfSec: 2 },
  { id: '5s', label: '±5s', halfSec: 5 },
  { id: '15s', label: '±15s', halfSec: 15 },
  { id: 'full', label: 'Full', halfSec: null },
];

export interface SyncLabDrawerProps {
  snap: ClockStateSnapshot;
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  refSlot: number;
  selectedSlot: number | null;
  lockedSlots: number[];
  anchorOffsets: number[];
  dimOthers: boolean;
  stratStartTick: number | null;
  stratSplits: StratSplitEntry[] | null;
  onSelectSlot: (slotIndex: number) => void;
  onSetSlotOffset: (slotIndex: number, offsetTicks: number) => void;
  onNudgeSlotOffset: (slotIndex: number, deltaTicks: number) => void;
  onToggleLockSlot: (slotIndex: number) => void;
  onUnlockAll: () => void;
  onSoloSyncSlot: (slotIndex: number) => void;
  onFocusSlotCamera: (slotIndex: number) => void;
  onRecenterAnchors: () => void;
  onToggleDimOthers: () => void;
  onPinStratStart: () => void;
  onClearStratStart: () => void;
  onReplayStratStart: () => void;
  onLoopStrat: () => void;
  onMeasureStratSplit: () => void;
  onClearStratSplits: () => void;
  onClose: () => void;
}

export const SyncLabDrawer: React.FC<SyncLabDrawerProps> = ({
  snap,
  slotMetas,
  slotColors,
  refSlot,
  selectedSlot,
  lockedSlots,
  anchorOffsets,
  dimOthers,
  stratStartTick,
  stratSplits,
  onSelectSlot,
  onSetSlotOffset,
  onNudgeSlotOffset,
  onToggleLockSlot,
  onUnlockAll,
  onSoloSyncSlot,
  onFocusSlotCamera,
  onRecenterAnchors,
  onToggleDimOthers,
  onPinStratStart,
  onClearStratStart,
  onReplayStratStart,
  onLoopStrat,
  onMeasureStratSplit,
  onClearStratSplits,
  onClose,
}) => {
  const [windowPreset, setWindowPreset] = useState<SyncWindowPreset>('5s');
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Auto-scroll the newly clicked 3D runner into view inside the lane list
  useEffect(() => {
    if (selectedSlot === null) return;
    const el = rowRefs.current.get(selectedSlot);
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedSlot]);

  const activeSlots: { idx: number; meta: RunMetadata }[] = [];
  for (let i = 0; i < slotMetas.length; i++) {
    const m = slotMetas[i];
    if (m) activeSlots.push({ idx: i, meta: m });
  }

  const tickRate = snap.tickRate || 200 / 3;
  const lockedSet = new Set(lockedSlots);
  const splitBySlot = new Map<number, StratSplitEntry>();
  if (stratSplits) {
    for (const s of stratSplits) splitBySlot.set(s.slotIndex, s);
  }

  const presetMeta = WINDOW_PRESETS.find((p) => p.id === windowPreset) ?? WINDOW_PRESETS[1];
  const halfSpanTicks =
    presetMeta.halfSec !== null
      ? Math.round(presetMeta.halfSec * tickRate)
      : Math.max(Math.round(snap.runDurationTicks), 300);

  const elapsedSinceStartSec =
    stratStartTick !== null ? (snap.relativeTick - stratStartTick) / tickRate : null;
  const canMeasureSplit = stratStartTick !== null && snap.relativeTick > stratStartTick + 1;

  const commitManualEdit = (slotIdx: number) => {
    const parsed = Number(editValue.trim());
    if (Number.isFinite(parsed)) {
      onSetSlotOffset(slotIdx, Math.round(parsed));
    }
    setEditingSlot(null);
  };

  return (
    <div
      data-hud-panel="sync-lab"
      className="mb-1.5 overflow-hidden rounded-lg border border-cyan-500/35 bg-zinc-900/95 shadow-xl"
    >
      {/* Sync Lab Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-zinc-800/90 bg-zinc-950/75 px-2.5 py-1">
        {/* Left: Title + Range Window + Recenter + Dim */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-[11px] font-bold tracking-wide text-cyan-300">SYNC LAB</span>
            <span className="hidden xl:inline text-[10px] text-zinc-500">
              Click any player in 3D · <kbd className="rounded bg-zinc-800 px-1 text-zinc-300">[</kbd>{' '}
              <kbd className="rounded bg-zinc-800 px-1 text-zinc-300">]</kbd> nudge
            </span>
          </div>

          {/* Slider Window Presets */}
          <div className="flex items-center gap-0.5 rounded border border-zinc-800 bg-zinc-900/90 p-0.5">
            {WINDOW_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                title={
                  p.halfSec !== null
                    ? `Fine-tune slider window ±${p.halfSec}s around each runner's anchor`
                    : 'Full run offset range'
                }
                onClick={() => setWindowPreset(p.id)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                  windowPreset === p.id
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/50'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 border border-transparent'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            title="Re-center all slider windows around each runner's current offset"
            onClick={onRecenterAnchors}
            className="flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            Center
          </button>

          <button
            type="button"
            title="Dim unselected ghosts in 3D so the runner you are aligning stands out"
            onClick={onToggleDimOthers}
            className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
              dimOthers
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                : 'border-zinc-700/80 bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {dimOthers ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            Dim Others
          </button>

          {lockedSlots.length > 0 && (
            <button
              type="button"
              title="Unlock all locked runner offsets"
              onClick={onUnlockAll}
              className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/25 transition"
            >
              <Unlock className="h-2.5 w-2.5" />
              Unlock ({lockedSlots.length})
            </button>
          )}
        </div>

        {/* Right: Strat Start (T0) & Route Split Verifier */}
        <div className="flex flex-wrap items-center gap-1.5">
          {stratStartTick === null ? (
            <button
              type="button"
              title="Pin the current aligned moment as Strat Start (T₀) so you can replay & measure routes from here"
              onClick={onPinStratStart}
              className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25 transition"
            >
              <Flag className="h-3 w-3" />
              Pin Start (T₀)
            </button>
          ) : (
            <div className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-950/50 px-1.5 py-0.5 text-[10px] tabular-nums">
              <Flag className="h-3 w-3 text-cyan-400" />
              <span className="font-mono font-semibold text-cyan-200">
                T₀ {formatRunTime(stratStartTick / tickRate)}
              </span>
              {elapsedSinceStartSec !== null && (
                <span
                  className={`font-mono font-semibold ${
                    elapsedSinceStartSec >= 0 ? 'text-amber-300' : 'text-zinc-500'
                  }`}
                >
                  ({elapsedSinceStartSec >= 0 ? '+' : ''}
                  {elapsedSinceStartSec.toFixed(2)}s)
                </span>
              )}
              <button
                type="button"
                title="Re-pin T₀ to current tick"
                onClick={onPinStratStart}
                className="ml-0.5 rounded px-1 py-0.5 text-[9px] text-cyan-300 hover:bg-cyan-500/25"
              >
                Set
              </button>
              <button
                type="button"
                title="Clear T₀ Start Pin"
                onClick={onClearStratStart}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          )}

          {stratStartTick !== null && (
            <>
              <button
                type="button"
                title="Jump back to Strat Start (T₀) and play (Shift+R)"
                onClick={onReplayStratStart}
                className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
              >
                <Play className="h-2.5 w-2.5" />
                Replay T₀
              </button>

              <button
                type="button"
                disabled={!canMeasureSplit}
                title="Loop from T₀ to the current playhead tick"
                onClick={onLoopStrat}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 transition"
              >
                <Repeat className="h-2.5 w-2.5" />
                Loop Strat
              </button>

              <button
                type="button"
                disabled={!canMeasureSplit}
                title="Measure how fast every runner reached REF's current 3D spot from Strat Start (T₀)"
                onClick={onMeasureStratSplit}
                className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40 transition"
              >
                <Timer className="h-3 w-3" />
                Measure Split
              </button>
            </>
          )}

          {stratSplits && stratSplits.length > 0 && (
            <button
              type="button"
              title="Clear measured split badges"
              onClick={onClearStratSplits}
              className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              Clear Splits
            </button>
          )}

          <button
            type="button"
            title="Close Sync Lab (Y)"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Per-Runner Offset Sliders */}
      <div className="max-h-[148px] overflow-y-auto divide-y divide-zinc-800/70">
        {activeSlots.map(({ idx, meta }) => {
          const color = slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];
          const isRef = idx === refSlot;
          const isSelected = idx === selectedSlot;
          const isLocked = lockedSet.has(idx);
          const offset = Math.round(snap.offsets[idx] ?? 0);
          const anchor = Math.round(anchorOffsets[idx] ?? 0);

          // Ensure current offset always stays inside the slider's visible bounds
          const minOff = Math.min(anchor - halfSpanTicks, offset - 20);
          const maxOff = Math.max(anchor + halfSpanTicks, offset + 20);
          const rangeSpan = Math.max(1, maxOff - minOff);
          const anchorPct = ((anchor - minOff) / rangeSpan) * 100;
          const currentPct = ((offset - minOff) / rangeSpan) * 100;
          const fillLeft = Math.min(anchorPct, currentPct);
          const fillWidth = Math.abs(currentPct - anchorPct);

          const offsetSec = offset / tickRate;
          const split = splitBySlot.get(idx);

          return (
            <div
              key={idx}
              ref={(el) => {
                if (el) rowRefs.current.set(idx, el);
                else rowRefs.current.delete(idx);
              }}
              data-sync-lane={idx}
              data-sync-selected={isSelected ? 'true' : 'false'}
              onClick={() => onSelectSlot(idx)}
              style={{
                borderLeftColor: isSelected ? color : 'transparent',
                backgroundColor: isSelected ? `${color}16` : undefined,
              }}
              className="flex items-center gap-2 border-l-2 px-2.5 py-1 transition-colors hover:bg-zinc-800/45"
            >
              {/* Runner Identity */}
              <div className="flex w-40 shrink-0 items-center gap-1.5 overflow-hidden cursor-pointer">
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] font-bold text-zinc-950"
                  style={{ backgroundColor: color }}
                >
                  {idx + 1}
                </span>
                <span
                  className={`truncate text-[11px] font-semibold ${
                    isSelected ? 'text-white' : 'text-zinc-200'
                  }`}
                  title={meta.playerName}
                >
                  {meta.playerName}
                </span>
                {isRef && (
                  <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold text-amber-300 border border-amber-500/40">
                    REF
                  </span>
                )}
              </div>

              {/* Centered Fine-Tune Offset Slider */}
              <div
                className="relative flex-1 min-w-[140px] py-1.5"
                onWheel={(e) => {
                  if (isLocked) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const step = e.shiftKey ? 10 : 1;
                  onNudgeSlotOffset(idx, e.deltaY < 0 ? step : -step);
                }}
              >
                <div className="relative h-1.5 w-full rounded-full bg-zinc-800">
                  {/* Delta fill from anchor baseline to current offset */}
                  <div
                    className="absolute inset-y-0 rounded-full opacity-75"
                    style={{
                      left: `${Math.max(0, fillLeft)}%`,
                      width: `${Math.min(100 - fillLeft, fillWidth)}%`,
                      backgroundColor: color,
                    }}
                  />
                  {/* Anchor baseline tick */}
                  <div
                    className="pointer-events-none absolute top-1/2 h-3 w-[1.5px] -translate-y-1/2 bg-zinc-400/80"
                    style={{ left: `${anchorPct}%` }}
                    title={`Anchor baseline (${anchor >= 0 ? `+${anchor}` : anchor}t)`}
                  />
                  {/* Visual thumb */}
                  <div
                    className={`pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow ${
                      isLocked ? 'border-zinc-500 bg-zinc-700' : 'border-zinc-950'
                    }`}
                    style={{
                      left: `${Math.min(100, Math.max(0, currentPct))}%`,
                      backgroundColor: isLocked ? undefined : color,
                    }}
                  />
                </div>
                <input
                  type="range"
                  aria-label={`${meta.playerName} sync offset`}
                  min={minOff}
                  max={maxOff}
                  step={1}
                  disabled={isLocked}
                  value={offset}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectSlot(idx);
                  }}
                  onChange={(e) => {
                    onSetSlotOffset(idx, Number(e.target.value));
                  }}
                  className={`absolute inset-0 h-full w-full opacity-0 ${
                    isLocked ? 'cursor-not-allowed' : 'cursor-ew-resize'
                  }`}
                />
              </div>

              {/* Fine Nudgers & Editable Readout */}
              <div
                className="flex shrink-0 items-center gap-0.5 tabular-nums"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  disabled={isLocked}
                  title="Shift runner -10 ticks (-0.15s)"
                  onClick={() => {
                    onSelectSlot(idx);
                    onNudgeSlotOffset(idx, -10);
                  }}
                  className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                >
                  -10
                </button>
                <button
                  type="button"
                  disabled={isLocked}
                  title="Shift runner -1 tick (-15ms)"
                  onClick={() => {
                    onSelectSlot(idx);
                    onNudgeSlotOffset(idx, -1);
                  }}
                  className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                >
                  -1
                </button>

                {editingSlot === idx ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitManualEdit(idx);
                    }}
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onBlur={() => commitManualEdit(idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingSlot(null);
                      }}
                      className="w-[74px] rounded border border-cyan-500 bg-zinc-950 px-1 py-0.5 text-center font-mono text-[10px] text-white focus:outline-none"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    disabled={isLocked}
                    title="Click to type exact tick offset · Double-click to reset to 0t"
                    onClick={() => {
                      onSelectSlot(idx);
                      setEditValue(String(offset));
                      setEditingSlot(idx);
                    }}
                    onDoubleClick={() => {
                      if (!isLocked) onSetSlotOffset(idx, 0);
                    }}
                    className="min-w-[82px] rounded border border-zinc-800/90 bg-zinc-950/70 px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold text-zinc-100 hover:border-cyan-500/60 disabled:opacity-40"
                  >
                    <span>{offset >= 0 ? `+${offset}t` : `${offset}t`}</span>
                    <span className="ml-1 text-[9px] text-zinc-400">
                      ({offsetSec >= 0 ? '+' : ''}
                      {offsetSec.toFixed(2)}s)
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isLocked}
                  title="Shift runner +1 tick (+15ms)"
                  onClick={() => {
                    onSelectSlot(idx);
                    onNudgeSlotOffset(idx, 1);
                  }}
                  className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                >
                  +1
                </button>
                <button
                  type="button"
                  disabled={isLocked}
                  title="Shift runner +10 ticks (+0.15s)"
                  onClick={() => {
                    onSelectSlot(idx);
                    onNudgeSlotOffset(idx, 10);
                  }}
                  className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                >
                  +10
                </button>
              </div>

              {/* Per-Runner Quick Actions: Solo Sync, Focus Cam, Lock */}
              <div
                className="flex shrink-0 items-center gap-0.5"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  disabled={isLocked}
                  title="Sync only this runner spatially to REF's current 3D position"
                  onClick={() => {
                    onSelectSlot(idx);
                    onSoloSyncSlot(idx);
                  }}
                  className="rounded p-1 text-zinc-400 hover:bg-cyan-500/20 hover:text-cyan-300 disabled:opacity-30 transition"
                >
                  <Crosshair className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Focus camera on this runner"
                  onClick={() => {
                    onSelectSlot(idx);
                    onFocusSlotCamera(idx);
                  }}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition"
                >
                  <Eye className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title={
                    isLocked
                      ? 'Unlock this runner (currently protected from Sync Here / Reset)'
                      : 'Lock this runner offset so Sync Here / Reset will not move them'
                  }
                  onClick={() => onToggleLockSlot(idx)}
                  className={`rounded p-1 transition ${
                    isLocked
                      ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                      : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {isLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                </button>
              </div>

              {/* Strat Split Result Pill (after clicking Measure Split) */}
              {split && (
                <div className="shrink-0 tabular-nums">
                  {split.isRef ? (
                    <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                      REF {split.elapsedSec !== null ? `${split.elapsedSec.toFixed(2)}s` : '—'}
                    </span>
                  ) : split.deltaSec !== null && split.deltaTicks !== null ? (
                    <span
                      title={
                        split.distanceUnits !== null
                          ? `Elapsed ${split.elapsedSec?.toFixed(2)}s · Closest pass ${split.distanceUnits}u from REF exit spot`
                          : undefined
                      }
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        split.deltaTicks < 0
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : split.deltaTicks > 0
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                            : 'border-zinc-700 bg-zinc-800 text-zinc-200'
                      }`}
                    >
                      {split.deltaSec <= 0 ? '' : '+'}
                      {split.deltaSec.toFixed(2)}s ({split.deltaTicks > 0 ? `+${split.deltaTicks}` : split.deltaTicks}t)
                      {split.distanceUnits !== null && split.distanceUnits > 220
                        ? ` · ${split.distanceUnits}u`
                        : ''}
                    </span>
                  ) : (
                    <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                      No pass
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
