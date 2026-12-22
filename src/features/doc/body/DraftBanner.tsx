import { FileClock } from 'lucide-react';
import { Button } from '@/components/ui';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useStoredDraft } from '../edit/useDraft';
import { timeAgoInline } from '../lib/when';

/** Unsaved text from a closed or crashed editor, offered on the page rather than only inside the editor. */
export function DraftBanner({ doc }: { doc: Doc }) {
  const ui = useDocUI();
  // The editor saves, discards or keeps the draft: look again once it has closed.
  const [draft, discard] = useStoredDraft(doc.id, ui.editor);
  if (ui.editor || !draft || (draft.title === doc.title && draft.content === doc.content)) return null;
  return (
    <div role="status" className="doc-print-hide urnd-measure mt-7 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[18px] border border-accent/25 bg-accent-soft/60 px-4 py-3">
      <FileClock size={18} className="shrink-0 text-accent-ink" aria-hidden />
      <p className="min-w-0 flex-1 basis-52 text-[14px] text-fg">You have unsaved edits from {timeAgoInline(draft.at, { on: false })}.</p>
      <Button
        size="sm"
        variant="ghost"
        onClick={discard}
      >
        Discard
      </Button>
      <Button size="sm" variant="secondary" onClick={() => ui.setEditor('draft')}>
        Continue editing
      </Button>
    </div>
  );
}
