import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Flag,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Rewind,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { CameraKeyframe } from '../engine/CameraPath';
import { ClockStateSnapshot, MasterTickClock } from '../engine/MasterClock';
import {
  CheckpointSplitRow,
  RunComparisonAnalysis,
  RunSummaryStats,
} from '../engine/RunAnalytics';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import { formatRunTime } from './JumpHud';

const SPEED_PRESETS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 4];

interface TransportDeckProps {
  clock: MasterTickClock;
  snap: ClockStateSnapshot;
  onClockMutated: () => void;
  hasRuns: boolean;
  activeSlotCount: number;
  refSlot: number;
  slotColors: string[];
  cameraKeyframes: CameraKeyframe[];
  stats: (RunSummaryStats | null)[];
  primaryComparison: RunComparisonAnalysis | null;
  checkpointSplits: CheckpointSplitRow[];
  showHeatmap: boolean;
  onSyncHere: () => void;
  onSyncCheckpoint: (cpIndex: number) => void;
  onResetSync: () => void;
}

export const TransportDeck: React.FC<TransportDeckProps> = ({
  clock,
  snap,
  onClockMutated,
  hasRuns,
  activeSlotCount,
  refSlot,
  slotColors,
  cameraKeyframes,
  stats,
  primaryComparison,
  checkpointSplits,
  showHeatmap,
  onSyncHere,
  onSyncCheckpoint,
  onResetSync,
}) => {
  const [jumpInput, setJumpInput] = useState('');

  const hasNonZeroOffset = snap.offsets.some((o) => o !== 0);

  // Determine which checkpoint REF is currently in (for helpful dropdown placeholder)
  let currentCpLabel: string | null = null;
  for (let i = 0; i < checkpointSplits.length; i++) {
    const entry = checkpointSplits[i].entryRelTicks[refSlot];
    if (entry !== null && snap.relativeTick >= entry - 5) {
      currentCpLabel = checkpointSplits[i].label;
    }
  }

  const span = Math.max(1, snap.maxRelativeTick - snap.minRelativeTick);
  const progressPct = ((snap.relativeTick - snap.minRelativeTick) / span) * 100;
  const zeroPct = ((0 - snap.minRelativeTick) / span) * 100;

  const loopLo =
    snap.loopA !== null && snap.loopB !== null ? Math.min(snap.loopA, snap.loopB) : snap.loopA;
  const loopHi =
    snap.loopA !== null && snap.loopB !== null ? Math.max(snap.loopA, snap.loopB) : snap.loopB;
  const loopLeftPct = loopLo !== null ? ((loopLo - snap.minRelativeTick) / span) * 100 : null;
  const loopRightPct = loopHi !== null ? ((loopHi - snap.minRelativeTick) / span) * 100 : null;

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = jumpInput.trim();
    if (!raw) return;
    let seconds: number | null = null;
    if (raw.includes(':')) {
      const [m, s] = raw.split(':');
      const mv = Number(m);
      const sv = Number(s);
      if (Number.isFinite(mv) && Number.isFinite(sv)) {
        seconds = mv * 60 + sv;
      }
    } else {
      const v = Number(raw);
      if (Number.isFinite(v)) seconds = v;
    }
    if (seconds !== null) {
      clock.seekSeconds(seconds);
      onClockMutated();
      setJumpInput('');
    }
  };

  return (
    <div className="relative z-30 shrink-0 border-t border-zinc-800 bg-zinc-950/95 px-3 py-2 text-xs text-zinc-200">
      {/* Timeline Scrubber */}
      <div className="relative mb-1.5 flex items-center gap-2.5">
        <span className="w-16 text-right font-mono text-[11px] text-amber-400 tabular-nums">
          {formatRunTime(snap.relativeTick / snap.tickRate)}
        </span>

        <div className="relative flex-1 py-1.5">
          {/* Track background + Gain/Loss Heatmap + Finish Markers */}
          <div className="relative h-2.5 w-full rounded-full bg-zinc-800 overflow-hidden">
            {/* Green/Red Time Gain & Loss Heatmap (Run B vs REF A) */}
            {showHeatmap &&
              primaryComparison &&
              primaryComparison.buckets.map((b, i) => {
                const leftPct = ((b.startRelTick - snap.minRelativeTick) / span) * 100;
                const widthPct = ((b.endRelTick - b.startRelTick) / span) * 100;
                const intensity = Math.min(
                  1,
                  Math.abs(b.deltaSec) / Math.max(0.15, primaryComparison.maxAbsBucketDelta * 0.7),
                );
                if (intensity < 0.12) return null;
                const gained = b.deltaSec <= 0;
                return (
                  <div
                    key={i}
                    style={{
                      left: `${Math.max(0, leftPct)}%`,
                      width: `${Math.max(0.3, widthPct)}%`,
                      opacity: 0.25 + intensity * 0.65,
                    }}
                    className={`absolute inset-y-0 ${gained ? 'bg-emerald-500' : 'bg-rose-500'}`}
                  />
                );
              })}

            {/* A-B Loop Highlight */}
            {loopLeftPct !== null && loopRightPct !== null && (
              <div
                className="absolute inset-y-0 bg-emerald-400/25 border-x-2 border-emerald-300"
                style={{
                  left: `${Math.max(0, loopLeftPct)}%`,
                  width: `${Math.max(0.5, loopRightPct - loopLeftPct)}%`,
                }}
              />
            )}

            {/* Progress Fill */}
            <div
              className="absolute inset-y-0 left-0 bg-amber-400/45 border-r-2 border-amber-400"
              style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
            />

            {/* Run Start (t = 0) marker */}
            {zeroPct > 0.5 && zeroPct < 99.5 && (
              <div
                className="absolute inset-y-0 w-0.5 bg-white/85"
                style={{ left: `${zeroPct}%` }}
                title="Run Start (t = 0)"
              />
            )}

            {/* Visited map checkpoint ticks along REF */}
            {checkpointSplits.map((cp, idx) => {
              const entry = cp.entryRelTicks[refSlot];
              if (entry === null) return null;
              const pct = ((entry - snap.minRelativeTick) / span) * 100;
              if (pct <= 0.5 || pct >= 99.5) return null;
              return (
                <div
                  key={`cp-${idx}`}
                  style={{ left: `${pct}%` }}
                  className="pointer-events-none absolute top-0 h-1.5 w-[1.5px] bg-yellow-300/75"
                  title={`${cp.label} (${formatRunTime(entry / snap.tickRate)})`}
                />
              );
            })}

            {/* Per-player colored Finish Tick markers */}
            {stats.map((st, idx) => {
              if (!st) return null;
              const pct = ((st.finishRelTick - snap.minRelativeTick) / span) * 100;
              if (pct <= 0 || pct >= 100) return null;
              return (
                <div
                  key={idx}
                  style={{
                    left: `${pct}%`,
                    backgroundColor: slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length],
                  }}
                  className="absolute inset-y-0 w-[2.5px]"
                  title={`${st.playerName} finish (${formatRunTime(st.durationSeconds)})`}
                />
              );
            })}

            {/* Cinematic Camera Keyframe diamonds */}
            {cameraKeyframes.map((kf, kIdx) => {
              const pct = ((kf.relTick - snap.minRelativeTick) / span) * 100;
              if (pct < 0 || pct > 100) return null;
              return (
                <div
                  key={kf.id}
                  style={{ left: `${pct}%` }}
                  className="pointer-events-none absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white/80 bg-fuchsia-400 shadow"
                  title={`Camera Keyframe K${kIdx + 1} (${formatRunTime(kf.relTick / snap.tickRate)})`}
                />
              );
            })}
          </div>

          <input
            type="range"
            min={snap.minRelativeTick}
            max={snap.maxRelativeTick}
            step={0.25}
            value={snap.relativeTick}
            disabled={!hasRuns}
            onChange={(e) => {
              clock.seekRelativeTick(Number(e.target.value));
              onClockMutated();
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <span className="w-16 font-mono text-[11px] text-zinc-400 tabular-nums">
          {formatRunTime(snap.runDurationTicks / snap.tickRate)}
        </span>
      </div>

      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {/* Left: Playback + Stepping */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="Return to Run Start (R)"
            disabled={!hasRuns}
            onClick={() => {
              clock.resetToRunStart();
              onClockMutated();
            }}
            className="rounded p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="Seek -2s (Shift+Left)"
            disabled={!hasRuns}
            onClick={() => {
              clock.seekRelativeTick(clock.relativeTick - 2 * snap.tickRate);
              onClockMutated();
            }}
            className="rounded p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="Step -1 tick (,)"
            disabled={!hasRuns}
            onClick={() => {
              clock.stepTicks(-1);
              onClockMutated();
            }}
            className="flex items-center rounded px-1.5 py-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="text-[10px]">1t</span>
          </button>

          <button
            type="button"
            title="Play / Pause (Space)"
            disabled={!hasRuns}
            onClick={() => {
              clock.togglePlay();
              onClockMutated();
            }}
            className="mx-1 flex h-8 w-8 items-center justify-center rounded-md bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
          >
            {snap.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>

          <button
            type="button"
            title="Step +1 tick (.)"
            disabled={!hasRuns}
            onClick={() => {
              clock.stepTicks(1);
              onClockMutated();
            }}
            className="flex items-center rounded px-1.5 py-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <span className="text-[10px]">1t</span>
            <ChevronRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="Seek +2s (Shift+Right)"
            disabled={!hasRuns}
            onClick={() => {
              clock.seekRelativeTick(clock.relativeTick + 2 * snap.tickRate);
              onClockMutated();
            }}
            className="rounded p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="Toggle Reverse Playback"
            disabled={!hasRuns}
            onClick={() => {
              clock.reverse = !clock.reverse;
              onClockMutated();
            }}
            className={`ml-1 flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
              snap.reverse
                ? 'bg-rose-500/25 text-rose-300 border border-rose-500/50'
                : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 border border-zinc-800'
            }`}
          >
            <Rewind className="h-3.5 w-3.5" />
            REV
          </button>

          {/* Jump to exact time */}
          <form onSubmit={handleJumpSubmit} className="ml-1.5 hidden sm:flex items-center">
            <input
              type="text"
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              placeholder="Jump 1:12.5"
              className="w-20 2xl:w-24 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-200 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </form>
        </div>

        {/* Center: Speed Presets */}
        <div className="flex shrink-0 items-center gap-0.5">
          {SPEED_PRESETS.map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => {
                clock.speed = spd;
                onClockMutated();
              }}
              className={`rounded px-1.5 py-1 text-[11px] font-medium tabular-nums transition ${
                Math.abs(snap.speed - spd) < 0.001
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-500/50'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
            >
              {spd}×
            </button>
          ))}
        </div>

        {/* Right: Checkpoint Sync, Sync Here, A-B Loop & Tick Offset */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Checkpoint Jump & Sync Dropdown */}
          {checkpointSplits.length > 0 && hasRuns && (
            <div className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5">
              <Flag className="h-3 w-3 text-yellow-400 shrink-0" />
              <select
                value=""
                title="Jump to checkpoint & auto-align all runners to that jump"
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  if (Number.isInteger(idx) && idx >= 0) {
                    onSyncCheckpoint(idx);
                  }
                }}
                className="max-w-[104px] 2xl:max-w-[128px] bg-transparent py-0.5 text-[11px] font-medium text-zinc-200 focus:outline-none cursor-pointer"
              >
                <option value="" disabled className="bg-zinc-900 text-zinc-400">
                  {currentCpLabel ? `${currentCpLabel}` : `Checkpoints (${checkpointSplits.length})`}
                </option>
                {checkpointSplits.map((cp, idx) => (
                  <option key={idx} value={idx} className="bg-zinc-900 text-zinc-100">
                    {cp.label}
                    {cp.entryTimesSec[0] !== null
                      ? ` (${formatRunTime(cp.entryTimesSec[0])})`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 1-Click Sync Runners Here (S) */}
          {activeSlotCount >= 2 && (
            <button
              type="button"
              title="Snap all runners to the current runner's exact 3D position (S)"
              onClick={onSyncHere}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/25 transition"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>Sync Here</span>
            </button>
          )}

          {/* Reset Sync Offsets */}
          {hasNonZeroOffset && (
            <button
              type="button"
              title="Reset all runner sync offsets back to Run Start (0t)"
              onClick={onResetSync}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25 transition"
            >
              <RefreshCw className="h-3 w-3" />
              Reset Sync
            </button>
          )}

          {/* A-B Loop */}
          <div className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/70 p-0.5">
            <button
              type="button"
              title="Set Loop In (I)"
              disabled={!hasRuns}
              onClick={() => {
                clock.setLoopA();
                onClockMutated();
              }}
              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                snap.loopA !== null ? 'bg-emerald-500/30 text-emerald-300' : 'text-zinc-400 hover:bg-zinc-800'
              }`}
            >
              I
            </button>
            <button
              type="button"
              title="Set Loop Out (O)"
              disabled={!hasRuns}
              onClick={() => {
                clock.setLoopB();
                onClockMutated();
              }}
              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                snap.loopB !== null ? 'bg-emerald-500/30 text-emerald-300' : 'text-zinc-400 hover:bg-zinc-800'
              }`}
            >
              O
            </button>
            <button
              type="button"
              title="Toggle / Clear A-B Loop"
              disabled={snap.loopA === null && snap.loopB === null}
              onClick={() => {
                if (snap.loopEnabled) clock.clearLoop();
                else if (snap.loopA !== null && snap.loopB !== null) clock.loopEnabled = true;
                onClockMutated();
              }}
              className={`rounded p-1 ${
                snap.loopEnabled
                  ? 'bg-emerald-500/30 text-emerald-300'
                  : 'text-zinc-500 hover:bg-zinc-800 disabled:opacity-30'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Run B Tick Offset */}
          <div className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/70 px-1.5 py-0.5 tabular-nums">
            <span className="text-[10px] font-medium text-sky-400 mr-0.5">B Δt</span>
            <button
              type="button"
              onClick={() => {
                clock.offsetB -= 10;
                onClockMutated();
              }}
              className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              -10
            </button>
            <button
              type="button"
              onClick={() => {
                clock.offsetB -= 1;
                onClockMutated();
              }}
              className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              -1
            </button>
            <button
              type="button"
              title="Click to reset offset to 0"
              onClick={() => {
                clock.offsetB = 0;
                onClockMutated();
              }}
              className="min-w-[34px] text-center font-mono text-[11px] font-semibold text-zinc-100 hover:text-amber-400"
            >
              {snap.offsetB >= 0 ? `+${snap.offsetB}` : snap.offsetB}
            </button>
            <button
              type="button"
              onClick={() => {
                clock.offsetB += 1;
                onClockMutated();
              }}
              className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              +1
            </button>
            <button
              type="button"
              onClick={() => {
                clock.offsetB += 10;
                onClockMutated();
              }}
              className="rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              +10
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
