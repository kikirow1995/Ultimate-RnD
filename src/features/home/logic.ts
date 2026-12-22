/**
 * What the home screen shows, worked out from the library. Pure so it can be tested and
 * so the page looks intentional with 0, 1, 5 or 500 documents.
 */
import { buildFolderTree, type FolderNode } from '@/db/hooks';
import { ROOT_ID, type DocSummary, type Folder, type JobSummary } from '@/types';

/** "Continue reading" means opened and somewhere between these (fractions read). */
export const READING_RANGE = { min: 0.03, max: 0.97 } as const;
/** Most cards a home rail holds. */
export const RAIL_LIMIT = 12;
export const RECENT_LIMIT = 8;
/** Up to this many documents, home lists them once instead of in separate rails. */
export const SMALL_LIBRARY = 4;
/** Unfiled documents at the top level before home suggests tidying up. */
export const TIDY_THRESHOLD = 5;

const DAY = 86_400_000;

export function isPartlyRead(doc: DocSummary): boolean {
  const p = doc.readProgress ?? 0;
  return !!doc.lastOpenedAt && p >= READING_RANGE.min && p <= READING_RANGE.max;
}

export interface HomeDocSections {
  continueReading: DocSummary[];
  pinned: DocSummary[];
  favourites: DocSummary[];
  recent: DocSummary[];
  /** A small library: no pinned or favourite rails, `recent` lists every other document. */
  small: boolean;
}

const lastTouched = (d: DocSummary) => Math.max(d.lastOpenedAt ?? 0, d.updatedAt);

/**
 * Splits the library into home's sections. Each document appears once: in the first of
 * continue reading, pinned, favourites, recent that wants it.
 */
export function homeDocSections(docs: DocSummary[]): HomeDocSections {
  const live = docs.filter((d) => !d.deletedAt);
  const continueReading = live
    .filter(isPartlyRead)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, RAIL_LIMIT);
  const shown = new Set(continueReading.map((d) => d.id));
  const newest = [...live].sort((a, b) => b.updatedAt - a.updatedAt);

  if (live.length <= SMALL_LIBRARY) {
    return { continueReading, pinned: [], favourites: [], recent: newest.filter((d) => !shown.has(d.id)), small: true };
  }

  const take = (keep: (d: DocSummary) => boolean) => {
    const out = live
      .filter((d) => keep(d) && !shown.has(d.id))
      .sort((a, b) => lastTouched(b) - lastTouched(a))
      .slice(0, RAIL_LIMIT);
    out.forEach((d) => shown.add(d.id));
    return out;
  };
  const pinned = take((d) => !!d.pinned);
  const favourites = take((d) => !!d.favorite);
  const recent = newest.filter((d) => !shown.has(d.id)).slice(0, RECENT_LIMIT);
  return { continueReading, pinned, favourites, recent, small: false };
}

/** Documents sitting loose at the top of the library. */
export const unfiledDocs = (docs: DocSummary[]): DocSummary[] => docs.filter((d) => !d.deletedAt && d.folderId === ROOT_ID);

export interface LibraryStats {
  documents: number;
  addedThisWeek: number;
  sources: number;
}

export function libraryStats(docs: DocSummary[], now = Date.now()): LibraryStats {
  let documents = 0;
  let addedThisWeek = 0;
  let sources = 0;
  for (const d of docs) {
    if (d.deletedAt) continue;
    documents++;
    if (now - d.createdAt < 7 * DAY) addedThisWeek++;
    sources += d.sourceCount ?? 0;
  }
  return { documents, addedThisWeek, sources };
}

/** "34% read · 6 min left" for a partly read document. */
export function readingLabel(doc: DocSummary): string {
  const p = Math.min(1, Math.max(0, doc.readProgress ?? 0));
  const pct = `${Math.round(p * 100)}% read`;
  if (!doc.readingMinutes) return pct;
  const left = Math.max(1, Math.round(doc.readingMinutes * (1 - p)));
  return `${pct} · ${left} min left`;
}

export interface FolderSummary {
  folder: Folder;
  /** Documents in the folder and everything inside it. */
  totalDocs: number;
  subfolders: number;
  /** Latest change to the folder or anything in it. */
  lastActive: number;
}

/** Top-level folders, most recently active first. */
export function topFolders(folders: Folder[], docs: DocSummary[]): FolderSummary[] {
  const live = folders.filter((f) => !f.deletedAt);
  const liveDocs = docs.filter((d) => !d.deletedAt);
  const tree = buildFolderTree(live, liveDocs);
  const byId = new Map(live.map((f) => [f.id, f]));
  // Latest activity per top-level folder: walk each doc's folder up to the top.
  const topOf = new Map<string, string>();
  const findTop = (id: string): string | undefined => {
    const cached = topOf.get(id);
    if (cached) return cached;
    let f = byId.get(id);
    const seen = new Set<string>();
    while (f && f.parentId !== ROOT_ID && byId.has(f.parentId) && !seen.has(f.id)) {
      seen.add(f.id);
      f = byId.get(f.parentId);
    }
    if (f) topOf.set(id, f.id);
    return f?.id;
  };
  const active = new Map<string, number>();
  for (const d of liveDocs) {
    if (d.folderId === ROOT_ID) continue;
    const top = findTop(d.folderId);
    if (top) active.set(top, Math.max(active.get(top) ?? 0, d.updatedAt));
  }
  const countFolders = (n: FolderNode): number => n.children.reduce((sum, c) => sum + 1 + countFolders(c), 0);
  return tree.roots
    .map((node) => ({
      folder: node.folder,
      totalDocs: node.totalDocs,
      subfolders: countFolders(node),
      lastActive: Math.max(active.get(node.folder.id) ?? 0, node.folder.updatedAt),
    }))
    .sort((a, b) => b.lastActive - a.lastActive || a.folder.name.localeCompare(b.folder.name));
}

export type BudgetLevel = 'none' | 'ok' | 'warn' | 'over';

export function budgetLevel(spend: number, budget: number): BudgetLevel {
  if (!(budget > 0)) return 'none';
  const used = spend / budget;
  if (used >= 1) return 'over';
  if (used >= 0.8) return 'warn';
  return 'ok';
}

/** How many cards fill whole rows: a ragged last row reads as unfinished on a dashboard. */
export function fullRows(count: number, columns: number, maxRows = 2): number {
  if (count <= columns) return count;
  return Math.floor(Math.min(count, columns * maxRows) / columns) * columns;
}

/** Finished runs (newest first) for the activity list. */
export const finishedJobs = (jobs: JobSummary[], limit: number): JobSummary[] =>
  jobs.filter((j) => j.status === 'done' || j.status === 'error' || j.status === 'cancelled').slice(0, limit);
