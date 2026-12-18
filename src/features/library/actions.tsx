// STUB — to be replaced by the library agent (C). Keep the export names and signatures.
import type { MenuItem } from '@/components/ui';
import type { Doc, Folder } from '@/types';

/** Context-menu items for a document (open, favourite, pin, move, duplicate, export, trash...). */
export function docMenuItems(doc: Doc, ctx: { navigate: (to: string) => void; onOpen?: () => void }): MenuItem[] {
  void doc;
  void ctx;
  return [];
}

/** Context-menu items for a folder (open, new subfolder, rename, organise with AI, move, trash...). */
export function folderMenuItems(folder: Folder, ctx: { navigate: (to: string) => void }): MenuItem[] {
  void folder;
  void ctx;
  return [];
}
