import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Copy,
  Download,
  Film,
  FolderDown,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  applyShotToEngine,
  autoBuildHighlightReel,
  batchExportMovieSequence,
  computeSequenceDurationSec,
  exportMovieSequence,
  getShotOutputDurationSec,
  getShotStartOffsetSec,
  loadMovieSequence,
  makeShotId,
  parseSequenceJson,
  resolveSequenceShotAtOutputTime,
  saveMovieSequence,
  serializeSequenceJson,
  SHOT_CAMERA_MODE_COLORS,
  SHOT_CAMERA_MODE_LABELS,
  type MovieShot,
  type SequenceExportSettings,
  type ShotCameraMode,
} from '../engine/MovieSequencer';
import { loadExportWatermarkPreference } from '../engine/ExportWatermark';
import { collectHighlights } from '../engine/RaceHighlights';
import type {
  ExportFps,
  ExportResolutionPreset,
  MotionBlurSamples,
  MotionBlurShutterAngle,
  StudioExportProgress,
} from '../engine/StudioExporter';
import type { AnalyticsSnapshot, DualPovRenderer, HudFrameSnapshot } from '../modes/DualPovRenderer';
import type { RunMetadata } from '../engine/RunTrack';
import { formatRunTime } from './JumpHud';

const CAMERA_MODES: ShotCameraMode[] = [
  'drone',
  'pov-ghost',
  'chase',
  'dual-pov',
  'freecam',
  'keyframes',
  'current',
];
const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.5, 2];

interface MovieSequencerPanelProps {
  open: boolean;
  onClose: () => void;
  engine: DualPovRenderer | null;
  hud: HudFrameSnapshot | null;
  analytics: AnalyticsSnapshot;
  slotMetas: (RunMetadata | null)[];
  onToast?: (msg: string) => void;
}

