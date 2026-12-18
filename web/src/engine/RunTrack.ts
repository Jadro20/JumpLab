import { lerpAngleDeg } from './coords';

export const FLAG_ON_GROUND = 1 << 0;
export const FLAG_DUCKING = 1 << 1;
export const FLAG_IN_WATER = 1 << 2;
export const FLAG_ATTACKING = 1 << 3;
export const FLAG_SECONDARY_ATTACK = 1 << 4;
export const FLAG_JUMPING = 1 << 5;
export const FLAG_ALIVE = 1 << 6;

/** Player and follow camera must cut at the same instant across missing or discontinuous motion. */
export function isReplayCut(track: Pick<RunTrack, 'ticks' | 'originX' | 'originY' | 'originZ' |
  'velX' | 'velY' | 'velZ' | 'flags'>, tickRate: number, lo: number, hi: number): boolean {
  const span = track.ticks[hi] - track.ticks[lo];
  const dt = span / tickRate;
  if (dt > 0.35 || ((track.flags[hi] ^ track.flags[lo]) & FLAG_ALIVE) !== 0) return true;
  const dx = track.originX[hi] - track.originX[lo];
  const dy = track.originY[hi] - track.originY[lo];
  const dz = track.originZ[hi] - track.originZ[lo];
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq <= 220 * 220) return false;
  const speed = Math.hypot(track.velX[lo], track.velY[lo], track.velZ[lo]);
  const limit = Math.min(220 * Math.max(1, span), Math.max(250, 3 * speed * dt));
  return distSq > limit * limit;
}

/** Remove sub-tick STV capture jitter from recorded sample timestamps without crossing cuts. */
export function computeStabilizedOriginTicks(
  track: Pick<RunTrack, 'ticks' | 'originX' | 'originY' | 'originZ' | 'velX' | 'velY' | 'velZ' | 'flags'>,
  tickRate: number,
): Float64Array {
  const times = Float64Array.from(track.ticks);
  for (let pass = 0; pass < 4; pass++) {
    const prior = times.slice();
    for (let i = 1; i + 1 < times.length; i++) {
      if (isReplayCut(track, tickRate, i - 1, i) || isReplayCut(track, tickRate, i, i + 1)) continue;
      const ax = track.originX[i] - track.originX[i - 1], bx = track.originX[i + 1] - track.originX[i];
      const ay = track.originY[i] - track.originY[i - 1], by = track.originY[i + 1] - track.originY[i];
      const az = track.originZ[i] - track.originZ[i - 1], bz = track.originZ[i + 1] - track.originZ[i];
      const a = Math.hypot(ax, ay, az), b = Math.hypot(bx, by, bz);
      if (Math.min(a, b) < 2 || ax * bx + ay * by + az * bz < 0.96 * a * b) continue;
      const expected = prior[i - 1] + (prior[i + 1] - prior[i - 1]) * a / (a + b);
      const limit = Math.min(1, 0.4 * (track.ticks[i] - track.ticks[i - 1]), 0.4 * (track.ticks[i + 1] - track.ticks[i]));
      times[i] = track.ticks[i] + Math.max(-limit, Math.min(limit, (expected + prior[i]) / 2 - track.ticks[i]));
    }
  }
  return times;
}

export const PROJ_KIND_ROCKET = 1;
export const PROJ_KIND_PIPE = 2;
export const PROJ_KIND_STICKY = 3;
export const PROJ_KIND_OTHER = 4;

export const PROJ_FLAG_HAS_DETONATION = 1 << 0;

/** TF2 Stickybomb Launcher launch speed constants (HU/s) and max charge duration (s). */
export const STICKY_UNCHARGED_SPEED = 925;
export const STICKY_FULL_CHARGE_SPEED = 2409;
export const STICKY_CHARGE_THRESHOLD_SPEED = 960;
export const STICKY_MAX_CHARGE_SECONDS = 4.0;

/**
 * Computes a Demoman stickybomb's charge fraction (`0..1`) from its initial launch speed.
 * Returns `0` for uncharged stickies (`<= 960 u/s`) or invalid/missing samples.
 */
