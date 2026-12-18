import * as THREE from 'three';
import type { WeaponAppearance } from '../render/WeaponSurface';
import {
  applySourceEyeAngles,
  sourceToThree,
  tf2FovToVerticalFov,
} from '../engine/coords';
import {
  BspCollider,
  createRayHit,
  POINT_OPEN,
  TRI_BLOCK_LOS,
  TRI_COLLIDE,
} from '../engine/BspCollider';
import {
  CameraKeyframe,
  CameraPathData,
  evaluateCameraPath,
  EvaluateCameraPathOptions,
  loadCameraPath,
  saveCameraPath,
} from '../engine/CameraPath';
import {
  bakeDroneToKeyframes,
  DroneBakeDensity,
  DroneBakeResult,
} from '../engine/DroneBaker';
import {
  createDefaultSpeedRamp,
  loadSpeedRamp,
  saveSpeedRamp,
  SpeedRampConfig,
} from '../engine/SpeedRamp';
import { CameraPathVisual } from '../render/CameraPathVisual';
import { waitForCapture } from '../engine/ExportReadiness';
import type { BurnInFrameData } from '../engine/ExportHudBurnIn';
import { previewRatio, type Graphics } from '../engine/Performance';
import {
  applyRocketPovOverlay,
  createDronePose,
  DronePlanConfig,
  DronePlanMetrics,
  DronePreset,
  DroneTrackData,
  DroneVersion,
  evaluateDroneTrack,
  extractDroneTrackInput,
  LiveDroneFallback,
  safeBoomDist,
  SolvedRocketPovCue,
  solveRocketPovCues,
} from '../engine/DroneCamera';
import {
  DEFAULT_DRONE_PATH_STYLE,
  type DronePathStyle,
  type DronePin,
  type DronePins,
  DroneSections,
  DroneV3Overrides,
} from '../engine/DroneV3';
import { DronePathVisual } from '../render/DronePathVisual';
import { DEFAULT_DRONE_V4, raceFrameAt, type DroneV4Settings, type RaceEntry } from '../engine/DroneRace';
import { sampleV4Motion } from '../engine/DroneMotion';
import { frameDronePlayer, widenForPartner } from '../engine/DroneFraming';
import type { DroneWorkerRequest, DroneWorkerResponse } from '../engine/droneWorker';
import { ClockStateSnapshot, MasterTickClock, MAX_RUN_SLOTS } from '../engine/MasterClock';
import {
  ActiveDetonationSample,
  ActiveProjectileSample,
  createEmptySample,
  FLAG_ATTACKING,
  RunTrack,
  SampledPlayerState,

} from '../engine/RunTrack';
import { DEFAULT_JUMP_HUD_CONFIG, type JumpHudConfig } from '../engine/JumpHudConfig';
import {
  buildTrackTelemetry,
  createEmptyTelemetry,
  SampledTelemetry,
  sampleTrackTelemetry,
  TrackTelemetry,
} from '../engine/JumpTelemetry';
import {
  CheckpointSplitRow,
  computeCheckpointSplits,
  computeComparisonAnalysis,
  computeRunStats,
  findRecentShotEvent,
  findSpatialMatchRelTick,
  findSpatialMatchWithDistance,
  lookupTimeGapSec,
  RunComparisonAnalysis,
  RunSummaryStats,
  ShotCadenceEvent,
  SyncCameraCue,
} from '../engine/RunAnalytics';
import { AudioMix, DEFAULT_AUDIO, DEFAULT_MASTER_VOLUME, nextCue, replayCues } from '../engine/ReplayAudio';
import { SoundEngine } from '../engine/SoundEngine';
import { loadBspWorld, LoadedBspWorld, MapBundleManifest } from '../render/BspScene';
import {
  applyLightingConfigToUniforms,
  createSharedLightingUniforms,
  MAX_DYNAMIC_LIGHTS,
} from '../render/DynamicLights';
import {
  DEFAULT_CHAMS_ANIM_SPEED,
  DEFAULT_CHAMS_COLOR2,
  DEFAULT_CHAMS_PATTERN_SCALE,
  DEFAULT_CHAMS_XRAY_OPACITY,
  modeImpliesXRay,
} from '../render/ChamsStyles';
import {
  GhostChamsConfig,
  GhostChamsMode,
  GhostModelStyle,
  GhostPlayer,
  SLOT_COLORS,
  SLOT_CSS_HEX,
  Tf2TeamSkin,
} from '../render/GhostPlayer';
import {
  ProjectileFxConfig,
  ProjectileRenderer,
  StickyOutlineMode,
} from '../render/ProjectileRenderer';
import {
  RocketSmokeColorMode,
  RocketSmokeConfig,
  RocketSmokeRenderer,
} from '../render/RocketSmokeRenderer';
import { ExplosionMarkStyle, ShotMarksRenderer } from '../render/ShotMarksRenderer';
import {
  TrailColorMode,
  TrailWindowMode,
  TrajectoryRibbon,
} from '../render/TrajectoryRibbon';
import { ViewmodelOverlay, ViewmodelStyle } from '../render/ViewmodelOverlay';
import {
  DEFAULT_POST_PROCESS_CONFIG,
  isPostProcessActive,
  type PostProcessConfig,
  PostProcessPipeline,
} from '../render/PostProcessPipeline';
import {
  DEFAULT_WEAPON_CHAMS_CONFIG,
  type WeaponAndProjectileChamsConfig,
} from '../render/WeaponChams';

export type ViewMode = 'dual-pov' | 'pov-ghost' | 'shared-world';
export type DualLayout = 'side-by-side' | 'stacked' | 'single-a' | 'single-b';
export type AspectPreset = 'fill' | '16:9' | '21:9';
export type SharedCameraMode = 'freecam' | 'chase' | 'drone';
export type SlotModelOverride = 'global' | GhostChamsMode | 'silhouette';

export const SLOT_LETTERS: string[] = Array.from({ length: MAX_RUN_SLOTS }, (_, i) =>
  String.fromCharCode(65 + i),
);

export interface ViewerSettings extends WeaponAppearance, WeaponAndProjectileChamsConfig {
  viewMode: ViewMode;
  layout: DualLayout;
  aspect: AspectPreset;
  fovDesired: number; // TF2 4:3 horizontal FOV (70..120)
  viewmodel: ViewmodelStyle;
  /** TF2 viewmodel 4:3 FOV (54..100 deg; 54 = TF2 default, 70 = jump default) */
  viewmodelFov: number;
  /** Shift POV viewmodel lower & inward (tf_use_min_viewmodels) */
  viewmodelMinmode: boolean;
  showTriggers: boolean;
  showPlayerclips: boolean;
  showCheckpoints: boolean;
  showSkybox: boolean;
  showProjectiles: boolean;
  fullbright: boolean;
  /** Enhanced cinematic lighting (ACES filmic tonemap, micro-bump relief, specular sheen, sky/ground bounce) */
  enhancedLighting: boolean;
  /** Cast real-time dynamic point light from flying rockets & detonations onto walls and players */
  dynamicRocketLights: boolean;
  /** Subtle atmospheric depth haze on large jump maps */
  atmosphericFog: boolean;
  /** Scene brightness / exposure multiplier (0.60 .. 1.80) */
  lightingExposure: number;
  /** Shadow ambient lift (0.0 .. 0.60) */
  lightingAmbientLift: number;
  /** Render Engine 2.0: selective post-processing bloom pass (off by default) */
  bloomEnabled: boolean;
  /** Render Engine 2.0: bloom additive intensity (0.0 .. 2.5) */
  bloomIntensity: number;
  /** Render Engine 2.0: bloom luminance threshold (0.3 .. 1.5) */
  bloomThreshold: number;
  /** Render Engine 2.0: cinematic Depth of Field pass (off by default) */
  dofEnabled: boolean;
  /** Render Engine 2.0: DoF focus distance in world units (50 .. 4000) */
  dofFocusDistance: number;
  /** Render Engine 2.0: DoF aperture / bokeh blur strength (0.0 .. 2.0) */
  dofAperture: number;
  /** Render Engine 2.0: auto-focus DoF onto active target runner */
  dofAutoFocus: boolean;
  soundMuted: boolean;
  soundVolume: number;
  audioMix: AudioMix;
  /** Play real TF2 VPK weapon/explosion sounds when installed (falls back to synth) */
  useTf2Sounds: boolean;
  /** Real TF2 Soldier/Demo mesh vs classic Fresnel silhouette */
  ghostModelStyle: GhostModelStyle;
  /** Real TF2 weapon models in POV vs stylized cylinder fallback */
  useTf2Viewmodels: boolean;
  /** Render opponent ghost(s) inside Dual POV panes */
  showGhostInDual: boolean;
  /** Which slot's POV to ride in `pov-ghost` mode (0 = A, 1 = B, ...) */
  povSlot: number;
  /** Ghost translucency multiplier (0.2..1.0) */
  ghostOpacity: number;
  /** Secondary / Ghost runner rocket, sticky, pipe & smoke opacity multiplier (0.0..1.0) */
  ghostProjectileOpacity: number;
  /** Keep the current Reference Player (REF) as Standard TF2 while other runners render as Ghosts */
  refStandardModel: boolean;
  /** Player chams mode (Standard TF2, Ghost Tint, or any of the 18 stylized Chams Studio shaders) */
  ghostChamsMode: GhostChamsMode;
  /** See-through-walls X-Ray pass enabled for ANY chams style */
  ghostChamsXRay: boolean;
  /** Secondary accent hex color used by dual-tone & animated chams styles */
  ghostChamsColor2: string;
  /** Animation speed multiplier for animated chams styles (0.0..3.0) */
  ghostChamsAnimSpeed: number;
  /** Pattern scale/density multiplier for patterned chams styles (0.5..2.5) */
  ghostChamsPatternScale: number;
  /** Behind-walls X-Ray silhouette opacity multiplier (0.15..1.0) */
  ghostChamsXRayOpacity: number;
  /** Optional separate hex color for behind-walls X-Ray silhouette ('' = match runner color) */
  ghostChamsXRayColor: string;
  /** Authentic TF2 player team skin (`blu`, `red`, or alternating `versus` BLU vs RED) */
  tf2TeamSkin: Tf2TeamSkin;
  /** Slot color tint blend on TF2 player models (0.0..1.0) */
  ghostTintStrength: number;
  /** Fresnel rim glow brightness (0.0..1.5) */
  ghostRimGlow: number;
  /** Render equipped TF2 hats & misc cosmetics on player models */
  showCosmetics: boolean;
  /** Render TF2 unusual hat particle auras */
  showUnusuals: boolean;
  /** Rolling 10s / Full / None window for trails & shot marks */
  trailMode: TrailWindowMode;
  tracerMode: TrailWindowMode;
  /** Color trails by Speed, Time Gap vs REF, or Solid slot color */
  trailColorMode: TrailColorMode;
  /** Volumetric trajectory ribbon thickness multiplier (0.5..5.0) */
  trailWidth: number;
  /** Trajectory ribbon opacity (0.15..1.0) */
  trailOpacity: number;
  /** Render trajectory trails through map geometry (X-Ray) */
  trailXRay: boolean;
  /** Shot analysis overlays */
  showAimLines: boolean;
  showRocketTrails: boolean;
  showExplosionMarks: boolean;
  explosionMarkStyle: ExplosionMarkStyle;
  /** Lead-only tracers (default ON): deletes rocket tracer behind it so only its remaining path ahead is shown */
  tracerLeadOnly: boolean;
  /** How long explosion marks linger (seconds) in lead-only mode */
  tracerMarkLinger: number;
  /** Rocket tracer & aim line width multiplier (0.5..5.0) */
  tracerWidth: number;
  /** Rocket tracer & aim line opacity (0.15..1.0) */
  tracerOpacity: number;
  /** Explosion impact mark size multiplier (0.5..4.0) */
  explosionMarkScale: number;
  /** Render rocket tracers, aim lines, explosion marks & projectiles through walls */
  tracersXRay: boolean;
  /** Projectile (rocket/pipe/sticky) mesh scale multiplier (0.5..3.0) */
  projectileScale: number;
  /** Use authentic TF2 VPK projectile models (w_rocket / w_stickybomb / w_pipe) */
  useTf2Projectiles: boolean;
  /** Render authentic billowing TF2 rocket smoke trails behind flying rockets */
  showRocketSmoke: boolean;
  rocketSmokeStyle: 'plume' | 'classic';
  rocketBlastStyle: 'burst' | 'classic';
  /** JumpHUD-style rocket smoke color mode */
  rocketSmokeColorMode: RocketSmokeColorMode;
  /** JumpHUD custom hex color for rocket smoke */
  rocketSmokeCustomColor: string;
  /** Rocket smoke opacity (0.2..1.0) */
  rocketSmokeOpacity: number;
  /** Rocket smoke puff size scale (0.5..2.0) */
  rocketSmokeScale: number;
  /** JumpHUD glowing silhouette outlines around Demoman stickybombs */
  showStickyOutlines: boolean;
  /** JumpHUD stickybomb outline color mode */
  stickyOutlineMode: StickyOutlineMode;
  /** JumpHUD custom hex color for stickybomb outlines */
  stickyOutlineColor: string;
  /** JumpHUD stickybomb outline thickness (0.5..2.5) */
  stickyOutlineWidth: number;
  /** Show JumpHUD stickybomb X-Ray glow through walls & ledges */
  stickyOutlineXRay: boolean;
  /** Auto-boost ribbon/tracer width at far camera distances */
  distanceThicknessBoost: boolean;
  /** Floating 3D nametags above players */
  showNametags: boolean;
  nametagScale: number;
  nametagCompact: boolean;
  /** Show live shot/sync-rocket cadence HUD toast when shots fire/detonate */
  showShotCadenceHud: boolean;
  /** Show JumpHUD-inspired horizontal speedo & vertical heighto bars */
  showSpeedoHeighto: boolean;
  /** Show WASD / DUCK / JUMP / M1 / M2 (+ Demoman sticky charge & stickies) keycap overlay */
  showInputKeys: boolean;
  /** JumpHUD customization settings (size, position, bars, colors, crosshair) */
  jumpHud: JumpHudConfig;
  /** Show green/red gain/loss segments on timeline scrubber */
  showTimelineHeatmap: boolean;
  showHighlights: boolean;
  previewScale: number;
  savedGraphics?: Graphics;
  /** Which loaded slot acts as the Reference (REF) run for all comparisons & splits */
  refSlot: number;
  /** Custom CSS hex colors for runner slots 1..5 */
  slotColors: string[];
  /** Per-runner player model/chams override (slots 1..5; `'global'` inherits main setting) */
  slotModelOverrides: SlotModelOverride[];
  /** Free-cam vs Chase-cam vs Predictive Drone-cam inside `shared-world` mode */
  sharedCameraMode: SharedCameraMode;
  /** Which slot Chase / Drone Cam follows in `shared-world` mode */
  chaseSlot: number;
  /** Predictive Drone Camera algorithm version (`v3` Director vs `v4` Race) */
  droneVersion: DroneVersion;
  droneV4: DroneV4Settings;
  droneV3Overrides: DroneV3Overrides;
  droneSections: DroneSections;
  dronePins: DronePins;
  showDroneV3Path: boolean;
  dronePathStyle: DronePathStyle;
  /** Predictive Drone Camera framing preset */
  dronePreset: DronePreset;
  /** Predictive Drone Camera distance multiplier (0.5..2.0) */
  droneDistanceScale: number;
  /** Slightly widen FOV at high speed in Drone Camera mode */
  droneDynamicFov: boolean;
  /** Enable mostly-static cinematic Rocket POV shots on detected prespeeds & syncs */
  rocketPovEnabled: boolean;
  rocketPovFraming: 'classic' | 'wide';
  /** List of `${runId}:${cueId}` keys excluded from Rocket POV */
  rocketPovDisabledCues: string[];
}

export interface ProjectedGhostBadge {
  slotIndex: number;
  letter: string;
  playerName: string;
  colorHex: string;
  x: number;
  y: number;
  distanceUnits: number;
  horizontalSpeed: number;
  timeGapSec: number | null;
  pane: 'full' | 'A' | 'B';
}

export interface HudFrameSnapshot {
  clock: ClockStateSnapshot;
  fps: number;
  states: SampledPlayerState[];
  telemetry: SampledTelemetry[];
  stateA: SampledPlayerState;
  stateB: SampledPlayerState;
  liveTimeGaps: (number | null)[];
  hasRunA: boolean;
  hasRunB: boolean;
  activeSlotCount: number;
  mapName: string | null;
  ghostBadges: ProjectedGhostBadge[];
  pointerLocked: boolean;
  freeCamSpeed: number;
  refSlot: number;
  cameraKeyframes: CameraKeyframe[];
  cameraPathActive: boolean;
  cameraPathLookAtSlot: number | null;
  cameraPathLookAtHeight: number;
  cameraPathShowGizmos: boolean;
  cameraPathSelectedId: string | null;
  speedRamp: SpeedRampConfig;
  recentShotEvent: ShotCadenceEvent | null;
  recentShotSlot: number;
  droneStatus: 'idle' | 'planning' | 'ready';
  droneMetrics: DronePlanMetrics | null;
  droneFocus: number;
  dronePartner: number;
  raceTimeline?: Pick<DroneTrackData, 'ticks' | 'focus' | 'cutTimes' | 'segId'>;
  droneHasNudge: boolean;
  activeSyncCues: SyncCameraCue[];
  activeSyncRunId: string | null;
  rocketPovActive: boolean;
}

export interface AnalyticsSnapshot {
  refSlot: number;
  stats: (RunSummaryStats | null)[];
  comparisons: (RunComparisonAnalysis | null)[];
  checkpointSplits: CheckpointSplitRow[];
}

export interface StratSplitEntry {
  slotIndex: number;
  playerName: string;
  colorHex: string;
  isRef: boolean;
  elapsedSec: number | null;
  deltaSec: number | null;
  deltaTicks: number | null;
  distanceUnits: number | null;
}

const _pickCapA = new THREE.Vector3();
const _pickCapB = new THREE.Vector3();
const _pickOnRay = new THREE.Vector3();
const _pickOnSeg = new THREE.Vector3();
const _pickTmp = new THREE.Vector3();

const _eyeThree = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _chaseTarget = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _sizeVec = new THREE.Vector2();
const _listenerRight = new THREE.Vector3();
const _soundPos = new THREE.Vector3();
const _pathPos = new THREE.Vector3();
const _pathQuat = new THREE.Quaternion();
const _pathEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dronePose = createDronePose();
const _droneRayHit = createRayHit();
const _dronePushBuf: [number, number, number] = [0, 0, 0];
const _droneFutureSample = createEmptySample();

