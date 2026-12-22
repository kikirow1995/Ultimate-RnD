import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui';
import { STORAGE_COPY, storageProblem } from '@/db/errors';

interface Props {
  children: ReactNode;
  /** Changing this value clears the error (e.g. the current route). */
  resetKey?: string;
  /** Smaller inline presentation for widgets. */
  inline?: boolean;
}

interface State {
  error: Error | null;
}

/** Keeps one broken screen or widget from taking down the whole app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ui] render error', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // A stale chunk after an app update: reload once to fetch the new files.
    const chunkError = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
      error.message,
    );
    // Offline, the screen's code simply isn't on this device yet (not a new version).
    const offline = chunkError && typeof navigator !== 'undefined' && navigator.onLine === false;
    const storage = storageProblem(error);
    if (this.props.inline) {
      return (
        <div className="my-4 flex items-center gap-3 rounded-xl border border-line bg-danger-soft px-4 py-3 text-[13px] text-fg-muted">
          <TriangleAlert size={16} className="shrink-0 text-danger" aria-hidden />
          <span className="min-w-0 flex-1">This part couldn’t be displayed.</span>
          <button type="button" className="font-medium text-fg underline-offset-2 hover:underline" onClick={() => this.setState({ error: null })}>
            Retry
          </button>
        </div>
      );
    }
    return (
      <div className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center px-6 text-center">
        <div className="mb-5 grid size-14 place-items-center rounded-2xl bg-danger-soft text-danger">
          <TriangleAlert size={26} aria-hidden />
        </div>
        <h1 className="font-display text-2xl font-medium text-fg">
          {offline ? 'You’re offline' : chunkError ? 'An update is ready' : storage ? STORAGE_COPY[storage].title : 'Something went wrong'}
        </h1>
        <p className="mt-2 text-[15px] text-fg-muted">
          {offline
            ? 'This screen isn’t saved on this device yet. Reconnect to the internet, then reload.'
            : chunkError
              ? 'A newer version of the app was installed. Reload to continue.'
              : storage
                ? STORAGE_COPY[storage].message
                : 'This screen hit an unexpected error. Your library is safe.'}
        </p>
        {!chunkError && (
          <details className="mt-4 w-full text-left">
            <summary className="mx-auto w-fit cursor-pointer rounded-md px-2 py-1 text-[13px] text-fg-subtle hover:text-fg">Technical details</summary>
            <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-fg-subtle">
              {`${error.name}: ${error.message}`}
            </pre>
          </details>
        )}
        <div className="mt-6 flex gap-2">
          {!chunkError && (
            <Button variant="secondary" onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
          )}
          <Button icon={RotateCcw} onClick={() => location.reload()}>
            Reload
          </Button>
        </div>
      </div>
    );
  }
}
