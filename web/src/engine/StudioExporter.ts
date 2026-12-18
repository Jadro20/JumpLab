import { DualPovRenderer } from '../modes/DualPovRenderer';
import { drawSyncViewWatermark } from './ExportWatermark';
import {
  buildOpusHead,
  colorSpaceToWebmMetadata,
  muxWebm,
  WebmAudioTrackConfig,
  WebmColorMetadata,
  WebmEncodedChunk,
} from './WebmMuxer';

export type ExportResolutionPreset = 'viewport' | '720p' | '1080p' | '1440p' | '4k';
export type ExportFps = 30 | 60 | 120;
export type ExportCodec = 'vp9' | 'av1';
export type ExportQualityTier = 'standard' | 'high' | 'ultra';
export type ExportRangeMode = 'loop' | 'full' | 'custom';
export type ExportRenderScale = 1 | 1.5;
export type MotionBlurSamples = 1 | 4 | 8 | 16;
export type MotionBlurShutterAngle = 90 | 180 | 270 | 360;

export interface StudioExportOptions {
  resolution: ExportResolutionPreset;
  fps: ExportFps;
  codec: ExportCodec;
  quality: ExportQualityTier;
  renderScale: ExportRenderScale;
  rangeMode: ExportRangeMode;
  /** Start relative time (seconds) when rangeMode === 'custom' */
  customStartSec: number;
  /** End relative time (seconds) when rangeMode === 'custom' */
  customEndSec: number;
  /** Playback speed multiplier during render (e.g. 1.0, 0.5, 0.25) */
  playbackSpeed: number;
  /** Render sample-accurate 48 kHz stereo TF2 audio into the clip */
  includeAudio: boolean;
  /** Include prespeed lead-in (t < 0) when exporting Full Run */
  includeLeadIn: boolean;
  /** Composite subtle SyncView corner badge onto exported frames */
  includeWatermark?: boolean;
  /** Render Engine 2.0: offline shutter-angle motion blur subframes (1 = disabled, 4/8/16 = enabled) */
  motionBlurSamples?: MotionBlurSamples;
  /** Render Engine 2.0: shutter angle in degrees (90/180/270/360, default 180°) */
  motionBlurShutterAngle?: MotionBlurShutterAngle;
}

export interface StudioExportProgress {
  phase: 'preparing' | 'rendering' | 'audio' | 'muxing' | 'done';
  currentFrame: number;
  totalFrames: number;
  percent: number;
  elapsedSec: number;
  etaSec: number | null;
  detail: string;
}

export interface StudioExportResult {
  filename: string;
  sizeBytes: number;
  width: number;
  height: number;
  fps: number;
  codecLabel: string;
  colorSpaceLabel: string;
  hasAudio: boolean;
  renderDurationSec: number;
}

export interface ResolutionSpec {
  id: ExportResolutionPreset;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  hint: string;
}

export const EXPORT_RESOLUTION_PRESETS: ResolutionSpec[] = [
  { id: '720p', label: '720p HD', shortLabel: '720p', width: 1280, height: 720, hint: 'Fast share' },
  { id: '1080p', label: '1080p Full HD', shortLabel: '1080p', width: 1920, height: 1080, hint: 'Standard HD' },
  {
    id: '1440p',
    label: '1440p QHD',
    shortLabel: '1440p',
    width: 2560,
    height: 1440,
    hint: 'YouTube VP9 tier',
  },
  { id: '4k', label: '4K UHD', shortLabel: '4K', width: 3840, height: 2160, hint: 'Max YouTube quality' },
  {
    id: 'viewport',
    label: 'Viewport',
    shortLabel: 'Native',
    width: 0,
    height: 0,
    hint: 'Current window size',
  },
];

export function resolveExportDimensions(
  preset: ExportResolutionPreset,
  canvas: HTMLCanvasElement | null,
): { width: number; height: number } {
  if (preset === 'viewport') {
    const w = Math.max(320, Math.round(canvas?.clientWidth || 1920));
    const h = Math.max(180, Math.round(canvas?.clientHeight || 1080));
    return { width: w & ~1, height: h & ~1 };
  }
  const spec = EXPORT_RESOLUTION_PRESETS.find((p) => p.id === preset);
  return spec ? { width: spec.width, height: spec.height } : { width: 2560, height: 1440 };
}

/**
 * Computes YouTube-recommended high-motion VBR video bitrate (in Mbps) for a given
 * resolution, framerate, and quality tier.
 */
