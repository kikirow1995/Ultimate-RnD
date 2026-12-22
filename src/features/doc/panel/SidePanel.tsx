import { lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MessageCircle, NotebookPen, X } from 'lucide-react';
import { IconButton, Segmented, Spinner } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { Doc } from '@/types';
import { useDocUI, type PanelTab } from '../DocUIContext';
import { prefersReducedMotion } from '../lib/dom';
import { NotesPanel } from '../notes/NotesPanel';

export const AskPanel = lazy(() => import('../chat/AskPanel').then((m) => ({ default: m.AskPanel })));

export function PanelFallback() {
  return (
    <div className="grid h-full place-items-center text-fg-subtle" role="status" aria-label="Loading">
      <Spinner size={22} />
    </div>
  );
}

/**
 * Desktop: Ask and Notes in a drawer on the right. On wide screens the page moves over to
 * make room (see DocScreen); on narrower ones it floats above the page.
 */
export function SidePanel({ doc, onCitation }: { doc: Doc; onCitation: (n: number) => void }) {
  const ui = useDocUI();
  const pushes = useMediaQuery('(min-width: 1280px)');
  const reduce = prefersReducedMotion();

  return (
    <AnimatePresence>
      {ui.panel && (
        <motion.aside
          key="doc-panel"
          data-side-panel
          aria-label={ui.panel === 'ask' ? 'Ask about this document' : 'Your notes'}
          initial={reduce ? { opacity: 0 } : { x: '100%' }}
          animate={reduce ? { opacity: 1 } : { x: 0 }}
          exit={reduce ? { opacity: 0 } : { x: '100%' }}
          transition={{ type: 'spring', damping: 38, stiffness: 380 }}
          className={cn(
            'doc-chrome fixed top-0 right-0 bottom-0 z-50 flex w-[420px] max-w-full flex-col border-l border-line bg-surface pt-safe',
            !pushes && 'shadow-pop',
          )}
        >
          <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 px-4 sm:px-5">
            <Segmented<PanelTab>
              size="sm"
              ariaLabel="Panel"
              value={ui.panel}
              onChange={(tab) => ui.openPanel(tab)}
              options={[
                { value: 'ask', label: 'Ask', icon: MessageCircle },
                { value: 'notes', label: 'Notes', icon: NotebookPen },
              ]}
            />
            <IconButton icon={X} label="Close panel (Esc)" size="sm" onClick={ui.closePanel} className="rounded-full" />
          </div>
          <div className="min-h-0 flex-1">
            {ui.panel === 'ask' ? (
              <Suspense fallback={<PanelFallback />}>
                <AskPanel doc={doc} onCitation={onCitation} autoFocus />
              </Suspense>
            ) : (
              <NotesPanel doc={doc} onCitation={onCitation} autoFocus />
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
