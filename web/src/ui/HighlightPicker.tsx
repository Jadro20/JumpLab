import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Repeat, X } from 'lucide-react';
import { highlightLabels, highlightRange, type Highlight, type HighlightKind } from '../engine/RaceHighlights';
import type { MasterTickClock } from '../engine/MasterClock';
import { formatRunTime } from './JumpHud';

type Filter = 'all' | HighlightKind;
const kinds = Object.keys(highlightLabels) as HighlightKind[];
const colors = { pass: '#34d399', battle: '#facc15', speed: '#60a5fa', sync: '#c084fc', finish: '#f4f4f5' };

export const HighlightPicker = memo(function HighlightPicker({ events, clock, onSeek, markers }: {
  events: Highlight[]; clock: MasterTickClock; onSeek: () => void; markers: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [lead, setLead] = useState(2);
  const rail = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!markers || !rail.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(rail.current);
    return () => observer.disconnect();
  }, [markers]);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const filtered = useMemo(() => filter === 'all' ? events : events.filter(e => e.kind === filter), [events, filter]);
  const { tickRate: rate, minRelativeTick: min, maxRelativeTick: max } = clock;
  const marks = useMemo(() => {
    // Limit DOM work for crowded timelines. Every event remains in the picker.
    if (!width || !markers) return [];
    const priority = {finish: 5, pass: 4, sync: 3, speed: 2, battle: 1};
    const spacing = Math.max(14 / width, 1 / 64) * (max - min);
    const chosen: Highlight[] = [];
    for (const e of [...filtered].sort((a, b) => priority[b.kind] - priority[a.kind])) {
      if (!chosen.some(other => Math.abs(e.tick - other.tick) < spacing)) chosen.push(e);
    }
    return chosen.sort((a, b) => a.tick - b.tick);
  }, [filtered, min, max, width, markers]);

  function jump(e: Highlight, loop = false) {
    const { start, end } = highlightRange(clock, e.tick, lead);
    if (loop && end > start) {
      clock.loopA = start;
      clock.loopB = end;
      clock.loopEnabled = true;
      clock.playing = true;
    } else if (clock.loopEnabled && clock.loopA !== null && clock.loopB !== null &&
      (start < Math.min(clock.loopA, clock.loopB) || e.tick >= Math.max(clock.loopA, clock.loopB))) {
      clock.loopEnabled = false;
    }
    clock.reverse = false;
    clock.seekRelativeTick(start);
    onSeek();
    setOpen(false);
  }
  const label = (e: Highlight) => formatRunTime(e.tick / rate) + ' · ' + highlightLabels[e.kind] + ' · ' + e.detail;
  return <>
    {markers && <div ref={rail} className="highlight-rail" aria-label="Timeline highlights">
      {marks.map((e, i) => <button key={i} type="button" aria-label={label(e)} title={label(e)}
        style={{ left: (100 * (e.tick - min) / Math.max(1, max - min)) + '%', color: colors[e.kind] }}
        onClick={() => jump(e)}><span/></button>)}
    </div>}
    <div className="highlight-anchor" ref={container}>
      <button type="button" ref={trigger} className="highlight-toggle" aria-label="Highlights"
        aria-expanded={open} title="Find race highlights" onClick={() => setOpen(v => !v)}>
        <Clapperboard size={13}/><span>Highlights</span>
      </button>
      {open && <div className="highlight-panel" role="region" aria-label="Replay highlights">
        <div className="highlight-heading"><strong>Highlights · {filtered.length}</strong>
          <button type="button" aria-label="Close highlights" onClick={() => setOpen(false)}><X size={15}/></button>
        </div>
        <div className="highlight-options">
          <select aria-label="Highlight type" value={filter} onChange={e => setFilter(e.target.value as Filter)}>
            <option value="all">All events</option>
            {kinds.map(k => <option key={k} value={k}>{highlightLabels[k]}</option>)}
          </select>
          <select aria-label="Highlight lead-in" value={lead} onChange={e => setLead(Number(e.target.value))}>
            {[0, 1, 2, 3, 5].map(t => <option key={t} value={t}>{t ? t + ' s before' : 'At event'}</option>)}
          </select>
        </div>
        <div className="highlight-list" key={filter}>
          {!filtered.length && <p>No matching moments in this replay.</p>}
          {filtered.map((e, i) => <div key={i}>
            <button type="button" title={label(e)} onClick={() => jump(e)}>
              <time>{formatRunTime(e.tick / rate)}</time>
              <span><strong style={{ color: colors[e.kind] }}>{highlightLabels[e.kind]}</strong>
              <span>{e.detail}</span></span>
            </button>
            <button type="button" title="Set A–B loop and play" aria-label={'Loop ' + label(e)}
              onClick={() => jump(e, true)}><Repeat size={14}/></button>
          </div>)}
        </div>
        <p>Choose a moment to seek or use ↻ to set an A–B loop ending 2 seconds after it.</p>
      </div>}
    </div>
  </>;
});
