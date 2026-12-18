import {
  WEAPON_AIR_STRIKE,
  WEAPON_BEGGARS_BAZOOKA,
  WEAPON_BLACK_BOX,
  WEAPON_COW_MANGLER,
  WEAPON_DIRECT_HIT,
  WEAPON_GRENADE_LAUNCHER,
  WEAPON_IRON_BOMBER,
  WEAPON_LIBERTY_LAUNCHER,
  WEAPON_LOCH_N_LOAD,
  WEAPON_LOOSE_CANNON,
  WEAPON_MARKET_GARDENER,
  WEAPON_MELEE,
  WEAPON_ORIGINAL,
  WEAPON_PANIC_ATTACK,
  WEAPON_QUICKIEBOMB,
  WEAPON_RESERVE_SHOOTER,
  WEAPON_ROCKET_JUMPER,
  WEAPON_ROCKET_LAUNCHER,
  WEAPON_SCOTTISH_RESISTANCE,
  WEAPON_SHOTGUN,
  WEAPON_STICKYBOMB,
  WEAPON_STICKY_JUMPER,
} from '../engine/RunTrack';
import type { Tf2ModelKey } from './Tf2AssetLoader';

export type WeaponAnimGroup =
  | 'rl'
  | 'orig'
  | 'mangler'
  | 'sg'
  | 'soldier_melee'
  | 'sb'
  | 'gl'
  | 'loch'
  | 'demo_melee';

export type WeaponSlotCategory = 'rocket' | 'shotgun' | 'sticky' | 'grenade' | 'melee';

export interface WeaponDef {
  id: number;
  label: string;
  modelKey: Tf2ModelKey;
  bluModelKey?: Tf2ModelKey;
  armsKey: 'pov_soldier_arms' | 'pov_demo_arms';
  animGroup: WeaponAnimGroup;
  category: WeaponSlotCategory;
  /** Clips on `pov_soldier_arms` / `pov_demo_arms` */
  clips: {
    idle: string;
    fire: string;
    draw: string;
    reloadStart?: string;
    reloadLoop?: string;
    reloadEnd?: string;
  };
  /** Fallback silhouette proportions for non-VPK mode */
  fallbackShape: 'rocket' | 'shotgun' | 'sticky' | 'grenade' | 'melee';
  /** Base minmode camera offset (Three.js camera space: +X right, +Y up, -Z forward) */
  minmodeOffset: [number, number, number];
}

const RL_CLIPS = {
  idle: 'rl_idle',
  fire: 'rl_fire',
  draw: 'rl_draw',
  reloadStart: 'rl_reload_start',
  reloadLoop: 'rl_reload_loop',
  reloadEnd: 'rl_reload_finish',
};

const ORIG_CLIPS = {
  idle: 'orig_idle',
  fire: 'orig_fire',
  draw: 'orig_draw',
  reloadStart: 'orig_reload_start',
  reloadLoop: 'orig_reload_loop',
  reloadEnd: 'orig_reload_finish',
};

const MANGLER_CLIPS = {
  idle: 'rl_idle',
  fire: 'rl_fire',
  draw: 'rl_draw',
  reloadStart: 'mangler_reload_start',
  reloadLoop: 'mangler_reload_loop',
  reloadEnd: 'mangler_reload_finish',
};

const SG_CLIPS = {
  idle: 'sg_idle',
  fire: 'sg_fire',
  draw: 'sg_draw',
  reloadStart: 'sg_reload_start',
  reloadLoop: 'sg_reload_loop',
  reloadEnd: 'sg_reload_end',
};

const SB_CLIPS = {
  idle: 'sb_idle',
  fire: 'sb_fire',
  draw: 'sb_draw',
  reloadStart: 'sb_reload_start',
  reloadLoop: 'sb_reload_loop',
  reloadEnd: 'sb_reload_end',
};

const GL_CLIPS = {
  idle: 'gl_idle',
  fire: 'gl_fire',
  draw: 'gl_draw',
  reloadStart: 'gl_reload_start',
  reloadLoop: 'gl_reload_loop',
  reloadEnd: 'gl_reload_end',
};

const LOCH_CLIPS = {
  idle: 'gl_idle',
  fire: 'gl_fire',
  draw: 'gl_draw',
  reloadStart: 'loch_reload_start',
  reloadLoop: 'loch_reload_loop',
  reloadEnd: 'loch_reload_end',
};

const MELEE_CLIPS = {
  idle: 'melee_idle',
  fire: 'melee_fire',
  draw: 'melee_draw',
};

