import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  Box,
  Circle,
  Columns2,
  EyeOff,
  FolderOpen,
  Ghost,
  Globe,
  HelpCircle,
  Layers,
  Loader2,
  RotateCcw,
  Route,
  Rows2,
  Settings,
  Square,
  Sun,
  User,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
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
  DualLayout,
  DualPovRenderer,
  HudFrameSnapshot,
  SlotModelOverride,
  StratSplitEntry,
  ViewerSettings,
  ViewMode,
} from './modes/DualPovRenderer';
import { SyncCameraCue } from './engine/RunAnalytics';
import { SLOT_CSS_HEX } from './render/GhostPlayer';
import { TrailWindowMode } from './render/TrajectoryRibbon';
import {
  fetchRunTrack,
  prepareMap,
  prepareTempusRun,
  SseProgressEvent,
  uploadLocalBspFile,
} from './ui/api';
import { BookmarksModal } from './ui/BookmarksModal';
import { ExportModal, LiveRecordLaunchConfig } from './ui/ExportModal';
import {
  GhostBadges3DLayer,
  GhostBadgesOverlay,
  ShotCadencePill,
} from './ui/GhostBadgesOverlay';
import { formatRunTime, HudDragBox, JumpCrosshairOverlay, JumpHud } from './ui/JumpHud';
import { SpeedoHeighto } from './ui/SpeedoHeighto';
import { RecapModal } from './ui/RecapModal';
import { RunLoaderModal } from './ui/RunLoaderModal';
import {
  ApplyRosterResult,
  FailedTempusRecord,
  RosterSelectionItem,
} from './ui/TempusBrowser';
import { DEFAULT_AUDIO } from './engine/ReplayAudio';
import { DEFAULT_JUMP_HUD_CONFIG, getHudAnchorStyle } from './engine/JumpHudConfig';
import { AudioSettings } from './ui/AudioSettings';
import { SettingsModal } from './ui/SettingsModal';
import { ShortcutsModal } from './ui/ShortcutsModal';
import { TransportDeck } from './ui/TransportDeck';

