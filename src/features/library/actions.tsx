/** Context-menu items for documents and folders, shared by every screen that lists them. */
import {
  BookOpen,
  Copy,
  Download,
  FlaskConical,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Share,
  Sparkles,
  Star,
  StarOff,
  Telescope,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import type { MenuItem } from '@/components/ui';
import { togglePinned } from '@/db/repo';
import { paths } from '@/app/paths';
import type { DocSummary, Folder } from '@/types';
import { addTag, canShare, duplicate, goDeeper, newResearchIn, renameDoc, setFavorite, shareDoc, trashItems } from './ops';
import { openExport, openFolderEditor, openImporter, openMoveSheet, openOrganizer } from './sheets';

export interface DocMenuContext {
  navigate: (to: string) => void;
  /** Custom "Open" behaviour (default: go to the document page). */
  onOpen?: () => void;
  /** Leave out "Open" (e.g. on the document page itself). */
  hideOpen?: boolean;
  /** Called after the document went to the Bin (e.g. to leave its page). */
  onTrashed?: () => void;
}

/** Context-menu items for a document (open, favourite, pin, move, duplicate, export, trash...). */
export function docMenuItems(doc: DocSummary, ctx: DocMenuContext): MenuItem[] {
  const items: MenuItem[] = [];
  if (!ctx.hideOpen) {
    items.push({ label: 'Open', icon: BookOpen, onSelect: () => (ctx.onOpen ? ctx.onOpen() : ctx.navigate(paths.doc(doc.id))) });
  }
  items.push(
    {
      label: doc.favorite ? 'Remove from Favourites' : 'Add to Favourites',
      icon: doc.favorite ? StarOff : Star,
      onSelect: () => void setFavorite([doc.id], !doc.favorite),
    },
    { label: doc.pinned ? 'Unpin' : 'Pin to top', icon: doc.pinned ? PinOff : Pin, onSelect: () => void togglePinned(doc.id) },
    { label: 'Rename…', icon: Pencil, onSelect: () => void renameDoc(doc) },
    { label: 'Add tag…', icon: Tag, onSelect: () => void addTag([doc.id]) },
    { label: 'Move to…', icon: FolderInput, onSelect: () => openMoveSheet({ docIds: [doc.id] }) },
    { label: 'Duplicate', icon: Copy, onSelect: () => void duplicate(doc) },
  );
  if (doc.status === 'ready') items.push({ label: 'Go deeper', icon: Telescope, onSelect: () => goDeeper(doc.id, ctx.navigate) });
  items.push({ label: 'Export…', icon: Download, hint: 'MD · HTML · JSON', onSelect: () => openExport(doc.id) });
  if (canShare()) items.push({ label: 'Share…', icon: Share, onSelect: () => void shareDoc(doc.id) });
  items.push(
    { type: 'separator' },
    {
      label: 'Move to Bin',
      icon: Trash2,
      danger: true,
      onSelect: () => void trashItems({ docIds: [doc.id], folderIds: [] }).then((ok) => ok && ctx.onTrashed?.()),
    },
  );
  return items;
}

export interface FolderMenuContext {
  navigate: (to: string) => void;
  /** Leave out "Open" (e.g. in the folder's own page header). */
  hideOpen?: boolean;
  /** Called after the folder went to the Bin (e.g. to leave its page). */
  onTrashed?: () => void;
}

/** Context-menu items for a folder (open, new subfolder, rename, organise with AI, move, trash...). */
export function folderMenuItems(folder: Folder, ctx: FolderMenuContext): MenuItem[] {
  const items: MenuItem[] = [];
  if (!ctx.hideOpen) items.push({ label: 'Open', icon: FolderOpen, onSelect: () => ctx.navigate(paths.library(folder.id)) });
  items.push(
    { label: 'New subfolder…', icon: FolderPlus, onSelect: () => void openFolderEditor({ parentId: folder.id }) },
    { label: 'Edit name & look…', icon: Palette, onSelect: () => void openFolderEditor({ folderId: folder.id }) },
    { label: 'Organise with AI', icon: Sparkles, onSelect: () => openOrganizer({ folderId: folder.id }) },
    { label: 'Move to…', icon: FolderInput, onSelect: () => openMoveSheet({ folderIds: [folder.id] }) },
    { label: 'New research here', icon: FlaskConical, onSelect: () => newResearchIn(folder.id, ctx.navigate) },
    { label: 'Import files here', icon: Upload, onSelect: () => openImporter({ folderId: folder.id }) },
    { type: 'separator' },
    {
      label: 'Move to Bin',
      icon: Trash2,
      danger: true,
      onSelect: () => void trashItems({ docIds: [], folderIds: [folder.id] }).then((ok) => ok && ctx.onTrashed?.()),
    },
  );
  return items;
}
