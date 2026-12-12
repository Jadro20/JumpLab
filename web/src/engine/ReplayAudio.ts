import { createEmptySample, PROJ_KIND_PIPE, PROJ_KIND_ROCKET, PROJ_KIND_STICKY, RunTrack, WEAPON_ORIGINAL } from './RunTrack';

export const DEFAULT_MASTER_VOLUME = 0.05;

export const AUDIO_FIELDS = [
  ['launch', 'Launch volume'], ['blast', 'Blast volume'], ['ghost', 'Other runners'],
  ['tails', 'Sample tails'], ['distance', 'Distance falloff'], ['width', 'Stereo width'],
] as const;
type Level = typeof AUDIO_FIELDS[number][0];
export type AudioMix = Record<Level, number> & { rocket: 'auto' | 'stock' | 'original' };
export const AUDIO_PRESETS: Record<string, AudioMix> = {
  'Game playback': { launch: 1, blast: 1, ghost: 0.45, tails: 1, distance: 1, width: 0.85, rocket: 'auto' },
  'Jump timing': { launch: 1, blast: 0.65, ghost: 0.2, tails: 0, distance: 0.35, width: 0.6, rocket: 'auto' },
  'Solo runner': { launch: 1, blast: 0.85, ghost: 0, tails: 0.6, distance: 0.65, width: 0.85, rocket: 'auto' },
};
export const DEFAULT_AUDIO = AUDIO_PRESETS['Game playback'];
export function readAudioMix(value: Partial<AudioMix> | null | undefined): AudioMix {
  const mix = { ...DEFAULT_AUDIO };
  for (const [k] of AUDIO_FIELDS) {
    const n = value?.[k];
    if (typeof n === 'number' && Number.isFinite(n)) mix[k] = Math.max(0, Math.min(1, n));
  }
  if (value?.rocket === 'original' || value?.rocket === 'stock') mix.rocket = value.rocket;
  return mix;
}

export interface ReplayCue {
  tick: number;
  kind: 'launch' | 'blast';
  projKind: number;
  original: boolean;
  variant: number;
  x: number;
  y: number;
  z: number;
}

const timelines = new WeakMap<RunTrack, ReplayCue[]>();
export function replayCues(track: RunTrack): ReplayCue[] {
  const existing = timelines.get(track);
  if (existing) return existing;
  const cues: ReplayCue[] = [];
  const player = createEmptySample();
  for (const proj of track.projectiles) {
    if (![PROJ_KIND_ROCKET, PROJ_KIND_PIPE, PROJ_KIND_STICKY].includes(proj.kind)) continue;
    track.sampleAtDemoTick(proj.spawnTick, player);
    const original = proj.kind === PROJ_KIND_ROCKET && player.activeWeaponId === WEAPON_ORIGINAL;
    const variant = Math.abs(proj.spawnTick + 31 * proj.entityId) % 3;
    const shared = { projKind: proj.kind, original, variant };
    cues.push({ ...shared, kind: 'launch', tick: proj.spawnTick, x: player.originX,
      y: player.originZ + player.viewOffsetZ, z: -player.originY });
    if (proj.hasDetonation) cues.push({ ...shared, kind: 'blast', tick: proj.endTick,
      x: proj.detX, y: proj.detZ, z: -proj.detY });
  }
  cues.sort((a,b) => a.tick - b.tick);
  timelines.set(track, cues);
  return cues;
}

/** First event strictly after the previous playhead, including after a seek. */
export function nextCue(cues: ReplayCue[], tick: number): number {
  let lo = 0, hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].tick <= tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const SAMPLE_KEYS = ['rocket','original','pipe','sticky','quake_explode','explode1','explode2','explode3'] as const;
export type SampleKey = typeof SAMPLE_KEYS[number];
export function cueSample(cue: Pick<ReplayCue, 'projKind'|'kind'|'original'|'variant'>, mix: AudioMix): SampleKey {
  const original = cue.projKind === PROJ_KIND_ROCKET && (mix.rocket === 'auto' ? cue.original : mix.rocket === 'original');
  if (cue.kind === 'blast') return original ? 'quake_explode' : (['explode1','explode2','explode3'] as const)[cue.variant];
  if (cue.projKind === PROJ_KIND_STICKY) return 'sticky';
  if (cue.projKind === PROJ_KIND_PIPE) return 'pipe';
  return original ? 'original' : 'rocket';
}
