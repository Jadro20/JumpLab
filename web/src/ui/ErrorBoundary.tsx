import React from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Copy, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
  showStack: boolean;
  copied: boolean;
}

/**
 * Top-level dark-theme React Error Boundary catching unexpected render crashes
 * and presenting a recovery UI with an expandable stack trace and Reload button.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      error: null,
      componentStack: null,
      showStack: false,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[SyncView ErrorBoundary]', error, errorInfo);
    this.setState({
      componentStack: errorInfo.componentStack ?? null,
    });
  }

  private handleCopy = () => {
    const { error, componentStack } = this.state;
    const text = [
      `TF2 Jump SyncView Error: ${error?.message ?? 'Unknown error'}`,
      error?.stack ? `\nStack:\n${error.stack}` : '',
      componentStack ? `\nComponent Stack:${componentStack}` : '',
    ].join('');
    navigator.clipboard?.writeText(text).catch(() => {});
    this.setState({ copied: true });
    window.setTimeout(() => this.setState({ copied: false }), 2000);
  };

  render(): React.ReactNode {
    const { error, componentStack, showStack, copied } = this.state;
    if (!error) return this.props.children;

    const stackText = [error.stack, componentStack ? `Component Stack:${componentStack}` : '']
      .filter(Boolean)
      .join('\n\n');

    return (
      <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
        <div className="w-full max-w-xl overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/90 shadow-2xl">
          <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/70 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-amber-500 text-[11px] font-black text-zinc-950">
                SV
              </span>
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                TF2 Jump SyncView — Unexpected Error
              </h1>
            </div>
            <AlertTriangle className="h-4 w-4 text-rose-400" />
          </div>

          <div className="space-y-4 p-5 text-xs">
            <p className="leading-relaxed text-zinc-300">
              The viewer encountered an unexpected rendering error. Reloading restores your saved
              settings and bookmarks.
            </p>

            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 font-mono text-[11px] text-rose-200 break-words">
              {error.message || 'Unknown error'}
            </div>

            {stackText && (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70">
                <button
                  type="button"
                  onClick={() => this.setState((prev) => ({ showStack: !prev.showStack }))}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-medium text-zinc-300 hover:bg-zinc-900"
                >
                  <span className="flex items-center gap-1.5">
                    {showStack ? (
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                    Stack trace
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {showStack ? 'Hide' : 'Expand'}
                  </span>
                </button>
                {showStack && (
                  <pre className="max-h-56 overflow-auto border-t border-zinc-800 p-3 font-mono text-[10px] leading-relaxed text-zinc-400 select-text whitespace-pre-wrap break-words">
                    {stackText}
                  </pre>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleCopy}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Details
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reload Viewer
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
