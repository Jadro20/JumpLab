import { useEffect, useRef, useState } from 'react';
import {
  BarChart3, Bookmark, ChevronDown, ChevronRight, Circle, Columns2, Crosshair,
  FolderOpen, Ghost, Globe, HelpCircle, Layers, ListOrdered, Settings, Sparkles, Video, Volume2, VolumeX,
} from 'lucide-react';
import type { UpdateInfo } from './api';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import {
  modeImpliesXRay,
  resolveCanonicalChamsMode,
  type GhostChamsMode,
} from '../render/ChamsStyles';
import type { SettingsPage } from './SettingsNavigator';
import { formatRunTime } from './JumpHud';

interface Props {
  settings: ViewerSettings;
  change: (patch: Partial<ViewerSettings>) => void;
  openSettings: (page: SettingsPage) => void;
  toggleSettings: () => void;
  settingsOpen: boolean;
  onLoad: () => void;
  onRecap: () => void;
  onBookmarks: () => void;
  onShortcuts: () => void;
  onMixer: () => void;
  onExport: () => void;
  mixerOpen: boolean;
  shortcutsOpen: boolean;
  hasRuns: boolean;
  mapName?: string | null;
  recording: boolean;
  recordingSec: number;
  bookmarks: number;
  fps?: number;
  hideHud: boolean;
  toggleHud: () => void;
  showStandings?: boolean;
  toggleStandings?: () => void;
  activeSlotCount?: number;
  updateInfo?: UpdateInfo | null;
  onOpenUpdateDetails?: () => void;
}

export const replayModes = [
  ['dual-pov', Columns2, 'Dual POV', 'Compare two first-person views side by side or stacked'],
  ['pov-ghost', Ghost, 'POV + Ghost', 'Follow one runner and see the others in the same view'],
  ['shared-world', Globe, 'Shared Race', 'Use Drone, Chase or Free camera to watch the runners together'],
] as const;

function ViewMenu({ settings, change, openSettings, hideHud, toggleHud, showStandings, toggleStandings }: Pick<Props,
  'settings' | 'change' | 'openSettings' | 'hideHud' | 'toggleHud' | 'showStandings' | 'toggleStandings'>) {
  const [open, setOpen] = useState(false);
  const lastChamsMode = useRef<GhostChamsMode>('normal');
  if (settings.ghostChamsMode !== 'standard') {
    lastChamsMode.current = settings.ghostChamsMode;
  }
  const xrayOn = settings.ghostChamsXRay || modeImpliesXRay(settings.ghostChamsMode);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: Event) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  const link = (page: SettingsPage, label: string) =>
    <button className="view-link" onClick={() => {setOpen(false); openSettings(page);}}>
      {label}<ChevronRight size={13}/>
    </button>;
  return <div ref={container} className="view-anchor">
    <button className="toolbar-button" ref={trigger} aria-expanded={open} aria-label="View options"
      title="Layout, models, trails and map overlays" onClick={() => setOpen(!open)}>
      <Layers size={15}/>View<ChevronDown size={12}/>
    </button>
    {open && <div className="view-menu" role="group" aria-label="View options">
      <div>
        {link('view', 'Camera & layout')}
        {settings.viewMode === 'dual-pov' && <>
          <div className="view-choices">
            {([['side-by-side','Side by side'],['stacked','Stacked'],['single-a','A only'],['single-b','B only']] as const).map(([id,label]) =>
              <button key={id} aria-pressed={settings.layout === id} onClick={() => change({ layout:id })}>{label}</button>)}
          </div>
          <label><input type="checkbox" checked={settings.showGhostInDual}
            onChange={e => change({showGhostInDual:e.target.checked})}/> Opponent ghosts</label>
        </>}
        {link('drone','Drone settings')}
        {link('performance','Performance')}
        <label><input type="checkbox" checked={!hideHud} onChange={toggleHud}/> Show HUD <kbd>H</kbd></label>
        {toggleStandings && (
          <label><input type="checkbox" checked={Boolean(showStandings)} onChange={toggleStandings}/> Race Standings Tower</label>
        )}
      </div>
      <div>
        {link('models', 'Player models & chams')}
        <label><input type="checkbox" checked={settings.ghostChamsMode === 'standard'}
          onChange={e => change({
            ghostModelStyle: 'tf2',
            ghostChamsMode: e.target.checked ? 'standard' : lastChamsMode.current,
            ...(e.target.checked
              ? { slotModelOverrides: settings.slotModelOverrides.map(() => 'global') }
              : {}),
          })}/>
          Standard TF2 models for all</label>
        <label><input type="checkbox" checked={xrayOn}
          onChange={e => change({
            ghostChamsXRay: e.target.checked,
            ...(modeImpliesXRay(settings.ghostChamsMode)
              ? { ghostChamsMode: resolveCanonicalChamsMode(settings.ghostChamsMode) }
              : {}),
          })}/>
          Through-walls X-Ray <kbd>X</kbd></label>
        {(['trailMode', 'tracerMode'] as const).map(key =>
          <div key={key} className="view-row">
            {key === 'trailMode' ? link('trails','Trails') : link('tracers','Tracers')}
            <div className="view-choices" role="group" aria-label={key === 'trailMode' ? 'Trails' : 'Tracers'}>
              {([['10s','10s'],['full','Full'],['none','Off']] as const).map(([id,label]) =>
                <button key={id} aria-pressed={settings[key] === id} onClick={() => change({[key]:id})}>{label}</button>)}
            </div>
          </div>)}
      </div>
      <div>
        {link('map', 'World overlays')}
        <div className="grid grid-cols-2 gap-x-2">
          {([['fullbright','Fullbright'],['showTriggers','Triggers'],['showPlayerclips','Playerclips'],['showCheckpoints','Checkpoints']] as const)
            .map(([key,label]) => <label key={key}><input type="checkbox" checked={settings[key]}
              onChange={e => change({[key]:e.target.checked})}/>{label}</label>)}
        </div>
      </div>
    </div>}
  </div>;
}

