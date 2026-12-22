/** Trash: deleted items grouped by the action that deleted them, restorable as one. */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ArchiveRestore, FileText, RotateCcw, Trash2, X } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { FolderGlyph } from '@/components/Brand';
import { Button, Page, PageHeader, Skeleton } from '@/components/ui';
import { deleteDocsForever, deleteFolderForever, emptyTrash, restoreBatch, restoreDocs, restoreFolders } from '@/db/repo';
import { useTrash } from '@/db/hooks';
import { clearDraft } from '@/features/doc/edit/useDraft';
import { confirmDialog, toast } from '@/stores/ui';
import { cn, formatDate, timeAgo, truncate } from '@/lib/utils';
import { ROOT_ID, type DocSummary, type Folder, type ID } from '@/types';
import { useFolderIndex } from './hooks/useLibraryData';
import { describeItems } from './logic/selection';
import { groupTrash, type TrashGroup } from './logic/trash';
import { pathLabel } from './logic/tree';
import { fail } from './ops';

const SHOWN = 6;

/** "“Acme Corp” and 12 documents inside", "3 documents", "“Report”" */
function groupLabel(g: TrashGroup): string {
  const top = g.folders.length + g.docs.length;
  if (top === 1 && g.folders.length === 1) {
    const inside = g.docCount;
    return `“${truncate(g.folders[0].name, 40)}”${inside ? ` and ${inside} ${inside === 1 ? 'document' : 'documents'} inside` : ''}`;
  }
  if (top === 1) return `“${truncate(g.docs[0].title, 48)}”`;
  return describeItems(g.docs.length, g.folders.length);
}

async function restoreGroup(g: TrashGroup) {
  try {
    if (g.batch) await restoreBatch(g.batch);
    else {
      // Folders first, so documents inside them find their folder again.
      await restoreFolders(g.folders.map((f) => f.id));
      await restoreDocs(g.docs.map((d) => d.id));
    }
    const single = g.folders.length + g.docs.length === 1;
    const open = single ? (g.folders[0] ? paths.library(g.folders[0].id) : paths.doc(g.docs[0].id)) : undefined;
    toast({ title: `Restored ${groupLabel(g)}`, tone: 'success', action: open ? { label: 'Open', onClick: () => go(open) } : undefined });
  } catch (err) {
    fail('Couldn’t restore', err);
  }
}

async function deleteDocs(ids: ID[]) {
  try {
    (await deleteDocsForever(ids)).forEach(clearDraft);
    toast({ title: 'Deleted forever' });
  } catch (err) {
    fail('Couldn’t delete', err);
  }
}

async function deleteGroup(g: TrashGroup) {
  const ok = await confirmDialog({
    title: 'Delete forever?',
    message: `${groupLabel(g)} will be gone for good. This can’t be undone.`,
    confirmLabel: 'Delete forever',
    danger: true,
  });
  if (!ok) return;
  try {
    for (const f of g.folders) (await deleteFolderForever(f.id)).forEach(clearDraft);
    if (g.docs.length) (await deleteDocsForever(g.docs.map((d) => d.id))).forEach(clearDraft);
    toast({ title: 'Deleted forever' });
  } catch (err) {
    fail('Couldn’t delete', err);
  }
}

