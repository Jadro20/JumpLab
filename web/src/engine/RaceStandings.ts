import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import type { RunMetadata, SampledPlayerState } from './RunTrack';

export interface RaceStandingEntry {
  slotIndex: number;
  rank: number;
  playerName: string;
  playerClass: string;
  colorHex: string;
  isRef: boolean;
  /** True when the runner has passed their run duration */
  finished: boolean;
  /** Run progress percentage [0, 100] */
  progressPct: number;
  /** Elapsed time of this runner's run (seconds) */
  elapsedSec: number;
  /** Full run duration (seconds) */
  durationSec: number;
  /**
   * Time delta relative to leader (or REF if live gap unavailable).
   * Null for leader / no comparison. Positive = behind (+0.42s), negative = ahead.
   */
  splitDeltaSec: number | null;
  /** Live horizontal speed in u/s */
  horizontalSpeed: number;
  /** True if currently focused by POV / Chase / Drone camera */
  isFocused: boolean;
}

export interface RaceStandingsInput {
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  states: SampledPlayerState[];
  liveTimeGaps: (number | null)[];
  relativeTick: number;
  offsets: number[];
  tickRate: number;
  refSlot: number;
  focusSlot: number;
}

/**
 * Computes an F1-style ordered live race standings list shared between the
 * live `RaceStandingsTower` UI component and the 2D export burn-in compositor.
 */
export function computeRaceStandings(input: RaceStandingsInput): RaceStandingEntry[] {
  const {
    slotMetas,
    slotColors,
    states,
    liveTimeGaps,
    relativeTick,
    offsets,
    tickRate,
    refSlot,
    focusSlot,
  } = input;

  const safeTickRate = tickRate > 0 ? tickRate : 66.666667;
  const raw: Array<Omit<RaceStandingEntry, 'rank' | 'splitDeltaSec'> & { rawGapVsRef: number | null; sortScore: number }> = [];

  for (let i = 0; i < slotMetas.length; i++) {
    const meta = slotMetas[i];
    if (!meta) continue;
    const st = states[i];
    const offset = offsets[i] ?? 0;
    const elapsedSec = (relativeTick + offset) / safeTickRate;
    const durationSec = Math.max(0.01, meta.durationSeconds || 1);
    const finished = elapsedSec >= durationSec - 0.005;
    const progressPct = finished
      ? 100
      : Math.max(0, Math.min(100, (Math.max(0, elapsedSec) / durationSec) * 100));

    const gapVsRef = i === refSlot ? 0 : (liveTimeGaps[i] ?? null);
    const horizontalSpeed = st?.valid ? Math.round(st.horizontalSpeed) : 0;

    // Sort score (lower = better / further ahead):
    // 1. If live gap vs REF exists, sort directly by time gap vs REF (negative = ahead)
    // 2. Finished runners rank by final duration
    // 3. Otherwise rank by progress percentage descending
    let sortScore: number;
    if (gapVsRef !== null && Number.isFinite(gapVsRef)) {
      sortScore = gapVsRef;
    } else if (finished) {
      sortScore = durationSec - 10000;
    } else {
      sortScore = 1000 - progressPct * 10;
    }

    raw.push({
      slotIndex: i,
      playerName: meta.playerName,
      playerClass: meta.playerClass,
      colorHex: slotColors[i] ?? SLOT_CSS_HEX[i % SLOT_CSS_HEX.length],
      isRef: i === refSlot,
      finished,
      progressPct,
      elapsedSec,
      durationSec,
      horizontalSpeed,
      isFocused: i === focusSlot,
      rawGapVsRef: gapVsRef,
      sortScore,
    });
  }

  // Sort: if every active runner has a valid gap vs REF, use direct gap ordering.
  // Otherwise prefer finished runners by duration, then live progress %.
  const allHaveGaps = raw.length > 1 && raw.every((r) => r.rawGapVsRef !== null);
  raw.sort((a, b) => {
    if (allHaveGaps) {
      return (a.rawGapVsRef as number) - (b.rawGapVsRef as number);
    }
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) return a.durationSec - b.durationSec;
    if (Math.abs(a.progressPct - b.progressPct) > 0.25) {
      return b.progressPct - a.progressPct;
    }
    return a.sortScore - b.sortScore;
  });

  const leaderGap = raw.length > 0 ? raw[0].rawGapVsRef : null;
  const leaderDur = raw.length > 0 ? raw[0].durationSec : null;

  return raw.map((r, idx) => {
    let splitDeltaSec: number | null = null;
    if (idx > 0) {
      if (allHaveGaps && r.rawGapVsRef !== null && leaderGap !== null) {
        splitDeltaSec = r.rawGapVsRef - leaderGap;
      } else if (r.finished && raw[0].finished && leaderDur !== null) {
        splitDeltaSec = r.durationSec - leaderDur;
      } else if (r.rawGapVsRef !== null) {
        splitDeltaSec = r.rawGapVsRef;
      }
    }
    return {
      slotIndex: r.slotIndex,
      rank: idx + 1,
      playerName: r.playerName,
      playerClass: r.playerClass,
      colorHex: r.colorHex,
      isRef: r.isRef,
      finished: r.finished,
      progressPct: r.progressPct,
      elapsedSec: r.elapsedSec,
      durationSec: r.durationSec,
      splitDeltaSec,
      horizontalSpeed: r.horizontalSpeed,
      isFocused: r.isFocused,
    };
  });
}

export function formatStandingsDelta(deltaSec: number | null): string {
  if (deltaSec === null || !Number.isFinite(deltaSec)) return '';
  if (Math.abs(deltaSec) < 0.005) return '±0.00s';
  return deltaSec > 0 ? `+${deltaSec.toFixed(2)}s` : `${deltaSec.toFixed(2)}s`;
}
