import { useEffect, useState } from 'react';
import { DEFAULT_DRONE_V4, type DroneV4Settings } from '../engine/DroneRace';
import type { DronePin } from '../engine/DroneV3';
import type { RunMetadata } from '../engine/RunTrack';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { DronePathStyleControls, DronePinsEditor } from './DronePinsEditor';
import { DroneSectionsEditor } from './DroneSectionsEditor';

const fields = [
  ['holdSec', 'Confirm lead', 0, 1.5, 0.05],
  ['minShotSec', 'Minimum shot', 0, 4, 0.25],
  ['gapSec', 'Max pace gap', 0.05, 2, 0.05],
  ['separation', 'Max distance', 64, 640, 4],
] as const;

type SliderDraft = Pick<DroneV4Settings, typeof fields[number][0]>;
const pickDraft = (v: DroneV4Settings): SliderDraft => ({
  holdSec: v.holdSec,
  minShotSec: v.minShotSec,
  gapSec: v.gapSec,
  separation: v.separation,
});

export function DroneV4Controls({
  settings,
  onChange,
  runner,
  partner,
  solo,
  run,
  tick,
  onCaptureCameraPos,
  onJumpToPin,
  onPreviewPin,
}: {
  settings: ViewerSettings;
  onChange: (patch: Partial<ViewerSettings>) => void;
  runner?: string;
  partner?: string;
  solo?: boolean;
  run?: RunMetadata;
  tick?: number;
  onCaptureCameraPos?: () => [number, number, number] | null;
  onJumpToPin?: (pin: DronePin) => void;
  onPreviewPin?: (pin: DronePin) => void;
}) {
  const [guideTab, setGuideTab] = useState<'pins' | 'sections'>('pins');
  const value = settings.droneV4;
  const leader = value.mode === 'leader';
  const [draft, setDraft] = useState<SliderDraft>(() => pickDraft(value));
  useEffect(() => {
    setDraft({
      holdSec: value.holdSec,
      minShotSec: value.minShotSec,
      gapSec: value.gapSec,
      separation: value.separation,
    });
  }, [value.holdSec, value.minShotSec, value.gapSec, value.separation]);
  const apply = (patch: Partial<DroneV4Settings>) => onChange({ droneV4: { ...value, ...patch } });
  return (
    <div className="col-span-2 min-w-0 space-y-1.5 rounded-md border border-zinc-800 bg-zinc-900/80 p-2 text-[11px] text-zinc-200">
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Drone tracking">
        {(['player', 'leader'] as const).map(mode => (
          <button key={mode} type="button" aria-pressed={mode === value.mode}
            onClick={() => apply({ mode })}
            className={mode === value.mode ? 'rounded bg-emerald-500/20 py-1 font-semibold text-emerald-200' :
              'rounded bg-zinc-800 py-1 text-zinc-300 hover:bg-zinc-700'}>
            {mode === 'player' ? 'Follow player' : 'First place'}
          </button>
        ))}
      </div>
      {runner && <div className="flex items-center gap-1 font-semibold" aria-label="Drone subjects">
        <span className="truncate text-emerald-300" title={runner}>{runner}</span>
        {partner && leader && <><span className="text-zinc-500">+</span><span className="truncate text-cyan-300" title={partner}>{partner}</span></>}
      </div>}
      {leader ? <>
        {solo && <p className="text-amber-200">Add a run from the same course to follow the lead.</p>}
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="accent-emerald-400" checked={value.pair}
            onChange={e => apply({ pair: e.target.checked })} />
          Frame two close runners
        </label>
      </> : <p className="text-[10px] leading-snug text-zinc-400">Use a runner’s Drone button to follow only them.</p>}
      <label className="flex items-center justify-between gap-1">
        Motion
        <select aria-label="Drone motion" value={value.motion}
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
          onChange={event => apply({ motion: event.target.value as DroneV4Settings['motion'] })}>
          <option value="responsive">Responsive</option>
          <option value="steady">Steady (default)</option>
          <option value="glide">Glide</option>
        </select>
      </label>
      <details>
        <summary className="cursor-pointer text-cyan-300">{leader ? 'Race settings & path' : 'Motion & path'}</summary>
        <p className="mt-1 text-[10px] leading-snug text-zinc-400">Glide eases turns and zoom over a longer stretch. Responsive stays closer to quick changes in direction. Recorded teleports still cut.</p>
        {leader && <div className="mt-1.5 space-y-2">
          <p className="text-[10px] leading-snug text-zinc-400">Confirm lead filters short passes. Minimum shot delays another switch after a handoff, except for falls, resets and finishes.</p>
          {fields.map(([key, title, min, max, step]) => (
            (key === 'holdSec' || key === 'minShotSec' || value.pair) && <label key={key} className="block">
              <span className="flex justify-between"><span>{title}</span>
                <span className="font-mono text-cyan-200">{key === 'separation' ? draft[key] + ' units' : draft[key].toFixed(2) + ' s'}</span>
              </span>
              <input aria-label={title} className="block w-full accent-emerald-400" type="range"
                min={min} max={max} step={step} value={draft[key]}
                onChange={e => setDraft({ ...draft, [key]: Number(e.target.value) })} />
            </label>
          ))}
          <div className="flex gap-2">
            <button type="button" className="rounded bg-emerald-800 px-2 py-1 disabled:opacity-40"
              disabled={fields.every(([k]) => draft[k] === value[k])} onClick={() => apply(draft)}>Apply</button>
            <button type="button" className="rounded border border-zinc-700 px-2 py-1"
              onClick={() => { setDraft(pickDraft(DEFAULT_DRONE_V4)); apply({ ...DEFAULT_DRONE_V4, mode: 'leader' }); }}>Restore race defaults</button>
          </div>
        </div>}
        <label className="mt-2 flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="accent-emerald-400" checked={settings.showDroneV3Path}
            onChange={e => onChange({ showDroneV3Path: e.target.checked })} />
          Show planned path
        </label>
        {settings.showDroneV3Path && (
          <DronePathStyleControls
            style={settings.dronePathStyle}
            onChange={(dronePathStyle) => onChange({ dronePathStyle })}
          />
        )}
      </details>
      {run && onCaptureCameraPos && (
        <details className="border-t border-zinc-800 pt-1.5">
          <summary className="cursor-pointer font-semibold text-amber-300">
            Guide trajectory
            {(settings.dronePins[run.runId]?.length ?? 0) > 0
              ? ` (${settings.dronePins[run.runId].length} pins)`
              : ''}
          </summary>
          <div className="mt-1.5 space-y-2">
            <div className="flex gap-1">
              <button
                type="button"
                aria-pressed={guideTab === 'pins'}
                onClick={() => setGuideTab('pins')}
                className={
                  guideTab === 'pins'
                    ? 'rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 border border-amber-500/40'
                    : 'rounded px-2 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }
              >
                Position Pins ({settings.dronePins[run.runId]?.length ?? 0})
              </button>
              <button
                type="button"
                aria-pressed={guideTab === 'sections'}
                onClick={() => setGuideTab('sections')}
                className={
                  guideTab === 'sections'
                    ? 'rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 border border-amber-500/40'
                    : 'rounded px-2 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }
              >
                Angles &amp; Sections ({settings.droneSections[run.runId]?.length ?? 0})
              </button>
            </div>
            {guideTab === 'pins' ? (
              <DronePinsEditor
                key={run.runId}
                run={run}
                tick={tick ?? run.runStartTick}
                pins={settings.dronePins[run.runId] ?? []}
                onSave={(list) => {
                  const next = { ...settings.dronePins };
                  if (list.length) next[run.runId] = list;
                  else delete next[run.runId];
                  onChange({ dronePins: next });
                }}
                onCaptureCameraPos={onCaptureCameraPos}
                onJumpToPin={onJumpToPin}
                onPreviewPin={onPreviewPin}
                onEnsurePathVisible={() => {
                  if (!settings.showDroneV3Path) onChange({ showDroneV3Path: true });
                }}
              />
            ) : (
              <DroneSectionsEditor
                key={run.runId}
                run={run}
                tick={tick ?? run.runStartTick}
                sections={settings.droneSections[run.runId] ?? []}
                onSave={(list) => {
                  const next = { ...settings.droneSections };
                  if (list.length) next[run.runId] = list;
                  else delete next[run.runId];
                  onChange({ droneSections: next });
                }}
              />
            )}
          </div>
        </details>
      )}
    </div>
  );
}
