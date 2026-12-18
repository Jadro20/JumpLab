import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, EyeOff, Loader2, RotateCcw, X } from 'lucide-react';
import { ClipRecorder } from './engine/ClipRecorder';
import { StudioExportResult } from './engine/StudioExporter';
import { MAX_RUN_SLOTS } from './engine/MasterClock';
import { RunMetadata, RunTrack } from './engine/RunTrack';
import {
  JumpBookmark,
  loadBookmarks,
  loadSavedViewerSettings,
  parseShareHash,
  saveBookmarks,
  saveViewerSettings,
} from './engine/Storage';
import {
  AnalyticsSnapshot,
  DualPovRenderer,
  HudFrameSnapshot,
  SlotModelOverride,
  StratSplitEntry,
  ViewerSettings,
} from './modes/DualPovRenderer';
import { SyncCameraCue } from './engine/RunAnalytics';
import {
  DEFAULT_CHAMS_ANIM_SPEED,
  DEFAULT_CHAMS_COLOR2,
  DEFAULT_CHAMS_PATTERN_SCALE,
  DEFAULT_CHAMS_XRAY_OPACITY,
  modeImpliesXRay,
  resolveCanonicalChamsMode,
} from './render/ChamsStyles';
import { SLOT_CSS_HEX } from './render/GhostPlayer';
import { DEFAULT_WEAPON_CHAMS_CONFIG } from './render/WeaponChams';
import {
  fetchRunTrack,
  fetchUpdateInfo,
  prepareMap,
  prepareTempusRun,
  SseProgressEvent,
  type UpdateInfo,
  uploadLocalBspFile,
} from './ui/api';
import { BookmarksModal } from './ui/BookmarksModal';
import { CinematicsDirectorPanel } from './ui/CinematicsDirectorPanel';
import { ExportModal, LiveRecordLaunchConfig } from './ui/ExportModal';
import { RaceStandingsTower } from './ui/RaceStandingsTower';
import {
  GhostBadges3DLayer,
  GhostBadgesOverlay,
  ShotCadencePill,
} from './ui/GhostBadgesOverlay';
import { formatRunTime, HudDragBox, JumpCrosshairOverlay, JumpHud } from './ui/JumpHud';
import { SpeedoHeighto } from './ui/SpeedoHeighto';
import { RecapModal } from './ui/RecapModal';
import { RunLoaderModal, type LoaderTab } from './ui/RunLoaderModal';
import { ReplayToolbar } from './ui/ReplayToolbar';
import { RunLibrary } from './ui/RunLibrary';
import type { SettingsPage } from './ui/SettingsNavigator';
import {
  ApplyRosterResult,
  FailedTempusRecord,
  RosterSelectionItem,
} from './ui/TempusBrowser';
import { DEFAULT_AUDIO, DEFAULT_MASTER_VOLUME } from './engine/ReplayAudio';
import { DEFAULT_JUMP_HUD_CONFIG, getHudAnchorStyle } from './engine/JumpHudConfig';
import { DEFAULT_DRONE_V4 } from './engine/DroneRace';
import { DEFAULT_DRONE_PATH_STYLE, type DronePin } from './engine/DroneV3';
import { DEFAULT_POST_PROCESS_CONFIG } from './render/PostProcessPipeline';
import { AudioSettings } from './ui/AudioSettings';
import { MovieSequencerPanel } from './ui/MovieSequencerPanel';
import { SettingsModal } from './ui/SettingsModal';
import { ShortcutsModal } from './ui/ShortcutsModal';
import { TransportDeck } from './ui/TransportDeck';
import {
  getDismissedUpdateVersion,
  setDismissedUpdateVersion,
  UpdateDetailsModal,
  UpdateToastPopup,
} from './ui/UpdateNotifier';

