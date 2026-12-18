import { useEffect } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
  FolderArchive,
  Sparkles,
  X,
} from 'lucide-react';
import type { UpdateInfo } from './api';

const DISMISSED_UPDATE_KEY = 'jumplab.dismissedUpdate.v1';

export function getDismissedUpdateVersion(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_UPDATE_KEY);
  } catch {
    return null;
  }
}

export function setDismissedUpdateVersion(version: string | null): void {
  try {
    if (!version) {
      window.localStorage.removeItem(DISMISSED_UPDATE_KEY);
    } else {
      window.localStorage.setItem(DISMISSED_UPDATE_KEY, version);
    }
  } catch {
    // Ignore storage failures (private browsing / sandbox)
  }
}

function formatAssetSize(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatReleaseDate(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Highlighted update banner shown prominently at the top of the Main Menu (Start Screen).
 */
export function UpdateMenuBanner({
  info,
  onDetails,
  onDismiss,
}: {
  info: UpdateInfo;
  onDetails: () => void;
  onDismiss: () => void;
}) {
  if (!info.updateAvailable || !info.latestVersion) return null;
  const primaryHref = info.downloadUrl ?? info.releaseUrl;
  const sizeLabel = formatAssetSize(info.assetSizeBytes);
  const teaser = info.highlights[0] ?? 'New features, improvements, and bug fixes are ready to download.';

  return (
    <section
      className="update-menu-banner"
      role="status"
      aria-label={`JumpLab v${info.latestVersion} update available`}
    >
      <div className="update-banner-left">
        <div className="update-banner-eyebrow">
          <span className="update-beacon" aria-hidden="true" />
          <Sparkles size={13} />
          <strong>New version available</strong>
          <span className="update-version-pill">
            v{info.currentVersion} <ArrowRight size={11} /> <b>v{info.latestVersion}</b>
          </span>
        </div>
        <p className="update-banner-copy">{teaser}</p>
      </div>
      <div className="update-banner-actions">
        <a
          href={primaryHref}
          target="_blank"
          rel="noopener noreferrer"
          className="update-download-btn"
        >
          <Download size={14} />
          <span>Download ZIP{sizeLabel ? ` · ${sizeLabel}` : ''}</span>
        </a>
        <button type="button" className="update-notes-btn" onClick={onDetails}>
          What’s new
        </button>
        <button
          type="button"
          className="update-dismiss-btn"
          aria-label={`Dismiss v${info.latestVersion} update notice`}
          title="Dismiss until next version"
          onClick={onDismiss}
        >
          <X size={14} />
        </button>
      </div>
    </section>
  );
}

/**
 * Sleek floating corner popup shown once per session when an update is detected during active replay viewing.
 */
export function UpdateToastPopup({
  info,
  onDetails,
  onSnooze,
  onDismiss,
}: {
  info: UpdateInfo;
  onDetails: () => void;
  onSnooze: () => void;
  onDismiss: () => void;
}) {
  if (!info.updateAvailable || !info.latestVersion) return null;
  const primaryHref = info.downloadUrl ?? info.releaseUrl;
  const sizeLabel = formatAssetSize(info.assetSizeBytes);

  return (
    <aside
      className="update-popup-card"
      role="status"
      aria-label={`JumpLab v${info.latestVersion} available`}
      data-hud-panel="update-popup"
    >
      <div className="update-popup-head">
        <div className="update-banner-eyebrow">
          <span className="update-beacon" aria-hidden="true" />
          <Sparkles size={13} />
          <strong>JumpLab v{info.latestVersion} is out!</strong>
        </div>
        <button
          type="button"
          className="update-dismiss-btn"
          aria-label="Close update popup"
          title="Hide for now"
          onClick={onSnooze}
        >
          <X size={13} />
        </button>
      </div>

      {info.highlights.length > 0 ? (
        <ul className="update-popup-list">
          {info.highlights.slice(0, 2).map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="update-popup-copy">
          You’re running <code>v{info.currentVersion}</code>. A newer portable Windows build is ready.
        </p>
      )}

      <div className="update-popup-actions">
        <a
          href={primaryHref}
          target="_blank"
          rel="noopener noreferrer"
          className="update-download-btn"
        >
          <Download size={13} />
          <span>Download{sizeLabel ? ` (${sizeLabel})` : ''}</span>
        </a>
        <button type="button" className="update-notes-btn" onClick={onDetails}>
          What’s new
        </button>
        <button type="button" className="update-skip-btn" onClick={onDismiss}>
          Skip v{info.latestVersion}
        </button>
      </div>
    </aside>
  );
}

/**
 * Centered Release Notes & Download modal opened from the main menu banner, toolbar badge, popup, or Settings.
 */
export function UpdateDetailsModal({
  open,
  info,
  onClose,
  onDismiss,
}: {
  open: boolean;
  info: UpdateInfo | null;
  onClose: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !info || !info.latestVersion) return null;
  const primaryHref = info.downloadUrl ?? info.releaseUrl;
  const sizeLabel = formatAssetSize(info.assetSizeBytes);
  const dateLabel = formatReleaseDate(info.publishedAt);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`JumpLab v${info.latestVersion} release details`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-amber-500/40 bg-zinc-950/98 shadow-2xl">
        {/* Highlighted header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800/90 bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent px-5 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                <Sparkles className="h-3 w-3 text-amber-300" />
                Update Available
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-xs text-zinc-300">
                v{info.currentVersion}
                <ArrowRight className="h-3 w-3 text-amber-400" />
                <strong className="text-amber-300">v{info.latestVersion}</strong>
              </span>
              {dateLabel && <span className="text-[11px] text-zinc-400">· {dateLabel}</span>}
            </div>
            <h2 className="text-base font-bold text-zinc-50">
              {info.releaseName || `JumpLab v${info.latestVersion}`}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close update modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4 text-xs text-zinc-300">
          {info.highlights.length > 0 ? (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                What’s new
              </div>
              <ul className="space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3.5 text-[12px] leading-relaxed text-zinc-200">
                {info.highlights.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-zinc-300">
              A newer release of JumpLab is published on GitHub. View the full release notes or download the updated Windows package below.
            </p>
          )}

          {/* Portable update reassurance */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-950/20 px-3.5 py-2.5 text-[11px] text-emerald-100/90">
            <FolderArchive className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <strong className="text-emerald-200">How to update:</strong> Extract the ZIP to any folder and run{' '}
              <code className="rounded bg-black/40 px-1 py-0.5 text-emerald-200">jumplab.exe</code>. Your cached runs, compiled maps, bookmarks, and settings are kept automatically.
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/90 bg-zinc-900/50 px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onDismiss();
              onClose();
            }}
            className="rounded-lg px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            Dismiss v{info.latestVersion}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={info.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              GitHub Release
            </a>
            <a
              href={primaryHref}
              target="_blank"
              rel="noopener noreferrer"
              title={info.assetName ?? `JumpLab v${info.latestVersion}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                Download ZIP{sizeLabel ? ` (${sizeLabel})` : ''}
              </span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
