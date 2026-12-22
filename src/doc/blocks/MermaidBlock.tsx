import { useId, useRef, useState } from 'react';
import { Maximize2, RotateCw, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { DiagramViewer } from './parts/DiagramViewer';
import { DIAGRAM_FRAME, diagramRoom } from './parts/estimate';
import { useAppearanceKey, useElementWidth } from './parts/hooks';
import type { DiagramError } from './parts/mermaidRender';
import { diagramName } from './parts/mermaidTheme';
import { useDiagram } from './parts/useDiagram';

/** Re-layout only when the column width changes by a noticeable amount. */
const WIDTH_STEP = 48;

export function MermaidBlock({ spec, raw, streaming, compact, sources, onCitationClick }: BlockProps<'mermaid'>) {
  const code = spec.trim();
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const appearance = useAppearanceKey();
  const idPrefix = `mmd-${useId()}`;
  const [open, setOpen] = useState(false);
  const fitWidth = width ? Math.max(WIDTH_STEP, Math.floor(width / WIDTH_STEP) * WIDTH_STEP) : undefined;
  const state = useDiagram(code, { enabled: fitWidth !== undefined, availableWidth: fitWidth, appearance, streaming, idPrefix });
  const name = diagramName(state.diagram?.diagramType);

  return (
    <BlockFrame lang="mermaid" raw={raw} sources={sources} onCitationClick={onCitationClick}>
      <div ref={ref} className="not-prose">
        {state.status === 'error' ? (
          <DiagramProblem code={code} error={state.error} onRetry={state.retry} />
        ) : state.diagram ? (
          <div>
            <div
              className="urnd-diagram flex cursor-zoom-in justify-center [&_svg]:h-auto [&_svg]:max-h-[75vh] [&_svg]:max-w-full"
              data-dark={state.diagram.look.startsWith('dark') || undefined}
              aria-busy={state.diagram.look !== appearance || undefined}
              // A click always opens the full-screen view; links in the diagram work there.
              onClickCapture={(e) => (e.target as Element).closest('a') && e.preventDefault()}
              onClick={() => setOpen(true)}
              dangerouslySetInnerHTML={{ __html: state.diagram.svg }}
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-[12px] text-fg-subtle">{name}</p>
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label={`Open ${name.toLowerCase()} full screen`}
                className="-mr-1.5 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <Maximize2 size={14} aria-hidden />
                Full screen
              </button>
            </div>
          </div>
        ) : (
          <div className="skeleton w-full rounded-xl" style={{ height: Math.round(diagramRoom(code, compact) - DIAGRAM_FRAME + 44) }} role="status" aria-busy="true" aria-label="Drawing diagram" />
        )}
      </div>
      <DiagramViewer
        open={open}
        onClose={() => setOpen(false)}
        code={code}
        appearance={appearance}
        idPrefix={idPrefix}
        diagramType={state.diagram?.diagramType}
      />
    </BlockFrame>
  );
}

function DiagramProblem({ code, error, onRetry }: { code: string; error: DiagramError; onRetry: () => void }) {
  const lines = code.split('\n');
  const loadFailure = error.message.startsWith('Couldn’t load');
  return (
    <div className="rounded-2xl border border-danger/25 bg-danger-soft/50 p-4">
      <p className="flex items-center gap-2 text-[14.5px] font-semibold text-fg">
        <TriangleAlert size={17} className="shrink-0 text-danger" aria-hidden />
        {loadFailure ? 'Diagram unavailable' : 'This diagram couldn’t be drawn'}
      </p>
      <p className="mt-1 text-[13.5px] leading-snug text-fg-muted">
        {error.line ? <span className="font-semibold text-fg">Line {error.line}: </span> : null}
        {error.message}
      </p>
      {loadFailure ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[12.5px] font-medium text-fg ring-1 ring-line hover:bg-surface-2"
        >
          <RotateCw size={14} aria-hidden />
          Try again
        </button>
      ) : (
        <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-line bg-surface py-2.5 font-mono text-[12.5px] leading-[1.6] text-fg-muted [font-variant-ligatures:none]">
          <code className="block min-w-max">
            {lines.map((line, i) => (
              <span key={i} className={cn('flex gap-3 px-3', i + 1 === error.line && 'bg-danger-soft text-fg')}>
                <span aria-hidden className="w-6 shrink-0 text-right text-fg-faint select-none">
                  {i + 1}
                </span>
                <span className="whitespace-pre">{line || ' '}</span>
              </span>
            ))}
          </code>
        </pre>
      )}
    </div>
  );
}