export const DEFAULT_VIEWER_SETTINGS: ViewerSettings = {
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
  ghostScale: 1.0,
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
  showTimelineHeatmap: true,
  showHighlights: true,
  previewScale: 1,
  savedGraphics: undefined,
  showShotCadenceHud: true,
  showSpeedoHeighto: true,
  showInputKeys: true,
  jumpHud: { ...DEFAULT_JUMP_HUD_CONFIG },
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

export const App: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<DualPovRenderer | null>(null);
  const recorderRef = useRef<ClipRecorder>(new ClipRecorder());
  const savingClip = useRef(false);
  const loopRecordRef = useRef<{
    active: boolean;
    mode: 'loop' | 'manual';
    endTick: number | null;
    prevLoopEnabled: boolean;
  }>({ active: false, mode: 'manual', endTick: null, prevLoopEnabled: false });

  const [slotMetas, setSlotMetas] = useState<(RunMetadata | null)[]>(
    () => new Array(MAX_RUN_SLOTS).fill(null),
  );
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot>({
    refSlot: 0,
    stats: new Array(MAX_RUN_SLOTS).fill(null),
    comparisons: new Array(MAX_RUN_SLOTS).fill(null),
    checkpointSplits: [],
  });
  const [hud, setHud] = useState<HudFrameSnapshot | null>(null);

  const [viewerSettings, setViewerSettings] = useState<ViewerSettings>(() => ({
    ...DEFAULT_VIEWER_SETTINGS,
    ...loadSavedViewerSettings(),
  }));

  const [bookmarks, setBookmarks] = useState<JumpBookmark[]>(() => loadBookmarks());
  const [loader, setLoader] = useState<{tab?: LoaderTab; demo?: File; search?: string} | null>(null);
  const loaderOpen = loader !== null;
  const [settingsPage, setSettingsPage] = useState<SettingsPage>('view');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsRequest, setSettingsRequest] = useState<{focusSearch: boolean}>();
  const [settingsDockLeft, setSettingsDockLeft] = useState(false);
  const [hudDragMode, setHudDragMode] = useState(false);
  const [syncLabOpen, setSyncLabOpen] = useState(false);
  const [selectedSyncSlot, setSelectedSyncSlot] = useState<number | null>(null);
  const [lockedSyncSlots, setLockedSyncSlots] = useState<number[]>([]);
  const [syncAnchorOffsets, setSyncAnchorOffsets] = useState<number[]>(
    () => new Array(MAX_RUN_SLOTS).fill(0),
  );
  const [syncLabDimOthers, setSyncLabDimOthers] = useState(false);
  const [stratStartTick, setStratStartTick] = useState<number | null>(null);
  const [stratSplits, setStratSplits] = useState<StratSplitEntry[] | null>(null);
  const [audioMixerOpen, setAudioMixerOpen] = useState(false);
  const [sequencerOpen, setSequencerOpen] = useState(false);
  const [directorOpen, setDirectorOpen] = useState(false);
  const [pinPlacementActive, setPinPlacementActive] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [webglContextLost, setWebglContextLost] = useState(false);
  const [hideHud, setHideHud] = useState(false);
  const [showStandingsTower, setShowStandingsTower] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('jumplab.standingsTower.v1') === 'true';
    } catch {
      return false;
    }
  });
  const toggleStandingsTower = useCallback(() => {
    setShowStandingsTower((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('jumplab.standingsTower.v1', next ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [toastInfo, setToastInfo] = useState<string | null>(null);
  const [busyStatus, setBusyStatus] = useState<{ message: string; percent?: number } | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [dismissedUpdateVer, setDismissedUpdateVer] = useState<string | null>(() =>
    getDismissedUpdateVersion(),
  );
  const [updatePopupSnoozed, setUpdatePopupSnoozed] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetchUpdateInfo(false)
      .then((info) => {
        if (active) setUpdateInfo(info);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    setUpdateBusy(true);
    try {
      const info = await fetchUpdateInfo(true);
      setUpdateInfo(info);
      if (info.updateAvailable && info.latestVersion) {
        setDismissedUpdateVersion(null);
        setDismissedUpdateVer(null);
        setUpdatePopupSnoozed(false);
        setUpdateModalOpen(true);
      } else if (info.status === 'offline') {
        setToastInfo('Could not reach GitHub Releases (offline or rate-limited).');
      } else {
        setToastInfo(`JumpLab v${info.currentVersion} is up to date!`);
      }
    } catch {
      setToastInfo('Could not check for updates right now.');
    } finally {
      setUpdateBusy(false);
    }
  }, []);

  const handleDismissUpdate = useCallback(() => {
    const ver = updateInfo?.latestVersion ?? null;
    if (ver) {
      setDismissedUpdateVersion(ver);
      setDismissedUpdateVer(ver);
    }
    setUpdatePopupSnoozed(true);
  }, [updateInfo]);

  const showUpdateNotice = Boolean(
    updateInfo?.updateAvailable &&
      updateInfo.latestVersion &&
      dismissedUpdateVer !== updateInfo.latestVersion,
  );
  const activeUpdateNotice = showUpdateNotice ? updateInfo : null;
  const [toastError, setToastError] = useState<string | null>(null);

  // Ensure full-backdrop modals always dismiss docked side drawers cleanly
  useEffect(() => {
    if (loaderOpen || recapOpen || bookmarksOpen || exportOpen || shortcutsOpen) {
      setAudioMixerOpen(false);
      setSettingsOpen(false);
      setSequencerOpen(false);
      setDirectorOpen(false);
    }
  }, [loaderOpen, recapOpen, bookmarksOpen, exportOpen, shortcutsOpen]);

  useEffect(() => {
    if (!settingsOpen || !['speedo','keys','crosshair'].includes(settingsPage)) setHudDragMode(false);
  }, [settingsOpen, settingsPage]);

  useEffect(() => {
    if (!audioMixerOpen) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') setAudioMixerOpen(false); };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [audioMixerOpen]);

  function toggleAudioMixer() {
    setSettingsOpen(false);
    setSequencerOpen(false);
    setDirectorOpen(false);
    setAudioMixerOpen(open => !open);
  }

  function showSettings(page: SettingsPage) {
    setAudioMixerOpen(false);
    setSequencerOpen(false);
    setDirectorOpen(false);
    setSettingsRequest({focusSearch: false});
    setSettingsPage(page);
    setSettingsOpen(true);
  }

  function toggleSettingsDrawer() {
    setAudioMixerOpen(false);
    setSequencerOpen(false);
    setDirectorOpen(false);
    setSettingsRequest(undefined);
    setSettingsOpen(open => !open);
  }

  // Keep engine synced with Sync Lab interactive mode, selected runner, and dimming
  const syncLabActive = syncLabOpen && (hud?.activeSlotCount ?? 0) >= 2;
  useEffect(() => {
    rendererRef.current?.setSyncLabState(syncLabActive, selectedSyncSlot, syncLabDimOthers);
  }, [syncLabActive, selectedSyncSlot, syncLabDimOthers]);

  // Clear map-specific Sync Lab locks & Strat Start pin when switching maps
  const currentLoadedMap = hud?.mapName ?? null;
  useEffect(() => {
    rendererRef.current?.unlockAllOffsets();
    setLockedSyncSlots([]);
    setStratStartTick(null);
    setStratSplits(null);
    setSyncAnchorOffsets(new Array(MAX_RUN_SLOTS).fill(0));
  }, [currentLoadedMap]);

  // Auto-select a sensible default runner (first non-REF active slot) when opening Sync Lab
  useEffect(() => {
    if (!syncLabActive) return;
    if (selectedSyncSlot !== null && slotMetas[selectedSyncSlot]) return;
    const refIdx = hud?.refSlot ?? viewerSettings.refSlot ?? 0;
    const nonRef = slotMetas.findIndex((m, idx) => m !== null && idx !== refIdx);
    const anySlot = nonRef >= 0 ? nonRef : slotMetas.findIndex((m) => m !== null);
    if (anySlot >= 0) setSelectedSyncSlot(anySlot);
  }, [syncLabActive, selectedSyncSlot, slotMetas, hud?.refSlot, viewerSettings.refSlot]);

  // Sync Lab actions
  const handleToggleSyncLab = useCallback(() => {
    const engine = rendererRef.current;
    setSyncLabOpen((prev) => {
      const next = !prev;
      if (next && engine) {
        setSyncAnchorOffsets([...engine.clock.offsets]);
      }
      return next;
    });
  }, []);

  const handleSyncHereAction = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    const ok = engine.syncRunnersHere();
    if (ok) {
      setSyncAnchorOffsets([...engine.clock.offsets]);
      setStratStartTick(engine.clock.relativeTick);
      setStratSplits(null);
    }
  }, []);

  const handleSyncCheckpointAction = useCallback((cpIdx: number) => {
    const engine = rendererRef.current;
    if (!engine) return;
    const ok = engine.syncRunnersToCheckpoint(cpIdx);
    if (ok) {
      setSyncAnchorOffsets([...engine.clock.offsets]);
      setStratStartTick(engine.clock.relativeTick);
      setStratSplits(null);
    }
  }, []);

  const handleResetSyncAction = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    engine.resetAllOffsets(false);
    setSyncAnchorOffsets([...engine.clock.offsets]);
    setStratSplits(null);
  }, []);

  const handleSetSlotOffset = useCallback((slotIdx: number, offsetTicks: number) => {
    rendererRef.current?.setSlotOffset(slotIdx, offsetTicks);
    setStratSplits(null);
  }, []);

  const handleNudgeSlotOffset = useCallback((slotIdx: number, deltaTicks: number) => {
    rendererRef.current?.nudgeSlotOffset(slotIdx, deltaTicks);
    setStratSplits(null);
  }, []);

  const handleToggleLockSlot = useCallback((slotIdx: number) => {
    setLockedSyncSlots((prev) => {
      const exists = prev.includes(slotIdx);
      const next = exists ? prev.filter((i) => i !== slotIdx) : [...prev, slotIdx];
      rendererRef.current?.setSlotOffsetLocked(slotIdx, !exists);
      return next;
    });
  }, []);

  const handleUnlockAllSlots = useCallback(() => {
    rendererRef.current?.unlockAllOffsets();
    setLockedSyncSlots([]);
  }, []);

  const handleSoloSyncSlot = useCallback((slotIdx: number) => {
    const engine = rendererRef.current;
    if (!engine) return;
    if (engine.syncSingleRunnerHere(slotIdx)) {
      setSyncAnchorOffsets((prev) => {
        const next = [...prev];
        next[slotIdx] = engine.clock.offsets[slotIdx] ?? 0;
        return next;
      });
      setStratSplits(null);
    }
  }, []);

  const handleFocusSlotCamera = useCallback((slotIdx: number) => {
    const engine = rendererRef.current;
    if (!engine) return;
    const cur = engine.getSettings();
    const patch: Partial<ViewerSettings> =
      cur.viewMode === 'pov-ghost'
        ? { povSlot: slotIdx }
        : cur.viewMode === 'shared-world' && cur.sharedCameraMode !== 'freecam'
          ? { chaseSlot: slotIdx, ...(cur.sharedCameraMode === 'drone' && cur.droneVersion === 'v4'
              ? { droneV4: { ...cur.droneV4, mode: 'player' } } : {}) }
          : {};
    if (cur.viewMode === 'shared-world' && cur.sharedCameraMode === 'freecam') {
      engine.teleportFreeCamToSlot(slotIdx);
      return;
    }
    if (Object.keys(patch).length > 0) {
      setViewerSettings((prev) => {
        const next = { ...prev, ...patch };
        engine.updateSettings(next);
        saveViewerSettings(next);
        return next;
      });
    }
  }, []);

  const handleRecenterSyncAnchors = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    setSyncAnchorOffsets([...engine.clock.offsets]);
  }, []);

  const handlePinStratStart = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    setStratStartTick(engine.clock.relativeTick);
    setSyncAnchorOffsets([...engine.clock.offsets]);
    setStratSplits(null);
  }, []);

  const handleReplayStratStart = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine || stratStartTick === null) return;
    engine.clock.seekRelativeTick(stratStartTick);
    engine.clock.playing = true;
    engine.emitHudNow();
  }, [stratStartTick]);

  const handleLoopStrat = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine || stratStartTick === null) return;
    const curTick = engine.clock.relativeTick;
    if (curTick <= stratStartTick + 1) return;
    engine.clock.setLoopA(stratStartTick);
    engine.clock.setLoopB(curTick);
    engine.clock.seekRelativeTick(stratStartTick);
    engine.clock.playing = true;
    engine.emitHudNow();
  }, [stratStartTick]);

  const handleMeasureStratSplit = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine || stratStartTick === null) return;
    const res = engine.measureStratSplit(stratStartTick);
    setStratSplits(res);
  }, [stratStartTick]);

  const syncLabStateRef = useRef({
    open: syncLabOpen,
    selectedSlot: selectedSyncSlot,
    lockedSlots: lockedSyncSlots,
    stratStartTick,
  });
  syncLabStateRef.current = {
    open: syncLabOpen,
    selectedSlot: selectedSyncSlot,
    lockedSlots: lockedSyncSlots,
    stratStartTick,
  };

  const initialSettingsRef = useRef(viewerSettings);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new DualPovRenderer(canvas);
    rendererRef.current = engine;
    engine.updateSettings(initialSettingsRef.current);
    engine.setHudListener((snap) => setHud(snap));
    engine.setContextLostListener((lost) => setWebglContextLost(lost));
    engine.setSyncSlotSelectListener((slotIdx) => {
      setSelectedSyncSlot(slotIdx);
      const name = engine.getRunTrackAt(slotIdx)?.metadata.playerName ?? `Slot ${slotIdx + 1}`;
      setToastInfo(`Sync Lab selected #${slotIdx + 1} ${name} — drag slider or tap [ / ] to align`);
    });

    const onResize = () => engine.resize();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      engine.setContextLostListener(null);
      engine.setSyncSlotSelectListener(null);
      recorderRef.current.dispose();
      engine.dispose();
      rendererRef.current = null;
    };
  }, []);

  const updateViewerSettings = useCallback((partial: Partial<ViewerSettings>) => {
    setViewerSettings((prev) => {
      const next = { ...prev, ...partial };
      rendererRef.current?.updateSettings(next);
      saveViewerSettings(next);
      return next;
    });
  }, []);

  const ensureMapLoaded = useCallback(async (mapName: string) => {
    const engine = rendererRef.current;
    if (!engine || !mapName) return;
    if (engine.getLoadedMapName() === mapName) return;

    setBusyStatus({ message: `Preparing map ${mapName}...`, percent: 15 });
    await prepareMap(mapName, (ev: SseProgressEvent) => {
      setBusyStatus({ message: ev.message, percent: ev.percent });
    });
    setBusyStatus({ message: `Uploading ${mapName} to GPU...`, percent: 95 });
    await engine.loadMap(mapName);
    setAnalytics(engine.getAnalytics());
  }, []);

  const syncSlotsFromEngine = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    const metas: (RunMetadata | null)[] = [];
    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      metas.push(engine.getRunTrackAt(i)?.metadata ?? null);
    }
    setSlotMetas(metas);
    setAnalytics(engine.getAnalytics());
    const curSettings = engine.getSettings();
    setViewerSettings((prev) => ({
      ...prev,
      povSlot: curSettings.povSlot,
      chaseSlot: curSettings.chaseSlot,
      refSlot: engine.getEffectiveRefSlot(),
    }));
  }, []);

  const displayTracks = useCallback(async (tracks: RunTrack[], mapName: string) => {
    const engine = rendererRef.current;
    if (!engine) return;
    engine.replaceRunTracks(tracks);
    syncSlotsFromEngine();
    if (mapName) await ensureMapLoaded(mapName);
    engine.clock.resetToRunStart();
    engine.emitHudNow();
  }, [ensureMapLoaded, syncSlotsFromEngine]);

  const compareCachedPair = useCallback(async (a: RunMetadata, b: RunMetadata) => {
    if (a.mapName !== b.mapName) return;
    setToastError(null);
    setBusyStatus({ message: 'Loading both tracks…', percent: 90 });
    try {
      const tracks = await Promise.all([fetchRunTrack(a.runId), fetchRunTrack(b.runId)]);
      await displayTracks(tracks, a.mapName);
    } catch (err) {
      setToastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyStatus(null);
    }
  }, [displayTracks]);

  const loadRunIntoSlotIndex = useCallback(
    async (slotIndex: number, meta: RunMetadata) => {
      const engine = rendererRef.current;
      if (!engine) return;
      setBusyStatus({ message: `Loading ${meta.playerName} track...`, percent: 90 });
      const track = await fetchRunTrack(meta.runId);

      // If switching to a different map, clear runs from other maps so ghosts never float in wrong map
      const existingTracks: RunTrack[] = [];
      let inserted = false;
      for (let i = 0; i < MAX_RUN_SLOTS; i++) {
        const t = engine.getRunTrackAt(i);
        if (i === slotIndex) {
          existingTracks.push(track);
          inserted = true;
        } else if (t && (!meta.mapName || t.metadata.mapName === meta.mapName)) {
          existingTracks.push(t);
        }
      }
      if (!inserted) {
        existingTracks.push(track);
      }

      await displayTracks(existingTracks, meta.mapName);
    },
    [displayTracks],
  );

  const [failedTempusRecords, setFailedTempusRecords] = useState<
    Record<number, FailedTempusRecord>
  >({});

  /**
   * Loads an ordered list of 1..MAX_RUN_SLOTS Tempus records into contiguous slots `1..N`,
   * reusing already-loaded RunTracks and skipping individual unavailable demos while marking
   * the exact failing player(s) so the rest still download and play cleanly.
   */
  const handleApplyTempusRoster = useCallback(
    async (rawItems: (number | RosterSelectionItem)[]): Promise<ApplyRosterResult> => {
      const engine = rendererRef.current;
      if (!engine || rawItems.length === 0) return { loadedCount: 0, failed: [] };
      const items: RosterSelectionItem[] = rawItems.map((entry) =>
        typeof entry === 'number' ? { id: entry, label: `Record #${entry}` } : entry,
      );
      setToastError(null);
      try {
        const existingByRecordId = new Map<number, RunTrack>();
        for (let i = 0; i < MAX_RUN_SLOTS; i++) {
          const t = engine.getRunTrackAt(i);
          if (t?.metadata.recordId) existingByRecordId.set(t.metadata.recordId, t);
        }

        const seenIds = new Set<number>();
        const uniqueItems: RosterSelectionItem[] = [];
        for (const it of items) {
          if (!seenIds.has(it.id)) {
            seenIds.add(it.id);
            uniqueItems.push(it);
            if (uniqueItems.length >= MAX_RUN_SLOTS) break;
          }
        }

        const orderedTracks: (RunTrack | null)[] = new Array(uniqueItems.length).fill(null);
        const failedList: FailedTempusRecord[] = [];
        const succeededIds: number[] = [];

        // Prepare up to 6 Tempus runs concurrently while preserving exact slot order
        const concurrency = Math.min(6, uniqueItems.length);
        let nextIdx = 0;
        let completedCount = 0;

        const worker = async () => {
          while (true) {
            const idx = nextIdx++;
            if (idx >= uniqueItems.length) return;
            const item = uniqueItems[idx];
            const cached = existingByRecordId.get(item.id);
            if (cached) {
              orderedTracks[idx] = cached;
              succeededIds.push(item.id);
              completedCount++;
              continue;
            }
            try {
              const meta = await prepareTempusRun(item.id, (ev) => {
                setBusyStatus({
                  message: `[${completedCount + 1}/${uniqueItems.length}: ${item.label}] ${ev.message}`,
                  percent: Math.round(((completedCount + (ev.percent ?? 50) / 100) / uniqueItems.length) * 100),
                });
              });
              const track = await fetchRunTrack(meta.runId);
              orderedTracks[idx] = track;
              succeededIds.push(item.id);
            } catch (err) {
              const reason = err instanceof Error ? err.message : String(err);
              failedList.push({ id: item.id, label: item.label, reason });
            } finally {
              completedCount++;
            }
          }
        };

        await Promise.all(Array.from({ length: concurrency }, () => worker()));
        const tracks = orderedTracks.filter((t): t is RunTrack => t !== null);

        if (failedList.length > 0 || succeededIds.length > 0) {
          setFailedTempusRecords((prev) => {
            const next = { ...prev };
            for (const okId of succeededIds) delete next[okId];
            for (const f of failedList) next[f.id] = f;
            return next;
          });
        }

        if (tracks.length === 0) {
          const summary = failedList
            .map((f) => `${f.label}: ${f.reason}`)
            .join(' · ');
          const errMsg = `Failed to load demo(s) — ${summary}`;
          setToastError(errMsg);
          throw new Error(errMsg);
        }

        engine.replaceRunTracks(tracks);
        syncSlotsFromEngine();

        const targetMap = tracks[0]?.metadata.mapName;
        if (targetMap) {
          await ensureMapLoaded(targetMap);
        }

        engine.clock.resetToRunStart();
        engine.clock.playing = true;
        engine.emitHudNow();

        if (failedList.length > 0) {
          const skippedNames = failedList
            .map((f) => `${f.label} (${f.reason})`)
            .join('; ');
          setToastError(
            `Loaded ${tracks.length}/${uniqueItems.length} runs — skipped ${failedList.length} unavailable demo${failedList.length > 1 ? 's' : ''}: ${skippedNames}`,
          );
        }

        return { loadedCount: tracks.length, failed: failedList };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setToastError(msg);
        throw err;
      } finally {
        setBusyStatus(null);
      }
    },
    [ensureMapLoaded, syncSlotsFromEngine],
  );

  const handleLoadTempusPair = useCallback(
    async (recordA: number | null, recordB: number | null) => {
      const items: RosterSelectionItem[] = [];
      if (recordA) items.push({ id: recordA, label: `Record #${recordA}` });
      if (recordB) items.push({ id: recordB, label: `Record #${recordB}` });
      if (items.length === 0) return;
      await handleApplyTempusRoster(items);
    },
    [handleApplyTempusRoster],
  );

  const nextFreeGhostSlot = (() => {
    for (let i = 0; i < MAX_RUN_SLOTS; i++) {
      if (!slotMetas[i]) return i;
    }
    return null;
  })();

  const handleLoadCachedRun = useCallback(
    async (slotIndex: number, meta: RunMetadata) => {
      setToastError(null);
      try {
        await loadRunIntoSlotIndex(slotIndex, meta);
      } catch (err) {
        setToastError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyStatus(null);
      }
    },
    [loadRunIntoSlotIndex],
  );

  const handleRemoveSlot = useCallback(
    (slotIndex: number) => {
      const engine = rendererRef.current;
      if (!engine) return;
      engine.removeRunSlotAt(slotIndex);
      syncSlotsFromEngine();
    },
    [syncSlotsFromEngine],
  );

  const handleLocalBspUploaded = useCallback(async (mapName: string) => {
    const engine = rendererRef.current;
    if (!engine) return;
    setBusyStatus({ message: `Loading ${mapName}...`, percent: 90 });
    try {
      await engine.loadMap(mapName);
      setAnalytics(engine.getAnalytics());
    } finally {
      setBusyStatus(null);
    }
  }, []);

  const showInfoToast = useCallback((msg: string) => {
    setToastInfo(msg);
    setTimeout(() => {
      setToastInfo((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const handleSetRefSlot = useCallback(
    (slotIndex: number) => {
      const engine = rendererRef.current;
      if (!engine) return;
      const track = engine.getRunTrackAt(slotIndex);
      if (!track) return;
      engine.setReferenceSlot(slotIndex);
      const effectiveRef = engine.getEffectiveRefSlot();
      setViewerSettings((prev) => ({ ...prev, refSlot: effectiveRef }));
      setAnalytics(engine.getAnalytics());
      showInfoToast(`Reference run set to ${track.metadata.playerName}`);
    },
    [showInfoToast],
  );

  const handleChangeSlotColor = useCallback(
    (slotIndex: number, hex: string) => {
      setViewerSettings((prev) => {
        const nextColors = [...(prev.slotColors ?? SLOT_CSS_HEX)];
        while (nextColors.length < MAX_RUN_SLOTS) {
          nextColors.push(SLOT_CSS_HEX[nextColors.length % SLOT_CSS_HEX.length]);
        }
        nextColors[slotIndex] = hex;
        const next = { ...prev, slotColors: nextColors };
        rendererRef.current?.updateSettings(next);
        saveViewerSettings(next);
        return next;
      });
    },
    [],
  );

  const getActiveDroneRunContext = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return null;
    const settings = engine.getSettings();
    const preferredIdx = settings.chaseSlot;
    const activeIdx =
      slotMetas[preferredIdx] !== null
        ? preferredIdx
        : slotMetas.findIndex((m) => m !== null);
    if (activeIdx < 0) return null;
    const meta = slotMetas[activeIdx];
    if (!meta) return null;
    const offset = engine.clock.offsets[activeIdx] || 0;
    const demoTick = Math.max(
      meta.startTick,
      Math.min(meta.endTick, Math.round(meta.runStartTick + engine.clock.relativeTick + offset)),
    );
    return { slotIdx: activeIdx, meta, demoTick };
  }, [slotMetas]);

  const handleStartFlyPlacePin = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    engine.clock.playing = false;
    engine.syncFreeCamToCurrentCamera();
    updateViewerSettings({
      viewMode: 'shared-world',
      sharedCameraMode: 'freecam',
      showDroneV3Path: true,
    });
    setPinPlacementActive(true);
    engine.emitHudNow();
  }, [updateViewerSettings]);

  const handleDropDronePin = useCallback(
    (autoPreview: boolean) => {
      const engine = rendererRef.current;
      const ctx = getActiveDroneRunContext();
      if (!engine || !ctx) return;
      const pos = engine.getWorldCameraPosition();
      const newPin: DronePin = {
        id: `pin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        tick: ctx.demoTick,
        x: pos[0],
        y: pos[1],
        z: pos[2],
        windowSec: 2.0,
        strength: 'guide',
      };
      setViewerSettings((prev) => {
        const curList = prev.dronePins[ctx.meta.runId] ?? [];
        const nextList = [...curList, newPin].sort((a, b) => a.tick - b.tick);
        const next: ViewerSettings = {
          ...prev,
          dronePins: { ...prev.dronePins, [ctx.meta.runId]: nextList },
          showDroneV3Path: true,
          ...(autoPreview ? { viewMode: 'shared-world', sharedCameraMode: 'drone' } : {}),
        };
        engine.updateSettings(next);
        saveViewerSettings(next);
        return next;
      });
      setPinPlacementActive(false);
      if (autoPreview) {
        engine.previewDronePin(newPin, ctx.meta.runStartTick, ctx.slotIdx, 2.5);
        setToastInfo(
          `Pinned drone at ${((newPin.tick - ctx.meta.runStartTick) / ctx.meta.tickRate).toFixed(2)}s — previewing in Drone`,
        );
      } else {
        setToastInfo(
          `Pinned drone at ${((newPin.tick - ctx.meta.runStartTick) / ctx.meta.tickRate).toFixed(2)}s`,
        );
      }
    },
    [getActiveDroneRunContext],
  );

  const handlePreviewDronePin = useCallback(
    (pin: DronePin, runStartTick: number, slotIdx: number) => {
      const engine = rendererRef.current;
      if (!engine) return;
      setPinPlacementActive(false);
      engine.previewDronePin(pin, runStartTick, slotIdx, 2.5);
      setViewerSettings((prev) => {
        const next: ViewerSettings = {
          ...prev,
          viewMode: 'shared-world',
          sharedCameraMode: 'drone',
        };
        saveViewerSettings(next);
        return next;
      });
    },
    [],
  );

  const handleAddCameraKeyframe = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    const kf = engine.addCameraKeyframe();
    showInfoToast(`Camera keyframe set @ ${formatRunTime(kf.relTick / engine.clock.tickRate)}`);
  }, [showInfoToast]);

  const stopRecordingClip = useCallback(async () => {
    if (savingClip.current || !loopRecordRef.current.active) return;
    savingClip.current = true;
    const engine = rendererRef.current;
    const state = loopRecordRef.current;
    state.active = false;
    state.endTick = null;
    setIsRecording(false);
    setRecordingSec(0);

    if (engine && state.mode === 'loop') {
      engine.clock.playing = false;
      engine.clock.loopEnabled = state.prevLoopEnabled;
      engine.emitHudNow();
    }

    try {
      const savedName = await recorderRef.current.stopAndDownload();
      if (savedName) showInfoToast(`Saved clip: ${savedName}`);
      else setToastError('No video was recorded. Try a longer clip, a lower frame rate or Studio Render.');
    } catch (error) {
      setToastError(error instanceof Error ? error.message : 'Live capture failed.');
      recorderRef.current.dispose();
    } finally {
      savingClip.current = false;
      engine?.setLiveResolutionOverride(null, null);
    }
  }, [showInfoToast]);

  const refreshClock = useCallback(() => rendererRef.current?.emitHudNow(), []);

  const handleStartLiveRecord = useCallback(
    (cfg: LiveRecordLaunchConfig) => {
      if (loopRecordRef.current.active) {
        stopRecordingClip().catch(() => {});
        return;
      }

      const canvas = canvasRef.current;
      const engine = rendererRef.current;
      if (!canvas || !engine) return;

      const { relativeTick, playing, reverse, loopEnabled } = engine.clock;
      try {
        if (cfg.resolution === '1440p') {
          engine.setLiveResolutionOverride(2560, 1440);
        } else if (cfg.resolution === '1080p') {
          engine.setLiveResolutionOverride(1920, 1080);
        } else {
          // Keep the encoder input stable and even-sized, including fractional preview scales.
          engine.setLiveResolutionOverride(canvas.width, canvas.height);
        }

        const mapLabel = engine.getLoadedMapName() ?? 'clip';
        const resTag = cfg.resolution === 'viewport' ? '' : `-${cfg.resolution}`;
        const audioTrack = engine.getRecordingAudioTrack();
        const { loopA, loopB } = engine.clock;
        const hasLoop = loopA !== null && loopB !== null && Math.abs(loopB - loopA) > 5;

        const recOpts = {
          fps: cfg.fps,
          bitrateMbps: cfg.bitrateMbps,
          codec: cfg.codec,
          includeWatermark: cfg.includeWatermark,
          burnIn: cfg.burnIn,
          getBurnInFrameData: (w: number, h: number) => engine.getBurnInFrameData(w, h),
          onFailure: () => {
            if (loopRecordRef.current.active) void stopRecordingClip();
          },
        };

        if (hasLoop) {
          const lo = Math.min(loopA!, loopB!);
          const hi = Math.max(loopA!, loopB!);
          engine.clock.seekRelativeTick(lo);
          engine.clock.reverse = false;
          engine.clock.loopEnabled = false;
          engine.clock.playing = true;
          engine.emitHudNow();

          loopRecordRef.current = {
            active: true,
            mode: 'loop',
            endTick: hi,
            prevLoopEnabled: loopEnabled,
          };
          recorderRef.current.start(
            canvas,
            audioTrack,
            `jumplab-${mapLabel}${resTag}-loop`,
            recOpts,
          );
        } else {
          if (!engine.clock.playing) {
            engine.clock.playing = true;
            engine.emitHudNow();
          }
          loopRecordRef.current = {
            active: true,
            mode: 'manual',
            endTick: null,
            prevLoopEnabled: loopEnabled,
          };
          recorderRef.current.start(canvas, audioTrack, `jumplab-${mapLabel}${resTag}`, recOpts);
        }
        setIsRecording(true);
        setRecordingSec(0);
      } catch (err) {
        recorderRef.current.dispose();
        loopRecordRef.current.active = false;
        engine.clock.seekRelativeTick(relativeTick);
        Object.assign(engine.clock, { playing, reverse, loopEnabled });
        engine.setLiveResolutionOverride(null, null);
        engine.emitHudNow();
        throw err;
      }
    },
    [stopRecordingClip],
  );

  const handleExportButtonClick = useCallback(() => {
    if (savingClip.current) {
      showInfoToast('Finishing the previous clip…');
      return;
    }
    if (loopRecordRef.current.active) {
      stopRecordingClip().catch(() => {});
      return;
    }
    setExportOpen(true);
  }, [stopRecordingClip, showInfoToast]);

  const handleStudioExportComplete = useCallback(
    (result: StudioExportResult) => {
      showInfoToast(
        `Rendered ${result.filename} (${result.width}×${result.height} @ ${result.fps} FPS · ${result.colorSpaceLabel})`,
      );
    },
    [showInfoToast],
  );

  // Monitor active recording timer + auto-stop at A-B loop end
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRecordingSec(recorderRef.current.elapsedSeconds);
    }, 200);
    return () => window.clearInterval(id);
  }, [isRecording]);

  useEffect(() => {
    if (!isRecording || !hud) return;
    const st = loopRecordRef.current;
    if (!st.active || st.mode !== 'loop' || st.endTick === null) return;
    if (hud.clock.relativeTick >= st.endTick - 0.2 || !hud.clock.playing) {
      stopRecordingClip().catch(() => {});
    }
  }, [isRecording, hud, stopRecordingClip]);

  const handleSaveBookmark = useCallback(
    (label: string) => {
      const engine = rendererRef.current;
      if (!engine) return;
      const curSettings = engine.getSettings();
      const recordIds: number[] = [];
      const playerNames: string[] = [];
      let mapName = engine.getLoadedMapName() ?? '';
      for (let i = 0; i < MAX_RUN_SLOTS; i++) {
        const meta = engine.getRunTrackAt(i)?.metadata;
        if (meta) {
          if (meta.recordId) recordIds.push(meta.recordId);
          playerNames.push(meta.playerName);
          if (!mapName && meta.mapName) mapName = meta.mapName;
        }
      }

      const bm: JumpBookmark = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label,
        createdAt: Date.now(),
        mapName,
        recordIds,
        playerNames,
        relativeTick: engine.clock.relativeTick,
        offsets: [...engine.clock.offsets],
        viewMode: curSettings.viewMode,
        sharedCameraMode: curSettings.sharedCameraMode,
        povSlot: curSettings.povSlot,
        chaseSlot: curSettings.chaseSlot,
        freeCam:
          curSettings.viewMode === 'shared-world' && curSettings.sharedCameraMode === 'freecam'
            ? engine.getFreeCamPose()
            : undefined,
      };
      setBookmarks((prev) => {
        const next = [bm, ...prev];
        saveBookmarks(next);
        return next;
      });
      showInfoToast(`Bookmarked "${label}"`);
    },
    [showInfoToast],
  );

  const handleApplyBookmark = useCallback(
    async (bm: JumpBookmark) => {
      const engine = rendererRef.current;
      if (!engine) return;

      const curIds: number[] = [];
      for (let i = 0; i < MAX_RUN_SLOTS; i++) {
        const rid = engine.getRunTrackAt(i)?.metadata.recordId;
        if (rid) curIds.push(rid);
      }

      const sameRuns =
        bm.recordIds.length > 0 &&
        bm.recordIds.length === curIds.length &&
        bm.recordIds.every((id, idx) => curIds[idx] === id);

      if (bm.recordIds.length > 0 && !sameRuns) {
        try {
          await handleApplyTempusRoster(bm.recordIds);
        } catch {
          return;
        }
      }

      engine.clock.playing = false;
      engine.clock.seekRelativeTick(bm.relativeTick);
      for (let i = 0; i < MAX_RUN_SLOTS; i++) {
        engine.clock.offsets[i] = bm.offsets[i] ?? 0;
      }
      updateViewerSettings({
        viewMode: bm.viewMode,
        sharedCameraMode: bm.sharedCameraMode,
        povSlot: bm.povSlot,
        chaseSlot: bm.chaseSlot,
      });
      if (bm.freeCam) {
        engine.setFreeCamPose(bm.freeCam);
      }
      engine.emitHudNow();
    },
    [handleApplyTempusRoster, updateViewerSettings],
  );

  const handleDeleteBookmark = useCallback((id: string) => {
    setBookmarks((prev) => {
      const next = prev.filter((b) => b.id !== id);
      saveBookmarks(next);
      return next;
    });
  }, []);

  // Support companion extension & bookmark `#compare=8758401,8758402&t=123&off=0,45&mode=pov-ghost` deep links
  useEffect(() => {
    const parseHash = async () => {
      const parsed = parseShareHash(window.location.hash);
      if (!parsed) return;
      try {
        await handleApplyTempusRoster(parsed.recordIds);
        const engine = rendererRef.current;
        if (!engine) return;
        if (typeof parsed.relativeTick === 'number') {
          engine.clock.seekRelativeTick(parsed.relativeTick);
        }
        if (parsed.offsets) {
          for (let i = 0; i < MAX_RUN_SLOTS; i++) {
            engine.clock.offsets[i] = parsed.offsets[i] ?? 0;
          }
        }
        if (parsed.viewMode) {
          updateViewerSettings({ viewMode: parsed.viewMode });
        }
        engine.emitHudNow();
      } catch {
        // Error toast already shown by handleApplyTempusRoster
      }
    };
    parseHash();
    const listener = () => {
      parseHash().catch(() => {});
    };
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, [handleApplyTempusRoster, updateViewerSettings]);

  // Keyboard transport shortcuts (disabled for Space while flying pointer-locked Free-Cam!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (recapOpen) setRecapOpen(false);
        if (bookmarksOpen) setBookmarksOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inputType = tag === 'INPUT' ? (target as HTMLInputElement).type.toLowerCase() : '';
      const isNonTextInput =
        tag === 'INPUT' &&
        (inputType === 'range' || inputType === 'checkbox' || inputType === 'radio' || inputType === 'color');
      if (
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        (tag === 'INPUT' && !isNonTextInput)
      ) {
        return;
      }
      if (isNonTextInput) {
        if (inputType === 'range' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
        if ((inputType === 'checkbox' || inputType === 'radio') && e.key === ' ') return;
      }
      if (loaderOpen || exportOpen || recapOpen || bookmarksOpen || shortcutsOpen) {
        if (bookmarksOpen && e.key.toLowerCase() === 'b') setBookmarksOpen(false);
        if (shortcutsOpen && e.key === '?') setShortcutsOpen(false);
        return;
      }
      if (e.key === ' ' && target?.closest('.settings-panel, .view-menu, .run-library, summary')) return;
      const engine = rendererRef.current;
      if (!engine) return;

      const isFlyingLocked =
        document.pointerLockElement === canvasRef.current &&
        engine.getSettings().viewMode === 'shared-world';

      switch (e.key) {
        case '/':
          if (isFlyingLocked || e.ctrlKey || e.metaKey || e.altKey) return;
          e.preventDefault();
          setAudioMixerOpen(false);
          setSettingsOpen(true);
          setSettingsRequest({focusSearch: true});
          break;
        case ' ':
          if (isFlyingLocked) return; // Space flies UP in pointer-locked Free-Cam
          e.preventDefault();
          engine.clock.togglePlay();
          engine.emitHudNow();
          break;
        case ',':
          e.preventDefault();
          engine.clock.stepTicks(-1);
          engine.emitHudNow();
          break;
        case '.':
          e.preventDefault();
          engine.clock.stepTicks(1);
          engine.emitHudNow();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          engine.clock.seekRelativeTick(
            engine.clock.relativeTick - (e.shiftKey ? 2.0 : 0.5) * engine.clock.tickRate,
          );
          engine.emitHudNow();
          break;
        case 'ArrowRight':
          e.preventDefault();
          engine.clock.seekRelativeTick(
            engine.clock.relativeTick + (e.shiftKey ? 2.0 : 0.5) * engine.clock.tickRate,
          );
          engine.emitHudNow();
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          if (e.shiftKey && syncLabStateRef.current.stratStartTick !== null) {
            engine.clock.seekRelativeTick(syncLabStateRef.current.stratStartTick);
            engine.clock.playing = true;
          } else {
            engine.clock.resetToRunStart();
          }
          engine.emitHudNow();
          break;
        case 'i':
        case 'I':
          e.preventDefault();
          engine.clock.setLoopA();
          engine.emitHudNow();
          break;
        case 'o':
        case 'O':
          e.preventDefault();
          engine.clock.setLoopB();
          engine.emitHudNow();
          break;
        case 'p':
        case 'P': {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          const curSettings = engine.getSettings();
          if (curSettings.viewMode !== 'shared-world') return;
          e.preventDefault();
          if (curSettings.sharedCameraMode !== 'freecam') {
            handleStartFlyPlacePin();
          } else {
            handleDropDronePin(true);
          }
          break;
        }
        case 'Escape':
          if (pinPlacementActive) {
            e.preventDefault();
            setPinPlacementActive(false);
          }
          break;
        case 'm':
        case 'M': {
          e.preventDefault();
          const cur = engine.getSettings();
          updateViewerSettings({ soundMuted: !cur.soundMuted });
          break;
        }
        case 'x':
        case 'X': {
          e.preventDefault();
          const cur = engine.getSettings();
          const currentlyXRay = cur.ghostChamsXRay || modeImpliesXRay(cur.ghostChamsMode);
          const turningOn = !currentlyXRay;
          updateViewerSettings({
            ghostChamsXRay: turningOn,
            ...(modeImpliesXRay(cur.ghostChamsMode)
              ? { ghostChamsMode: resolveCanonicalChamsMode(cur.ghostChamsMode) }
              : {}),
            trailXRay: turningOn,
            tracersXRay: turningOn,
          });
          break;
        }
        case 'n':
        case 'N': {
          e.preventDefault();
          const cur = engine.getSettings();
          updateViewerSettings({ showNametags: !cur.showNametags });
          break;
        }
        case 'h':
        case 'H': {
          e.preventDefault();
          setHideHud((prev) => !prev);
          break;
        }
        case 'k':
        case 'K': {
          const cur = engine.getSettings();
          if (cur.viewMode === 'shared-world' && cur.sharedCameraMode === 'freecam') {
            e.preventDefault();
            handleAddCameraKeyframe();
          }
          break;
        }
        case 'b':
        case 'B': {
          if (isFlyingLocked) return;
          e.preventDefault();
          setBookmarksOpen((prev) => !prev);
          break;
        }
        case '?': {
          e.preventDefault();
          if (document.pointerLockElement === canvasRef.current) {
            document.exitPointerLock?.();
          }
          setShortcutsOpen((prev) => !prev);
          break;
        }
        case 's':
        case 'S': {
          const cur = engine.getSettings();
          // Don't hijack WASD backward flight while in Shared Race Free-Cam
          if (cur.viewMode === 'shared-world' && cur.sharedCameraMode === 'freecam') {
            return;
          }
          e.preventDefault();
          handleSyncHereAction();
          break;
        }
        case 'y':
        case 'Y': {
          if (isFlyingLocked) return;
          e.preventDefault();
          handleToggleSyncLab();
          break;
        }
        case '[':
        case '{': {
          const sl = syncLabStateRef.current;
          if (!sl.open || sl.selectedSlot === null) return;
          if (sl.lockedSlots.includes(sl.selectedSlot)) return;
          e.preventDefault();
          handleNudgeSlotOffset(sl.selectedSlot, e.shiftKey ? -10 : -1);
          break;
        }
        case ']':
        case '}': {
          const sl = syncLabStateRef.current;
          if (!sl.open || sl.selectedSlot === null) return;
          if (sl.lockedSlots.includes(sl.selectedSlot)) return;
          e.preventDefault();
          handleNudgeSlotOffset(sl.selectedSlot, e.shiftKey ? 10 : 1);
          break;
        }
        case 'c':
        case 'C': {
          e.preventDefault();
          const cur = engine.getSettings();
          if (cur.viewMode === 'pov-ghost') {
            updateViewerSettings({ viewMode: 'shared-world', sharedCameraMode: 'drone' });
          } else if (cur.viewMode === 'shared-world' && cur.sharedCameraMode === 'drone') {
            updateViewerSettings({ viewMode: 'shared-world', sharedCameraMode: 'chase' });
          } else if (cur.viewMode === 'shared-world' && cur.sharedCameraMode === 'chase') {
            updateViewerSettings({ viewMode: 'shared-world', sharedCameraMode: 'freecam' });
          } else {
            updateViewerSettings({ viewMode: 'pov-ghost' });
          }
          break;
        }
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8':
        case '9': {
          const idx = Number(e.key) - 1;
          if (!engine.getRunTrackAt(idx)) return;
          e.preventDefault();
          const cur = engine.getSettings();
          if (
            cur.viewMode === 'shared-world' &&
            (cur.sharedCameraMode === 'chase' || cur.sharedCameraMode === 'drone')
          ) {
            updateViewerSettings({ chaseSlot: idx, ...(cur.sharedCameraMode === 'drone' && cur.droneVersion === 'v4'
              ? { droneV4: { ...cur.droneV4, mode: 'player' } } : {}) });
          } else {
            // In POV + Ghost OR Free-Cam, pressing 1-9 enters that runner's First-Person POV
            updateViewerSettings({ viewMode: 'pov-ghost', povSlot: idx });
          }
          break;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    loaderOpen, exportOpen, recapOpen, bookmarksOpen, shortcutsOpen, pinPlacementActive,
    updateViewerSettings,
    handleAddCameraKeyframe,
    handleStartFlyPlacePin,
    handleDropDronePin,
    handleSyncHereAction,
    handleToggleSyncLab,
    handleNudgeSlotOffset,
  ]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (busyStatus || exportOpen || recapOpen || bookmarksOpen || shortcutsOpen) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.bsp') || lower.endsWith('.bsp.bz2')) {
      setBusyStatus({ message: `Compiling ${file.name}...`, percent: 45 });
      try {
        const manifest = await uploadLocalBspFile(file);
        await handleLocalBspUploaded(manifest.mapName);
      } catch (err) {
        setToastError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyStatus(null);
      }
    } else if (lower.endsWith('.dem')) {
      setLoader({tab:'local', demo:file});
    }
  };

  const previewAudio = () => rendererRef.current?.getSoundEngine().preview() ?? Promise.resolve('Viewer unavailable');
  const hasRuns = slotMetas.some((m) => m !== null);
  const activeRefSlot = hud?.refSlot ?? analytics.refSlot ?? viewerSettings.refSlot ?? 0;
  const primaryComparison =
    analytics.comparisons.find((c, i) => i !== activeRefSlot && c !== null) ?? null;

  const hasToast = Boolean(toastError || toastInfo || busyStatus);
  const toastStackNode = hasToast ? (
    <>
      {toastError && (
        <div
          data-hud-panel="toast-error"
          className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-lg border border-rose-500/40 bg-rose-950/95 px-3.5 py-2 text-xs text-rose-200 shadow-lg"
        >
          <span>{toastError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setToastError(null)}
            className="shrink-0 text-rose-300 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}
      {toastInfo && (
        <div
          data-hud-panel="toast-info"
          className="pointer-events-none flex max-w-lg items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/95 px-3.5 py-1.5 text-xs text-emerald-200 shadow-lg"
        >
          <span>{toastInfo}</span>
        </div>
      )}
      {busyStatus && (
        <div
          data-hud-panel="toast-busy"
          className="pointer-events-none w-96 max-w-[90vw] rounded-lg border border-amber-500/40 bg-zinc-950/95 p-2.5 shadow-xl backdrop-blur"
        >
          <div className="flex items-center gap-2 text-xs text-amber-200">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            <span className="truncate">{busyStatus.message}</span>
          </div>
          {typeof busyStatus.percent === 'number' && (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{ width: `${Math.min(100, Math.max(2, busyStatus.percent))}%` }}
              />
            </div>
          )}
        </div>
      )}
    </>
  ) : null;

  const settingsDrawerNode = (
    <SettingsModal
      page={settingsPage}
      request={settingsRequest}
      onPage={setSettingsPage}
      onServerConfigSaved={() => rendererRef.current?.getSoundEngine().refreshSamples()}
      previewAudio={previewAudio}
      open={settingsOpen}
      dockLeft={settingsDockLeft}
      onToggleDock={() => setSettingsDockLeft((p) => !p)}
      onClose={() => {
        setHudDragMode(false);
        setSettingsOpen(false);
      }}
      viewerSettings={viewerSettings}
      onChangeViewerSettings={updateViewerSettings}
      hudDragMode={hudDragMode}
      onToggleHudDragMode={setHudDragMode}
      onResetDefaults={() =>
        updateViewerSettings({
          ...DEFAULT_VIEWER_SETTINGS,
          jumpHud: { ...DEFAULT_JUMP_HUD_CONFIG },
          viewMode: viewerSettings.viewMode,
          povSlot: viewerSettings.povSlot,
          chaseSlot: viewerSettings.chaseSlot,
          refSlot: viewerSettings.refSlot,
          slotColors: [...SLOT_CSS_HEX],
          slotModelOverrides: new Array<SlotModelOverride>(MAX_RUN_SLOTS).fill('global'),
        })
      }
      slotMetas={slotMetas}
      refSlot={activeRefSlot}
      updateInfo={updateInfo}
      updateBusy={updateBusy}
      onCheckUpdates={handleCheckUpdates}
      onOpenUpdateDetails={() => setUpdateModalOpen(true)}
    />
  );

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <ReplayToolbar settings={viewerSettings} change={updateViewerSettings} openSettings={showSettings}
        settingsOpen={settingsOpen} toggleSettings={toggleSettingsDrawer}
        onLoad={() => setLoader({})} onRecap={() => setRecapOpen(true)}
        onBookmarks={() => setBookmarksOpen(true)} bookmarks={bookmarks.length}
        onShortcuts={() => setShortcutsOpen(prev => !prev)} shortcutsOpen={shortcutsOpen}
        onMixer={toggleAudioMixer} mixerOpen={audioMixerOpen}
        onExport={handleExportButtonClick} recording={isRecording} recordingSec={recordingSec}
        hasRuns={hasRuns} mapName={hud?.mapName} fps={hud?.fps}
        hideHud={hideHud} toggleHud={() => setHideHud(prev => !prev)}
        showStandings={showStandingsTower} toggleStandings={toggleStandingsTower}
        activeSlotCount={hud?.activeSlotCount ?? 0}
        updateInfo={activeUpdateNotice}
        onOpenUpdateDetails={() => setUpdateModalOpen(true)}
      />

      {/* Size the WebGL parent, crosshairs and both HUD layers together when docking. */}
      <div className="viewer-stage relative flex min-h-0 flex-1 overflow-hidden" data-recording={isRecording}>
        {settingsOpen && (
          <div className="stage-dock" data-side={settingsDockLeft ? 'left' : 'right'}>
            {settingsDrawerNode}
          </div>
        )}
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-zinc-950">
          <canvas ref={canvasRef} className="block h-full w-full" />

          {webglContextLost && (
            <div
              role="alert"
              className="absolute inset-x-0 top-3 z-40 flex justify-center px-4 pointer-events-none"
            >
              <div className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border border-amber-500/45 bg-zinc-950/95 px-4 py-3 text-xs text-zinc-100 shadow-2xl backdrop-blur-md">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-amber-200">WebGL GPU context lost</div>
                  <div className="text-[11px] text-zinc-400">
                    Waiting for browser GPU recovery… or reload to restore the 3D viewport.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-400"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reload
                </button>
              </div>
            </div>
          )}

          {/* Layer 1 (z-10): Canvas-aligned Crosshairs / Split Divider & Clamped 3D Ghost Nametags */}
          {hud && hasRuns && !hideHud && (
            <>
              <JumpCrosshairOverlay
                viewMode={viewerSettings.viewMode}
                layout={viewerSettings.layout}
                povSlot={viewerSettings.povSlot}
                slotMetas={slotMetas}
                states={hud.states}
                jumpHud={viewerSettings.jumpHud}
              />
              {viewerSettings.viewMode === 'pov-ghost' &&
                viewerSettings.showSpeedoHeighto &&
                (viewerSettings.jumpHud.speedoPosition === 'default' ||
                  viewerSettings.jumpHud.speedoPosition === 'below-crosshair' ||
                  viewerSettings.jumpHud.speedoPosition === 'above-crosshair') &&
                (() => {
                  let activeIdx = viewerSettings.povSlot;
                  if (!slotMetas[activeIdx]) {
                    const found = slotMetas.findIndex((m) => m !== null);
                    activeIdx = found >= 0 ? found : 0;
                  }
                  const activeTelemetry = hud.telemetry[activeIdx];
                  if (!activeTelemetry?.valid) return null;
                  const jh = viewerSettings.jumpHud;
                  const anchor = jh.speedoPosition === 'default' ? 'below-crosshair' : jh.speedoPosition;
                  return (
                    <div className="pointer-events-none absolute inset-0 z-20">
                      <HudDragBox
                        dragMode={hudDragMode}
                        label="Speedo"
                        offsetX={jh.speedoOffsetX}
                        offsetY={jh.speedoOffsetY}
                        onDragOffset={(nx, ny) =>
                          updateViewerSettings({
                            jumpHud: {
                              ...jh,
                              speedoPosition: anchor,
                              speedoOffsetX: nx,
                              speedoOffsetY: ny,
                            },
                          })
                        }
                        className="absolute z-20"
                        style={getHudAnchorStyle(anchor, jh.speedoOffsetX, jh.speedoOffsetY, jh.speedoScale)}
                      >
                        <SpeedoHeighto speedo={activeTelemetry.speedo} variant="pov" config={jh} />
                      </HudDragBox>
                    </div>
                  );
                })()}
              <GhostBadges3DLayer
                renderer={rendererRef.current}
                showNametags={viewerSettings.showNametags}
                nametagScale={viewerSettings.nametagScale}
                nametagCompact={viewerSettings.nametagCompact}
                syncLabActive={syncLabActive}
                selectedSyncSlot={selectedSyncSlot}
                onSelectSyncSlot={(slotIdx) => {
                  setSelectedSyncSlot(slotIdx);
                  const name = slotMetas[slotIdx]?.playerName ?? `Slot ${slotIdx + 1}`;
                  setToastInfo(`Sync Lab selected #${slotIdx + 1} ${name} — drag slider or tap [ / ] to align`);
                }}
              />
              {showStandingsTower && hud.activeSlotCount > 0 && (
                <div
                  className="pointer-events-none absolute left-3 z-30"
                  style={{ top: 68 }}
                >
                  <RaceStandingsTower
                    slotMetas={slotMetas}
                    slotColors={viewerSettings.slotColors}
                    states={hud.states}
                    liveTimeGaps={hud.liveTimeGaps}
                    relativeTick={hud.clock.relativeTick}
                    offsets={hud.clock.offsets}
                    tickRate={hud.clock.tickRate}
                    refSlot={activeRefSlot}
                    focusSlot={
                      viewerSettings.viewMode === 'pov-ghost'
                        ? viewerSettings.povSlot
                        : viewerSettings.sharedCameraMode === 'drone'
                          ? hud.droneFocus
                          : viewerSettings.chaseSlot
                    }
                    onFocusSlot={(idx) => {
                      if (viewerSettings.viewMode === 'pov-ghost') {
                        updateViewerSettings({ povSlot: idx });
                      } else if (viewerSettings.viewMode === 'shared-world') {
                        updateViewerSettings({ chaseSlot: idx });
                      }
                    }}
                    onClose={toggleStandingsTower}
                  />
                </div>
              )}
            </>
          )}

          {/* HUD and replay library */}
          <div className="pointer-events-none absolute inset-0 z-20 flex min-h-0 min-w-0 overflow-hidden">
            <div className="relative h-full min-h-0 min-w-0 flex-1 overflow-hidden">
              {hud && hasRuns && !hideHud && viewerSettings.viewMode === 'dual-pov' && (
                <div className="pointer-events-none flex h-full w-full flex-col overflow-hidden">
                  {toastStackNode && (
                    <div className="flex shrink-0 flex-col items-center gap-1 px-3 pt-2">
                      {toastStackNode}
                    </div>
                  )}
                  <div className="relative min-h-0 flex-1">
                    <JumpHud
                      viewMode={viewerSettings.viewMode}
                      layout={viewerSettings.layout}
                      povSlot={viewerSettings.povSlot}
                      refSlot={activeRefSlot}
                      slotMetas={slotMetas}
                      slotColors={viewerSettings.slotColors}
                      states={hud.states}
                      telemetry={hud.telemetry}
                      showSpeedoHeighto={viewerSettings.showSpeedoHeighto}
                      showInputKeys={viewerSettings.showInputKeys}
                      jumpHud={viewerSettings.jumpHud}
                      relativeTick={hud.clock.relativeTick}
                      offsets={hud.clock.offsets}
                      tickRate={hud.clock.tickRate}
                      onSetRefSlot={handleSetRefSlot}
                      shotCadenceNode={
                        hud.recentShotEvent ? (
                          <ShotCadencePill
                            event={hud.recentShotEvent}
                            slotIndex={hud.recentShotSlot}
                            slotColors={viewerSettings.slotColors}
                          />
                        ) : undefined
                      }
                    />
                  </div>
                </div>
              )}

              {hud &&
                hasRuns &&
                !hideHud &&
                (viewerSettings.viewMode === 'pov-ghost' ||
                  viewerSettings.viewMode === 'shared-world') && (
                  <GhostBadgesOverlay
                    settings={viewerSettings}
                    onSettings={updateViewerSettings}
                    hudDragMode={hudDragMode}
                    viewMode={viewerSettings.viewMode}
                    slotMetas={slotMetas}
                    slotColors={viewerSettings.slotColors}
                    slotModelOverrides={viewerSettings.slotModelOverrides}
                    refSlot={activeRefSlot}
                    states={hud.states}
                    telemetry={hud.telemetry}
                    liveTimeGaps={hud.liveTimeGaps}
                    relativeTick={hud.clock.relativeTick}
                    offsets={hud.clock.offsets}
                    tickRate={hud.clock.tickRate}
                    povSlot={viewerSettings.povSlot}
                    sharedCameraMode={viewerSettings.sharedCameraMode}
                    chaseSlot={viewerSettings.sharedCameraMode === 'drone' ? hud.droneFocus : viewerSettings.chaseSlot}
                    dronePartner={hud.dronePartner}
                    pointerLocked={hud.pointerLocked}
                    freeCamSpeed={hud.freeCamSpeed}
                    trailsActive={viewerSettings.trailMode !== 'none'}
                    cameraKeyframes={hud.cameraKeyframes}
                    cameraPathActive={hud.cameraPathActive}
                    recentShotEvent={hud.recentShotEvent}
                    recentShotSlot={hud.recentShotSlot}
                    toastNode={toastStackNode}
                    droneVersion={viewerSettings.droneVersion}
                    dronePreset={viewerSettings.dronePreset}
                    droneStatus={hud.droneStatus}
                    droneMetrics={hud.droneMetrics}
                    droneHasNudge={hud.droneHasNudge}
                    rocketPovEnabled={viewerSettings.rocketPovEnabled}
                    rocketPovFraming={viewerSettings.rocketPovFraming}
                    onRocketPovFramingChange={(rocketPovFraming) =>
                      updateViewerSettings({ rocketPovFraming })
                    }
                    rocketPovDisabledCues={viewerSettings.rocketPovDisabledCues}
                    activeSyncCues={hud.activeSyncCues}
                    activeSyncRunId={hud.activeSyncRunId}
                    rocketPovActive={hud.rocketPovActive}
                    onEnterPovSlot={(idx) =>
                      updateViewerSettings({ viewMode: 'pov-ghost', povSlot: idx })
                    }
                    onSelectSharedCameraMode={(mode) =>
                      updateViewerSettings({ viewMode: 'shared-world', sharedCameraMode: mode })
                    }
                    onChaseSlot={(idx) =>
                      updateViewerSettings({
                        viewMode: 'shared-world',
                        sharedCameraMode: 'chase',
                        chaseSlot: idx,
                      })
                    }
                    onDroneSlot={(idx) =>
                      updateViewerSettings({
                        viewMode: 'shared-world',
                        sharedCameraMode: 'drone',
                        chaseSlot: idx,
                        ...(viewerSettings.droneVersion === 'v4' ? { droneV4: { ...viewerSettings.droneV4, mode: 'player' } } : {}),
                      })
                    }
                    onTeleportToSlot={(idx) => rendererRef.current?.teleportFreeCamToSlot(idx)}
                    onRemoveSlot={handleRemoveSlot}
                    onSetRefSlot={handleSetRefSlot}
                    onChangeSlotColor={handleChangeSlotColor}
                    onChangeSlotModelOverride={(idx, ov: SlotModelOverride) => {
                      const next = [...viewerSettings.slotModelOverrides];
                      while (next.length < MAX_RUN_SLOTS) next.push('global');
                      next[idx] = ov;
                      updateViewerSettings({ slotModelOverrides: next });
                    }}
                    onAddCameraKeyframe={handleAddCameraKeyframe}
                    onRemoveCameraKeyframe={(id) => rendererRef.current?.removeCameraKeyframe(id)}
                    onJumpCameraKeyframe={(id) => rendererRef.current?.jumpToCameraKeyframe(id)}
                    onClearCameraKeyframes={() => rendererRef.current?.clearCameraKeyframes()}
                    onToggleCameraPath={(active) => rendererRef.current?.setCameraPathActive(active)}
                    onOpenDirector={() => {
                      setSettingsOpen(false);
                      setAudioMixerOpen(false);
                      setSequencerOpen(false);
                      setDirectorOpen((prev) => !prev);
                    }}
                    onCaptureCameraPos={() => rendererRef.current?.getWorldCameraPosition() ?? null}
                    onJumpToDronePin={(pin, runStartTick, slotIdx) => {
                      rendererRef.current?.jumpToDronePin(pin, runStartTick, slotIdx);
                      setViewerSettings((prev) => ({
                        ...prev,
                        viewMode: 'shared-world',
                        sharedCameraMode: 'freecam',
                      }));
                    }}
                    onPreviewDronePin={handlePreviewDronePin}
                    onStartFlyPlacePin={handleStartFlyPlacePin}
                    onChangeDroneVersion={(ver) => updateViewerSettings({ droneVersion: ver })}
                    onChangeDronePreset={(preset) => updateViewerSettings({ dronePreset: preset })}
                    onResetDroneNudge={() => rendererRef.current?.resetDroneNudge()}
                    onToggleRocketPov={(enabled) =>
                      updateViewerSettings({ rocketPovEnabled: enabled })
                    }
                    onToggleRocketPovCue={(cueKey) => {
                      const cur = viewerSettings.rocketPovDisabledCues;
                      const next = cur.includes(cueKey)
                        ? cur.filter((k) => k !== cueKey)
                        : [...cur, cueKey];
                      updateViewerSettings({ rocketPovDisabledCues: next });
                    }}
                    onSetAllRocketPovCues={(
                      runId: string,
                      cues: SyncCameraCue[],
                      enableAll: boolean,
                    ) => {
                      const prefix = `${runId}:`;
                      const others = viewerSettings.rocketPovDisabledCues.filter(
                        (k) => !k.startsWith(prefix),
                      );
                      const next = enableAll
                        ? others
                        : [...others, ...cues.map((c) => `${runId}:${c.id}`)];
                      updateViewerSettings({ rocketPovDisabledCues: next });
                    }}
                    onJumpToSyncCue={(cue: SyncCameraCue) => {
                      const eng = rendererRef.current;
                      if (!eng) return;
                      const droneSlot = hud.droneFocus;
                      const off = eng.clock.offsets[droneSlot] || 0;
                      const targetRelTick = Math.round(
                        (cue.firstSpawnRelSec - 0.45) * eng.clock.tickRate - off,
                      );
                      eng.clock.seekRelativeTick(targetRelTick);
                      eng.emitHudNow();
                    }}
                  />
                )}

              {/* Minimal restore pill when Cinema / Clean HUD mode (Key H) is active */}
              {hud && hasRuns && hideHud && (
                <div className="pointer-events-none flex h-full w-full flex-col justify-end gap-2 p-3">
                  {toastStackNode && (
                    <div className="flex flex-col items-center gap-1.5">{toastStackNode}</div>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setHideHud(false)}
                      className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1 text-[10px] font-medium text-zinc-400 opacity-50 transition hover:opacity-100 hover:text-zinc-100"
                    >
                      <EyeOff className="h-3 w-3" /> HUD Hidden (Press H)
                    </button>
                  </div>
                </div>
              )}

              {!hasRuns && <>
                {!hud?.mapName && <RunLibrary onLoad={(tab, search) => setLoader({tab,search})}
                  onCompare={compareCachedPair} mode={viewerSettings.viewMode}
                  onMode={viewMode => updateViewerSettings({viewMode})}
                  onPlay={handleLoadCachedRun} busy={Boolean(busyStatus)} refresh={settingsOpen || loaderOpen}
                  updateInfo={activeUpdateNotice}
                  onOpenUpdateDetails={() => setUpdateModalOpen(true)}
                  onDismissUpdate={handleDismissUpdate}/>}
                {hasToast && <div className="absolute inset-x-0 bottom-5 z-20 flex flex-col items-center gap-2 px-4">
                  {toastStackNode}
                </div>}
              </>}

              {pinPlacementActive && hasRuns && !hideHud && (
                <div className="pointer-events-auto absolute left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/60 bg-zinc-950/95 px-3 py-1.5 text-[11px] text-amber-100 shadow-2xl backdrop-blur">
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                  <span className="font-semibold">Pin Mode:</span>
                  <span className="text-zinc-300">Fly to angle</span>
                  <button
                    type="button"
                    onClick={() => handleDropDronePin(true)}
                    className="rounded-full bg-emerald-500/25 border border-emerald-400/60 px-2.5 py-0.5 text-[10px] font-bold text-emerald-100 hover:bg-emerald-500/40"
                  >
                    Drop &amp; Preview (P)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDropDronePin(false)}
                    className="rounded-full bg-amber-500/20 border border-amber-400/50 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/35"
                  >
                    Drop &amp; Stay
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinPlacementActive(false)}
                    className="rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-100"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {activeUpdateNotice &&
                hasRuns &&
                !hideHud &&
                !isRecording &&
                !updatePopupSnoozed &&
                !updateModalOpen && (
                  <UpdateToastPopup
                    info={activeUpdateNotice}
                    onDetails={() => setUpdateModalOpen(true)}
                    onSnooze={() => setUpdatePopupSnoozed(true)}
                    onDismiss={handleDismissUpdate}
                  />
                )}
            </div>

          </div>
        </main>
        {sequencerOpen && hasRuns && (
          <MovieSequencerPanel
            open={sequencerOpen}
            onClose={() => setSequencerOpen(false)}
            engine={rendererRef.current}
            hud={hud}
            analytics={analytics}
            slotMetas={slotMetas}
            onToast={setToastInfo}
          />
        )}
        {directorOpen && hasRuns && hud && rendererRef.current && (
          <div className="stage-dock" data-side="right">
            <CinematicsDirectorPanel
              open={directorOpen}
              onClose={() => setDirectorOpen(false)}
              mapName={hud.mapName}
              tickRate={hud.clock.tickRate}
              relativeTick={hud.clock.relativeTick}
              minRelativeTick={hud.clock.minRelativeTick}
              maxRelativeTick={hud.clock.maxRelativeTick}
              loopA={hud.clock.loopA}
              loopB={hud.clock.loopB}
              runners={slotMetas
                .map((m, i) =>
                  m
                    ? {
                        slotIndex: i,
                        label: `${String.fromCharCode(65 + (i % 26))}: ${m.playerName}`,
                        colorHex: viewerSettings.slotColors[i] ?? SLOT_CSS_HEX[i % SLOT_CSS_HEX.length],
                      }
                    : null,
                )
                .filter((x): x is { slotIndex: number; label: string; colorHex: string } => x !== null)}
              keyframes={hud.cameraKeyframes}
              cameraPathActive={hud.cameraPathActive}
              selectedKeyframeId={hud.cameraPathSelectedId}
              defaultLookAtSlot={hud.cameraPathLookAtSlot}
              defaultLookAtHeight={hud.cameraPathLookAtHeight}
              showGizmos={hud.cameraPathShowGizmos}
              onAddKeyframe={handleAddCameraKeyframe}
              onUpdateKeyframe={(id, patch) => rendererRef.current?.updateCameraKeyframe(id, patch)}
              onRemoveKeyframe={(id) => rendererRef.current?.removeCameraKeyframe(id)}
              onClearKeyframes={() => rendererRef.current?.clearCameraKeyframes()}
              onJumpToKeyframe={(id) => rendererRef.current?.jumpToCameraKeyframe(id)}
              onSelectKeyframe={(id) => rendererRef.current?.selectCameraKeyframe(id)}
              onTogglePathActive={(active) => rendererRef.current?.setCameraPathActive(active)}
              onChangeDefaultLookAt={(slot, height) =>
                rendererRef.current?.setCameraPathLookAt(slot, height)
              }
              onToggleGizmos={(show) => rendererRef.current?.setCameraPathShowGizmos(show)}
              onApplyCameraPathData={(data) => rendererRef.current?.applyCameraPathData(data)}
              speedRamp={hud.speedRamp}
              effectiveSpeed={hud.clock.effectiveSpeed}
              onChangeSpeedRamp={(cfg) => rendererRef.current?.setSpeedRamp(cfg)}
              droneVersion={viewerSettings.droneVersion}
              droneStatus={hud.droneStatus}
              droneFocusSlot={hud.droneFocus}
              sharedCameraMode={viewerSettings.sharedCameraMode}
              activeDroneRun={slotMetas[viewerSettings.chaseSlot] ?? slotMetas.find((m) => m !== null) ?? null}
              activeDroneTick={(() => {
                const activeIdx =
                  slotMetas[viewerSettings.chaseSlot] !== null
                    ? viewerSettings.chaseSlot
                    : slotMetas.findIndex((m) => m !== null);
                const meta = activeIdx >= 0 ? slotMetas[activeIdx] : null;
                if (!meta) return undefined;
                return meta.runStartTick + hud.clock.relativeTick + (hud.clock.offsets[activeIdx] ?? 0);
              })()}
              dronePins={(() => {
                const meta = slotMetas[viewerSettings.chaseSlot] ?? slotMetas.find((m) => m !== null);
                return meta ? viewerSettings.dronePins[meta.runId] ?? [] : [];
              })()}
              droneSections={(() => {
                const meta = slotMetas[viewerSettings.chaseSlot] ?? slotMetas.find((m) => m !== null);
                return meta ? viewerSettings.droneSections[meta.runId] ?? [] : [];
              })()}
              showDronePath={viewerSettings.showDroneV3Path}
              dronePathStyle={viewerSettings.dronePathStyle}
              pinPlacementActive={pinPlacementActive}
              onSaveDronePins={(list) => {
                const meta = slotMetas[viewerSettings.chaseSlot] ?? slotMetas.find((m) => m !== null);
                if (!meta) return;
                const next = { ...viewerSettings.dronePins };
                if (list.length) next[meta.runId] = list;
                else delete next[meta.runId];
                updateViewerSettings({ dronePins: next });
              }}
              onSaveDroneSections={(list) => {
                const meta = slotMetas[viewerSettings.chaseSlot] ?? slotMetas.find((m) => m !== null);
                if (!meta) return;
                const next = { ...viewerSettings.droneSections };
                if (list.length) next[meta.runId] = list;
                else delete next[meta.runId];
                updateViewerSettings({ droneSections: next });
              }}
              onToggleDronePath={(show) => updateViewerSettings({ showDroneV3Path: show })}
              onChangeDronePathStyle={(dronePathStyle) => updateViewerSettings({ dronePathStyle })}
              onCaptureCameraPos={() => rendererRef.current?.getWorldCameraPosition() ?? null}
              onStartFlyPlacePin={handleStartFlyPlacePin}
              onDropPinAndPreview={() => handleDropDronePin(true)}
              onDropPinStayFree={() => handleDropDronePin(false)}
              onSwitchCameraMode={(mode) => {
                setPinPlacementActive(false);
                updateViewerSettings({ viewMode: 'shared-world', sharedCameraMode: mode });
              }}
              onJumpToDronePin={(pin) => {
                const activeIdx =
                  slotMetas[viewerSettings.chaseSlot] !== null
                    ? viewerSettings.chaseSlot
                    : slotMetas.findIndex((m) => m !== null);
                const meta = activeIdx >= 0 ? slotMetas[activeIdx] : null;
                if (!meta) return;
                rendererRef.current?.jumpToDronePin(pin, meta.runStartTick, activeIdx);
                setViewerSettings((prev) => ({
                  ...prev,
                  viewMode: 'shared-world',
                  sharedCameraMode: 'freecam',
                }));
              }}
              onPreviewDronePin={(pin) => {
                const activeIdx =
                  slotMetas[viewerSettings.chaseSlot] !== null
                    ? viewerSettings.chaseSlot
                    : slotMetas.findIndex((m) => m !== null);
                const meta = activeIdx >= 0 ? slotMetas[activeIdx] : null;
                if (!meta) return;
                handlePreviewDronePin(pin, meta.runStartTick, activeIdx);
              }}
              onBakeDrone={(opts) => {
                const res = rendererRef.current?.bakeActiveDroneToKeyframes(opts) ?? null;
                if (res && res.keyframes.length >= 2 && opts.activateAfterBake) {
                  updateViewerSettings({ viewMode: 'shared-world', sharedCameraMode: 'freecam' });
                }
                return res;
              }}
            />
          </div>
        )}
        {audioMixerOpen && (
          <div className="stage-dock" data-side="right">
            <div
              id="audio-mixer"
              role="dialog"
              aria-label="Audio mixer"
              data-hud-panel="audio-mixer"
              className="pointer-events-auto flex max-h-full w-[min(324px,90vw)] flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950/96 shadow-2xl backdrop-blur-md"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-3.5 py-2.5">
                <h2 className="text-xs font-semibold text-amber-300">Audio mixer</h2>
                <button
                  type="button"
                  aria-label="Close audio mixer"
                  onClick={() => setAudioMixerOpen(false)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <AudioSettings
                  settings={viewerSettings}
                  onChange={updateViewerSettings}
                  preview={previewAudio}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Transport & Sync Control Deck */}
      {hasRuns && rendererRef.current && hud && (
        <TransportDeck
          clock={rendererRef.current.clock}
          snap={hud.clock}
          onClockMutated={refreshClock}
          hasRuns={hasRuns}
          activeSlotCount={hud.activeSlotCount}
          refSlot={activeRefSlot}
          slotColors={viewerSettings.slotColors}
          cameraKeyframes={hud.cameraKeyframes}
          stats={analytics.stats}
          primaryComparison={primaryComparison}
          comparisons={analytics.comparisons}
          raceTimeline={hud.raceTimeline}
          renderer={rendererRef.current}
          showHighlights={viewerSettings.showHighlights}
          checkpointSplits={analytics.checkpointSplits}
          showHeatmap={viewerSettings.showTimelineHeatmap}
          onSyncHere={handleSyncHereAction}
          onSyncCheckpoint={handleSyncCheckpointAction}
          onResetSync={handleResetSyncAction}
          slotMetas={slotMetas}
          syncLabOpen={syncLabOpen}
          onToggleSyncLab={handleToggleSyncLab}
          sequencerOpen={sequencerOpen}
          onToggleSequencer={() => {
            setSettingsOpen(false);
            setAudioMixerOpen(false);
            setDirectorOpen(false);
            setSequencerOpen((prev) => !prev);
          }}
          selectedSyncSlot={selectedSyncSlot}
          lockedSyncSlots={lockedSyncSlots}
          syncAnchorOffsets={syncAnchorOffsets}
          syncLabDimOthers={syncLabDimOthers}
          stratStartTick={stratStartTick}
          stratSplits={stratSplits}
          onSelectSyncSlot={setSelectedSyncSlot}
          onSetSlotOffset={handleSetSlotOffset}
          onNudgeSlotOffset={handleNudgeSlotOffset}
          onToggleLockSlot={handleToggleLockSlot}
          onUnlockAllSlots={handleUnlockAllSlots}
          onSoloSyncSlot={handleSoloSyncSlot}
          onFocusSlotCamera={handleFocusSlotCamera}
          onRecenterSyncAnchors={handleRecenterSyncAnchors}
          onToggleSyncLabDimOthers={() => setSyncLabDimOthers((prev) => !prev)}
          onPinStratStart={handlePinStratStart}
          onClearStratStart={() => {
            setStratStartTick(null);
            setStratSplits(null);
          }}
          onReplayStratStart={handleReplayStratStart}
          onLoopStrat={handleLoopStrat}
          onMeasureStratSplit={handleMeasureStratSplit}
          onClearStratSplits={() => setStratSplits(null)}
        />
      )}


      {/* Modals (z-50; SettingsModal is docked beside <main> above so it never overlaps Top Bar, Transport Deck, or HUDs) */}
      <RunLoaderModal
        open={loaderOpen}
        initialTab={loader?.tab}
        initialSearch={loader?.search}
        droppedDemo={loader?.demo}
        onClose={() => setLoader(null)}
        currentMapName={hud?.mapName}
        loadedMetas={slotMetas}
        failedTempusRecords={failedTempusRecords}
        onApplyTempusRoster={handleApplyTempusRoster}
        onLoadTempusPair={handleLoadTempusPair}
        onLoadCachedRun={handleLoadCachedRun}
        nextFreeGhostSlot={nextFreeGhostSlot}
        onLocalBspUploaded={handleLocalBspUploaded}
        busyMessage={busyStatus?.message ?? null}
      />
      <RecapModal
        open={recapOpen}
        onClose={() => setRecapOpen(false)}
        refSlot={activeRefSlot}
        slotColors={viewerSettings.slotColors}
        stats={analytics.stats}
        comparisons={analytics.comparisons}
        checkpointSplits={analytics.checkpointSplits}
        tickRate={hud?.clock.tickRate ?? 200 / 3}
        onSetRefSlot={handleSetRefSlot}
        onSeekRelativeTick={(rt) => {
          rendererRef.current?.clock.seekRelativeTick(rt);
          rendererRef.current?.emitHudNow();
        }}
        onSyncAndWatchCheckpoint={(cpIdx) => {
          const eng = rendererRef.current;
          if (!eng) return;
          eng.syncRunnersToCheckpoint(cpIdx);
          eng.clock.playing = true;
          eng.emitHudNow();
        }}
      />
      <BookmarksModal
        open={bookmarksOpen}
        onClose={() => setBookmarksOpen(false)}
        bookmarks={bookmarks}
        canSaveCurrent={hasRuns}
        defaultLabel={
          hud
            ? `${hud.mapName ?? 'Jump'} · ${formatRunTime(hud.clock.relativeTick / hud.clock.tickRate)}`
            : 'Saved Jump'
        }
        currentSummary={
          hud
            ? `${hud.mapName ?? 'No map'} @ ${formatRunTime(hud.clock.relativeTick / hud.clock.tickRate)} · ${hud.activeSlotCount} run(s)`
            : ''
        }
        onSaveBookmark={handleSaveBookmark}
        onApplyBookmark={handleApplyBookmark}
        onDeleteBookmark={handleDeleteBookmark}
      />
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        engine={rendererRef.current}
        hud={hud}
        onStartLiveRecord={handleStartLiveRecord}
        onExportComplete={handleStudioExportComplete}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <UpdateDetailsModal
        open={updateModalOpen}
        info={updateInfo}
        onClose={() => setUpdateModalOpen(false)}
        onDismiss={handleDismissUpdate}
      />
    </div>
  );
};
