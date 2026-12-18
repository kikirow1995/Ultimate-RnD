// STUB — to be replaced by the AI-features agent (A2). Keep the export names and signatures.
/** Pure data operations for AI organisation plans: validate, preview, apply, undo. */
import type { Doc, Folder, ID, OrganizePlan, OrganizeSnapshot } from '@/types';

/** Drop invalid references, prevent cycles and no-op moves. */
export function normalizeOrganizePlan(plan: OrganizePlan, folders: Folder[], docs: Doc[]): { plan: OrganizePlan; warnings: string[] } {
  void folders;
  void docs;
  return { plan, warnings: [] };
}

/** A folder tree node in the "after" preview. */
export interface PreviewNode {
  /** Existing folder id or "new:<key>". */
  ref: string;
  name: string;
  emoji?: string;
  isNew: boolean;
  renamed?: boolean;
  moved?: boolean;
  children: PreviewNode[];
  docs: { id: ID; title: string; emoji?: string; moved: boolean }[];
}

/** What the library would look like after applying the plan (for the review screen). */
export function previewOrganizePlan(plan: OrganizePlan, folders: Folder[], docs: Doc[]): { root: PreviewNode; stats: { newFolders: number; movedDocs: number; movedFolders: number; renamed: number; removed: number } } {
  void plan;
  void folders;
  void docs;
  return { root: { ref: 'root', name: 'Library', isNew: false, children: [], docs: [] }, stats: { newFolders: 0, movedDocs: 0, movedFolders: 0, renamed: 0, removed: 0 } };
}

/** Apply atomically after saving an undo snapshot. Resolves with the snapshot id. */
export async function applyOrganizePlan(plan: OrganizePlan, label: string): Promise<ID> {
  void plan;
  void label;
  throw new Error('not implemented');
}

/** Restore folders and document placements from a snapshot. */
export async function undoOrganize(snapshotId: ID): Promise<void> {
  void snapshotId;
}

export function useOrganizeSnapshots(): OrganizeSnapshot[] | undefined {
  return [];
}
