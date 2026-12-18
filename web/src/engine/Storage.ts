import { DEFAULT_MASTER_VOLUME, readAudioMix } from './ReplayAudio';
import { sanitizeJumpHudConfig } from './JumpHudConfig';
import { finishes, sheens, weaponEffects } from '../render/WeaponSurface';
import { MAX_RUN_SLOTS } from './MasterClock';
import { readDronePathStyle, readDronePins, readDroneSections, resolveV3Tuning } from './DroneV3';
import { readDroneV4 } from './DroneRace';
import { readGraphics } from './Performance';
import {
  isValidChamsMode,
  modeImpliesXRay,
  resolveCanonicalChamsMode,
} from '../render/ChamsStyles';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import type {
  SharedCameraMode,
  SlotModelOverride,
  ViewerSettings,
  ViewMode,
} from '../modes/DualPovRenderer';

const SETTINGS_KEY = 'jumplab.viewerSettings.v2';
const BOOKMARKS_KEY = 'syncview.bookmarks.v1';

export interface JumpBookmark {
  id: string;
  label: string;
  createdAt: number;
  mapName: string;
  recordIds: number[];
  playerNames: string[];
  relativeTick: number;
  offsets: number[];
  viewMode: ViewMode;
  sharedCameraMode: SharedCameraMode;
  povSlot: number;
  chaseSlot: number;
  freeCam?: {
    pos: [number, number, number];
    yaw: number;
    pitch: number;
  };
}

export interface ParsedShareHash {
  recordIds: number[];
  relativeTick?: number;
  offsets?: number[];
  viewMode?: ViewMode;
}

/**
 * Loads user-persisted viewer preferences from localStorage.
 * Ephemeral slot indices (povSlot/chaseSlot) are intentionally omitted so every session starts safely.
 */
