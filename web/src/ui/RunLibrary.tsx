import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Columns2, FileUp, Globe, HardDrive, Link2, Play, Search } from 'lucide-react';
import { replayModes } from './ReplayToolbar';
import { MAX_RUN_SLOTS } from '../engine/MasterClock';
import type { RunMetadata } from '../engine/RunTrack';
import type { LoaderTab } from './RunLoaderModal';
import { listCachedRuns, type UpdateInfo } from './api';
import { formatRunTime } from './JumpHud';
import { UpdateMenuBanner } from './UpdateNotifier';

// A static course diagram, drawn once at display resolution, even while the replay clock ticks.
function CourseDiagram() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 620, 290);
    type Point = [number, number];
    function face(points: Point[], fill: string | CanvasGradient, stroke = '#52545a') {
      ctx!.beginPath();
      points.forEach(([x,y]) => ctx!.lineTo(x,y));
      ctx!.closePath();
      ctx!.fillStyle = fill;
      ctx!.fill();
      ctx!.strokeStyle = stroke;
      ctx!.lineWidth = .85;
      ctx!.stroke();
    }
    function platform(x: number, y: number, w: number, lit: boolean) {
      const h = w * .41;
      const front = ctx!.createLinearGradient(0,y,0,290);
      front.addColorStop(0, lit ? '#81451b' : '#373a40');
      front.addColorStop(1,'#181a1f');
      face([[x-w,y],[x,y+h],[x,320],[x-w,320]],front,lit ? '#ac6325' : '#454950');
      face([[x+w,y],[x,y+h],[x,320],[x+w,320]],'#1c1e23');
      face([[x-w,y],[x,y-h],[x+w,y],[x,y+h]],lit ? '#dd8724' : '#454950',lit ? '#ffbe50' : '#6d7178');
      ctx!.save();
      ctx!.clip();
      ctx!.strokeStyle=lit ? '#ffd88855' : '#9da2aa38';
      for (let i=-3; i<=3; i++) {
        for (const sign of [-1,1]) {
          ctx!.beginPath();
          ctx!.moveTo(x-w,y+sign*h+i*h/2);
          ctx!.lineTo(x+w,y-sign*h+i*h/2);
          ctx!.stroke();
        }
      }
      ctx!.restore();
    }
    platform(415,112,64,false);
    platform(138,222,72,false);
    platform(305,177,70,false);
    platform(520,115,94,true);
    platform(604,210,85,false);
    const route = new Path2D('M-12 256 Q58 43 138 222 Q209 12 305 177 Q395 -57 520 115 Q574 -19 680 12');
    ctx.lineWidth=2.6;
    ctx.strokeStyle='#ffae30';
    ctx.shadowColor='#ff921b';
    ctx.shadowBlur=16;
    ctx.stroke(route);
    ctx.shadowBlur=0;
    ctx.strokeStyle='#ffd78c';
    ctx.lineWidth=1.2;
    ctx.stroke(route);
    for (const [x,y] of [[138,222],[305,177],[520,115]]) {
      ctx.beginPath();
      ctx.ellipse(x,y,16,6.6,0,0,Math.PI*2);
      ctx.strokeStyle='#ffe2a1';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x,y,4.5,0,2*Math.PI);
      ctx.fillStyle='#fff5ce';
      ctx.fill();
    }
  }, []);
  return <canvas aria-hidden="true" ref={ref} width={1240} height={580}/>;
}

interface Props {
  onLoad: (tab: LoaderTab, search?: string) => void;
  onPlay: (slot: number, meta: RunMetadata) => Promise<void>;
  onCompare: (first: RunMetadata, second: RunMetadata) => Promise<void>;
  mode: typeof replayModes[number][0];
  onMode: (mode: typeof replayModes[number][0]) => void;
  busy: boolean;
  refresh: boolean;
  updateInfo?: UpdateInfo | null;
  onOpenUpdateDetails?: () => void;
  onDismissUpdate?: () => void;
}