const DEFAULT_VIEWER_SETTINGS: ViewerSettings = {
  viewMode: 'dual-pov',
  layout: 'side-by-side',
  aspect: 'fill',
  fovDesired: 90,
  viewmodel: 'right',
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
  soundMuted: false,
  soundVolume: 0.4,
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
  droneV3Overrides: {},
  droneSections: {},
  showDroneV3Path: false,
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
  const [loaderOpen, setLoaderOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  const [recapOpen, setRecapOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [webglContextLost, setWebglContextLost] = useState(false);
  const [hideHud, setHideHud] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [toastInfo, setToastInfo] = useState<string | null>(null);
  const [busyStatus, setBusyStatus] = useState<{ message: string; percent?: number } | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  // Ensure full-backdrop modals always dismiss docked side drawers cleanly
  useEffect(() => {
    if (loaderOpen || recapOpen || bookmarksOpen || exportOpen || shortcutsOpen) {
      setAudioMixerOpen(false);
      setSettingsOpen(false);
    }
  }, [loaderOpen, recapOpen, bookmarksOpen, exportOpen, shortcutsOpen]);

  // Dismiss Audio Mixer on Escape
  useEffect(() => {
    if (!audioMixerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAudioMixerOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [audioMixerOpen]);

  const toggleAudioMixer = useCallback(() => {
    setAudioMixerOpen((prev) => {
      const next = !prev;
      if (next) setSettingsOpen(false);
      return next;
    });
  }, []);

  const toggleSettingsDrawer = useCallback(() => {
    setSettingsOpen((prev) => {
      const next = !prev;
      if (next) setAudioMixerOpen(false);
      return next;
    });
  }, []);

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
          ? { chaseSlot: slotIdx }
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

      engine.replaceRunTracks(existingTracks);
      syncSlotsFromEngine();

      if (meta.mapName) {
        await ensureMapLoaded(meta.mapName);
      }
      engine.clock.resetToRunStart();
      engine.emitHudNow();
    },
    [ensureMapLoaded, syncSlotsFromEngine],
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

  const handleAddCameraKeyframe = useCallback(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    const kf = engine.addCameraKeyframe();
    showInfoToast(`Camera keyframe set @ ${formatRunTime(kf.relTick / engine.clock.tickRate)}`);
  }, [showInfoToast]);

  const stopRecordingClip = useCallback(async () => {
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

    const savedName = await recorderRef.current.stopAndDownload();
    engine?.setLiveResolutionOverride(null, null);
    if (savedName) {
      showInfoToast(`Saved clip: ${savedName}`);
    }
  }, [showInfoToast]);

  const handleStartLiveRecord = useCallback(
    (cfg: LiveRecordLaunchConfig) => {
      if (loopRecordRef.current.active) {
        stopRecordingClip().catch(() => {});
        return;
      }

      const canvas = canvasRef.current;
      const engine = rendererRef.current;
      if (!canvas || !engine) return;

      try {
        if (cfg.resolution === '1440p') {
          engine.setLiveResolutionOverride(2560, 1440);
        } else if (cfg.resolution === '1080p') {
          engine.setLiveResolutionOverride(1920, 1080);
        } else {
          engine.setLiveResolutionOverride(null, null);
        }

        const mapLabel = engine.getLoadedMapName() ?? 'clip';
        const resTag = cfg.resolution === 'viewport' ? '' : `-${cfg.resolution}`;
        const audioTrack = engine.getRecordingAudioTrack();
        const { loopA, loopB, loopEnabled } = engine.clock;
        const hasLoop = loopA !== null && loopB !== null && Math.abs(loopB - loopA) > 5;

        const recOpts = {
          fps: cfg.fps,
          bitrateMbps: cfg.bitrateMbps,
          codec: cfg.codec,
          includeWatermark: cfg.includeWatermark,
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
        engine.setLiveResolutionOverride(null, null);
        setToastError(err instanceof Error ? err.message : String(err));
      }
    },
    [stopRecordingClip],
  );

  const handleExportButtonClick = useCallback(() => {
    if (loopRecordRef.current.active) {
      stopRecordingClip().catch(() => {});
      return;
    }
    setExportOpen(true);
  }, [stopRecordingClip]);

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
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      const engine = rendererRef.current;
      if (!engine) return;

      const isFlyingLocked =
        document.pointerLockElement === canvasRef.current &&
        engine.getSettings().viewMode === 'shared-world';

      switch (e.key) {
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
          const turningOn = cur.ghostChamsMode !== 'xray' && cur.ghostChamsMode !== 'xray-glow';
          updateViewerSettings({
            ghostChamsMode: turningOn ? 'xray' : 'normal',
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
            updateViewerSettings({ chaseSlot: idx });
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
    updateViewerSettings,
    handleAddCameraKeyframe,
    handleSyncHereAction,
    handleToggleSyncLab,
    handleNudgeSlotOffset,
  ]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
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
      setLoaderOpen(true);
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
    />
  );

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      {/* Top Toolbar: strictly single-row at 1280x720 and 1920x1080 with zero wrapping or clipping */}
      <header className="relative z-30 flex h-11 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-zinc-800 bg-zinc-950 px-2.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex shrink-0 items-center gap-1.5 font-bold tracking-tight text-zinc-100">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-amber-500 text-[11px] font-black text-zinc-950">
              JL
            </span>
            <span className="hidden whitespace-nowrap 2xl:inline">JumpLab</span>
          </div>

          <button
            type="button"
            onClick={() => setLoaderOpen(true)}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            Load Runs
          </button>

          {/* Primary 3-Mode Switcher */}
          <div className="flex shrink-0 items-center rounded-md border border-zinc-800 bg-zinc-900 p-0.5">
            {(
              [
                ['dual-pov', Columns2, 'Dual POV'],
                ['pov-ghost', Ghost, 'POV + Ghost'],
                ['shared-world', Globe, 'Shared Race'],
              ] as [ViewMode, React.FC<{ className?: string }>, string][]
            ).map(([mode, Icon, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => updateViewerSettings({ viewMode: mode })}
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-semibold transition ${
                  viewerSettings.viewMode === mode
                    ? 'bg-zinc-700 text-amber-400'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          {hud?.mapName && (
            <span
              title={hud.mapName}
              className="hidden max-w-[180px] shrink-0 truncate rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300 2xl:inline-block"
            >
              {hud.mapName}
            </span>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex shrink-0 items-center gap-1">
          {/* Dual POV Layout sub-controls */}
          {viewerSettings.viewMode === 'dual-pov' && (
            <>
              <div className="flex shrink-0 items-center rounded-md border border-zinc-800 bg-zinc-900 p-0.5">
                {(
                  [
                    ['side-by-side', Columns2, 'Side-by-Side Dual POV'],
                    ['stacked', Rows2, 'Stacked Dual POV'],
                    ['single-a', Square, 'Single POV (Run A)'],
                  ] as [DualLayout, React.FC<{ className?: string }>, string][]
                ).map(([mode, Icon, label]) => (
                  <button
                    key={mode}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => updateViewerSettings({ layout: mode })}
                    className={`rounded p-1 transition ${
                      viewerSettings.layout === mode
                        ? 'bg-zinc-700 text-amber-400'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>

              <button
                type="button"
                title="Show Opponent Ghost inside Dual POV panes"
                aria-label="Toggle Opponent Ghosts"
                onClick={() =>
                  updateViewerSettings({ showGhostInDual: !viewerSettings.showGhostInDual })
                }
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border p-1.5 text-[11px] font-medium transition 2xl:px-2 2xl:py-1 ${
                  viewerSettings.showGhostInDual
                    ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Ghost className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden 2xl:inline">Ghosts</span>
              </button>
            </>
          )}

          <button
            type="button"
            title={
              viewerSettings.ghostChamsMode === 'standard'
                ? 'All Runners = Standard TF2 Models (click to switch others to Ghosts)'
                : viewerSettings.refStandardModel && viewerSettings.ghostChamsMode === 'normal'
                  ? 'REF = Standard TF2, Others = Ghosts (click to render all runners as Standard TF2)'
                  : 'Ghost/Chams Shading (click to switch all runners to Standard TF2 Models)'
            }
            onClick={() =>
              updateViewerSettings({
                ghostModelStyle: 'tf2',
                ghostChamsMode:
                  viewerSettings.ghostChamsMode === 'standard' ? 'normal' : 'standard',
              })
            }
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              viewerSettings.ghostChamsMode === 'standard'
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <User className="h-3.5 w-3.5 shrink-0" />
            {viewerSettings.ghostChamsMode === 'standard' ? (
              <>
                <span className="2xl:hidden">TF2</span>
                <span className="hidden 2xl:inline">TF2 Models</span>
              </>
            ) : (
              <span>Chams</span>
            )}
          </button>

          <button
            type="button"
            title="Cycle player movement trail: 10s rolling → Full run → Off"
            onClick={() => {
              const order: TrailWindowMode[] = ['10s', 'full', 'none'];
              const next = order[(order.indexOf(viewerSettings.trailMode) + 1) % order.length];
              updateViewerSettings({ trailMode: next });
            }}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              viewerSettings.trailMode !== 'none'
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Route className="h-3.5 w-3.5 shrink-0" />
            <span>Trails: {viewerSettings.trailMode === 'none' ? 'Off' : viewerSettings.trailMode}</span>
          </button>

          <button
            type="button"
            title="Cycle shot tracers and impact marks"
            className="shrink-0 whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:border-zinc-500"
            onClick={() => {
              const modes: TrailWindowMode[] = ['10s', 'full', 'none'];
              updateViewerSettings({
                tracerMode: modes[(modes.indexOf(viewerSettings.tracerMode) + 1) % 3],
              });
            }}
          >
            Tracers: {viewerSettings.tracerMode === 'none' ? 'Off' : viewerSettings.tracerMode}
          </button>

          <button
            type="button"
            disabled={!hasRuns}
            title="Open Run Recap & Time-Loss Analysis"
            aria-label="Run Recap"
            onClick={() => setRecapOpen(true)}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-[11px] font-medium text-zinc-300 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-40 2xl:px-2 2xl:py-1"
          >
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden 2xl:inline">Recap</span>
          </button>

          <button
            type="button"
            title="Toggle Fullbright Lighting (mat_fullbright)"
            aria-label="Toggle Fullbright"
            onClick={() =>
              updateViewerSettings({ fullbright: !viewerSettings.fullbright })
            }
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border p-1.5 text-[11px] font-medium transition 2xl:px-2 2xl:py-1 ${
              viewerSettings.fullbright
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sun className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden 2xl:inline">Fullbright</span>
          </button>

          <button
            type="button"
            title="Toggle Trigger Wireframes (Cyan = Teleport, Green = Trigger)"
            aria-label="Toggle Triggers"
            onClick={() =>
              updateViewerSettings({ showTriggers: !viewerSettings.showTriggers })
            }
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border p-1.5 text-[11px] font-medium transition 2xl:px-2 2xl:py-1 ${
              viewerSettings.showTriggers
                ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden 2xl:inline">Triggers</span>
          </button>

          <button
            type="button"
            title="Toggle Playerclip Brush Wireframes (Pink = toolsplayerclip)"
            aria-label="Toggle Playerclips"
            onClick={() =>
              updateViewerSettings({ showPlayerclips: !viewerSettings.showPlayerclips })
            }
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border p-1.5 text-[11px] font-medium transition 2xl:px-2 2xl:py-1 ${
              viewerSettings.showPlayerclips
                ? 'border-pink-500/50 bg-pink-500/20 text-pink-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Box className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden 2xl:inline">Clips</span>
          </button>

          <button
            type="button"
            title={
              viewerSettings.soundMuted
                ? 'Unmute Weapon & Detonation Sounds (M)'
                : 'Mute Weapon & Detonation Sounds (M)'
            }
            aria-label={viewerSettings.soundMuted ? 'Unmute audio' : 'Mute audio'}
            onClick={() =>
              updateViewerSettings({ soundMuted: !viewerSettings.soundMuted })
            }
            className={`shrink-0 rounded-md border p-1.5 transition ${
              !viewerSettings.soundMuted
                ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                : 'border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {viewerSettings.soundMuted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            aria-label="Audio mixer"
            aria-expanded={audioMixerOpen}
            aria-controls="audio-mixer"
            onClick={toggleAudioMixer}
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              audioMixerOpen
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400'
            }`}
          >
            Mix ▾
          </button>

          {hud && (
            <span className="hidden shrink-0 whitespace-nowrap font-mono text-[11px] text-zinc-500 tabular-nums xl:inline-block">
              {hud.fps} FPS
            </span>
          )}

          <button
            type="button"
            disabled={!hasRuns && !isRecording}
            title={
              isRecording
                ? 'Stop recording & download clip'
                : 'Export / Render Studio (1080p / 1440p / 4K YouTube export or Quick Live Record)'
            }
            aria-label={isRecording ? 'Stop recording' : 'Export video'}
            onClick={handleExportButtonClick}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border text-[11px] font-medium transition disabled:opacity-40 ${
              isRecording
                ? 'border-rose-500 bg-rose-500/25 px-2 py-1 text-rose-200 animate-pulse'
                : 'border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:border-amber-500/50 hover:text-amber-300 2xl:px-2 2xl:py-1'
            }`}
          >
            {isRecording ? (
              <>
                <Circle className="h-3 w-3 shrink-0 fill-rose-500 text-rose-500" />
                <span className="font-mono tabular-nums">
                  REC {formatRunTime(recordingSec).slice(0, 4)}
                </span>
              </>
            ) : (
              <>
                <Video className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden 2xl:inline">Export</span>
              </>
            )}
          </button>

          <button
            type="button"
            title="Jump & Camera Bookmarks (B)"
            aria-label="Bookmarks"
            onClick={() => setBookmarksOpen(true)}
            className="relative shrink-0 rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:border-amber-500/50 hover:text-amber-300"
          >
            <Bookmark className="h-3.5 w-3.5" />
            {bookmarks.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-zinc-950">
                {bookmarks.length}
              </span>
            )}
          </button>

          <button
            type="button"
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard shortcuts"
            aria-expanded={shortcutsOpen}
            onClick={() => setShortcutsOpen((prev) => !prev)}
            className={`shrink-0 whitespace-nowrap rounded-md border p-1.5 transition ${
              shortcutsOpen
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-amber-500/50 hover:text-amber-300'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Settings"
            aria-label="Settings"
            aria-expanded={settingsOpen}
            onClick={toggleSettingsDrawer}
            className={`shrink-0 rounded-md border p-1.5 transition ${
              settingsOpen
                ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Single-Canvas WebGL2 Viewport + Non-Overlapping Safe-Area Overlay Stage */}
      <main className="relative min-h-0 flex-1 overflow-hidden bg-zinc-950">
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
          </>
        )}

        {/* Layer 2 (z-20): Deterministic Flex Safe-Area Overlay Stage (Left Drawer | Center HUD Stage | Right Drawer) */}
        <div className="pointer-events-none absolute inset-0 z-20 flex min-h-0 min-w-0 overflow-hidden">
          {/* Left Side Drawer Slot (Settings when docked left) */}
          {settingsOpen && settingsDockLeft && (
            <div className="h-full shrink-0 p-2 pr-0">{settingsDrawerNode}</div>
          )}

          {/* Center HUD Safe-Area Stage */}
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
                  chaseSlot={viewerSettings.chaseSlot}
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
                    const droneSlot = viewerSettings.chaseSlot;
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

            {/* Empty State Welcome Overlay & Toasts when no runs loaded */}
            {!hasRuns && (
              <div className="pointer-events-none flex h-full w-full flex-col items-center justify-between p-4">
                <div className="flex flex-col items-center gap-1.5">
                  {toastError && (
                    <div
                      data-hud-panel="toast-error"
                      className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-lg border border-rose-500/40 bg-rose-950/95 px-3.5 py-2 text-xs text-rose-200 shadow-lg"
                    >
                      <span>{toastError}</span>
                      <button
                        type="button"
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
                      className="flex max-w-lg items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/95 px-3.5 py-1.5 text-xs text-emerald-200 shadow-lg"
                    >
                      <span>{toastInfo}</span>
                    </div>
                  )}
                </div>

                {!busyStatus ? (
                  <div className="pointer-events-auto max-w-md rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-6 text-center shadow-2xl backdrop-blur-md">
                    <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-400">
                      <Ghost className="h-6 w-6" />
                    </div>
                    <h1 className="text-base font-bold text-zinc-100">
                      Zero-Drift Local 3D Jump Comparison
                    </h1>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                      Browse Tempus2 leaderboards, compare yourself against WR in <b>Dual POV</b>,
                      ride with an in-world <b>Fresnel Ghost</b>, or fly around in{' '}
                      <b>Shared Race</b> with up to {MAX_RUN_SLOTS} runs at once.
                    </p>
                    <div className="mt-4 flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLoaderOpen(true)}
                        className="rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                      >
                        Open Tempus Browser
                      </button>
                      <button
                        type="button"
                        onClick={toggleSettingsDrawer}
                        className="rounded-md border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        Settings
                      </button>
                    </div>
                    <div className="mt-4 text-[11px] text-zinc-500">
                      Shortcuts: <kbd className="rounded bg-zinc-800 px-1">Space</kbd> Play ·{' '}
                      <kbd className="rounded bg-zinc-800 px-1">,</kbd>/
                      <kbd className="rounded bg-zinc-800 px-1">.</kbd> ±1 Tick ·{' '}
                      <kbd className="rounded bg-zinc-800 px-1">S</kbd> Sync Here ·{' '}
                      <kbd className="rounded bg-zinc-800 px-1">M</kbd> Mute ·{' '}
                      <kbd className="rounded bg-zinc-800 px-1">R</kbd> Reset
                    </div>
                  </div>
                ) : (
                  <div />
                )}

                <div className="flex flex-col items-center">
                  {busyStatus && (
                    <div
                      data-hud-panel="toast-busy"
                      className="w-96 max-w-[90vw] rounded-lg border border-amber-500/40 bg-zinc-950/95 p-3 shadow-xl backdrop-blur"
                    >
                      <div className="flex items-center gap-2 text-xs text-amber-200">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        <span className="truncate">{busyStatus.message}</span>
                      </div>
                      {typeof busyStatus.percent === 'number' && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className="h-full bg-amber-500 transition-all duration-150"
                            style={{ width: `${Math.min(100, Math.max(2, busyStatus.percent))}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Side Drawer Slot: Audio Mixer OR Right-Docked Settings Drawer (strictly non-overlapping!) */}
          {audioMixerOpen && (
            <div className="flex h-full shrink-0 items-start p-2 pl-0">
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

          {settingsOpen && !settingsDockLeft && (
            <div className="h-full shrink-0 p-2 pl-0">{settingsDrawerNode}</div>
          )}
        </div>
      </main>

      {/* Bottom Transport & Sync Control Deck */}
      {rendererRef.current && hud && (
        <TransportDeck
          clock={rendererRef.current.clock}
          snap={hud.clock}
          onClockMutated={() => rendererRef.current?.emitHudNow()}
          hasRuns={hasRuns}
          activeSlotCount={hud.activeSlotCount}
          refSlot={activeRefSlot}
          slotColors={viewerSettings.slotColors}
          cameraKeyframes={hud.cameraKeyframes}
          stats={analytics.stats}
          primaryComparison={primaryComparison}
          checkpointSplits={analytics.checkpointSplits}
          showHeatmap={viewerSettings.showTimelineHeatmap}
          onSyncHere={handleSyncHereAction}
          onSyncCheckpoint={handleSyncCheckpointAction}
          onResetSync={handleResetSyncAction}
          slotMetas={slotMetas}
          syncLabOpen={syncLabOpen}
          onToggleSyncLab={handleToggleSyncLab}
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
      {(!rendererRef.current || !hud) && (
        <div className="h-[74px] border-t border-zinc-800 bg-zinc-950" />
      )}

      {/* Modals (z-50; SettingsModal is docked inside <main> above so it never overlaps Top Bar, Transport Deck, or HUDs) */}
      <RunLoaderModal
        open={loaderOpen}
        onClose={() => setLoaderOpen(false)}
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
    </div>
  );
};