export function loadSavedViewerSettings(): Partial<ViewerSettings> {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Omit<Partial<ViewerSettings>, 'droneVersion'> & {
      droneVersion?: string;
      masterVolumeVersion?: number;
    };
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<ViewerSettings> = {};
    if (typeof parsed.showHighlights === 'boolean') out.showHighlights = parsed.showHighlights;
    if (typeof parsed.previewScale === 'number' && Number.isFinite(parsed.previewScale)) {
      out.previewScale = Math.min(1.5, Math.max(0.5, parsed.previewScale));
    }
    if (parsed.savedGraphics) out.savedGraphics = readGraphics(parsed.savedGraphics);
    if (parsed.viewMode) out.viewMode = parsed.viewMode;
    if (parsed.layout) out.layout = parsed.layout;
    if (parsed.aspect) out.aspect = parsed.aspect;
    if (typeof parsed.fovDesired === 'number') {
      out.fovDesired = Math.max(70, Math.min(120, parsed.fovDesired));
    }
    if (parsed.viewmodel) out.viewmodel = parsed.viewmodel;
    if (typeof parsed.viewmodelFov === 'number' && Number.isFinite(parsed.viewmodelFov)) {
      out.viewmodelFov = Math.max(54, Math.min(100, parsed.viewmodelFov));
    }
    if (typeof parsed.viewmodelMinmode === 'boolean') {
      out.viewmodelMinmode = parsed.viewmodelMinmode;
    }
    // Weapon & Rocket Chams Studio settings
    if (typeof parsed.weaponChamsEnabled === 'boolean') out.weaponChamsEnabled = parsed.weaponChamsEnabled;
    if (isValidChamsMode(parsed.weaponChamsStyle)) out.weaponChamsStyle = parsed.weaponChamsStyle;
    if (typeof parsed.weaponChamsColor === 'string' && (parsed.weaponChamsColor === '' || /^#[0-9a-fA-F]{6}$/.test(parsed.weaponChamsColor))) {
      out.weaponChamsColor = parsed.weaponChamsColor;
    }
    if (typeof parsed.weaponChamsColor2 === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.weaponChamsColor2)) {
      out.weaponChamsColor2 = parsed.weaponChamsColor2;
    }
    if (typeof parsed.weaponChamsApplyPov === 'boolean') out.weaponChamsApplyPov = parsed.weaponChamsApplyPov;
    if (typeof parsed.weaponChamsApplyThirdPerson === 'boolean') out.weaponChamsApplyThirdPerson = parsed.weaponChamsApplyThirdPerson;
    if (typeof parsed.rocketChamsEnabled === 'boolean') out.rocketChamsEnabled = parsed.rocketChamsEnabled;
    if (isValidChamsMode(parsed.rocketChamsStyle)) out.rocketChamsStyle = parsed.rocketChamsStyle;
    if (typeof parsed.rocketChamsColor === 'string' && (parsed.rocketChamsColor === '' || /^#[0-9a-fA-F]{6}$/.test(parsed.rocketChamsColor))) {
      out.rocketChamsColor = parsed.rocketChamsColor;
    }
    if (typeof parsed.rocketChamsColor2 === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.rocketChamsColor2)) {
      out.rocketChamsColor2 = parsed.rocketChamsColor2;
    }
    if (typeof parsed.weaponChamsAnimSpeed === 'number') {
      out.weaponChamsAnimSpeed = Math.max(0.1, Math.min(3.0, parsed.weaponChamsAnimSpeed));
    }
    if (typeof parsed.weaponChamsPatternScale === 'number') {
      out.weaponChamsPatternScale = Math.max(0.3, Math.min(3.0, parsed.weaponChamsPatternScale));
    }
    if (typeof parsed.weaponChamsTintStrength === 'number') {
      out.weaponChamsTintStrength = Math.max(0, Math.min(1.0, parsed.weaponChamsTintStrength));
    }
    if (typeof parsed.weaponChamsRimGlow === 'number') {
      out.weaponChamsRimGlow = Math.max(0, Math.min(1.5, parsed.weaponChamsRimGlow));
    }
    if (typeof parsed.weaponChamsOpacity === 'number') {
      out.weaponChamsOpacity = Math.max(0.2, Math.min(1.0, parsed.weaponChamsOpacity));
    }
    if (typeof parsed.rocketChamsAnimSpeed === 'number') {
      out.rocketChamsAnimSpeed = Math.max(0.1, Math.min(3.0, parsed.rocketChamsAnimSpeed));
    }
    if (typeof parsed.rocketChamsPatternScale === 'number') {
      out.rocketChamsPatternScale = Math.max(0.3, Math.min(3.0, parsed.rocketChamsPatternScale));
    }
    if (typeof parsed.rocketChamsTintStrength === 'number') {
      out.rocketChamsTintStrength = Math.max(0, Math.min(1.0, parsed.rocketChamsTintStrength));
    }
    if (typeof parsed.rocketChamsRimGlow === 'number') {
      out.rocketChamsRimGlow = Math.max(0, Math.min(1.5, parsed.rocketChamsRimGlow));
    }
    if (typeof parsed.rocketChamsOpacity === 'number') {
      out.rocketChamsOpacity = Math.max(0.2, Math.min(1.0, parsed.rocketChamsOpacity));
    }
    if (typeof parsed.showTriggers === 'boolean') out.showTriggers = parsed.showTriggers;
    if (typeof parsed.showPlayerclips === 'boolean') out.showPlayerclips = parsed.showPlayerclips;
    if (typeof parsed.showCheckpoints === 'boolean') out.showCheckpoints = parsed.showCheckpoints;
    if (typeof parsed.showSkybox === 'boolean') out.showSkybox = parsed.showSkybox;
    if (typeof parsed.showProjectiles === 'boolean') out.showProjectiles = parsed.showProjectiles;
    if (typeof parsed.fullbright === 'boolean') out.fullbright = parsed.fullbright;
    if (typeof parsed.enhancedLighting === 'boolean') {
      out.enhancedLighting = parsed.enhancedLighting;
    }
    if (typeof parsed.dynamicRocketLights === 'boolean') {
      out.dynamicRocketLights = parsed.dynamicRocketLights;
    }
    if (typeof parsed.atmosphericFog === 'boolean') {
      out.atmosphericFog = parsed.atmosphericFog;
    }
    if (typeof parsed.lightingExposure === 'number') {
      out.lightingExposure = Math.max(0.6, Math.min(1.8, parsed.lightingExposure));
    }
    if (typeof parsed.lightingAmbientLift === 'number') {
      out.lightingAmbientLift = Math.max(0, Math.min(0.6, parsed.lightingAmbientLift));
    }
    // Render Engine 2.0 Post-Processing preferences
    if (typeof parsed.bloomEnabled === 'boolean') out.bloomEnabled = parsed.bloomEnabled;
    if (typeof parsed.bloomIntensity === 'number' && Number.isFinite(parsed.bloomIntensity)) {
      out.bloomIntensity = Math.max(0, Math.min(2.5, parsed.bloomIntensity));
    }
    if (typeof parsed.bloomThreshold === 'number' && Number.isFinite(parsed.bloomThreshold)) {
      out.bloomThreshold = Math.max(0.3, Math.min(1.5, parsed.bloomThreshold));
    }
    if (typeof parsed.dofEnabled === 'boolean') out.dofEnabled = parsed.dofEnabled;
    if (typeof parsed.dofFocusDistance === 'number' && Number.isFinite(parsed.dofFocusDistance)) {
      out.dofFocusDistance = Math.max(50, Math.min(4000, parsed.dofFocusDistance));
    }
    if (typeof parsed.dofAperture === 'number' && Number.isFinite(parsed.dofAperture)) {
      out.dofAperture = Math.max(0, Math.min(2.0, parsed.dofAperture));
    }
    if (typeof parsed.dofAutoFocus === 'boolean') out.dofAutoFocus = parsed.dofAutoFocus;
    if (parsed.audioMix) out.audioMix = readAudioMix(parsed.audioMix);
    if (typeof parsed.soundMuted === 'boolean') out.soundMuted = parsed.soundMuted;
    if (typeof parsed.soundVolume === 'number' && Number.isFinite(parsed.soundVolume)) {
      // Old profiles saved 40% even for unrelated changes. Respect 40% chosen after the update.
      out.soundVolume = parsed.masterVolumeVersion == null && parsed.soundVolume === 0.4
        ? DEFAULT_MASTER_VOLUME
        : Math.max(0, Math.min(1, parsed.soundVolume));
    }
    if (typeof parsed.useTf2Sounds === 'boolean') out.useTf2Sounds = parsed.useTf2Sounds;
    if (parsed.ghostModelStyle) out.ghostModelStyle = parsed.ghostModelStyle;
    if (typeof parsed.useTf2Viewmodels === 'boolean') {
      out.useTf2Viewmodels = parsed.useTf2Viewmodels;
    }
    if (typeof parsed.showGhostInDual === 'boolean') out.showGhostInDual = parsed.showGhostInDual;
    if (typeof parsed.ghostOpacity === 'number') {
      out.ghostOpacity = Math.max(0.2, Math.min(1.0, parsed.ghostOpacity));
    }
    if (typeof parsed.ghostProjectileOpacity === 'number') {
      out.ghostProjectileOpacity = Math.max(0.0, Math.min(1.0, parsed.ghostProjectileOpacity));
    }
    if (typeof parsed.refStandardModel === 'boolean') {
      out.refStandardModel = parsed.refStandardModel;
    }
    if (isValidChamsMode(parsed.ghostChamsMode)) {
      if (typeof parsed.ghostChamsXRay !== 'boolean' && modeImpliesXRay(parsed.ghostChamsMode)) {
        out.ghostChamsXRay = true;
        out.ghostChamsMode = resolveCanonicalChamsMode(parsed.ghostChamsMode);
      } else if (parsed.ghostChamsMode === 'flat-glow') {
        out.ghostChamsMode = 'glow';
      } else {
        out.ghostChamsMode = parsed.ghostChamsMode;
      }
    }
    if (typeof parsed.ghostChamsXRay === 'boolean') {
      out.ghostChamsXRay = parsed.ghostChamsXRay;
    }
    if (
      typeof parsed.ghostChamsColor2 === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(parsed.ghostChamsColor2)
    ) {
      out.ghostChamsColor2 = parsed.ghostChamsColor2;
    }
    if (
      typeof parsed.ghostChamsAnimSpeed === 'number' &&
      Number.isFinite(parsed.ghostChamsAnimSpeed)
    ) {
      out.ghostChamsAnimSpeed = Math.max(0.0, Math.min(3.0, parsed.ghostChamsAnimSpeed));
    }
    if (
      typeof parsed.ghostChamsPatternScale === 'number' &&
      Number.isFinite(parsed.ghostChamsPatternScale)
    ) {
      out.ghostChamsPatternScale = Math.max(0.5, Math.min(2.5, parsed.ghostChamsPatternScale));
    }
    if (
      typeof parsed.ghostChamsXRayOpacity === 'number' &&
      Number.isFinite(parsed.ghostChamsXRayOpacity)
    ) {
      out.ghostChamsXRayOpacity = Math.max(0.15, Math.min(1.0, parsed.ghostChamsXRayOpacity));
    }
    if (
      typeof parsed.ghostChamsXRayColor === 'string' &&
      (parsed.ghostChamsXRayColor === '' || /^#[0-9a-fA-F]{6}$/.test(parsed.ghostChamsXRayColor))
    ) {
      out.ghostChamsXRayColor = parsed.ghostChamsXRayColor;
    }
    if (
      parsed.tf2TeamSkin === 'blu' ||
      parsed.tf2TeamSkin === 'red' ||
      parsed.tf2TeamSkin === 'versus'
    ) {
      out.tf2TeamSkin = parsed.tf2TeamSkin;
    }
    if (typeof parsed.ghostTintStrength === 'number') {
      out.ghostTintStrength = Math.max(0, Math.min(1, parsed.ghostTintStrength));
    }
    if (typeof parsed.ghostRimGlow === 'number') {
      out.ghostRimGlow = Math.max(0, Math.min(1.5, parsed.ghostRimGlow));
    }
    if (parsed.trailMode) out.trailMode = parsed.trailMode;
    const tracerMode = parsed.tracerMode ?? parsed.trailMode;
    if (tracerMode === 'none' || tracerMode === '10s' || tracerMode === 'full') out.tracerMode = tracerMode;
    if (Object.prototype.hasOwnProperty.call(finishes, parsed.weaponFinish ?? '')) out.weaponFinish = parsed.weaponFinish;
    if (Object.prototype.hasOwnProperty.call(sheens, parsed.weaponSheen ?? '')) out.weaponSheen = parsed.weaponSheen;
    if (Object.prototype.hasOwnProperty.call(weaponEffects, parsed.weaponUnusual ?? '')) out.weaponUnusual = parsed.weaponUnusual;
    if (typeof parsed.weaponSkinsEnabled === 'boolean') out.weaponSkinsEnabled = parsed.weaponSkinsEnabled;
    if (parsed.trailColorMode) out.trailColorMode = parsed.trailColorMode;
    if (typeof parsed.trailWidth === 'number') {
      out.trailWidth = Math.max(0.3, Math.min(5.0, parsed.trailWidth));
    }
    if (typeof parsed.trailOpacity === 'number') {
      out.trailOpacity = Math.max(0.15, Math.min(1.0, parsed.trailOpacity));
    }
    if (typeof parsed.trailXRay === 'boolean') out.trailXRay = parsed.trailXRay;
    if (typeof parsed.showAimLines === 'boolean') out.showAimLines = parsed.showAimLines;
    if (typeof parsed.showRocketTrails === 'boolean') out.showRocketTrails = parsed.showRocketTrails;
    if (typeof parsed.showExplosionMarks === 'boolean') {
      out.showExplosionMarks = parsed.showExplosionMarks;
    }
    if (parsed.explosionMarkStyle) out.explosionMarkStyle = parsed.explosionMarkStyle;
    if (typeof parsed.tracerLeadOnly === 'boolean') out.tracerLeadOnly = parsed.tracerLeadOnly;
    if (typeof parsed.tracerMarkLinger === 'number') {
      out.tracerMarkLinger = Math.max(0.25, Math.min(5.0, parsed.tracerMarkLinger));
    }
    if (typeof parsed.tracerWidth === 'number') {
      out.tracerWidth = Math.max(0.3, Math.min(5.0, parsed.tracerWidth));
    }
    if (typeof parsed.tracerOpacity === 'number') {
      out.tracerOpacity = Math.max(0.15, Math.min(1.0, parsed.tracerOpacity));
    }
    if (typeof parsed.explosionMarkScale === 'number') {
      out.explosionMarkScale = Math.max(0.5, Math.min(4.0, parsed.explosionMarkScale));
    }
    if (typeof parsed.tracersXRay === 'boolean') out.tracersXRay = parsed.tracersXRay;
    if (typeof parsed.projectileScale === 'number') {
      out.projectileScale = Math.max(0.5, Math.min(3.0, parsed.projectileScale));
    }
    if (typeof parsed.useTf2Projectiles === 'boolean') {
      out.useTf2Projectiles = parsed.useTf2Projectiles;
    }
    if (parsed.rocketSmokeStyle === 'plume' || parsed.rocketSmokeStyle === 'classic') out.rocketSmokeStyle = parsed.rocketSmokeStyle;
    if (parsed.rocketBlastStyle === 'burst' || parsed.rocketBlastStyle === 'classic') out.rocketBlastStyle = parsed.rocketBlastStyle;
    if (typeof parsed.showRocketSmoke === 'boolean') {
      out.showRocketSmoke = parsed.showRocketSmoke;
    }
    if (
      parsed.rocketSmokeColorMode === 'tf2' ||
      parsed.rocketSmokeColorMode === 'runner' ||
      parsed.rocketSmokeColorMode === 'custom' ||
      parsed.rocketSmokeColorMode === 'rainbow'
    ) {
      out.rocketSmokeColorMode = parsed.rocketSmokeColorMode;
    }
    if (
      typeof parsed.rocketSmokeCustomColor === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(parsed.rocketSmokeCustomColor)
    ) {
      out.rocketSmokeCustomColor = parsed.rocketSmokeCustomColor;
    }
    if (typeof parsed.rocketSmokeOpacity === 'number') {
      out.rocketSmokeOpacity = Math.max(0.2, Math.min(1.0, parsed.rocketSmokeOpacity));
    }
    if (typeof parsed.rocketSmokeScale === 'number') {
      out.rocketSmokeScale = Math.max(0.5, Math.min(2.0, parsed.rocketSmokeScale));
    }
    if (typeof parsed.showStickyOutlines === 'boolean') {
      out.showStickyOutlines = parsed.showStickyOutlines;
    }
    if (
      parsed.stickyOutlineMode === 'runner' ||
      parsed.stickyOutlineMode === 'custom' ||
      parsed.stickyOutlineMode === 'team' ||
      parsed.stickyOutlineMode === 'rainbow'
    ) {
      out.stickyOutlineMode = parsed.stickyOutlineMode;
    }
    if (
      typeof parsed.stickyOutlineColor === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(parsed.stickyOutlineColor)
    ) {
      out.stickyOutlineColor = parsed.stickyOutlineColor;
    }
    if (typeof parsed.stickyOutlineWidth === 'number') {
      out.stickyOutlineWidth = Math.max(0.5, Math.min(2.5, parsed.stickyOutlineWidth));
    }
    if (typeof parsed.stickyOutlineXRay === 'boolean') {
      out.stickyOutlineXRay = parsed.stickyOutlineXRay;
    }
    if (typeof parsed.distanceThicknessBoost === 'boolean') {
      out.distanceThicknessBoost = parsed.distanceThicknessBoost;
    }
    if (typeof parsed.showCosmetics === 'boolean') {
      out.showCosmetics = parsed.showCosmetics;
    }
    if (typeof parsed.showUnusuals === 'boolean') {
      out.showUnusuals = parsed.showUnusuals;
    }
    if (typeof parsed.showNametags === 'boolean') out.showNametags = parsed.showNametags;
    if (typeof parsed.nametagScale === 'number') {
      out.nametagScale = Math.max(0.75, Math.min(1.5, parsed.nametagScale));
    }
    if (typeof parsed.nametagCompact === 'boolean') out.nametagCompact = parsed.nametagCompact;
    if (typeof parsed.showShotCadenceHud === 'boolean') {
      out.showShotCadenceHud = parsed.showShotCadenceHud;
    }
    if (typeof parsed.showSpeedoHeighto === 'boolean') {
      out.showSpeedoHeighto = parsed.showSpeedoHeighto;
    }
    if (typeof parsed.showInputKeys === 'boolean') {
      out.showInputKeys = parsed.showInputKeys;
    }
    if (parsed.jumpHud && typeof parsed.jumpHud === 'object') {
      out.jumpHud = sanitizeJumpHudConfig(parsed.jumpHud);
    }
    if (Array.isArray(parsed.slotColors) && parsed.slotColors.length > 0) {
      const valid = parsed.slotColors.filter(
        (c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c),
      );
      if (valid.length > 0) {
        const padded = valid.slice(0, MAX_RUN_SLOTS);
        while (padded.length < MAX_RUN_SLOTS) {
          padded.push(SLOT_CSS_HEX[padded.length % SLOT_CSS_HEX.length]);
        }
        out.slotColors = padded;
      }
    }
    if (Array.isArray(parsed.slotModelOverrides) && parsed.slotModelOverrides.length > 0) {
      const validOv: SlotModelOverride[] = parsed.slotModelOverrides
        .slice(0, MAX_RUN_SLOTS)
        .map((m): SlotModelOverride =>
          m === 'global' || m === 'silhouette' || isValidChamsMode(m)
            ? (m as SlotModelOverride)
            : 'global',
        );
      while (validOv.length < MAX_RUN_SLOTS) {
        validOv.push('global');
      }
      out.slotModelOverrides = validOv;
    }
    if (typeof parsed.showTimelineHeatmap === 'boolean') {
      out.showTimelineHeatmap = parsed.showTimelineHeatmap;
    }
    if (parsed.sharedCameraMode) out.sharedCameraMode = parsed.sharedCameraMode;
    if (parsed.droneVersion === 'v3' || parsed.droneVersion === 'v4') {
      out.droneVersion = parsed.droneVersion;
    } else if (parsed.droneVersion === 'v1' || parsed.droneVersion === 'v2') {
      out.droneVersion = 'v3';
    }
    if (parsed.droneV4) out.droneV4 = readDroneV4(parsed.droneV4);
    if (typeof parsed.showDroneV3Path === 'boolean') out.showDroneV3Path = parsed.showDroneV3Path;
    if (parsed.dronePathStyle) out.dronePathStyle = readDronePathStyle(parsed.dronePathStyle);
    if (parsed.droneSections) out.droneSections = readDroneSections(parsed.droneSections);
    if (parsed.dronePins) out.dronePins = readDronePins(parsed.dronePins);
    if (parsed.droneV3Overrides && typeof parsed.droneV3Overrides === 'object') {
      out.droneV3Overrides = {};
      for (const preset of ['cinematic', 'tight', 'wide'] as const) {
        const edited = parsed.droneV3Overrides[preset];
        if (edited && typeof edited === 'object') out.droneV3Overrides[preset] = resolveV3Tuning(preset, edited);
      }
    }
    if (
      parsed.dronePreset === 'cinematic' ||
      parsed.dronePreset === 'tight' ||
      parsed.dronePreset === 'wide'
    ) {
      out.dronePreset = parsed.dronePreset;
    }
    if (typeof parsed.droneDistanceScale === 'number') {
      out.droneDistanceScale = Math.max(0.5, Math.min(2.0, parsed.droneDistanceScale));
    }
    if (typeof parsed.droneDynamicFov === 'boolean') {
      out.droneDynamicFov = parsed.droneDynamicFov;
    }
    if (typeof parsed.rocketPovEnabled === 'boolean') {
      out.rocketPovEnabled = parsed.rocketPovEnabled;
    }
    if (parsed.rocketPovFraming === 'classic' || parsed.rocketPovFraming === 'wide') {
      out.rocketPovFraming = parsed.rocketPovFraming;
    }
    if (Array.isArray(parsed.rocketPovDisabledCues)) {
      out.rocketPovDisabledCues = parsed.rocketPovDisabledCues
        .filter((s): s is string => typeof s === 'string')
        .slice(0, 500);
    }
    return out;
  } catch {
    return {};
  }
}

