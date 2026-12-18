import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Camera, ChevronRight, Crosshair, FolderCog, PanelLeft, PanelRight, Rocket, RotateCcw,
  Route, Search, SlidersHorizontal, Sun, Users, Volume2, X, Paintbrush,
} from 'lucide-react';
import { CHAMS_STYLE_CATALOG } from '../render/ChamsStyles';

const chamsSearchKeywords = CHAMS_STYLE_CATALOG.flatMap((s) => [s.id, s.label, ...s.keywords]).join(' ');

const groups = {
  Camera: Camera,
  Players: Users,
  Weapons: Paintbrush,
  Projectiles: Rocket,
  Trails: Route,
  World: Sun,
  JumpHUD: Crosshair,
  Audio: Volume2,
  System: FolderCog,
};

// Each entry is also a destination for toolbar shortcuts and search results.
const pages = {
  view: ['Camera', 'View', 'Dual POV layout, aspect ratio, field of view, opponent ghosts', 'fov desired split screen stacked side by side letterbox viewport panes'],
  drone: ['Camera', 'Drone', 'Tracking, framing, trajectory pins, path style and distance', 'director v3 v4 follow player race first place leader pair two close runners gap handoff spiral wall buffer avoidance weight near far orbit angle path pace preset dynamic speed fov advanced distance sections motion smooth glide steady responsive minimum shot confirm lead zoom pin pins trajectory ribbon thickness width opacity color xray above under shot angle override'],
  rocket: ['Camera', 'Rocket POV', 'Syncs, prespeeds and rocket framing', 'cinematic original wide camera sync picker flight'],
  models: ['Players', 'Models', 'Chams Studio, X-Ray, accents, opacity, cosmetics and glow', `chams studio ghost tint xray through walls behind wall accent secondary color animation speed pattern scale ref reference runner unusual effects hats model scale silhouette presets shading team skin rim ghost rockets transparency ${chamsSearchKeywords}`],
  runners: ['Players', 'Runners', 'Per-runner chams, slot colors and 3D nametags', 'tags name size compact overrides individual ref reference runner colour per runner chams styles'],
  weapons: ['Weapons', 'Viewmodel & skins', 'Handedness, FOV, minmode, weapon chams, finish, unusual and killstreak sheen', 'pov gun skins paint australium stock low spec detailed left right original centered hidden effects team shine camo jungle desert tiger stripe brass hot cool isotope viewmodel fov minmode minimal chams shotgun cow mangler'],
  projectiles: ['Projectiles', 'Models', 'Projectile size, visibility, rocket chams and visual presets', 'rockets pipes stickies grenades tf2 rainbow classic scale chams projectile glow neon galaxy'],
  smoke: ['Projectiles', 'Rockets', 'Smoke, exhaust and explosion styles', 'blast impact sphere burst color opacity plume size trails rainbow classic'],
  stickies: ['Projectiles', 'Stickies', 'Stickybomb outlines and X-ray', 'demo demoman sticky color glow thickness width size through walls'],
  trails: ['Trails', 'Movement', 'Player trail color, width, opacity and X-ray', 'ribbon lines speed time gap boost visibility distance thickness rolling'],
  tracers: ['Trails', 'Shots', 'Tracers, aim lines and impact marks', 'width opacity lead only explosion mark size rings dot xray rocket flight paths linger'],
  timeline: ['Trails', 'Timeline', 'Race highlights and gain/loss heatmap', 'comparison time difference delta heat map markers overtakes close battles sync jumps speed peaks photo finish'],
  lighting: ['World', 'Lighting', 'Exposure, dynamic lights, fullbright, bloom, depth of field and skybox', 'shadows brightness ambient lift enhanced aces filmic haze atmosphere map preset bright bloom glow dof depth of field bokeh autofocus focus aperture post processing render engine 2 motion blur shutter'],
  map: ['World', 'Overlays', 'Triggers, playerclips and checkpoints', 'map wireframes teleport collision brushes clips'],
  speedo: ['JumpHUD', 'Speed & height', 'Speedo, Heighto, presets and shot cadence', 'velocity hud drag layout offset size color bar metric peak position speedometer background horizontal vertical'],
  keys: ['JumpHUD', 'Input keys', 'Keycaps, position and input display', 'wasd mouse keys color layout drag size opacity keyboard sticky charge duck crouch space jump m1 m2'],
  crosshair: ['JumpHUD', 'Crosshair', 'Reticle shape, size, color and outline', 'dot aim gap thickness opacity'],
  audio: ['Audio', 'Audio mixer', 'Volume, sound source, presets and preview', 'rocket launcher blast other runners mute stereo width sample tails distance falloff mix synthesized'],
  performance: ['System', 'Performance', 'Graphics presets and preview resolution', 'low balanced high ultra custom graphics quality fps slow gpu pc specs scale settings'],
  files: ['System', 'Game files', 'Steam TF2 directory, FastDL mirrors and updates', 'server config folder path install maps textures vpk assets update updates version release upgrade changelog new version github'],
  cache: ['System', 'Cache', 'Disk usage and clearing cached files', 'storage delete raw demos maps runs clear all'],
} as const;
export type SettingsPage = keyof typeof pages;
const pageIds = Object.keys(pages) as SettingsPage[];
const groupNames = Object.keys(groups) as (keyof typeof groups)[];
const normalize = (text: string) => text.toLowerCase().replace(/[-_]/g, '').replace(/colour/g, 'color');
const searchIndex = pageIds.map(id => ({ id, text: normalize(pages[id].join(' ')) }));

