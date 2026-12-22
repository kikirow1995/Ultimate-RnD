/** Loading, not-found and in-the-Trash states of the document page. */
import { useState } from 'react';
import { useLocation } from 'wouter';
import { ArchiveRestore, ChevronLeft, FileClock, FileQuestion, Library, Trash2 } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { DocCover } from '@/components/Brand';
import { paths } from '@/app/paths';
import { createDoc, restoreDocs } from '@/db/repo';
import { toast } from '@/stores/ui';
import type { Doc, ID } from '@/types';
import { useStoredDraft, type Draft } from './edit/useDraft';
import { timeAgoInline } from './lib/when';

export function DocSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading document" className="pb-24">
      <Skeleton className="h-[calc(var(--safe-top)+196px)] w-full rounded-none rounded-b-[28px] sm:mx-auto sm:mt-4 sm:h-[260px] sm:w-[calc(100%-48px)] sm:max-w-[1120px] sm:rounded-[28px]" />
      <div className="mx-auto mt-8 w-full max-w-[640px] px-5">
        <Skeleton className="h-4 w-40 rounded-md" />
        <Skeleton className="mt-4 h-10 w-11/12 rounded-xl" />
        <Skeleton className="mt-2 h-10 w-2/3 rounded-xl" />
        <Skeleton className="mt-5 h-4 w-3/4 rounded-md" />
        <Skeleton className="mt-10 h-36 w-full rounded-[22px]" />
        <div className="mt-10 space-y-3">
          {[100, 96, 92, 98, 70].map((w, i) => (
            <div key={i} className="skeleton h-3.5 rounded-md" style={{ width: `${w}%` }} aria-hidden />
          ))}
        </div>
      </div>
    </div>
  );
}

function BackBar() {
  const [, navigate] = useLocation();
  return (
    <div className="pt-safe">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center px-2 sm:px-4 lg:px-8">
        <Button variant="ghost" size="sm" icon={ChevronLeft} onClick={() => (history.length > 1 ? history.back() : navigate(paths.library()))}>
          Back
        </Button>
      </div>
    </div>
  );
}

/** Deleted for good while its editor was open somewhere: the text typed there is not lost. */
function DocMissingWithDraft({ draft, discard }: { draft: Draft; discard: () => void }) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const keep = async () => {
    setBusy(true);
    try {
      const doc = await createDoc({ kind: 'note', title: draft.title, content: draft.content });
      discard();
      navigate(paths.doc(doc.id), { replace: true });
      toast({ title: 'Saved as a new note', description: doc.title, tone: 'success' });
    } catch (err) {
      console.error('[doc] saving the draft failed', err);
      setBusy(false);
      toast({ title: 'Couldn’t save the note', description: 'Your text is still here. Please try again.', tone: 'danger' });
    }
  };
  return (
    <div className="min-h-dvh pb-safe">
      <BackBar />
      <EmptyState
        className="pt-[12vh]"
        icon={FileClock}
        title="This document was deleted"
        description={
          <>
            Your unsaved edits to <span className="font-medium text-fg">{draft.title.trim() || 'it'}</span> from {timeAgoInline(draft.at, { on: false })} are still on this device.
          </>
        }
        action={
          <>
            <Button variant="primary" loading={busy} onClick={() => void keep()}>
              Save them as a new note
            </Button>
            <Button
              variant="ghost"
              onClick={discard}
            >
              Discard them
            </Button>
          </>
        }
      />
    </div>
  );
}

export function DocMissing({ docId }: { docId: ID }) {
  const [, navigate] = useLocation();
  const [draft, discard] = useStoredDraft(docId);
  if (draft?.content.trim()) return <DocMissingWithDraft draft={draft} discard={discard} />;
  return (
    <div className="min-h-dvh pb-safe">
      <BackBar />
      <EmptyState
        className="pt-[12vh]"
        icon={FileQuestion}
        title="This document isn’t here"
        description="It may have been deleted for good, or the link is from another device. Your library is still safe."
        action={
          <Button variant="primary" icon={Library} onClick={() => navigate(paths.library())}>
            Go to the Library
          </Button>
        }
      />
    </div>
  );
}

export function DocTrashed({ doc }: { doc: Doc }) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const [draft] = useStoredDraft(doc.id);
  const restore = async () => {
    setBusy(true);
    try {
      await restoreDocs([doc.id]);
      toast({ title: 'Restored from the Trash', description: doc.title, tone: 'success' });
    } catch (err) {
      console.error('[doc] restore failed', err);
      toast({ title: 'Couldn’t restore the document', description: 'Please try again.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-dvh pb-safe">
      <BackBar />
      <EmptyState
        className="pt-[10vh]"
        art={
          <div className="relative mb-6">
            <DocCover hue={doc.hue} seed={doc.title} emoji={doc.emoji} variant="thumb" className="size-20 rounded-[22px] opacity-60 grayscale-[0.4]" />
            <span className="absolute -right-2 -bottom-2 grid size-9 place-items-center rounded-full border-4 border-bg bg-surface-3 text-fg-muted">
              <Trash2 size={16} aria-hidden />
            </span>
          </div>
        }
        title="This document is in the Trash"
        description={
          <>
            <span className="font-medium text-fg">{doc.title}</span>
            {doc.deletedAt ? <> was moved to the Trash {timeAgoInline(doc.deletedAt)}.</> : null} Restore it to read and edit it again.
            {draft && draft.content !== doc.content ? ' Your unsaved edits are kept and come back with it.' : ''}
          </>
        }
        action={
          <>
            <Button variant="primary" icon={ArchiveRestore} loading={busy} onClick={() => void restore()}>
              Restore
            </Button>
            <Button variant="secondary" icon={Trash2} onClick={() => navigate(paths.trash)}>
              Open the Trash
            </Button>
          </>
        }
      />
    </div>
  );
}
