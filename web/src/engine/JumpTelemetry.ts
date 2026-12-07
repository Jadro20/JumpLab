import {
  FLAG_ATTACKING,
  FLAG_DUCKING,
  FLAG_JUMPING,
  FLAG_ON_GROUND,
  FLAG_SECONDARY_ATTACK,
  PROJ_KIND_STICKY,
  RunTrack,
  STICKY_MAX_CHARGE_SECONDS,
  WEAPON_STICKYBOMB,
  computeStickyChargeFraction,
  isReplayCut,
} from './RunTrack';

export interface InputKeyState {
  w: boolean;
  a: boolean;
  s: boolean;
  d: boolean;
  duck: boolean;
  jump: boolean;
  m1: boolean;
  m2: boolean;
}

export interface SpeedoHeightoState {
  /** Horizontal speed in HU/s: `hypot(vx, vy)`. */
  hSpeed: number;
  /** Vertical speed in HU/s: `vz`. */
  vSpeed: number;
  /** 3D speed in HU/s: `hypot(vx, vy, vz)`. */
  absSpeed: number;
  /** Baseline Z of the last grounded position (reset on teleports/replay cuts). */
  takeoffZ: number;
  /** Signed vertical delta above/below takeoff Z: `originZ - takeoffZ`. */
  heightDelta: number;
  /** Peak `heightDelta` reached during current jump arc (held ~1.5s after landing). */
  peakHeightDelta: number;
  /** Peak `hSpeed` reached during current jump arc (held ~1.5s after landing). */
  peakHSpeed: number;
  /** True while player is off the ground (`(flags & FLAG_ON_GROUND) === 0`). */
  airborne: boolean;
}

export interface SampledTelemetry {
  valid: boolean;
  demoTick: number;
  keys: InputKeyState;
  speedo: SpeedoHeightoState;
  isDemoman: boolean;
  /** Smoothly interpolated stickybomb charge fraction (`0..1`), 0 when not charging. */
  stickyCharge: number;
  /** Count of live Demoman stickies active at `demoTick` (`spawnTick <= demoTick < endTick`). */
  activeStickies: number;
}

export interface StickyChargeWindow {
  readonly startTick: number;
  readonly endTick: number;
  readonly maxCharge: number;
}

export interface TrackTelemetry {
  readonly track: RunTrack;
  readonly tickCount: number;
  readonly tickRate: number;
  readonly isDemoman: boolean;
  /** Packed input key bitmasks per track sample (`KEY_*`). */
  readonly keyMasks: Uint8Array;
  /** Baseline grounded takeoff Z per track sample. */
  readonly takeoffZ: Float32Array;
  /** Running/held peak heightDelta per track sample. */
  readonly peakHeightDelta: Float32Array;
  /** Running/held peak hSpeed per track sample. */
  readonly peakHSpeed: Float32Array;
  /** Sorted sticky charge intervals for smooth `0..1` bar interpolation. */
  readonly stickyCharges: readonly StickyChargeWindow[];
  /** Sorted stickybomb spawn ticks (parallel to `stickyEndTicks`). */
  readonly stickySpawnTicks: Int32Array;
  /** Sticky end ticks (parallel to `stickySpawnTicks`). */
  readonly stickyEndTicks: Int32Array;
}

const KEY_W = 1 << 0;
const KEY_A = 1 << 1;
const KEY_S = 1 << 2;
const KEY_D = 1 << 3;
const KEY_DUCK = 1 << 4;
const KEY_JUMP = 1 << 5;
const KEY_M1 = 1 << 6;
const KEY_M2 = 1 << 7;

const DEG2RAD = Math.PI / 180;
const PEAK_HOLD_SECONDS = 1.5;
const JUMP_PULSE_TICKS = 8; // ~120ms at 66.67Hz

export function createEmptyTelemetry(): SampledTelemetry {
  return {
    valid: false,
    demoTick: 0,
    keys: {
      w: false,
      a: false,
      s: false,
      d: false,
      duck: false,
      jump: false,
      m1: false,
      m2: false,
    },
    speedo: {
      hSpeed: 0,
      vSpeed: 0,
      absSpeed: 0,
      takeoffZ: 0,
      heightDelta: 0,
      peakHeightDelta: 0,
      peakHSpeed: 0,
      airborne: false,
    },
    isDemoman: false,
    stickyCharge: 0,
    activeStickies: 0,
  };
}

