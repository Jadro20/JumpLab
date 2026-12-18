import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Clapperboard,
  Copy,
  Film,
  Loader2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  getSupportedLiveCodecs,
  LiveRecordCodec,
  LiveRecordOptions,
} from '../engine/ClipRecorder';
import {
  loadExportWatermarkPreference,
  saveExportWatermarkPreference,
  YOUTUBE_CREDIT_TEXT,
} from '../engine/ExportWatermark';
import {
  checkWebCodecsSupport,
  computeExportBitrateMbps,
  EXPORT_RESOLUTION_PRESETS,
  ExportCodec,
  ExportFps,
  ExportQualityTier,
  ExportRangeMode,
  ExportRenderScale,
  ExportResolutionPreset,
  MotionBlurSamples,
  MotionBlurShutterAngle,
  resolveExportDimensions,
  runStudioExport,
  StudioExportOptions,
  StudioExportProgress,
  StudioExportResult,
} from '../engine/StudioExporter';
import { DualPovRenderer, HudFrameSnapshot } from '../modes/DualPovRenderer';

function formatClipTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

export interface LiveRecordLaunchConfig extends LiveRecordOptions {
  resolution: 'viewport' | '1080p' | '1440p';
}

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  engine: DualPovRenderer | null;
  hud: HudFrameSnapshot | null;
  onStartLiveRecord: (cfg: LiveRecordLaunchConfig) => void;
  onExportComplete: (result: StudioExportResult) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  engine,
  hud,
  onStartLiveRecord,
  onExportComplete,
}) => {
  const webCodecs = useMemo(() => checkWebCodecsSupport(), []);
  const liveCodecs = useMemo(() => getSupportedLiveCodecs(), []);

  const hasLoop =
    hud?.clock.loopA !== null &&
    hud?.clock.loopA !== undefined &&
    hud?.clock.loopB !== null &&
    hud?.clock.loopB !== undefined &&
    Math.abs(hud.clock.loopB - hud.clock.loopA) > 5;

  const tickRate = hud?.clock.tickRate || 66.666667;
  const minTimeSec = (hud?.clock.minRelativeTick ?? 0) / tickRate;
  const maxTimeSec = Math.max(0.5, (hud?.clock.maxRelativeTick ?? 667) / tickRate);

  const [tab, setTab] = useState<'studio' | 'live'>(webCodecs.video ? 'studio' : 'live');

  // Studio Render settings (defaults tuned for YouTube 1440p60 VP9 tier!)
  const [resolution, setResolution] = useState<ExportResolutionPreset>('1440p');
  const [fps, setFps] = useState<ExportFps>(60);
  const [codec, setCodec] = useState<ExportCodec>('vp9');
  const [quality, setQuality] = useState<ExportQualityTier>('high');
  const [renderScale, setRenderScale] = useState<ExportRenderScale>(1);
  const [rangeMode, setRangeMode] = useState<ExportRangeMode>(hasLoop ? 'loop' : 'full');
  const [includeLeadIn, setIncludeLeadIn] = useState<boolean>(false);
  const [customStartSec, setCustomStartSec] = useState<number>(0);
  const [customEndSec, setCustomEndSec] = useState<number>(10);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);
  const [motionBlurSamples, setMotionBlurSamples] = useState<MotionBlurSamples>(1);
  const [motionBlurShutterAngle, setMotionBlurShutterAngle] = useState<MotionBlurShutterAngle>(180);
  const [includeWatermark, setIncludeWatermark] = useState<boolean>(() =>
    loadExportWatermarkPreference(),
  );
  const [copiedCredit, setCopiedCredit] = useState<boolean>(false);

  // Quick Live Record settings
  const [liveResolution, setLiveResolution] = useState<'viewport' | '1080p' | '1440p'>('1440p');
  const [liveFps, setLiveFps] = useState<30 | 60>(60);
  const [liveBitrateMbps, setLiveBitrateMbps] = useState<number>(28);
  const [liveCodec, setLiveCodec] = useState<LiveRecordCodec>('auto');

  // Active render state
  const [rendering, setRendering] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
  const [progress, setProgress] = useState<StudioExportProgress | null>(null);
  const [lastResult, setLastResult] = useState<StudioExportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Sample playback settings on entry. Studio temporarily changes the clock while encoding.
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setLastResult(null);
    setRangeMode(hasLoop ? 'loop' : 'full');
    setCustomStartSec(Math.max(0, Math.round(Math.max(0, minTimeSec) * 10) / 10));
    setCustomEndSec(Math.round(maxTimeSec * 10) / 10);
    setPlaybackSpeed(hud?.clock.speed ?? 1);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !rendering) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, rendering, onClose]);

  if (!open) return null;

  const dims = resolveExportDimensions(resolution, engine?.getCanvas() ?? null);
  const bitrateMbps = computeExportBitrateMbps(dims.width, dims.height, fps, quality);

  // Compute clip duration & estimated size
  let rangeStartSec = includeLeadIn ? minTimeSec : Math.max(0, minTimeSec);
  let rangeEndSec = maxTimeSec;
  if (rangeMode === 'loop' && hasLoop && hud) {
    rangeStartSec = Math.min(hud.clock.loopA!, hud.clock.loopB!) / tickRate;
    rangeEndSec = Math.max(hud.clock.loopA!, hud.clock.loopB!) / tickRate;
  } else if (rangeMode === 'custom') {
    rangeStartSec = Math.max(minTimeSec, Math.min(maxTimeSec, customStartSec));
    rangeEndSec = Math.min(maxTimeSec, customEndSec);
  }
  const validRange = rangeEndSec > rangeStartSec;
  const clipDurationSec = validRange ? Math.max(0.1, rangeEndSec - rangeStartSec) / Math.max(0.05, playbackSpeed) : 0;
  const estFrames = validRange ? Math.max(2, Math.ceil(clipDurationSec * fps)) : 0;
  // VBR real-world average is ~65-75% of target bitrate peak on jump maps
  const estBytes = ((bitrateMbps * 1_000_000 * 0.72 + (includeAudio ? 192_000 : 0)) / 8) * clipDurationSec;

  const handleStartStudioRender = async () => {
    if (!engine || rendering) return;
    setErrorMsg(null);
    setLastResult(null);
    setRendering(true);
    const ac = new AbortController();
    abortRef.current = ac;

    setProgress(null);
    const opts: StudioExportOptions = {
      resolution,
      fps,
      codec,
      quality,
      renderScale,
      rangeMode,
      customStartSec,
      customEndSec,
      playbackSpeed,
      includeAudio: includeAudio && webCodecs.audio,
      includeLeadIn,
      includeWatermark,
      motionBlurSamples,
      motionBlurShutterAngle,
    };

    try {
      const result = await runStudioExport(engine, opts, (p) => setProgress(p), ac.signal);
      setLastResult(result);
      onExportComplete(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Render cancelled — viewport restored.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      abortRef.current = null;
      setRendering(false);
    }
  };

  const handleCancelRender = () => {
    abortRef.current?.abort();
  };

  const handleLaunchLive = async () => {
    if (!engine || rendering) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setRendering(true);
    setErrorMsg(null);
    setLiveStatus('Preparing live capture…');
    try {
      const { loopA, loopB, relativeTick } = engine.clock;
      const tick = hasLoop ? Math.min(loopA!, loopB!) : relativeTick;
      await engine.prepareCapture(tick, true, setLiveStatus, ac.signal);
      ac.signal.throwIfAborted();
      onStartLiveRecord({
        resolution: liveResolution, fps: liveFps, bitrateMbps: liveBitrateMbps, codec: liveCodec, includeWatermark,
      });
      onClose();
    } catch (err) {
      if (!ac.signal.aborted) setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRendering(false);
      abortRef.current = null;
    }
  };

  const handleToggleWatermark = (checked: boolean) => {
    setIncludeWatermark(checked);
    saveExportWatermarkPreference(checked);
  };

  const handleCopyYoutubeCredit = () => {
    navigator.clipboard?.writeText(YOUTUBE_CREDIT_TEXT).catch(() => {});
    setCopiedCredit(true);
    window.setTimeout(() => setCopiedCredit(false), 2000);
  };

  const creditCard = (
    <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-zinc-200">Credit JumpLab</div>
          <div className="truncate text-[10px] text-zinc-400" title={YOUTUBE_CREDIT_TEXT}>
            {YOUTUBE_CREDIT_TEXT}
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopyYoutubeCredit}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300"
        >
          {copiedCredit ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-300">Copied!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy YouTube credit</span>
            </>
          )}
        </button>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
        <input
          type="checkbox"
          disabled={rendering}
          checked={includeWatermark}
          onChange={(e) => handleToggleWatermark(e.target.checked)}
          className="accent-amber-500"
        />
        <span>Include subtle &quot;JumpLab · by Jadro&quot; corner badge on export</span>
      </label>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight">Export Video / Render Studio</h2>
          </div>
          <button
            type="button"
            disabled={rendering}
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid shrink-0 grid-cols-2 gap-1 border-b border-zinc-800/80 bg-zinc-900/60 p-1.5">
          <button
            type="button"
            disabled={rendering}
            onClick={() => setTab('studio')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'studio'
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Studio Render (YouTube 1440p / 4K)
          </button>
          <button
            type="button"
            disabled={rendering}
            onClick={() => setTab('live')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'live'
                ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
            }`}
          >
            <Circle className="h-3 w-3 fill-current" />
            Quick Live Record
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {tab === 'studio' ? (
            <>
              {/* Color & Quality Callout */}
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] leading-relaxed text-emerald-200/90">
                <strong className="text-emerald-300">Exact Color + Zero Frame Drops:</strong>{' '}
                Renders frame-by-frame at full resolution with explicit{' '}
                <span className="font-mono">BT.709</span> color tags and high-bitrate VBR so
                colors match your viewport and YouTube assigns its high-bitrate{' '}
                <span className="font-mono">1440p+ VP9</span> encoder.
              </div>

              {!webCodecs.video && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  WebCodecs VideoEncoder is not available in this browser. Switch to{' '}
                  <strong>Quick Live Record</strong> or open JumpLab in Chrome / Edge.
                </div>
              )}

              {/* Resolution */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-300">Resolution</span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {dims.width} × {dims.height}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {EXPORT_RESOLUTION_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={rendering}
                      onClick={() => setResolution(p.id)}
                      className={`rounded-lg border px-2 py-1.5 text-center transition ${
                        resolution === p.id
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="font-semibold">{p.shortLabel}</div>
                      <div className="text-[9px] text-zinc-400">
                        {p.id === '1440p' ? 'YouTube ★' : p.id === 'viewport' ? 'Window' : p.hint.split(' ')[0]}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Frame Rate + Codec + SSAA */}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Frame Rate</span>
                  <div className="grid grid-cols-3 gap-1">
                    {([30, 60, 120] as ExportFps[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        disabled={rendering}
                        onClick={() => setFps(f)}
                        className={`rounded-md border py-1 font-mono text-[11px] transition ${
                          fps === f
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Codec</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'vp9', label: 'VP9' },
                        { id: 'av1', label: 'AV1' },
                      ] as const
                    ).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={rendering}
                        onClick={() => setCodec(c.id)}
                        className={`rounded-md border py-1 font-mono text-[11px] transition ${
                          codec === c.id
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Supersampling</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { v: 1 as ExportRenderScale, label: '1× Native' },
                        { v: 1.5 as ExportRenderScale, label: '1.5× SSAA' },
                      ]
                    ).map((s) => (
                      <button
                        key={s.v}
                        type="button"
                        disabled={rendering}
                        onClick={() => setRenderScale(s.v)}
                        className={`rounded-md border py-1 text-[11px] transition ${
                          renderScale === s.v
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quality Tier */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-300">Bitrate Quality</span>
                  <span className="font-mono text-[11px] text-amber-300">
                    {bitrateMbps} Mbps VBR · ~{formatBytes(estBytes)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'standard', label: 'Standard', desc: 'Smaller file' },
                      { id: 'high', label: 'High (YouTube)', desc: 'Crisp fast motion' },
                      { id: 'ultra', label: 'Ultra Master', desc: 'Editing / archival' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      disabled={rendering}
                      onClick={() => setQuality(q.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-left transition ${
                        quality === q.id
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="font-semibold">{q.label}</div>
                      <div className="text-[10px] text-zinc-400">{q.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Render Engine 2.0 Shutter-Angle Motion Blur */}
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5">
                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">
                    Motion Blur <span className="font-normal text-zinc-500">(HLAE)</span>
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {([1, 4, 8, 16] as MotionBlurSamples[]).map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={rendering}
                        onClick={() => setMotionBlurSamples(n)}
                        className={`rounded-md border py-1 font-mono text-[10.5px] transition ${
                          motionBlurSamples === n
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {n === 1 ? 'Off' : `${n}×`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Shutter Angle</span>
                  <div className="grid grid-cols-4 gap-1">
                    {([90, 180, 270, 360] as MotionBlurShutterAngle[]).map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        disabled={rendering || motionBlurSamples <= 1}
                        onClick={() => setMotionBlurShutterAngle(deg)}
                        className={`rounded-md border py-1 font-mono text-[10.5px] transition disabled:opacity-35 ${
                          motionBlurShutterAngle === deg
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Clip Range + Speed */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Clip Range</span>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      disabled={rendering || !hasLoop}
                      title={hasLoop ? 'Export A-B Loop' : 'Set I / O loop markers on the timeline first'}
                      onClick={() => setRangeMode('loop')}
                      className={`rounded-md border py-1 text-[11px] transition disabled:opacity-35 ${
                        rangeMode === 'loop'
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      A–B Loop
                    </button>
                    <button
                      type="button"
                      disabled={rendering}
                      onClick={() => setRangeMode('full')}
                      className={`rounded-md border py-1 text-[11px] transition ${
                        rangeMode === 'full'
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      Full Run
                    </button>
                    <button
                      type="button"
                      disabled={rendering}
                      onClick={() => setRangeMode('custom')}
                      className={`rounded-md border py-1 text-[11px] transition ${
                        rangeMode === 'custom'
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Playback Speed</span>
                  <div className="grid grid-cols-4 gap-1">
                    {[0.25, 0.5, 1, 1.5].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        disabled={rendering}
                        onClick={() => setPlaybackSpeed(sp)}
                        className={`rounded-md border py-1 font-mono text-[11px] transition ${
                          Math.abs(playbackSpeed - sp) < 0.01
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {sp}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {rangeMode === 'full' && minTimeSec < -0.2 && (
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                  <input
                    type="checkbox"
                    disabled={rendering}
                    checked={includeLeadIn}
                    onChange={(e) => setIncludeLeadIn(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Include prespeed lead-in before timer start ({minTimeSec.toFixed(1)}s → 0.0s)
                </label>
              )}

              {rangeMode === 'custom' && (
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">Start (sec)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={minTimeSec}
                      max={maxTimeSec}
                      disabled={rendering}
                      value={customStartSec}
                      onChange={(e) => setCustomStartSec(Number(e.target.value))}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">End (sec)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={minTimeSec}
                      max={maxTimeSec}
                      disabled={rendering}
                      value={customEndSec}
                      onChange={(e) => setCustomEndSec(Number(e.target.value))}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100"
                    />
                  </label>
                </div>
              )}

              {!validRange && <p role="alert" className="text-xs text-rose-300">
                Choose an end time after the start within this replay.
              </p>}
              {/* Audio Toggle + Summary Strip */}
              <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                  <input
                    type="checkbox"
                    disabled={rendering || !webCodecs.audio}
                    checked={includeAudio && webCodecs.audio}
                    onChange={(e) => setIncludeAudio(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                  <span>Include TF2 Audio (48 kHz Opus)</span>
                </label>
                <span className="font-mono text-[11px] text-zinc-400">
                  {formatClipTime(clipDurationSec)} · {estFrames.toLocaleString()} frames
                </span>
              </div>

              {creditCard}

              {/* Active Render Progress */}
              {rendering && progress && (
                <div className="space-y-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-200">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {progress.detail}
                    </span>
                    <span className="font-mono font-bold text-amber-300">{progress.percent}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-900">
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
                    <span>
                      Frame {progress.currentFrame.toLocaleString()} /{' '}
                      {progress.totalFrames.toLocaleString()}
                    </span>
                    <span>
                      Elapsed {progress.elapsedSec.toFixed(1)}s
                      {progress.etaSec !== null ? ` · ETA ~${Math.ceil(progress.etaSec)}s` : ''}
                    </span>
                  </div>
                </div>
              )}

              {/* Success Result */}
              {lastResult && !rendering && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-[11px] text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">Downloaded {lastResult.filename}</div>
                    <div className="font-mono text-[10px] text-emerald-300/80">
                      {lastResult.width}×{lastResult.height} @ {lastResult.fps} FPS ·{' '}
                      {lastResult.codecLabel} · {lastResult.colorSpaceLabel} ·{' '}
                      {formatBytes(lastResult.sizeBytes)}
                      {lastResult.hasAudio ? ' · Opus Audio' : ' · Video only'} · rendered in{' '}
                      {lastResult.renderDurationSec.toFixed(1)}s
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                  {errorMsg}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-1">
                {rendering ? (
                  <button
                    type="button"
                    onClick={handleCancelRender}
                    className="rounded-lg border border-rose-500/60 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    Cancel Render
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={!webCodecs.video || !engine || !validRange}
                      onClick={handleStartStudioRender}
                      className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
                    >
                      <Film className="h-3.5 w-3.5" />
                      Render {dims.width}×{dims.height} Video
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            /* Quick Live Record Tab */
            <>
              <fieldset disabled={rendering} className="min-w-0 space-y-3">
              <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-[11px] leading-relaxed text-zinc-300">
                Records your live viewport in real time—ideal when flying Free-Cam manually or
                scrubbing on the fly. For guaranteed 0 dropped frames &amp; exact BT.709 color on
                YouTube, use <strong>Studio Render</strong>.
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Capture Resolution</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'viewport', label: 'Window' },
                        { id: '1080p', label: '1080p' },
                        { id: '1440p', label: '1440p' },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setLiveResolution(r.id)}
                        className={`rounded-md border py-1.5 text-[11px] font-medium transition ${
                          liveResolution === r.id
                            ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="font-semibold text-zinc-300">Frame Rate</span>
                  <div className="grid grid-cols-2 gap-1">
                    {([30, 60] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setLiveFps(f)}
                        className={`rounded-md border py-1.5 font-mono text-[11px] transition ${
                          liveFps === f
                            ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {f} FPS
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-300">Video Bitrate</span>
                  <span className="font-mono text-[11px] text-rose-300">{liveBitrateMbps} Mbps</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[16, 28, 42, 60].map((mbps) => (
                    <button
                      key={mbps}
                      type="button"
                      onClick={() => setLiveBitrateMbps(mbps)}
                      className={`rounded-md border py-1 font-mono text-[11px] transition ${
                        liveBitrateMbps === mbps
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {mbps} Mbps
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="font-semibold text-zinc-300">Container &amp; Codec</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'auto' as LiveRecordCodec, label: 'Auto', ok: true },
                      { id: 'vp9' as LiveRecordCodec, label: 'VP9 .webm', ok: liveCodecs.vp9 },
                      { id: 'av1' as LiveRecordCodec, label: 'AV1 .webm', ok: liveCodecs.av1 },
                      {
                        id: 'h264-mp4' as LiveRecordCodec,
                        label: 'H.264 .mp4',
                        ok: liveCodecs.h264Mp4,
                      },
                    ]
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!c.ok}
                      onClick={() => setLiveCodec(c.id)}
                      className={`rounded-md border py-1 text-[11px] transition disabled:opacity-35 ${
                        liveCodec === c.id
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {creditCard}
              </fieldset>
              {rendering && <p role="status" className="text-xs text-amber-300">{liveStatus}</p>}
              {errorMsg && <p role="alert" className="text-xs text-rose-300">{errorMsg}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={rendering ? handleCancelRender : onClose}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!engine || rendering}
                  onClick={handleLaunchLive}
                  className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40"
                >
                  <Circle className="h-3 w-3 fill-current" />
                  Start Live Recording
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