export function computeExportBitrateMbps(
  width: number,
  height: number,
  fps: ExportFps,
  tier: ExportQualityTier,
): number {
  const areaScale = Math.max(0.4, (width * height) / (1920 * 1080));
  const fpsScale = Math.pow(fps / 60, 0.72);
  const base1080p60 = tier === 'standard' ? 16 : tier === 'high' ? 25 : 40;
  const raw = base1080p60 * areaScale * fpsScale;
  return Math.round(Math.max(8, Math.min(140, raw)));
}

export function checkWebCodecsSupport(): { video: boolean; audio: boolean } {
  return {
    video: typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined',
    audio:
      typeof AudioEncoder !== 'undefined' &&
      typeof AudioData !== 'undefined' &&
      typeof OfflineAudioContext !== 'undefined',
  };
}

export async function pickSupportedVideoConfig(
  codec: ExportCodec,
  width: number,
  height: number,
  fps: number,
  bitrateBps: number,
): Promise<{
  config: VideoEncoderConfig;
  webmCodecId: 'V_VP9' | 'V_AV1';
  codecLabel: string;
} | null> {
  const candidates: Array<{
    codecStr: string;
    webmCodecId: 'V_VP9' | 'V_AV1';
    label: string;
    hw: HardwareAcceleration;
  }> =
    codec === 'av1'
      ? [
          { codecStr: 'av01.0.12M.08', webmCodecId: 'V_AV1', label: 'AV1 Main', hw: 'no-preference' },
          { codecStr: 'av01.0.12M.08', webmCodecId: 'V_AV1', label: 'AV1 Main (SW)', hw: 'prefer-software' },
          { codecStr: 'av01.0.09M.08', webmCodecId: 'V_AV1', label: 'AV1 L4.1', hw: 'prefer-software' },
          // Fallback to VP9 if AV1 unavailable
          { codecStr: 'vp09.00.51.08', webmCodecId: 'V_VP9', label: 'VP9 Profile 0', hw: 'prefer-software' },
        ]
      : [
          // Software libvpx VP9 gives exact BT.709 color fidelity & clean VBR at 1440p/4K across all GPUs
          { codecStr: 'vp09.00.51.08', webmCodecId: 'V_VP9', label: 'VP9 Profile 0', hw: 'prefer-software' },
          { codecStr: 'vp09.00.51.08', webmCodecId: 'V_VP9', label: 'VP9 Profile 0', hw: 'no-preference' },
          { codecStr: 'vp09.00.50.08', webmCodecId: 'V_VP9', label: 'VP9 L5.0', hw: 'prefer-software' },
          { codecStr: 'vp09.00.41.08', webmCodecId: 'V_VP9', label: 'VP9 L4.1', hw: 'prefer-software' },
        ];

  for (const c of candidates) {
    const cfg: VideoEncoderConfig = {
      codec: c.codecStr,
      width,
      height,
      bitrate: bitrateBps,
      bitrateMode: 'variable',
      framerate: fps,
      hardwareAcceleration: c.hw,
      latencyMode: 'quality',
    };
    try {
      const support = await VideoEncoder.isConfigSupported(cfg);
      if (support.supported && support.config) {
        return {
          config: support.config,
          webmCodecId: c.webmCodecId,
          codecLabel: c.label,
        };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function copyBufferSource(src: AllowSharedBufferSource): Uint8Array {
  if (ArrayBuffer.isView(src)) {
    const out = new Uint8Array(src.byteLength);
    out.set(new Uint8Array(src.buffer, src.byteOffset, src.byteLength));
    return out;
  }
  const out = new Uint8Array(src.byteLength);
  out.set(new Uint8Array(src));
  return out;
}

export function formatColorSpaceLabel(meta: WebmColorMetadata): string {
  const mat =
    meta.matrixCoefficients === 1
      ? 'BT.709'
      : meta.matrixCoefficients === 6
        ? 'SMPTE-170M'
        : meta.matrixCoefficients === 5
          ? 'BT.470BG'
          : 'RGB';
  const rng = meta.range === 2 ? 'Full' : 'TV';
  return `${mat} (${rng})`;
}

export async function encodeAudioBufferToOpus(
  audioBuf: AudioBuffer,
  signal?: AbortSignal,
): Promise<{
  chunks: WebmEncodedChunk[];
  codecPrivate?: Uint8Array;
} | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }

  const sampleRate = audioBuf.sampleRate;
  const channels = Math.min(2, audioBuf.numberOfChannels);
  const cfg: AudioEncoderConfig = {
    codec: 'opus',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 192_000,
  };

  const support = await AudioEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
  if (!support.supported) return null;

  const chunks: WebmEncodedChunk[] = [];
  let codecPrivate: Uint8Array | undefined;
  let encodeError: Error | null = null;

  const encoder = new AudioEncoder({
    output(chunk, meta) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      chunks.push({
        track: 2,
        timestampMs: Math.max(0, Math.round(chunk.timestamp / 1000)),
        isKey: true,
        data: bytes,
      });
      if (!codecPrivate && meta?.decoderConfig?.description) {
        codecPrivate = copyBufferSource(meta.decoderConfig.description);
      }
    },
    error(err) {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  try {
    encoder.configure(cfg);

    const frameSize = 960; // 20 ms @ 48 kHz
    const totalSamples = audioBuf.length;
    const ch0 = audioBuf.getChannelData(0);
    const ch1 = channels > 1 ? audioBuf.getChannelData(1) : ch0;

    for (let offset = 0; offset < totalSamples; offset += frameSize) {
      if (signal?.aborted) return null;
      if (encodeError) throw encodeError;

      const count = Math.min(frameSize, totalSamples - offset);
      const planar = new Float32Array(count * channels);
      planar.set(ch0.subarray(offset, offset + count), 0);
      if (channels > 1) {
        planar.set(ch1.subarray(offset, offset + count), count);
      }

      const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: timestampUs,
        data: planar,
      });
      try {
        encoder.encode(audioData);
      } finally {
        audioData.close();
      }

      if (encoder.encodeQueueSize > 16) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (encodeError) throw encodeError;

  return {
    chunks,
    codecPrivate: codecPrivate ?? buildOpusHead(channels, sampleRate, 312),
  };
}

/**
 * Deterministic frame-by-frame Studio Renderer powered by WebCodecs.
 * Renders exact 1080p / 1440p / 4K frames with zero dropped frames, optional 1.5x SSAA,
 * explicit BT.709 color tagging, and sample-accurate 48 kHz Opus TF2 audio.
 */
export async function runStudioExport(
  engine: DualPovRenderer,
  options: StudioExportOptions,
  onProgress: (p: StudioExportProgress) => void,
  signal?: AbortSignal,
): Promise<StudioExportResult> {
  const support = checkWebCodecsSupport();
  if (!support.video) {
    throw new Error(
      'WebCodecs VideoEncoder is not available in this browser. Use Quick Live Record or a Chromium-based browser (Chrome / Edge).',
    );
  }

  const canvas = engine.getCanvas();
  const { width, height } = resolveExportDimensions(options.resolution, canvas);
  const fps = options.fps;
  const speed = Math.max(0.05, Math.min(4.0, options.playbackSpeed));
  const bitrateMbps = computeExportBitrateMbps(width, height, fps, options.quality);
  const bitrateBps = bitrateMbps * 1_000_000;

  // Determine start & end relative ticks
  const clock = engine.clock;
  const tickRate = clock.tickRate;
  let startTick = options.includeLeadIn ? clock.minRelativeTick : Math.max(0, clock.minRelativeTick);
  let endTick = clock.maxRelativeTick;

  if (options.rangeMode === 'loop' && clock.loopA !== null && clock.loopB !== null) {
    startTick = Math.min(clock.loopA, clock.loopB);
    endTick = Math.max(clock.loopA, clock.loopB);
  } else if (options.rangeMode === 'custom') {
    startTick = Math.max(
      clock.minRelativeTick,
      Math.min(clock.maxRelativeTick, options.customStartSec * tickRate),
    );
    endTick = Math.min(clock.maxRelativeTick, options.customEndSec * tickRate);
  }
  if (!Number.isFinite(endTick - startTick) || endTick <= startTick) {
    throw new Error('Choose an end time after the start within this replay.');
  }

  const demoDurationSec = Math.max(0.1, (endTick - startTick) / tickRate);
  const outputDurationSec = demoDurationSec / speed;
  const totalFrames = Math.max(2, Math.ceil(outputDurationSec * fps));

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    percent: 0,
    elapsedSec: 0,
    etaSec: null,
    detail: `Configuring ${width}×${height} @ ${fps} FPS (${bitrateMbps} Mbps)…`,
  });

  const picked = await pickSupportedVideoConfig(options.codec, width, height, fps, bitrateBps);
  if (!picked) {
    throw new Error(
      `Browser VideoEncoder could not configure ${options.codec.toUpperCase()} at ${width}×${height} ${fps} FPS.`,
    );
  }

  await engine.prepareCapture(startTick, options.includeAudio, detail => onProgress({
    phase: 'preparing', currentFrame: 0, totalFrames, percent: 0, elapsedSec: 0, etaSec: null, detail,
  }), signal);
  signal?.throwIfAborted();

  // Save playback state to restore cleanly after render
  const prevTick = clock.relativeTick;
  const prevPlaying = clock.playing;
  const prevReverse = clock.reverse;
  const prevLoopEnabled = clock.loopEnabled;
  const prevSpeed = clock.speed;

  const videoChunks: WebmEncodedChunk[] = [];
  let videoCodecPrivate: Uint8Array | undefined;
  let capturedColorSpace: VideoColorSpaceInit | null = null;
  let encodeError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output(chunk, meta) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      videoChunks.push({
        track: 1,
        timestampMs: Math.max(0, Math.round(chunk.timestamp / 1000)),
        isKey: chunk.type === 'key',
        data: bytes,
      });
      if (!capturedColorSpace && meta?.decoderConfig?.colorSpace) {
        capturedColorSpace = meta.decoderConfig.colorSpace;
      }
      if (!videoCodecPrivate && meta?.decoderConfig?.description) {
        videoCodecPrivate = copyBufferSource(meta.decoderConfig.description);
      }
    },
    error(err) {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  // Downsample canvas when supersampling (1.5x SSAA) or if GPU clamped canvas dims
  let downsampleCanvas: HTMLCanvasElement | null = null;
  let downsampleCtx: CanvasRenderingContext2D | null = null;

  const renderStartedAt = performance.now();
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(fps, Math.round(fps * 2)); // 2-second YouTube GOP

  let capturedAudioEvents: ReturnType<ReturnType<DualPovRenderer['getSoundEngine']>['endOfflineCapture']> =
    [];

  try {
    videoEncoder.configure(picked.config);
    clock.seekRelativeTick(startTick);
    clock.reverse = false;
    clock.loopEnabled = false;
    clock.speed = speed;
    clock.playing = true;

    const { renderWidth, renderHeight } = engine.beginOfflineRender(
      width,
      height,
      options.renderScale,
      options.includeAudio,
    );

    if (renderWidth !== width || renderHeight !== height || options.includeWatermark) {
      downsampleCanvas = document.createElement('canvas');
      downsampleCanvas.width = width;
      downsampleCanvas.height = height;
      downsampleCtx = downsampleCanvas.getContext('2d', {
        alpha: false,
        colorSpace: 'srgb',
      });
      if (!downsampleCtx) throw new Error('Cannot create the export canvas. Try a smaller resolution.');
      downsampleCtx.imageSmoothingEnabled = true;
      downsampleCtx.imageSmoothingQuality = 'high';
    }

    const dtFrame = 1 / fps;
    const mbSamples = options.motionBlurSamples ?? 1;
    const mbShutter = options.motionBlurShutterAngle ?? 180;
    let lastUiYield = performance.now();

    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) {
        throw new DOMException('Render cancelled', 'AbortError');
      }
      if (encodeError) throw encodeError;

      const outTimeSec = f * dtFrame;
      // Frame 0 renders exactly at startTick; subsequent frames advance by dtFrame (with optional HLAE-style shutter blur)
      if (mbSamples > 1 && f > 0) {
        engine.stepOfflineFrameWithMotionBlur(
          dtFrame,
          outTimeSec,
          options.includeAudio ? outTimeSec : null,
          mbSamples,
          mbShutter,
        );
      } else {
        engine.stepOfflineFrame(f === 0 ? 0 : dtFrame, outTimeSec, options.includeAudio ? outTimeSec : null);
      }

      let frameSource: CanvasImageSource = canvas;
      if (downsampleCanvas && downsampleCtx) {
        downsampleCtx.drawImage(canvas, 0, 0, width, height);
        if (options.includeWatermark) {
          drawSyncViewWatermark(downsampleCtx, width, height);
        }
        frameSource = downsampleCanvas;
      }

      const timestampUs = Math.round((f * 1_000_000) / fps);
      const vFrame = new VideoFrame(frameSource, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });

      try {
        videoEncoder.encode(vFrame, { keyFrame: f % keyFrameInterval === 0 });
      } finally {
        vFrame.close();
      }

      // Apply encoder backpressure so RAM stays flat even on 4K 60fps renders
      while (videoEncoder.encodeQueueSize > 6) {
        if (signal?.aborted) {
          throw new DOMException('Render cancelled', 'AbortError');
        }
        if (encodeError) throw encodeError;
        await new Promise((r) => setTimeout(r, 4));
      }

      const now = performance.now();
      if (now - lastUiYield >= 45 || f === totalFrames - 1) {
        lastUiYield = now;
        const elapsedSec = (now - renderStartedAt) / 1000;
        const doneCount = f + 1;
        const pct = Math.min(94, Math.round((doneCount / totalFrames) * 94));
        const fpsRate = doneCount / Math.max(0.05, elapsedSec);
        const etaSec = doneCount >= 4 ? Math.max(0, (totalFrames - doneCount) / fpsRate) : null;
        onProgress({
          phase: 'rendering',
          currentFrame: doneCount,
          totalFrames,
          percent: pct,
          elapsedSec,
          etaSec,
          detail: `Rendering ${width}×${height} @ ${fps} FPS${mbSamples > 1 ? ` · ${mbSamples}× MB` : ''} (${fpsRate.toFixed(1)} render fps)`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (options.includeAudio) {
      capturedAudioEvents = engine.getSoundEngine().endOfflineCapture();
    }

    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      percent: 95,
      elapsedSec: (performance.now() - renderStartedAt) / 1000,
      etaSec: 1,
      detail: 'Finalizing video bitstream…',
    });

    await videoEncoder.flush();
    if (encodeError) throw encodeError;
    if (!videoChunks.length) throw new Error('No video frames were encoded. Try a different codec or lower resolution.');
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore
    }
    if (options.includeAudio) {
      // Ensure capture flag is always cleared even on abort/error
      engine.getSoundEngine().endOfflineCapture();
    }
    clock.seekRelativeTick(prevTick);
    clock.playing = prevPlaying;
    clock.reverse = prevReverse;
    clock.loopEnabled = prevLoopEnabled;
    clock.speed = prevSpeed;
    engine.endOfflineRender();
  }

  // Encode offline TF2 audio (48 kHz stereo Opus)
  let audioTrackConfig: WebmAudioTrackConfig | null = null;
  let audioChunks: WebmEncodedChunk[] = [];
  if (options.includeAudio && support.audio) {
    onProgress({
      phase: 'audio',
      currentFrame: totalFrames,
      totalFrames,
      percent: 96,
      elapsedSec: (performance.now() - renderStartedAt) / 1000,
      etaSec: 1,
      detail: 'Mixing & encoding 48 kHz Opus TF2 audio…',
    });
    try {
      const renderedAudio = await engine
        .getSoundEngine()
        .renderOfflineAudio(capturedAudioEvents, outputDurationSec, 48000);
      if (renderedAudio && !signal?.aborted) {
        const encoded = await encodeAudioBufferToOpus(renderedAudio, signal);
        if (encoded && encoded.chunks.length > 0) {
          audioChunks = encoded.chunks;
          audioTrackConfig = {
            codec: 'A_OPUS',
            sampleRate: 48000,
            channels: 2,
            codecPrivate: encoded.codecPrivate,
          };
        }
      }
    } catch {
      // Non-fatal: still save the crisp video track if audio encoding fails
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Render cancelled', 'AbortError');
  }

  onProgress({
    phase: 'muxing',
    currentFrame: totalFrames,
    totalFrames,
    percent: 98,
    elapsedSec: (performance.now() - renderStartedAt) / 1000,
    etaSec: 0,
    detail: 'Muxing WebM container with BT.709 color tags & seek index…',
  });

  const colorMeta = colorSpaceToWebmMetadata(capturedColorSpace);
  const allChunks = audioChunks.length > 0 ? [...videoChunks, ...audioChunks] : videoChunks;
  const blob = muxWebm(
    {
      codec: picked.webmCodecId,
      width,
      height,
      fps,
      codecPrivate: videoCodecPrivate,
      color: colorMeta,
    },
    audioTrackConfig,
    allChunks,
    Math.round(outputDurationSec * 1000),
  );

  const mapSlug = (engine.getLoadedMapName() ?? 'clip').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const resTag =
    options.resolution === 'viewport' ? `${width}x${height}` : options.resolution;
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `jumplab-${mapSlug}-${resTag}-${fps}fps-${ts}.webm`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);

  const renderDurationSec = (performance.now() - renderStartedAt) / 1000;
  onProgress({
    phase: 'done',
    currentFrame: totalFrames,
    totalFrames,
    percent: 100,
    elapsedSec: renderDurationSec,
    etaSec: 0,
    detail: `Saved ${filename}`,
  });

  return {
    filename,
    sizeBytes: blob.size,
    width,
    height,
    fps,
    codecLabel: picked.codecLabel,
    colorSpaceLabel: formatColorSpaceLabel(colorMeta),
    hasAudio: audioTrackConfig !== null,
    renderDurationSec,
  };
}
