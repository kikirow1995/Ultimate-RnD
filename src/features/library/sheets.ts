// STUB — to be replaced by the library agent (C). Keep the export names and signatures.
/**
 * Imperative entry points for library dialogs. They are rendered by <LibraryHost />
 * (mounted once in the app shell), so any screen can open them.
 */
import type { ID } from '@/types';

/** Pick a destination folder and move documents and/or folders there. */
export function openMoveSheet(target: { docIds?: ID[]; folderIds?: ID[] }): void {
  void target;
}

/** Create (parentId) or edit (folderId) a folder: name, emoji, colour. Resolves with the folder id, or null if cancelled. */
export function openFolderEditor(opts: { folderId?: ID; parentId?: ID }): Promise<ID | null> {
  void opts;
  return Promise.resolve(null);
}

/** AI organiser: propose, review and apply a new structure for a folder (ROOT_ID = everything). */
export function openOrganizer(opts?: { folderId?: ID }): void {
  void opts;
}

/** Import files (Markdown, text, HTML, JSON exports, PDF, Word) into a folder. */
export function openImporter(opts?: { folderId?: ID; files?: File[] }): void {
  void opts;
}

/** Create a blank note in a folder and open it in edit mode. Resolves with the new doc id. */
export async function createNote(folderId: ID): Promise<ID> {
  void folderId;
  throw new Error('not implemented');
}
