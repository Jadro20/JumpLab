import {
  BurnInFrameData,
  DEFAULT_EXPORT_BURN_IN,
  drawExportHudBurnIn,
  ExportBurnInOptions,
  hasAnyBurnIn,
} from './ExportHudBurnIn';
import { drawSyncViewWatermark } from './ExportWatermark';

export type LiveRecordCodec = 'auto' | 'vp9' | 'av1' | 'h264-mp4';

export interface LiveRecordOptions {
  fps: 30 | 60;
  bitrateMbps: number;
  codec: LiveRecordCodec;
  includeWatermark?: boolean;
  burnIn?: Partial<ExportBurnInOptions>;
  getBurnInFrameData?: (width: number, height: number) => BurnInFrameData;
  onFailure?: () => void;
}

export interface LiveCodecAvailability {
  vp9: boolean;
  av1: boolean;
  h264Mp4: boolean;
}

const CODEC_CANDIDATES: Record<Exclude<LiveRecordCodec, 'auto'>, string[]> = {
  'h264-mp4': [
    'video/mp4;codecs=avc1.640033,mp4a.40.2',
    'video/mp4;codecs=avc1.64002a,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ],
  vp9: [
    'video/webm;codecs=vp09.00.51.08,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
  ],
  av1: [
    'video/webm;codecs=av01.0.12M.08,opus',
    'video/webm;codecs=av1,opus',
    'video/webm;codecs=av01',
  ],
};

export function getSupportedLiveCodecs(): LiveCodecAvailability {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { vp9: false, av1: false, h264Mp4: false };
  }
  const hasAny = (list: string[]) => list.some((m) => MediaRecorder.isTypeSupported(m));
  return {
    vp9: hasAny(CODEC_CANDIDATES.vp9),
    av1: hasAny(CODEC_CANDIDATES.av1),
    h264Mp4: hasAny(CODEC_CANDIDATES['h264-mp4']),
  };
}

/**
 * Captures the live WebGL canvas + optional Web Audio mix directly to a downloadable
 * `.webm` or `.mp4` clip via the browser's native MediaRecorder API.
 */
export class ClipRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private filenameBase = 'jumplab-clip';
  private fileExtension: 'webm' | 'mp4' = 'webm';
  private startedAt = 0;
  private compositeRafId: number | null = null;
  private compositeCanvas: HTMLCanvasElement | null = null;

  get isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  get elapsedSeconds(): number {
    if (!this.isRecording) return 0;
    return (performance.now() - this.startedAt) / 1000;
  }

  start(
    canvas: HTMLCanvasElement,
    audioTrack: MediaStreamTrack | null,
    filenameBase: string,
    options: LiveRecordOptions = { fps: 60, bitrateMbps: 24, codec: 'auto' },
  ): void {
    if (this.isRecording) return;
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      throw new Error('MediaRecorder / canvas.captureStream is not supported in this browser.');
    }

    const effectiveBurnIn: ExportBurnInOptions = {
      ...DEFAULT_EXPORT_BURN_IN,
      ...(options.burnIn ?? {}),
      watermark: Boolean(options.burnIn?.watermark ?? options.includeWatermark),
    };
    const needsComposite = hasAnyBurnIn(effectiveBurnIn);

    let captureSourceCanvas: HTMLCanvasElement = canvas;
    if (needsComposite) {
      const compCanvas = document.createElement('canvas');
      compCanvas.width = Math.max(2, canvas.width || 1280);
      compCanvas.height = Math.max(2, canvas.height || 720);
      const compCtx = compCanvas.getContext('2d', { alpha: false });
      if (compCtx) {
        const paintFrame = () => {
          const w = Math.max(2, canvas.width || compCanvas.width);
          const h = Math.max(2, canvas.height || compCanvas.height);
          if (compCanvas.width !== w || compCanvas.height !== h) {
            compCanvas.width = w;
            compCanvas.height = h;
          }
          compCtx.drawImage(canvas, 0, 0, w, h);
          if (options.getBurnInFrameData) {
            drawExportHudBurnIn(
              compCtx,
              w,
              h,
              options.getBurnInFrameData(w, h),
              effectiveBurnIn,
            );
          } else if (effectiveBurnIn.watermark) {
            drawSyncViewWatermark(compCtx, w, h);
          }
        };
        paintFrame();
        const pump = () => {
          if (this.compositeCanvas !== compCanvas) return;
          paintFrame();
          this.compositeRafId = requestAnimationFrame(pump);
        };
        this.compositeCanvas = compCanvas;
        this.compositeRafId = requestAnimationFrame(pump);
        captureSourceCanvas = compCanvas;
      }
    }

    const canvasStream = captureSourceCanvas.captureStream(options.fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    if (audioTrack) {
      tracks.push(audioTrack);
    }
    const combined = new MediaStream(tracks);
    this.stream = combined;

    const mimeCandidates: string[] =
      options.codec === 'auto'
        ? [
            ...CODEC_CANDIDATES.vp9,
            ...CODEC_CANDIDATES['h264-mp4'],
            ...CODEC_CANDIDATES.av1,
            'video/webm;codecs=vp8,opus',
            'video/webm;codecs=vp8',
            'video/webm',
          ]
        : [
            ...CODEC_CANDIDATES[options.codec],
            ...CODEC_CANDIDATES.vp9,
            'video/webm',
          ];

    const mimeType =
      mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    this.fileExtension = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';

    const bps = Math.max(4, Math.min(120, options.bitrateMbps)) * 1_000_000;
    const recorder = new MediaRecorder(combined, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: bps,
      audioBitsPerSecond: 192_000,
    });

    this.chunks = [];
    this.filenameBase = filenameBase.replace(/[^a-zA-Z0-9_-]+/g, '-');
    this.startedAt = performance.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.recorder = recorder;
    recorder.onerror = () => {
      if (this.recorder === recorder) options.onFailure?.();
    };
    recorder.start(250);
  }

  stopAndDownload(): Promise<string | null> {
    return new Promise((resolve) => {
      const rec = this.recorder;
      if (!rec || rec.state === 'inactive') {
        this.cleanupStream();
        this.recorder = null;
        resolve(null);
        return;
      }

      rec.onstop = () => {
        const defaultMime = this.fileExtension === 'mp4' ? 'video/mp4' : 'video/webm';
        const blob = new Blob(this.chunks, {
          type: defaultMime,
        });
        this.chunks = [];
        this.cleanupStream();
        this.recorder = null;

        // Chrome may deliver only an initial one-byte chunk on a very short capture.
        if (blob.size <= 1) {
          resolve(null);
          return;
        }

        const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `${this.filenameBase}-${ts}.${this.fileExtension}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        resolve(filename);
      };

      rec.stop();
    });
  }

  private cleanupStream(): void {
    if (this.compositeRafId !== null) {
      cancelAnimationFrame(this.compositeRafId);
      this.compositeRafId = null;
    }
    this.compositeCanvas = null;
    if (this.stream) {
      for (const track of this.stream.getVideoTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }

  dispose(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore
      }
    }
    this.cleanupStream();
    this.recorder = null;
    this.chunks = [];
  }
}
