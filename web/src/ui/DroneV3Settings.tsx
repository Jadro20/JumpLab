import { useEffect, useRef, useState } from 'react';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { resolveV3Tuning, V3_FIELDS } from '../engine/DroneV3';

import type { RunMetadata } from '../engine/RunTrack';
import { DroneSectionsEditor } from './DroneSectionsEditor';

export function DroneV3Settings({ settings, onChange, run, tick }: {
  run?: RunMetadata;
  tick?: number;
  settings: ViewerSettings;
  onChange: (change: Partial<ViewerSettings>) => void;
}) {
  const [tab,setTab] = useState<'preset'|'sections'>('preset');
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if (!run) return;
    const outside = (e: PointerEvent) => {
      if (details.current && !details.current.contains(e.target as Node) && tab !== 'sections') details.current.open = false;
    };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && details.current) details.current.open = false; };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    return ()=>{ document.removeEventListener('pointerdown',outside); document.removeEventListener('keydown',escape); };
  },[run, tab]);
  const preset = settings.dronePreset;
  const custom = settings.droneV3Overrides[preset];
  const applied = resolveV3Tuning(preset, custom);
  const [draft, setDraft] = useState(applied);
  useEffect(()=>setDraft(resolveV3Tuning(preset, custom)),[preset,custom]);
  const dirty = V3_FIELDS.some(([key]) => draft[key] !== applied[key]);
  const valid = draft.far >= draft.near + 20;
  return <details className="relative col-span-2" ref={details}>
    <summary className="cursor-pointer py-1 font-semibold text-cyan-300">{run ? 'Drone settings' : 'Advanced V3 settings · '+preset}</summary>
    <div className={run ? 'absolute right-0 top-full z-40 mt-1 max-h-[55vh] w-[min(350px,90vw)] space-y-2 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-zinc-200 shadow-xl' : 'space-y-2 py-2'}>
      {run && <div className="flex gap-1 border-b border-zinc-800 pb-2">
        {(['preset','sections'] as const).map(t=><button key={t} type="button" aria-pressed={tab===t} className={tab===t ? 'rounded bg-cyan-900 px-2 py-1' : 'px-2 py-1'} onClick={()=>setTab(t)}>
          {t==='preset' ? 'Preset · '+preset : 'Run sections'}</button>)}
      </div>}
      {tab==='sections' && run ? <DroneSectionsEditor key={run.runId} run={run} tick={tick ?? run.runStartTick}
        sections={settings.droneSections[run.runId] ?? []} onSave={list=>{
          const next = {...settings.droneSections};
          if (list.length) next[run.runId] = list; else delete next[run.runId];
          onChange({droneSections:next});
        }}/> : <>
    {run && <div className="flex flex-wrap items-center justify-between gap-2">
      <label>Follow distance <select aria-label="Follow distance" className="rounded bg-zinc-800 px-1"
        value={settings.droneDistanceScale.toFixed(2)}
        onChange={e => onChange({ droneDistanceScale: Number(e.target.value) })}>
        {Array.from({ length: 31 }, (_, i) => ((10 + i) / 20).toFixed(2)).map(scale =>
          <option key={scale} value={scale}>{scale}×</option>)}
      </select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={settings.droneDynamicFov}
        onChange={e => onChange({ droneDynamicFov: e.target.checked })}/> Dynamic speed FOV</label>
    </div>}
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={settings.showDroneV3Path}
        onChange={e => onChange({ showDroneV3Path: e.target.checked })} />
      Show planned path in Shared Race (also visible in Freecam)
    </label>
      <p className="my-2 text-zinc-400">Distances are in Source units at 1× follow distance. Wall comfort adapts to passage width. An orbit angle of 0° follows from behind.</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {V3_FIELDS.map(([key, label, min, max, step]) => <label key={key}>
          <span className="flex justify-between gap-1">{label}<output className="font-mono">{draft[key]}</output></span>
          <input className="w-full" type="range" aria-label={label} min={min} max={max} step={step}
            value={draft[key]} onChange={e => setDraft({ ...draft, [key]: Number(e.target.value) })} />
        </label>)}
      </div>
      {!valid && <p className="text-amber-300">Set the sweet spot end at least 20 units beyond its start.</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={!valid || !dirty} className="rounded bg-cyan-900 px-2 py-1 disabled:opacity-40"
          onClick={() => onChange({ droneV3Overrides: { ...settings.droneV3Overrides, [preset]: { ...draft } } })}>Apply to {preset}</button>
        <button type="button" className="rounded border border-zinc-700 px-2 py-1" onClick={() => {
          const overrides = { ...settings.droneV3Overrides };
          delete overrides[preset];
          setDraft(resolveV3Tuning(preset));
          onChange({ droneV3Overrides: overrides });
        }}>Restore {preset} defaults</button>
      </div>
      </>}
    </div>
  </details>;
}
