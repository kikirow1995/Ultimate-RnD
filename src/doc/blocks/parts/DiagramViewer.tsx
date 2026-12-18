/**
 * Full-screen diagram viewer: the diagram at its natural layout (not squeezed to the column
 * width) with zoom buttons, pinch, scroll-to-zoom and drag to pan. On narrow screens it uses
 * the phone layout instead (left-to-right drawings turned top-to-bottom), which fills a tall
 * screen far better.
 */
import { useRef, useState } from 'react';
import { Scan, X, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton, Sheet, Spinner } from '@/components/ui';
import { useElementWidth } from './hooks';
import { useDiagram } from './useDiagram';
import { diagramName } from './mermaidTheme';
import { ZoomPan, type ZoomPanHandle } from './ZoomPan';

interface Props {
  open: boolean;
  onClose: () => void;
  code: string;
  appearance: string;
  idPrefix: string;
  /** Diagram type from the inline render, for the title while the full one loads. */
  diagramType?: string;
}

export function DiagramViewer({ open, onClose, code, appearance, idPrefix, diagramType }: Props) {
  return (
    <Sheet open={open} onClose={onClose} size="full" bare tall className="h-[94dvh] sm:h-[86dvh]" bodyClassName="flex flex-col overflow-hidden! p-0!">
      {open && <ViewerBody onClose={onClose} code={code} appearance={appearance} idPrefix={idPrefix} diagramType={diagramType} />}
    </Sheet>
  );
}

/** Stages narrower than this get the phone layout. */
const NARROW_STAGE = 640;

function ViewerBody({ onClose, code, appearance, idPrefix, diagramType }: Omit<Props, 'open'>) {
  const zoom = useRef<ZoomPanHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(100);
  const stageWidth = useElementWidth(stage);
  const narrow = stageWidth !== undefined && stageWidth < NARROW_STAGE;
  const state = useDiagram(code, {
    enabled: stageWidth !== undefined,
    availableWidth: narrow ? Math.max(240, Math.floor(stageWidth / 24) * 24) : undefined,
    appearance,
    idPrefix: `${idPrefix}-full`,
  });
  const name = diagramName(state.diagram?.diagramType ?? diagramType);
  const ready = state.status === 'ready';

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-line py-2 pr-2 pl-4 sm:pl-5">
        <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{name}</p>
        <div className="flex items-center rounded-full border border-line bg-surface-2 p-0.5" role="group" aria-label="Zoom">
          <IconButton icon={ZoomOut} label="Zoom out" size="xs" className="rounded-full" disabled={!ready} onClick={() => zoom.current?.zoomOut()} />
          <span className="min-w-[3.25rem] text-center text-[12.5px] font-medium text-fg-muted tabular" aria-live="polite">
            {ready ? `${percent}%` : '–'}
          </span>
          <IconButton icon={ZoomIn} label="Zoom in" size="xs" className="rounded-full" disabled={!ready} onClick={() => zoom.current?.zoomIn()} />
        </div>
        <IconButton icon={Scan} label="Fit to screen" size="sm" disabled={!ready} onClick={() => zoom.current?.fit()} />
        <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
      </div>
      <div ref={stage} className="relative min-h-0 flex-1 bg-[radial-gradient(var(--line-strong)_1px,transparent_1px)] [background-size:18px_18px]">
        {state.status === 'ready' ? (
          <ZoomPan
            ref={zoom}
            svg={state.diagram.svg}
            width={state.diagram.width}
            height={state.diagram.height}
            label={`${name}. Drag to move, pinch or scroll to zoom.`}
            onScale={setPercent}
            className="absolute inset-0"
          />
        ) : state.status === 'error' ? (
          <p className="absolute inset-0 grid place-items-center px-6 text-center text-[14px] text-fg-muted">{state.error.message}</p>
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <Spinner size={22} />
          </div>
        )}
      </div>
      <p className="shrink-0 border-t border-line px-4 py-2 pb-[max(0.5rem,var(--safe-bottom))] text-center text-[11.5px] text-fg-faint sm:pb-2">
        Drag to move · pinch or scroll to zoom · double-tap to zoom in
      </p>
    </>
  );
}