export function computeStickyChargeFraction(
  track: Pick<RunTrack, 'metadata' | 'projSampleTicks' | 'projSampleX' | 'projSampleY' | 'projSampleZ'>,
  proj: ProjectileHeader,
): number {
  if (proj.kind !== PROJ_KIND_STICKY || proj.sampleCount < 2) return 0;
  const tickRate = track.metadata.tickRate || 200 / 3;
  const i0 = proj.sampleOffset;
  const maxJ = Math.min(i0 + proj.sampleCount - 1, i0 + 3);
  const t0 = track.projSampleTicks[i0];

  for (let j = i0 + 1; j <= maxJ; j++) {
    const dtTicks = track.projSampleTicks[j] - t0;
    if (dtTicks <= 0) continue;
    const dt = dtTicks / tickRate;
    if (dt > 0.25) return 0;
    const vx = (track.projSampleX[j] - track.projSampleX[i0]) / dt;
    const vy = (track.projSampleY[j] - track.projSampleY[i0]) / dt;
    // Compensate half-step TF2 gravity (800 u/s^2) over dt to recover initial launch speed
    const vz = (track.projSampleZ[j] - track.projSampleZ[i0]) / dt + 400 * dt;
    const speed = Math.hypot(vx, vy, vz);
    if (speed <= STICKY_CHARGE_THRESHOLD_SPEED || speed > 3200) return 0;
    return Math.min(
      1,
      Math.max(0, (speed - STICKY_UNCHARGED_SPEED) / (STICKY_FULL_CHARGE_SPEED - STICKY_UNCHARGED_SPEED)),
    );
  }
  return 0;
}

export const WEAPON_UNKNOWN = 0;
export const WEAPON_ROCKET_LAUNCHER = 1;
export const WEAPON_ORIGINAL = 2;
export const WEAPON_STICKYBOMB = 3;
export const WEAPON_GRENADE_LAUNCHER = 4;
export const WEAPON_SHOTGUN = 5;
export const WEAPON_MELEE = 6;
// Extended jump loadout weapons (v1.4.0, backwards-compatible u16 IDs)
export const WEAPON_ROCKET_JUMPER = 7;
export const WEAPON_COW_MANGLER = 8;
export const WEAPON_BEGGARS_BAZOOKA = 9;
export const WEAPON_DIRECT_HIT = 10;
export const WEAPON_BLACK_BOX = 11;
export const WEAPON_LIBERTY_LAUNCHER = 12;
export const WEAPON_AIR_STRIKE = 13;
export const WEAPON_RESERVE_SHOOTER = 14;
export const WEAPON_PANIC_ATTACK = 15;
export const WEAPON_STICKY_JUMPER = 16;
export const WEAPON_SCOTTISH_RESISTANCE = 17;
export const WEAPON_QUICKIEBOMB = 18;
export const WEAPON_IRON_BOMBER = 19;
export const WEAPON_LOOSE_CANNON = 20;
export const WEAPON_LOCH_N_LOAD = 21;
export const WEAPON_MARKET_GARDENER = 22;

export interface WearableInfo {
  modelPath: string;
  itemDefIndex: number;
  skin: number;
  unusualEffect?: number;
}

export interface RunMetadata {
  runId: string;
  source: string;
  recordId: number | null;
  demoId: number | null;
  playerName: string;
  steamId: string;
  playerClass: string;
  mapName: string;
  zoneType: string;
  zoneIndex: number;
  tickRate: number;
  startTick: number;
  endTick: number;
  runStartTick: number;
  runEndTick: number;
  durationSeconds: number;
  isPovDemo: boolean;
  tickCount: number;
  projectileCount: number;
  bodyMask?: number;
  cosmetics?: WearableInfo[];
  cosmeticsExtracted?: boolean;
}

export interface ProjectileHeader {
  entityId: number;
  kind: number;
  spawnTick: number;
  endTick: number;
  sampleOffset: number;
  sampleCount: number;
  detX: number;
  detY: number;
  detZ: number;
  hasDetonation: boolean;
}

