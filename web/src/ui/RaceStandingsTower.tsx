import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Crown, Flag, ListOrdered, X } from 'lucide-react';
import { computeRaceStandings, formatStandingsDelta } from '../engine/RaceStandings';
import type { RunMetadata, SampledPlayerState } from '../engine/RunTrack';

export interface RaceStandingsTowerProps {
  slotMetas: (RunMetadata | null)[];
  slotColors: string[];
  states: SampledPlayerState[];
  liveTimeGaps: (number | null)[];
  relativeTick: number;
  offsets: number[];
  tickRate: number;
  refSlot: number;
  focusSlot: number;
  onFocusSlot?: (slotIndex: number) => void;
  onClose?: () => void;
}

/**
 * F1-style toggleable Live Race Standings Tower for multi-runner races.
 * Shows live rank, runner color/name, progress/split delta, and speed.
 */
export const RaceStandingsTower: React.FC<RaceStandingsTowerProps> = ({
  slotMetas,
  slotColors,
  states,
  liveTimeGaps,
  relativeTick,
  offsets,
  tickRate,
  refSlot,
  focusSlot,
  onFocusSlot,
  onClose,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const rows = useMemo(
    () =>
      computeRaceStandings({
        slotMetas,
        slotColors,
        states,
        liveTimeGaps,
        relativeTick,
        offsets,
        tickRate,
        refSlot,
        focusSlot,
      }),
    [slotMetas, slotColors, states, liveTimeGaps, relativeTick, offsets, tickRate, refSlot, focusSlot],
  );

  if (rows.length === 0) return null;

  return (
    <aside
      data-hud-panel="race-standings"
      aria-label="Live Race Standings"
      className="race-standings-tower pointer-events-auto"
    >
      <div className="race-standings-header">
        <div className="race-standings-title">
          <span className="race-standings-accent" />
          <ListOrdered className="h-3 w-3 text-amber-400" />
          <span>STANDINGS</span>
          <small>{rows.length}</small>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Expand standings' : 'Collapse standings'}
            aria-label={collapsed ? 'Expand standings' : 'Collapse standings'}
            className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Hide Live Race Standings"
              aria-label="Hide Live Race Standings"
              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="race-standings-body">
          {rows.map((r) => {
            const rankClass =
              r.rank === 1
                ? 'text-amber-400'
                : r.rank === 2
                  ? 'text-zinc-200'
                  : r.rank === 3
                    ? 'text-orange-400'
                    : 'text-zinc-400';

            let deltaNode: React.ReactNode;
            if (r.rank === 1) {
              deltaNode = (
                <span className="inline-flex items-center gap-0.5 text-amber-300">
                  {r.finished ? <Flag className="h-2.5 w-2.5" /> : null}
                  {r.finished ? 'FIN' : 'LEAD'}
                </span>
              );
            } else if (r.splitDeltaSec !== null) {
              const cls = r.splitDeltaSec <= 0 ? 'text-emerald-400' : 'text-rose-400';
              deltaNode = <span className={cls}>{formatStandingsDelta(r.splitDeltaSec)}</span>;
            } else {
              deltaNode = (
                <span className={r.finished ? 'text-emerald-400' : 'text-zinc-400'}>
                  {r.finished ? 'FIN' : `${Math.round(r.progressPct)}%`}
                </span>
              );
            }

            return (
              <button
                key={`${r.slotIndex}-${r.playerName}`}
                type="button"
                onClick={() => onFocusSlot?.(r.slotIndex)}
                className={`race-standings-row ${r.isFocused ? 'is-focused' : ''}`}
                title={`Focus ${r.playerName} (${Math.round(r.progressPct)}% · ${r.horizontalSpeed} u/s)`}
              >
                <span className={`race-standings-rank ${rankClass}`}>{r.rank}</span>
                <span
                  className="race-standings-swatch"
                  style={{ backgroundColor: r.colorHex }}
                />
                <span className="race-standings-name">
                  <span className="truncate">{r.playerName}</span>
                  {r.isRef && <Crown className="h-2.5 w-2.5 shrink-0 text-amber-400" />}
                </span>
                <span className="race-standings-delta">{deltaNode}</span>
                <span className="race-standings-speed">{r.horizontalSpeed}</span>
                <span
                  className="race-standings-progress"
                  style={{
                    width: `${r.progressPct.toFixed(1)}%`,
                    backgroundColor: `${r.colorHex}55`,
                  }}
                />
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
};