export const WEAPON_CATALOG: Readonly<Record<number, WeaponDef>> = {
  [WEAPON_ROCKET_LAUNCHER]: {
    id: WEAPON_ROCKET_LAUNCHER,
    label: 'Rocket Launcher',
    modelKey: 'rocketlauncher',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_ORIGINAL]: {
    id: WEAPON_ORIGINAL,
    label: 'The Original',
    modelKey: 'original',
    armsKey: 'pov_soldier_arms',
    animGroup: 'orig',
    category: 'rocket',
    clips: ORIG_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [0, -5.6, -1.4],
  },
  [WEAPON_ROCKET_JUMPER]: {
    id: WEAPON_ROCKET_JUMPER,
    label: 'Rocket Jumper',
    modelKey: 'rocketjumper',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_COW_MANGLER]: {
    id: WEAPON_COW_MANGLER,
    label: 'Cow Mangler 5000',
    modelKey: 'cowmangler',
    bluModelKey: 'cowmangler_blu',
    armsKey: 'pov_soldier_arms',
    animGroup: 'mangler',
    category: 'rocket',
    clips: MANGLER_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.8],
  },
  [WEAPON_BEGGARS_BAZOOKA]: {
    id: WEAPON_BEGGARS_BAZOOKA,
    label: "Beggar's Bazooka",
    modelKey: 'beggars',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_DIRECT_HIT]: {
    id: WEAPON_DIRECT_HIT,
    label: 'Direct Hit',
    modelKey: 'directhit',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_BLACK_BOX]: {
    id: WEAPON_BLACK_BOX,
    label: 'Black Box',
    modelKey: 'blackbox',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_LIBERTY_LAUNCHER]: {
    id: WEAPON_LIBERTY_LAUNCHER,
    label: 'Liberty Launcher',
    modelKey: 'libertylauncher',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_AIR_STRIKE]: {
    id: WEAPON_AIR_STRIKE,
    label: 'Air Strike',
    modelKey: 'airstrike',
    armsKey: 'pov_soldier_arms',
    animGroup: 'rl',
    category: 'rocket',
    clips: RL_CLIPS,
    fallbackShape: 'rocket',
    minmodeOffset: [-1.2, -5.8, -1.6],
  },
  [WEAPON_SHOTGUN]: {
    id: WEAPON_SHOTGUN,
    label: 'Shotgun',
    modelKey: 'shotgun',
    armsKey: 'pov_soldier_arms',
    animGroup: 'sg',
    category: 'shotgun',
    clips: SG_CLIPS,
    fallbackShape: 'shotgun',
    minmodeOffset: [-0.8, -4.6, -1.0],
  },
  [WEAPON_RESERVE_SHOOTER]: {
    id: WEAPON_RESERVE_SHOOTER,
    label: 'Reserve Shooter',
    modelKey: 'reserveshooter',
    armsKey: 'pov_soldier_arms',
    animGroup: 'sg',
    category: 'shotgun',
    clips: SG_CLIPS,
    fallbackShape: 'shotgun',
    minmodeOffset: [-0.8, -4.6, -1.0],
  },
  [WEAPON_PANIC_ATTACK]: {
    id: WEAPON_PANIC_ATTACK,
    label: 'Panic Attack',
    modelKey: 'panicattack',
    armsKey: 'pov_soldier_arms',
    animGroup: 'sg',
    category: 'shotgun',
    clips: SG_CLIPS,
    fallbackShape: 'shotgun',
    minmodeOffset: [-0.8, -4.6, -1.0],
  },
  [WEAPON_STICKYBOMB]: {
    id: WEAPON_STICKYBOMB,
    label: 'Stickybomb Launcher',
    modelKey: 'stickybomb',
    armsKey: 'pov_demo_arms',
    animGroup: 'sb',
    category: 'sticky',
    clips: SB_CLIPS,
    fallbackShape: 'sticky',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_STICKY_JUMPER]: {
    id: WEAPON_STICKY_JUMPER,
    label: 'Sticky Jumper',
    modelKey: 'stickyjumper',
    armsKey: 'pov_demo_arms',
    animGroup: 'sb',
    category: 'sticky',
    clips: SB_CLIPS,
    fallbackShape: 'sticky',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_SCOTTISH_RESISTANCE]: {
    id: WEAPON_SCOTTISH_RESISTANCE,
    label: 'Scottish Resistance',
    modelKey: 'scottishresistance',
    armsKey: 'pov_demo_arms',
    animGroup: 'sb',
    category: 'sticky',
    clips: SB_CLIPS,
    fallbackShape: 'sticky',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_QUICKIEBOMB]: {
    id: WEAPON_QUICKIEBOMB,
    label: 'Quickiebomb Launcher',
    modelKey: 'quickiebomb',
    armsKey: 'pov_demo_arms',
    animGroup: 'sb',
    category: 'sticky',
    clips: SB_CLIPS,
    fallbackShape: 'sticky',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_GRENADE_LAUNCHER]: {
    id: WEAPON_GRENADE_LAUNCHER,
    label: 'Grenade Launcher',
    modelKey: 'grenadelauncher',
    armsKey: 'pov_demo_arms',
    animGroup: 'gl',
    category: 'grenade',
    clips: GL_CLIPS,
    fallbackShape: 'grenade',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_IRON_BOMBER]: {
    id: WEAPON_IRON_BOMBER,
    label: 'Iron Bomber',
    modelKey: 'ironbomber',
    armsKey: 'pov_demo_arms',
    animGroup: 'gl',
    category: 'grenade',
    clips: GL_CLIPS,
    fallbackShape: 'grenade',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_LOOSE_CANNON]: {
    id: WEAPON_LOOSE_CANNON,
    label: 'Loose Cannon',
    modelKey: 'loosecannon',
    armsKey: 'pov_demo_arms',
    animGroup: 'gl',
    category: 'grenade',
    clips: GL_CLIPS,
    fallbackShape: 'grenade',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_LOCH_N_LOAD]: {
    id: WEAPON_LOCH_N_LOAD,
    label: 'Loch-n-Load',
    modelKey: 'lochnload',
    armsKey: 'pov_demo_arms',
    animGroup: 'loch',
    category: 'grenade',
    clips: LOCH_CLIPS,
    fallbackShape: 'grenade',
    minmodeOffset: [-0.8, -4.8, -1.0],
  },
  [WEAPON_MARKET_GARDENER]: {
    id: WEAPON_MARKET_GARDENER,
    label: 'Market Gardener',
    modelKey: 'marketgardener',
    armsKey: 'pov_soldier_arms',
    animGroup: 'soldier_melee',
    category: 'melee',
    clips: MELEE_CLIPS,
    fallbackShape: 'melee',
    minmodeOffset: [-0.6, -4.0, -0.5],
  },
};