export function TrashPage() {
  const trash = useTrash();
  const index = useFolderIndex();
  const groups = useMemo(() => (trash ? groupTrash(trash.folders, trash.docs) : []), [trash]);
  const total = trash ? trash.docs.length + trash.folders.length : 0;
  const [emptying, setEmptying] = useState(false);

  const empty = async () => {
    if (!trash) return;
    const ok = await confirmDialog({
      title: 'Empty the Bin?',
      message: `${describeItems(trash.docs.length, trash.folders.length)} will be deleted for good. This can’t be undone.`,
      confirmLabel: 'Empty Bin',
      danger: true,
    });
    if (!ok) return;
    setEmptying(true);
    try {
      (await emptyTrash()).forEach(clearDraft);
      toast({ title: 'Bin emptied' });
    } catch (err) {
      fail('Couldn’t empty the Bin', err);
    } finally {
      setEmptying(false);
    }
  };

  // Where a document came from, when that folder still exists.
  const origin = (folderId: ID) => (index && index.byId.has(folderId) ? pathLabel(folderId, index.byId) : undefined);

  return (
    <Page width="reading">
      <PageHeader
        title="Bin"
        subtitle={
          !trash ? undefined : total ? `${describeItems(trash.docs.length, trash.folders.length)}. Restore anything you still need.` : undefined
        }
        actions={
          total > 0 && (
            <Button variant="danger" size="sm" icon={Trash2} onClick={() => void empty()} loading={emptying}>
              Empty Bin
            </Button>
          )
        }
      />
      <div className="mt-6 sm:mt-8">
        {!trash ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[132px] rounded-[22px]" />
            ))}
          </div>
        ) : !groups.length ? (
          <EmptyTrash />
        ) : (
          <div className="flex flex-col gap-3">
            {groups.map((g, i) => (
              <GroupCard key={g.key} group={g} origin={origin} delay={Math.min(i, 8) * 30} />
            ))}
          </div>
        )}
      </div>
    </Page>
  );
}

function GroupCard({ group: g, origin, delay }: { group: TrashGroup; origin: (folderId: ID) => string | undefined; delay: number }) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const items: ({ kind: 'folder'; folder: Folder } | { kind: 'doc'; doc: DocSummary })[] = [
    ...g.folders.map((folder) => ({ kind: 'folder' as const, folder })),
    ...g.docs.map((doc) => ({ kind: 'doc' as const, doc })),
  ];
  const shown = expanded ? items : items.slice(0, SHOWN);
  const many = items.length > 1;
  const cardCls = 'overflow-hidden rounded-[22px] border border-line bg-surface shadow-card animate-fade-up';
  const style = { animationDelay: `${delay}ms` };

  const row = (it: (typeof items)[number]) =>
    it.kind === 'folder' ? (
      <ItemRow
        key={it.folder.id}
        icon={<FolderGlyph color={it.folder.color} emoji={it.folder.emoji} size={34} />}
        title={it.folder.name}
        meta={(() => {
          const n = g.docsInside.get(it.folder.id) ?? 0;
          return n ? `Folder · ${n} ${n === 1 ? 'document' : 'documents'} inside` : 'Folder';
        })()}
        deletedAt={many ? undefined : g.deletedAt}
        onRestore={many ? undefined : () => restoreGroup(g)}
        onDelete={many ? undefined : () => deleteGroup(g)}
      />
    ) : (
      <ItemRow
        key={it.doc.id}
        icon={
          <span className="grid size-[34px] place-items-center rounded-[10px] bg-surface-2 text-[17px] leading-none" aria-hidden>
            {it.doc.emoji ?? <FileText size={16} className="text-fg-subtle" />}
          </span>
        }
        title={it.doc.title}
        href={paths.doc(it.doc.id)}
        meta={docOrigin(it.doc, origin)}
        deletedAt={many ? undefined : g.deletedAt}
        onRestore={() =>
          many
            ? restoreDocs([it.doc.id]).then(
                () => toast({ title: `Restored “${truncate(it.doc.title, 40)}”`, tone: 'success', action: { label: 'Open', onClick: () => go(paths.doc(it.doc.id)) } }),
                (err) => fail('Couldn’t restore', err),
              )
            : restoreGroup(g)
        }
        onDelete={() =>
          many
            ? confirmDialog({
                title: 'Delete forever?',
                message: `“${truncate(it.doc.title, 48)}” will be gone for good. This can’t be undone.`,
                confirmLabel: 'Delete forever',
                danger: true,
              }).then((ok) => (ok ? deleteDocs([it.doc.id]) : undefined))
            : deleteGroup(g)
        }
      />
    );

  // One item deleted on its own: a single row says it all.
  if (!many) {
    return (
      <section className={cardCls} style={style} aria-label={groupLabel(g)}>
        <ul>{items.map(row)}</ul>
      </section>
    );
  }

  return (
    <section className={cardCls} style={style} aria-label={groupLabel(g)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3.5 pb-2.5">
        <div className="min-w-0 flex-1 basis-[200px]">
          <p className="truncate text-[14.5px] font-semibold text-fg">{groupLabel(g)}</p>
          <p className="text-[12.5px] text-fg-subtle" title={formatDate(g.deletedAt, true)}>
            Deleted together {timeAgo(g.deletedAt)}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            icon={ArchiveRestore}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              await restoreGroup(g);
              setBusy(false);
            }}
          >
            Restore all
          </Button>
          <Button size="sm" variant="ghost" className="text-danger! hover:bg-danger-soft!" onClick={() => void deleteGroup(g)}>
            Delete all
          </Button>
        </div>
      </div>
      <ul className="border-t border-line">{shown.map(row)}</ul>
      {items.length > SHOWN && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full border-t border-line px-4 py-2.5 text-left text-[13px] font-medium text-accent-ink hover:bg-surface-2/60"
        >
          {expanded ? 'Show less' : `Show ${items.length - SHOWN} more`}
        </button>
      )}
    </section>
  );
}