function shortestAngleDiffDeg(fromDeg: number, toDeg: number): number {
  let diff = (toDeg - fromDeg) % 360;
  if (diff > 180) diff -= 360;
  else if (diff < -180) diff += 360;
  return diff;
}

function lowerBoundTick(ticks: Int32Array, target: number): number {
  let lo = 0;
  let hi = ticks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Precomputes compact typed arrays for input key reconstruction, JumpHUD-style
 * speedo/heighto arcs, and Demoman sticky telemetry.
 */
export function buildTrackTelemetry(track: RunTrack): TrackTelemetry {
  const n = track.tickCount;
  const tickRate = track.metadata.tickRate || 200 / 3;
  const cls = (track.metadata.playerClass || '').toLowerCase();
  const isDemoman = cls === 'demoman' || cls === 'demo';

  const keyMasks = new Uint8Array(n);
  const takeoffZArr = new Float32Array(n);
  const peakHeightArr = new Float32Array(n);
  const peakHSpeedArr = new Float32Array(n);

  // Collect sticky intervals and charge windows
  const stickyCharges: StickyChargeWindow[] = [];
  let stickyCount = 0;
  for (let p = 0; p < track.projectiles.length; p++) {
    if (track.projectiles[p].kind === PROJ_KIND_STICKY) stickyCount++;
  }
  const stickySpawnTicks = new Int32Array(stickyCount);
  const stickyEndTicks = new Int32Array(stickyCount);

  if (n === 0) {
    return {
      track,
      tickCount: 0,
      tickRate,
      isDemoman,
      keyMasks,
      takeoffZ: takeoffZArr,
      peakHeightDelta: peakHeightArr,
      peakHSpeed: peakHSpeedArr,
      stickyCharges,
      stickySpawnTicks,
      stickyEndTicks,
    };
  }

  const { ticks, originX, originY, originZ, eyeYaw, velX, velY, velZ, flags, activeWeaponId } =
    track;

  // Precompute replay-cut boundary flags: cutBefore[i] = cut between i-1 and i
  const cutBefore = new Uint8Array(n);
  cutBefore[0] = 1;
  for (let i = 1; i < n; i++) {
    if (isReplayCut(track, tickRate, i - 1, i)) {
      cutBefore[i] = 1;
    }
  }

  // Build blast-impulse mask (±2 snapshots around any close projectile detonation)
  // and populate Demoman sticky intervals & charge windows.
  const blastMask = new Uint8Array(n);
  let sIdx = 0;
  let prevStickySpawnTick = -Infinity;

  for (let p = 0; p < track.projectiles.length; p++) {
    const proj = track.projectiles[p];

    if (proj.hasDetonation) {
      const idx = lowerBoundTick(ticks, proj.endTick);
      const dx = proj.detX - originX[idx];
      const dy = proj.detY - originY[idx];
      const dz = proj.detZ - (originZ[idx] + 36);
      const hasCoords = proj.detX !== 0 || proj.detY !== 0 || proj.detZ !== 0;
      if (!hasCoords || dx * dx + dy * dy + dz * dz <= 420 * 420) {
        const from = Math.max(0, idx - 2);
        const to = Math.min(n - 1, idx + 2);
        for (let k = from; k <= to; k++) {
          if (Math.abs(ticks[k] - proj.endTick) <= 12) {
            blastMask[k] = 1;
          }
        }
      }
    }

    if (proj.kind === PROJ_KIND_STICKY) {
      stickySpawnTicks[sIdx] = proj.spawnTick;
      stickyEndTicks[sIdx] = proj.endTick;
      sIdx++;

      let chargeFrac = computeStickyChargeFraction(track, proj);
      // Fallback for freshly sliced demos where `m_flChargeBeginTime` set FLAG_ATTACKING
      // continuously even if a charged sticky impacted immediately before 2 flight samples.
      if (chargeFrac === 0 && isDemoman) {
        let endIdx = lowerBoundTick(ticks, proj.spawnTick);
        if (ticks[endIdx] > proj.spawnTick && endIdx > 0) endIdx--;
        let startIdx = endIdx;
        while (
          startIdx > 0 &&
          cutBefore[startIdx] === 0 &&
          ticks[startIdx - 1] > prevStickySpawnTick + 2 &&
          (flags[startIdx - 1] & FLAG_ATTACKING) !== 0 &&
          activeWeaponId[startIdx - 1] === WEAPON_STICKYBOMB
        ) {
          startIdx--;
        }
        const heldTicks = proj.spawnTick - ticks[startIdx];
        if (heldTicks >= 12) {
          chargeFrac = Math.min(1, heldTicks / (STICKY_MAX_CHARGE_SECONDS * tickRate));
        }
      }

      if (chargeFrac > 0) {
        const chargeTicks = chargeFrac * STICKY_MAX_CHARGE_SECONDS * tickRate;
        let startTick = Math.max(prevStickySpawnTick + 1, proj.spawnTick - chargeTicks);
        // Clamp startTick so it never crosses a replay cut before spawnTick
        let spawnIdx = lowerBoundTick(ticks, proj.spawnTick);
        if (ticks[spawnIdx] > proj.spawnTick && spawnIdx > 0) spawnIdx--;
        for (let k = spawnIdx; k > 0 && ticks[k] >= startTick; k--) {
          if (cutBefore[k] !== 0) {
            startTick = Math.max(startTick, ticks[k]);
            break;
          }
        }
        if (proj.spawnTick > startTick) {
          stickyCharges.push({
            startTick,
            endTick: proj.spawnTick,
            maxCharge: chargeFrac,
          });
        }
      }

      prevStickySpawnTick = proj.spawnTick;
    }
  }

  // Pass 1: Raw WASD inference + Duck / M1 / M2
  const rawWasd = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const fl = flags[i];
    const onGround = (fl & FLAG_ON_GROUND) !== 0;
    const vx = velX[i];
    const vy = velY[i];
    const hSpeed = Math.hypot(vx, vy);

    // Source Engine right-handed Z-up axes:
    // yaw=0 -> +X, yaw=90 -> +Y (CCW = turning LEFT)
    // forward = (cos(yaw), sin(yaw)), right = forward × up = (sin(yaw), -cos(yaw))
    const yawRad = eyeYaw[i] * DEG2RAD;
    const fwdX = Math.cos(yawRad);
    const fwdY = Math.sin(yawRad);
    const rightX = Math.sin(yawRad);
    const rightY = -Math.cos(yawRad);

    const velFwd = vx * fwdX + vy * fwdY;
    const velRight = vx * rightX + vy * rightY;

    // Central / one-sided difference for acceleration & yaw rate
    const hasPrev = i > 0 && cutBefore[i] === 0;
    const hasNext = i + 1 < n && cutBefore[i + 1] === 0;
    let ax = 0;
    let ay = 0;
    let az = -800;
    let yawRateDeg = 0;
    let dSpeedDt = 0;

    if (hasPrev && hasNext) {
      const dt = (ticks[i + 1] - ticks[i - 1]) / tickRate;
      if (dt > 0) {
        ax = (velX[i + 1] - velX[i - 1]) / dt;
        ay = (velY[i + 1] - velY[i - 1]) / dt;
        az = (velZ[i + 1] - velZ[i - 1]) / dt;
        yawRateDeg = shortestAngleDiffDeg(eyeYaw[i - 1], eyeYaw[i + 1]) / dt;
        dSpeedDt =
          (Math.hypot(velX[i + 1], velY[i + 1]) - Math.hypot(velX[i - 1], velY[i - 1])) / dt;
      }
    } else if (hasPrev) {
      const dt = (ticks[i] - ticks[i - 1]) / tickRate;
      if (dt > 0) {
        ax = (vx - velX[i - 1]) / dt;
        ay = (vy - velY[i - 1]) / dt;
        az = (velZ[i] - velZ[i - 1]) / dt;
        yawRateDeg = shortestAngleDiffDeg(eyeYaw[i - 1], eyeYaw[i]) / dt;
        dSpeedDt = (hSpeed - Math.hypot(velX[i - 1], velY[i - 1])) / dt;
      }
    } else if (hasNext) {
      const dt = (ticks[i + 1] - ticks[i]) / tickRate;
      if (dt > 0) {
        ax = (velX[i + 1] - vx) / dt;
        ay = (velY[i + 1] - vy) / dt;
        az = (velZ[i + 1] - velZ[i]) / dt;
        yawRateDeg = shortestAngleDiffDeg(eyeYaw[i], eyeYaw[i + 1]) / dt;
        dSpeedDt = (Math.hypot(velX[i + 1], velY[i + 1]) - hSpeed) / dt;
      }
    }

    const aHoriz = Math.hypot(ax, ay);
    const accFwd = ax * fwdX + ay * fwdY;
    const accRight = ax * rightX + ay * rightY;

    let wasd = 0;

    if (onGround && hSpeed <= 380) {
      // Ground movement: infer directly from horizontal velocity projection (> 45 u/s),
      // ignoring blast-impulse snapshots right at explosions.
      if (blastMask[i] === 0) {
        if (velFwd > 45) wasd |= KEY_W;
        else if (velFwd < -45) wasd |= KEY_S;

        if (velRight > 45) wasd |= KEY_D;
        else if (velRight < -45) wasd |= KEY_A;
      }
    } else {
      // Airborne (or high-speed ramp/surf slide): infer from air-strafe acceleration + yaw turn.
      // Ignore blast impulses (near detonation or sudden non-strafe accel > 900 u/s^2).
      const isSmoothFastStrafe =
        blastMask[i] === 0 &&
        !onGround &&
        aHoriz <= 1800 &&
        Math.abs(az + 800) < 250 &&
        Math.abs(dSpeedDt) < 300 &&
        Math.abs(yawRateDeg) > 15;
      const isBlast =
        blastMask[i] !== 0 ||
        (aHoriz > 900 && !isSmoothFastStrafe) ||
        (!onGround && Math.abs(az + 800) > 650);

      if (!isBlast) {
        // A / D: curving left (yawRate > 0) with leftward accel (accRight < 0) -> A
        //        curving right (yawRate < 0) with rightward accel (accRight > 0) -> D
        if ((yawRateDeg > 12 && accRight < -45) || (accRight < -110 && yawRateDeg >= -15)) {
          wasd |= KEY_A;
        } else if ((yawRateDeg < -12 && accRight > 45) || (accRight > 110 && yawRateDeg <= 15)) {
          wasd |= KEY_D;
        }

        // W / S: forward/backward air acceleration (e.g. air-braking with S or W-strafing)
        if (accFwd > 140 && Math.abs(accFwd) > Math.abs(accRight) * 0.45) {
          wasd |= KEY_W;
        } else if (accFwd < -140 && Math.abs(accFwd) > Math.abs(accRight) * 0.45) {
          wasd |= KEY_S;
        }
      }
    }

    rawWasd[i] = wasd;

    let mask = 0;
    if ((fl & FLAG_DUCKING) !== 0) mask |= KEY_DUCK;
    if ((fl & FLAG_ATTACKING) !== 0) mask |= KEY_M1;
    if ((fl & FLAG_SECONDARY_ATTACK) !== 0) mask |= KEY_M2;
    keyMasks[i] = mask;
  }

  // Pass 2: 2-sample hysteresis / 3-point median debounce on WASD to stop 20Hz STV flicker
  for (let i = 0; i < n; i++) {
    const prev = i > 0 && cutBefore[i] === 0 ? rawWasd[i - 1] : rawWasd[i];
    const curr = rawWasd[i];
    const next = i + 1 < n && cutBefore[i + 1] === 0 ? rawWasd[i + 1] : rawWasd[i];

    let filtered = 0;
    for (let bit = 0; bit < 4; bit++) {
      const m = 1 << bit;
      const count = ((prev & m) !== 0 ? 1 : 0) + ((curr & m) !== 0 ? 1 : 0) + ((next & m) !== 0 ? 1 : 0);
      if (count >= 2) filtered |= m;
    }
    // Enforce mutual exclusion on opposite axes
    if ((filtered & (KEY_W | KEY_S)) === (KEY_W | KEY_S)) {
      filtered &= ~(KEY_W | KEY_S);
      filtered |= curr & (KEY_W | KEY_S);
    }
    if ((filtered & (KEY_A | KEY_D)) === (KEY_A | KEY_D)) {
      filtered &= ~(KEY_A | KEY_D);
      filtered |= curr & (KEY_A | KEY_D);
    }
    keyMasks[i] |= filtered;
  }

  // Pass 3: Jump takeoff pulse (~8 ticks / ~120ms on ground->air transition with vz > 140
  // or FLAG_JUMPING right after leaving ground)
  let lastGroundedTick = (flags[0] & FLAG_ON_GROUND) !== 0 ? ticks[0] : -Infinity;
  for (let i = 0; i < n; i++) {
    const onGround = (flags[i] & FLAG_ON_GROUND) !== 0;
    if (cutBefore[i] !== 0) {
      lastGroundedTick = onGround ? ticks[i] : -Infinity;
    }
    const prevOnGround = i > 0 && cutBefore[i] === 0 && (flags[i - 1] & FLAG_ON_GROUND) !== 0;
    const isTakeoff =
      !onGround &&
      ((prevOnGround && velZ[i] > 140) ||
        ((flags[i] & FLAG_JUMPING) !== 0 && ticks[i] - lastGroundedTick <= JUMP_PULSE_TICKS));

    if (isTakeoff) {
      const startTick = ticks[i];
      for (let k = i; k < n; k++) {
        if (k > i && cutBefore[k] !== 0) break;
        if (ticks[k] - startTick > JUMP_PULSE_TICKS) break;
        if ((flags[k] & FLAG_ON_GROUND) !== 0) break;
        keyMasks[k] |= KEY_JUMP;
      }
    }

    if (onGround) {
      lastGroundedTick = ticks[i];
    }
  }

  // Pass 4: JumpHUD-style Speedo & Heighto arc tracking with ~1.5s post-landing peak hold
  const holdTicks = Math.round(PEAK_HOLD_SECONDS * tickRate);
  let curTakeoffZ = originZ[0];
  let inArc = (flags[0] & FLAG_ON_GROUND) === 0;
  let arcPeakHeight = 0;
  let arcPeakHSpeed = Math.hypot(velX[0], velY[0]);
  let holdPeakHeight = 0;
  let holdPeakHSpeed = arcPeakHSpeed;
  let holdUntilTick = -Infinity;

  for (let i = 0; i < n; i++) {
    const hSpeed = Math.hypot(velX[i], velY[i]);
    const onGround = (flags[i] & FLAG_ON_GROUND) !== 0;

    if (i > 0 && cutBefore[i] !== 0) {
      curTakeoffZ = originZ[i];
      inArc = !onGround;
      arcPeakHeight = 0;
      arcPeakHSpeed = hSpeed;
      holdPeakHeight = 0;
      holdPeakHSpeed = hSpeed;
      holdUntilTick = -Infinity;
    } else if (onGround) {
      if (inArc) {
        holdPeakHeight = arcPeakHeight;
        holdPeakHSpeed = arcPeakHSpeed;
        holdUntilTick = ticks[i] + holdTicks;
        inArc = false;
      }
      curTakeoffZ = originZ[i];
      if (ticks[i] > holdUntilTick) {
        holdPeakHeight = 0;
        holdPeakHSpeed = hSpeed;
      }
    } else {
      if (!inArc) {
        inArc = true;
        arcPeakHeight = Math.max(0, originZ[i] - curTakeoffZ);
        arcPeakHSpeed = hSpeed;
        holdUntilTick = -Infinity;
      } else {
        const hd = originZ[i] - curTakeoffZ;
        if (hd > arcPeakHeight) arcPeakHeight = hd;
        if (hSpeed > arcPeakHSpeed) arcPeakHSpeed = hSpeed;
      }
    }

    takeoffZArr[i] = curTakeoffZ;
    peakHeightArr[i] = inArc ? arcPeakHeight : holdPeakHeight;
    peakHSpeedArr[i] = inArc ? arcPeakHSpeed : holdPeakHSpeed;
  }

  return {
    track,
    tickCount: n,
    tickRate,
    isDemoman,
    keyMasks,
    takeoffZ: takeoffZArr,
    peakHeightDelta: peakHeightArr,
    peakHSpeed: peakHSpeedArr,
    stickyCharges,
    stickySpawnTicks,
    stickyEndTicks,
  };
}

