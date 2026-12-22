import { ArrowUp, History, RefreshCw, Telescope } from 'lucide-react';
import { Button } from '@/components/ui';
import { ageWorthSaying } from '@/lib/updating';
import { formatDate } from '@/lib/utils';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useVersionCount } from '../chrome/useDocMenu';
import { useUpdating } from '../hooks/useUpdating';
import { scrollBehavior } from '../lib/dom';
import { timeAgoInline } from '../lib/when';

/** The end of the document: an invitation to go deeper, dates, versions and back to top. */
export function DocFooter({ doc }: { doc: Doc }) {
  const ui = useDocUI();
  const versions = useVersionCount(doc.id) ?? 0;
  const canDeepen = doc.status === 'ready' && !!doc.content.trim();
  const edited = doc.updatedAt - doc.createdAt > 60_000;
  const updating = useUpdating(doc.id);
  const age = updating ? null : ageWorthSaying(doc);

  return (
    <footer className="doc-print-hide urnd-measure mt-16">
      {canDeepen && (
        <div className="relative overflow-hidden rounded-[22px] border border-line bg-surface p-5 shadow-card sm:flex sm:items-center sm:gap-5 sm:p-6">
          <div className="pointer-events-none absolute inset-0 bg-accent-gradient opacity-[0.07]" aria-hidden />
          <span className="relative mb-3 grid size-11 shrink-0 place-items-center rounded-[14px] bg-accent-gradient text-on-accent shadow-[0_8px_22px_-10px_var(--accent)] sm:mb-0">
            <Telescope size={21} aria-hidden />
          </span>
          <div className="relative min-w-0 flex-1">
            <p className="text-[16px] font-semibold tracking-[-0.01em] text-fg">Want to go further?</p>
            <p className="mt-0.5 text-[14px] leading-snug text-fg-muted">
              Send a research team after a follow-up question. New sections are added to this document.
              {age && ` This research is ${age} old, so you could also have it checked and brought up to date.`}
            </p>
            {age && (
              <Button size="sm" variant="secondary" icon={RefreshCw} className="mt-3" onClick={() => ui.openSheet('update')}>
                Bring up to date
              </Button>
            )}
          </div>
          <Button variant="primary" icon={Telescope} className="relative mt-4 w-full sm:mt-0 sm:w-auto" onClick={() => ui.openSheet('deeper')}>
            Go deeper
          </Button>
        </div>
      )}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-5 text-[13px] text-fg-subtle">
        <p>
          Created {formatDate(doc.createdAt)}
          {edited && <> · Edited {timeAgoInline(doc.updatedAt)}</>}
        </p>
        <div className="-mr-2 flex items-center gap-1">
          {versions > 0 && (
            <Button size="xs" variant="ghost" icon={History} onClick={() => ui.openSheet('versions')}>
              {versions} version{versions === 1 ? '' : 's'}
            </Button>
          )}
          <Button size="xs" variant="ghost" icon={ArrowUp} onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })}>
            Back to top
          </Button>
        </div>
      </div>
    </footer>
  );
}
