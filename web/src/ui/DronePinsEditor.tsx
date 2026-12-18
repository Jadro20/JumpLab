import { Crosshair, MapPin, Navigation, Play, RefreshCw, Trash2 } from 'lucide-react';
import {
  DEFAULT_DRONE_PATH_STYLE,
  type DronePathColorMode,
  type DronePathStyle,
  type DronePin,
  type DronePinStrength,
} from '../engine/DroneV3';
import type { RunMetadata } from '../engine/RunTrack';

const PATH_SWATCHES = ['#22d3ee', '#f59e0b', '#34d399', '#e879f9', '#f43f5e', '#f4f4f5'];

export function DronePathStyleControls({
  style,
  onChange,
}: {
  style: DronePathStyle;
  onChange: (next: DronePathStyle) => void;
}) {
  const cur = style ?? DEFAULT_DRONE_PATH_STYLE;
  const patch = (p: Partial<DronePathStyle>) => onChange({ ...cur, ...p });

  return (
    <div className="mt-1.5 space-y-1.5 rounded border border-zinc-800 bg-zinc-950/70 p-2 text-[10px] text-zinc-300">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-zinc-200">Path appearance</span>
        <div className="flex gap-1" role="group" aria-label="Drone path color mode">
          {(['solid', 'speed', 'height'] as DronePathColorMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={cur.colorMode === mode}
              onClick={() => patch({ colorMode: mode })}
              className={
                cur.colorMode === mode
                  ? 'rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-200 border border-amber-500/40'
                  : 'rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-400 border border-zinc-800 hover:text-zinc-200'
              }
            >
              {mode === 'solid' ? 'Solid' : mode === 'speed' ? 'Speed' : 'Height'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="flex justify-between text-zinc-400">
            <span>Thickness</span>
            <output className="font-mono text-zinc-200">{cur.width.toFixed(1)}u</output>
          </span>
          <input
            aria-label="Drone path thickness"
            type="range"
            className="w-full accent-amber-400"
            min={2}
            max={18}
            step={0.5}
            value={cur.width}
            onChange={(e) => patch({ width: Number(e.target.value) })}
          />
        </label>

        <label className="block">
          <span className="flex justify-between text-zinc-400">
            <span>Opacity</span>
            <output className="font-mono text-zinc-200">{Math.round(cur.opacity * 100)}%</output>
          </span>
          <input
            aria-label="Drone path opacity"
            type="range"
            className="w-full accent-amber-400"
            min={0.2}
            max={1}
            step={0.05}
            value={cur.opacity}
            onChange={(e) => patch({ opacity: Number(e.target.value) })}
          />
        </label>
      </div>

      {cur.colorMode === 'solid' && (
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-zinc-400">Color</span>
          <div className="flex items-center gap-1">
            {PATH_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Path color ${hex}`}
                onClick={() => patch({ color: hex })}
                className={`h-4 w-4 rounded-full border ${
                  cur.color.toLowerCase() === hex ? 'border-white scale-110' : 'border-zinc-700'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
            <input
              aria-label="Custom drone path color"
              type="color"
              value={cur.color}
              onChange={(e) => patch({ color: e.target.value })}
              className="h-4 w-5 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-0.5">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            className="accent-amber-400"
            checked={cur.xray}
            onChange={(e) => patch({ xray: e.target.checked })}
          />
          <span>X-Ray through walls</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            className="accent-amber-400"
            checked={cur.showMarkers}
            onChange={(e) => patch({ showMarkers: e.target.checked })}
          />
          <span>Arrows &amp; pins</span>
        </label>
      </div>
    </div>
  );
}

export function DronePinsEditor({
  run,
  tick,
  pins,
  onSave,
  onCaptureCameraPos,
  onJumpToPin,
  onPreviewPin,
  onEnsurePathVisible,
  hideAddRow = false,
}: {
  run: RunMetadata;
  tick: number;
  pins: DronePin[];
  onSave: (pins: DronePin[]) => void;
  onCaptureCameraPos: () => [number, number, number] | null;
  onJumpToPin?: (pin: DronePin) => void;
  onPreviewPin?: (pin: DronePin) => void;
  onEnsurePathVisible?: () => void;
  hideAddRow?: boolean;
}) {
  const nowTick = Math.max(run.startTick, Math.min(run.endTick, Math.round(tick)));
  const formatTime = (t: number) => `${((t - run.runStartTick) / run.tickRate).toFixed(2)}s`;

  function handlePinHere(strength: DronePinStrength = 'guide') {
    const pos = onCaptureCameraPos();
    if (!pos) return;
    const pin: DronePin = {
      id: `pin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      tick: nowTick,
      x: pos[0],
      y: pos[1],
      z: pos[2],
      windowSec: 2.0,
      strength,
    };
    const next = [...pins, pin].sort((a, b) => a.tick - b.tick);
    onSave(next);
    onEnsurePathVisible?.();
  }

  function updatePin(id: string, patch: Partial<DronePin>) {
    const next = pins
      .map((p) => (p.id === id ? { ...p, ...patch } : p))
      .sort((a, b) => a.tick - b.tick);
    onSave(next);
  }

  function movePinToCamera(id: string) {
    const pos = onCaptureCameraPos();
    if (!pos) return;
    updatePin(id, { x: pos[0], y: pos[1], z: pos[2] });
  }

  function removePin(id: string) {
    onSave(pins.filter((p) => p.id !== id));
  }

  return (
    <div className="space-y-2 text-[11px] text-zinc-200">
      {!hideAddRow && (
        <>
          <p className="text-[10px] leading-snug text-zinc-400">
            Press <kbd className="rounded bg-zinc-800 px-1 font-mono text-amber-200">P</kbd> in Drone to fly &amp; place a pin, then press <kbd className="rounded bg-zinc-800 px-1 font-mono text-amber-200">P</kbd> again to drop &amp; preview.
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handlePinHere('guide')}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <MapPin className="h-3.5 w-3.5" />
              Pin Drone Here ({formatTime(nowTick)})
            </button>
            {pins.length > 0 && (
              <button
                type="button"
                onClick={() => onSave([])}
                className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-400 hover:border-rose-500/60 hover:text-rose-300"
                title="Clear all trajectory pins for this run"
              >
                Clear ({pins.length})
              </button>
            )}
          </div>
        </>
      )}

      {pins.length === 0 ? (
        <div className="rounded border border-dashed border-zinc-800 px-2 py-2 text-center text-[10px] text-zinc-500">
          No pins on {run.playerName} yet. Press <b>P</b> (or click <b>Fly &amp; Place Pin</b>) to guide the drone around tricky jumps.
        </div>
      ) : (
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
          {pins.map((pin, idx) => (
            <div
              key={pin.id}
              className="rounded border border-zinc-800 bg-zinc-950/80 p-1.5 text-[10px]"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono font-semibold text-amber-300">
                  #{idx + 1} · {formatTime(pin.tick)}
                </span>
                <div className="flex items-center gap-1">
                  {onPreviewPin && (
                    <button
                      type="button"
                      onClick={() => onPreviewPin(pin)}
                      className="rounded border border-emerald-500/50 bg-emerald-500/15 p-1 text-emerald-200 hover:bg-emerald-500/30"
                      title="Preview this pin in Drone (rewinds 2.5s and plays)"
                    >
                      <Play className="h-2.5 w-2.5 fill-current" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updatePin(pin.id, {
                        strength: pin.strength === 'strict' ? 'guide' : 'strict',
                      })
                    }
                    className={
                      pin.strength === 'strict'
                        ? 'rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200'
                        : 'rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-200'
                    }
                    title="Guide = smooth pull while prioritizing wall clearance; Strict = route straight through this spot"
                  >
                    {pin.strength === 'strict' ? 'Strict' : 'Guide'}
                  </button>
                  {onJumpToPin && (
                    <button
                      type="button"
                      onClick={() => onJumpToPin(pin)}
                      className="rounded border border-zinc-700 p-1 text-zinc-300 hover:border-cyan-500 hover:text-cyan-200"
                      title="Fly Free Cam to this pin to inspect or adjust"
                    >
                      <Navigation className="h-2.5 w-2.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => movePinToCamera(pin.id)}
                    className="rounded border border-zinc-700 p-1 text-zinc-300 hover:border-amber-500 hover:text-amber-200"
                    title="Move this pin to current camera position"
                  >
                    <Crosshair className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePin(pin.id, { tick: nowTick })}
                    className="rounded border border-zinc-700 p-1 text-zinc-300 hover:border-amber-500 hover:text-amber-200"
                    title="Set pin time to current playhead"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePin(pin.id)}
                    className="rounded border border-zinc-700 p-1 text-zinc-400 hover:border-rose-500 hover:text-rose-300"
                    title="Delete pin"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>
              <label className="mt-1 flex items-center gap-2 text-[9px] text-zinc-400">
                <span className="shrink-0">Lead-in ±{pin.windowSec.toFixed(1)}s</span>
                <input
                  type="range"
                  aria-label={`Pin ${idx + 1} lead-in window`}
                  className="w-full accent-amber-400"
                  min={0.5}
                  max={6.0}
                  step={0.5}
                  value={pin.windowSec}
                  onChange={(e) => updatePin(pin.id, { windowSec: Number(e.target.value) })}
                />
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