export function saveViewerSettings(settings: ViewerSettings): void {
  try {
    const toPersist = {
      ...settings,
      masterVolumeVersion: 1,
      povSlot: 0,
      chaseSlot: 0,
      refSlot: 0,
    };
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(toPersist));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadBookmarks(): JumpBookmark[] {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as JumpBookmark[]) : [];
  } catch {
    return [];
  }
}

export function saveBookmarks(list: JumpBookmark[]): void {
  try {
    window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildBookmarkShareHash(bm: JumpBookmark): string {
  const parts: string[] = [];
  if (bm.recordIds.length > 0) {
    parts.push(`compare=${bm.recordIds.join(',')}`);
  }
  parts.push(`t=${Math.round(bm.relativeTick)}`);
  if (bm.offsets.some((o) => o !== 0)) {
    parts.push(`off=${bm.offsets.map((o) => Math.round(o)).join(',')}`);
  }
  parts.push(`mode=${bm.viewMode}`);
  return `#${parts.join('&')}`;
}

export function parseShareHash(hashStr: string): ParsedShareHash | null {
  const clean = hashStr.replace(/^#/, '');
  if (!clean) return null;
  const params = new URLSearchParams(clean);
  const cmp = params.get('compare');
  if (!cmp) return null;

  const recordIds = cmp
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (recordIds.length === 0) return null;

  const out: ParsedShareHash = { recordIds };
  const tRaw = params.get('t');
  if (tRaw !== null && Number.isFinite(Number(tRaw))) {
    out.relativeTick = Number(tRaw);
  }
  const offRaw = params.get('off');
  if (offRaw) {
    out.offsets = offRaw
      .split(',')
      .map((s) => Number(s.trim()))
      .map((n) => (Number.isFinite(n) ? Math.round(n) : 0));
  }
  const modeRaw = params.get('mode');
  if (modeRaw === 'dual-pov' || modeRaw === 'pov-ghost' || modeRaw === 'shared-world') {
    out.viewMode = modeRaw;
  }
  return out;
}