export interface SampledPlayerState {
  valid: boolean;
  demoTick: number;
  originX: number;
  originY: number;
  originZ: number;
  eyePitch: number;
  eyeYaw: number;
  velX: number;
  velY: number;
  velZ: number;
  viewOffsetZ: number;
  horizontalSpeed: number;
  verticalSpeed: number;
  absSpeed: number;
  flags: number;
  health: number;
  ammoClip: number;
  activeWeaponId: number;
}

export interface ActiveProjectileSample {
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface ActiveDetonationSample {
  kind: number;
  x: number;
  y: number;
  z: number;
  ageNormalized: number; // 0..1
}

export function createEmptySample(): SampledPlayerState {
  return {
    valid: false,
    demoTick: 0,
    originX: 0,
    originY: 0,
    originZ: 0,
    eyePitch: 0,
    eyeYaw: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    viewOffsetZ: 68,
    horizontalSpeed: 0,
    verticalSpeed: 0,
    absSpeed: 0,
    flags: 0,
    health: 200,
    ammoClip: 4,
    activeWeaponId: WEAPON_UNKNOWN,
  };
}

function pad4(n: number): number {
  return (4 - (n % 4)) % 4;
}

/**
 * Contiguous typed-array representation of a `.syncrun` file.
 * Sampling and interpolation perform ZERO heap allocations per frame.
 */
export class RunTrack {
  readonly metadata: RunMetadata;
  readonly tickCount: number;

  readonly ticks: Int32Array;
  readonly originX: Float32Array;
  readonly originY: Float32Array;
  readonly originZ: Float32Array;
  readonly eyePitch: Float32Array;
  readonly eyeYaw: Float32Array;
  readonly velX: Float32Array;
  readonly velY: Float32Array;
  readonly velZ: Float32Array;
  readonly viewOffsetZ: Float32Array;
  readonly flags: Uint32Array;
  readonly health: Uint16Array;
  readonly ammoClip: Uint16Array;
  readonly activeWeaponId: Uint16Array;

  readonly projectiles: ProjectileHeader[];
  readonly projSampleTicks: Int32Array;
  readonly projSampleX: Float32Array;
  readonly projSampleY: Float32Array;
  readonly projSampleZ: Float32Array;

  private constructor(
    metadata: RunMetadata,
    ticks: Int32Array,
    originX: Float32Array,
    originY: Float32Array,
    originZ: Float32Array,
    eyePitch: Float32Array,
    eyeYaw: Float32Array,
    velX: Float32Array,
    velY: Float32Array,
    velZ: Float32Array,
    viewOffsetZ: Float32Array,
    flags: Uint32Array,
    health: Uint16Array,
    ammoClip: Uint16Array,
    activeWeaponId: Uint16Array,
    projectiles: ProjectileHeader[],
    projSampleTicks: Int32Array,
    projSampleX: Float32Array,
    projSampleY: Float32Array,
    projSampleZ: Float32Array,
  ) {
    this.metadata = metadata;
    this.tickCount = ticks.length;
    this.ticks = ticks;
    this.originX = originX;
    this.originY = originY;
    this.originZ = originZ;
    this.eyePitch = eyePitch;
    this.eyeYaw = eyeYaw;
    this.velX = velX;
    this.velY = velY;
    this.velZ = velZ;
    this.viewOffsetZ = viewOffsetZ;
    this.flags = flags;
    this.health = health;
    this.ammoClip = ammoClip;
    this.activeWeaponId = activeWeaponId;
    this.projectiles = projectiles;
    this.projSampleTicks = projSampleTicks;
    this.projSampleX = projSampleX;
    this.projSampleY = projSampleY;
    this.projSampleZ = projSampleZ;
  }

