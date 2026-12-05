import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Clock,
  Crosshair,
  Crown,
  Flag,
  Flame,
  Gauge,
  MousePointerClick,
  X,
  Zap,
} from 'lucide-react';
import {
  CheckpointSplitRow,
  RunComparisonAnalysis,
  RunSummaryStats,
  ShotTechniqueTag,
} from '../engine/RunAnalytics';
import { SLOT_LETTERS } from '../modes/DualPovRenderer';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import { formatRunTime } from './JumpHud';

function shotTagClass(tag: ShotTechniqueTag): string {
  switch (tag) {
    case 'SYNC':
      return 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-200';
    case 'WALLSHOT':
      return 'border-sky-400/60 bg-sky-500/20 text-sky-200';
    case 'C-TAP':
      return 'border-amber-400/60 bg-amber-500/20 text-amber-200';
    case 'POGO':
      return 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200';
    case 'SPEEDSHOT':
      return 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200';
    case 'SETUP':
      return 'border-violet-400/50 bg-violet-500/20 text-violet-200';
    default:
      return 'border-zinc-700 bg-zinc-800 text-zinc-300';
  }
}

interface RecapModalProps {
  open: boolean;
  onClose: () => void;
  refSlot: number;
  slotColors: string[];
  stats: (RunSummaryStats | null)[];
  comparisons: (RunComparisonAnalysis | null)[];
  checkpointSplits: CheckpointSplitRow[];
  tickRate: number;
  onSetRefSlot: (slotIndex: number) => void;
  onSeekRelativeTick: (relTick: number) => void;
  onSyncAndWatchCheckpoint: (cpIndex: number) => void;
}

