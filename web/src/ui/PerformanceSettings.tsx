import { Check } from 'lucide-react';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { graphicsNames, graphicsPresets, matchGraphics, readGraphics } from '../engine/Performance';

const descriptions = {
  Low: 'Silhouettes, simple POV and projectile models, no smoke or cosmetics.',
  Balanced: 'TF2 players and POV, cosmetics, simple projectiles and classic effects.',
  High: 'Default models, unusuals, plume smoke, burst explosions and classic lighting.',
  Ultra: 'High detail with enhanced lighting, dynamic lights and atmospheric fog.',
};

export function PerformanceSettings({ settings, onChange }: {
  settings: ViewerSettings;
  onChange: (patch: Partial<ViewerSettings>) => void;
}) {
  const active = matchGraphics(settings);
  const saved = settings.savedGraphics;
  return <section className="space-y-3">
    <div className="flex items-center justify-between">
      <strong className="text-sm text-zinc-100">Graphics preset</strong>
      <span className="rounded bg-amber-400/10 px-2 py-1 text-xs text-amber-300">{active}</span>
    </div>
    <div className="grid gap-1.5">
      {graphicsNames.map(name => <button key={name} type="button" aria-pressed={name === active}
        className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-left hover:border-zinc-600 aria-pressed:border-amber-500/60 aria-pressed:bg-amber-500/10"
        onClick={() => onChange({ ...graphicsPresets[name], savedGraphics: active === 'Custom' ? readGraphics(settings) : saved })}>
        <span className="flex items-center gap-1.5 font-semibold text-zinc-100">
          {name === active && <Check size={13} className="text-amber-300"/>}{name}
          <span className="ml-auto font-mono text-[11px] text-zinc-400">{Math.round(graphicsPresets[name].previewScale * 100)}%</span>
        </span>
        <span className="mt-1 block text-[11px] leading-snug text-zinc-400">{descriptions[name]}</span>
      </button>)}
    </div>
    <label className="block">
      <span className="flex justify-between">Preview resolution <span>{Math.round(settings.previewScale * 100)}%</span></span>
      <input type="range" min="50" max="150" step="5" aria-label="Preview resolution" className="w-full"
        value={Math.round(settings.previewScale * 100)} onChange={e => onChange({ previewScale: Number(e.target.value) / 100 })}/>
    </label>
    <p>Adjust resolution or change individual model, effect and lighting settings to create a custom mix. Switching to a preset saves that mix.</p>
    <button className="rounded border border-zinc-700 px-2 py-1.5 text-xs disabled:opacity-40"
      disabled={!saved} onClick={() => saved && onChange(saved)}>Restore custom mix</button>
    <p>Preview resolution scales the live canvas up to 2× the window dimensions. Studio and fixed-size recordings keep their selected resolution. Per-runner model overrides still apply.</p>
  </section>;
}