  static decode(buffer: ArrayBuffer): RunTrack {
    const view = new DataView(buffer);
    if (buffer.byteLength < 32) {
      throw new Error('Invalid .syncrun file: too small');
    }
    const magic = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3),
    );
    if (magic !== 'SYNR') {
      throw new Error(`Invalid .syncrun magic: ${magic}`);
    }
    const version = view.getUint32(4, true);
    if (version !== 1) {
      throw new Error(`Unsupported .syncrun version: ${version}`);
    }

    const jsonLen = view.getUint32(8, true);
    const tickCount = view.getUint32(12, true);
    const projCount = view.getUint32(16, true);
    const projSampleCount = view.getUint32(20, true);

    const jsonBytes = new Uint8Array(buffer, 32, jsonLen);
    const metadata = JSON.parse(new TextDecoder().decode(jsonBytes)) as RunMetadata;

    let offset = 32 + jsonLen + pad4(jsonLen);

    const takeI32 = (n: number) => {
      const arr = new Int32Array(buffer, offset, n);
      offset += n * 4;
      return arr;
    };
    const takeF32 = (n: number) => {
      const arr = new Float32Array(buffer, offset, n);
      offset += n * 4;
      return arr;
    };
    const takeU32 = (n: number) => {
      const arr = new Uint32Array(buffer, offset, n);
      offset += n * 4;
      return arr;
    };
    const takeU16 = (n: number) => {
      const arr = new Uint16Array(buffer, offset, n);
      offset += n * 2 + pad4(n * 2);
      return arr;
    };

    const ticks = takeI32(tickCount);
    const originX = takeF32(tickCount);
    const originY = takeF32(tickCount);
    const originZ = takeF32(tickCount);
    const eyePitch = takeF32(tickCount);
    const eyeYaw = takeF32(tickCount);
    const velX = takeF32(tickCount);
    const velY = takeF32(tickCount);
    const velZ = takeF32(tickCount);
    const viewOffsetZ = takeF32(tickCount);
    const flags = takeU32(tickCount);
    const health = takeU16(tickCount);
    const ammoClip = takeU16(tickCount);
    const activeWeaponId = takeU16(tickCount);

    const projectiles: ProjectileHeader[] = new Array(projCount);
    for (let i = 0; i < projCount; i++) {
      projectiles[i] = {
        entityId: view.getUint32(offset, true),
        kind: view.getUint32(offset + 4, true),
        spawnTick: view.getInt32(offset + 8, true),
        endTick: view.getInt32(offset + 12, true),
        sampleOffset: view.getUint32(offset + 16, true),
        sampleCount: view.getUint32(offset + 20, true),
        detX: view.getFloat32(offset + 24, true),
        detY: view.getFloat32(offset + 28, true),
        detZ: view.getFloat32(offset + 32, true),
        hasDetonation: (view.getUint32(offset + 36, true) & PROJ_FLAG_HAS_DETONATION) !== 0,
      };
      offset += 40;
    }

    const projSampleTicks = new Int32Array(projSampleCount);
    const projSampleX = new Float32Array(projSampleCount);
    const projSampleY = new Float32Array(projSampleCount);
    const projSampleZ = new Float32Array(projSampleCount);
    for (let i = 0; i < projSampleCount; i++) {
      projSampleTicks[i] = view.getInt32(offset, true);
      projSampleX[i] = view.getFloat32(offset + 4, true);
      projSampleY[i] = view.getFloat32(offset + 8, true);
      projSampleZ[i] = view.getFloat32(offset + 12, true);
      offset += 16;
    }

