import React, { useEffect, useState } from 'react';
import { Bookmark, Check, Link2, Play, Plus, Trash2, X } from 'lucide-react';
import { buildBookmarkShareHash, JumpBookmark } from '../engine/Storage';
import { formatRunTime } from './JumpHud';

interface BookmarksModalProps {
  open: boolean;
  onClose: () => void;
  bookmarks: JumpBookmark[];
  canSaveCurrent: boolean;
  defaultLabel: string;
  currentSummary: string;
  onSaveBookmark: (label: string) => void;
  onApplyBookmark: (bm: JumpBookmark) => void;
  onDeleteBookmark: (id: string) => void;
}

export const BookmarksModal: React.FC<BookmarksModalProps> = ({
  open,
  onClose,
  bookmarks,
  canSaveCurrent,
  defaultLabel,
  currentSummary,
  onSaveBookmark,
  onApplyBookmark,
  onDeleteBookmark,
}) => {
  const [label, setLabel] = useState(defaultLabel);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLabel(defaultLabel);
    }
  }, [open, defaultLabel]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveCurrent) return;
    onSaveBookmark(label.trim() || defaultLabel);
    setLabel('');
  };

  const handleCopyLink = (bm: JumpBookmark) => {
    const url = `${window.location.origin}/${buildBookmarkShareHash(bm)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(bm.id);
    setTimeout(() => setCopiedId((prev) => (prev === bm.id ? null : prev)), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Jump &amp; Camera Bookmarks ({bookmarks.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Save current state */}
          <form
            onSubmit={handleSave}
            className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3.5"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-zinc-400">
                Save Current Moment &amp; Camera
              </span>
              {canSaveCurrent && (
                <span className="font-mono text-[10px] text-zinc-500">{currentSummary}</span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={label}
                disabled={!canSaveCurrent}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={
                  canSaveCurrent
                    ? 'e.g. Jump 4 sync timing vs WR'
                    : 'Load at least one run to bookmark'
                }
                className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-40"
              />
              <button
                type="submit"
                disabled={!canSaveCurrent}
                className="flex items-center gap-1 rounded-md bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Save
              </button>
            </div>
          </form>

          {/* Saved bookmarks list */}
          {bookmarks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 py-10 text-center text-zinc-500">
              No saved bookmarks yet. Bookmark any tricky jump, sync offset, or Free-Cam angle to
              jump straight back later.
            </div>
          ) : (
            <div className="space-y-2">
              {bookmarks.map((bm) => {
                const modeLabel =
                  bm.viewMode === 'shared-world'
                    ? bm.sharedCameraMode === 'chase'
                      ? 'Chase Cam'
                      : 'Free-Cam'
                    : bm.viewMode === 'pov-ghost'
                      ? 'POV + Ghost'
                      : 'Dual POV';
                const hasOffsets = bm.offsets.some((o) => o !== 0);

                return (
                  <div
                    key={bm.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/50 px-3.5 py-2.5 hover:border-zinc-700"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-zinc-100">{bm.label}</span>
                        <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                          {bm.mapName || 'Unknown map'}
                        </span>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          {modeLabel}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400 tabular-nums">
                        <span className="font-mono text-zinc-300">
                          @ {formatRunTime(bm.relativeTick / (200 / 3))}
                        </span>
                        {bm.playerNames.length > 0 && (
                          <span className="truncate text-zinc-400">
                            · {bm.playerNames.join(' vs ')}
                          </span>
                        )}
                        {hasOffsets && (
                          <span className="font-mono text-[10px] text-cyan-400">· custom sync</span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyBookmark(bm);
                          onClose();
                        }}
                        className="flex items-center gap-1 rounded-md bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                      >
                        <Play className="h-3 w-3" />
                        Load
                      </button>

                      {bm.recordIds.length > 0 && (
                        <button
                          type="button"
                          title="Copy local share link (#compare=...)"
                          onClick={() => handleCopyLink(bm)}
                          className="rounded-md border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
                        >
                          {copiedId === bm.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Link2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        title="Delete bookmark"
                        onClick={() => onDeleteBookmark(bm.id)}
                        className="rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-500 hover:border-rose-500/40 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
