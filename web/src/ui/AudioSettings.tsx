import { useState } from 'react';
import type { ViewerSettings } from '../modes/DualPovRenderer';
import { AUDIO_FIELDS, AUDIO_PRESETS, AudioMix } from '../engine/ReplayAudio';

interface Props {
  settings: ViewerSettings;
  onChange: (settings: Partial<ViewerSettings>) => void;
  preview: () => Promise<string>;
}

export function AudioSettings({ settings, onChange, preview }: Props) {
  const [status, setStatus] = useState('');
  const mix = settings.audioMix;
  const selected = Object.entries(AUDIO_PRESETS).find(([, preset]) =>
    preset.rocket === mix.rocket && AUDIO_FIELDS.every(([key]) => mix[key] === preset[key]))?.[0] ?? '';
  const selectStyle = 'rounded border border-zinc-700 bg-zinc-900 px-2 py-1';
  const slider = (label: string, value: number, change: (n: number) => void) =>
    <label key={label} className="block"><span className="flex justify-between gap-1">{label}
      <output className="font-mono text-amber-300">{Math.round(value * 100)}%</output></span>
      <input className="w-full accent-amber-400" aria-label={label} type="range" min="0" max="1" step="0.01"
        value={value} onChange={e => change(Number(e.target.value))}/></label>;
  return <div className="space-y-3 text-xs text-zinc-200">
    <div className="flex items-center justify-between">
      <label>Mix preset <select className={selectStyle} value={selected}
        onChange={e => onChange({ audioMix: { ...AUDIO_PRESETS[e.target.value] } })}>
        {!selected && <option value="" disabled>Custom</option>}
        {Object.keys(AUDIO_PRESETS).map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={settings.soundMuted}
        onChange={e => onChange({soundMuted:e.target.checked})}/> Mute</label>
    </div>
    {slider('Master volume', settings.soundVolume, soundVolume => onChange({ soundVolume }))}
    <label className="block">Sound source <select className={selectStyle} value={settings.useTf2Sounds ? 'local' : 'synth'}
      onChange={e => { setStatus(''); onChange({ useTf2Sounds:e.target.value === 'local' }); }}>
      <option value="local">Local TF2 samples</option><option value="synth">Synthesized effects</option>
    </select></label>
    <label className="block">Rocket launcher <select className={selectStyle} value={mix.rocket}
      onChange={e => onChange({audioMix:{...mix, rocket:e.target.value as AudioMix['rocket']}})}>
      <option value="auto">Recorded weapon</option><option value="stock">Stock</option><option value="original">Original</option>
    </select></label>
    <div className="grid grid-cols-2 gap-x-4 gap-y-1">{AUDIO_FIELDS.map(([key,label]) =>
      slider(label, mix[key], value => onChange({audioMix:{...mix, [key]:value}})))}</div>
    <div className="flex items-center gap-2"><button type="button" disabled={settings.soundMuted || !settings.soundVolume}
      className="rounded border border-zinc-600 px-2 py-1 hover:border-amber-400 disabled:opacity-40"
      onClick={async () => { setStatus('Loading preview…'); try { setStatus(await preview()); }
        catch { setStatus('Audio preview unavailable'); } }}>Preview jump</button>
      <span role="status" className="text-zinc-400">{status}</span></div>
  </div>;
}
