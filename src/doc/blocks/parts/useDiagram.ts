/**
 * Render Mermaid text to SVG with the current theme, again whenever the text, the theme or
 * the available width changes. While a document is still streaming in, half-written diagrams
 * keep the last good drawing on screen instead of flashing errors.
 */
import { useEffect, useState } from 'react';
import { describeDiagramError, renderDiagram, renderFitted, type DiagramError, type RenderedDiagram } from './mermaidRender';
import { readDiagramTokens } from './mermaidTheme';

/** A drawing and the look (theme and accent) it was drawn in. */
type Drawn = RenderedDiagram & { look: string };

export type DiagramState =
  | { status: 'loading'; diagram?: undefined; error?: undefined }
  | { status: 'ready'; diagram: Drawn; error?: undefined }
  | { status: 'error'; error: DiagramError; diagram?: Drawn };

let counter = 0;

/** Mermaid needs a document-unique id for every render (its markers and styles use it). */
const nextId = (prefix: string) => `${prefix.replace(/[^A-Za-z0-9_-]/g, '') || 'mmd'}-${++counter}`;

const isLoadFailure = (e: unknown) =>
  e instanceof Error && !('code' in e) && /dynamically imported module|importing a module script|failed to fetch|loading chunk/i.test(e.message);

export function useDiagram(
  code: string,
  {
    enabled = true,
    availableWidth,
    appearance,
    streaming = false,
    idPrefix,
  }: { enabled?: boolean; availableWidth?: number; appearance: string; streaming?: boolean; idPrefix: string },
): DiagramState & { retry: () => void } {
  const [state, setState] = useState<DiagramState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const run = async () => {
      try {
        const id = nextId(idPrefix);
        const tokens = readDiagramTokens();
        const diagram = availableWidth ? await renderFitted(code, { id, tokens, width: availableWidth }) : await renderDiagram(code, { id, tokens });
        if (!cancelled) setState({ status: 'ready', diagram: { ...diagram, look: appearance } });
      } catch (e) {
        if (cancelled) return;
        const error: DiagramError = isLoadFailure(e)
          ? { message: 'Couldn’t load the diagram engine. Check your connection and try again.', detail: String(e) }
          : describeDiagramError(e);
        // Mid-stream the text is often incomplete: keep what is on screen and wait for more.
        setState((prev) => (streaming ? prev : { status: 'error', error, diagram: prev.diagram }));
      }
    };
    const t = setTimeout(run, streaming ? 450 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [code, enabled, availableWidth, appearance, streaming, idPrefix, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