export function searchSettings(query: string) {
  const words = normalize(query.trim()).split(/\s+/);
  return searchIndex.filter(({text}) => words.every(word =>
    text.includes(word) || (word.length > 4 && word.endsWith('s') && text.includes(word.slice(0, -1)))
  )).map(item => item.id);
}

// Some common tasks are controls on the replay itself. Give directions in the same search.
const hints = [
  ['load runs upload local demo import record id tempus', 'Use Load Runs to browse Tempus, enter record IDs or open local files.'],
  ['export video 4k render studio recording clip', 'Load a run, then choose Export in the top bar for Studio Render or live recording.'],
  ['sync lab align offset comparison split checkpoint', 'Load two runs, then open Sync Lab beside the timeline with Y.'],
  ['recap time loss analytics', 'Choose Recap in the top bar after loading a run.'],
  ['camera keyframe path freecam chase', 'Open Shared Race to choose Drone, Chase or Free. In Free, press K to add a camera keyframe.'],
  ['save bookmark share link', 'Press B to open Jump & Camera Bookmarks.'],
  ['hide hud show hud cinema', 'Use View → Show HUD or press H to hide or restore the replay overlays.'],
  ['loop playback speed reverse pause step', 'Use the playback bar below the replay. Press Space to pause or I and O to mark a loop.'],
  ['keyboard shortcuts hotkeys help', 'Press ? outside a text field for the keyboard shortcuts.'],
];

interface Props {
  page: SettingsPage;
  request?: {focusSearch: boolean};
  onPage: (page: SettingsPage) => void;
  dockLeft: boolean;
  onDock: () => void;
  onClose: () => void;
  onReset?: () => void;
  children: ReactNode;
}

