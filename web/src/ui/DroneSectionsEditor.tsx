import { useState } from 'react';
import {
  DRONE_ANGLE_OPTIONS,
  type DroneAngleBias,
  type DroneSection,
} from '../engine/DroneV3';
import type { RunMetadata } from '../engine/RunTrack';

export function DroneSectionsEditor({run, tick, sections, onSave}: {
  run: RunMetadata; tick: number; sections: DroneSection[]; onSave: (sections: DroneSection[]) => void;
}) {
  const [selected,setSelected] = useState<number | null>(null);
  const [start,setStart] = useState<number | null>(null);
  const [end,setEnd] = useState<number | null>(null);
  const [scale,setScale] = useState(0.75);
  const [angle,setAngle] = useState<DroneAngleBias>('auto');
  const now = Math.max(run.startTick,Math.min(run.endTick,Math.round(tick)));
  const label = (t: number) => ((t-run.runStartTick)/run.tickRate).toFixed(2)+'s';
  const others = sections.filter(s=>s.start !== selected);
  const overlap = start !== null && end !== null && others.some(s=>start < s.end && end > s.start);
  function edit(s?: DroneSection) {
    setSelected(s?.start ?? null);
    setStart(s?.start ?? null);
    setEnd(s?.end ?? null);
    setScale(s?.scale ?? 0.75);
    setAngle(s?.angle ?? 'auto');
  }
  const button = 'rounded border border-zinc-700 px-2 py-1 hover:border-cyan-500 disabled:opacity-40';
  return <div className="space-y-2">
    <label className="flex items-center justify-between gap-2">Section for {run.playerName}
      <select aria-label="Edit camera section" className="max-w-44 rounded bg-zinc-800 p-1" value={selected ?? ''}
        onChange={e=>edit(sections.find(s=>String(s.start) === e.target.value))}>
        <option value="">New section</option>
        {sections.map(s=><option key={s.start} value={s.start}>{label(s.start)} – {label(s.end)} · {s.scale}×{s.angle && s.angle !== 'auto' ? ` · ${s.angle}` : ''}</option>)}
      </select>
    </label>
    <p className="text-zinc-400">Scrub to each end of the shot and mark the playhead.</p>
    <div className="flex gap-2">
      <button type="button" className={button} onClick={()=>setStart(now)}>Mark in {start !== null && label(start)}</button>
      <button type="button" className={button} onClick={()=>setEnd(now)}>Mark out {end !== null && label(end)}</button>
    </div>
    <label className="block">Section follow distance <output>{scale.toFixed(2)}×</output>
      <input className="w-full" aria-label="Section follow distance" type="range" min={0.5} max={2} step={0.05}
        value={scale} onChange={e=>setScale(Number(e.target.value))}/>
    </label>
    <label className="flex items-center justify-between gap-2">
      <span>Preferred angle</span>
      <select
        aria-label="Section preferred angle"
        className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-[10px] text-zinc-100"
        value={angle}
        onChange={(e) => setAngle(e.target.value as DroneAngleBias)}
      >
        {DRONE_ANGLE_OPTIONS.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
    {start !== null && end !== null && (end <= start || overlap) &&
      <p className="text-amber-300">{end <= start ? 'Mark out after the start.' : 'This range overlaps another saved section.'}</p>}
    <div className="flex gap-2">
      <button type="button" className={button} disabled={start === null || end === null || end <= start || overlap}
        onClick={()=>{ if (start === null || end === null) return;
          const entry: DroneSection = angle === 'auto' ? {start,end,scale} : {start,end,scale,angle};
          onSave([...others, entry].sort((a,b)=>a.start-b.start)); setSelected(start);
        }}>Save section</button>
      {selected !== null && <button type="button" className={button} onClick={()=>{onSave(others);edit();}}>Remove section</button>}
    </div>
  </div>;
}
