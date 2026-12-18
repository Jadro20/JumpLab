import { AudioMix, cueSample, DEFAULT_AUDIO, DEFAULT_MASTER_VOLUME, ReplayCue, SAMPLE_KEYS, SampleKey } from './ReplayAudio';

export interface OfflineSoundEvent {
  timeSec: number;
  key: SampleKey;
  gain: number;
  pan: number;
  tails: number;
  ghost: boolean;
  local: boolean;
  playbackRate?: number;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  end: number;
  ghost: boolean;
}

function outputBus(ctx: BaseAudioContext) {
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 3;
  limiter.ratio.value = 16;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.10;
  master.connect(limiter);
  limiter.connect(ctx.destination);
  return { master, limiter };
}

// A short noise burst with a low-frequency impact for installations missing a sample.
function fallbackBuffer(ctx: AudioContext, key: SampleKey): AudioBuffer {
  const blast = key.includes('explode');
  const pipe = key.includes('sticky') || key === 'pipe' || key === 'loose_cannon' || key === 'loch_n_load';
  const energy = key.includes('cow_mangler');
  const shotgun = key === 'shotgun' || key === 'reserve_shooter';
  const duration = blast ? 0.72 : shotgun ? 0.22 : 0.32;
  const result = ctx.createBuffer(1, Math.ceil(duration * ctx.sampleRate), ctx.sampleRate);
  const data = result.getChannelData(0);
  let seed = 971 + SAMPLE_KEYS.indexOf(key), phase = 0, low = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / ctx.sampleRate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    low += ((seed / 0x80000000 - 1) - low) * (blast ? 0.32 : shotgun ? 0.78 : 0.6) * Math.exp(-(shotgun ? 12 : 5) * t);
    const baseHz = energy ? 240 + 480 * Math.exp(-14 * t) : (pipe ? 85 : 35) + (blast ? 70 : 120) * Math.exp(-18 * t);
    phase += 2 * Math.PI * baseHz / ctx.sampleRate;
    data[i] = Math.min(1, t * 1000) * (Math.sin(phase) * (energy ? 0.55 : 0.45) * Math.exp(-(blast ? 9 : 21) * t)
      + low * (energy ? 0.5 : 0.9) * Math.exp(-(blast ? 7 : shotgun ? 18 : 14) * t));
  }
  return result;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private bus: ReturnType<typeof outputBus> | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private buffers = new Map<SampleKey, AudioBuffer>();
  private fallback = new Map<SampleKey, AudioBuffer>();
  private preload: Promise<void> | null = null;
  private libraryVersion = 0;
  private voices: Voice[] = [];
  private capture: OfflineSoundEvent[] | null = null;
  private captureTime = 0;
  private level = DEFAULT_MASTER_VOLUME;
  private silent = false;
  useTf2Sounds = true;
  mix: AudioMix = DEFAULT_AUDIO;

  get muted() { return this.silent; }
  set muted(v: boolean) {
    if (v && !this.silent) this.stopAll();
    this.silent = v;
  }
  get volume() { return this.level; }
  set volume(v: number) {
    if (v === this.level) return;
    this.level = v;
    if (this.bus && this.ctx) this.bus.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.012);
  }

  private context(): AudioContext | null {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
      this.bus = outputBus(this.ctx);
      this.bus.master.gain.value = this.level;
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.context();
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
    if (this.useTf2Sounds) void this.ensurePreloaded();
  }

  async ensurePreloaded(): Promise<void> {
    const ctx = this.context();
    if (!ctx || !this.useTf2Sounds) return;
    if (!this.preload) {
      const version = this.libraryVersion;
      this.preload = (async () => {
        // Probe one sample first so the server only opens its VPK index once.
        const load = async (key: SampleKey) => {
          try {
            const response = await fetch('/api/tf2/sounds/' + key, { cache: 'no-cache' });
            if (!response.ok) return;
            const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
            if (this.ctx === ctx && this.libraryVersion === version) this.buffers.set(key, buffer);
          } catch { /* Each missing sample has its own fallback. */ }
        };
        await load('rocket');
        await Promise.all(SAMPLE_KEYS.filter(k => k !== 'rocket').map(load));
      })();
    }
    await this.preload;
  }

  refreshSamples() {
    this.libraryVersion++;
    this.buffers.clear();
    this.preload = null;
    if (this.ctx && this.useTf2Sounds) void this.ensurePreloaded();
  }

  async preview(): Promise<string> {
    this.unlock();
    if (this.ctx?.state === 'suspended') await this.ctx.resume();
    await this.ensurePreloaded();
    if (!this.ctx || this.ctx.state !== 'running') return 'Audio output unavailable';
    const count = this.buffers.size;
    if (!this.muted && !this.capture) {
      const cue = { projKind: 1, original: false, variant: 0 };
      this.play({ ...cue, kind: 'launch' }, 0, 0, false, 0, 0);
      this.play({ ...cue, kind: 'blast' }, 240, 0.35, false, 0, 0.32);
    }
    return this.useTf2Sounds ? `${count} of ${SAMPLE_KEYS.length} TF2 samples loaded` : 'Synthesized effects selected';
  }

  private silence(v: Voice, t: number) {
    if (typeof v.gain.gain.cancelAndHoldAtTime === 'function') v.gain.gain.cancelAndHoldAtTime(t);
    else {
      const value = v.gain.gain.value;
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setValueAtTime(value, t);
    }
    v.gain.gain.linearRampToValueAtTime(0, t + 0.012);
    v.source.stop(t + 0.013);
  }
  stopAll() {
    if (this.ctx) for (const v of this.voices) this.silence(v, this.ctx.currentTime);
    this.voices = [];
  }

  play(cue: Pick<ReplayCue,'kind'|'projKind'|'original'|'variant'|'weaponId'>, distance: number, direction: number,
    ghost: boolean, fromFrameEnd: number, fromFrameStart: number, playbackRate = 1.0) {
    if (this.muted || this.level <= 0) return;
    const mix = this.mix;
    const falloff = 1 / (1 + Math.max(0,distance - 100)*mix.distance / 540);
    const gain = 0.82 * mix[cue.kind] * (ghost ? mix.ghost : 1) * falloff;
    if (gain * this.level < 0.001) return;
    const clampedRate = Number.isFinite(playbackRate) ? Math.max(0.15, Math.min(4.0, playbackRate)) : 1.0;
    const ev: OfflineSoundEvent = {
      timeSec: 0, key: cueSample(cue, mix), gain, pan: direction * mix.width,
      tails: mix.tails, ghost, local: this.useTf2Sounds, playbackRate: clampedRate,
    };
    if (this.capture) {
      ev.timeSec = Math.max(0, this.captureTime + fromFrameEnd);
      ev.gain *= this.level;
      this.capture.push(ev);
    } else {
      const ctx = this.context();
      if (!ctx || !this.bus || ctx.state !== 'running') return;
      ev.timeSec = ctx.currentTime + Math.max(0, fromFrameStart);
      this.schedule(ctx, this.bus.master, this.voices, ev);
    }
  }

  private schedule(ctx: BaseAudioContext, bus: GainNode, voices: Voice[], ev: OfflineSoundEvent) {
    if (!this.ctx) return;
    const t = ev.timeSec;
    for (let i = voices.length - 1; i >= 0; i--) {
      if (voices[i].end <= t) voices.splice(i, 1);
    }
    // Keep dense comparisons bounded and give the followed runner priority.
    if (voices.length >= 48) {
      const ghost = voices.findIndex(v => v.ghost);
      if (ghost < 0 && ev.ghost) return;
      this.silence(voices.splice(Math.max(0, ghost), 1)[0], t);
    }
    let buffer = ev.local ? this.buffers.get(ev.key) : undefined;
    if (!buffer) {
      buffer = this.fallback.get(ev.key);
      if (!buffer) {
        buffer = fallbackBuffer(this.ctx, ev.key);
        this.fallback.set(ev.key, buffer);
      }
    }
    const compact = ev.key.includes('explode') ? 0.65 : 0.40;
    const short = Math.min(buffer.duration, compact);
    const length = short + ev.tails * (buffer.duration - short);
    const rate = ev.playbackRate && Number.isFinite(ev.playbackRate)
      ? Math.max(0.15, Math.min(4.0, ev.playbackRate))
      : 1.0;
    const wallLength = length / rate;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(ev.gain, t);
    if (length < buffer.duration) {
      gain.gain.setValueAtTime(ev.gain, t + wallLength * 0.8);
      gain.gain.linearRampToValueAtTime(0, t + wallLength);
    }
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, ev.pan));
    source.connect(gain).connect(panner).connect(bus);
    const voice = {source, gain, end: t + wallLength, ghost: ev.ghost};
    voices.push(voice);
    source.onended = () => {
      source.disconnect(); gain.disconnect(); panner.disconnect();
      const at = voices.indexOf(voice);
      if (at >= 0) voices.splice(at,1);
    };
    source.start(t, 0, wallLength);
  }

  getRecordingAudioTrack(): MediaStreamTrack | null {
    this.unlock();
    if (!this.ctx || !this.bus) return null;
    if (!this.recordDest) {
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.bus.limiter.connect(this.recordDest);
    }
    return this.recordDest.stream.getAudioTracks()[0] ?? null;
  }
  beginOfflineCapture() { this.stopAll(); this.capture = []; this.captureTime = 0; }
  setOfflineCaptureTime(sec: number) { this.captureTime = sec; }
  endOfflineCapture() { const out = this.capture ?? []; this.capture = null; return out; }

  async renderOfflineAudio(events: OfflineSoundEvent[], durationSec: number, sampleRate = 48000) {
    if (typeof OfflineAudioContext === 'undefined' || durationSec <= 0.01) return null;
    await this.ensurePreloaded();
    const ctx = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate);
    const bus = outputBus(ctx);
    const voices: Voice[] = [];
    for (const ev of [...events].sort((a,b) => a.timeSec - b.timeSec)) {
      if (ev.timeSec >= 0 && ev.timeSec < durationSec) this.schedule(ctx, bus.master, voices, ev);
    }
    return ctx.startRendering();
  }
  dispose() {
    this.stopAll();
    this.recordDest?.stream.getTracks().forEach(t => t.stop());
    if (this.ctx) void this.ctx.close().catch(() => {});
    this.ctx = null; this.bus = null; this.recordDest = null;
    this.buffers.clear(); this.fallback.clear();
  }
}
