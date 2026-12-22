/**
 * Where a finished document is filed: the folder the user picked, a new folder they named,
 * or (auto) the folder Claude chose from an outline of the library. The outline names folders
 * by short refs (F1, F2…), which are easier to copy without a slip than their ids; whatever
 * comes back is checked against the live library before it is used.
 */
import { db } from '@/db/db';
import { ensureFolderPath, folderPathLabel, getAllFolders } from '@/db/repo';
import { truncate } from '@/lib/utils';
import { ROOT_ID, type Folder, type ID, type ResearchRequest } from '@/types';
import { cleanFolderName, normalizeEmoji, shortFolderName, type PlacementChoice } from './schemas';

const MAX_FOLDERS_LISTED = 250;
const TITLES_PER_FOLDER = 3;
const MAX_TAGS_LISTED = 40;
const MAX_NEW_LEVELS = 3;
/** Used only when the model's filing choice can't be used at all. */
const FALLBACK_FOLDER = { name: 'Research', emoji: '🔬' };

export interface LibraryInfo {
  /** One line per folder (ref | path | contents), or undefined when not requested. */
  outline?: string;
  /** Folder ref ("F3") → id, for the folders in the outline. */
  refs: ReadonlyMap<string, ID>;
  /** The tags already in use, most used first. */
  tags: string[];
}

export interface Placement {
  folderId: ID;
  /** Shown in the activity log when the request could not be followed exactly. */
  warning?: string;
}

/** Read what the librarian needs to know about the library, in one pass over the documents. */
export async function readLibrary(withOutline: boolean): Promise<LibraryInfo> {
  const titles = new Map<ID, string[]>();
  const tagCounts = new Map<string, number>();
  await db.docs.each((doc) => {
    if (doc.deletedAt) return;
    for (const tag of doc.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    if (!withOutline) return;
    const list = titles.get(doc.folderId) ?? [];
    list.push(doc.title);
    titles.set(doc.folderId, list);
  });
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_TAGS_LISTED)
    .map(([tag]) => tag);
  const refs = new Map<string, ID>();
  return { tags, refs, outline: withOutline ? outlineOf(titles, await getAllFolders(), refs) : undefined };
}

function outlineOf(titles: Map<ID, string[]>, folders: Folder[], refs: Map<string, ID>): string {
  if (!folders.length) return 'The library has no folders yet.';
  const rows = folders
    .map((f) => ({ id: f.id, path: folderPathLabel(f.id, folders) }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const lines = rows.slice(0, MAX_FOLDERS_LISTED).map(({ id, path }, i) => {
    const ref = `F${i + 1}`;
    refs.set(ref, id);
    const docs = titles.get(id) ?? [];
    const sample = docs.slice(0, TITLES_PER_FOLDER).map((t) => `"${truncate(t, 60)}"`);
    return `${ref} | ${path} | ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'}${sample.length ? `: ${sample.join('; ')}` : ''}`;
  });
  if (rows.length > MAX_FOLDERS_LISTED) lines.push(`(${rows.length - MAX_FOLDERS_LISTED} more folders not shown)`);
  return ['ref | path | contents', ...lines].join('\n');
}

/** The answer with its folder ref turned into an id (an unknown one is left for the check below to reject). */
export function resolveFolderRef(choice: PlacementChoice, refs: ReadonlyMap<string, ID>): PlacementChoice {
  const ref = choice.folderId.trim();
  return { ...choice, folderId: refs.get(ref.toUpperCase()) ?? ref };
}

async function isLiveFolder(id: ID | undefined): Promise<boolean> {
  if (!id || id === ROOT_ID) return false;
  const folder = await db.folders.get(id);
  return !!folder && !folder.deletedAt;
}

/** Find or create a folder path atomically, so two runs finishing together can't duplicate it. */
function ensurePath(names: string[], opts: Parameters<typeof ensureFolderPath>[1]): Promise<ID> {
  return db.transaction('rw', db.folders, () => ensureFolderPath(names, opts));
}

/** Turn Claude's filing choice into a real folder, creating new folders when it asked for them. */
async function autoPlacement(choice: PlacementChoice | undefined): Promise<Placement> {
  if (choice?.action === 'existing' && (await isLiveFolder(choice.folderId))) return { folderId: choice.folderId };
  const names = (choice?.newPath ?? []).map(shortFolderName).filter(Boolean).slice(0, MAX_NEW_LEVELS);
  if (choice && names.length) {
    const parentId = choice.action === 'new' && (await isLiveFolder(choice.folderId)) ? choice.folderId : ROOT_ID;
    const emojis = names.map((_, i) => normalizeEmoji(choice.newEmojis[i], '') || undefined);
    return { folderId: await ensurePath(names, { parentId, createdBy: 'ai', emojis }) };
  }
  if (choice && (await isLiveFolder(choice.folderId))) return { folderId: choice.folderId };
  const folderId = await ensurePath([FALLBACK_FOLDER.name], { createdBy: 'ai', emojis: [FALLBACK_FOLDER.emoji] });
  return { folderId, warning: `Couldn’t choose a folder automatically, so the document went into “${FALLBACK_FOLDER.name}”.` };
}

/** The folder a finished document goes into, following the request's destination. */
export async function resolvePlacement(request: ResearchRequest, choice?: PlacementChoice): Promise<Placement> {
  const dest = request.destination;
  if (dest.mode === 'folder') {
    if (dest.folderId === ROOT_ID || (await isLiveFolder(dest.folderId))) return { folderId: dest.folderId };
    return { folderId: ROOT_ID, warning: 'The folder you chose no longer exists, so the document was saved at the top level of your Library.' };
  }
  if (dest.mode === 'new-folder') {
    const parentOk = dest.parentId === ROOT_ID || (await isLiveFolder(dest.parentId));
    const name = cleanFolderName(dest.name) || 'New folder';
    const folderId = await ensurePath([name], { parentId: parentOk ? dest.parentId : ROOT_ID, createdBy: 'user' });
    return parentOk
      ? { folderId }
      : { folderId, warning: `The folder you picked for “${name}” no longer exists, so it was created at the top level of your Library.` };
  }
  return autoPlacement(choice);
}

/** "Energy / Batteries", or "Library" for the top level. */
export async function placementLabel(folderId: ID): Promise<string> {
  return folderPathLabel(folderId, await getAllFolders());
}