export const RecapModal: React.FC<RecapModalProps> = ({
  open,
  onClose,
  refSlot,
  slotColors,
  stats,
  comparisons,
  checkpointSplits,
  tickRate,
  onSetRefSlot,
  onSeekRelativeTick,
  onSyncAndWatchCheckpoint,
}) => {
  const [selectedCmpSlot, setSelectedCmpSlot] = useState<number>(1);
  const [selectedCadenceSlot, setSelectedCadenceSlot] = useState<number>(0);
  const [hoverBucketIdx, setHoverBucketIdx] = useState<number | null>(null);

  const activeRuns = useMemo(
    () =>
      stats
        .map((st, idx) => (st ? { idx, st } : null))
        .filter((x): x is { idx: number; st: RunSummaryStats } => x !== null),
    [stats],
  );

  const availableComparisons = useMemo(
    () =>
      comparisons
        .map((cmp, idx) => (cmp ? { idx, cmp } : null))
        .filter((x): x is { idx: number; cmp: RunComparisonAnalysis } => x !== null),
    [comparisons],
  );

  if (!open) return null;

  const refStats = stats[refSlot] ?? activeRuns[0]?.st ?? null;
  const activeCmp =
    availableComparisons.find((c) => c.idx === selectedCmpSlot) ??
    availableComparisons[0] ??
    null;
  const activeCadenceRun =
    activeRuns.find((r) => r.idx === selectedCadenceSlot) ?? activeRuns[0] ?? null;

  const getColor = (idx: number) =>
    slotColors[idx] ?? SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];

  // Compute global scales for Speed Over Course SVG
  let maxCourseSec = 1;
  let maxSpeed = 800;
  for (const { st } of activeRuns) {
    if (st.durationSeconds > maxCourseSec) maxCourseSec = st.durationSeconds;
    for (const pt of st.speedProfile) {
      if (pt.hSpeed > maxSpeed) maxSpeed = pt.hSpeed;
    }
  }
  maxSpeed = Math.ceil(maxSpeed / 250) * 250;

  const svgW = 760;
  const svgH = 175;
  const padL = 42;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const handleSpeedGraphClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * svgW;
    const frac = Math.min(1, Math.max(0, (relX - padL) / plotW));
    const sec = frac * maxCourseSec;
    onSeekRelativeTick(sec * (tickRate || 200 / 3));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Run Recap & Time-Loss Analysis</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Per-Run Stat Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeRuns.map(({ idx, st }) => {
              const color = getColor(idx);
              const isRef = idx === refSlot;
              const delta =
                refStats && !isRef ? st.durationSeconds - refStats.durationSeconds : null;

              return (
                <div
                  key={idx}
                  style={{ borderColor: `${color}55` }}
                  className="rounded-lg border bg-zinc-900/60 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold text-zinc-950"
                        style={{ backgroundColor: color }}
                      >
                        {SLOT_LETTERS[idx]}
                      </span>
                      <span className="truncate font-semibold text-zinc-100">{st.playerName}</span>
                    </div>
                    {isRef ? (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        <Crown className="h-3 w-3" /> REF
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {delta !== null && (
                          <span
                            className={`font-mono text-[11px] font-bold tabular-nums ${
                              delta <= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {delta >= 0 ? `+${delta.toFixed(2)}s` : `${delta.toFixed(2)}s`}
                          </span>
                        )}
                        <button
                          type="button"
                          title={`Compare all splits & time-loss bars against ${st.playerName}`}
                          onClick={() => onSetRefSlot(idx)}
                          className="inline-flex items-center gap-0.5 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[9px] font-semibold text-zinc-300 hover:border-amber-500/50 hover:bg-amber-500/20 hover:text-amber-300 transition"
                        >
                          <Crown className="h-2.5 w-2.5" /> Set REF
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-2 flex items-baseline justify-between border-b border-zinc-800 pb-2 tabular-nums">
                    <span className="font-mono text-lg font-bold text-zinc-50">
                      {formatRunTime(st.durationSeconds)}
                    </span>
                    <span className="text-[11px] uppercase text-zinc-400">{st.playerClass}</span>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Top Speed</span>
                      <span className="font-mono text-zinc-200">{st.topHorizontalSpeed} u/s</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Avg Speed</span>
                      <span className="font-mono text-zinc-200">{st.avgHorizontalSpeed} u/s</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">In Air</span>
                      <span className="font-mono text-zinc-200">{st.inAirPercent}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Crouched</span>
                      <span className="font-mono text-zinc-200">{st.crouchedPercent}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Shots</span>
                      <span className="font-mono text-zinc-200">
                        {st.totalShots} ({st.shotsPerMinute}/m)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Distance</span>
                      <span className="font-mono text-zinc-200">
                        {(st.totalDistanceUnits / 1000).toFixed(1)}k u
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Per-Jump / Stage Split Table (from BSP checkpoints) */}
          {checkpointSplits.length > 0 && activeRuns.length > 0 && (
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flag className="h-4 w-4 text-yellow-400" />
                  <span className="font-semibold text-zinc-100">
                    Per-Jump / Stage Splits ({checkpointSplits.length} checkpoints detected)
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500">
                  Click <strong className="text-cyan-300">Sync &amp; Watch</strong> to align all
                  runners side-by-side at any jump
                </span>
              </div>

              <div className="overflow-x-auto rounded border border-zinc-800/80 bg-zinc-950">
                <table className="w-full border-collapse text-left text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                      <th className="px-3 py-2 font-semibold">Checkpoint</th>
                      {activeRuns.map(({ idx, st }) => {
                        const color = getColor(idx);
                        return (
                          <th key={idx} className="px-3 py-2 font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="inline-block h-2 w-2 rounded-full"
                                style={{ backgroundColor: color }}
                              />
                              <span className="max-w-[110px] truncate text-zinc-200">
                                {st.playerName}
                              </span>
                              {idx === refSlot && (
                                <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold text-amber-300">
                                  REF
                                </span>
                              )}
                            </span>
                          </th>
                        );
                      })}
                      <th className="px-3 py-2 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {checkpointSplits.map((row, cpIdx) => {
                      const refSplit = row.splitDurationsSec[refSlot];
                      return (
                        <tr
                          key={`${row.name}-${cpIdx}`}
                          className="hover:bg-zinc-900/60 transition-colors"
                        >
                          <td className="px-3 py-2 font-medium text-zinc-200">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-zinc-500">
                                {cpIdx + 1}.
                              </span>
                              <span>{row.label}</span>
                            </div>
                          </td>
                          {activeRuns.map(({ idx }) => {
                            const split = row.splitDurationsSec[idx];
                            const entrySec = row.entryTimesSec[idx];
                            if (split === null) {
                              return (
                                <td key={idx} className="px-3 py-2 font-mono text-zinc-600">
                                  —
                                </td>
                              );
                            }
                            const delta =
                              idx !== refSlot && refSplit !== null ? split - refSplit : null;
                            return (
                              <td key={idx} className="px-3 py-2 font-mono">
                                <div className="flex items-baseline gap-1.5">
                                  <span className="text-zinc-100">{split.toFixed(2)}s</span>
                                  {delta !== null && (
                                    <span
                                      className={`text-[10px] font-bold ${
                                        delta <= -0.02
                                          ? 'text-emerald-400'
                                          : delta >= 0.02
                                            ? 'text-rose-400'
                                            : 'text-zinc-400'
                                      }`}
                                    >
                                      {delta >= 0 ? `+${delta.toFixed(2)}s` : `${delta.toFixed(2)}s`}
                                    </span>
                                  )}
                                  {idx === refSlot && entrySec !== null && (
                                    <span className="text-[10px] text-zinc-500">
                                      @{formatRunTime(entrySec)}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                          <td className="px-3 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                onSyncAndWatchCheckpoint(cpIdx);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/30 transition"
                            >
                              <Crosshair className="h-3 w-3" />
                              Sync &amp; Watch
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Clickable Where Time Was Lost & Gained Bar Chart */}
          {activeCmp && (
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-400" />
                  <span className="font-semibold text-zinc-100">
                    Where Time Was Gained & Lost vs REF ({refStats?.playerName})
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {availableComparisons.length > 1 && (
                    <div className="flex items-center gap-1">
                      {availableComparisons.map(({ idx }) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedCmpSlot(idx)}
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            activeCmp.idx === idx
                              ? 'bg-sky-500 text-zinc-950'
                              : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                          }`}
                        >
                          {SLOT_LETTERS[idx]}: {stats[idx]?.playerName}
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="flex items-center gap-1 text-[11px] text-zinc-500">
                    <MousePointerClick className="h-3.5 w-3.5" /> Click any bar to jump there
                  </span>
                </div>
              </div>

              {/* Hover readout */}
              <div className="flex h-5 items-center justify-between text-[11px] tabular-nums">
                {hoverBucketIdx !== null && activeCmp.cmp.buckets[hoverBucketIdx] ? (
                  (() => {
                    const b = activeCmp.cmp.buckets[hoverBucketIdx];
                    const gained = b.deltaSec < 0;
                    return (
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-zinc-300">
                          {formatRunTime(b.startRelSec)} – {formatRunTime(b.endRelSec)}
                        </span>
                        <span className={gained ? 'font-bold text-emerald-400' : 'font-bold text-rose-400'}>
                          {gained ? 'Gained' : 'Lost'} {Math.abs(b.deltaSec).toFixed(2)}s
                        </span>
                        <span className="text-zinc-400">
                          (Cumulative gap: {b.cumulativeGapSec >= 0 ? '+' : ''}
                          {b.cumulativeGapSec.toFixed(2)}s)
                        </span>
                      </div>
                    );
                  })()
                ) : (
                  <span className="text-zinc-500">
                    Green bars above centerline = faster than REF · Red bars below = slower than REF
                  </span>
                )}
              </div>

              {/* Diverging Bar Chart */}
              <div className="relative flex h-32 items-center gap-[2px] rounded border border-zinc-800/80 bg-zinc-950 px-2 py-2">
                <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-zinc-700" />
                {activeCmp.cmp.buckets.map((b, i) => {
                  const norm = Math.min(1, Math.abs(b.deltaSec) / activeCmp.cmp.maxAbsBucketDelta);
                  const heightPct = Math.max(4, norm * 48);
                  const gained = b.deltaSec <= 0;
                  return (
                    <button
                      key={i}
                      type="button"
                      onMouseEnter={() => setHoverBucketIdx(i)}
                      onMouseLeave={() => setHoverBucketIdx(null)}
                      onClick={() => {
                        onSeekRelativeTick(b.startRelTick);
                        onClose();
                      }}
                      className="group relative flex h-full flex-1 items-center justify-center hover:bg-zinc-800/40"
                    >
                      <div
                        style={{
                          height: `${heightPct}%`,
                          bottom: gained ? '50%' : undefined,
                          top: gained ? undefined : '50%',
                        }}
                        className={`absolute inset-x-0 rounded-[1px] transition-opacity ${
                          gained
                            ? 'bg-emerald-500/80 group-hover:bg-emerald-400'
                            : 'bg-rose-500/80 group-hover:bg-rose-400'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Speed Over Course SVG Chart */}
          {activeRuns.length > 0 && (
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Gauge className="h-4 w-4 text-sky-400" />
                  <span className="font-semibold text-zinc-100">Speed Along Course (u/s)</span>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  {activeRuns.map(({ idx, st }) => (
                    <span key={idx} className="flex items-center gap-1.5 text-zinc-300">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: getColor(idx) }}
                      />
                      {st.playerName}
                    </span>
                  ))}
                </div>
              </div>

              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                onClick={handleSpeedGraphClick}
                className="w-full cursor-crosshair rounded border border-zinc-800/80 bg-zinc-950"
              >
                {/* Horizontal grid lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = padT + (1 - frac) * plotH;
                  const val = Math.round(frac * maxSpeed);
                  return (
                    <g key={frac}>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={y}
                        y2={y}
                        stroke="#27272a"
                        strokeWidth={1}
                      />
                      <text
                        x={padL - 5}
                        y={y + 3}
                        textAnchor="end"
                        fill="#71717a"
                        fontSize={9}
                        fontFamily="monospace"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Time axis labels */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const x = padL + frac * plotW;
                  return (
                    <text
                      key={frac}
                      x={x}
                      y={svgH - 6}
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize={9}
                      fontFamily="monospace"
                    >
                      {formatRunTime(frac * maxCourseSec)}
                    </text>
                  );
                })}

                {/* Speed curves per loaded run */}
                {activeRuns.map(({ idx, st }) => {
                  const color = getColor(idx);
                  const pts = st.speedProfile
                    .map((pt) => {
                      const x = padL + (pt.relSec / maxCourseSec) * plotW;
                      const y = padT + (1 - Math.min(1, pt.hSpeed / maxSpeed)) * plotH;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polyline
                      key={idx}
                      fill="none"
                      stroke={color}
                      strokeWidth={1.8}
                      strokeLinejoin="round"
                      opacity={0.9}
                      points={pts}
                    />
                  );
                })}
              </svg>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                <Flame className="h-3.5 w-3.5 text-amber-500" />
                Click anywhere on the speed curve to jump straight to that timestamp.
              </div>
            </div>
          )}

          {/* Sync-Rocket, Wallpogo & Shot Cadence Analysis */}
          {activeCadenceRun && activeCadenceRun.st.shotEvents.length > 0 && (
            <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-fuchsia-400" />
                  <span className="font-semibold text-zinc-100">
                    Shot Cadence, Wallshots &amp; Sync Rockets
                  </span>
                </div>

                {activeRuns.length > 1 && (
                  <div className="flex items-center gap-1">
                    {activeRuns.map(({ idx, st }) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedCadenceSlot(idx)}
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                          activeCadenceRun.idx === idx
                            ? 'bg-fuchsia-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        }`}
                      >
                        {SLOT_LETTERS[idx]}: {st.playerName}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Cadence KPI Badges */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                <span className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-zinc-300">
                  Shots: <b className="font-mono text-zinc-100">{activeCadenceRun.st.shotEvents.length}</b>
                </span>
                <span className="rounded border border-fuchsia-500/30 bg-fuchsia-950/30 px-2.5 py-1 text-fuchsia-200">
                  Sync Hits: <b className="font-mono">{activeCadenceRun.st.syncCount}</b>
                </span>
                <span className="rounded border border-sky-500/30 bg-sky-950/30 px-2.5 py-1 text-sky-200">
                  Wallshots: <b className="font-mono">{activeCadenceRun.st.wallshotCount}</b>
                </span>
                {activeCadenceRun.st.avgShotIntervalMs !== null && (
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-zinc-300">
                    Avg Cadence:{' '}
                    <b className="font-mono text-amber-300">
                      {activeCadenceRun.st.avgShotIntervalMs}ms
                    </b>
                  </span>
                )}
                <span className="rounded border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1 text-emerald-300">
                  Peak Blast Gain:{' '}
                  <b className="font-mono">+{activeCadenceRun.st.peakShotSpeedGain} u/s</b>
                </span>
                <span className="ml-auto text-[10px] text-zinc-500">
                  Click any shot to jump 0.4s before launch
                </span>
              </div>

              <div className="max-h-56 overflow-y-auto rounded border border-zinc-800/80 bg-zinc-950">
                <table className="w-full border-collapse text-left text-[11px] tabular-nums">
                  <thead className="sticky top-0 bg-zinc-900/95 text-zinc-400">
                    <tr className="border-b border-zinc-800">
                      <th className="px-2.5 py-1.5 font-semibold">#</th>
                      <th className="px-2.5 py-1.5 font-semibold">Time</th>
                      <th className="px-2.5 py-1.5 font-semibold">Type</th>
                      <th className="px-2.5 py-1.5 font-semibold">Prev Δt / ms</th>
                      <th className="px-2.5 py-1.5 font-semibold">Flight</th>
                      <th className="px-2.5 py-1.5 font-semibold">Speed Gain</th>
                      <th className="px-2.5 py-1.5 font-semibold">Pitch</th>
                      <th className="px-2.5 py-1.5 font-semibold">Sync Δ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50">
                    {activeCadenceRun.st.shotEvents.map((ev) => (
                      <tr
                        key={ev.index}
                        onClick={() => {
                          onSeekRelativeTick(Math.max(0, ev.spawnRelTick - tickRate * 0.4));
                          onClose();
                        }}
                        className="cursor-pointer hover:bg-zinc-900/80 transition-colors"
                      >
                        <td className="px-2.5 py-1.5 font-mono text-zinc-500">#{ev.index}</td>
                        <td className="px-2.5 py-1.5 font-mono text-zinc-200">
                          {formatRunTime(ev.spawnRelSec)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={`inline-block rounded border px-1.5 py-[1px] text-[9px] font-bold uppercase ${shotTagClass(
                              ev.tag,
                            )}`}
                          >
                            {ev.tag}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-zinc-300">
                          {ev.deltaPrevTicks !== null
                            ? `${ev.deltaPrevTicks}t (${ev.deltaPrevMs}ms)`
                            : '—'}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-zinc-400">
                          {ev.flightMs !== null ? `${ev.flightMs}ms` : '—'}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono">
                          <span className="text-zinc-500">{ev.speedBefore}→</span>
                          <span className="text-zinc-200">{ev.speedAfter}</span>{' '}
                          <span
                            className={`font-bold ${
                              ev.speedGain >= 100
                                ? 'text-emerald-400'
                                : ev.speedGain < -40
                                  ? 'text-rose-400'
                                  : 'text-zinc-400'
                            }`}
                          >
                            ({ev.speedGain >= 0 ? `+${ev.speedGain}` : ev.speedGain})
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-zinc-400">{ev.eyePitch}°</td>
                        <td className="px-2.5 py-1.5 font-mono text-fuchsia-300 font-semibold">
                          {ev.syncSpreadMs !== null
                            ? `Δ${ev.syncSpreadTicks}t (${ev.syncSpreadMs}ms)`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