/**
 * Samples interpolated input keys, JumpHUD speedo/heighto, and Demoman sticky telemetry
 * at `demoTick`. Performs ZERO heap allocations when `out` is provided.
 */
export function sampleTrackTelemetry(
  telemetry: TrackTelemetry,
  demoTick: number,
  out?: SampledTelemetry,
): SampledTelemetry {
  const res = out ?? createEmptyTelemetry();
  const n = telemetry.tickCount;
  res.demoTick = demoTick;
  res.isDemoman = telemetry.isDemoman;

  if (n === 0) {
    res.valid = false;
    res.stickyCharge = 0;
    res.activeStickies = 0;
    const k = res.keys;
    k.w = k.a = k.s = k.d = k.duck = k.jump = k.m1 = k.m2 = false;
    const s = res.speedo;
    s.hSpeed = s.vSpeed = s.absSpeed = s.takeoffZ = s.heightDelta = s.peakHeightDelta = s.peakHSpeed = 0;
    s.airborne = false;
    return res;
  }

  res.valid = true;
  const { track, tickRate } = telemetry;
  const { ticks, originZ, velX, velY, velZ, flags } = track;

  let lo = 0;
  let hi = n - 1;
  let alpha = 0;
  let discreteIdx = 0;

  if (demoTick <= ticks[0]) {
    lo = hi = discreteIdx = 0;
  } else if (demoTick >= ticks[n - 1]) {
    lo = hi = discreteIdx = n - 1;
  } else {
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (ticks[mid] <= demoTick) lo = mid;
      else hi = mid;
    }
    const span = ticks[hi] - ticks[lo];
    alpha = span > 0 ? Math.min(1, Math.max(0, (demoTick - ticks[lo]) / span)) : 0;
    if (isReplayCut(track, tickRate, lo, hi)) {
      discreteIdx = alpha < 0.5 ? lo : hi;
      lo = hi = discreteIdx;
      alpha = 0;
    } else {
      discreteIdx = lo;
    }
  }

  const oz = lo === hi ? originZ[lo] : originZ[lo] + (originZ[hi] - originZ[lo]) * alpha;
  const vx = lo === hi ? velX[lo] : velX[lo] + (velX[hi] - velX[lo]) * alpha;
  const vy = lo === hi ? velY[lo] : velY[lo] + (velY[hi] - velY[lo]) * alpha;
  const vz = lo === hi ? velZ[lo] : velZ[lo] + (velZ[hi] - velZ[lo]) * alpha;

  const hSpeed = Math.hypot(vx, vy);
  const absSpeed = Math.hypot(vx, vy, vz);
  const airborne = (flags[discreteIdx] & FLAG_ON_GROUND) === 0;
  const takeoffZ = airborne ? telemetry.takeoffZ[discreteIdx] : oz;
  const heightDelta = oz - takeoffZ;
  const peakHeightDelta = airborne
    ? Math.max(telemetry.peakHeightDelta[discreteIdx], heightDelta)
    : telemetry.peakHeightDelta[discreteIdx];
  const peakHSpeed = airborne
    ? Math.max(telemetry.peakHSpeed[discreteIdx], hSpeed)
    : telemetry.peakHSpeed[discreteIdx];

  const speedo = res.speedo;
  speedo.hSpeed = hSpeed;
  speedo.vSpeed = vz;
  speedo.absSpeed = absSpeed;
  speedo.takeoffZ = takeoffZ;
  speedo.heightDelta = heightDelta;
  speedo.peakHeightDelta = peakHeightDelta;
  speedo.peakHSpeed = peakHSpeed;
  speedo.airborne = airborne;

  // Smooth Demoman sticky charge bar (0..1)
  let stickyCharge = 0;
  const charges = telemetry.stickyCharges;
  for (let i = 0; i < charges.length; i++) {
    const w = charges[i];
    if (demoTick < w.startTick) break;
    if (demoTick <= w.endTick) {
      const span = w.endTick - w.startTick;
      const frac = span > 0 ? Math.min(1, Math.max(0, (demoTick - w.startTick) / span)) : 1;
      stickyCharge = w.maxCharge * frac;
      break;
    }
  }
  res.stickyCharge = stickyCharge;

  // Active live sticky count at demoTick
  let activeStickies = 0;
  const sSpawns = telemetry.stickySpawnTicks;
  const sEnds = telemetry.stickyEndTicks;
  for (let i = 0; i < sSpawns.length; i++) {
    if (sSpawns[i] > demoTick) break;
    if (demoTick < sEnds[i]) activeStickies++;
  }
  res.activeStickies = activeStickies;

  // Input keys
  const bits = telemetry.keyMasks[discreteIdx];
  const keys = res.keys;
  keys.w = (bits & KEY_W) !== 0;
  keys.a = (bits & KEY_A) !== 0;
  keys.s = (bits & KEY_S) !== 0;
  keys.d = (bits & KEY_D) !== 0;
  keys.duck = (bits & KEY_DUCK) !== 0;
  keys.jump = (bits & KEY_JUMP) !== 0;
  keys.m1 = (bits & KEY_M1) !== 0 || stickyCharge > 0.02;
  keys.m2 = (bits & KEY_M2) !== 0;

  return res;
}