export const DEMO_MELEE_DEF: WeaponDef = {
  id: WEAPON_MELEE,
  label: 'Bottle',
  modelKey: 'bottle',
  armsKey: 'pov_demo_arms',
  animGroup: 'demo_melee',
  category: 'melee',
  clips: MELEE_CLIPS,
  fallbackShape: 'melee',
  minmodeOffset: [-0.6, -4.0, -0.5],
};

export const SOLDIER_MELEE_DEF: WeaponDef = {
  id: WEAPON_MELEE,
  label: 'Shovel',
  modelKey: 'shovel',
  armsKey: 'pov_soldier_arms',
  animGroup: 'soldier_melee',
  category: 'melee',
  clips: MELEE_CLIPS,
  fallbackShape: 'melee',
  minmodeOffset: [-0.6, -4.0, -0.5],
};

export function resolveWeaponDef(
  weaponId: number,
  playerClass: string,
  viewmodelStyle?: string,
): WeaponDef {
  const isDemo = playerClass.toLowerCase().includes('demo');
  if (viewmodelStyle === 'original' && !isDemo) {
    if (
      weaponId === WEAPON_ROCKET_LAUNCHER ||
      weaponId === WEAPON_ORIGINAL ||
      weaponId === 0
    ) {
      return WEAPON_CATALOG[WEAPON_ORIGINAL];
    }
  }
  if (weaponId === WEAPON_MELEE) {
    return isDemo ? DEMO_MELEE_DEF : SOLDIER_MELEE_DEF;
  }
  const found = WEAPON_CATALOG[weaponId];
  if (found) return found;
  return isDemo ? WEAPON_CATALOG[WEAPON_STICKYBOMB] : WEAPON_CATALOG[WEAPON_ROCKET_LAUNCHER];
}

export function resolveWeaponModelKey(
  def: WeaponDef,
  useBluSkin: boolean,
): Tf2ModelKey {
  if (useBluSkin && def.bluModelKey) return def.bluModelKey;
  return def.modelKey;
}

export function isShotgunWeapon(weaponId: number): boolean {
  return (
    weaponId === WEAPON_SHOTGUN ||
    weaponId === WEAPON_RESERVE_SHOOTER ||
    weaponId === WEAPON_PANIC_ATTACK
  );
}

export function isGrenadeWeapon(weaponId: number): boolean {
  return (
    weaponId === WEAPON_GRENADE_LAUNCHER ||
    weaponId === WEAPON_IRON_BOMBER ||
    weaponId === WEAPON_LOOSE_CANNON ||
    weaponId === WEAPON_LOCH_N_LOAD
  );
}