function cssHexToNumber(css: string, fallback: number): number {
  const clean = css.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

interface RunSlotRuntime {
  track: RunTrack | null;
  sample: SampledPlayerState;
  telemetry: TrackTelemetry | null;
  telemetrySample: SampledTelemetry;
  ghost: GhostPlayer;
  proj: ProjectileRenderer;
  smoke: RocketSmokeRenderer;
  ribbon: TrajectoryRibbon | null;
  shotMarks: ShotMarksRenderer | null;
  stats: RunSummaryStats | null;
  comparison: RunComparisonAnalysis | null;
  activeProjPool: ActiveProjectileSample[];
  detPool: ActiveDetonationSample[];
  prevDemoTick: number | null;
}

/**
 * Pure-TypeScript Three.js Multi-Mode Engine.
 * Uses ONE WebGL2 context and ONE shared BSP map in GPU memory to power:
 *   1. Dual POV (with optional opponent ghosts inside each pane)
 *   2. POV + Ghost Overlay (with near-camera auto-fade & floating distance/speed badges)
 *   3. Shared World Race View (WASD Pointer-Lock Free-Cam, Chase Cam, 2-5 players, click-to-seek trails)
 */
export class DualPovRenderer {
  readonly clock = new MasterTickClock();

  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private cameraA: THREE.PerspectiveCamera;
  private cameraB: THREE.PerspectiveCamera;
  private worldCamera: THREE.PerspectiveCamera;

  private world: LoadedBspWorld | null = null;
  private slots: RunSlotRuntime[] = [];
  private sound = new SoundEngine();
  private sharedLighting = createSharedLightingUniforms();
  private wasPlayingAudio = false;
  private audioSeekRevision = 0;
  private offlineExportActive = false;
  private offlineSavedMuted: boolean | null = null;
  private resolutionLockOverride: { width: number; height: number; pixelRatio: number } | null =
    null;
  // Render Engine 2.0 lazy post-processing pipeline (null until Bloom, DoF, or Motion Blur is enabled)
  private postProcess: PostProcessPipeline | null = null;
  private postProcessOverride: Partial<PostProcessConfig> | null = null;
  private suppressAudioForSubframe = false;
  private checkpointSplits: CheckpointSplitRow[] = [];
  private readonly darkBg = new THREE.Color(0x111318);

  private vmA: ViewmodelOverlay;
  private vmB: ViewmodelOverlay;

  private settings: ViewerSettings = {
    viewMode: 'dual-pov',
    layout: 'side-by-side',
    aspect: 'fill',
    fovDesired: 90,
    viewmodel: 'right',
    viewmodelFov: 70,
    viewmodelMinmode: false,
    ...DEFAULT_WEAPON_CHAMS_CONFIG,
    showTriggers: false,
    showPlayerclips: false,
    showCheckpoints: false,
    showSkybox: true,
    showProjectiles: true,
    fullbright: false,
    enhancedLighting: false,
    dynamicRocketLights: false,
    atmosphericFog: false,
    lightingExposure: 1.0,
    lightingAmbientLift: 0.08,
    bloomEnabled: DEFAULT_POST_PROCESS_CONFIG.bloomEnabled,
    bloomIntensity: DEFAULT_POST_PROCESS_CONFIG.bloomIntensity,
    bloomThreshold: DEFAULT_POST_PROCESS_CONFIG.bloomThreshold,
    dofEnabled: DEFAULT_POST_PROCESS_CONFIG.dofEnabled,
    dofFocusDistance: DEFAULT_POST_PROCESS_CONFIG.dofFocusDistance,
    dofAperture: DEFAULT_POST_PROCESS_CONFIG.dofAperture,
    dofAutoFocus: DEFAULT_POST_PROCESS_CONFIG.dofAutoFocus,
    soundMuted: false,
    soundVolume: DEFAULT_MASTER_VOLUME,
    audioMix: DEFAULT_AUDIO,
    useTf2Sounds: true,
    ghostModelStyle: 'tf2',
    useTf2Viewmodels: true,
    showGhostInDual: true,
    povSlot: 0,
    ghostOpacity: 0.78,
    ghostProjectileOpacity: 0.45,
    refStandardModel: true,
    ghostChamsMode: 'normal',
    ghostChamsXRay: false,
    ghostChamsColor2: DEFAULT_CHAMS_COLOR2,
    ghostChamsAnimSpeed: DEFAULT_CHAMS_ANIM_SPEED,
    ghostChamsPatternScale: DEFAULT_CHAMS_PATTERN_SCALE,
    ghostChamsXRayOpacity: DEFAULT_CHAMS_XRAY_OPACITY,
    ghostChamsXRayColor: '',
    tf2TeamSkin: 'blu',
    ghostTintStrength: 0.28,
    ghostRimGlow: 0.72,
    showCosmetics: true,
    showUnusuals: true,
    trailMode: 'none',
    tracerMode: 'none',
    weaponFinish: 'stock',
    weaponSkinsEnabled: true, weaponSheen: 'off', weaponUnusual: 'off',
    trailColorMode: 'speed',
    trailWidth: 0.6,
    trailOpacity: 0.8,
    trailXRay: false,
    showAimLines: true,
    showRocketTrails: true,
    showExplosionMarks: true,
    explosionMarkStyle: 'cross',
    tracerLeadOnly: true,
    tracerMarkLinger: 1.5,
    tracerWidth: 0.6,
    tracerOpacity: 0.7,
    explosionMarkScale: 0.8,
    tracersXRay: false,
    projectileScale: 1.0,
    useTf2Projectiles: true,
    showRocketSmoke: true,
    rocketSmokeStyle: 'plume',
    rocketBlastStyle: 'burst',
    rocketSmokeColorMode: 'tf2',
    rocketSmokeCustomColor: '#38bdf8',
    rocketSmokeOpacity: 0.78,
    rocketSmokeScale: 1.0,
    showStickyOutlines: true,
    stickyOutlineMode: 'runner',
    stickyOutlineColor: '#22d3ee',
    stickyOutlineWidth: 1.2,
    stickyOutlineXRay: true,
    distanceThicknessBoost: true,
    showNametags: true,
    nametagScale: 1.0,
    nametagCompact: false,
    showShotCadenceHud: true,
    showSpeedoHeighto: true,
    showInputKeys: true,
    jumpHud: { ...DEFAULT_JUMP_HUD_CONFIG },
    showTimelineHeatmap: true,
    showHighlights: true,
    previewScale: 1,
    refSlot: 0,
    slotColors: [...SLOT_CSS_HEX],
    slotModelOverrides: new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global'),
    sharedCameraMode: 'drone',
    chaseSlot: 0,
    droneVersion: 'v3',
    droneV4: { ...DEFAULT_DRONE_V4 },
    droneV3Overrides: {},
    droneSections: {},
    dronePins: {},
    showDroneV3Path: false,
    dronePathStyle: { ...DEFAULT_DRONE_PATH_STYLE },
    dronePreset: 'cinematic',
    droneDistanceScale: 1.0,
    droneDynamicFov: true,
    rocketPovEnabled: false,
    rocketPovFraming: 'classic',
    rocketPovDisabledCues: [],
  };

  // Cinematic Freecam Keyframe Path state
  private cameraKeyframes: CameraKeyframe[] = [];
  private cameraPathActive = false;
  private cameraPathLookAtSlot: number | null = null;
  private cameraPathLookAtHeight = 44;
  private cameraPathShowGizmos = true;
  private cameraPathSelectedId: string | null = null;
  private cameraPathVisual = new CameraPathVisual();
  private speedRamp: SpeedRampConfig = createDefaultSpeedRamp();

  // Predictive Wall-Aware Drone Camera state (Worker-backed BVH + Viterbi planner)
  private droneWorker: Worker | null = null;
  private mainCollider: BspCollider | null = null;
  private colliderMapName: string | null = null;
  private dronePlans = new Map<string, DroneTrackData>();
  private displayedV3Key = '';
  private displayedV4Key = '';
  private raceRoster?: { anchor: number; slots: number[]; offsets: number[]; key: string };
  private v3TuningKey = '';
  private sectionKeys = new Map<string,string>();
  private pinKeys = new Map<string,string>();
  private dronePathVisual: DronePathVisual;
  private droneRequestId = 0;
  private dronePlanningKey: string | null = null;
  private droneFailure: string | null = null;
  private liveDroneFallback = new LiveDroneFallback();
  // Cinematic Rocket POV cues cache & disabled lookup (zero per-frame alloc)
  private rocketPovCache = new Map<string, SolvedRocketPovCue[]>();
  private rocketPovDisabledSet = new Set<string>();
  private rocketPovActiveNow = false;
  // Live user orbit/zoom nudge in Drone mode (low-pass smoothed, 0 by default)
  private droneNudgeYawTarget = 0;
  private droneNudgePitchTarget = 0;
  private droneNudgeDistTarget = 1.0;
  private droneNudgeYaw = 0;
  private droneNudgePitch = 0;
  private droneNudgeDist = 1.0;

  // Free-cam & Chase-cam state (Three.js Y-up)
  private freePos = new THREE.Vector3(0, 180, 280);
  private freeYaw = 0; // radians around Y
  private freePitch = -0.22; // radians
  private freeSpeed = 650;
  private freeCamInitialized = false;
  private pointerLocked = false;
  private keysDown = new Set<string>();

  // Chase-cam orbit offsets
  private chaseYawOffset = 0;
  private chasePitchOffset = 0.28;
  private chaseDistance = 175;
  private draggingChase = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private mouseDownX = 0;
  private mouseDownY = 0;

  // Sync Lab interactive player-picking, focus dimming, and offset locking
  private syncLabActive = false;
  private syncLabSelectedSlot: number | null = null;
  private syncLabDimOthers = false;
  private lockedOffsetSlots = new Set<number>();
  private syncSlotSelectListener: ((slotIndex: number) => void) | null = null;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private elapsedSeconds = 0;
  private lastHudNotifyTime = 0;
  private fpsAccumFrames = 0;
  private fpsAccumTime = 0;
  private currentFps = 0;
  private disposed = false;
  private contextLost = false;

  private latestBadges: ProjectedGhostBadge[] = [];
  private hudListener: ((snap: HudFrameSnapshot) => void) | null = null;
  private badgeFrameListener: ((badges: ProjectedGhostBadge[]) => void) | null = null;
  private contextLostListener: ((lost: boolean) => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  // Zero-alloc reusable FX config structs
  private smokeCfgBuf: RocketSmokeConfig = {
    enabled: true,
    colorMode: 'tf2',
    customColorHex: '#38bdf8',
    opacity: 0.78,
    scale: 1.0,
    xray: false,
  };

  private getProjectileFxConfig(): ProjectileFxConfig {
    return {
      useTf2Models: this.settings.useTf2Projectiles,
      showStickyOutlines: this.settings.showStickyOutlines,
      stickyOutlineMode: this.settings.stickyOutlineMode,
      stickyOutlineColor: this.settings.stickyOutlineColor,
      stickyOutlineWidth: this.settings.stickyOutlineWidth,
      stickyOutlineXRay: this.settings.stickyOutlineXRay,
    };
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(previewRatio(window.devicePixelRatio, this.settings.previewScale));
    this.renderer.setScissorTest(true);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = this.darkBg;

    const vFov = tf2FovToVerticalFov(this.settings.fovDesired);
    this.cameraA = new THREE.PerspectiveCamera(vFov, 16 / 9, 4, 28000);
    this.cameraB = new THREE.PerspectiveCamera(vFov, 16 / 9, 4, 28000);
    this.worldCamera = new THREE.PerspectiveCamera(vFov, 16 / 9, 4, 28000);
    this.scene.add(this.cameraA, this.cameraB, this.worldCamera);
    this.scene.add(this.cameraPathVisual.group);
    this.dronePathVisual = new DronePathVisual(this.scene);

    // Allocate 5 run slots (A..E)
    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      const color = SLOT_COLORS[i % SLOT_COLORS.length];
      const ghost = new GhostPlayer(color, this.sharedLighting);
      const proj = new ProjectileRenderer(color, this.sharedLighting);
      const smoke = new RocketSmokeRenderer(color);
      this.scene.add(ghost.root);
      this.scene.add(proj.group);
      this.scene.add(smoke.points);
      this.slots.push({
        track: null,
        sample: createEmptySample(),
        telemetry: null,
        telemetrySample: createEmptyTelemetry(),
        ghost,
        proj,
        smoke,
        ribbon: null,
        shotMarks: null,
        stats: null,
        comparison: null,
        activeProjPool: [],
        detPool: [],
        prevDemoTick: null,
      });
    }

    this.vmA = new ViewmodelOverlay(SLOT_COLORS[0], this.sharedLighting);
    this.vmB = new ViewmodelOverlay(SLOT_COLORS[1], this.sharedLighting);
    this.cameraA.add(this.vmA.root);
    this.cameraB.add(this.vmB.root);

    const grid = new THREE.GridHelper(2048, 32, 0x3f3f46, 0x27272a);
    grid.name = 'idle-grid';
    this.scene.add(grid);

    this.cameraA.position.set(0, 140, 260);
    this.cameraA.lookAt(0, 40, 0);
    this.cameraB.position.set(0, 140, 260);
    this.cameraB.lookAt(0, 40, 0);

    this.initDroneWorker();
    this.attachInputListeners();
    this.resize();
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.disposed) this.resize();
      });
      this.resizeObserver.observe(this.canvas.parentElement);
    }
    this.startLoop();
  }

  private initDroneWorker(): void {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('../engine/droneWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<DroneWorkerResponse>) => {
        if (this.disposed) return;
        const msg = ev.data;
        if (msg.type === 'colliderReady') {
          if (this.world?.manifest.mapName === msg.mapName) {
            this.mainCollider = BspCollider.fromSerialized(msg.collider);
            this.colliderMapName = msg.mapName;
            this.rocketPovCache.clear();
            // Now that the BSP BVH is ready, plan drone path immediately if in Drone mode
            if (this.settings.sharedCameraMode === 'drone') {
              this.ensureDronePlanForActiveSlot();
            }
            this.emitHudNow();
          }
        } else if (msg.type === 'dronePlanReady') {
          const activeMap = this.world?.manifest.mapName;
          if (activeMap && msg.cacheKey.startsWith(`${activeMap}|`)) {
            this.dronePlans.set(msg.cacheKey, msg.plan);
            if (/\|v[34]\|/.test(msg.cacheKey)) {
              const versions = [...this.dronePlans.keys()].filter(key => /\|v[34]\|/.test(key));
              if (versions.length > 12) this.dronePlans.delete(versions[0]);
            }
          }
          if (this.dronePlanningKey === msg.cacheKey) {
            this.dronePlanningKey = null;
          }
          this.emitHudNow();
        } else if (msg.type === 'error') {
          console.warn('[DroneWorker]', msg.message);
          if (msg.requestId === undefined || msg.requestId === this.droneRequestId) this.droneFailure = msg.message;
          this.dronePlanningKey = null;
          this.emitHudNow();
        }
      };
      worker.onerror = (err) => {
        console.warn('[DroneWorker error]', err.message);
        this.droneFailure = err.message || 'Drone worker stopped.';
        this.dronePlanningKey = null;
      };
      this.droneWorker = worker;
    } catch (err) {
      console.warn('[DroneWorker init failed]', err);
      this.droneWorker = null;
    }
  }

  private getManualDroneSlot(): number {
    let idx = this.settings.chaseSlot;
    if (!this.slots[idx]?.track) {
      const found = this.slots.findIndex((s) => s.track !== null);
      idx = found >= 0 ? found : 0;
    }
    return idx;
  }

  private get leaderMode(): boolean {
    return this.settings.droneVersion === 'v4' && this.settings.droneV4.mode === 'leader';
  }

  private getEffectiveDroneSlot(): number {
    const manual = this.getManualDroneSlot();
    if (!this.leaderMode) return manual;
    const key = this.getDronePlanCacheKey(manual);
    const plan = key && (this.dronePlans.get(key) ?? this.previousV4Plan(key));
    if (!plan || !plan.focus) return manual;
    return plan.focus[raceFrameAt(plan, this.clock.relativeTick)];
  }

  private getRaceRoster() {
    const manual = this.getManualDroneSlot();
    const cached = this.raceRoster;
    if (cached && cached.anchor === manual && cached.slots.every(i => cached.offsets[i] === this.clock.offsets[i])) {
      return cached;
    }
    const anchor = this.slots[manual]?.track?.metadata;
    const result: number[] = [];
    if (anchor) this.slots.forEach(({ track }, i) => {
      const m = track?.metadata;
      if (m && m.mapName === anchor.mapName && m.zoneType === anchor.zoneType &&
        m.zoneIndex === anchor.zoneIndex && track.tickCount) result.push(i);
    });
    const key = JSON.stringify(result.map(i => [i, this.slots[i].track!.metadata.runId, this.clock.offsets[i] || 0]));
    return this.raceRoster = { anchor: manual, slots: result, offsets: this.clock.offsets.slice(), key };
  }

  private getDronePlanConfig(): DronePlanConfig {
    const slotIdx = this.getManualDroneSlot();
    const meta = this.slots[slotIdx]?.track?.metadata;
    const activeRun = meta?.runId;
    const rawSections = activeRun ? this.settings.droneSections[activeRun] : undefined;
    const rawPins = activeRun ? this.settings.dronePins[activeRun] : undefined;
    // In V4 First Place multi-runner race mode, race.input.ticks uses clock relativeTicks (0 = race start).
    // Shift demo-tick sections & pins into relative clock ticks so they apply cleanly in both V3 and V4!
    const isLeaderRace = this.leaderMode && this.getRaceRoster().slots.length > 1;
    const tickShift = isLeaderRace && meta ? meta.runStartTick + (this.clock.offsets[slotIdx] || 0) : 0;
    const sections =
      rawSections && rawSections.length
        ? tickShift !== 0
          ? rawSections.map((s) => ({ ...s, start: Math.round(s.start - tickShift), end: Math.round(s.end - tickShift) }))
          : rawSections
        : undefined;
    const pins =
      rawPins && rawPins.length
        ? tickShift !== 0
          ? rawPins.map((p) => ({ ...p, tick: Math.round(p.tick - tickShift) }))
          : rawPins
        : undefined;
    return {
      preset: this.settings.dronePreset,
      sections,
      pins,
      version: this.settings.droneVersion,
      motion: this.settings.droneV4.motion,
      v3Tuning: this.settings.droneVersion === 'v3' ? this.settings.droneV3Overrides[this.settings.dronePreset] : undefined,
      distanceScale: this.settings.droneDistanceScale,
      dynamicFov: this.settings.droneDynamicFov,
      baseFov: this.settings.fovDesired,
    };
  }

  private getDronePlanCacheKey(slotIndex: number): string | null {
    const track = this.slots[slotIndex]?.track;
    const mapName = this.world?.manifest.mapName;
    if (!track || !mapName) return null;
    const s = this.settings;
    let subject = track.metadata.runId;
    if (this.leaderMode) {
      const roster = this.getRaceRoster();
      if (roster.slots.length > 1) subject = roster.key;
    }
    const tuning = this.leaderMode ? JSON.stringify(s.droneV4) : s.droneVersion === 'v4' ? s.droneV4.motion : this.v3TuningKey;
    const activeRun = this.slots[this.getManualDroneSlot()]?.track?.metadata.runId ?? track.metadata.runId;
    const secKey = this.sectionKeys.get(activeRun) ?? '';
    const pinKey = this.pinKeys.get(activeRun) ?? '';
    return `${mapName}|${subject}|${s.droneVersion}|${s.dronePreset}|${s.droneDistanceScale.toFixed(2)}|${s.droneDynamicFov ? 1 : 0}|${Math.round(s.fovDesired)}${tuning}${secKey}${pinKey}`;
  }

  private previousV4Plan(key: string): DroneTrackData | undefined {
    // Keep flying while settings change only if the recordings and their offsets still match.
    const end = key.lastIndexOf('|v4|');
    if (end >= 0 && this.displayedV4Key.startsWith(key.slice(0, end + 4))) {
      return this.dronePlans.get(this.displayedV4Key);
    }
  }

  private getDisplayedDronePlan(slotIndex: number): DroneTrackData | undefined {
    const key = this.getDronePlanCacheKey(slotIndex);
    if (!key) return;
    const plan = this.dronePlans.get(key);
    if (plan) {
      if (this.settings.droneVersion === 'v3') this.displayedV3Key = key;
      if (this.settings.droneVersion === 'v4') this.displayedV4Key = key;
      return plan;
    }
    this.ensureDronePlanForActiveSlot();
    if (this.settings.droneVersion === 'v4') return this.previousV4Plan(key);
    // Keep flying the same recording's previous route while the worker applies an edit.
    const prefix = `${this.world?.manifest.mapName}|${this.slots[slotIndex].track?.metadata.runId}|v3|`;
    if (this.displayedV3Key.startsWith(prefix)) {
      return this.dronePlans.get(this.displayedV3Key);
    }
  }

  private getSolvedRocketPovCues(slotIndex: number): SolvedRocketPovCue[] {
    const slot = this.slots[slotIndex];
    if (!slot?.track || !slot.stats || slot.stats.syncCues.length === 0) return [];
    const mapTag = this.colliderMapName ?? 'nocollider';
    const frameExhaust = this.settings.rocketPovFraming === 'wide';
    const key = `${mapTag}|${slot.track.metadata.runId}|${frameExhaust}`;
    let solved = this.rocketPovCache.get(key);
    if (!solved) {
      solved = solveRocketPovCues(slot.stats.syncCues, slot.track, this.mainCollider, frameExhaust);
      this.rocketPovCache.set(key, solved);
    }
    return solved;
  }

  private getLoadedSlotCount(): number {
    let count = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].track) count++;
    }
    return count;
  }

  private resolveSlotModelConfig(slotIndex: number): {
    modelStyle: GhostModelStyle;
    chamsMode: GhostChamsMode;
    xray: boolean;
  } {
    const ov = this.settings.slotModelOverrides[slotIndex] ?? 'global';
    if (ov === 'global') {
      const globalXRay =
        this.settings.ghostChamsXRay || modeImpliesXRay(this.settings.ghostChamsMode);
      const keepRefStandard =
        this.settings.refStandardModel &&
        this.settings.ghostChamsMode !== 'standard' &&
        slotIndex === this.getEffectiveRefSlot() &&
        (this.settings.ghostChamsMode === 'normal' || this.getLoadedSlotCount() > 1);
      if (keepRefStandard) {
        return {
          modelStyle: 'tf2',
          chamsMode: 'standard',
          xray: globalXRay,
        };
      }
      return {
        modelStyle: this.settings.ghostModelStyle,
        chamsMode: this.settings.ghostChamsMode,
        xray: globalXRay,
      };
    }
    if (ov === 'silhouette') {
      return {
        modelStyle: 'silhouette',
        chamsMode: 'normal',
        xray: this.settings.ghostChamsXRay,
      };
    }
    return {
      modelStyle: 'tf2',
      chamsMode: ov,
      xray: this.settings.ghostChamsXRay || modeImpliesXRay(ov),
    };
  }

  private buildSlotChamsConfig(chamsMode: GhostChamsMode, xray: boolean): GhostChamsConfig {
    return {
      mode: chamsMode,
      tintStrength: this.settings.ghostTintStrength,
      rimGlow: this.settings.ghostRimGlow,
      scale: 1.0,
      xray,
      secondaryColor: this.settings.ghostChamsColor2,
      animSpeed: this.settings.ghostChamsAnimSpeed,
      patternScale: this.settings.ghostChamsPatternScale,
      xrayOpacity: this.settings.ghostChamsXRayOpacity,
      xrayColor: this.settings.ghostChamsXRayColor || null,
    };
  }

  private refreshAllSlotModelStyles(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.track) continue;
      const { modelStyle, chamsMode, xray } = this.resolveSlotModelConfig(i);
      slot.ghost.setModelStyle(modelStyle);
      slot.ghost.setChamsConfig(this.buildSlotChamsConfig(chamsMode, xray));
      slot.proj.setStandardStyle(chamsMode === 'standard');
    }
  }

  private ensureDronePlanForActiveSlot(): void {
    if (!this.droneWorker) return;
    const mapName = this.world?.manifest.mapName;
    if (!mapName || this.colliderMapName !== mapName) return;

    const slotIdx = this.getManualDroneSlot();
    const track = this.slots[slotIdx]?.track;
    const key = this.getDronePlanCacheKey(slotIdx);
    if (!track || !key) return;
    if (this.dronePlans.has(key) || this.dronePlanningKey === key) return;
    // Let the next render queue only the latest race after a burst of Sync Lab edits.
    if (this.leaderMode && this.dronePlanningKey) return;

    this.dronePlanningKey = key;
    this.droneFailure = null;
    this.droneRequestId++;
    const req: DroneWorkerRequest = {
      type: 'planDrone',
      requestId: this.droneRequestId,
      cacheKey: key,
      mapName,
      trackInput: extractDroneTrackInput(track),
      config: this.getDronePlanConfig(),
    };
    if (this.leaderMode) {
      const { slots } = this.getRaceRoster();
      if (slots.length > 1) {
        const entries: RaceEntry[] = slots.map(slot => {
          const runner = this.slots[slot].track!;
          return { slot, offset: this.clock.offsets[slot] || 0, metadata: runner.metadata,
            track: extractDroneTrackInput(runner) };
        });
        req.race = { entries, options: this.settings.droneV4 };
      }
    }
    this.droneWorker.postMessage(req);
    this.emitHudNow();
  }

  resetDroneNudge(): void {
    this.droneNudgeYawTarget = 0;
    this.droneNudgePitchTarget = 0;
    this.droneNudgeDistTarget = 1.0;
    this.emitHudNow();
  }

  private attachInputListeners(): void {
    window.addEventListener('pointerdown', this.onUserGesture, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.canvas.addEventListener('mousedown', this.onCanvasMouseDown);
    this.canvas.addEventListener('wheel', this.onCanvasWheel, { passive: false });
    this.canvas.addEventListener('click', this.onCanvasClick);
    this.canvas.addEventListener('webglcontextlost', this.onWebGLContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onWebGLContextRestored);
  }

  private detachInputListeners(): void {
    window.removeEventListener('pointerdown', this.onUserGesture);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.canvas.removeEventListener('mousedown', this.onCanvasMouseDown);
    this.canvas.removeEventListener('wheel', this.onCanvasWheel);
    this.canvas.removeEventListener('click', this.onCanvasClick);
    this.canvas.removeEventListener('webglcontextlost', this.onWebGLContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onWebGLContextRestored);
  }

  private onWebGLContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.postProcess?.disposeSceneTargets();
    this.postProcess?.disposeMotionBlurTargets();
    this.keysDown.clear();
    this.draggingChase = false;
    if (this.pointerLocked) {
      document.exitPointerLock?.();
    }
    this.contextLostListener?.(true);
  };

  private onWebGLContextRestored = () => {
    this.contextLost = false;
    this.lastFrameTime = performance.now();
    this.resize();
    this.emitHudNow();
    this.contextLostListener?.(false);
  };

  private onUserGesture = () => {
    this.sound.unlock();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.sound.unlock();
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    this.keysDown.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    this.emitHudNow();
  };

  private onCanvasMouseDown = (e: MouseEvent) => {
    this.mouseDownX = e.clientX;
    this.mouseDownY = e.clientY;
    if (this.settings.viewMode !== 'shared-world') return;
    if (
      e.button === 0 &&
      (this.settings.sharedCameraMode === 'chase' || this.settings.sharedCameraMode === 'drone')
    ) {
      this.draggingChase = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else if (e.button === 2 && this.settings.sharedCameraMode === 'freecam') {
      this.canvas.requestPointerLock?.();
    }
  };

  private onMouseUp = () => {
    this.draggingChase = false;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.syncLabActive && !this.pointerLocked && !this.draggingChase) {
      const rect = this.canvas.getBoundingClientRect();
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (inside) {
        const hitSlot = this.pickRunnerAtClientPos(e.clientX, e.clientY);
        this.canvas.style.cursor = hitSlot !== null ? 'pointer' : '';
      } else if (this.canvas.style.cursor === 'pointer') {
        this.canvas.style.cursor = '';
      }
    }

    if (this.settings.viewMode !== 'shared-world') return;

    if (this.pointerLocked && this.settings.sharedCameraMode === 'freecam') {
      const sens = 0.0022;
      this.freeYaw -= e.movementX * sens;
      this.freePitch = Math.max(-1.52, Math.min(1.52, this.freePitch - e.movementY * sens));
    } else if (this.draggingChase && this.settings.sharedCameraMode === 'chase') {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.chaseYawOffset -= dx * 0.006;
      this.chasePitchOffset = Math.max(-0.6, Math.min(1.3, this.chasePitchOffset + dy * 0.006));
    } else if (this.draggingChase && this.settings.sharedCameraMode === 'drone') {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.droneNudgeYawTarget = Math.max(-2.6, Math.min(2.6, this.droneNudgeYawTarget - dx * 0.0055));
      this.droneNudgePitchTarget = Math.max(-0.65, Math.min(0.75, this.droneNudgePitchTarget + dy * 0.005));
    }
  };

  private onCanvasWheel = (e: WheelEvent) => {
    if (this.settings.viewMode !== 'shared-world') return;
    e.preventDefault();
    if (this.settings.sharedCameraMode === 'freecam') {
      const factor = e.deltaY < 0 ? 1.18 : 0.85;
      this.freeSpeed = Math.round(Math.max(120, Math.min(4000, this.freeSpeed * factor)));
      this.emitHudNow();
    } else if (this.settings.sharedCameraMode === 'drone') {
      const factor = e.deltaY > 0 ? 1.08 : 0.92;
      this.droneNudgeDistTarget = Math.max(0.5, Math.min(2.0, this.droneNudgeDistTarget * factor));
      this.emitHudNow();
    } else {
      this.chaseDistance = Math.max(60, Math.min(800, this.chaseDistance + e.deltaY * 0.35));
    }
  };

  private onCanvasClick = (e: MouseEvent) => {
    // Ignore drag-release clicks (e.g. after orbiting chase/drone camera)
    const dragDist = Math.hypot(e.clientX - this.mouseDownX, e.clientY - this.mouseDownY);

    // Sync Lab click-to-select player works across Shared Race, POV + Ghost, and Dual POV!
    if (this.syncLabActive && !this.pointerLocked && dragDist < 6) {
      const hitSlot = this.pickRunnerAtClientPos(e.clientX, e.clientY);
      if (hitSlot !== null) {
        this.syncSlotSelectListener?.(hitSlot);
        return;
      }
    }

    if (this.settings.viewMode !== 'shared-world') return;

    // If trails are visible and not pointer-locked, try click-to-seek on a 3D trajectory ribbon first!
    if (!this.pointerLocked && dragDist < 6 && this.settings.trailMode !== 'none') {
      const rect = this.canvas.getBoundingClientRect();
      _ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      _raycaster.setFromCamera(_ndc, this.worldCamera);

      let bestTick: number | null = null;
      let bestDistSq = Infinity;
      for (const slot of this.slots) {
        if (!slot.ribbon || !slot.ribbon.group.visible) continue;
        const hit = slot.ribbon.pickClosestTick(_raycaster.ray, 55);
        if (hit && hit.distSq < bestDistSq) {
          bestDistSq = hit.distSq;
          bestTick = hit.relativeTick;
        }
      }
      if (bestTick !== null) {
        this.clock.seekRelativeTick(bestTick);
        this.emitHudNow();
        return;
      }
    }

    // Otherwise in freecam mode, clicking canvas locks pointer for WASD flight
    if (this.settings.sharedCameraMode === 'freecam' && !this.pointerLocked) {
      this.canvas.requestPointerLock?.();
    }
  };

  /** Teleports free-cam right behind a loaded player slot facing directly at them. */
  teleportFreeCamToSlot(slotIndex: number): void {
    const slot = this.slots[slotIndex];
    if (!slot || !slot.sample.valid) return;
    const s = slot.sample;
    sourceToThree(s.originX, s.originY, s.originZ + s.viewOffsetZ, _eyeThree);
    const yawRad = (s.eyeYaw * Math.PI) / 180;
    // Place camera 165 units behind player and slightly above
    this.freePos.set(
      _eyeThree.x - Math.cos(yawRad) * 165,
      _eyeThree.y + 68,
      _eyeThree.z + Math.sin(yawRad) * 165,
    );
    // Compute exact yaw/pitch aiming directly at the runner
    const dx = _eyeThree.x - this.freePos.x;
    const dy = _eyeThree.y - this.freePos.y;
    const dz = _eyeThree.z - this.freePos.z;
    const horiz = Math.hypot(dx, dz);
    this.freeYaw = Math.atan2(-dx, -dz);
    this.freePitch = Math.max(-1.45, Math.min(1.45, Math.atan2(dy, Math.max(1, horiz))));
    this.freeCamInitialized = true;
  }

  getSlotCssColor(slotIndex: number): string {
    const custom = this.settings.slotColors[slotIndex];
    if (custom && /^#[0-9a-fA-F]{6}$/.test(custom)) return custom;
    return SLOT_CSS_HEX[slotIndex % SLOT_CSS_HEX.length];
  }

  private getSlotNumColor(slotIndex: number): number {
    return cssHexToNumber(
      this.getSlotCssColor(slotIndex),
      SLOT_COLORS[slotIndex % SLOT_COLORS.length],
    );
  }

  getEffectiveRefSlot(): number {
    const idx = this.settings.refSlot;
    if (idx >= 0 && idx < this.slots.length && this.slots[idx]?.track) return idx;
    const first = this.slots.findIndex((s) => s.track !== null);
    return first >= 0 ? first : 0;
  }

  /**
   * Switches which loaded runner acts as the Reference (`REF`) run for all time deltas,
   * checkpoint splits, Gain/Loss charts, and live nametag comparisons.
   */
  setReferenceSlot(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex >= MAX_RUN_SLOTS) return;
    if (!this.slots[slotIndex]?.track) return;
    if (this.settings.refSlot === slotIndex) return;

    // Re-base offsets so the new REF has offset 0 while every runner stays at their exact moment
    const shift = this.clock.offsets[slotIndex] || 0;
    if (shift !== 0) {
      for (let i = 0; i < this.clock.offsets.length; i++) {
        this.clock.offsets[i] = (this.clock.offsets[i] || 0) - shift;
      }
      this.clock.seekRelativeTick(this.clock.relativeTick + shift);
      for (const s of this.slots) s.prevDemoTick = null;
    }

    this.settings.refSlot = slotIndex;
    this.rebuildComparisonsAndClock();
  }

  // --- Cinematic Freecam Keyframe Path & Director API ---

  private resolveLookAtTarget = (
    slotIndex: number,
    heightOffset: number,
    outTarget: THREE.Vector3,
  ): boolean => {
    const slot = this.slots[slotIndex];
    if (!slot?.sample.valid) return false;
    sourceToThree(
      slot.sample.originX,
      slot.sample.originY,
      slot.sample.originZ + heightOffset,
      outTarget,
    );
    return true;
  };

  private getCameraPathEvalOptions(): EvaluateCameraPathOptions {
    return {
      resolveLookAt: this.resolveLookAtTarget,
      defaultLookAtSlot: this.cameraPathLookAtSlot,
      defaultLookAtHeight: this.cameraPathLookAtHeight,
    };
  }

  private persistCinematics(): void {
    const mapName = this.world?.manifest.mapName;
    if (!mapName) return;
    saveCameraPath(mapName, this.getCameraPathData());
    saveSpeedRamp(mapName, this.speedRamp);
  }

  private loadCinematicsForMap(mapName: string): void {
    const savedPath = loadCameraPath(mapName);
    if (savedPath) {
      this.cameraKeyframes = savedPath.keyframes;
      this.cameraPathLookAtSlot = savedPath.defaultLookAtSlot;
      this.cameraPathLookAtHeight = savedPath.defaultLookAtHeight;
      this.cameraPathShowGizmos = savedPath.showGizmos;
    } else {
      this.cameraKeyframes = [];
      this.cameraPathLookAtSlot = null;
      this.cameraPathLookAtHeight = 44;
      this.cameraPathShowGizmos = true;
    }
    this.cameraPathSelectedId = null;
    this.cameraPathActive = false;
    this.cameraPathVisual.invalidate();

    const savedRamp = loadSpeedRamp(mapName);
    this.speedRamp = savedRamp ?? createDefaultSpeedRamp();
    this.clock.speedRamp = this.speedRamp;
  }

  getCameraPathData(): CameraPathData {
    return {
      keyframes: this.cameraKeyframes,
      defaultLookAtSlot: this.cameraPathLookAtSlot,
      defaultLookAtHeight: this.cameraPathLookAtHeight,
      showGizmos: this.cameraPathShowGizmos,
    };
  }

  applyCameraPathData(data: CameraPathData): void {
    this.cameraKeyframes = [...data.keyframes].sort((a, b) => a.relTick - b.relTick);
    this.cameraPathLookAtSlot = data.defaultLookAtSlot;
    this.cameraPathLookAtHeight = data.defaultLookAtHeight;
    this.cameraPathShowGizmos = data.showGizmos;
    if (this.cameraKeyframes.length < 2) {
      this.cameraPathActive = false;
    }
    this.cameraPathSelectedId = this.cameraKeyframes[0]?.id ?? null;
    this.cameraPathVisual.invalidate();
    this.persistCinematics();
    this.emitHudNow();
  }

  selectCameraKeyframe(id: string | null): void {
    this.cameraPathSelectedId = id;
    this.emitHudNow();
  }

  setCameraPathLookAt(slot: number | null, height?: number): void {
    this.cameraPathLookAtSlot = slot;
    if (height !== undefined && Number.isFinite(height)) {
      this.cameraPathLookAtHeight = Math.max(-64, Math.min(256, height));
    }
    this.cameraPathVisual.invalidate();
    this.persistCinematics();
    this.emitHudNow();
  }

  setCameraPathShowGizmos(show: boolean): void {
    this.cameraPathShowGizmos = show;
    this.persistCinematics();
    this.emitHudNow();
  }

  addCameraKeyframe(): CameraKeyframe {
    const relTick = Math.round(this.clock.relativeTick);
    const pose = this.getFreeCamPose();
    const kf: CameraKeyframe = {
      id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      relTick,
      pos: pose.pos,
      yaw: pose.yaw,
      pitch: pose.pitch,
      roll: 0,
      fov: this.settings.fovDesired,
      easing: 'smooth',
    };
    // Replace existing keyframe within 3 ticks so tweaking is effortless (new array ref for React)
    const next = [...this.cameraKeyframes];
    const existingIdx = next.findIndex((k) => Math.abs(k.relTick - relTick) <= 3);
    if (existingIdx >= 0) {
      kf.roll = next[existingIdx].roll ?? 0;
      kf.easing = next[existingIdx].easing ?? 'smooth';
      kf.lookAtSlot = next[existingIdx].lookAtSlot;
      kf.lookAtHeight = next[existingIdx].lookAtHeight;
      next[existingIdx] = kf;
    } else {
      next.push(kf);
    }
    next.sort((a, b) => a.relTick - b.relTick);
    this.cameraKeyframes = next;
    this.cameraPathSelectedId = kf.id;
    this.cameraPathVisual.invalidate();
    this.persistCinematics();
    this.emitHudNow();
    return kf;
  }

  updateCameraKeyframe(id: string, patch: Partial<CameraKeyframe>): void {
    const idx = this.cameraKeyframes.findIndex((k) => k.id === id);
    if (idx < 0) return;
    const prev = this.cameraKeyframes[idx];
    const updated: CameraKeyframe = { ...prev, ...patch, id: prev.id };
    const next = [...this.cameraKeyframes];
    next[idx] = updated;
    if (patch.relTick !== undefined) {
      next.sort((a, b) => a.relTick - b.relTick);
    }
    this.cameraKeyframes = next;
    this.cameraPathVisual.invalidate();
    this.persistCinematics();
    this.emitHudNow();
  }

  removeCameraKeyframe(id: string): void {
    this.cameraKeyframes = this.cameraKeyframes.filter((k) => k.id !== id);
    if (this.cameraPathSelectedId === id) {
      this.cameraPathSelectedId = this.cameraKeyframes[0]?.id ?? null;
    }
    if (this.cameraKeyframes.length < 2) {
      this.cameraPathActive = false;
    }
    this.cameraPathVisual.invalidate();
    this.persistCinematics();
    this.emitHudNow();
  }

  clearCameraKeyframes(): void {
    this.cameraKeyframes = [];
    this.cameraPathSelectedId = null;
    this.cameraPathActive = false;
    this.cameraPathVisual.invalidate();
    this.persistCinematics();
    this.emitHudNow();
  }

  jumpToCameraKeyframe(id: string): void {
    const kf = this.cameraKeyframes.find((k) => k.id === id);
    if (!kf) return;
    this.cameraPathActive = false;
    this.cameraPathSelectedId = kf.id;
    this.setFreeCamPose({ pos: kf.pos, yaw: kf.yaw, pitch: kf.pitch });
    this.clock.seekRelativeTick(kf.relTick);
    this.emitHudNow();
  }

  setCameraPathActive(active: boolean): void {
    if (active && this.cameraKeyframes.length < 2) {
      this.cameraPathActive = false;
      this.emitHudNow();
      return;
    }
    if (!active && this.cameraPathActive && this.cameraKeyframes.length >= 2) {
      // Hand current interpolated spline pose smoothly back to manual Free-Cam
      evaluateCameraPath(
        this.cameraKeyframes,
        this.clock.relativeTick,
        _pathPos,
        _pathQuat,
        this.settings.fovDesired,
        this.getCameraPathEvalOptions(),
      );
      this.freePos.copy(_pathPos);
      _pathEuler.setFromQuaternion(_pathQuat, 'YXZ');
      this.freeYaw = _pathEuler.y;
      this.freePitch = Math.max(-1.52, Math.min(1.52, _pathEuler.x));
      this.freeCamInitialized = true;
    }
    this.cameraPathActive = active;
    if (active && this.pointerLocked) {
      document.exitPointerLock?.();
    }
    this.emitHudNow();
  }

  getSpeedRamp(): SpeedRampConfig {
    return this.speedRamp;
  }

  setSpeedRamp(config: SpeedRampConfig): void {
    const sorted = [...config.keyframes].sort((a, b) => a.relTick - b.relTick);
    this.speedRamp = { enabled: config.enabled, keyframes: sorted };
    this.clock.speedRamp = this.speedRamp;
    this.persistCinematics();
    this.emitHudNow();
  }

  bakeActiveDroneToKeyframes(opts: {
    startRelTick: number;
    endRelTick: number;
    density: DroneBakeDensity;
    lookAtSlot?: number | null;
    activateAfterBake?: boolean;
  }): DroneBakeResult | null {
    const slotIdx = this.getEffectiveDroneSlot();
    const plan = this.getDisplayedDronePlan(slotIdx);
    const track = this.slots[slotIdx]?.track;
    if (!plan || plan.tickCount === 0) return null;

    const runStartTick = plan.focus ? 0 : (track?.metadata.runStartTick ?? 0);
    const slotOffset = plan.focus ? 0 : (this.clock.offsets[slotIdx] || 0);
    const result = bakeDroneToKeyframes(plan, {
      startRelTick: opts.startRelTick,
      endRelTick: opts.endRelTick,
      runStartTick,
      slotOffset,
      density: opts.density,
      lookAtSlot: opts.lookAtSlot,
    });
    if (result.keyframes.length === 0) return result;

    this.cameraKeyframes = result.keyframes;
    this.cameraPathSelectedId = result.keyframes[0].id;
    this.cameraPathVisual.invalidate();
    if (opts.activateAfterBake && result.keyframes.length >= 2) {
      this.settings.viewMode = 'shared-world';
      this.settings.sharedCameraMode = 'freecam';
      this.cameraPathActive = true;
    }
    this.persistCinematics();
    this.emitHudNow();
    return result;
  }

  getFreeCamPose(): { pos: [number, number, number]; yaw: number; pitch: number } {
    return {
      pos: [this.freePos.x, this.freePos.y, this.freePos.z],
      yaw: this.freeYaw,
      pitch: this.freePitch,
    };
  }

  setFreeCamPose(pose: { pos: [number, number, number]; yaw: number; pitch: number }): void {
    this.freePos.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    this.freeYaw = pose.yaw;
    this.freePitch = Math.max(-1.52, Math.min(1.52, pose.pitch));
    this.freeCamInitialized = true;
    this.emitHudNow();
  }

  /** Returns the current Shared-World camera position in Three.js world coordinates (works in Free, Drone, or Chase). */
  getWorldCameraPosition(): [number, number, number] {
    const src = this.settings.sharedCameraMode === 'freecam' && this.freeCamInitialized
      ? this.freePos
      : this.worldCamera.position;
    return [
      Math.round(src.x * 10) / 10,
      Math.round(src.y * 10) / 10,
      Math.round(src.z * 10) / 10,
    ];
  }

  /** Copies a camera's exact world position & orientation (via quaternion -> YXZ Euler) into Free Cam so switching never teleports or snaps orientation. */
  syncFreeCamToCurrentCamera(sourceCam: THREE.Camera = this.worldCamera): void {
    this.freePos.copy(sourceCam.position);
    _pathEuler.setFromQuaternion(sourceCam.quaternion, 'YXZ');
    this.freeYaw = _pathEuler.y;
    this.freePitch = Math.max(-1.52, Math.min(1.52, _pathEuler.x));
    this.freeCamInitialized = true;
  }

  /** Seeks just before a Drone Pin, switches to Drone mode, and plays so you immediately watch the guided shot. */
  previewDronePin(pin: DronePin, runStartTick: number, slotIndex: number, leadInSec = 2.5): void {
    const slotOffset = this.clock.offsets[slotIndex] || 0;
    const leadTicks = Math.round(Math.max(0.5, leadInSec) * this.clock.tickRate);
    const targetRelTick = Math.max(
      this.clock.minRelativeTick,
      pin.tick - runStartTick - slotOffset - leadTicks,
    );
    if (this.pointerLocked) {
      document.exitPointerLock?.();
    }
    this.settings.viewMode = 'shared-world';
    this.settings.sharedCameraMode = 'drone';
    this.cameraPathActive = false;
    this.ensureDronePlanForActiveSlot();
    this.clock.seekRelativeTick(targetRelTick);
    this.clock.playing = true;
    this.emitHudNow();
  }

  /** Seeks to a Drone Pin's tick and moves Free Cam to the pin aimed at the active runner. */
  jumpToDronePin(pin: DronePin, runStartTick: number, slotIndex: number): void {
    const slotOffset = this.clock.offsets[slotIndex] || 0;
    const targetRelTick = pin.tick - runStartTick - slotOffset;
    this.clock.seekRelativeTick(targetRelTick);
    this.clock.playing = false;
    let yaw = this.freeYaw;
    let pitch = this.freePitch;
    const track = this.slots[slotIndex]?.track;
    if (track) {
      const sample = createEmptySample();
      track.sampleAtDemoTick(pin.tick, sample);
      const tx = sample.originX;
      const ty = sample.originZ + (sample.flags & 2 ? 32 : 44);
      const tz = -sample.originY;
      const dx = tx - pin.x;
      const dy = ty - pin.y;
      const dz = tz - pin.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 1) {
        yaw = Math.atan2(-dx, -dz);
        pitch = Math.max(-1.52, Math.min(1.52, Math.atan2(dy, horiz)));
      }
    }
    this.freePos.set(pin.x, pin.y, pin.z);
    this.freeYaw = yaw;
    this.freePitch = pitch;
    this.freeCamInitialized = true;
    this.settings.viewMode = 'shared-world';
    this.settings.sharedCameraMode = 'freecam';
    this.emitHudNow();
  }

  getRecordingAudioTrack(): MediaStreamTrack | null {
    return this.sound.getRecordingAudioTrack();
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  getSoundEngine(): SoundEngine {
    return this.sound;
  }

  /** Prime lazy scene resources at the actual in-point before either recorder starts. */
  async prepareCapture(tick: number, audio: boolean, report: (message: string) => void, signal?: AbortSignal) {
    const world = this.world;
    if (!world || !this.slots.some(s => s.track)) throw new Error('Load a map and a replay before recording.');
    const drone = this.settings.viewMode === 'shared-world' && this.settings.sharedCameraMode === 'drone';
    const before = this.clock.relativeTick, playing = this.clock.playing;
    this.clock.playing = false;
    try {
      this.clock.seekRelativeTick(tick);
      if (this.settings.showProjectiles && this.settings.useTf2Projectiles) {
        for (const slot of this.slots) if (slot.track) slot.proj.prepareModels(slot.track.projectiles);
      }
      if (audio) this.sound.unlock();
      await waitForCapture({
        signal, report, audio: audio ? this.sound.ensurePreloaded() : undefined,
        camera: () => {
          if (this.disposed || this.contextLost || world !== this.world) throw new Error('Scene changed during preparation. Retry the recording.');
          if (!drone) return null;
          const key = this.getDronePlanCacheKey(this.getManualDroneSlot());
          if (key && this.dronePlans.get(key)?.tickCount) return null;
          if (!this.droneWorker || this.droneFailure) {
            throw new Error('Drone planning failed. Try another camera or reload the map. ' + (this.droneFailure ?? ''));
          }
          this.ensureDronePlanForActiveSlot();
          return this.colliderMapName === world.manifest.mapName ? 'Planning drone flight…' : 'Preparing map collision data…';
        },
        warmFrame: () => this.renderFrame(0),
      });
    } finally {
      this.clock.seekRelativeTick(before);
      this.clock.playing = playing;
      this.lastFrameTime = performance.now();
      this.emitHudNow();
    }
  }

  /**
   * Returns the maximum safe WebGL renderbuffer dimension supported by this GPU.
   */
  getMaxRenderDimension(): number {
    const gl = this.renderer.getContext();
    const maxRb = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 4096;
    const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    return Math.min(maxRb, maxTex, 8192);
  }

  /**
   * Locks or unlocks the live canvas backing resolution (used by High-Res Quick Live Record).
   */
  setLiveResolutionOverride(width: number | null, height: number | null): void {
    if (width && height) {
      const maxDim = this.getMaxRenderDimension();
      const safeW = Math.max(2, Math.min(maxDim, Math.round(width) & ~1));
      const safeH = Math.max(2, Math.min(maxDim, Math.round(height) & ~1));
      this.resolutionLockOverride = { width: safeW, height: safeH, pixelRatio: 1 };
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(safeW, safeH, false);
    } else {
      this.resolutionLockOverride = null;
      this.renderer.setPixelRatio(previewRatio(window.devicePixelRatio, this.settings.previewScale));
      this.resize();
    }
  }

  /**
   * Enters deterministic frame-by-frame offline render mode (pausing the live RAF loop,
   * locking exact WebGL resolution & supersampling scale, and preparing offline audio capture).
   */
  beginOfflineRender(
    width: number,
    height: number,
    renderScale = 1,
    captureAudio = true,
  ): { renderWidth: number; renderHeight: number } {
    this.offlineExportActive = true;
    const maxDim = this.getMaxRenderDimension();
    const effScale = Math.max(1, Math.min(2, renderScale));
    const clampedScale = Math.min(effScale, maxDim / Math.max(width, height, 1));
    const safeW = Math.max(2, Math.round(width) & ~1);
    const safeH = Math.max(2, Math.round(height) & ~1);

    this.resolutionLockOverride = { width: safeW, height: safeH, pixelRatio: clampedScale };
    this.renderer.setPixelRatio(clampedScale);
    this.renderer.setSize(safeW, safeH, false);

    this.audioSeekRevision = this.clock.seekRevision;
    for (const [i, s] of this.slots.entries()) {
      const tick = this.clock.getDemoTickForSlot(i);
      s.prevDemoTick = tick === null ? null : tick - 0.00001;
    }

    this.offlineSavedMuted = this.sound.muted;
    if (captureAudio) {
      this.sound.muted = false;
      this.sound.beginOfflineCapture();
    } else {
      this.sound.stopAll();
      this.sound.muted = true;
    }

    return {
      renderWidth: this.canvas.width,
      renderHeight: this.canvas.height,
    };
  }

  /**
   * Advances simulation + clock by exact `dt` seconds and synchronously renders 1 frame
   * into the WebGL drawing buffer for WebCodecs capture.
   */
  stepOfflineFrame(dt: number, elapsedSec: number, audioTimeSec: number | null): void {
    if (this.contextLost || this.disposed) throw new Error('Rendering stopped because the graphics context was lost.');
    this.elapsedSeconds = elapsedSec;
    if (dt > 0) {
      this.clock.advance(dt);
    }
    if (audioTimeSec !== null) {
      this.sound.setOfflineCaptureTime(audioTimeSec);
    }
    this.renderFrame(dt);
    // Ensure GPU finishes rasterizing before WebCodecs snapshots the canvas
    this.renderer.getContext().flush();
  }

  /**
   * Render Engine 2.0: HLAE-style multi-subframe shutter-angle motion blur accumulator for offline renders.
   * Advances the clock by exact `dt` per frame and fires audio exactly once across the real frame interval
   * while accumulating `samples` evenly spaced visual subframes across the shutter window.
   */
  stepOfflineFrameWithMotionBlur(
    dt: number,
    elapsedSec: number,
    audioTimeSec: number | null,
    samples: number,
    shutterAngleDeg: number,
  ): void {
    if (this.contextLost || this.disposed) {
      throw new Error('Rendering stopped because the graphics context was lost.');
    }
    const clampedSamples = Math.max(1, Math.min(32, Math.round(samples)));
    if (clampedSamples <= 1 || dt <= 0) {
      this.stepOfflineFrame(dt, elapsedSec, audioTimeSec);
      return;
    }

    const pp = this.ensurePostProcess();
    const bufW = this.canvas.width;
    const bufH = this.canvas.height;
    const shutterFrac = Math.max(0.05, Math.min(1.0, shutterAngleDeg / 360));
    const shutterDt = dt * shutterFrac;
    const startTick = this.clock.relativeTick;
    const startSpeed = this.clock.getEffectiveSpeed();
    const startReverse = this.clock.reverse;
    const tickRate = this.clock.tickRate;
    const sign = startReverse ? -1 : 1;
    const shutterTickSpan = shutterDt * tickRate * startSpeed * sign;
    const minTick = this.clock.minRelativeTick;
    const maxTick = this.clock.maxRelativeTick;

    // Save prevDemoTick so audio sees the exact single-frame interval [startTick, startTick + dt*tickRate*speed]
    const savedPrevTicks = this.slots.map((s) => s.prevDemoTick);

    pp.beginMotionBlurFrame(this.renderer, bufW, bufH);
    this.suppressAudioForSubframe = true;
    try {
      for (let k = 0; k < clampedSamples; k++) {
        const frac = (k + 0.5) / clampedSamples;
        const subTick = Math.max(minTick, Math.min(maxTick, startTick + shutterTickSpan * frac));
        this.clock.relativeTick = subTick;
        this.elapsedSeconds = elapsedSec + shutterDt * frac;
        this.renderFrame(shutterDt / clampedSamples);
        pp.accumulateMotionBlurSubframe(this.renderer, k, clampedSamples);
      }
    } finally {
      this.suppressAudioForSubframe = false;
    }

    this.renderer.getSize(_sizeVec);
    pp.presentMotionBlurFrame(this.renderer, Math.floor(_sizeVec.x), Math.floor(_sizeVec.y));

    // Commit exact frame clock advance and trigger audio once for the full frame interval
    this.clock.relativeTick = startTick;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].prevDemoTick = savedPrevTicks[i];
    }
    this.elapsedSeconds = elapsedSec;
    this.clock.advance(dt);
    if (audioTimeSec !== null) {
      this.sound.setOfflineCaptureTime(audioTimeSec);
    }
    this.triggerSoundsForFrame();
    this.renderer.getContext().flush();
  }

  /** Gets effective Render Engine 2.0 post-processing config (with any active shot override). */
  getPostProcessConfig(): PostProcessConfig {
    const base: PostProcessConfig = {
      bloomEnabled: this.settings.bloomEnabled,
      bloomIntensity: this.settings.bloomIntensity,
      bloomThreshold: this.settings.bloomThreshold,
      dofEnabled: this.settings.dofEnabled,
      dofFocusDistance: this.settings.dofFocusDistance,
      dofAperture: this.settings.dofAperture,
      dofAutoFocus: this.settings.dofAutoFocus,
    };
    return this.postProcessOverride ? { ...base, ...this.postProcessOverride } : base;
  }

  /** Temporarily overrides post-FX during Movie Sequencer shot preview/export without saving. */
  setPostProcessOverride(override: Partial<PostProcessConfig> | null): void {
    this.postProcessOverride = override;
  }

  private ensurePostProcess(): PostProcessPipeline {
    if (!this.postProcess) {
      this.postProcess = new PostProcessPipeline();
    }
    return this.postProcess;
  }

  private computeAutoFocusDistance(cam: THREE.PerspectiveCamera, targetSlotIdx: number): number | undefined {
    const cfg = this.getPostProcessConfig();
    if (!cfg.dofEnabled || !cfg.dofAutoFocus) return undefined;
    if (targetSlotIdx >= 0) {
      const slot = this.slots[targetSlotIdx];
      if (slot?.sample.valid) {
        const s = slot.sample;
        sourceToThree(s.originX, s.originY, s.originZ + ((s.flags & 2) !== 0 ? 32 : 44), _chaseTarget);
        return Math.max(40, cam.position.distanceTo(_chaseTarget));
      }
    }
    return undefined;
  }

  private renderSceneWithPostProcess(
    cam: THREE.PerspectiveCamera,
    rect: { x: number; y: number; w: number; h: number },
    focusSlotIdx = -1,
  ): void {
    const cfg = this.getPostProcessConfig();
    if (!isPostProcessActive(cfg)) {
      this.renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
      this.renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
      this.renderer.render(this.scene, cam);
      return;
    }
    const focusDist = this.computeAutoFocusDistance(cam, focusSlotIdx);
    this.ensurePostProcess().renderPass(this.renderer, this.scene, cam, rect, cfg, focusDist);
  }

  /**
   * Restores the live viewport, pixel ratio, audio mute state, and RAF playback loop.
   */
  endOfflineRender(): void {
    this.postProcess?.disposeMotionBlurTargets();
    this.offlineExportActive = false;
    this.resolutionLockOverride = null;
    if (this.offlineSavedMuted !== null) {
      this.sound.muted = this.offlineSavedMuted;
      this.offlineSavedMuted = null;
    }
    this.renderer.setPixelRatio(previewRatio(window.devicePixelRatio, this.settings.previewScale));
    this.resize();
    this.lastFrameTime = performance.now();
    this.emitHudNow();
  }

  setHudListener(cb: ((snap: HudFrameSnapshot) => void) | null): void {
    this.hudListener = cb;
    this.emitHudNow();
  }

  /**
   * Registers a per-frame (60/144/240 FPS) callback invoked on every WebGL render frame
   * so floating 3D nametags update via direct GPU `translate3d` with zero React re-renders.
   */
  setBadgeFrameListener(cb: ((badges: ProjectedGhostBadge[]) => void) | null): void {
    this.badgeFrameListener = cb;
    if (cb) cb(this.settings.showNametags ? this.latestBadges : []);
  }

  setContextLostListener(cb: ((lost: boolean) => void) | null): void {
    this.contextLostListener = cb;
    if (cb) cb(this.contextLost);
  }

  private applyWorldVisualSettings(): void {
    this.scene.background =
      this.settings.showSkybox && this.world?.skybox ? this.world.skybox : this.darkBg;
    applyLightingConfigToUniforms(this.sharedLighting, this.settings);
    if (this.world) {
      this.world.setFullbright(this.settings.fullbright);
      this.world.setOverlayVisibility({
        showTriggers: this.settings.showTriggers,
        showPlayerclips: this.settings.showPlayerclips,
        showCheckpoints: this.settings.showCheckpoints,
      });
    }
    this.sound.muted = this.settings.soundMuted;
    this.sound.volume = this.settings.soundVolume;
    this.sound.mix = this.settings.audioMix;
    this.sound.useTf2Sounds = this.settings.useTf2Sounds;
    this.vmA.appearance = this.vmB.appearance = this.settings;
    this.vmA.setUseTf2Models(this.settings.useTf2Viewmodels);
    this.vmB.setUseTf2Models(this.settings.useTf2Viewmodels);
    this.vmA.setViewmodelFov(this.settings.viewmodelFov);
    this.vmB.setViewmodelFov(this.settings.viewmodelFov);
    this.vmA.setViewmodelMinmode(this.settings.viewmodelMinmode);
    this.vmB.setViewmodelMinmode(this.settings.viewmodelMinmode);
    const wepProjChams: WeaponAndProjectileChamsConfig = {
      weaponChamsEnabled: this.settings.weaponChamsEnabled,
      weaponChamsStyle: this.settings.weaponChamsStyle,
      weaponChamsColor: this.settings.weaponChamsColor,
      weaponChamsColor2: this.settings.weaponChamsColor2,
      weaponChamsAnimSpeed: this.settings.weaponChamsAnimSpeed,
      weaponChamsPatternScale: this.settings.weaponChamsPatternScale,
      weaponChamsTintStrength: this.settings.weaponChamsTintStrength,
      weaponChamsRimGlow: this.settings.weaponChamsRimGlow,
      weaponChamsOpacity: this.settings.weaponChamsOpacity,
      weaponChamsApplyPov: this.settings.weaponChamsApplyPov,
      weaponChamsApplyThirdPerson: this.settings.weaponChamsApplyThirdPerson,
      rocketChamsEnabled: this.settings.rocketChamsEnabled,
      rocketChamsStyle: this.settings.rocketChamsStyle,
      rocketChamsColor: this.settings.rocketChamsColor,
      rocketChamsColor2: this.settings.rocketChamsColor2,
      rocketChamsAnimSpeed: this.settings.rocketChamsAnimSpeed,
      rocketChamsPatternScale: this.settings.rocketChamsPatternScale,
      rocketChamsTintStrength: this.settings.rocketChamsTintStrength,
      rocketChamsRimGlow: this.settings.rocketChamsRimGlow,
      rocketChamsOpacity: this.settings.rocketChamsOpacity,
    };
    this.vmA.setChamsConfig(wepProjChams);
    this.vmB.setChamsConfig(wepProjChams);
  }

  private recomputeCheckpointSplits(): void {
    this.checkpointSplits = computeCheckpointSplits(
      this.slots.map((s) => s.track),
      this.world?.manifest.checkpoints ?? [],
      this.getEffectiveRefSlot(),
    );
  }

  /**
   * Raycasts against every visible runner's 3D body capsule at a browser client position.
   * Works across Shared Race, POV + Ghost, and Dual POV (side-by-side & stacked).
   */
  pickRunnerAtClientPos(clientX: number, clientY: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    if (localX < 0 || localY < 0 || localX > rect.width || localY > rect.height) return null;

    this.renderer.getSize(_sizeVec);
    const fullW = Math.max(1, Math.floor(_sizeVec.x));
    const fullH = Math.max(1, Math.floor(_sizeVec.y));
    const px = (localX / rect.width) * fullW;
    // Convert CSS top-down Y to WebGL bottom-up Y so it matches fitAspect() rects
    const pyBottom = fullH - (localY / rect.height) * fullH;

    let activeCam: THREE.PerspectiveCamera = this.worldCamera;
    let vpX = 0;
    let vpY = 0;
    let vpW = fullW;
    let vpH = fullH;
    let excludeSlot = -1;

    if (this.settings.viewMode === 'pov-ghost') {
      const r = this.fitAspect(0, 0, fullW, fullH);
      if (px < r.x || px > r.x + r.w || pyBottom < r.y || pyBottom > r.y + r.h) return null;
      activeCam = this.cameraA;
      vpX = r.x;
      vpY = r.y;
      vpW = r.w;
      vpH = r.h;
      let povIdx = this.settings.povSlot;
      if (!this.slots[povIdx]?.track) {
        const found = this.slots.findIndex((s) => s.track !== null);
        povIdx = found >= 0 ? found : 0;
      }
      excludeSlot = povIdx;
    } else if (this.settings.viewMode === 'dual-pov') {
      const sideBySide = this.settings.layout === 'side-by-side';
      const paneA = sideBySide
        ? this.fitAspect(0, 0, Math.floor(fullW / 2), fullH)
        : this.fitAspect(0, Math.floor(fullH / 2), fullW, Math.ceil(fullH / 2));
      const paneB = sideBySide
        ? this.fitAspect(Math.floor(fullW / 2), 0, Math.ceil(fullW / 2), fullH)
        : this.fitAspect(0, 0, fullW, Math.floor(fullH / 2));

      if (px >= paneA.x && px <= paneA.x + paneA.w && pyBottom >= paneA.y && pyBottom <= paneA.y + paneA.h) {
        activeCam = this.cameraA;
        vpX = paneA.x;
        vpY = paneA.y;
        vpW = paneA.w;
        vpH = paneA.h;
        excludeSlot = 0;
      } else if (px >= paneB.x && px <= paneB.x + paneB.w && pyBottom >= paneB.y && pyBottom <= paneB.y + paneB.h) {
        activeCam = this.cameraB;
        vpX = paneB.x;
        vpY = paneB.y;
        vpW = paneB.w;
        vpH = paneB.h;
        excludeSlot = 1;
      } else {
        return null;
      }
    }

    const ndcX = ((px - vpX) / Math.max(1, vpW)) * 2 - 1;
    const ndcY = ((pyBottom - vpY) / Math.max(1, vpH)) * 2 - 1;
    _ndc.set(ndcX, ndcY);
    _raycaster.setFromCamera(_ndc, activeCam);

    let bestSlot: number | null = null;
    let bestRayDist = Infinity;

    for (let i = 0; i < this.slots.length; i++) {
      if (i === excludeSlot) continue;
      const slot = this.slots[i];
      if (!slot.track || !slot.sample.valid) continue;
      const s = slot.sample;
      const ducking = (s.flags & 2) !== 0;
      sourceToThree(s.originX, s.originY, s.originZ + 10, _pickCapA);
      sourceToThree(s.originX, s.originY, s.originZ + (ducking ? 54 : 76), _pickCapB);

      const distSq = _raycaster.ray.distanceSqToSegment(_pickCapA, _pickCapB, _pickOnRay, _pickOnSeg);
      const alongRay = _pickOnRay.distanceTo(_raycaster.ray.origin);
      // Reject runners behind the camera
      _pickTmp.copy(_pickOnRay).sub(_raycaster.ray.origin);
      if (_pickTmp.dot(_raycaster.ray.direction) < 0) continue;

      const hitRadius = Math.max(26, alongRay * 0.045);
      if (distSq <= hitRadius * hitRadius && alongRay < bestRayDist) {
        bestRayDist = alongRay;
        bestSlot = i;
      }
    }

    return bestSlot;
  }

  /** Updates Sync Lab selection/dimming state for 3D picking & focus highlighting. */
  setSyncLabState(active: boolean, selectedSlot: number | null, dimOthers: boolean): void {
    this.syncLabActive = active;
    this.syncLabSelectedSlot = selectedSlot;
    this.syncLabDimOthers = dimOthers;
    if (!active && this.canvas.style.cursor === 'pointer') {
      this.canvas.style.cursor = '';
    }
    this.applySyncLabGhostOpacity();
  }

  setSyncSlotSelectListener(cb: ((slotIndex: number) => void) | null): void {
    this.syncSlotSelectListener = cb;
  }

  private applySyncLabGhostOpacity(): void {
    const dim = this.syncLabActive && this.syncLabDimOthers && this.syncLabSelectedSlot !== null;
    const baseOp = this.settings.ghostOpacity;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.track) continue;
      if (dim) {
        const isSelected = i === this.syncLabSelectedSlot;
        slot.ghost.setOpacity(isSelected ? Math.max(0.88, baseOp) : Math.min(0.24, baseOp * 0.35));
      } else {
        slot.ghost.setOpacity(baseOp);
      }
    }
  }

  /** Sets a single runner's manual tick offset and immediately refreshes the 3D scene. */
  setSlotOffset(slotIndex: number, offsetTicks: number): void {
    if (slotIndex < 0 || slotIndex >= this.slots.length) return;
    const rounded = Math.round(offsetTicks);
    this.clock.offsets[slotIndex] = rounded;
    this.slots[slotIndex].prevDemoTick = null;
    this.clock.seekRevision++;
    this.emitHudNow();
  }

  /** Nudges a single runner's manual tick offset by `deltaTicks`. */
  nudgeSlotOffset(slotIndex: number, deltaTicks: number): void {
    if (slotIndex < 0 || slotIndex >= this.slots.length) return;
    this.setSlotOffset(slotIndex, (this.clock.offsets[slotIndex] || 0) + deltaTicks);
  }

  setSlotOffsetLocked(slotIndex: number, locked: boolean): void {
    if (locked) this.lockedOffsetSlots.add(slotIndex);
    else this.lockedOffsetSlots.delete(slotIndex);
  }

  unlockAllOffsets(): void {
    this.lockedOffsetSlots.clear();
  }

  /**
   * Spatially aligns a single runner to match `anchorSlotIndex` (defaults to REF) at the current frame,
   * leaving all other runners untouched.
   */
  syncSingleRunnerHere(slotIndex: number, anchorSlotIndex?: number): boolean {
    const targetTrack = this.slots[slotIndex]?.track;
    if (!targetTrack) return false;
    let anchorIdx = anchorSlotIndex ?? this.getEffectiveRefSlot();
    if (anchorIdx === slotIndex || !this.slots[anchorIdx]?.track) {
      const fallback = this.slots.findIndex((s, idx) => idx !== slotIndex && s.track !== null);
      if (fallback < 0) return false;
      anchorIdx = fallback;
    }
    const anchorTrack = this.slots[anchorIdx].track!;
    const anchorRelTick = this.clock.relativeTick + (this.clock.offsets[anchorIdx] || 0);
    const matched = findSpatialMatchRelTick(anchorTrack, targetTrack, anchorRelTick);
    if (matched === null) return false;
    this.setSlotOffset(slotIndex, Math.round(matched - this.clock.relativeTick));
    return true;
  }

  /**
   * Measures exact route time & delta vs REF from a pinned Strat Start (`startRelTick`)
   * to REF's current 3D position, honoring every runner's manual start offset.
   */
  measureStratSplit(startRelTick: number): StratSplitEntry[] {
    const refIdx = this.getEffectiveRefSlot();
    const refTrack = this.slots[refIdx]?.track;
    if (!refTrack) return [];

    const tickRate = this.clock.tickRate || 200 / 3;
    const endClockRelTick = this.clock.relativeTick;
    const refExitRelTick = endClockRelTick + (this.clock.offsets[refIdx] || 0);
    const refElapsedTicks = endClockRelTick - startRelTick;
    const refElapsedSec = refElapsedTicks / tickRate;

    const results: StratSplitEntry[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const track = this.slots[i].track;
      if (!track) continue;
      const colorHex = this.getSlotCssColor(i);
      const playerName = track.metadata.playerName || `Slot ${i + 1}`;
      if (i === refIdx) {
        results.push({
          slotIndex: i,
          playerName,
          colorHex,
          isRef: true,
          elapsedSec: refElapsedSec,
          deltaSec: 0,
          deltaTicks: 0,
          distanceUnits: 0,
        });
        continue;
      }

      const runnerStartRelTick = startRelTick + (this.clock.offsets[i] || 0);
      const match = findSpatialMatchWithDistance(refTrack, track, refExitRelTick, {
        minCmpRelTick: Math.min(runnerStartRelTick, track.maxRelativeTick),
      });
      if (!match) {
        results.push({
          slotIndex: i,
          playerName,
          colorHex,
          isRef: false,
          elapsedSec: null,
          deltaSec: null,
          deltaTicks: null,
          distanceUnits: null,
        });
        continue;
      }

      const runnerElapsedTicks = match.relTick - runnerStartRelTick;
      const deltaTicks = Math.round(runnerElapsedTicks - refElapsedTicks);
      results.push({
        slotIndex: i,
        playerName,
        colorHex,
        isRef: false,
        elapsedSec: runnerElapsedTicks / tickRate,
        deltaSec: deltaTicks / tickRate,
        deltaTicks,
        distanceUnits: Math.round(match.distanceUnits),
      });
    }

    return results;
  }

  /**
   * Spatially aligns every unlocked loaded runner right beside the currently watched runner's
   * exact 3D position ("Sync Runners Here"), keeping REF's offset at 0 unless locked.
   */
  syncRunnersHere(): boolean {
    const refIdx = this.getEffectiveRefSlot();
    const refTrack = this.slots[refIdx]?.track;
    if (!refTrack) return false;

    let anchorIdx = refIdx;
    if (this.settings.viewMode === 'shared-world' && this.settings.sharedCameraMode === 'drone' && this.leaderMode) {
      anchorIdx = this.getEffectiveDroneSlot();
    } else if (this.settings.viewMode === 'pov-ghost' && this.slots[this.settings.povSlot]?.track) {
      anchorIdx = this.settings.povSlot;
    } else if (
      this.settings.viewMode === 'shared-world' &&
      this.settings.sharedCameraMode === 'chase' &&
      this.slots[this.settings.chaseSlot]?.track
    ) {
      anchorIdx = this.settings.chaseSlot;
    }

    const anchorTrack = this.slots[anchorIdx].track;
    if (!anchorTrack) return false;
    const anchorRelTick = this.clock.relativeTick + (this.clock.offsets[anchorIdx] || 0);

    // Find REF's matching tick so refIdx offset remains 0 (when unlocked) and anchor doesn't jump
    let targetBaseRelTick = anchorRelTick;
    if (anchorIdx !== refIdx && !this.lockedOffsetSlots.has(refIdx)) {
      const refMatch = findSpatialMatchRelTick(anchorTrack, refTrack, anchorRelTick);
      if (refMatch === null) return false;
      targetBaseRelTick = refMatch;
      this.clock.seekRelativeTick(targetBaseRelTick);
    } else if (anchorIdx === refIdx && !this.lockedOffsetSlots.has(refIdx)) {
      if ((this.clock.offsets[refIdx] || 0) !== 0) {
        this.clock.seekRelativeTick(anchorRelTick);
        targetBaseRelTick = anchorRelTick;
      }
    }

    if (!this.lockedOffsetSlots.has(refIdx)) {
      this.clock.offsets[refIdx] = 0;
    }
    let syncedAny = false;
    for (let i = 0; i < this.slots.length; i++) {
      if (i === refIdx) continue;
      if (this.lockedOffsetSlots.has(i)) continue;
      const t = this.slots[i].track;
      if (!t) {
        this.clock.offsets[i] = 0;
        continue;
      }
      if (i === anchorIdx) {
        this.clock.offsets[i] = Math.round(anchorRelTick - targetBaseRelTick);
        syncedAny = true;
      } else {
        const matched = findSpatialMatchRelTick(anchorTrack, t, anchorRelTick);
        if (matched !== null) {
          this.clock.offsets[i] = Math.round(matched - targetBaseRelTick);
          syncedAny = true;
        }
      }
    }

    for (const s of this.slots) s.prevDemoTick = null;
    this.emitHudNow();
    return syncedAny;
  }

  /**
   * Jumps to a specific map checkpoint and aligns every unlocked runner to their exact entry tick there.
   */
  syncRunnersToCheckpoint(cpIndex: number): boolean {
    const row = this.checkpointSplits[cpIndex];
    const refIdx = this.getEffectiveRefSlot();
    const refTrack = this.slots[refIdx]?.track;
    if (!row || !refTrack || row.entryRelTicks[refIdx] === null) return false;

    const refEntry = row.entryRelTicks[refIdx]!;
    this.clock.seekRelativeTick(refEntry);
    if (!this.lockedOffsetSlots.has(refIdx)) {
      this.clock.offsets[refIdx] = 0;
    }

    for (let i = 0; i < this.slots.length; i++) {
      if (i === refIdx || this.lockedOffsetSlots.has(i)) continue;
      const t = this.slots[i].track;
      if (!t) {
        this.clock.offsets[i] = 0;
        continue;
      }
      const entry = row.entryRelTicks[i];
      if (entry !== null) {
        this.clock.offsets[i] = Math.round(entry - refEntry);
      } else {
        const fallback = findSpatialMatchRelTick(refTrack, t, refEntry);
        if (fallback !== null) {
          this.clock.offsets[i] = Math.round(fallback - refEntry);
        }
      }
    }

    for (const s of this.slots) s.prevDemoTick = null;

    // If flying in Shared Race Free-Cam, move the camera to the checkpoint so you see the jump immediately
    if (this.settings.viewMode === 'shared-world' && this.settings.sharedCameraMode === 'freecam') {
      const demoTickRef = this.clock.getDemoTickForSlot(refIdx);
      if (demoTickRef !== null) {
        refTrack.sampleAtDemoTick(demoTickRef, this.slots[refIdx].sample);
        this.teleportFreeCamToSlot(refIdx);
      }
    }

    this.emitHudNow();
    return true;
  }

  /** Resets all unlocked per-runner tick offsets back to 0 (synced to Run Start). */
  resetAllOffsets(includeLocked = false): void {
    if (includeLocked) {
      this.lockedOffsetSlots.clear();
      this.clock.offsets.fill(0);
    } else {
      for (let i = 0; i < this.clock.offsets.length; i++) {
        if (!this.lockedOffsetSlots.has(i)) {
          this.clock.offsets[i] = 0;
        }
      }
    }
    for (const s of this.slots) s.prevDemoTick = null;
    this.emitHudNow();
  }

  updateSettings(partial: Partial<ViewerSettings>): void {
    const oldScale = this.settings.previewScale;
    const prevMode = this.settings.viewMode;
    const prevSharedCam = this.settings.sharedCameraMode;
    const prevColorMode = this.settings.trailColorMode;
    const colorsChanged = partial.slotColors !== undefined;
    const refChanged = partial.refSlot !== undefined && partial.refSlot !== this.settings.refSlot;
    if (partial.droneSections && partial.droneSections !== this.settings.droneSections) {
      this.sectionKeys = new Map(Object.entries(partial.droneSections).map(([run,list])=>[run,'|s:'+JSON.stringify(list)]));
    }
    if (partial.dronePins && partial.dronePins !== this.settings.dronePins) {
      this.pinKeys = new Map(Object.entries(partial.dronePins).map(([run,list])=>[run,'|p:'+JSON.stringify(list)]));
    }
    this.settings = { ...this.settings, ...partial };
    if (this.settings.previewScale !== oldScale && !this.resolutionLockOverride) {
      this.renderer.setPixelRatio(previewRatio(window.devicePixelRatio, this.settings.previewScale));
      this.resize();
    }
    const custom = this.settings.droneV3Overrides[this.settings.dronePreset];
    this.v3TuningKey = this.settings.droneVersion === 'v3' && custom ? '|' + JSON.stringify(custom) : '';

    const vFov = tf2FovToVerticalFov(this.settings.fovDesired);
    this.cameraA.fov = vFov;
    this.cameraB.fov = vFov;
    this.worldCamera.fov = vFov;

    this.applyWorldVisualSettings();

    if (partial.rocketPovDisabledCues !== undefined) {
      this.rocketPovDisabledSet = new Set(this.settings.rocketPovDisabledCues);
    }

    const projFx = this.getProjectileFxConfig();
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const numCol = this.getSlotNumColor(i);
      const useBlu =
        this.settings.tf2TeamSkin === 'blu'
          ? true
          : this.settings.tf2TeamSkin === 'red'
            ? false
            : i % 2 === 0;
      const { modelStyle, chamsMode, xray } = this.resolveSlotModelConfig(i);
      const isStandardTf2 = chamsMode === 'standard';
      slot.ghost.setColor(numCol);
      slot.ghost.weaponAppearance = this.settings;
      slot.ghost.weaponChamsConfig = {
        weaponChamsEnabled: this.settings.weaponChamsEnabled,
        weaponChamsStyle: this.settings.weaponChamsStyle,
        weaponChamsColor: this.settings.weaponChamsColor,
        weaponChamsColor2: this.settings.weaponChamsColor2,
        weaponChamsAnimSpeed: this.settings.weaponChamsAnimSpeed,
        weaponChamsPatternScale: this.settings.weaponChamsPatternScale,
        weaponChamsTintStrength: this.settings.weaponChamsTintStrength,
        weaponChamsRimGlow: this.settings.weaponChamsRimGlow,
        weaponChamsOpacity: this.settings.weaponChamsOpacity,
        weaponChamsApplyPov: this.settings.weaponChamsApplyPov,
        weaponChamsApplyThirdPerson: this.settings.weaponChamsApplyThirdPerson,
        rocketChamsEnabled: this.settings.rocketChamsEnabled,
        rocketChamsStyle: this.settings.rocketChamsStyle,
        rocketChamsColor: this.settings.rocketChamsColor,
        rocketChamsColor2: this.settings.rocketChamsColor2,
        rocketChamsAnimSpeed: this.settings.rocketChamsAnimSpeed,
        rocketChamsPatternScale: this.settings.rocketChamsPatternScale,
        rocketChamsTintStrength: this.settings.rocketChamsTintStrength,
        rocketChamsRimGlow: this.settings.rocketChamsRimGlow,
        rocketChamsOpacity: this.settings.rocketChamsOpacity,
      };
      if (this.syncLabActive && this.syncLabDimOthers && this.syncLabSelectedSlot !== null) {
        slot.ghost.setOpacity(
          i === this.syncLabSelectedSlot
            ? Math.max(0.88, this.settings.ghostOpacity)
            : Math.min(0.24, this.settings.ghostOpacity * 0.35),
        );
      } else {
        slot.ghost.setOpacity(this.settings.ghostOpacity);
      }
      slot.ghost.setTeamSkin(useBlu);
      slot.ghost.setModelStyle(modelStyle);
      slot.ghost.setCosmeticsEnabled(this.settings.showCosmetics);
      slot.ghost.setUnusualsEnabled(this.settings.showUnusuals);
      slot.ghost.setChamsConfig(this.buildSlotChamsConfig(chamsMode, xray));
      slot.proj.setColor(numCol);
      slot.proj.setTeamSkin(useBlu);
      slot.proj.setStandardStyle(isStandardTf2);
      slot.proj.setGhostOpacity(this.settings.ghostProjectileOpacity);
      slot.proj.setFxConfig(projFx);
      slot.proj.setVisualConfig(this.settings.projectileScale, this.settings.tracersXRay);
      slot.proj.setChamsConfig(slot.ghost.weaponChamsConfig);
      slot.smoke.setRunnerColor(numCol);
      if (slot.shotMarks && colorsChanged) {
        slot.shotMarks.setColor(numCol);
      }
      if (slot.ribbon) {
        slot.ribbon.setAccentColor(numCol);
        slot.ribbon.setStyle({
          widthScale: this.settings.trailWidth,
          opacity: this.settings.trailOpacity,
          xray: this.settings.trailXRay,
          distanceBoost: this.settings.distanceThicknessBoost,
        });
        if (
          (partial.trailColorMode && partial.trailColorMode !== prevColorMode) ||
          (colorsChanged && this.settings.trailColorMode === 'solid')
        ) {
          slot.ribbon.recolor(this.settings.trailColorMode, slot.comparison);
        }
      }
    }

    if (refChanged) {
      this.rebuildComparisonsAndClock();
    }

    // Leaving shared-world releases pointer lock cleanly
    if (prevMode === 'shared-world' && this.settings.viewMode !== 'shared-world' && this.pointerLocked) {
      document.exitPointerLock?.();
    }

    // Entering Free Cam from POV/Dual-POV or from Drone/Chase inherits the exact current camera position & orientation!
    if (this.settings.viewMode === 'shared-world' && this.settings.sharedCameraMode === 'freecam') {
      if (prevMode !== 'shared-world') {
        const srcCam =
          prevMode === 'dual-pov' && this.settings.layout === 'single-b'
            ? this.cameraB
            : this.cameraA;
        if (srcCam.position.lengthSq() > 0.001) {
          this.syncFreeCamToCurrentCamera(srcCam);
        } else if (!this.freeCamInitialized) {
          const firstValid = this.slots.findIndex((s) => s.sample.valid);
          if (firstValid >= 0) this.teleportFreeCamToSlot(firstValid);
        }
      } else if (prevSharedCam !== 'freecam') {
        this.syncFreeCamToCurrentCamera(this.worldCamera);
      }
    } else if (prevMode !== 'shared-world' && this.settings.viewMode === 'shared-world' && !this.freeCamInitialized) {
      const firstValid = this.slots.findIndex((s) => s.sample.valid);
      if (firstValid >= 0) this.teleportFreeCamToSlot(firstValid);
    }

    // Leaving freecam releases pointer lock cleanly
    if (prevSharedCam === 'freecam' && this.settings.sharedCameraMode !== 'freecam' && this.pointerLocked) {
      document.exitPointerLock?.();
    }

    // Trigger background predictive Drone plan whenever Drone mode or its settings/target change
    if (
      this.settings.viewMode === 'shared-world' &&
      (this.settings.sharedCameraMode === 'drone' || this.settings.showDroneV3Path)
    ) {
      if (partial.chaseSlot !== undefined || partial.sharedCameraMode === 'drone') {
        this.liveDroneFallback.reset();
      }
      this.ensureDronePlanForActiveSlot();
    }

    this.emitHudNow();
  }

  getSettings(): ViewerSettings {
    return { ...this.settings };
  }

  getAnalytics(): AnalyticsSnapshot {
    return {
      refSlot: this.getEffectiveRefSlot(),
      stats: this.slots.map((s) => s.stats),
      comparisons: this.slots.map((s) => s.comparison),
      checkpointSplits: this.checkpointSplits,
    };
  }

  setRunTrackAt(slotIndex: number, track: RunTrack | null): void {
    if (slotIndex < 0 || slotIndex >= MAX_RUN_SLOTS) return;
    this.assignSlotTrackRaw(slotIndex, track);
    this.rebuildComparisonsAndClock();
  }

  /**
   * Replaces all loaded runs with a compact contiguous list (slots 0..N-1).
   * Preserves matching per-run offsets if a track stays loaded.
   */
  replaceRunTracks(tracks: RunTrack[]): void {
    const oldOffsetsByRunId = new Map<string, number>();
    for (let i = 0; i < this.slots.length; i++) {
      const t = this.slots[i].track;
      if (t) oldOffsetsByRunId.set(t.metadata.runId, this.clock.offsets[i] || 0);
    }

    const clamped = tracks.slice(0, MAX_RUN_SLOTS);
    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      const nextTrack = clamped[i] ?? null;
      this.assignSlotTrackRaw(i, nextTrack);
      this.clock.offsets[i] = nextTrack
        ? (oldOffsetsByRunId.get(nextTrack.metadata.runId) ?? 0)
        : 0;
    }

    const activeCount = clamped.length;
    if (activeCount > 0) {
      if (this.settings.povSlot >= activeCount) this.settings.povSlot = 0;
      if (this.settings.chaseSlot >= activeCount) this.settings.chaseSlot = 0;
      if (this.settings.refSlot >= activeCount) this.settings.refSlot = 0;
    } else {
      this.settings.povSlot = 0;
      this.settings.chaseSlot = 0;
      this.settings.refSlot = 0;
    }

    this.rebuildComparisonsAndClock();
  }

  /**
   * Removes the run at `slotIndex` and compacts all remaining runs down to contiguous
   * slots `0, 1, 2, ...` so displayed numbers (`1..5`) and hotkeys (`1..5`) stay gap-free.
   */
  removeRunSlotAt(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex >= MAX_RUN_SLOTS) return;
    const remaining: RunTrack[] = [];
    const remainingOffsets: number[] = [];
    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      if (i === slotIndex) continue;
      const t = this.slots[i].track;
      if (t) {
        remaining.push(t);
        remainingOffsets.push(this.clock.offsets[i] || 0);
      }
    }

    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      this.assignSlotTrackRaw(i, remaining[i] ?? null);
      this.clock.offsets[i] = remainingOffsets[i] ?? 0;
    }

    // Keep povSlot / chaseSlot / refSlot pointing to the same runner if it shifted down
    const adjustIdx = (cur: number): number => {
      if (remaining.length === 0) return 0;
      if (cur === slotIndex) return Math.min(cur, remaining.length - 1);
      if (cur > slotIndex) return cur - 1;
      return Math.min(cur, remaining.length - 1);
    };
    this.settings.povSlot = adjustIdx(this.settings.povSlot);
    this.settings.chaseSlot = adjustIdx(this.settings.chaseSlot);
    this.settings.refSlot = adjustIdx(this.settings.refSlot);

    this.rebuildComparisonsAndClock();
  }

  private assignSlotTrackRaw(slotIndex: number, track: RunTrack | null): void {
    const slot = this.slots[slotIndex];
    if (slot.ribbon) {
      this.scene.remove(slot.ribbon.group);
      slot.ribbon.dispose();
      slot.ribbon = null;
    }
    if (slot.shotMarks) {
      this.scene.remove(slot.shotMarks.group);
      slot.shotMarks.dispose();
      slot.shotMarks = null;
    }

    slot.track = track;
    slot.proj.hideAll();
    slot.smoke.hide();
    if (track && !this.sound.muted && this.sound.useTf2Sounds) void this.sound.ensurePreloaded();
    slot.comparison = null;
    slot.prevDemoTick = null;

    if (track) {
      const color = this.getSlotNumColor(slotIndex);
      const ribbon = new TrajectoryRibbon(track, color);
      ribbon.setStyle({
        widthScale: this.settings.trailWidth,
        opacity: this.settings.trailOpacity,
        xray: this.settings.trailXRay,
        distanceBoost: this.settings.distanceThicknessBoost,
      });
      this.scene.add(ribbon.group);
      slot.ribbon = ribbon;

      const shotMarks = new ShotMarksRenderer(track, color);
      this.scene.add(shotMarks.group);
      slot.shotMarks = shotMarks;

      const useBlu =
        this.settings.tf2TeamSkin === 'blu'
          ? true
          : this.settings.tf2TeamSkin === 'red'
            ? false
            : slotIndex % 2 === 0;
      const { modelStyle, chamsMode, xray } = this.resolveSlotModelConfig(slotIndex);
      slot.ghost.setColor(color);
      slot.ghost.setTeamSkin(useBlu);
      slot.ghost.setModelStyle(modelStyle);
      slot.ghost.setCosmeticsEnabled(this.settings.showCosmetics);
      slot.ghost.setUnusualsEnabled(this.settings.showUnusuals);
      slot.ghost.setOpacity(this.settings.ghostOpacity);
      slot.ghost.setChamsConfig(this.buildSlotChamsConfig(chamsMode, xray));
      slot.proj.setColor(color);
      slot.proj.setTeamSkin(useBlu);
      slot.proj.setStandardStyle(chamsMode === 'standard');
      slot.proj.setGhostOpacity(this.settings.ghostProjectileOpacity);
      slot.proj.setFxConfig(this.getProjectileFxConfig());
      slot.proj.setVisualConfig(this.settings.projectileScale, this.settings.tracersXRay);
      slot.smoke.setRunnerColor(color);
      slot.ghost.setPlayerClass(track.metadata.playerClass);
      slot.ghost.setCosmetics(
        track.metadata.cosmetics ?? [],
        track.metadata.bodyMask ?? 0,
      );

      slot.stats = computeRunStats(track);
      slot.telemetry = buildTrackTelemetry(track);
      slot.telemetrySample.valid = false;
    } else {
      slot.sample.valid = false;
      slot.telemetry = null;
      slot.telemetrySample.valid = false;
      slot.stats = null;
      slot.ghost.setCosmetics([], 0);
      slot.ghost.root.visible = false;
      slot.proj.hideAll();
      slot.smoke.hide();
    }
  }

  private rebuildComparisonsAndClock(): void {
    this.raceRoster = undefined;
    const refIdx = this.getEffectiveRefSlot();
    const refTrack = this.slots[refIdx]?.track ?? null;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (i === refIdx || !refTrack || !s.track) {
        s.comparison = null;
      } else {
        s.comparison = computeComparisonAnalysis(refTrack, s.track);
      }
      if (s.ribbon) {
        s.ribbon.recolor(this.settings.trailColorMode, s.comparison);
      }
    }

    this.recomputeCheckpointSplits();
    this.refreshAllSlotModelStyles();
    this.clock.setTrackList(this.slots.map((s) => s.track));
    if (this.settings.viewMode === 'shared-world' && this.settings.sharedCameraMode === 'drone') {
      this.liveDroneFallback.reset();
      this.ensureDronePlanForActiveSlot();
    }
    this.emitHudNow();
  }

  setRunTrack(slot: 'A' | 'B', track: RunTrack | null): void {
    this.setRunTrackAt(slot === 'A' ? 0 : 1, track);
  }

  getRunTrackAt(slotIndex: number): RunTrack | null {
    return this.slots[slotIndex]?.track ?? null;
  }

  async loadMap(mapName: string): Promise<MapBundleManifest> {
    const loaded = await loadBspWorld(mapName, this.sharedLighting);
    if (this.disposed) {
      loaded.dispose();
      return loaded.manifest;
    }

    if (this.world) {
      this.scene.remove(this.world.root);
      this.world.dispose();
    }
    const idle = this.scene.getObjectByName('idle-grid');
    if (idle) idle.visible = false;

    this.world = loaded;
    this.applyWorldVisualSettings();
    this.scene.add(this.world.root);
    this.recomputeCheckpointSplits();
    this.freeCamInitialized = false;
    this.loadCinematicsForMap(loaded.manifest.mapName);

    // Reset map-scoped drone plans and build BSP triangle BVH off-thread
    this.mainCollider = null;
    this.colliderMapName = null;
    this.dronePlans.clear();
    this.droneFailure = null;
    this.rocketPovCache.clear();
    this.dronePlanningKey = null;
    this.liveDroneFallback.reset();
    if (this.droneWorker) {
      const req: DroneWorkerRequest = {
        type: 'buildCollider',
        mapName: loaded.manifest.mapName,
        input: loaded.collisionSource,
      };
      this.droneWorker.postMessage(req);
    }

    this.emitHudNow();
    return loaded.manifest;
  }

  getLoadedMapName(): string | null {
    return this.world?.manifest.mapName ?? null;
  }

  /**
   * Builds a lightweight snapshot for the 2D export/thumbnail HUD burn-in compositor.
   * Scales 3D-projected nametag coordinates directly into `(targetWidth, targetHeight)`.
   */
  getBurnInFrameData(targetWidth: number, targetHeight: number): BurnInFrameData {
    this.renderer.getSize(_sizeVec);
    const fullW = Math.max(1, Math.floor(_sizeVec.x) || this.canvas.width || targetWidth);
    const fullH = Math.max(1, Math.floor(_sizeVec.y) || this.canvas.height || targetHeight);
    const sx = targetWidth / fullW;
    const sy = targetHeight / fullH;

    const refSlot = this.getEffectiveRefSlot();
    let focusSlot = refSlot;
    if (this.settings.viewMode === 'pov-ghost' && this.slots[this.settings.povSlot]?.track) {
      focusSlot = this.settings.povSlot;
    } else if (
      this.settings.viewMode === 'shared-world' &&
      this.settings.sharedCameraMode === 'drone'
    ) {
      focusSlot = this.getEffectiveDroneSlot();
    } else if (
      this.settings.viewMode === 'shared-world' &&
      this.settings.sharedCameraMode === 'chase' &&
      this.slots[this.settings.chaseSlot]?.track
    ) {
      focusSlot = this.settings.chaseSlot;
    } else if (
      this.settings.viewMode === 'dual-pov' &&
      this.settings.layout === 'single-b' &&
      this.slots[1]?.track
    ) {
      focusSlot = 1;
    }

    const focusStats = this.slots[focusSlot]?.stats;
    const focusRelTick = this.clock.relativeTick + (this.clock.offsets[focusSlot] || 0);
    const recentShotEvent =
      this.settings.showShotCadenceHud && focusStats
        ? findRecentShotEvent(focusStats.shotEvents, focusRelTick, 150)
        : null;

    const liveTimeGaps: (number | null)[] = new Array(this.slots.length).fill(null);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.track) {
        const relTick = this.clock.relativeTick + (this.clock.offsets[i] || 0);
        liveTimeGaps[i] = lookupTimeGapSec(s.comparison, relTick);
      }
    }

    const scaledBadges: ProjectedGhostBadge[] =
      Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001
        ? this.latestBadges
        : this.latestBadges.map((b) => ({
            ...b,
            x: Math.round(b.x * sx),
            y: Math.round(b.y * sy),
          }));

    return {
      viewMode: this.settings.viewMode,
      layout: this.settings.layout,
      povSlot: this.settings.povSlot,
      refSlot,
      focusSlot,
      slotMetas: this.slots.map((s) => s.track?.metadata ?? null),
      slotColors: [...this.settings.slotColors],
      states: this.slots.map((s) => ({ ...s.sample })),
      telemetry: this.slots.map((s) => ({
        ...s.telemetrySample,
        keys: { ...s.telemetrySample.keys },
        speedo: { ...s.telemetrySample.speedo },
      })),
      liveTimeGaps,
      relativeTick: this.clock.relativeTick,
      offsets: [...this.clock.offsets],
      tickRate: this.clock.tickRate,
      jumpHud: this.settings.jumpHud,
      showSpeedoHeighto: this.settings.showSpeedoHeighto,
      showInputKeys: this.settings.showInputKeys,
      showShotCadenceHud: this.settings.showShotCadenceHud,
      nametagScale: this.settings.nametagScale,
      nametagCompact: this.settings.nametagCompact,
      recentShotEvent,
      recentShotSlot: focusSlot,
      badges: scaledBadges,
    };
  }

  resize(): void {
    if (this.resolutionLockOverride) {
      const { width, height, pixelRatio } = this.resolutionLockOverride;
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(width, height, false);
      return;
    }
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.renderer.setSize(w, h, false);
  }

  emitHudNow(): void {
    if (!this.hudListener) return;
    let activeSlotCount = 0;
    const liveTimeGaps: (number | null)[] = new Array(this.slots.length).fill(null);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.track) {
        activeSlotCount++;
        const relTick = this.clock.relativeTick + (this.clock.offsets[i] || 0);
        liveTimeGaps[i] = lookupTimeGapSec(s.comparison, relTick);
      }
    }
    const refSlot = this.getEffectiveRefSlot();
    // Pick the most relevant watched runner for live shot cadence HUD
    let focusSlot = refSlot;
    if (this.settings.viewMode === 'pov-ghost' && this.slots[this.settings.povSlot]?.track) {
      focusSlot = this.settings.povSlot;
    } else if (
      this.settings.viewMode === 'shared-world' &&
      (this.settings.sharedCameraMode === 'chase' || this.settings.sharedCameraMode === 'drone') &&
      this.slots[this.settings.chaseSlot]?.track
    ) {
      focusSlot = this.settings.sharedCameraMode === 'drone' ? this.getEffectiveDroneSlot() : this.settings.chaseSlot;
    } else if (
      this.settings.viewMode === 'dual-pov' &&
      this.settings.layout === 'single-b' &&
      this.slots[1]?.track
    ) {
      focusSlot = 1;
    }
    const focusStats = this.slots[focusSlot]?.stats;
    const focusRelTick = this.clock.relativeTick + (this.clock.offsets[focusSlot] || 0);
    const recentShotEvent =
      this.settings.showShotCadenceHud && focusStats
        ? findRecentShotEvent(focusStats.shotEvents, focusRelTick, 150)
        : null;

    const droneSlot = this.getEffectiveDroneSlot();
    const droneKey = this.getDronePlanCacheKey(droneSlot);
    const activeDronePlan = droneKey ? (this.dronePlans.get(droneKey) ?? null) : null;
    const displayed = activeDronePlan ?? (droneKey && this.leaderMode ? this.previousV4Plan(droneKey) : undefined);
    const droneStatus: 'idle' | 'planning' | 'ready' =
      this.settings.sharedCameraMode !== 'drone'
        ? 'idle'
        : activeDronePlan
          ? 'ready'
          : 'planning';
    const droneHasNudge =
      Math.abs(this.droneNudgeYawTarget) > 0.01 ||
      Math.abs(this.droneNudgePitchTarget) > 0.01 ||
      Math.abs(this.droneNudgeDistTarget - 1.0) > 0.02;

    this.hudListener({
      clock: this.clock.snapshot(),
      fps: this.currentFps,
      states: this.slots.map((s) => ({ ...s.sample })),
      telemetry: this.slots.map((s) => ({
        ...s.telemetrySample,
        keys: { ...s.telemetrySample.keys },
        speedo: { ...s.telemetrySample.speedo },
      })),
      stateA: { ...this.slots[0].sample },
      stateB: { ...this.slots[1].sample },
      liveTimeGaps,
      hasRunA: this.slots[0].track !== null,
      hasRunB: this.slots[1].track !== null,
      activeSlotCount,
      mapName: this.world?.manifest.mapName ?? null,
      ghostBadges: this.latestBadges,
      pointerLocked: this.pointerLocked,
      freeCamSpeed: this.freeSpeed,
      refSlot,
      cameraKeyframes: this.cameraKeyframes,
      cameraPathActive: this.cameraPathActive,
      cameraPathLookAtSlot: this.cameraPathLookAtSlot,
      cameraPathLookAtHeight: this.cameraPathLookAtHeight,
      cameraPathShowGizmos: this.cameraPathShowGizmos,
      cameraPathSelectedId: this.cameraPathSelectedId,
      speedRamp: this.speedRamp,
      recentShotEvent,
      recentShotSlot: focusSlot,
      droneStatus,
      droneMetrics: activeDronePlan?.metrics ?? null,
      droneFocus: droneSlot,
      dronePartner: displayed?.partner?.[raceFrameAt(displayed, this.clock.relativeTick)] ?? -1,
      raceTimeline: activeDronePlan?.focus && this.settings.viewMode === 'shared-world' &&
        this.settings.sharedCameraMode === 'drone' ? activeDronePlan : undefined,
      droneHasNudge,
      activeSyncCues: this.slots[droneSlot]?.stats?.syncCues ?? [],
      activeSyncRunId: this.slots[droneSlot]?.track?.metadata.runId ?? null,
      rocketPovActive: this.rocketPovActiveNow,
    });
  }

  private startLoop(): void {
    this.lastFrameTime = performance.now();
    const step = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(step);

      if (this.offlineExportActive || this.contextLost) {
        this.lastFrameTime = now;
        return;
      }

      const dt = Math.max(0, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.elapsedSeconds += dt;

      this.fpsAccumFrames++;
      this.fpsAccumTime += dt;
      if (this.fpsAccumTime >= 0.4) {
        this.currentFps = Math.round(this.fpsAccumFrames / this.fpsAccumTime);
        this.fpsAccumFrames = 0;
        this.fpsAccumTime = 0;
      }

      this.clock.advance(dt);
      this.updateFreeCamMovement(dt);
      this.renderFrame(dt);

      if (this.hudListener && now - this.lastHudNotifyTime >= 33) {
        this.lastHudNotifyTime = now;
        this.emitHudNow();
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  private updateFreeCamMovement(dt: number): void {
    if (
      this.settings.viewMode !== 'shared-world' ||
      this.settings.sharedCameraMode !== 'freecam' ||
      this.cameraPathActive
    ) {
      return;
    }
    const clampedDt = Math.min(dt, 0.1);
    const mult = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight') ? 2.4 : 1.0;
    const step = this.freeSpeed * mult * clampedDt;

    // Camera basis from freeYaw & freePitch
    const cp = Math.cos(this.freePitch);
    _camForward.set(
      -Math.sin(this.freeYaw) * cp,
      Math.sin(this.freePitch),
      -Math.cos(this.freeYaw) * cp,
    ).normalize();
    _camRight.crossVectors(_camForward, _upVec).normalize();

    if (this.keysDown.has('KeyW')) this.freePos.addScaledVector(_camForward, step);
    if (this.keysDown.has('KeyS')) this.freePos.addScaledVector(_camForward, -step);
    if (this.keysDown.has('KeyD')) this.freePos.addScaledVector(_camRight, step);
    if (this.keysDown.has('KeyA')) this.freePos.addScaledVector(_camRight, -step);
    if (this.keysDown.has('KeyE') || (this.pointerLocked && this.keysDown.has('Space'))) {
      this.freePos.y += step;
    }
    if (this.keysDown.has('KeyQ') || this.keysDown.has('ControlLeft')) {
      this.freePos.y -= step;
    }
  }

  private renderFrame(dt: number): void {
    this.updateDronePathPreview();
    // 1. Sample all loaded tracks, update ghosts, projectiles, dynamic rocket lights, trails & shot marks
    const tickRate = this.clock.tickRate;
    const wantDynLights = this.settings.dynamicRocketLights && !this.settings.fullbright;
    const wantSmoke = this.settings.showProjectiles && this.settings.showRocketSmoke;
    this.smokeCfgBuf.enabled = wantSmoke;
    this.smokeCfgBuf.colorMode = this.settings.rocketSmokeColorMode;
    this.smokeCfgBuf.customColorHex = this.settings.rocketSmokeCustomColor;
    this.smokeCfgBuf.opacity = this.settings.rocketSmokeOpacity;
    this.smokeCfgBuf.scale = this.settings.rocketSmokeScale;
    this.smokeCfgBuf.xray = this.settings.tracersXRay;
    let dynLightCount = 0;
    const dynPos = this.sharedLighting.uDynLightPos.value;
    const dynCol = this.sharedLighting.uDynLightCol.value;
    const droneFocus = this.settings.sharedCameraMode === 'drone' ? this.getEffectiveDroneSlot() : -1;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const demoTick = this.clock.getDemoTickForSlot(i);
      const slotRelTick = this.clock.relativeTick + (this.clock.offsets[i] || 0);

      if (slot.track && demoTick !== null) {
        slot.track.sampleAtDemoTick(demoTick, slot.sample);
        if (slot.telemetry) {
          sampleTrackTelemetry(slot.telemetry, demoTick, slot.telemetrySample);
        } else {
          slot.telemetrySample.valid = false;
        }
        if (this.settings.viewMode === 'shared-world' && this.settings.sharedCameraMode === 'drone' &&
          (i === droneFocus || this.leaderMode)) {
          slot.track.stabilizeDroneOrigin(demoTick, slot.sample);
          if (this.settings.droneVersion === 'v4') sampleV4Motion(extractDroneTrackInput(slot.track), demoTick, slot.sample);
        }
        slot.ghost.update(slot.sample, this.elapsedSeconds, tickRate);

        if (this.settings.showProjectiles || wantDynLights) {
          const res = slot.track.collectProjectilesAtDemoTick(
            demoTick,
            slot.activeProjPool,
            slot.detPool,
          );
          if (this.settings.showProjectiles) {
            slot.proj.update(
              slot.activeProjPool,
              res.activeCount,
              slot.detPool,
              res.detonationCount,
              this.elapsedSeconds, this.settings.rocketBlastStyle,
            );
          } else {
            slot.proj.hideAll();
          }

          // Feed real-time explosion flashes (highest priority) + flying rocket glows into GPU lights
          if (wantDynLights) {
            for (let d = 0; d < res.detonationCount && dynLightCount < MAX_DYNAMIC_LIGHTS; d++) {
              const det = slot.detPool[d];
              const fade = Math.max(0, 1.0 - det.ageNormalized);
              if (fade <= 0.02) continue;
              const intensity = 2.6 * fade * fade;
              const radius = 320 + det.ageNormalized * 160;
              // Source (x, y, z) -> Three.js (x, z, -y)
              dynPos[dynLightCount].set(det.x, det.z, -det.y, radius);
              dynCol[dynLightCount].set(1.0, 0.52, 0.14, intensity);
              dynLightCount++;
            }
            for (let p = 0; p < res.activeCount && dynLightCount < MAX_DYNAMIC_LIGHTS; p++) {
              const pr = slot.activeProjPool[p];
              if (pr.kind !== 1) continue; // PROJ_KIND_ROCKET casts warm engine glow
              dynPos[dynLightCount].set(pr.x, pr.z, -pr.y, 240);
              dynCol[dynLightCount].set(1.0, 0.62, 0.22, 0.92);
              dynLightCount++;
            }
          }
        } else {
          slot.proj.hideAll();
        }

        if (wantSmoke) {
          slot.smoke.update(slot.track, demoTick, tickRate, this.smokeCfgBuf, this.elapsedSeconds);
        } else {
          slot.smoke.hide();
        }
      } else {
        slot.sample.valid = false;
        slot.telemetrySample.valid = false;
        slot.ghost.root.visible = false;
        slot.proj.hideAll();
        slot.smoke.hide();
      }

      if (slot.ribbon) {
        slot.ribbon.updateWindow(this.settings.trailMode, slotRelTick, tickRate);
      }
      if (slot.shotMarks) {
        slot.shotMarks.update(
          {
            windowMode: this.settings.tracerMode,
            showAimLines: this.settings.showAimLines,
            showRocketTrails: this.settings.showRocketTrails,
            showExplosionMarks: this.settings.showExplosionMarks,
            markStyle: this.settings.explosionMarkStyle,
            leadOnly: this.settings.tracerLeadOnly,
            markLingerSec: this.settings.tracerMarkLinger,
            tracerWidth: this.settings.tracerWidth,
            tracerOpacity: this.settings.tracerOpacity,
            markScale: this.settings.explosionMarkScale,
            xray: this.settings.tracersXRay,
            distanceBoost: this.settings.distanceThicknessBoost,
          },
          slotRelTick,
          tickRate,
        );
      }
    }
    this.sharedLighting.uDynLightCount.value = dynLightCount;

    // Keep WebGL backing buffer & camera aspect locked 1:1 with canvas container height/width
    // even when docked drawers (e.g. Sync Lab) change <main> height without a window resize event.
    if (!this.resolutionLockOverride) {
      const parent = this.canvas.parentElement;
      if (parent) {
        const pw = Math.max(1, parent.clientWidth);
        const ph = Math.max(1, parent.clientHeight);
        this.renderer.getSize(_sizeVec);
        if (Math.floor(_sizeVec.x) !== pw || Math.floor(_sizeVec.y) !== ph) {
          this.renderer.setSize(pw, ph, false);
        }
      }
    }

    this.renderer.getSize(_sizeVec);
    const fullW = Math.floor(_sizeVec.x);
    const fullH = Math.floor(_sizeVec.y);
    if (fullW <= 0 || fullH <= 0) return;

    this.renderer.setScissor(0, 0, fullW, fullH);
    this.renderer.setViewport(0, 0, fullW, fullH);
    this.renderer.setClearColor(0x09090b, 1);
    this.renderer.clear();

    this.cameraPathVisual.group.visible = false;
    const badges: ProjectedGhostBadge[] = [];

    if (this.settings.viewMode === 'pov-ghost') {
      this.renderPovGhostMode(dt, fullW, fullH, badges);
    } else if (this.settings.viewMode === 'shared-world') {
      this.renderSharedWorldMode(dt, fullW, fullH, badges);
    } else {
      this.renderDualPovMode(dt, fullW, fullH, badges);
    }

    if (!this.suppressAudioForSubframe) {
      this.triggerSoundsForFrame();
    }
    this.latestBadges = badges;
    if (this.badgeFrameListener) {
      this.badgeFrameListener(this.settings.showNametags ? badges : []);
    }
  }

  private triggerSoundsForFrame(): void {
    const canPlay = this.clock.playing && !this.clock.reverse && !this.sound.muted;
    if (!canPlay && this.wasPlayingAudio) {
      this.sound.stopAll();
    } else if (canPlay && !this.wasPlayingAudio) {
      this.sound.unlock();
    }
    this.wasPlayingAudio = canPlay;

    const mode = this.settings.viewMode;
    let activeFocusIdx = 0;
    if (mode === 'pov-ghost') {
      activeFocusIdx = this.slots[this.settings.povSlot]?.track
        ? this.settings.povSlot
        : Math.max(0, this.slots.findIndex((s) => s.track !== null));
    } else if (mode === 'shared-world') {
      activeFocusIdx = this.settings.sharedCameraMode === 'drone' ? this.getEffectiveDroneSlot() :
        this.settings.sharedCameraMode === 'chase' &&
        this.slots[this.settings.chaseSlot]?.track
          ? this.settings.chaseSlot
          : Math.max(0, this.slots.findIndex((s) => s.track !== null));
    } else if (
      mode === 'dual-pov' &&
      (this.settings.layout === 'single-b' || (!this.slots[0].track && this.slots[1].track !== null))
    ) {
      activeFocusIdx = 1;
    }

    const isSplitDual =
      mode === 'dual-pov' &&
      this.settings.layout !== 'single-a' &&
      this.settings.layout !== 'single-b' &&
      this.slots[0].track !== null &&
      this.slots[1].track !== null;

    const effSpeed = this.clock.getEffectiveSpeed();
    const audioRate = this.clock.speedRamp?.enabled ? effSpeed : 1.0;
    const maxTickDelta = Math.max(40, Math.ceil(effSpeed * 24));
    const sought = this.audioSeekRevision !== this.clock.seekRevision;
    this.audioSeekRevision = this.clock.seekRevision;
    let scrubbed = sought;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const demoTick = this.clock.getDemoTickForSlot(i);
      const prev = slot.prevDemoTick;
      slot.prevDemoTick = demoTick;

      if (sought || !canPlay || !slot.track || demoTick === null || prev === null) continue;
      const delta = demoTick - prev;
      if (delta < 0 || delta >= maxTickDelta) {
        scrubbed = true;
        continue;
      }
      if (delta === 0) continue;

      const ghost = i !== activeFocusIdx;
      if (ghost && this.sound.mix.ghost === 0) continue;
      if (mode === 'dual-pov' && ghost && !(isSplitDual && i === 1) && !this.settings.showGhostInDual) continue;
      const ownPov = mode !== 'shared-world' && (!ghost || (isSplitDual && i === 1));
      const camera = mode === 'shared-world' ? this.worldCamera
        : mode === 'dual-pov' && (ownPov ? i : activeFocusIdx) === 1 ? this.cameraB : this.cameraA;
      _listenerRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const cues = replayCues(slot.track);
      const ticksPerSecond = this.clock.tickRate * effSpeed;
      for (let k = nextCue(cues, prev); k < cues.length && cues[k].tick <= demoTick; k++) {
        const cue = cues[k];
        _soundPos.set(cue.x, cue.y, cue.z).sub(camera.position);
        const distance = ownPov && cue.kind === 'launch' ? 0 : _soundPos.length();
        const pan = distance > 1 ? _soundPos.dot(_listenerRight) / Math.max(distance, 80) : 0;
        this.sound.play(cue, distance, pan, ghost,
          (cue.tick - demoTick) / ticksPerSecond, (cue.tick - prev) / ticksPerSecond, audioRate);
      }
    }

    if (scrubbed) {
      this.sound.stopAll();
    }
  }

  private positionPovCamera(slotIndex: number, cam: THREE.PerspectiveCamera, vm: ViewmodelOverlay, dt: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot?.track || !slot.sample.valid) {
      vm.root.visible = false;
      return false;
    }
    const s = slot.sample;
    sourceToThree(s.originX, s.originY, s.originZ + s.viewOffsetZ, _eyeThree);
    applySourceEyeAngles(cam, _eyeThree, s.eyePitch, s.eyeYaw);
    if (slot.track) {
      vm.setPlayerClass(slot.track.metadata.playerClass);
    }
    const shots = slot.track.projectiles;
    let lo = 0, hi = shots.length;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1;
      if (shots[mid].spawnTick <= s.demoTick) lo = mid+1; else hi = mid;
    }
    const rate = slot.track.metadata.tickRate;
    const slotColor = this.getSlotNumColor(slotIndex);
    const { chamsMode } = this.resolveSlotModelConfig(slotIndex);
    vm.setAccentColor(slotColor);
    vm.setPlayerChams({
      mode: chamsMode,
      color: slotColor,
      color2: this.settings.ghostChamsColor2,
      animSpeed: this.settings.ghostChamsAnimSpeed,
      patternScale: this.settings.ghostChamsPatternScale,
      tintStrength: this.settings.ghostTintStrength,
      rimGlow: this.settings.ghostRimGlow,
      opacity: this.settings.ghostOpacity,
    });
    vm.blue = this.settings.tf2TeamSkin === 'blu' || (this.settings.tf2TeamSkin !== 'red' && slotIndex % 2 === 0);
    vm.update(
      this.settings.viewmodel,
      s.activeWeaponId,
      (s.flags & FLAG_ATTACKING) !== 0,
      dt,
      s.demoTick / rate,
      lo ? (s.demoTick - shots[lo - 1].spawnTick) / rate : Infinity,
      s.ammoClip,
    );
    return true;
  }

  private renderPovGhostMode(
    dt: number,
    fullW: number,
    fullH: number,
    badges: ProjectedGhostBadge[],
  ): void {
    // Pick active POV slot (fall back to first loaded slot if selected slot is empty)
    let povIdx = this.settings.povSlot;
    if (!this.slots[povIdx]?.track) {
      const found = this.slots.findIndex((s) => s.track !== null);
      povIdx = found >= 0 ? found : 0;
    }

    const valid = this.positionPovCamera(povIdx, this.cameraA, this.vmA, dt);
    this.vmB.root.visible = false;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const isSelf = i === povIdx;
      const projOp = !isSelf ? this.settings.ghostProjectileOpacity : 1.0;
      slot.ghost.root.visible = !isSelf && slot.sample.valid;
      slot.ghost.setNearFade(42, 125);
      slot.proj.group.visible = slot.sample.valid && this.settings.showProjectiles && projOp > 0.01;
      slot.proj.setGhostStyle(!isSelf);
      slot.smoke.setOpacityMultiplier(projOp);
    }

    const rect = this.fitAspect(0, 0, fullW, fullH);
    this.cameraA.aspect = rect.w / Math.max(1, rect.h);
    this.cameraA.updateProjectionMatrix();
    const smokeH = rect.h * this.renderer.getPixelRatio();
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const projOp = i !== povIdx ? this.settings.ghostProjectileOpacity : 1.0;
      slot.smoke.setProjectionScale(smokeH, this.cameraA.fov, this.settings.rocketSmokeStyle === 'plume');
      slot.smoke.points.visible =
        slot.smoke.hasActivePuffs &&
        slot.sample.valid &&
        this.settings.showProjectiles &&
        this.settings.showRocketSmoke &&
        projOp > 0.01;
    }
    this.vmA.root.visible = valid && this.settings.viewmodel !== 'hidden';

    // For POV + Ghost DoF auto-focus, lock onto closest visible opponent ghost (or fall back to manual slider)
    let povFocusSlot = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.slots.length; i++) {
      if (i === povIdx || !this.slots[i].sample.valid) continue;
      const s = this.slots[i].sample;
      sourceToThree(s.originX, s.originY, s.originZ + 44, _chaseTarget);
      const d = this.cameraA.position.distanceTo(_chaseTarget);
      if (d < bestDist) {
        bestDist = d;
        povFocusSlot = i;
      }
    }
    this.renderSceneWithPostProcess(this.cameraA, rect, povFocusSlot);

    if (valid) {
      this.projectBadges(this.cameraA, rect, fullH, povIdx, 'full', badges);
    }
  }

  private renderSharedWorldMode(
    dt: number,
    fullW: number,
    fullH: number,
    badges: ProjectedGhostBadge[],
  ): void {
    this.vmA.root.visible = false;
    this.vmB.root.visible = false;

    // Identify primary runner vs secondary ghost runners so ghost rocket opacity declutters crowded runs
    let primarySharedIdx = this.getEffectiveRefSlot();
    if (this.settings.sharedCameraMode === 'drone') {
      primarySharedIdx = this.getEffectiveDroneSlot();
    } else if (this.settings.sharedCameraMode === 'chase') {
      if (this.slots[this.settings.chaseSlot]?.sample.valid) {
        primarySharedIdx = this.settings.chaseSlot;
      } else {
        const found = this.slots.findIndex((s) => s.sample.valid);
        primarySharedIdx = found >= 0 ? found : 0;
      }
    }

    let hasStandardSlot = false;
    let hasGhostModelSlot = false;
    let validCount = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i].sample.valid) continue;
      validCount++;
      const cfg = this.resolveSlotModelConfig(i);
      if (cfg.chamsMode === 'standard' && cfg.modelStyle === 'tf2') {
        hasStandardSlot = true;
      } else {
        hasGhostModelSlot = true;
      }
    }
    const mixedStyles = hasStandardSlot && hasGhostModelSlot;

    // Show ALL loaded players as vivid Fresnel racers with shorter fade distance
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const cfg = this.resolveSlotModelConfig(i);
      const isGhostModel = !(cfg.chamsMode === 'standard' && cfg.modelStyle === 'tf2');
      const isSecondary = mixedStyles ? isGhostModel : validCount > 1 && i !== primarySharedIdx;
      const projOp = isSecondary ? this.settings.ghostProjectileOpacity : 1.0;

      slot.ghost.root.visible = slot.sample.valid;
      slot.ghost.setNearFade(12, 35);
      slot.proj.group.visible = slot.sample.valid && this.settings.showProjectiles && projOp > 0.01;
      slot.proj.setGhostStyle(isSecondary);
      slot.smoke.setOpacityMultiplier(projOp);
    }

    this.rocketPovActiveNow = false;

    if (this.settings.sharedCameraMode === 'drone') {
      const targetIdx = primarySharedIdx;
      const target = this.slots[targetIdx];
      const demoTick = this.clock.getDemoTickForSlot(targetIdx);
      if (target?.track && target.sample.valid && demoTick !== null) {
        const s = target.sample;
        const torsoOff = (s.flags & 2) !== 0 ? 32 : 44; // FLAG_DUCKING = 2
        sourceToThree(s.originX, s.originY, s.originZ + torsoOff, _chaseTarget);

        const plan = this.getDisplayedDronePlan(targetIdx);
        if (plan) {
          evaluateDroneTrack(plan, plan.focus ? this.clock.relativeTick : demoTick, _dronePose);
        } else {
          // First plan for this recording is still being calculated.
          target.track.sampleAtDemoTick(demoTick + this.clock.tickRate * 0.5, _droneFutureSample);
          const fx = _droneFutureSample.valid ? _droneFutureSample.originX : s.originX;
          const fy = _droneFutureSample.valid ? _droneFutureSample.originZ + 44 : _chaseTarget.y;
          const fz = _droneFutureSample.valid ? -_droneFutureSample.originY : _chaseTarget.z;
          this.liveDroneFallback.update(
            _chaseTarget.x,
            _chaseTarget.y,
            _chaseTarget.z,
            s.velX,
            s.velZ,
            -s.velY,
            s.eyeYaw,
            fx,
            fy,
            fz,
            demoTick,
            dt,
            this.mainCollider,
            this.getDronePlanConfig(),
            _dronePose,
          );
        }

        if (_dronePose.valid) {
          // Smooth user drag/wheel orbit nudge (0 by default -> exact deterministic plan)
          const nudgeK = 1 - Math.exp(-Math.min(0.05, Math.max(0.001, dt)) / 0.14);
          this.droneNudgeYaw += (this.droneNudgeYawTarget - this.droneNudgeYaw) * nudgeK;
          this.droneNudgePitch += (this.droneNudgePitchTarget - this.droneNudgePitch) * nudgeK;
          this.droneNudgeDist += (this.droneNudgeDistTarget - this.droneNudgeDist) * nudgeK;

          const hasLiveNudge =
            Math.abs(this.droneNudgeYaw) > 0.002 ||
            Math.abs(this.droneNudgePitch) > 0.002 ||
            Math.abs(this.droneNudgeDist - 1.0) > 0.004;

          // Optional cinematic mostly-static Rocket POV overlay on enabled Prespeed / Sync cues
          let inRocketPov = false;
          if (this.settings.rocketPovEnabled && !hasLiveNudge) {
            const solvedCues = this.getSolvedRocketPovCues(targetIdx);
            if (solvedCues.length > 0) {
              inRocketPov = applyRocketPovOverlay(
                solvedCues,
                this.rocketPovDisabledSet,
                target.track.metadata.runId,
                target.track,
                demoTick,
                this.clock.tickRate,
                _chaseTarget.x,
                _chaseTarget.y,
                _chaseTarget.z,
                this.settings.fovDesired,
                this.mainCollider,
                _dronePose,
              );
              this.rocketPovActiveNow = inRocketPov;
            }
          }

          let camX = _dronePose.x;
          let camY = _dronePose.y;
          let camZ = _dronePose.z;
          let yaw = _dronePose.yaw;
          let pitch = _dronePose.pitch;
          let roll = _dronePose.roll;
          let fov = _dronePose.fov;

          if (hasLiveNudge) {
            const ox = camX - _chaseTarget.x;
            const oy = camY - _chaseTarget.y;
            const oz = camZ - _chaseTarget.z;
            const baseDist = Math.hypot(ox, oy, oz) || 1;
            const baseAz = Math.atan2(oz, ox);
            const baseEl = Math.asin(Math.max(-0.98, Math.min(0.98, oy / baseDist)));

            const newAz = baseAz + this.droneNudgeYaw;
            const newEl = Math.max(-0.55, Math.min(1.18, baseEl + this.droneNudgePitch));
            const newDist = Math.max(55, Math.min(900, baseDist * this.droneNudgeDist));
            const cEl = Math.cos(newEl);
            camX = _chaseTarget.x + Math.cos(newAz) * cEl * newDist;
            camY = _chaseTarget.y + Math.sin(newEl) * newDist;
            camZ = _chaseTarget.z + Math.sin(newAz) * cEl * newDist;
            roll *= 0.3;
          }

          // Use the pre-cleared flight directly. Manual orbit, Rocket POV, or live fallback
          // still needs a live collision check.
          const checkedFlight = Boolean(plan?.flightCuts && !hasLiveNudge && !inRocketPov);
          if (!checkedFlight && this.mainCollider?.nodeCount) {
            const livePushRad = 26;
            const liveBoomMargin = 28;
            if (!inRocketPov && (hasLiveNudge || !plan)) {
              const dx = camX - _chaseTarget.x;
              const dy = camY - _chaseTarget.y;
              const dz = camZ - _chaseTarget.z;
              const dist = Math.hypot(dx, dy, dz);
              if (dist > 1) {
                const inv = 1 / dist;
                if (
                  this.mainCollider.raycast(
                    _chaseTarget.x,
                    _chaseTarget.y,
                    _chaseTarget.z,
                    dx * inv,
                    dy * inv,
                    dz * inv,
                    dist,
                    TRI_BLOCK_LOS,
                    _droneRayHit,
                  )
                ) {
                  const safeDist = safeBoomDist(_droneRayHit.t, liveBoomMargin);
                  if (safeDist < dist) {
                    camX = _chaseTarget.x + dx * inv * safeDist;
                    camY = _chaseTarget.y + dy * inv * safeDist;
                    camZ = _chaseTarget.z + dz * inv * safeDist;
                  }
                }
              }
            }
            _dronePushBuf[0] = camX;
            _dronePushBuf[1] = camY;
            _dronePushBuf[2] = camZ;
            this.mainCollider.spherePushOut(_dronePushBuf, livePushRad, 5);
            camX = _dronePushBuf[0];
            camY = _dronePushBuf[1];
            camZ = _dronePushBuf[2];

            // Rescue corner overshoot if spline between 20Hz STV ticks ever touched SOLID/VOID
            if (!inRocketPov && this.mainCollider.classifyPoint(camX, camY, camZ) !== POINT_OPEN) {
              const rdx0 = camX - _chaseTarget.x;
              const rdy0 = camY - _chaseTarget.y;
              const rdz0 = camZ - _chaseTarget.z;
              const rDist = Math.hypot(rdx0, rdy0, rdz0);
              if (rDist > 1) {
                const inv = 1 / rDist;
                if (
                  this.mainCollider.raycast(
                    _chaseTarget.x,
                    _chaseTarget.y,
                    _chaseTarget.z,
                    rdx0 * inv,
                    rdy0 * inv,
                    rdz0 * inv,
                    rDist,
                    TRI_COLLIDE,
                    _droneRayHit,
                  )
                ) {
                  const sd = safeBoomDist(_droneRayHit.t, liveBoomMargin + 2);
                  camX = _chaseTarget.x + rdx0 * inv * sd;
                  camY = _chaseTarget.y + rdy0 * inv * sd;
                  camZ = _chaseTarget.z + rdz0 * inv * sd;
                }
                _dronePushBuf[0] = camX;
                _dronePushBuf[1] = camY;
                _dronePushBuf[2] = camZ;
                this.mainCollider.spherePushOut(_dronePushBuf, Math.max(20, livePushRad - 2), 4);
                camX = _dronePushBuf[0];
                camY = _dronePushBuf[1];
                camZ = _dronePushBuf[2];
              }
            }
          }

          if (hasLiveNudge) {
            // Continuous orientation offset (zero snap across nudge=0 threshold!)
            yaw = yaw - this.droneNudgeYaw;
            pitch = Math.max(-1.26, Math.min(1.26, pitch - this.droneNudgePitch));
          }

          if (!inRocketPov && !hasLiveNudge) {
            _dronePose.x = camX;
            _dronePose.y = camY;
            _dronePose.z = camZ;
            frameDronePlayer(_dronePose, s.originX, s.originZ, -s.originY,
              s.originZ + (s.viewOffsetZ || 64) + 8, fullW / Math.max(1, fullH));
            const partner = plan?.partner?.[raceFrameAt(plan, this.clock.relativeTick)] ?? -1;
            const other = this.slots[partner]?.sample;
            if (other?.valid) widenForPartner(_dronePose, other, fullW / Math.max(1, fullH));
            yaw = _dronePose.yaw;
            pitch = _dronePose.pitch;
            fov = _dronePose.fov;
          }

          this.worldCamera.position.set(camX, camY, camZ);
          this.worldCamera.rotation.order = 'YXZ';
          this.worldCamera.rotation.set(pitch, yaw, roll);
          this.worldCamera.fov = tf2FovToVerticalFov(fov);
        }
      }
    } else if (this.settings.sharedCameraMode === 'chase') {
      let targetIdx = this.settings.chaseSlot;
      if (!this.slots[targetIdx]?.sample.valid) {
        const found = this.slots.findIndex((s) => s.sample.valid);
        targetIdx = found >= 0 ? found : 0;
      }
      const target = this.slots[targetIdx];
      if (target?.sample.valid) {
        const s = target.sample;
        sourceToThree(s.originX, s.originY, s.originZ + 48, _chaseTarget);
        const baseYaw = (s.eyeYaw * Math.PI) / 180;
        const orbitYaw = baseYaw + Math.PI + this.chaseYawOffset;
        const cp = Math.cos(this.chasePitchOffset);
        const sp = Math.sin(this.chasePitchOffset);
        this.worldCamera.fov = tf2FovToVerticalFov(this.settings.fovDesired);
        this.worldCamera.position.set(
          _chaseTarget.x + Math.cos(orbitYaw) * cp * this.chaseDistance,
          _chaseTarget.y + sp * this.chaseDistance,
          _chaseTarget.z - Math.sin(orbitYaw) * cp * this.chaseDistance,
        );
        this.worldCamera.up.set(0, 1, 0);
        this.worldCamera.lookAt(_chaseTarget);
      }
    } else if (this.cameraPathActive && this.cameraKeyframes.length >= 2) {
      // Smooth Cinematic Freecam Keyframe Spline Path!
      const evalFov = evaluateCameraPath(
        this.cameraKeyframes,
        this.clock.relativeTick,
        _pathPos,
        _pathQuat,
        this.settings.fovDesired,
        this.getCameraPathEvalOptions(),
      );
      this.worldCamera.position.copy(_pathPos);
      this.worldCamera.quaternion.copy(_pathQuat);
      this.worldCamera.fov = tf2FovToVerticalFov(evalFov);
    } else {
      // Free-cam
      if (!this.freeCamInitialized) {
        const firstValid = this.slots.findIndex((s) => s.sample.valid);
        if (firstValid >= 0) this.teleportFreeCamToSlot(firstValid);
      }
      this.worldCamera.fov = tf2FovToVerticalFov(this.settings.fovDesired);
      this.worldCamera.position.copy(this.freePos);
      this.worldCamera.rotation.order = 'YXZ';
      this.worldCamera.rotation.y = this.freeYaw;
      this.worldCamera.rotation.x = this.freePitch;
      this.worldCamera.rotation.z = 0;
    }

    const rect = { x: 0, y: 0, w: fullW, h: fullH };
    this.worldCamera.aspect = fullW / Math.max(1, fullH);
    this.worldCamera.updateProjectionMatrix();
    const smokeH = fullH * this.renderer.getPixelRatio();
    const rocketViewSlot = this.settings.sharedCameraMode === 'drone' && this.rocketPovActiveNow
      ? this.slots[this.getEffectiveDroneSlot()] : undefined;
    for (const slot of this.slots) {
      slot.smoke.setProjectionScale(smokeH, this.worldCamera.fov, this.settings.rocketSmokeStyle === 'plume', rocketViewSlot === slot);
      slot.smoke.points.visible =
        slot.smoke.hasActivePuffs &&
        slot.sample.valid &&
        this.settings.showProjectiles &&
        this.settings.showRocketSmoke &&
        slot.proj.group.visible;
    }

    // Render editable 3D keyframe spline/frustum gizmos only while editing in shared-world
    const showPathGizmos =
      this.cameraPathShowGizmos &&
      !this.offlineExportActive &&
      !(this.clock.playing && this.cameraPathActive) &&
      this.cameraKeyframes.length > 0;
    this.cameraPathVisual.update(
      this.cameraKeyframes,
      this.cameraPathSelectedId,
      this.settings.fovDesired,
      showPathGizmos,
      this.getCameraPathEvalOptions(),
    );

    const sharedFocusSlot =
      this.settings.sharedCameraMode === 'drone' || this.settings.sharedCameraMode === 'chase'
        ? primarySharedIdx
        : this.getEffectiveRefSlot();
    this.renderSceneWithPostProcess(this.worldCamera, rect, sharedFocusSlot);

    this.projectBadges(this.worldCamera, rect, fullH, -1, 'full', badges);
  }

  private renderDualPovMode(
    dt: number,
    fullW: number,
    fullH: number,
    badges: ProjectedGhostBadge[],
  ): void {
    this.cameraPathVisual.group.visible = false;
    const validA = this.positionPovCamera(0, this.cameraA, this.vmA, dt);
    const validB = this.positionPovCamera(1, this.cameraB, this.vmB, dt);
    const hasA = this.slots[0].track !== null;
    const hasB = this.slots[1].track !== null;
    const layout = this.settings.layout;

    if (layout === 'single-a' || (hasA && !hasB && layout !== 'single-b')) {
      const rect = this.fitAspect(0, 0, fullW, fullH);
      this.renderDualPane(0, this.cameraA, validA, rect, fullH, 'full', badges);
      return;
    }
    if (layout === 'single-b' || (!hasA && hasB)) {
      const rect = this.fitAspect(0, 0, fullW, fullH);
      this.renderDualPane(1, this.cameraB, validB, rect, fullH, 'full', badges);
      return;
    }

    if (layout === 'stacked') {
      const halfH = Math.floor(fullH / 2);
      const rectA = this.fitAspect(0, halfH, fullW, fullH - halfH);
      const rectB = this.fitAspect(0, 0, fullW, halfH);
      this.renderDualPane(0, this.cameraA, validA, rectA, fullH, 'A', badges);
      this.renderDualPane(1, this.cameraB, validB, rectB, fullH, 'B', badges);
    } else {
      const halfW = Math.floor(fullW / 2);
      const rectA = this.fitAspect(0, 0, halfW, fullH);
      const rectB = this.fitAspect(halfW, 0, fullW - halfW, fullH);
      this.renderDualPane(0, this.cameraA, validA, rectA, fullH, 'A', badges);
      this.renderDualPane(1, this.cameraB, validB, rectB, fullH, 'B', badges);
    }
  }

  private renderDualPane(
    slotIdx: number,
    cam: THREE.PerspectiveCamera,
    valid: boolean,
    rect: { x: number; y: number; w: number; h: number },
    fullH: number,
    pane: 'full' | 'A' | 'B',
    badges: ProjectedGhostBadge[],
  ): void {
    if (rect.w <= 1 || rect.h <= 1) return;

    const showOpponents = this.settings.showGhostInDual;
    const trailsActive = this.settings.trailMode !== 'none';
    const smokeH = rect.h * this.renderer.getPixelRatio();
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const isSelf = i === slotIdx;
      const showThis = isSelf || showOpponents;
      const projOp = !isSelf ? this.settings.ghostProjectileOpacity : 1.0;
      slot.ghost.root.visible = !isSelf && showOpponents && slot.sample.valid;
      slot.ghost.setNearFade(42, 125);
      slot.proj.group.visible =
        this.settings.showProjectiles && slot.sample.valid && showThis && projOp > 0.01;
      slot.proj.setGhostStyle(!isSelf);
      slot.smoke.setOpacityMultiplier(projOp);
      slot.smoke.setProjectionScale(smokeH, cam.fov, this.settings.rocketSmokeStyle === 'plume');
      slot.smoke.points.visible =
        slot.smoke.hasActivePuffs &&
        this.settings.showProjectiles &&
        this.settings.showRocketSmoke &&
        slot.sample.valid &&
        showThis &&
        projOp > 0.01;
      if (slot.ribbon) {
        slot.ribbon.group.visible = trailsActive && showThis;
      }
      if (slot.shotMarks) {
        slot.shotMarks.group.visible = this.settings.tracerMode !== 'none' && showThis;
      }
    }

    this.vmA.root.visible = slotIdx === 0 && valid && this.settings.viewmodel !== 'hidden';
    this.vmB.root.visible = slotIdx === 1 && valid && this.settings.viewmodel !== 'hidden';

    cam.aspect = rect.w / rect.h;
    cam.updateProjectionMatrix();

    this.renderSceneWithPostProcess(cam, rect, -1);

    if (valid && showOpponents) {
      this.projectBadges(cam, rect, fullH, slotIdx, pane, badges);
    }
  }

  private projectBadges(
    cam: THREE.PerspectiveCamera,
    rect: { x: number; y: number; w: number; h: number },
    fullH: number,
    excludeSlot: number,
    pane: 'full' | 'A' | 'B',
    out: ProjectedGhostBadge[],
  ): void {
    cam.updateMatrixWorld();
    for (let i = 0; i < this.slots.length; i++) {
      if (i === excludeSlot) continue;
      const slot = this.slots[i];
      if (!slot.track || !slot.sample.valid || !slot.ghost.root.visible) continue;

      const dist = cam.position.distanceTo(slot.ghost.headWorldPos);
      if (excludeSlot >= 0 && dist < 55) continue; // Hide badge right on top of POV camera

      _projVec.copy(slot.ghost.headWorldPos).project(cam);
      // Behind camera or off-screen
      if (_projVec.z < -1 || _projVec.z > 1) continue;
      if (_projVec.x < -0.96 || _projVec.x > 0.96 || _projVec.y < -0.94 || _projVec.y > 0.94) {
        continue;
      }

      // Convert viewport rect (WebGL bottom-left origin) -> CSS top-left pixel coordinates
      const screenX = rect.x + (_projVec.x * 0.5 + 0.5) * rect.w;
      const webglY = rect.y + (_projVec.y * 0.5 + 0.5) * rect.h;
      const screenY = fullH - webglY;

      const slotRelTick = this.clock.relativeTick + (this.clock.offsets[i] || 0);
      out.push({
        slotIndex: i,
        letter: SLOT_LETTERS[i] ?? String(i + 1),
        playerName: slot.track.metadata.playerName,
        colorHex: this.getSlotCssColor(i),
        x: Math.round(screenX),
        y: Math.round(screenY),
        distanceUnits: Math.round(dist),
        horizontalSpeed: Math.round(slot.sample.horizontalSpeed),
        timeGapSec: lookupTimeGapSec(slot.comparison, slotRelTick),
        pane,
      });
    }
  }

  private fitAspect(
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ): { x: number; y: number; w: number; h: number } {
    if (this.settings.aspect === 'fill') {
      return { x: bx, y: by, w: bw, h: bh };
    }
    const target = this.settings.aspect === '21:9' ? 21 / 9 : 16 / 9;
    const cur = bw / Math.max(1, bh);
    if (cur > target) {
      const w = Math.floor(bh * target);
      return { x: bx + Math.floor((bw - w) / 2), y: by, w, h: bh };
    } else {
      const h = Math.floor(bw / target);
      return { x: bx, y: by + Math.floor((bh - h) / 2), w: bw, h };
    }
  }

  private updateDronePathPreview(): void {
    let plan: DroneTrackData | undefined;
    const isShared = this.settings.viewMode === 'shared-world';
    const slotIdx = this.getManualDroneSlot();
    if ((this.settings.showDroneV3Path || this.settings.sharedCameraMode === 'drone') && isShared) {
      plan = this.getDisplayedDronePlan(this.getEffectiveDroneSlot());
    }
    this.world?.setOpenDoors(plan?.openDoors);
    const meta = this.slots[slotIdx]?.track?.metadata;
    const activeRun = meta?.runId;
    const activePins = activeRun ? this.settings.dronePins[activeRun] ?? [] : [];
    const visible =
      isShared &&
      !this.offlineExportActive &&
      (this.settings.showDroneV3Path || (activePins.length > 0 && this.settings.sharedCameraMode === 'freecam'));
    const pinTickOffset = plan?.focus && meta ? meta.runStartTick + (this.clock.offsets[slotIdx] || 0) : 0;
    this.dronePathVisual.update(
      this.settings.showDroneV3Path ? plan : undefined,
      visible,
      this.settings.dronePathStyle,
      activePins,
      pinTickOffset,
      this.clock.tickRate,
    );
  }

  dispose(): void {
    this.dronePathVisual.dispose();
    this.cameraPathVisual.dispose();
    this.disposed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.detachInputListeners();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.droneWorker) {
      this.droneWorker.terminate();
      this.droneWorker = null;
    }
    this.dronePlans.clear();
    this.mainCollider = null;
    if (this.world) this.world.dispose();
    for (const slot of this.slots) {
      slot.ghost.dispose();
      slot.proj.dispose();
      slot.smoke.dispose();
      slot.ribbon?.dispose();
      slot.shotMarks?.dispose();
    }
    this.vmA.dispose();
    this.vmB.dispose();
    this.postProcess?.dispose();
    this.postProcess = null;
    this.sound.dispose();
    this.renderer.dispose();
  }
}
