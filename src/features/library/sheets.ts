/**
 * Imperative entry points for library dialogs. They are rendered by <LibraryHost />
 * (mounted once in the app shell), so any screen can open them.
 */
import { create } from 'zustand';
import { createDoc } from '@/db/repo';
import { go, paths } from '@/app/paths';
import type { MenuAnchor } from '@/components/ui';
import { ROOT_ID, type ID } from '@/types';

export interface MoveRequest {
  docIds: ID[];
  folderIds: ID[];
}

export interface FolderEditorRequest {
  /** Edit this folder… */
  folderId?: ID;
  /** …or create a new one inside this parent. */
  parentId: ID;
  resolve: (id: ID | null) => void;
}

export interface OrganizerRequest {
  /** Folder to organise (ROOT_ID = the whole library). */
  folderId: ID;
  /** "Organise these": limit the plan to a selection. */
  docIds?: ID[];
  folderIds?: ID[];
  /** How to describe the selection, e.g. "12 new imports". */
  selectionLabel?: string;
}

export interface ImporterRequest {
  folderId: ID;
  files: File[];
}

export interface ExportRequest {
  docId: ID;
  anchor: MenuAnchor;
}

interface SheetsState {
  move: MoveRequest | null;
  folderEditor: FolderEditorRequest | null;
  organizer: OrganizerRequest | null;
  importer: ImporterRequest | null;
  exporter: ExportRequest | null;
  /** Bumped on every open so a re-opened dialog starts fresh. */
  nonce: number;
}

export const useSheets = create<SheetsState>()(() => ({
  move: null,
  folderEditor: null,
  organizer: null,
  importer: null,
  exporter: null,
  nonce: 0,
}));

const bump = () => useSheets.getState().nonce + 1;

export function closeSheet(kind: 'move' | 'organizer' | 'importer' | 'exporter'): void {
  useSheets.setState({ [kind]: null });
}

/** Pick a destination folder and move documents and/or folders there. */
export function openMoveSheet(target: { docIds?: ID[]; folderIds?: ID[] }): void {
  const docIds = target.docIds ?? [];
  const folderIds = target.folderIds ?? [];
  if (!docIds.length && !folderIds.length) return;
  useSheets.setState({ move: { docIds, folderIds }, nonce: bump() });
}

/** Create (parentId) or edit (folderId) a folder: name, emoji, colour. Resolves with the folder id, or null if cancelled. */
export function openFolderEditor(opts: { folderId?: ID; parentId?: ID }): Promise<ID | null> {
  useSheets.getState().folderEditor?.resolve(null);
  return new Promise((resolve) => {
    useSheets.setState({
      folderEditor: {
        folderId: opts.folderId,
        parentId: opts.parentId ?? ROOT_ID,
        resolve: (id) => {
          useSheets.setState({ folderEditor: null });
          resolve(id);
        },
      },
      nonce: bump(),
    });
  });
}

/** AI organiser: propose, review and apply a new structure for a folder (ROOT_ID = everything). */
export function openOrganizer(opts?: { folderId?: ID; docIds?: ID[]; folderIds?: ID[]; selectionLabel?: string }): void {
  useSheets.setState({
    organizer: { folderId: opts?.folderId ?? ROOT_ID, docIds: opts?.docIds, folderIds: opts?.folderIds, selectionLabel: opts?.selectionLabel },
    nonce: bump(),
  });
}

/** Import files (Markdown, text, HTML, JSON exports, PDF, Word) into a folder. */
export function openImporter(opts?: { folderId?: ID; files?: File[] }): void {
  useSheets.setState({ importer: { folderId: opts?.folderId ?? ROOT_ID, files: opts?.files ?? [] }, nonce: bump() });
}

/* The export chooser opens where the user just clicked, like a submenu. */
let lastPointer = { x: 0, y: 0, at: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => (lastPointer = { x: e.clientX, y: e.clientY, at: Date.now() }), { capture: true, passive: true });
}

function currentAnchor(): MenuAnchor {
  const el = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  if (el && el !== document.body && el.getAttribute('role') === 'menuitem') {
    const r = el.getBoundingClientRect();
    if (r.width) return { x: r.left + 12, y: r.top, w: 0, h: r.height };
  }
  if (Date.now() - lastPointer.at < 4000) return { x: lastPointer.x, y: lastPointer.y };
  // Opened from the keyboard: show it near the middle of the screen.
  return typeof window !== 'undefined' ? { x: window.innerWidth / 2 - 120, y: window.innerHeight / 3 } : { x: 0, y: 0 };
}

/** Choose an export format (Markdown, HTML, JSON) for a document. */
export function openExport(docId: ID): void {
  useSheets.setState({ exporter: { docId, anchor: currentAnchor() }, nonce: bump() });
}

/** Create a blank note in a folder and open it in edit mode. Resolves with the new doc id. */
export async function createNote(folderId: ID): Promise<ID> {
  const doc = await createDoc({ title: 'Untitled note', kind: 'note', folderId, content: '', emoji: '📝' });
  go(paths.doc(doc.id));
  return doc.id;
}