    const track = new RunTrack(
      metadata,
      ticks,
      originX,
      originY,
      originZ,
      eyePitch,
      eyeYaw,
      velX,
      velY,
      velZ,
      viewOffsetZ,
      flags,
      health,
      ammoClip,
      activeWeaponId,
      projectiles,
      projSampleTicks,
      projSampleX,
      projSampleY,
      projSampleZ,
    );
    track.postProcessTrack();
    return track;
  }

  /**
   * Repairs fields that older cached STV `.syncrun` files left zero/constant
   * (zero velocity from baseline `DT_LocalPlayerExclusive`, constant `viewOffsetZ`,
   * missing `FLAG_ATTACKING` pulses on projectile spawns, Demoman sticky charge M1 holds,
   * and `FLAG_SECONDARY_ATTACK` pulses on sticky detonations).
   */
  private postProcessTrack(): void {
    const n = this.tickCount;
    if (n === 0) return;
    const tickRate = this.metadata.tickRate || 200 / 3;

    // 1. Reconstruct central-difference velocity if stored velocity is all zero
    let hasVel = false;
    for (let i = 0; i < n; i++) {
      if (Math.abs(this.velX[i]) + Math.abs(this.velY[i]) + Math.abs(this.velZ[i]) > 1.0) {
        hasVel = true;
        break;
      }
    }
    if (!hasVel && n > 1) {
      const maxSpdSq = 5500 * 5500;
      const trySeg = (a: number, b: number, out: [number, number, number]): boolean => {
        const dtTicks = this.ticks[b] - this.ticks[a];
        if (dtTicks <= 0) return false;
        const dt = dtTicks / tickRate;
        const vx = (this.originX[b] - this.originX[a]) / dt;
        const vy = (this.originY[b] - this.originY[a]) / dt;
        const vz = (this.originZ[b] - this.originZ[a]) / dt;
        if (vx * vx + vy * vy + vz * vz > maxSpdSq) return false;
        out[0] = vx;
        out[1] = vy;
        out[2] = vz;
        return true;
      };

      const p: [number, number, number] = [0, 0, 0];
      const q: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        const hasPrev = i > 0 && trySeg(i - 1, i, p);
        const hasNext = i + 1 < n && trySeg(i, i + 1, q);
        if (hasPrev && hasNext) {
          this.velX[i] = 0.5 * (p[0] + q[0]);
          this.velY[i] = 0.5 * (p[1] + q[1]);
          this.velZ[i] = 0.5 * (p[2] + q[2]);
        } else if (hasPrev) {
          this.velX[i] = p[0];
          this.velY[i] = p[1];
          this.velZ[i] = p[2];
        } else if (hasNext) {
          this.velX[i] = q[0];
          this.velY[i] = q[1];
          this.velZ[i] = q[2];
        }
      }
    }

    // 2. Fix stuck constant viewOffsetZ on STV demos when player is ducking
    if (!this.metadata.isPovDemo) {
      let minVoz = Infinity;
      let maxVoz = -Infinity;
      for (let i = 0; i < n; i++) {
        if (this.viewOffsetZ[i] < minVoz) minVoz = this.viewOffsetZ[i];
        if (this.viewOffsetZ[i] > maxVoz) maxVoz = this.viewOffsetZ[i];
      }
      if (maxVoz - minVoz < 1.0) {
        for (let i = 0; i < n; i++) {
          this.viewOffsetZ[i] = (this.flags[i] & FLAG_DUCKING) !== 0 ? 45 : 68;
        }
      }
    }

    // 3. Upgrade legacy Soldier PROJ_KIND_OTHER entries (e.g. Cow Mangler EnergyBall in older
    //    cached .syncrun files) to PROJ_KIND_ROCKET so they get proper orientation, smoke, lights,
    //    and blasts, and ensure FLAG_ATTACKING / FLAG_SECONDARY_ATTACK pulses are present.
    if (this.projectiles.length > 0) {
      const isSoldierRun = this.metadata.playerClass.toLowerCase() === 'soldier';
      let prevStickySpawnTick = -Infinity;
      for (let p = 0; p < this.projectiles.length; p++) {
        const proj = this.projectiles[p];
        if (isSoldierRun && proj.kind === PROJ_KIND_OTHER) {
          proj.kind = PROJ_KIND_ROCKET;
        }
        const sTick = proj.spawnTick;
        // Binary search first index with ticks[lo] >= sTick
        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (this.ticks[mid] < sTick) lo = mid + 1;
          else hi = mid;
        }
        const from = Math.max(0, lo - 1);
        const to = Math.min(n - 1, lo + 1);
        for (let k = from; k <= to; k++) {
          if (Math.abs(this.ticks[k] - sTick) <= 6) {
            this.flags[k] |= FLAG_ATTACKING;
          }
        }

        if (proj.kind === PROJ_KIND_STICKY) {
          // 3a. Reconstruct M1 hold during sticky charge from initial launch speed
          const chargeFrac = computeStickyChargeFraction(this, proj);
          if (chargeFrac > 0) {
            const chargeTicks = chargeFrac * STICKY_MAX_CHARGE_SECONDS * tickRate;
            const chargeStartTick = Math.max(prevStickySpawnTick + 1, sTick - chargeTicks);
            // Walk backwards from spawn index while within charge window and no replay cut
            let k = lo;
            if (this.ticks[k] > sTick && k > 0) k--;
            while (k >= 0 && this.ticks[k] >= chargeStartTick) {
              if (k + 1 <= lo && k + 1 < n && isReplayCut(this, tickRate, k, k + 1)) {
                break;
              }
              this.flags[k] |= FLAG_ATTACKING;
              k--;
            }
          }
          prevStickySpawnTick = sTick;

          // 3b. Pulse FLAG_SECONDARY_ATTACK (~6 ticks / ~90ms) at every sticky detonation
          if (proj.hasDetonation) {
            const detTick = proj.endTick;
            let dLo = 0;
            let dHi = n - 1;
            while (dLo < dHi) {
              const mid = (dLo + dHi) >> 1;
              if (this.ticks[mid] < detTick) dLo = mid + 1;
              else dHi = mid;
            }
            const dFrom = Math.max(0, dLo - 1);
            const dTo = Math.min(n - 1, dLo + 3);
            for (let k = dFrom; k <= dTo; k++) {
              const dt = this.ticks[k] - detTick;
              if (dt >= -2 && dt <= 6) {
                this.flags[k] |= FLAG_SECONDARY_ATTACK;
              }
            }
          }
        }
      }
    }
  }

  get minRelativeTick(): number {
    return this.metadata.startTick - this.metadata.runStartTick;
  }

  get maxRelativeTick(): number {
    return this.metadata.endTick - this.metadata.runStartTick;
  }

  get runDurationTicks(): number {
    return Math.max(1, this.metadata.runEndTick - this.metadata.runStartTick);
  }

  /**
   * Samples interpolated player state at an absolute demo tick into `out`.
   */
  sampleAtDemoTick(demoTick: number, out: SampledPlayerState): void {
    const n = this.tickCount;
    if (n === 0) {
      out.valid = false;
      return;
    }
    out.valid = true;
    out.demoTick = demoTick;

    if (demoTick <= this.ticks[0]) {
      this.writeIndex(0, out);
      return;
    }
    if (demoTick >= this.ticks[n - 1]) {
      this.writeIndex(n - 1, out);
      return;
    }

    // Binary search for largest i where ticks[i] <= demoTick
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.ticks[mid] <= demoTick) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const t0 = this.ticks[lo];
    const t1 = this.ticks[hi];
    const span = t1 - t0;
    const alpha = span > 0 ? Math.min(1, Math.max(0, (demoTick - t0) / span)) : 0;

    if (isReplayCut(this, this.metadata.tickRate || 200 / 3, lo, hi)) {
      this.writeIndex(alpha < 0.5 ? lo : hi, out);
      return;
    }
    const dx = this.originX[hi] - this.originX[lo];
    const dy = this.originY[hi] - this.originY[lo];
    const dz = this.originZ[hi] - this.originZ[lo];

    out.originX = this.originX[lo] + dx * alpha;
    out.originY = this.originY[lo] + dy * alpha;
    out.originZ = this.originZ[lo] + dz * alpha;
    out.eyePitch = this.eyePitch[lo] + (this.eyePitch[hi] - this.eyePitch[lo]) * alpha;
    out.eyeYaw = lerpAngleDeg(this.eyeYaw[lo], this.eyeYaw[hi], alpha);
    out.velX = this.velX[lo] + (this.velX[hi] - this.velX[lo]) * alpha;
    out.velY = this.velY[lo] + (this.velY[hi] - this.velY[lo]) * alpha;
    out.velZ = this.velZ[lo] + (this.velZ[hi] - this.velZ[lo]) * alpha;
    out.viewOffsetZ =
      this.viewOffsetZ[lo] + (this.viewOffsetZ[hi] - this.viewOffsetZ[lo]) * alpha;

    out.horizontalSpeed = Math.hypot(out.velX, out.velY);
    out.verticalSpeed = out.velZ;
    out.absSpeed = Math.hypot(out.velX, out.velY, out.velZ);
    out.flags = this.flags[lo];
    out.health = this.health[lo];
    out.ammoClip = this.ammoClip[lo];
    out.activeWeaponId = this.activeWeaponId[lo];
  }

  private droneOriginTicks?: Float64Array;

  /** Present the followed STV model along its recorded path with sub-tick capture jitter removed. */
  stabilizeDroneOrigin(tick: number, state: SampledPlayerState): void {
    if (this.metadata.isPovDemo || this.tickCount < 3 || tick <= this.ticks[0] || tick >= this.ticks[this.tickCount - 1]) return;
    if (!this.droneOriginTicks) {
      this.droneOriginTicks = computeStabilizedOriginTicks(this, this.metadata.tickRate || 200 / 3);
    }
    const times = this.droneOriginTicks;
    let lo = 0, hi = this.tickCount - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= tick) lo = mid;
      else hi = mid;
    }
    if (times[lo] === this.ticks[lo] && times[hi] === this.ticks[hi]) return;
    const span = times[hi] - times[lo];
    const alpha = span > 0 ? (tick - times[lo]) / span : 0;
    state.originX = this.originX[lo] + alpha * (this.originX[hi] - this.originX[lo]);
    state.originY = this.originY[lo] + alpha * (this.originY[hi] - this.originY[lo]);
    state.originZ = this.originZ[lo] + alpha * (this.originZ[hi] - this.originZ[lo]);
  }

  private writeIndex(i: number, out: SampledPlayerState): void {
    out.originX = this.originX[i];
    out.originY = this.originY[i];
    out.originZ = this.originZ[i];
    out.eyePitch = this.eyePitch[i];
    out.eyeYaw = this.eyeYaw[i];
    out.velX = this.velX[i];
    out.velY = this.velY[i];
    out.velZ = this.velZ[i];
    out.viewOffsetZ = this.viewOffsetZ[i];
    out.horizontalSpeed = Math.hypot(out.velX, out.velY);
    out.verticalSpeed = out.velZ;
    out.absSpeed = Math.hypot(out.velX, out.velY, out.velZ);
    out.flags = this.flags[i];
    out.health = this.health[i];
    out.ammoClip = this.ammoClip[i];
    out.activeWeaponId = this.activeWeaponId[i];
  }

  /**
   * Collects active projectiles and recent detonations into caller-owned pools.
   */
  collectProjectilesAtDemoTick(
    demoTick: number,
    outActive: ActiveProjectileSample[],
    outDetonations: ActiveDetonationSample[],
  ): { activeCount: number; detonationCount: number } {
    let activeCount = 0;
    let detonationCount = 0;
    const DET_WINDOW_TICKS = 16;

    for (let p = 0; p < this.projectiles.length; p++) {
      const proj = this.projectiles[p];
      if (demoTick < proj.spawnTick - 1) {
        // Projectiles are sorted by spawnTick
        break;
      }

      if (demoTick >= proj.spawnTick && demoTick <= proj.endTick && proj.sampleCount > 0) {
        const start = proj.sampleOffset;
        const end = start + proj.sampleCount - 1;

        // Binary search sample range
        let lo = start;
        let hi = end;
        if (demoTick <= this.projSampleTicks[start]) {
          hi = start;
        } else if (demoTick >= this.projSampleTicks[end]) {
          lo = end;
        } else {
          while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            if (this.projSampleTicks[mid] <= demoTick) lo = mid;
            else hi = mid;
          }
        }

        const t0 = this.projSampleTicks[lo];
        const t1 = this.projSampleTicks[hi];
        const a = t1 > t0 ? Math.min(1, Math.max(0, (demoTick - t0) / (t1 - t0))) : 0;

        const x = this.projSampleX[lo] + (this.projSampleX[hi] - this.projSampleX[lo]) * a;
        const y = this.projSampleY[lo] + (this.projSampleY[hi] - this.projSampleY[lo]) * a;
        const z = this.projSampleZ[lo] + (this.projSampleZ[hi] - this.projSampleZ[lo]) * a;

        // Resolve a non-zero travel direction even on exact spawn/end boundary ticks (where lo === hi),
        // duplicate-position samples, or 1-sample point-blank rockets (using player eye angles).
        let vx = this.projSampleX[hi] - this.projSampleX[lo];
        let vy = this.projSampleY[hi] - this.projSampleY[lo];
        let vz = this.projSampleZ[hi] - this.projSampleZ[lo];
        let dirLenSq = vx * vx + vy * vy + vz * vz;

        if ((dirLenSq <= 1e-4 || dirLenSq > 2000 * 2000) && end > start) {
          // Prefer the adjacent segment inside [start..end] without teleport spikes
          const tryPair = (iA: number, iB: number): boolean => {
            const dx = this.projSampleX[iB] - this.projSampleX[iA];
            const dy = this.projSampleY[iB] - this.projSampleY[iA];
            const dz = this.projSampleZ[iB] - this.projSampleZ[iA];
            const l2 = dx * dx + dy * dy + dz * dz;
            if (l2 > 1e-4 && l2 <= 2000 * 2000) {
              vx = dx;
              vy = dy;
              vz = dz;
              dirLenSq = l2;
              return true;
            }
            return false;
          };

          let found = false;
          for (let step = 1; step <= 4 && !found; step++) {
            if (hi + step <= end && tryPair(hi + step - 1, hi + step)) found = true;
            else if (lo - step >= start && tryPair(lo - step, lo - step + 1)) found = true;
          }
          if (!found) {
            tryPair(start, end);
          }
        }

        if (dirLenSq <= 1e-4 && this.tickCount > 0) {
          // Single-sample (e.g. point-blank) projectile: align with player's aim at spawnTick
          let pLo = 0;
          let pHi = this.tickCount - 1;
          while (pLo < pHi) {
            const mid = (pLo + pHi) >> 1;
            if (this.ticks[mid] < proj.spawnTick) pLo = mid + 1;
            else pHi = mid;
          }
          const pitchRad = (this.eyePitch[pLo] * Math.PI) / 180;
          const yawRad = (this.eyeYaw[pLo] * Math.PI) / 180;
          const cp = Math.cos(pitchRad);
          vx = cp * Math.cos(yawRad);
          vy = cp * Math.sin(yawRad);
          vz = -Math.sin(pitchRad);
        }

        if (activeCount >= outActive.length) {
          outActive.push({ kind: proj.kind, x, y, z, vx, vy, vz });
        } else {
          const slot = outActive[activeCount];
          slot.kind = proj.kind;
          slot.x = x;
          slot.y = y;
          slot.z = z;
          slot.vx = vx;
          slot.vy = vy;
          slot.vz = vz;
        }
        activeCount++;
      } else if (
        proj.hasDetonation &&
        demoTick > proj.endTick &&
        demoTick <= proj.endTick + DET_WINDOW_TICKS
      ) {
        const ageNormalized = (demoTick - proj.endTick) / DET_WINDOW_TICKS;
        if (detonationCount >= outDetonations.length) {
          outDetonations.push({
            kind: proj.kind,
            x: proj.detX,
            y: proj.detY,
            z: proj.detZ,
            ageNormalized,
          });
        } else {
          const slot = outDetonations[detonationCount];
          slot.kind = proj.kind;
          slot.x = proj.detX;
          slot.y = proj.detY;
          slot.z = proj.detZ;
          slot.ageNormalized = ageNormalized;
        }
        detonationCount++;
      }
    }

    return { activeCount, detonationCount };
  }
}
