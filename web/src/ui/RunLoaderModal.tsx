import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Globe, History, Link2, Loader2, Map as MapIcon, X } from 'lucide-react';
import { MAX_RUN_SLOTS } from '../engine/MasterClock';
import { RunMetadata } from '../engine/RunTrack';
import {
  inspectLocalDemoFile,
  listCachedRuns,
  LocalInspectResponse,
  parseTempusRecordId,
  sliceLocalDemo,
  uploadLocalBspFile,
} from './api';
import { filterRuns } from './RunLibrary';
import { formatRunTime } from './JumpHud';
import {
  ApplyRosterResult,
  FailedTempusRecord,
  RosterSelectionItem,
  TempusBrowser,
} from './TempusBrowser';

export type LoaderTab = 'browser' | 'direct' | 'local' | 'cached';

interface RunLoaderModalProps {
  open: boolean;
  initialTab?: LoaderTab;
  droppedDemo?: File;
  initialSearch?: string;
  onClose: () => void;
  currentMapName?: string | null;
  loadedMetas: (RunMetadata | null)[];
  failedTempusRecords: Record<number, FailedTempusRecord>;
  onApplyTempusRoster: (items: RosterSelectionItem[]) => Promise<ApplyRosterResult>;
  onLoadTempusPair: (recordA: number | null, recordB: number | null) => Promise<void>;
  onLoadCachedRun: (slotIndex: number, meta: RunMetadata) => Promise<void>;
  nextFreeGhostSlot: number | null;
  onLocalBspUploaded: (mapName: string) => Promise<void>;
  busyMessage: string | null;
}

