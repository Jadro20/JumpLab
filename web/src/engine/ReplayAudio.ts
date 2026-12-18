import {
  createEmptySample,
  PROJ_KIND_PIPE,
  PROJ_KIND_ROCKET,
  PROJ_KIND_STICKY,
  RunTrack,
  WEAPON_AIR_STRIKE,
  WEAPON_BLACK_BOX,
  WEAPON_COW_MANGLER,
  WEAPON_DIRECT_HIT,
  WEAPON_LIBERTY_LAUNCHER,
  WEAPON_LOCH_N_LOAD,
  WEAPON_LOOSE_CANNON,
  WEAPON_ORIGINAL,
  WEAPON_PANIC_ATTACK,
  WEAPON_RESERVE_SHOOTER,
  WEAPON_ROCKET_JUMPER,
  WEAPON_SHOTGUN,
  WEAPON_STICKY_JUMPER,
} from './RunTrack';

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
  weaponId?: number;
}

const SPECIAL_SOUND_WEAPONS = new Set<number>([
  WEAPON_ROCKET_JUMPER,
  WEAPON_COW_MANGLER,
  WEAPON_DIRECT_HIT,
  WEAPON_BLACK_BOX,
  WEAPON_LIBERTY_LAUNCHER,
  WEAPON_AIR_STRIKE,
  WEAPON_SHOTGUN,
  WEAPON_RESERVE_SHOOTER,
  WEAPON_PANIC_ATTACK,
  WEAPON_STICKY_JUMPER,
  WEAPON_LOOSE_CANNON,
  WEAPON_LOCH_N_LOAD,
]);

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
    const shared: { projKind: number; original: boolean; variant: number; weaponId?: number } = {
      projKind: proj.kind,
      original,
      variant,
    };
    if (SPECIAL_SOUND_WEAPONS.has(player.activeWeaponId)) {
      shared.weaponId = player.activeWeaponId;
    }
    cues.push({ ...shared, kind: 'launch', tick: proj.spawnTick, x: player.originX,
      y: player.originZ + player.viewOffsetZ, z: -player.originY });
    if (proj.hasDetonation) cues.push({ ...shared, kind: 'blast', tick: proj.endTick,
      x: proj.detX, y: proj.detZ, z: -proj.detY });
  }
  // Emit hitscan shotgun launch cues when ammoClip decrements while holding a shotgun
  if (
    track.ticks &&
    track.activeWeaponId &&
    track.ammoClip &&
    track.originX &&
    track.originY &&
    track.originZ &&
    track.viewOffsetZ
  ) {
    const n = track.ticks.length;
    for (let i = 1; i < n; i++) {
      const wid = track.activeWeaponId[i];
      if (wid !== WEAPON_SHOTGUN && wid !== WEAPON_RESERVE_SHOOTER && wid !== WEAPON_PANIC_ATTACK) {
        continue;
      }
      if (track.activeWeaponId[i - 1] === wid && track.ammoClip[i] < track.ammoClip[i - 1]) {
        const tick = track.ticks[i];
        cues.push({
          kind: 'launch',
          projKind: 0,
          original: false,
          variant: Math.abs(tick) % 3,
          weaponId: wid,
          tick,
          x: track.originX[i],
          y: track.originZ[i] + track.viewOffsetZ[i],
          z: -track.originY[i],
        });
      }
    }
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

export const SAMPLE_KEYS = [
  'rocket',
  'original',
  'rocket_jumper',
  'rocket_jumper_explode',
  'cow_mangler',
  'cow_mangler_explode',
  'directhit',
  'directhit_explode',
  'blackbox',
  'blackbox_explode',
  'liberty_launcher',
  'airstrike',
  'airstrike_explode',
  'shotgun',
  'reserve_shooter',
  'pipe',
  'loose_cannon',
  'loose_cannon_explode',
  'loch_n_load',
  'sticky',
  'sticky_jumper',
  'sticky_jumper_explode',
  'quake_explode',
  'explode1',
  'explode2',
  'explode3',
] as const;
export type SampleKey = typeof SAMPLE_KEYS[number];

export function cueSample(
  cue: Pick<ReplayCue, 'projKind' | 'kind' | 'original' | 'variant' | 'weaponId'>,
  mix: AudioMix,
): SampleKey {
  const wid = cue.weaponId;
  if (cue.projKind === PROJ_KIND_ROCKET && mix.rocket !== 'stock') {
    if (mix.rocket === 'original' || cue.original) {
      return cue.kind === 'blast' ? 'quake_explode' : 'original';
    }
    if (wid === WEAPON_ROCKET_JUMPER) {
      return cue.kind === 'blast' ? 'rocket_jumper_explode' : 'rocket_jumper';
    }
    if (wid === WEAPON_COW_MANGLER) {
      return cue.kind === 'blast' ? 'cow_mangler_explode' : 'cow_mangler';
    }
    if (wid === WEAPON_DIRECT_HIT) {
      return cue.kind === 'blast' ? 'directhit_explode' : 'directhit';
    }
    if (wid === WEAPON_BLACK_BOX) {
      return cue.kind === 'blast' ? 'blackbox_explode' : 'blackbox';
    }
    if (wid === WEAPON_LIBERTY_LAUNCHER && cue.kind === 'launch') {
      return 'liberty_launcher';
    }
    if (wid === WEAPON_AIR_STRIKE) {
      return cue.kind === 'blast' ? 'airstrike_explode' : 'airstrike';
    }
  }
  if (cue.projKind === PROJ_KIND_STICKY) {
    if (wid === WEAPON_STICKY_JUMPER) {
      return cue.kind === 'blast' ? 'sticky_jumper_explode' : 'sticky_jumper';
    }
    if (cue.kind === 'launch') return 'sticky';
  }
  if (cue.projKind === PROJ_KIND_PIPE) {
    if (wid === WEAPON_LOOSE_CANNON) {
      return cue.kind === 'blast' ? 'loose_cannon_explode' : 'loose_cannon';
    }
    if (wid === WEAPON_LOCH_N_LOAD && cue.kind === 'launch') {
      return 'loch_n_load';
    }
    if (cue.kind === 'launch') return 'pipe';
  }
  if (cue.kind === 'blast') {
    return (['explode1', 'explode2', 'explode3'] as const)[cue.variant];
  }
  if (wid === WEAPON_RESERVE_SHOOTER) return 'reserve_shooter';
  if (wid === WEAPON_SHOTGUN || wid === WEAPON_PANIC_ATTACK) return 'shotgun';
  return 'rocket';
}