/** Where a deleted document came from, or where it will go back to. */
function docOrigin(doc: DocSummary, origin: (folderId: ID) => string | undefined): string {
  if (doc.folderId === ROOT_ID) return 'From Library';
  const from = origin(doc.folderId);
  return from ? `From ${from}` : 'Restores to Library';
}

function ItemRow({
  icon,
  title,
  meta,
  href,
  deletedAt,
  onRestore,
  onDelete,
}: {
  icon: ReactNode;
  title: string;
  meta: string;
  href?: string;
  /** Shown on rows that stand alone (no group header above them). */
  deletedAt?: number;
  onRestore?: () => unknown;
  onDelete?: () => unknown;
}) {
  return (
    <li className={cn('group flex items-center gap-3 px-4 transition-colors hover:bg-surface-2/50', deletedAt ? 'py-3' : 'py-2.5')}>
      {icon}
      <div className="min-w-0 flex-1">
        {href ? (
          <Link href={href} className="block truncate text-[14px] font-medium text-fg hover:underline">
            {title}
          </Link>
        ) : (
          <p className="truncate text-[14px] font-medium text-fg">{title}</p>
        )}
        <p className="truncate text-[12.5px] text-fg-subtle">
          {meta}
          {deletedAt ? <span title={formatDate(deletedAt, true)}> · Deleted {timeAgo(deletedAt)}</span> : null}
        </p>
      </div>
      {onRestore && (
        <button
          type="button"
          onClick={() => void onRestore()}
          title="Restore"
          aria-label={`Restore “${title}”`}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[12.5px] font-medium text-fg-muted transition-colors hover:border-line-strong hover:text-fg max-sm:w-8 max-sm:justify-center max-sm:px-0"
        >
          <RotateCcw size={14} aria-hidden />
          {/* Phones keep the icon only, so titles get the room. */}
          <span className="max-sm:sr-only">Restore</span>
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={() => void onDelete()}
          aria-label={`Delete “${title}” forever`}
          title="Delete forever"
          className={cn('grid size-8 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-danger-soft hover:text-danger')}
        >
          <X size={16} aria-hidden />
        </button>
      )}
    </li>
  );
}

function EmptyTrash() {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center animate-fade-up">
      <div className="relative mb-5 grid size-20 place-items-center rounded-[26px] border border-line bg-surface shadow-card">
        <div className="absolute inset-0 rounded-[26px] bg-accent-gradient opacity-[0.07]" />
        <Trash2 size={32} strokeWidth={1.6} className="text-fg-subtle" aria-hidden />
      </div>
      <h2 className="text-[18px] font-semibold text-fg">The Bin is empty</h2>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-fg-muted">Deleted documents and folders wait here, so you can bring them back if you change your mind.</p>
      <Button variant="secondary" className="mt-6" onClick={() => go(paths.library())}>
        Go to Library
      </Button>
    </div>
  );
}