export const RunLoaderModal: React.FC<RunLoaderModalProps> = ({
  open,
  initialTab,
  droppedDemo,
  initialSearch,
  onClose,
  currentMapName,
  loadedMetas,
  failedTempusRecords,
  onApplyTempusRoster,
  onLoadTempusPair,
  onLoadCachedRun,
  nextFreeGhostSlot,
  onLocalBspUploaded,
  busyMessage,
}) => {
  const [tab, setTab] = useState<LoaderTab>('browser');
  const [query, setQuery] = useState('');
  const inspectedDrop = useRef<File | undefined>(undefined);
  const inspectionId = useRef(0);
  const [inputA, setInputA] = useState('');
  const [inputB, setInputB] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cachedRuns, setCachedRuns] = useState<RunMetadata[]>([]);
  const [cacheIssue, setCacheIssue] = useState('');
  const matches = useMemo(() => filterRuns(cachedRuns, query), [cachedRuns, query]);

  // Local .dem inspection workflow
  const [localSlot, setLocalSlot] = useState<'A' | 'B' | 'next'>('A');
  const [inspected, setInspected] = useState<LocalInspectResponse | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<number | undefined>(undefined);
  const [localStartTick, setLocalStartTick] = useState('');
  const [localEndTick, setLocalEndTick] = useState('');
  const [localBusy, setLocalBusy] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      let current = true;
      if (initialTab) setTab(initialTab);
      setQuery(initialSearch ?? '');
      setError(null);
      setCacheIssue('');
      listCachedRuns().then(runs => { if (current) setCachedRuns(runs); })
        .catch(() => { if (current) setCacheIssue('Could not load cached runs. Reopen Load Runs to try again.'); });
      return () => { current = false; };
    }
    inspectedDrop.current = undefined;
  }, [open, initialTab, initialSearch]);

  useEffect(() => {
    if (!open || !droppedDemo || droppedDemo === inspectedDrop.current) return;
    inspectedDrop.current = droppedDemo;
    setTab('local');
    void handleDemSelect(droppedDemo);
  }, [open, droppedDemo]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [open, onClose]);

  if (!open) return null;

  const handleLaunchTempus = async (idA: number | null, idB: number | null) => {
    setError(null);
    try {
      await onLoadTempusPair(idA, idB);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTempusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const idA = inputA.trim() ? parseTempusRecordId(inputA) : null;
    const idB = inputB.trim() ? parseTempusRecordId(inputB) : null;
    if (inputA.trim() && !idA) {
      setError('Run A must be a valid Tempus record ID or tempus2.xyz/records/... URL');
      return;
    }
    if (inputB.trim() && !idB) {
      setError('Run B must be a valid Tempus record ID or tempus2.xyz/records/... URL');
      return;
    }
    if (!idA && !idB) {
      setError('Enter at least one Tempus record ID');
      return;
    }
    await handleLaunchTempus(idA, idB);
  };

  const handleDemSelect = async (file: File) => {
    const request = ++inspectionId.current;
    setError(null);
    setInspected(null);
    setLocalBusy(`Inspecting ${file.name}...`);
    try {
      const res = await inspectLocalDemoFile(file);
      if (request !== inspectionId.current) return;
      setInspected(res);
      setSelectedEntityId(res.inspection.players[0]?.entityId);
      setLocalStartTick('0');
      setLocalEndTick(String(res.inspection.totalTicks));
    } catch (err) {
      if (request === inspectionId.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (request === inspectionId.current) setLocalBusy(null);
    }
  };

  const handleSliceLocal = async () => {
    if (!inspected) return;
    setError(null);
    setLocalBusy(`Slicing ${inspected.fileName}...`);
    try {
      const meta = await sliceLocalDemo({
        demoKey: inspected.demoKey,
        playerEntityId: selectedEntityId,
        startTick: localStartTick ? Number(localStartTick) : undefined,
        endTick: localEndTick ? Number(localEndTick) : undefined,
      });
      const targetIdx =
        localSlot === 'A' ? 0 : localSlot === 'B' ? 1 : (nextFreeGhostSlot ?? 1);
      await onLoadCachedRun(targetIdx, meta);
      setInspected(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalBusy(null);
    }
  };

  const handleBspUpload = async (file: File) => {
    setError(null);
    setLocalBusy(`Compiling ${file.name} (geometry, lightmaps & textures)...`);
    try {
      const manifest = await uploadLocalBspFile(file);
      await onLocalBspUploaded(manifest.mapName);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalBusy(null);
    }
  };

  const isBusy = Boolean(busyMessage || localBusy);

  return (
    <div role="dialog" aria-label="Load runs" aria-modal="true" className="run-loader fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        {/* Header + Tabs */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <div className="flex items-center gap-2">
            {(
              [
                ['browser', Globe, 'Tempus Browser'],
                ['direct', Link2, 'Record IDs'],
                ['local', FileUp, 'Local files'],
                ['cached', History, `Cached (${cachedRuns.length})`],
              ] as [LoaderTab, React.FC<{ className?: string }>, string][]
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                aria-pressed={tab === key}
                type="button"
                onClick={() => {
                  setTab(key);
                  setError(null);
                }}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  tab === key
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close run loader"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {isBusy && (
            <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2.5 text-xs text-amber-200">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>{localBusy || busyMessage}</span>
            </div>
          )}

          {tab === 'browser' && (
            <TempusBrowser
              initialMapName={currentMapName}
              loadedMetas={loadedMetas}
              failedRecords={failedTempusRecords}
              isBusy={isBusy}
              onLaunchQuickPair={(a, b) => handleLaunchTempus(a, b)}
              onApplyRoster={async (items) => {
                setError(null);
                try {
                  const res = await onApplyTempusRoster(items);
                  if (res.loadedCount > 0) {
                    onClose();
                  }
                  return res;
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                  return { loadedCount: 0, failed: [] };
                }
              }}
            />
          )}

          {tab === 'direct' && (
            <div className="space-y-5">
              {/* Direct Tempus2 Record IDs */}
              <form onSubmit={handleTempusSubmit} className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Paste Tempus2 Record IDs / URLs
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-amber-400">
                      Run A (Left / Top)
                    </label>
                    <input
                      type="text"
                      value={inputA}
                      onChange={(e) => setInputA(e.target.value)}
                      placeholder="e.g. 8758401 or tempus2.xyz/records/..."
                      className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-sky-400">
                      Run B (Right / Bottom)
                    </label>
                    <input
                      type="text"
                      value={inputB}
                      onChange={(e) => setInputB(e.target.value)}
                      placeholder="Optional second record ID"
                      className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="rounded-md bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    Load Tempus Runs
                  </button>
                </div>
              </form>

            </div>
          )}

          {tab === 'local' && (
            <div>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Local Files (.dem / .bsp)
                  </span>
                  <div className="flex items-center gap-1 text-[11px]">
                    <span className="text-zinc-500">Target Slot:</span>
                    {(['A', 'B', ...(nextFreeGhostSlot !== null ? ['next'] : [])] as ('A' | 'B' | 'next')[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setLocalSlot(s)}
                        className={`rounded px-2 py-0.5 font-semibold ${
                          localSlot === s
                            ? s === 'A'
                              ? 'bg-amber-500 text-zinc-950'
                              : s === 'B'
                                ? 'bg-sky-500 text-zinc-950'
                                : 'bg-violet-500 text-zinc-950'
                            : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'
                        }`}
                      >
                        {s === 'next' ? `+ Slot ${(nextFreeGhostSlot ?? 0) + 1}` : `Run ${s}`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/50 px-4 py-4 text-center hover:border-amber-500/60 hover:bg-zinc-900">
                    <FileUp className="h-5 w-5 text-amber-400" />
                    <span className="text-xs font-medium text-zinc-200">Select Local .dem File</span>
                    <span className="text-[11px] text-zinc-500">POV or SourceTV demo</span>
                    <input
                      type="file"
                      disabled={isBusy}
                      accept=".dem"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleDemSelect(f);
                      }}
                    />
                  </label>

                  <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/50 px-4 py-4 text-center hover:border-sky-500/60 hover:bg-zinc-900">
                    <MapIcon className="h-5 w-5 text-sky-400" />
                    <span className="text-xs font-medium text-zinc-200">
                      Upload Custom .bsp / .bsp.bz2 Map
                    </span>
                    <span className="text-[11px] text-zinc-500">Auto-decompresses .bz2 + compiles</span>
                    <input
                      type="file"
                      disabled={isBusy}
                      accept=".bsp,.bz2"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleBspUpload(f);
                      }}
                    />
                  </label>
                </div>

                {inspected && (
                  <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-900/80 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-100">
                        {inspected.fileName} — {inspected.inspection.mapName}
                      </span>
                      <span className="text-zinc-400">
                        {inspected.inspection.isPovDemo ? 'POV Demo' : 'SourceTV'} ·{' '}
                        {inspected.inspection.totalTicks} ticks
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">Player</label>
                        <select
                          aria-label="Demo player"
                          value={selectedEntityId ?? ''}
                          onChange={(e) => setSelectedEntityId(Number(e.target.value))}
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100"
                        >
                          {inspected.inspection.players.map((p) => (
                            <option key={p.entityId} value={p.entityId}>
                              {p.name} ({p.playerClass})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">Start Tick</label>
                        <input
                          type="number"
                          aria-label="Start tick"
                          value={localStartTick}
                          onChange={(e) => setLocalStartTick(e.target.value)}
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">End Tick</label>
                        <input
                          type="number"
                          aria-label="End tick"
                          value={localEndTick}
                          onChange={(e) => setLocalEndTick(e.target.value)}
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleSliceLocal}
                        className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                      >
                        Slice & Load into Run {localSlot}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'cached' && (
            <div className="space-y-2">
              <input type="search" className="cache-search" value={query} onChange={event => setQuery(event.target.value)}
                aria-label="Filter cached runs" placeholder="Find a player, map, class or record ID"/>
              {cacheIssue ? <p role="alert" className="p-3 text-xs text-rose-300">{cacheIssue}</p> : cachedRuns.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500">
                  No cached runs yet. Runs loaded from Tempus or local .dem files appear here for instant reload.
                </div>
              ) : (
                <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
                  {!matches.length && <p className="p-4 text-center text-xs text-zinc-400">No matching runs</p>}
                  {matches.map((run) => (
                    <div
                      key={run.runId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-zinc-900/50 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-zinc-100">
                          {run.playerName}{' '}
                          <span className="text-zinc-400">on {run.mapName}</span>
                        </div>
                        <div className="text-[11px] text-zinc-500 tabular-nums">
                          {run.playerClass} · {formatRunTime(run.durationSeconds)} · {run.tickCount}{' '}
                          ticks
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            await onLoadCachedRun(0, run);
                            onClose();
                          }}
                          className="rounded bg-amber-500/20 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/35"
                        >
                          Load A
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            await onLoadCachedRun(1, run);
                            onClose();
                          }}
                          className="rounded bg-sky-500/20 px-2 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/35"
                        >
                          Load B
                        </button>
                        {nextFreeGhostSlot !== null && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              await onLoadCachedRun(nextFreeGhostSlot, run);
                              onClose();
                            }}
                            title={`Add into Slot ${nextFreeGhostSlot + 1} of ${MAX_RUN_SLOTS}`}
                            className="rounded bg-violet-500/20 px-2 py-1 text-[11px] font-semibold text-violet-300 hover:bg-violet-500/35"
                          >
                            + Ghost ({nextFreeGhostSlot + 1}/{MAX_RUN_SLOTS})
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