export const MovieSequencerPanel: React.FC<MovieSequencerPanelProps> = ({
  open,
  onClose,
  engine,
  hud,
  analytics,
  slotMetas,
  onToast,
}) => {
  const mapKey = hud?.mapName ?? 'default';
  const tickRate = hud?.clock.tickRate || 66.666667;
  const minSec = (hud?.clock.minRelativeTick ?? 0) / tickRate;
  const maxSec = Math.max(1, (hud?.clock.maxRelativeTick ?? 667) / tickRate);

  const [shots, setShots] = useState<MovieShot[]>(() => loadMovieSequence(mapKey));
  const [expandedShotId, setExpandedShotId] = useState<string | null>(null);
  const [maxAutoShots, setMaxAutoShots] = useState<number>(6);
  const [autoCinFx, setAutoCinFx] = useState<boolean>(true);

  // Seamless Preview State
  const [previewing, setPreviewing] = useState(false);
  const [previewTimeSec, setPreviewTimeSec] = useState(0);
  const previewShotIdxRef = useRef(-1);
  const previewSavedRef = useRef<{
    viewMode: ReturnType<DualPovRenderer['getSettings']>['viewMode'];
    sharedCameraMode: ReturnType<DualPovRenderer['getSettings']>['sharedCameraMode'];
    chaseSlot: number;
    povSlot: number;
    speed: number;
    tick: number;
    playing: boolean;
  } | null>(null);

  // Export Settings & Progress
  const [showExportOpts, setShowExportOpts] = useState(false);
  const [expRes, setExpRes] = useState<ExportResolutionPreset>('1080p');
  const [expFps, setExpFps] = useState<ExportFps>(60);
  const [expMbSamples, setExpMbSamples] = useState<MotionBlurSamples>(1);
  const [expMbShutter, setExpMbShutter] = useState<MotionBlurShutterAngle>(180);
  const [expAudio, setExpAudio] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<StudioExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load saved sequence when map changes
  const prevMapKeyRef = useRef(mapKey);
  useEffect(() => {
    if (prevMapKeyRef.current !== mapKey) {
      prevMapKeyRef.current = mapKey;
      setShots(loadMovieSequence(mapKey));
      setPreviewing(false);
      setPreviewTimeSec(0);
    }
  }, [mapKey]);

  // Persist sequence per map
  useEffect(() => {
    saveMovieSequence(mapKey, shots);
  }, [mapKey, shots]);

  // Cleanup abort / preview on unmount or close
  const stopPreview = () => {
    setPreviewing(false);
    previewShotIdxRef.current = -1;
    if (engine) {
      engine.setPostProcessOverride(null);
      const saved = previewSavedRef.current;
      if (saved) {
        engine.updateSettings({
          viewMode: saved.viewMode,
          sharedCameraMode: saved.sharedCameraMode,
          chaseSlot: saved.chaseSlot,
          povSlot: saved.povSlot,
        });
        engine.clock.speed = saved.speed;
        engine.clock.playing = saved.playing;
        previewSavedRef.current = null;
      }
    }
  };

  useEffect(() => {
    if (!open && previewing) stopPreview();
  }, [open]);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (previewing) stopPreview();
  }, []);

  // Live RAF seamless sequence preview driver
  useEffect(() => {
    if (!previewing || !engine || !shots.length) return;
    let raf = 0;
    let last = performance.now();
    let movieTime = previewTimeSec;
    const totalDur = computeSequenceDurationSec(shots);
    const baseSettings = engine.getSettings();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      movieTime += dt;

      if (movieTime >= totalDur) {
        setPreviewTimeSec(0);
        stopPreview();
        return;
      }

      const cursor = resolveSequenceShotAtOutputTime(shots, movieTime);
      if (cursor) {
        if (cursor.shotIndex !== previewShotIdxRef.current) {
          previewShotIdxRef.current = cursor.shotIndex;
          applyShotToEngine(engine, cursor.shot, baseSettings);
          engine.clock.playing = true;
          engine.clock.reverse = false;
          engine.clock.loopEnabled = false;
        }
        engine.clock.seekRelativeTick(cursor.replaySec * engine.clock.tickRate);
      }
      setPreviewTimeSec(movieTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [previewing, engine, shots]);

  const totalDurationSec = useMemo(() => computeSequenceDurationSec(shots), [shots]);
  const loadedSlots = useMemo(
    () =>
      slotMetas
        .map((m, idx) => (m ? { idx, name: m.playerName } : null))
        .filter((x): x is { idx: number; name: string } => x !== null),
    [slotMetas],
  );

  if (!open) return null;

  const activeCursor = resolveSequenceShotAtOutputTime(shots, previewTimeSec);

  const handleTogglePreview = () => {
    if (!engine || !shots.length) return;
    if (previewing) {
      stopPreview();
      return;
    }
    const s = engine.getSettings();
    previewSavedRef.current = {
      viewMode: s.viewMode,
      sharedCameraMode: s.sharedCameraMode,
      chaseSlot: s.chaseSlot,
      povSlot: s.povSlot,
      speed: engine.clock.speed,
      tick: engine.clock.relativeTick,
      playing: engine.clock.playing,
    };
    previewShotIdxRef.current = -1;
    setPreviewTimeSec(0);
    setPreviewing(true);
  };

  const handleAddShotFromCurrent = () => {
    if (!hud) return;
    const hasLoop =
      hud.clock.loopA !== null &&
      hud.clock.loopB !== null &&
      Math.abs(hud.clock.loopB - hud.clock.loopA) > 10;
    const curSec = hud.clock.relativeTick / tickRate;
    const startSec = hasLoop
      ? Math.min(hud.clock.loopA!, hud.clock.loopB!) / tickRate
      : Math.max(minSec, curSec);
    const endSec = hasLoop
      ? Math.max(hud.clock.loopA!, hud.clock.loopB!) / tickRate
      : Math.min(maxSec, startSec + 4);
    const safeEnd = endSec > startSec + 0.3 ? endSec : Math.min(maxSec, startSec + 2);
    const settings = engine?.getSettings();
    const cameraMode: ShotCameraMode =
      settings?.viewMode === 'pov-ghost'
        ? 'pov-ghost'
        : settings?.viewMode === 'dual-pov'
          ? 'dual-pov'
          : settings?.sharedCameraMode === 'chase'
            ? 'chase'
            : settings?.sharedCameraMode === 'freecam'
              ? 'freecam'
              : 'drone';

    const newShot: MovieShot = {
      id: makeShotId(),
      label: `Shot ${shots.length + 1}`,
      startSec: Math.round(startSec * 100) / 100,
      endSec: Math.round(safeEnd * 100) / 100,
      cameraMode,
      focusSlot: settings?.chaseSlot ?? 0,
      speed: 1,
    };
    setShots((prev) => [...prev, newShot]);
    setExpandedShotId(newShot.id);
  };

  const handleAutoBuildReel = () => {
    if (!engine || !hud) return;
    stopPreview();
    const runs = analytics.stats.flatMap((st, slot) => {
      const track = engine.getRunTrackAt(slot);
      return st && track
        ? [{ track, slot, stats: st, comparison: analytics.comparisons[slot], offset: hud.clock.offsets[slot] || 0 }]
        : [];
    });
    const highlights = collectHighlights(runs, analytics.refSlot, hud.clock, hud.raceTimeline);
    const generated = autoBuildHighlightReel(highlights, hud.clock, {
      maxShots: maxAutoShots,
      cinematicPostFx: autoCinFx,
      defaultFocusSlot: hud.droneFocus ?? 0,
      hasMultipleRuns: loadedSlots.length > 1,
    });
    setShots(generated);
    setPreviewTimeSec(0);
    onToast?.(`Auto-built ${generated.length}-shot Highlight Reel (${computeSequenceDurationSec(generated).toFixed(1)}s).`);
  };

  const updateShot = (id: string, patch: Partial<MovieShot>) => {
    setShots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveShot = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= shots.length) return;
    setShots((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const duplicateShot = (idx: number) => {
    const src = shots[idx];
    if (!src) return;
    const copy: MovieShot = { ...src, id: makeShotId(), label: `${src.label} (Copy)` };
    setShots((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const deleteShot = (id: string) => {
    setShots((prev) => prev.filter((s) => s.id !== id));
    if (expandedShotId === id) setExpandedShotId(null);
  };

  const handleJumpToShot = (idx: number) => {
    const shot = shots[idx];
    if (!shot || !engine) return;
    const offset = getShotStartOffsetSec(shots, idx);
    setPreviewTimeSec(offset);
    applyShotToEngine(engine, shot, engine.getSettings());
    engine.clock.seekRelativeTick(shot.startSec * tickRate);
    engine.emitHudNow();
  };

  const handleExportJson = () => {
    const blob = new Blob([serializeSequenceJson(shots)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jumplab-sequence-${mapKey}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSequenceJson(text);
      if (!parsed.length) throw new Error('No valid shots found in JSON.');
      setShots(parsed);
      onToast?.(`Imported ${parsed.length} shot(s).`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Invalid sequence JSON.');
    } finally {
      e.target.value = '';
    }
  };

  const runExport = async (mode: 'continuous' | 'batch') => {
    if (!engine || !shots.length || exporting) return;
    stopPreview();
    setExportError(null);
    setExporting(true);
    setExportProgress(null);
    const ac = new AbortController();
    abortRef.current = ac;

    const opts: SequenceExportSettings = {
      resolution: expRes,
      fps: expFps,
      codec: 'vp9',
      quality: 'high',
      renderScale: 1,
      includeAudio: expAudio,
      includeWatermark: loadExportWatermarkPreference(),
      motionBlurSamples: expMbSamples,
      motionBlurShutterAngle: expMbShutter,
    };

    try {
      if (mode === 'continuous') {
        const res = await exportMovieSequence(engine, shots, opts, setExportProgress, ac.signal);
        onToast?.(`Exported movie: ${res.filename}`);
      } else {
        const results = await batchExportMovieSequence(engine, shots, opts, setExportProgress, ac.signal);
        onToast?.(`Batch exported ${results.length} shot clips.`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportError('Export cancelled.');
      } else {
        setExportError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      abortRef.current = null;
      setExporting(false);
    }
  };

  return (
    <div className="stage-dock" data-side="right">
      <aside
        id="movie-sequencer-panel"
        aria-label="Movie Sequencer"
        data-hud-panel="movie-sequencer"
        className="pointer-events-auto flex max-h-full w-[min(390px,94vw)] flex-col overflow-hidden rounded-xl border border-amber-500/35 bg-zinc-950/96 text-zinc-100 shadow-2xl backdrop-blur-md"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-semibold tracking-tight text-amber-200">
              Movie Sequencer
            </h2>
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              {shots.length} shot{shots.length === 1 ? '' : 's'} · {formatRunTime(totalDurationSec)}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close movie sequencer"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Auto-Highlight Reel + Actions */}
        <div className="shrink-0 space-y-2 border-b border-zinc-800/80 bg-zinc-900/50 p-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!engine || !hud || exporting}
              onClick={handleAutoBuildReel}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/30 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              Auto-Build Highlight Reel
            </button>
            <select
              aria-label="Max highlight shots"
              value={maxAutoShots}
              onChange={(e) => setMaxAutoShots(Number(e.target.value))}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-1.5 py-1.5 font-mono text-[10px] text-zinc-200"
            >
              {[3, 4, 6, 8, 12].map((n) => (
                <option key={n} value={n}>
                  {n} cuts
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={autoCinFx}
                onChange={(e) => setAutoCinFx(e.target.checked)}
                className="accent-amber-500"
              />
              Add Bloom/DoF on highlights
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={exporting}
                onClick={handleAddShotFromCurrent}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:border-amber-500/50 hover:text-amber-200"
              >
                <Plus className="h-3 w-3" /> Add Shot
              </button>
              <button
                type="button"
                title="Import sequence JSON"
                onClick={() => fileInputRef.current?.click()}
                className="rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 hover:text-zinc-100"
              >
                <Upload className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Export sequence JSON"
                disabled={!shots.length}
                onClick={handleExportJson}
                className="rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
              >
                <Download className="h-3 w-3" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleImportJson}
              />
            </div>
          </div>

          {/* Visual Stitched Timeline Bar */}
          {shots.length > 0 && (
            <div className="space-y-1">
              <div className="sequencer-timeline-bar">
                {shots.map((shot, i) => {
                  const dur = getShotOutputDurationSec(shot);
                  const pct = (dur / Math.max(0.01, totalDurationSec)) * 100;
                  const active = activeCursor?.shotIndex === i;
                  const color = SHOT_CAMERA_MODE_COLORS[shot.cameraMode];
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      title={`${i + 1}. ${shot.label} (${dur.toFixed(1)}s · ${SHOT_CAMERA_MODE_LABELS[shot.cameraMode]})`}
                      onClick={() => handleJumpToShot(i)}
                      style={{
                        width: `${Math.max(4, pct)}%`,
                        backgroundColor: active ? color : `${color}66`,
                        borderColor: active ? '#fff' : 'rgba(9,9,11,0.8)',
                      }}
                      className="sequencer-timeline-seg"
                    >
                      <span>{i + 1}</span>
                    </button>
                  );
                })}
                {previewing && (
                  <div
                    className="sequencer-playhead"
                    style={{ left: `${(previewTimeSec / Math.max(0.01, totalDurationSec)) * 100}%` }}
                  />
                )}
              </div>
              <div className="flex items-center justify-between font-mono text-[9.5px] text-zinc-500">
                <span>{formatRunTime(previewTimeSec)}</span>
                <button
                  type="button"
                  onClick={handleTogglePreview}
                  disabled={exporting}
                  className={`flex items-center gap-1 rounded px-2 py-0.5 font-sans text-[10.5px] font-semibold transition ${
                    previewing
                      ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/50'
                      : 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30'
                  }`}
                >
                  {previewing ? <><Square className="h-2.5 w-2.5 fill-current" /> Stop Preview</> : <><Play className="h-2.5 w-2.5 fill-current" /> Preview Reel</>}
                </button>
                <span>{formatRunTime(totalDurationSec)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Ordered Shot List */}
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5 text-[11px]">
          {shots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-900/30 p-5 text-center text-zinc-400">
              <Film className="mx-auto mb-1.5 h-6 w-6 text-zinc-600" />
              <p className="font-medium text-zinc-300">No shots in your movie yet.</p>
              <p className="mt-1 text-[10px]">
                Click <strong>Auto-Build Highlight Reel</strong> to stitch the best race moments automatically,
                or press <strong>Add Shot</strong> from the current timeline / A–B loop.
              </p>
            </div>
          ) : (
            shots.map((shot, i) => {
              const isExpanded = expandedShotId === shot.id;
              const isActive = previewing && activeCursor?.shotIndex === i;
              const color = SHOT_CAMERA_MODE_COLORS[shot.cameraMode];
              const outDur = getShotOutputDurationSec(shot);
              return (
                <div
                  key={shot.id}
                  className={`rounded-lg border transition ${
                    isActive
                      ? 'border-amber-400/70 bg-amber-500/10'
                      : 'border-zinc-800 bg-zinc-900/55 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 px-2 py-1.5">
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[9.5px] font-bold text-zinc-950"
                      style={{ backgroundColor: color }}
                    >
                      {i + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExpandedShotId(isExpanded ? null : shot.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-semibold text-zinc-200">{shot.label}</div>
                      <div className="flex items-center gap-1.5 font-mono text-[9.5px] text-zinc-400">
                        <span>
                          {shot.startSec.toFixed(1)}s → {shot.endSec.toFixed(1)}s
                        </span>
                        <span>·</span>
                        <span style={{ color }}>{SHOT_CAMERA_MODE_LABELS[shot.cameraMode]}</span>
                        <span>·</span>
                        <span>{shot.speed}×</span>
                        <span>({outDur.toFixed(1)}s)</span>
                        {shot.postFx?.enabled && (
                          <span className="rounded bg-amber-500/20 px-1 text-[8.5px] text-amber-300">
                            FX
                          </span>
                        )}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title="Jump to shot start"
                        onClick={() => handleJumpToShot(i)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
                      >
                        <Play className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Move up"
                        disabled={i === 0}
                        onClick={() => moveShot(i, -1)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-25"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Move down"
                        disabled={i === shots.length - 1}
                        onClick={() => moveShot(i, 1)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-25"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Duplicate shot"
                        onClick={() => duplicateShot(i)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete shot"
                        onClick={() => deleteShot(shot.id)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="space-y-2 border-t border-zinc-800/80 p-2.5 text-[10.5px]">
                      <input
                        type="text"
                        aria-label="Shot label"
                        value={shot.label}
                        onChange={(e) => updateShot(shot.id, { label: e.target.value })}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Start (s)</span>
                          <input
                            type="number"
                            step={0.1}
                            value={shot.startSec}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) {
                                updateShot(shot.id, { startSec: v, endSec: Math.max(v + 0.3, shot.endSec) });
                              }
                            }}
                            className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">End (s)</span>
                          <input
                            type="number"
                            step={0.1}
                            value={shot.endSec}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v) && v > shot.startSec + 0.2) {
                                updateShot(shot.id, { endSec: v });
                              }
                            }}
                            className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Camera</span>
                          <select
                            value={shot.cameraMode}
                            onChange={(e) =>
                              updateShot(shot.id, { cameraMode: e.target.value as ShotCameraMode })
                            }
                            className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-[11px]"
                          >
                            {CAMERA_MODES.map((m) => (
                              <option key={m} value={m}>
                                {SHOT_CAMERA_MODE_LABELS[m]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Focus Runner</span>
                          <select
                            disabled={loadedSlots.length === 0}
                            value={shot.focusSlot ?? 0}
                            onChange={(e) =>
                              updateShot(shot.id, { focusSlot: Number(e.target.value) })
                            }
                            className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-[11px] disabled:opacity-40"
                          >
                            {loadedSlots.map((s) => (
                              <option key={s.idx} value={s.idx}>
                                #{s.idx + 1} {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="space-y-1">
                        <span className="text-zinc-400">Playback Speed</span>
                        <div className="grid grid-cols-6 gap-1">
                          {SPEED_OPTIONS.map((sp) => (
                            <button
                              key={sp}
                              type="button"
                              onClick={() => updateShot(shot.id, { speed: sp })}
                              className={`rounded border py-0.5 font-mono text-[10px] ${
                                Math.abs(shot.speed - sp) < 0.01
                                  ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                              }`}
                            >
                              {sp}×
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Optional Post-FX Override */}
                      <div className="rounded border border-zinc-800 bg-zinc-950/70 p-2 space-y-1.5">
                        <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
                          <input
                            type="checkbox"
                            checked={Boolean(shot.postFx?.enabled)}
                            onChange={(e) =>
                              updateShot(shot.id, {
                                postFx: e.target.checked
                                  ? {
                                      enabled: true,
                                      bloomEnabled: true,
                                      bloomIntensity: 0.5,
                                      dofEnabled: false,
                                      dofAperture: 0.6,
                                      dofAutoFocus: true,
                                    }
                                  : undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          <span>Override Post-FX (Bloom / DoF)</span>
                        </label>
                        {shot.postFx?.enabled && (
                          <div className="grid grid-cols-2 gap-2 pt-0.5">
                            <label className="flex items-center gap-1 text-[10px] text-zinc-300">
                              <input
                                type="checkbox"
                                checked={Boolean(shot.postFx.bloomEnabled)}
                                onChange={(e) =>
                                  updateShot(shot.id, {
                                    postFx: { ...shot.postFx!, bloomEnabled: e.target.checked },
                                  })
                                }
                                className="accent-amber-500"
                              />
                              Bloom
                            </label>
                            <label className="flex items-center gap-1 text-[10px] text-zinc-300">
                              <input
                                type="checkbox"
                                checked={Boolean(shot.postFx.dofEnabled)}
                                onChange={(e) =>
                                  updateShot(shot.id, {
                                    postFx: { ...shot.postFx!, dofEnabled: e.target.checked },
                                  })
                                }
                                className="accent-amber-500"
                              />
                              Depth of Field
                            </label>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Export Footer */}
        <div className="shrink-0 space-y-2 border-t border-zinc-800 bg-zinc-900/60 p-2.5 text-[11px]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowExportOpts((v) => !v)}
              className="text-[10.5px] font-medium text-zinc-300 hover:text-amber-300"
            >
              {showExportOpts ? '▾' : '▸'} Export Settings ({expRes} · {expFps} FPS
              {expMbSamples > 1 ? ` · ${expMbSamples}× MB` : ''})
            </button>
            {shots.length > 0 && !exporting && (
              <button
                type="button"
                onClick={() => {
                  stopPreview();
                  setShots([]);
                }}
                className="text-[10px] text-zinc-500 hover:text-rose-300"
              >
                Clear All
              </button>
            )}
          </div>

          {showExportOpts && (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2 text-[10px]">
              <label className="space-y-0.5">
                <span className="text-zinc-400">Resolution</span>
                <select
                  value={expRes}
                  onChange={(e) => setExpRes(e.target.value as ExportResolutionPreset)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5"
                >
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p FHD</option>
                  <option value="1440p">1440p QHD</option>
                  <option value="4k">4K UHD</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-zinc-400">Frame Rate</span>
                <select
                  value={expFps}
                  onChange={(e) => setExpFps(Number(e.target.value) as ExportFps)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 font-mono"
                >
                  <option value={30}>30 FPS</option>
                  <option value={60}>60 FPS</option>
                  <option value={120}>120 FPS</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-zinc-400">Motion Blur</span>
                <select
                  value={expMbSamples}
                  onChange={(e) => setExpMbSamples(Number(e.target.value) as MotionBlurSamples)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 font-mono"
                >
                  <option value={1}>Off</option>
                  <option value={4}>4× Subframes</option>
                  <option value={8}>8× Subframes</option>
                  <option value={16}>16× Subframes</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-zinc-400">Shutter Angle</span>
                <select
                  disabled={expMbSamples <= 1}
                  value={expMbShutter}
                  onChange={(e) =>
                    setExpMbShutter(Number(e.target.value) as MotionBlurShutterAngle)
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 font-mono disabled:opacity-40"
                >
                  <option value={90}>90° Crisp</option>
                  <option value={180}>180° Film</option>
                  <option value={270}>270° Heavy</option>
                  <option value={360}>360° Full</option>
                </select>
              </label>
              <label className="col-span-2 flex cursor-pointer items-center gap-1.5 text-zinc-300">
                <input
                  type="checkbox"
                  checked={expAudio}
                  onChange={(e) => setExpAudio(e.target.checked)}
                  className="accent-amber-500"
                />
                Include stitched 48 kHz Opus TF2 audio
              </label>
            </div>
          )}

          {exporting && exportProgress && (
            <div className="space-y-1 rounded border border-amber-500/35 bg-amber-500/10 p-2 text-[10px]">
              <div className="flex items-center justify-between text-amber-200">
                <span className="flex items-center gap-1 truncate">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {exportProgress.detail}
                </span>
                <span className="font-mono font-bold">{exportProgress.percent}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-900">
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${exportProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {exportError && (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-200">
              {exportError}
            </div>
          )}

          {exporting ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="w-full rounded-lg border border-rose-500/60 bg-rose-500/20 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/30"
            >
              Cancel Export
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!shots.length || !engine}
                onClick={() => runExport('continuous')}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-2 py-1.5 font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
              >
                <Film className="h-3.5 w-3.5" />
                Export Movie
              </button>
              <button
                type="button"
                disabled={!shots.length || !engine}
                onClick={() => runExport('batch')}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 font-semibold text-zinc-200 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-40"
              >
                <FolderDown className="h-3.5 w-3.5" />
                Batch Clips
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
