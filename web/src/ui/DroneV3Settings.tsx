import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { type DronePin, resolveV3Tuning, V3_FIELDS } from '../engine/DroneV3';

import type { RunMetadata } from '../engine/RunTrack';
import { DronePathStyleControls, DronePinsEditor } from './DronePinsEditor';
import { DroneSectionsEditor } from './DroneSectionsEditor';

export function DroneV3Settings({
  settings,
  onChange,
  run,
  tick,
  onOpenChange,
  onCaptureCameraPos,
  onJumpToPin,
  onPreviewPin,
}: {
  run?: RunMetadata;
  tick?: number;
  settings: ViewerSettings;
  onChange: (change: Partial<ViewerSettings>) => void;
  onOpenChange?: (open: boolean) => void;
  onCaptureCameraPos?: () => [number, number, number] | null;
  onJumpToPin?: (pin: DronePin) => void;
  onPreviewPin?: (pin: DronePin) => void;
}) {
  const [tab, setTab] = useState<'preset' | 'pins' | 'sections'>('preset');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!run || !open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [run, open]);

  const preset = settings.dronePreset;
  const custom = settings.droneV3Overrides[preset];
  const applied = resolveV3Tuning(preset, custom);
  const [draft, setDraft] = useState(applied);
  useEffect(() => setDraft(resolveV3Tuning(preset, custom)), [preset, custom]);
  const dirty = V3_FIELDS.some(([key]) => draft[key] !== applied[key]);
  const valid = draft.far >= draft.near + 20;

  const content = (
    <>
      {run && (
        <div className="flex flex-wrap gap-1 border-b border-zinc-800 pb-2">
          {(['preset', 'pins', 'sections'] as const).map((t) => {
            const pinCount = settings.dronePins[run.runId]?.length ?? 0;
            const secCount = settings.droneSections[run.runId]?.length ?? 0;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                className={
                  tab === t
                    ? 'rounded bg-cyan-900 px-2 py-1 text-[10px] font-semibold text-cyan-100'
                    : 'rounded px-2 py-1 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }
                onClick={() => setTab(t)}
              >
                {t === 'preset'
                  ? 'Preset · ' + preset
                  : t === 'pins'
                    ? `Pins${pinCount ? ` (${pinCount})` : ''}`
                    : `Sections${secCount ? ` (${secCount})` : ''}`}
              </button>
            );
          })}
        </div>
      )}
      {tab === 'pins' && run && onCaptureCameraPos ? (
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
      ) : tab === 'sections' && run ? (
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
      ) : (
        <>
          {run && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5">
                Follow distance
                <select
                  aria-label="Follow distance"
                  className="rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[10px]"
                  value={settings.droneDistanceScale.toFixed(2)}
                  onChange={(e) => onChange({ droneDistanceScale: Number(e.target.value) })}
                >
                  {Array.from({ length: 31 }, (_, i) => ((10 + i) / 20).toFixed(2)).map((scale) => (
                    <option key={scale} value={scale}>
                      {scale}×
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={settings.droneDynamicFov}
                  onChange={(e) => onChange({ droneDynamicFov: e.target.checked })}
                />
                Dynamic speed FOV
              </label>
            </div>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.showDroneV3Path}
              onChange={(e) => onChange({ showDroneV3Path: e.target.checked })}
            />
            Show planned path in Shared Race (also visible in Freecam)
          </label>
          {settings.showDroneV3Path && (
            <DronePathStyleControls
              style={settings.dronePathStyle}
              onChange={(dronePathStyle) => onChange({ dronePathStyle })}
            />
          )}
          <p className="my-1.5 text-[10px] leading-snug text-zinc-400">
            Distances are in Source units at 1× follow distance. Wall comfort adapts to passage width. An orbit angle of 0° follows from behind.
          </p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            {V3_FIELDS.map(([key, label, min, max, step]) => (
              <label key={key}>
                <span className="flex justify-between gap-1 text-[10px]">
                  <span className="truncate">{label}</span>
                  <output className="font-mono">{draft[key]}</output>
                </span>
                <input
                  className="w-full"
                  type="range"
                  aria-label={label}
                  min={min}
                  max={max}
                  step={step}
                  value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          {!valid && (
            <p className="text-[10px] text-amber-300">
              Set the sweet spot end at least 20 units beyond its start.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!valid || !dirty}
              className="rounded bg-cyan-900 px-2 py-1 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-800 disabled:opacity-40"
              onClick={() =>
                onChange({
                  droneV3Overrides: { ...settings.droneV3Overrides, [preset]: { ...draft } },
                })
              }
            >
              Apply to {preset}
            </button>
            <button
              type="button"
              className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-200 hover:border-zinc-500"
              onClick={() => {
                const overrides = { ...settings.droneV3Overrides };
                delete overrides[preset];
                setDraft(resolveV3Tuning(preset));
                onChange({ droneV3Overrides: overrides });
              }}
            >
              Restore {preset} defaults
            </button>
          </div>
        </>
      )}
    </>
  );

  // Inside Auto Drone dock: render in-flow collapsible section so it NEVER overlaps Auto Drone controls or Rocket POV cues
  if (run) {
    return (
      <div className="border-t border-zinc-800/90 pt-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded px-1 py-0.5 text-[11px] font-semibold text-cyan-300 hover:bg-zinc-900/80"
        >
          <span>Drone settings</span>
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
        {open && (
          <div
            data-hud-panel="drone-v3-settings"
            className="mt-1.5 space-y-2 rounded-md border border-zinc-800 bg-zinc-900/85 p-2.5 text-[11px] text-zinc-200"
          >
            {content}
          </div>
        )}
      </div>
    );
  }

  // Inside SettingsModal: render inline details disclosure
  return (
    <details className="col-span-2">
      <summary className="cursor-pointer py-1 font-semibold text-cyan-300">
        Advanced V3 settings · {preset}
      </summary>
      <div className="space-y-2 py-2">{content}</div>
    </details>
  );
}
