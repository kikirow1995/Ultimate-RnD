import { Suspense } from 'react';
import { Sheet } from '@/components/ui';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useMountedOnce } from '../hooks/useMountedOnce';
import { NotesPanel } from '../notes/NotesPanel';
import { AskPanel, PanelFallback } from './SidePanel';

/** Phones and tablets: Ask and Notes as tall sheets. The inner panels scroll; the header drags. */
export function PanelSheets({ doc, onCitation }: { doc: Doc; onCitation: (n: number) => void }) {
  const ui = useDocUI();
  const askMounted = useMountedOnce(ui.panel === 'ask');
  const frame = 'h-[94dvh] sm:h-[min(760px,86dvh)]';

  return (
    <>
      {askMounted && (
        <Sheet
          open={ui.panel === 'ask'}
          onClose={ui.closePanel}
          title="Ask about this document"
          size="md"
          tall
          className={frame}
          bodyClassName="flex flex-col px-0! pb-0!"
        >
          <Suspense fallback={<PanelFallback />}>
            <AskPanel doc={doc} onCitation={onCitation} />
          </Suspense>
        </Sheet>
      )}
      <Sheet open={ui.panel === 'notes'} onClose={ui.closePanel} title="Your notes" size="md" tall className={frame} bodyClassName="flex flex-col px-0! pb-[max(12px,var(--safe-bottom))]!">
        <NotesPanel doc={doc} onCitation={onCitation} />
      </Sheet>
    </>
  );
}
