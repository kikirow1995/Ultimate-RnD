/**
 * "Show source n in the Sources section". The Sources list expands itself and scrolls the
 * row into view; the "Back to the text" pill remembers where the reader was.
 */
export interface SourceJump {
  n: number;
  /** Other sources of the same citation to highlight with it (5 and 6 for "4–6"). */
  also?: number[];
  /** Scroll position to return to. */
  fromY: number;
}

type Listener = (jump: SourceJump) => void;
const listeners = new Set<Listener>();

/** Jump to source `n`; `all` is every source of the citation it came from (highlighted together). */
export function requestSource(n: number, all: readonly number[] = [n]): void {
  const also = all.filter((m) => m !== n);
  const jump: SourceJump = also.length ? { n, also, fromY: window.scrollY } : { n, fromY: window.scrollY };
  listeners.forEach((l) => l(jump));
}

export function onSourceRequest(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
