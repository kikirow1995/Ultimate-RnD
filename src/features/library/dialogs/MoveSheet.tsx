import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FolderPlus, Search, X } from 'lucide-react';
import { FOLDER_COLORS } from '@/components/Brand';
import { Button, Input, Sheet } from '@/components/ui';
import { db } from '@/db/db';
import { createFolder } from '@/db/repo';
import { toast } from '@/stores/ui';
import { truncate } from '@/lib/utils';
import { ROOT_ID, type DocSummary, type ID } from '@/types';
import { useDirectDocCounts, useFolderIndex } from '../hooks/useLibraryData';
import { useExpanded } from '../hooks/useExpanded';
import { pickFolderColor, suggestEmoji } from '../logic/look';
import { describeItems } from '../logic/selection';
import { ancestorIds, descendantsOf, subtreeTotals, visibleTreeRows, type LibraryIndex } from '../logic/tree';
import { moveItems } from '../ops';
import { closeSheet, useSheets, type MoveRequest } from '../sheets';
import { FolderTreePicker } from './FolderTree';
import { useSticky } from './useSticky';

const close = () => closeSheet('move');

/** Pick a destination folder for documents and/or folders. */
export function MoveSheet() {
  const req = useSheets((s) => s.move);
  const nonce = useSheets((s) => s.nonce);
  const shown = useSticky(req);
  const index = useFolderIndex();
  if (!shown || !index) return null;
  return <MoveDialog key={nonce} open={!!req} req={shown} index={index} />;
}

function MoveDialog({ open, req, index }: { open: boolean; req: MoveRequest; index: LibraryIndex }) {
  const docs = useLiveQuery(async () => (await db.docList.bulkGet(req.docIds)).filter((d): d is DocSummary => !!d), [req.docIds.join()]);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<ID | null>(null);
  const [creatingIn, setCreatingIn] = useState<ID | null>(null);
  const [busy, setBusy] = useState(false);
  const direct = useDirectDocCounts();
  const totals = useMemo(() => (direct ? subtreeTotals(index.children, direct) : undefined), [direct, index]);

  // Where the items are now (one place, or null when they come from several folders).
  const current = useMemo(() => {
    const places = new Set<ID>([
      ...(docs ?? []).map((d) => (d.folderId === ROOT_ID || index.byId.has(d.folderId) ? d.folderId : ROOT_ID)),
      ...req.folderIds.map((id) => index.byId.get(id)?.parentId ?? ROOT_ID),
    ]);
    return places.size === 1 ? [...places][0] : null;
  }, [docs, req.folderIds, index]);

  // A folder can't move into itself or anything inside it.
  const blocked = useMemo(() => {
    const out = new Set<ID>();
    for (const id of req.folderIds) {
      out.add(id);
      for (const d of descendantsOf(id, index.children)) out.add(d);
    }
    return out;
  }, [req.folderIds, index]);

  const initialOpen = useMemo(() => (current && current !== ROOT_ID ? ancestorIds(current, index.byId) : []), [current, index]);
  const { expanded, toggle, expandAll } = useExpanded(undefined, initialOpen);
  // Docs load a moment after the sheet opens: reveal where they live once that's known.
  useEffect(() => {
    if (initialOpen.length) expandAll(initialOpen);
  }, [initialOpen, expandAll]);
  const rows = useMemo(() => visibleTreeRows(index, expanded, query), [index, expanded, query]);

  const count = req.docIds.length + req.folderIds.length;
  const single = count === 1 ? (docs?.[0]?.title ?? index.byId.get(req.folderIds[0] ?? '')?.name) : undefined;
  const title = single ? `Move “${truncate(single, 40)}”` : `Move ${describeItems(req.docIds.length, req.folderIds.length)}`;
  const canMove = target !== null && target !== current && !blocked.has(target);
  const targetName = target === ROOT_ID ? 'Library' : target ? index.byId.get(target)?.name : undefined;

  const create = async (name: string) => {
    const parentId = creatingIn ?? ROOT_ID;
    try {
      // Same look as folders made in the editor: a fresh colour among siblings and a fitting emoji.
      const siblings = index.children.get(parentId) ?? [];
      const f = await createFolder({
        name,
        parentId,
        color: pickFolderColor(siblings.map((x) => x.color), FOLDER_COLORS),
        emoji: suggestEmoji(name) || undefined,
      });
      if (parentId !== ROOT_ID) expandAll([parentId, ...ancestorIds(parentId, index.byId)]);
      setTarget(f.id);
      setQuery('');
    } catch (err) {
      toast({ title: 'Couldn’t create the folder', description: (err as Error).message, tone: 'danger' });
    } finally {
      setCreatingIn(null);
    }
  };

  const move = async () => {
    if (!canMove || target === null) return;
    setBusy(true);
    const ok = await moveItems(req, target);
    setBusy(false);
    if (ok) close();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title={title}
      description={`Choose where ${count === 1 ? 'it goes' : 'they go'}.`}
      size="md"
      tall
      bodyClassName="px-3 pb-3 sm:px-4"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            icon={FolderPlus}
            className="mr-auto"
            onClick={() => {
              const parent = target && !blocked.has(target) ? target : ROOT_ID;
              if (parent !== ROOT_ID) expandAll([parent, ...ancestorIds(parent, index.byId)]);
              setQuery('');
              setCreatingIn(parent);
            }}
          >
            New folder
          </Button>
          <Button variant="ghost" onClick={close} className="max-sm:hidden">
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void move()} disabled={!canMove} loading={busy}>
            {targetName && canMove ? `Move to ${truncate(targetName, 18)}` : 'Move here'}
          </Button>
        </>
      }
    >
      <div className="sticky top-0 z-10 -mx-1 bg-surface px-1 pb-2">
        <Input
          icon={Search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search folders"
          aria-label="Search folders"
          enterKeyHint="search"
          trailing={
            query ? (
              <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="grid size-8 place-items-center rounded-lg text-fg-subtle hover:text-fg">
                <X size={16} />
              </button>
            ) : undefined
          }
        />
      </div>
      {query && !rows.length ? (
        <p className="px-3 py-10 text-center text-[14px] text-fg-muted">No folders match “{query}”.</p>
      ) : (
        <FolderTreePicker
          rows={rows}
          query={query}
          selected={target}
          onSelect={setTarget}
          onToggle={(id) => toggle(id)}
          rowState={(id) => ({ disabled: blocked.has(id), current: id === current, count: id === ROOT_ID ? undefined : totals?.get(id) })}
          creatingIn={creatingIn}
          onCreate={(name) => void create(name)}
          onCancelCreate={() => setCreatingIn(null)}
        />
      )}
    </Sheet>
  );
}
