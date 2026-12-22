import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLocation } from 'wouter';
import {
  ALargeSmall,
  Braces,
  ClipboardCopy,
  CopyPlus,
  Download,
  FileCode2,
  FileText,
  History,
  ListTree,
  Printer,
  RefreshCw,
  Share,
  Sparkles,
  SquarePen,
  Telescope,
} from 'lucide-react';
import type { MenuItem } from '@/components/ui';
import { db } from '@/db/db';
import { paths } from '@/app/paths';
import { docMenuItems } from '@/features/library/actions';
import { prefillFromDoc } from '@/features/research/lib/request';
import { getSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import type { Doc, ID } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useUpdating } from '../hooks/useUpdating';
import { copyAsMarkdown, downloadDoc, printDoc, shareDoc } from '../lib/exporting';
import { HOSTED } from '@/lib/hosted';

/** Library items this page replaces with its own (export formats, share, go deeper). */
const REPLACED = /^(Export|Share|Go deeper)/;
const FAVOURITE = /Favourites$/;

export function useVersionCount(docId: ID): number | undefined {
  return useLiveQuery(() => db.versions.where('docId').equals(docId).count(), [docId]);
}

/**
 * The "More" menu: the library's document actions (favourite, pin, rename, move, duplicate,
 * trash) plus this page's versions, reading settings and export formats. On phones the
 * header actions (edit, go deeper) live here too.
 */
export function useDocMenu(doc: Doc, mode: 'desktop' | 'phone'): MenuItem[] {
  const [, navigate] = useLocation();
  const ui = useDocUI();
  const versions = useVersionCount(doc.id);
  const updating = useUpdating(doc.id);
  const phone = mode === 'phone';

  return useMemo(() => {
    let library: MenuItem[] = [];
    try {
      library = docMenuItems(doc, {
        navigate,
        hideOpen: true,
        onTrashed: () => navigate(paths.library(doc.folderId), { replace: true }),
      });
    } catch (err) {
      console.error('[doc] library actions unavailable', err);
    }
    const trashAt = library.findIndex((it) => it.type !== 'separator' && it.type !== 'label' && it.danger);
    const trash = trashAt >= 0 ? library[trashAt] : null;
    const organise = library
      .slice(0, trashAt >= 0 ? trashAt : undefined)
      .filter((it) => it.type !== 'separator' && it.type !== 'label' && !REPLACED.test(it.label) && (phone || !FAVOURITE.test(it.label)));
    const canDeepen = doc.status === 'ready' && !!doc.content.trim();

    const items: MenuItem[] = [];
    if (phone) {
      items.push(
        { label: 'Edit with AI', icon: Sparkles, onSelect: () => ui.openSheet('ai-edit') },
        { label: 'Edit Markdown', icon: SquarePen, onSelect: () => ui.setEditor(true) },
      );
      if (canDeepen) items.push({ label: 'Go deeper', icon: Telescope, onSelect: () => ui.openSheet('deeper') });
    } else {
      items.push({ label: 'Contents', icon: ListTree, hint: 'T', onSelect: () => ui.openSheet('contents') });
    }
    if (canDeepen && !updating) items.push({ label: 'Bring up to date', icon: RefreshCw, onSelect: () => ui.openSheet('update') });
    if (canDeepen && doc.kind === 'research')
      items.push({
        label: 'New research like this',
        icon: CopyPlus,
        onSelect: () => {
          useUI.getState().setComposerPrefill(prefillFromDoc(doc, getSettings().defaults));
          navigate(paths.newResearch);
        },
      });
    items.push({ label: 'Versions', icon: History, hint: versions ? String(versions) : undefined, onSelect: () => ui.openSheet('versions') });
    if (phone) items.push({ label: 'Export…', icon: Download, hint: HOSTED ? 'MD · HTML' : 'PDF · MD · HTML', onSelect: () => ui.openSheet('export') });
    items.push({ label: 'Reading settings', icon: ALargeSmall, onSelect: () => ui.openSheet('reading') }, { type: 'separator' }, ...organise);
    if (!phone)
      items.push(
        { type: 'separator' },
        { type: 'label', label: 'Export' },
        { label: 'Markdown', icon: FileText, hint: '.md', onSelect: () => void downloadDoc(doc, 'md') },
        { label: 'Web page', icon: FileCode2, hint: '.html', onSelect: () => void downloadDoc(doc, 'html') },
        { label: 'JSON', icon: Braces, hint: '.json', onSelect: () => void downloadDoc(doc, 'json') },
        ...(HOSTED ? [] : [{ label: 'Print or save as PDF', icon: Printer, onSelect: () => void printDoc() }]),
        { label: 'Copy as Markdown', icon: ClipboardCopy, onSelect: () => void copyAsMarkdown(doc) },
        ...(HOSTED ? [] : [{ label: 'Share…', icon: Share, onSelect: () => void shareDoc(doc) }]),
      );
    if (trash) items.push({ type: 'separator' }, trash);
    return items;
  }, [doc, navigate, ui, versions, updating, phone]);
}
