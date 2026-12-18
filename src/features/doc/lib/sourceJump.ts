/**
 * "Show source n in the Sources section". The Sources list expands itself and scrolls the
 * row into view; the "Back to the text" pill remembers where the reader was.
 */
export interface SourceJump {
  n: number;
  /** Scroll position to return to. */
  fromY: number;
}

type Listener = (jump: SourceJump) => void;
const listeners = new Set<Listener>();

export function requestSource(n: number): void {
  const jump = { n, fromY: window.scrollY };
  listeners.forEach((l) => l(jump));
}

export function onSourceRequest(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
