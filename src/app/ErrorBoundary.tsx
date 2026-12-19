import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui';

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
    if (this.props.inline) {
      return (
        <div className="my-4 flex items-center gap-3 rounded-xl border border-line bg-danger-soft px-4 py-3 text-[13px] text-fg-muted">
          <TriangleAlert size={16} className="shrink-0 text-danger" />
          <span className="min-w-0 flex-1">This part could not be displayed.</span>
          <button type="button" className="font-medium text-fg underline-offset-2 hover:underline" onClick={() => this.setState({ error: null })}>
            Retry
          </button>
        </div>
      );
    }
    return (
      <div className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center px-6 text-center">
        <div className="mb-5 grid size-14 place-items-center rounded-2xl bg-danger-soft text-danger">
          <TriangleAlert size={26} />
        </div>
        <h1 className="font-display text-2xl font-medium text-fg">
          {offline ? 'You’re offline' : chunkError ? 'An update is ready' : 'Something went wrong'}
        </h1>
        <p className="mt-2 text-[15px] text-fg-muted">
          {offline
            ? 'This screen isn’t saved on this device yet. Reconnect to the internet, then reload.'
            : chunkError
              ? 'A newer version of the app was installed. Reload to continue.'
              : 'This screen hit an unexpected error. Your library is safe.'}
        </p>
        {!chunkError && (
          <pre className="mt-4 max-h-32 w-full overflow-auto rounded-lg bg-surface-2 p-3 text-left font-mono text-[11px] text-fg-subtle">
            {error.message}
          </pre>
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