export function filterRuns(runs: RunMetadata[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return runs.filter(run => {
    const text = [run.playerName,run.playerClass,run.mapName,run.recordId].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function RunLibrary({
  onLoad, onPlay, onCompare, mode, onMode, busy, refresh,
  updateInfo, onOpenUpdateDetails, onDismissUpdate,
}: Props) {
  const [runs,setRuns] = useState<RunMetadata[] | null>(null);
  const [query,setQuery] = useState('');
  const [error,setError] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [first, setFirst] = useState<RunMetadata | null>(null);
  useEffect(() => {
    let current = true;
    if (!refresh) listCachedRuns().then(items => {
      if (current) {
        setRuns(items);
        setFirst(selected => items.find(run => run.runId === selected?.runId) ?? null);
        if (items.length < 2) setComparing(false);
        setError(false);
      }
    }).catch(() => { if (current) setError(true); });
    return () => { current = false; };
  },[refresh]);
  const filtered = useMemo(() => {
    if (!runs) return null;
    const candidates = first ? runs.filter(run => run.mapName === first.mapName && run.runId !== first.runId) : runs;
    return filterRuns(candidates, query);
  }, [runs, query, first]);
  function choose(run: RunMetadata) {
    if (!comparing) void onPlay(0, run);
    else if (first) void onCompare(first, run);
    else { setFirst(run); setQuery(''); }
  }
  return <div className="run-library">
    <div className="library-inner">
      {updateInfo?.updateAvailable && onOpenUpdateDetails && onDismissUpdate && (
        <UpdateMenuBanner
          info={updateInfo}
          onDetails={onOpenUpdateDetails}
          onDismiss={onDismissUpdate}
        />
      )}
      <section className="library-hero">
        <CourseDiagram/>
        <div className="library-intro">
          <h1>Open a replay</h1>
          <p>Watch a TF2 jump run or compare up to {MAX_RUN_SLOTS} runners on the same map.</p>
          <div className="library-actions">
            <button disabled={busy} onClick={() => onLoad('browser')}><Globe size={16}/>Browse Tempus</button>
            <button disabled={busy} onClick={() => onLoad('local')}><FileUp size={16}/>Local file</button>
            <button disabled={busy} onClick={() => onLoad('direct')}><Link2 size={16}/>Record ID</button>
          </div>
          <span>Or drop a .dem or .bsp file anywhere</span>
        </div>
      </section>
      <section className="library-cache">
        <div className="library-heading">
          <h2><HardDrive size={17}/>Cached runs {runs && <span>{runs.length}</span>}</h2>
          {!!runs?.length && <>
            <label><Search size={14}/><input aria-label="Search cached runs" type="search" value={query} onChange={e=>setQuery(e.target.value)}
              placeholder="Player, map or ID"/></label>
            {runs.length > 1 && <button aria-pressed={comparing} onClick={() => {setComparing(!comparing); setFirst(null);}}>
              <Columns2 size={14}/>{comparing ? 'Cancel' : 'Compare'}
            </button>}
          </>}
        </div>
        {comparing && <div className="library-pair" role="status">
          {first ? <>
            <span>Run A · <strong>{first.playerName}</strong> on {first.mapName}. Choose Run B to start.</span>
            <button onClick={() => {setFirst(null); setQuery('');}}>Change A</button>
          </> : 'Choose Run A. Then pick another run on the same map.'}
        </div>}
        {filtered && filtered.length > 0 ? <div className="library-list">
          <div className="library-row library-columns"><span>Player</span><span>Map</span><span>Class</span><span>Time</span></div>
          {filtered.slice(0,comparing ? undefined : 6).map(run => <button key={run.runId} className="library-row" disabled={busy}
            onClick={() => choose(run)} title={'Load '+run.playerName+' on '+run.mapName+' · '+run.runId}>
            <strong>{comparing ? <b>{first ? 'B' : 'A'}</b> : <Play size={12}/>}<span>{run.playerName}</span></strong>
            <span>{run.mapName}</span><span>{run.playerClass}</span>
            <span>{formatRunTime(run.durationSeconds)}</span><ArrowRight size={14}/>
          </button>)}
          {!comparing && filtered.length>6 && <button className="library-all" onClick={()=>onLoad('cached',query)}>View all matching runs<ArrowRight size={14}/></button>}
        </div> : <div className="library-empty">{error ? 'Could not load the local library.' :
          !runs ? 'Checking the local cache…' : first && !query ? 'No other cached runs on this map. Choose a different Run A.' :
          runs.length ? 'No matching runs. Try a different player or map.' :
            'Your runs will appear here after you load them from Tempus or a demo.'}</div>}
      </section>
      {runs?.length === 0 && <section className="library-modes">
        <h2>Choose your starting view</h2>
        <p>You can switch views any time during playback.</p>
        <div>{replayModes.map(([id, Icon, name, description]) =>
          <button key={id} aria-pressed={id === mode} onClick={() => onMode(id)}>
            <strong><Icon size={16}/>{name}</strong>{description}
          </button>)}</div>
      </section>}
    </div>
  </div>;
}
