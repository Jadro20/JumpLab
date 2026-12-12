import type { DroneTrackData } from './DroneCamera';
import { lookupTimeGapSec, type RunComparisonAnalysis, type RunSummaryStats } from './RunAnalytics';
import { createEmptySample, type RunTrack } from './RunTrack';

export const highlightLabels = {
  pass: 'Overtake', battle: 'Close battle', speed: 'Speed peak', sync: 'Sync jump', finish: 'Photo finish',
};
export type HighlightKind = keyof typeof highlightLabels;
export interface Highlight {
  kind: HighlightKind;
  tick: number;
  detail: string;
}

export interface HighlightRun {
  slot: number;
  track: RunTrack;
  stats: RunSummaryStats;
  comparison: RunComparisonAnalysis | null;
  offset: number;
}

export interface HighlightWindow {
  tickRate: number;
  minRelativeTick: number;
  maxRelativeTick: number;
}

export function highlightRange(clock: HighlightWindow, tick: number, leadSec: number) {
  return {
    start: Math.max(clock.minRelativeTick, tick - leadSec * clock.tickRate),
    end: Math.min(clock.maxRelativeTick, tick + 2 * clock.tickRate),
  };
}

/** Index events on the shared playback clock. Never change offsets, REF or camera settings. */
export function collectHighlights(runs: HighlightRun[], refSlot: number, window: HighlightWindow,
  flight?: Pick<DroneTrackData, 'ticks' | 'focus' | 'cutTimes' | 'segId'>): Highlight[] {
  const events: Highlight[] = [];
  const { tickRate: rate, minRelativeTick: min, maxRelativeTick: max } = window;
  function add(kind: HighlightKind, tick: number, detail: string) {
    if (tick >= min && tick <= max) events.push({ kind, tick, detail });
  }
  for (const { stats, offset } of runs) {
    if (stats.topHorizontalSpeed > 0) {
      add('speed', stats.peakSpeedRelTick - offset, stats.playerName + ' · ' + stats.topHorizontalSpeed + ' u/s');
    }
    for (const cue of stats.syncCues) {
      const t = cue.detRelSec * rate;
      if (cue.kind === 'sync' && t >= 0 && t <= stats.finishRelTick) {
        add('sync', t - offset, stats.playerName + ' · ' + cue.label);
      }
    }
  }

  const ref = runs.find(r => r.slot === refSlot) ?? runs[0];
  const finish = (r: HighlightRun) => r.stats.finishRelTick - r.offset;
  const race = runs.filter(r => {
    const m = r.track.metadata, target = ref.track.metadata;
    return m.mapName === target.mapName && m.zoneType === target.zoneType && m.zoneIndex === target.zoneIndex;
  }).sort((a, b) => finish(a) - finish(b));

  if (race.length > 1) {
    const firstFinish = finish(race[0]);
    const gap = (finish(race[1]) - firstFinish) / rate;
    if (gap <= 0.5) {
      add('finish', firstFinish, race[0].stats.playerName + ' / ' + race[1].stats.playerName + ' · ' + gap.toFixed(3) + ' s');
    }
    const names = new Map(race.map(r => [r.slot, r.stats.playerName]));
    function pass(tick: number, from: number, to: number) {
      if (tick >= 0 && tick <= firstFinish && names.has(from) && names.has(to)) {
        add('pass', tick, names.get(to) + ' passes ' + names.get(from));
      }
    }
    // When V4 is directing this race, preserve its handoff times even if REF differs.
    const focus = flight?.focus;
    const directed = !!focus && names.has(focus[0]);
    if (directed && flight && focus) {
      for (let i = 1; i < focus.length; i++) {
        if (focus[i] === focus[i - 1]) continue;
        const change = flight.cutTimes && flight.segId[i] !== flight.segId[i - 1]
          ? flight.cutTimes[i] : (flight.ticks[i - 1] + flight.ticks[i]) / 2;
        pass(change, focus[i - 1], focus[i]);
      }
    }

    // Use existing spatial matches. Only the two leaders need a 3D sample, even in a full lobby.
    const a = createEmptySample(), b = createEmptySample();
    const step = Math.max(rate / 10, (max - min) / 15000);
    let active = -1, challenger = -1, since = 0;
    let battle = '', start = 0, last = 0, detail = '';
    function endBattle() {
      if (battle && last - start >= 0.65 * rate) {
        add('battle', start, detail + ' · ' + ((last - start) / rate).toFixed(1) + ' s');
      }
      battle = '';
    }
    const scores = new Float64Array(race.length);
    for (let tick = Math.max(0, min); tick < Math.min(firstFinish, max); tick += step) {
      let best = -1, second = -1;
      for (let i = 0; i < race.length; i++) {
        const r = race[i], local = tick + r.offset;
        if (local < 0) continue;
        scores[i] = local / rate - (lookupTimeGapSec(r.comparison, local) ?? 0);
        if (best < 0 || scores[i] > scores[best]) { second = best; best = i; }
        else if (second < 0 || scores[i] > scores[second]) second = i;
      }
      if (best < 0) continue;
      if (active < 0) active = best;
      if (!directed) {
        const candidate = scores[best] - scores[active] >= 0.035 ? best : active;
        if (challenger !== candidate) { challenger = candidate; since = tick; }
        if (challenger !== active && tick - since >= 0.3 * rate - 1e-6) {
          pass(since, race[active].slot, race[challenger].slot);
          active = challenger;
        }
      }
      if (battle && tick - last > 0.35 * rate) endBattle();
      if (second < 0 || scores[best] - scores[second] > 0.35) continue;
      const front = race[best], rival = race[second];
      front.track.sampleAtDemoTick(front.track.metadata.runStartTick + tick + front.offset, a);
      rival.track.sampleAtDemoTick(rival.track.metadata.runStartTick + tick + rival.offset, b);
      if (!a.valid || !b.valid || Math.hypot(a.originX - b.originX, a.originY - b.originY, a.originZ - b.originZ) > 300) continue;
      const pair = Math.min(best, second) + '/' + Math.max(best, second);
      if (pair !== battle) {
        endBattle();
        battle = pair;
        start = tick;
        detail = front.stats.playerName + ' / ' + rival.stats.playerName;
      }
      last = tick;
    }
    endBattle();
  }
  return events.sort((a, b) => a.tick - b.tick);
}