export function ReplayToolbar(props: Props) {
  const {settings, change, hasRuns, recording} = props;
  return <header className="replay-toolbar">
    <div className="toolbar-brand"><img src="/favicon.svg" alt="" width={28} height={28}/><strong>JumpLab</strong></div>
    <button className="toolbar-button load-button" onClick={props.onLoad} aria-label="Load Runs">
      <FolderOpen size={16}/> <span>Load Runs</span>
    </button>
    {(hasRuns || props.mapName) && <>
      <div className="toolbar-modes" role="group" aria-label="Replay mode">
        {replayModes.map(([mode,Icon,label,hint]) => <button key={mode} aria-label={label} title={label+' · '+hint}
          aria-pressed={settings.viewMode === mode} onClick={() => change({viewMode:mode})}>
          <Icon size={15}/><span>{label}</span>
        </button>)}
      </div>
      <ViewMenu {...props}/>
      <button className="toolbar-button" aria-label="JumpHUD" title="Customize JumpHUD, input keys and crosshair"
        onClick={() => props.openSettings('speedo')}><Crosshair size={15}/><span>JumpHUD</span></button>
    </>}
    <div className="toolbar-space">
      {props.mapName && <span title={props.mapName}>{props.mapName}</span>}
      {hasRuns && <small>{props.fps} FPS</small>}
    </div>
    {hasRuns && props.toggleStandings && (props.activeSlotCount ?? 0) > 1 && (
      <button
        type="button"
        className="toolbar-button"
        aria-label="Standings Tower"
        aria-pressed={Boolean(props.showStandings)}
        title="Toggle F1-style Live Race Standings Tower"
        onClick={props.toggleStandings}
      >
        <ListOrdered size={15}/><span>Standings</span>
      </button>
    )}
    {hasRuns && <button className="toolbar-button" aria-label="Run Recap" title="Run Recap and time-loss analysis" onClick={props.onRecap}>
      <BarChart3 size={16}/><span>Recap</span>
    </button>}
    <button className="toolbar-button" aria-label="Bookmarks" title="Jump and camera bookmarks (B)" onClick={props.onBookmarks}>
      <Bookmark size={15}/>{!hasRuns && <span>Bookmarks</span>}{props.bookmarks > 0 && <small>{props.bookmarks}</small>}
    </button>
    <div className="toolbar-audio">
      <button aria-label={settings.soundMuted ? 'Unmute audio' : 'Mute audio'} title="Mute or unmute (M)"
        onClick={() => change({soundMuted:!settings.soundMuted})}>
        {settings.soundMuted ? <VolumeX size={16}/> : <Volume2 size={16}/>}
      </button>
      <button onClick={props.onMixer} aria-expanded={props.mixerOpen} aria-label="Audio mixer" title="Audio mixer" aria-controls="audio-mixer">
        <span>Mix</span><ChevronDown size={12}/>
      </button>
    </div>
    {(hasRuns || recording) && <button className="toolbar-button export-button" data-recording={recording}
      aria-label={recording ? 'Stop recording' : 'Export video'} title={recording ? 'Stop and download' : 'Render Studio and live recording'}
      onClick={props.onExport}>
      {recording ? <><Circle size={12} fill="currentColor"/> REC {formatRunTime(props.recordingSec).slice(0,4)}</> :
        <><Video size={16}/><span>Export</span></>}
    </button>}
    {props.updateInfo?.updateAvailable && props.updateInfo.latestVersion && !recording && props.onOpenUpdateDetails && (
      <button
        type="button"
        className="toolbar-button toolbar-update-pill"
        aria-label={`Update available: JumpLab v${props.updateInfo.latestVersion}`}
        title={`JumpLab v${props.updateInfo.latestVersion} is available — click to view changes & download`}
        onClick={props.onOpenUpdateDetails}
      >
        <Sparkles size={14} />
        <span>v{props.updateInfo.latestVersion}</span>
      </button>
    )}
    <button className="toolbar-button" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts"
      aria-expanded={props.shortcutsOpen} onClick={props.onShortcuts}><HelpCircle size={16}/></button>
    <button className="toolbar-button" title="Settings" aria-label="Settings" aria-expanded={props.settingsOpen}
      onClick={props.toggleSettings}><Settings size={16}/><span>Settings</span></button>
  </header>;
}
