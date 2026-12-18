import {
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  FolderPlus,
  LayoutGrid,
  List,
  ListChecks,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button, IconButton, Menu, Segmented, type MenuItem } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type Folder, type ID } from '@/types';
import { folderMenuItems } from '../actions';
import { newResearchIn } from '../ops';
import { createNote, openFolderEditor, openImporter, openOrganizer } from '../sheets';
import { SORT_LABELS, type LibrarySort } from '../logic/sort';
import type { Selection } from '../hooks/useSelection';

const SORTS: LibrarySort[] = ['updated', 'created', 'name'];

/** Header actions: New ▾, Organise with AI, view toggle, sort, select (collapsed into menus on phones). */
export function LibraryActions({
  folderId,
  folder,
  selection,
  canOrganize,
}: {
  folderId: ID;
  folder: Folder | null;
  selection: Selection;
  canOrganize: boolean;
}) {
  const wide = useMediaQuery('(min-width: 768px)');
  const view = useSettings((s) => s.libraryView);
  const sort = useSettings((s) => s.librarySort);
  const set = useSettings((s) => s.set);

  if (selection.mode) {
    return (
      <>
        <Button variant="ghost" size="sm" onClick={selection.selectAll}>
          Select all
        </Button>
        <Button variant="secondary" size="sm" onClick={selection.exit}>
          Done
        </Button>
      </>
    );
  }

  const newItems: MenuItem[] = [
    { label: 'New folder', icon: FolderPlus, onSelect: () => void openFolderEditor({ parentId: folderId }) },
    { label: 'New note', icon: NotebookPen, onSelect: () => void createNote(folderId) },
    { label: 'Import files', icon: Upload, onSelect: () => openImporter({ folderId }) },
    { type: 'separator' },
    {
      label: folderId === ROOT_ID ? 'New research' : 'New research here',
      icon: FlaskConical,
      onSelect: () => newResearchIn(folderId),
    },
  ];
  const sortItems: MenuItem[] = SORTS.map((s) => ({ label: SORT_LABELS[s], checked: sort === s, onSelect: () => set({ librarySort: s }) }));
  const folderItems: MenuItem[] = folder
    ? folderMenuItems(folder, { navigate: go, hideOpen: true, onTrashed: () => go(paths.library(folder.parentId)) }).filter(
        (it) => !('label' in it) || !['Organise with AI', 'New research here'].includes(it.label),
      )
    : [];
  const organize = () => openOrganizer({ folderId });

  if (!wide) {
    const more: MenuItem[] = [
      { label: 'Select', icon: ListChecks, onSelect: selection.enter },
      { type: 'label', label: 'View' },
      { label: 'Grid', icon: LayoutGrid, checked: view === 'grid', onSelect: () => set({ libraryView: 'grid' }) },
      { label: 'List', icon: List, checked: view === 'list', onSelect: () => set({ libraryView: 'list' }) },
      { type: 'label', label: 'Sort by' },
      ...sortItems,
      ...(folder ? [{ type: 'label', label: 'This folder' } as MenuItem, ...folderItems.filter((it) => it.type !== 'separator')] : []),
    ];
    return (
      <>
        {canOrganize && <IconButton icon={Sparkles} label="Organise with AI" variant="soft" size="sm" onClick={organize} />}
        <Menu items={newItems} title="Create">
          <IconButton icon={Plus} label="New" variant="secondary" size="sm" />
        </Menu>
        <Menu items={more} title={folder?.name ?? 'Library'}>
          <IconButton icon={MoreHorizontal} label="More options" variant="ghost" size="sm" />
        </Menu>
      </>
    );
  }

  return (
    <>
      <Menu items={newItems} align="start">
        <Button variant="secondary" size="sm" icon={Plus} iconRight={ChevronDown}>
          New
        </Button>
      </Menu>
      {canOrganize && (
        <Button variant="soft" size="sm" icon={Sparkles} onClick={organize}>
          Organise
        </Button>
      )}
      <Segmented
        size="sm"
        ariaLabel="View"
        value={view}
        onChange={(v) => set({ libraryView: v })}
        className="ml-1"
        options={[
          { value: 'grid', icon: LayoutGrid, label: <span className="sr-only">Grid</span>, title: 'Grid view' },
          { value: 'list', icon: List, label: <span className="sr-only">List</span>, title: 'List view' },
        ]}
      />
      <Menu items={[{ type: 'label', label: 'Sort by' }, ...sortItems]}>
        <IconButton icon={ArrowUpDown} label={`Sort: ${SORT_LABELS[sort]}`} size="sm" />
      </Menu>
      <IconButton icon={CheckCircle2} label="Select" size="sm" onClick={selection.enter} />
      {folder && (
        <Menu items={folderItems} title={folder.name}>
          <IconButton icon={MoreHorizontal} label="Folder options" size="sm" />
        </Menu>
      )}
    </>
  );
}
