import { RunTrack } from './RunTrack';
import { evaluateSpeedRamp, SpeedRampConfig } from './SpeedRamp';

export interface ClockStateSnapshot {
  playing: boolean;
  reverse: boolean;
  speed: number;
  effectiveSpeed: number;
  speedRampEnabled: boolean;
  relativeTick: number;
  minRelativeTick: number;
  maxRelativeTick: number;
  runDurationTicks: number;
  tickRate: number;
  offsetB: number;
  offsets: number[];
  loopA: number | null;
  loopB: number | null;
  loopEnabled: boolean;
}

export const MAX_RUN_SLOTS = 100;

/**
 * Single master tick clock (`200/3` Hz) that drives up to 20 loaded runs in strict lockstep.
 * Zero playback drift by construction.
 */
export class MasterTickClock {
  playing = false;
  reverse = false;
  seekRevision = 0;
  speed = 1.0;
  speedRamp: SpeedRampConfig | null = null;
  tickRate = 200 / 3;

  /** Fractional ticks relative to `runStartTick` (0 = exact run start). */
  relativeTick = 0;
  minRelativeTick = 0;
  maxRelativeTick = 660;
  runDurationTicks = 660;

  /** Manual tick offsets per slot (slot 0 = A, slot 1 = B, ...). */
  offsets: number[] = new Array(MAX_RUN_SLOTS).fill(0);

  /** A-B loop points (relative ticks). */
  loopA: number | null = null;
  loopB: number | null = null;
  loopEnabled = false;

  private tracks: (RunTrack | null)[] = new Array(MAX_RUN_SLOTS).fill(null);

  get offsetB(): number {
    return this.offsets[1];
  }

  set offsetB(v: number) {
    this.offsets[1] = v;
  }

  setTrackList(tracks: (RunTrack | null)[]): void {
    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      this.tracks[i] = tracks[i] ?? null;
    }

    const active = this.tracks.filter((t): t is RunTrack => t !== null);
    if (active.length === 0) {
      this.minRelativeTick = 0;
      this.maxRelativeTick = 660;
      this.runDurationTicks = 660;
      return;
    }

    this.tickRate = active[0].metadata.tickRate || 200 / 3;
    let minRel = Infinity;
    let maxRel = -Infinity;
    let dur = 1;

    for (const t of active) {
      if (t.minRelativeTick < minRel) minRel = t.minRelativeTick;
      if (t.maxRelativeTick > maxRel) maxRel = t.maxRelativeTick;
      if (t.runDurationTicks > dur) dur = t.runDurationTicks;
    }

    this.minRelativeTick = minRel;
    this.maxRelativeTick = Math.max(minRel + 1, maxRel);
    this.runDurationTicks = dur;

    if (this.relativeTick < this.minRelativeTick || this.relativeTick > this.maxRelativeTick) {
      this.relativeTick = 0;
    }
  }

  getEffectiveSpeed(atTick: number = this.relativeTick): number {
    if (this.speedRamp && this.speedRamp.enabled && this.speedRamp.keyframes.length > 0) {
      return evaluateSpeedRamp(this.speedRamp, atTick, this.speed);
    }
    return this.speed;
  }

  advance(dtSeconds: number): void {
    if (!this.playing) return;
    const clampedDt = Math.min(dtSeconds, 0.1);
    const dir = this.reverse ? -1 : 1;
    if (this.speedRamp && this.speedRamp.enabled && this.speedRamp.keyframes.length > 0) {
      // 4-step midpoint integration keeps steep speed ramps accurate & frame-rate independent
      const subDt = clampedDt / 4;
      for (let i = 0; i < 4; i++) {
        const s0 = this.getEffectiveSpeed(this.relativeTick);
        const midTick = this.relativeTick + subDt * 0.5 * this.tickRate * s0 * dir;
        const sMid = this.getEffectiveSpeed(midTick);
        this.relativeTick += subDt * this.tickRate * sMid * dir;
      }
    } else {
      this.relativeTick += clampedDt * this.tickRate * this.speed * dir;
    }

    if (this.loopEnabled && this.loopA !== null && this.loopB !== null) {
      const lo = Math.min(this.loopA, this.loopB);
      const hi = Math.max(this.loopA, this.loopB);
      if (hi > lo) {
        if (!this.reverse && this.relativeTick >= hi) {
          this.relativeTick = lo;
          return;
        }
        if (this.reverse && this.relativeTick <= lo) {
          this.relativeTick = hi;
          return;
        }
      }
    }

    if (this.relativeTick >= this.maxRelativeTick) {
      this.relativeTick = this.maxRelativeTick;
      this.playing = false;
    } else if (this.relativeTick <= this.minRelativeTick) {
      this.relativeTick = this.minRelativeTick;
      this.playing = false;
    }
  }

  togglePlay(): void {
    if (!this.playing) {
      if (!this.reverse && this.relativeTick >= this.maxRelativeTick - 0.01) {
        this.relativeTick = 0;
      } else if (this.reverse && this.relativeTick <= this.minRelativeTick + 0.01) {
        this.relativeTick = this.maxRelativeTick;
      }
    }
    this.playing = !this.playing;
  }

  stepTicks(delta: number): void {
    this.seekRevision++;
    this.playing = false;
    this.relativeTick = this.clampTick(Math.round(this.relativeTick) + delta);
  }

  seekRelativeTick(tick: number): void {
    this.seekRevision++;
    this.relativeTick = this.clampTick(tick);
  }

  seekSeconds(seconds: number): void {
    this.seekRelativeTick(seconds * this.tickRate);
  }

  resetToRunStart(): void {
    this.seekRevision++;
    this.relativeTick = this.clampTick(0);
  }

  setLoopA(tick?: number): void {
    this.loopA = tick ?? this.relativeTick;
    if (this.loopB !== null) {
      this.loopEnabled = true;
    }
  }

  setLoopB(tick?: number): void {
    this.loopB = tick ?? this.relativeTick;
    if (this.loopA !== null) {
      this.loopEnabled = true;
    }
  }

  clearLoop(): void {
    this.loopA = null;
    this.loopB = null;
    this.loopEnabled = false;
  }

  getDemoTickForSlot(slotIndex: number): number | null {
    const track = this.tracks[slotIndex];
    if (!track) return null;
    return track.metadata.runStartTick + this.relativeTick + (this.offsets[slotIndex] || 0);
  }

  snapshot(): ClockStateSnapshot {
    return {
      playing: this.playing,
      reverse: this.reverse,
      speed: this.speed,
      effectiveSpeed: this.getEffectiveSpeed(),
      speedRampEnabled: Boolean(this.speedRamp?.enabled && this.speedRamp.keyframes.length > 0),
      relativeTick: this.relativeTick,
      minRelativeTick: this.minRelativeTick,
      maxRelativeTick: this.maxRelativeTick,
      runDurationTicks: this.runDurationTicks,
      tickRate: this.tickRate,
      offsetB: this.offsets[1],
      offsets: [...this.offsets],
      loopA: this.loopA,
      loopB: this.loopB,
      loopEnabled: this.loopEnabled,
    };
  }

  private clampTick(t: number): number {
    return Math.min(this.maxRelativeTick, Math.max(this.minRelativeTick, t));
  }
}
