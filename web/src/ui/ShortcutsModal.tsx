import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutEntry {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutEntry[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Playback',
    items: [
      { keys: ['Space'], description: 'Play / Pause (outside locked Free-Cam)' },
      { keys: [',', '.'], description: 'Step -1 / +1 tick' },
      { keys: ['←', '→'], description: 'Seek -0.5s / +0.5s' },
      { keys: ['Shift+←', 'Shift+→'], description: 'Seek -2.0s / +2.0s' },
      { keys: ['R'], description: 'Return to run start (t = 0)' },
      { keys: ['I', 'O'], description: 'Set A–B loop In / Out marker' },
    ],
  },
  {
    title: 'Camera & Modes',
    items: [
      { keys: ['C'], description: 'Cycle camera (POV+Ghost → Drone → Chase → Free-Cam)' },
      { keys: ['1–9'], description: 'Switch POV runner or Chase / Drone target slot' },
      { keys: ['W A S D'], description: 'Fly forward / strafe / back (Free-Cam)' },
      { keys: ['E / Space', 'Q / Ctrl'], description: 'Fly up / down (Free-Cam)' },
      { keys: ['Shift'], description: 'Boost Free-Cam speed (2.4×)' },
      { keys: ['Click / Drag / Scroll'], description: 'Lock look (Free-Cam), orbit Chase / nudge Drone, speed' },
    ],
  },
  {
    title: 'Overlays & Audio',
    items: [
      { keys: ['H'], description: 'Toggle Clean Cinema Mode (hide / show HUD)' },
      { keys: ['M'], description: 'Mute / unmute TF2 sound effects' },
      { keys: ['X'], description: 'Toggle X-Ray chams, trails & shot tracers' },
      { keys: ['N'], description: 'Toggle 3D runner nametags' },
    ],
  },
  {
    title: 'Sync Lab & Navigation',
    items: [
      { keys: ['S'], description: 'Sync all unlocked runners to current 3D position (outside Free-Cam)' },
      { keys: ['Y'], description: 'Toggle Sync Lab (per-runner offset sliders & 3D player click)' },
      { keys: ['[', ']'], description: 'Nudge selected Sync Lab runner -1 / +1 tick (Shift: ±10t)' },
      { keys: ['Shift+R'], description: 'Replay from pinned Strat Start (T₀)' },
      { keys: ['K'], description: 'Add Free-Cam spline keyframe at current tick' },
      { keys: ['B'], description: 'Open / close Jump & Camera Bookmarks' },
      { keys: ['/'], description: 'Search settings (↑ / ↓ to choose, Enter to open)' },
      { keys: ['?'], description: 'Open / close Keyboard Shortcuts' },
      { keys: ['Esc'], description: 'Close active panel / modal or exit Free-Cam lock' },
    ],
  },
];

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shortcut Groups */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {SHORTCUT_GROUPS.map((group) => (
              <div
                key={group.title}
                className="rounded-lg border border-zinc-800/90 bg-zinc-900/50 p-3.5"
              >
                <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  {group.title}
                </h3>
                <div className="space-y-2">
                  {group.items.map((item) => (
                    <div
                      key={item.description}
                      className="flex items-start justify-between gap-3 text-xs"
                    >
                      <span className="leading-snug text-zinc-300">{item.description}</span>
                      <span className="flex shrink-0 flex-wrap justify-end gap-1">
                        {item.keys.map((k) => (
                          <kbd
                            key={k}
                            className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 shadow-sm whitespace-nowrap"
                          >
                            {k}
                          </kbd>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-zinc-800 bg-zinc-900/40 px-5 py-2.5 text-[11px] text-zinc-400">
          <span>
            Press <kbd className="rounded border border-zinc-700 bg-zinc-950 px-1 font-mono text-amber-300">?</kbd> anytime to toggle this guide
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
