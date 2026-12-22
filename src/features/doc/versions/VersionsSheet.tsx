import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { LucideIcon } from 'lucide-react';
import { ChevronLeft, CircleDot, History, MessageCircle, PenLine, RefreshCw, RotateCcw, Sparkles, Telescope } from 'lucide-react';
import { Badge, Button, EmptyState, Sheet, Skeleton } from '@/components/ui';
import { DocRenderer } from '@/doc/DocRenderer';
import { db } from '@/db/db';
import { restoreVersion } from '@/db/repo';
import { countWords, formatDate, timeAgo } from '@/lib/utils';
import { confirmDialog, toast } from '@/stores/ui';
import type { Doc, DocVersion } from '@/types';
import { timeAgoInline } from '../lib/when';

function reasonIcon(reason: string): LucideIcon {
  if (/up to date/i.test(reason)) return RefreshCw;
  if (/ai edit/i.test(reason)) return Sparkles;
  if (/answer/i.test(reason)) return MessageCircle;
  if (/manual|edit/i.test(reason)) return PenLine;
  if (/follow|deeper|research/i.test(reason)) return Telescope;
  if (/restor/i.test(reason)) return RotateCcw;
  return History;
}

function VersionRow({ version, current, onOpen }: { version: DocVersion; current: Doc; onOpen: () => void }) {
  const Icon = reasonIcon(version.reason);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3.5 rounded-[16px] px-3 py-3 text-left transition-colors hover:bg-surface-2"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] border border-line bg-surface-2 text-fg-muted">
          <Icon size={18} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-medium text-fg">{version.reason || 'Saved version'}</span>
          <span className="mt-0.5 block text-[12.5px] text-fg-subtle" title={formatDate(version.createdAt, true)}>
            {timeAgo(version.createdAt)} · {countWords(version.content).toLocaleString('en-GB')} words
            {version.content === current.content && ' · same as now'}
          </span>
        </span>
        <ChevronLeft size={16} className="shrink-0 rotate-180 text-fg-faint" aria-hidden />
      </button>
    </li>
  );
}

/** Earlier versions of the document (kept before AI edits, manual edits, follow-up research and updates). */
export function VersionsSheet({ doc, open, onClose }: { doc: Doc; open: boolean; onClose: () => void }) {
  const versions = useLiveQuery(() => db.versions.where('docId').equals(doc.id).reverse().sortBy('createdAt'), [doc.id]);
  const [preview, setPreview] = useState<DocVersion | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    onClose();
    setPreview(null);
  };

  const restore = async (v: DocVersion) => {
    const ok = await confirmDialog({
      title: 'Restore this version?',
      message: 'The current text is saved as a version first, so you can come back to it.',
      confirmLabel: 'Restore',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await restoreVersion(v.id);
      close();
      toast({ title: 'Version restored', description: `From ${timeAgoInline(v.createdAt, { on: false })}`, tone: 'success' });
    } catch {
      toast({ title: 'Couldn’t restore this version', description: 'Please try again.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title={preview ? preview.reason || 'Saved version' : 'Versions'}
      description={preview ? `Saved ${formatDate(preview.createdAt, true)}` : 'Kept automatically before edits and follow-up research.'}
      size={preview ? 'lg' : 'md'}
      tall={!!preview}
      footer={
        preview ? (
          <>
            <Button variant="ghost" icon={ChevronLeft} onClick={() => setPreview(null)}>
              All versions
            </Button>
            <Button variant="primary" icon={RotateCcw} loading={busy} onClick={() => void restore(preview)}>
              Restore this version
            </Button>
          </>
        ) : undefined
      }
    >
      {preview ? (
        <div className="pb-2">
          {preview.title !== doc.title && (
            <p className="mb-3 text-[13px] text-fg-subtle">
              Title then: <span className="font-medium text-fg">{preview.title}</span>
            </p>
          )}
          <div className="rounded-[16px] border border-line bg-bg-elev p-4">
            {preview.content.trim() ? (
              <DocRenderer content={preview.content} sources={preview.sources} compact idPrefix="v-" />
            ) : (
              <p className="text-[14px] text-fg-subtle">This version was empty.</p>
            )}
          </div>
        </div>
      ) : versions === undefined ? (
        <div className="flex flex-col gap-2 pb-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 rounded-[16px]" />
          ))}
        </div>
      ) : (
        <div className="pb-2">
          <div className="mb-1 flex items-center gap-3.5 rounded-[16px] border border-accent/25 bg-accent-soft/40 px-3 py-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent-ink">
              <CircleDot size={18} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-medium text-fg">Current version</span>
              <span className="mt-0.5 block text-[12.5px] text-fg-subtle">Edited {timeAgoInline(doc.updatedAt)}</span>
            </span>
            <Badge tone="accent">Now</Badge>
          </div>
          {versions.length ? (
            <ul className="flex flex-col">
              {versions.map((v) => (
                <VersionRow key={v.id} version={v} current={doc} onOpen={() => setPreview(v)} />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={History}
              title="No earlier versions yet"
              description="A copy is kept automatically before AI edits, manual edits and follow-up research."
              className="py-10"
            />
          )}
        </div>
      )}
    </Sheet>
  );
}