export function SettingsNavigator({ page, request, onPage, dockLeft, onDock, onClose, onReset, children }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [group, title] = pages[page];
  const siblings = pageIds.filter(id => pages[id][0] === group);
  const matches = searchSettings(query);
  const searching = Boolean(query.trim());
  const terms = normalize(query.trim()).split(/\s+/);
  const directions = searching && query.trim().length >= 3
    ? hints.filter(([keywords]) => terms.every(word => keywords.includes(word))) : [];

  function navigate(id: SettingsPage) {
    setQuery('');
    setSelected(0);
    setConfirmReset(false);
    onPage(id);
    if (searching) requestAnimationFrame(() => content.current?.focus({ preventScroll: true }));
    content.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    setQuery('');
    setSelected(0);
    setConfirmReset(false);
    content.current?.scrollTo(0, 0);
  }, [page, request]);
  useEffect(() => {
    if (request?.focusSearch) search.current?.focus();
  }, [request]);
  useEffect(() => {
    results.current?.children[selected]?.scrollIntoView({ block: 'nearest' });
  }, [selected, query]);
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (query) {
        setQuery('');
        setSelected(0);
        search.current?.focus();
      } else if (confirmReset) setConfirmReset(false);
      else onClose();
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [query, confirmReset, onClose]);

  const Dock = dockLeft ? PanelRight : PanelLeft;
  return (
    <aside className="settings-panel" aria-label="Settings" data-hud-panel="settings-drawer">
      <div className="settings-head">
        <h2><SlidersHorizontal size={16}/>Settings</h2>
        <button type="button" onClick={onDock}><Dock size={14}/> Dock {dockLeft ? 'right' : 'left'}</button>
        <button type="button" aria-label="Close settings" onClick={onClose}><X size={17}/></button>
      </div>
      <div className="settings-find">
        <Search size={15}/>
        <input ref={search} aria-label="Search settings" placeholder="Search settings…" value={query}
          role="combobox" aria-expanded={searching} aria-controls={searching ? 'settings-matches' : undefined}
          aria-activedescendant={searching && matches.length ? 'match-' + matches[selected] : undefined}
          onChange={event => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={event => {
            if (!searching || !matches.length) return;
            if (event.key === 'Enter') navigate(matches[selected]);
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const delta = event.key === 'ArrowDown' ? 1 : -1;
              setSelected((selected + delta + matches.length) % matches.length);
            }
          }}/>
        {query ? <button aria-label="Clear search" onClick={() => {setQuery(''); setSelected(0); search.current?.focus();}}><X size={15}/></button>
          : <kbd title="Press / to search settings">/</kbd>}
      </div>
      {searching && <div className="settings-results" id="settings-matches" role="listbox" aria-label="Matching pages" ref={results}>
        {matches.map((id, i) => {
          const [name, label, description] = pages[id];
          const Icon = groups[name];
          return <button key={id} id={'match-'+id} role="option" aria-selected={i === selected}
            tabIndex={-1} onClick={() => navigate(id)} data-selected={i === selected}>
            <Icon size={16}/>
            <span><strong>{name} / {label}</strong>{description}</span>
            <ChevronRight size={14}/>
          </button>;
        })}
        {directions.map(([keywords, tip]) => <p role="status" key={keywords}>{tip}</p>)}
        {!matches.length && !directions.length && <p role="status">No matches. Try “smoke”, “colors” or “camera”.</p>}
      </div>}
      <div className="settings-body" hidden={searching}>
        <nav aria-label="Settings categories">
          {groupNames.map(name => {
            const Icon = groups[name];
            return <button key={name} aria-current={group === name ? 'page' : undefined}
              onClick={() => navigate(pageIds.find(id => pages[id][0] === name)!)}>
              <Icon size={16}/>{name}
            </button>;
          })}
        </nav>
        <div className="settings-page">
          {siblings.length === 1 ? <h3>{title}</h3> :
            <div className="settings-tabs" role="group" aria-label={group}>
              {siblings.map(id => <button key={id} aria-pressed={id === page} onClick={() => navigate(id)}>
                {pages[id][1]}
              </button>)}
            </div>}
          <div className="settings-fields" tabIndex={-1} ref={content} aria-label={title}>
            {children}
          </div>
        </div>
      </div>
      {onReset && !searching && <div className="settings-foot">
        {confirmReset ? <>
          <span>Reset all viewer settings?</span>
          <button onClick={() => setConfirmReset(false)}>Cancel</button>
          <button className="text-rose-300" onClick={() => {onReset(); setConfirmReset(false);}}>Reset all</button>
        </> : <>
          <span>{page === 'files' ? 'Save changes below the paths' : page === 'drone' ?
            'Apply advanced edits to save them' : 'Viewer preferences save automatically'}</span>
          <button onClick={() => setConfirmReset(true)}><RotateCcw size={12}/> Reset defaults</button>
        </>}
      </div>}
    </aside>
  );
}
