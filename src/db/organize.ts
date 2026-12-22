/**
 * Data operations for AI organisation plans: validate, preview, apply (atomically, after
 * saving an undo snapshot) and undo. Validation and preview live in
 * src/ai/features/organize as pure functions and are re-exported here.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { normalizeOrganizePlan, planHasChanges } from '@/ai/features/organize/normalize';
import { uid } from '@/lib/utils';
import { FOLDER_PALETTE, pickFolderColor } from '@/features/library/logic/look';
import type { DocMetaChange } from '@/ai/features/enrich/run';
import { ROOT_ID, type Doc, type Folder, type FolderColor, type ID, type OrganizePlan, type OrganizeSnapshot } from '@/types';
import { db } from './db';

export { normalizeOrganizePlan } from '@/ai/features/organize/normalize';
export { previewOrganizePlan, type PreviewNode } from '@/ai/features/organize/preview';

/** What a plan changed, kept on its snapshot so undo can leave later edits alone. */
interface AppliedChanges {
  createdFolderIds: ID[];
  removedFolderIds: ID[];
  /** Existing folders the plan renamed or moved, as the plan left them. */
  folders: { id: ID; name: string; emoji?: string; parentId: ID }[];
  /** Documents the plan moved, and where to. */
  docs: { id: ID; folderId: ID }[];
  /** Metadata saved with the plan (summaries, tags, titles): the fields before and after. */
  metadata?: { id: ID; before: Partial<Doc>; after: Partial<Doc> }[];
}

type StoredSnapshot = OrganizeSnapshot & { applied?: AppliedChanges };

/** Undo history length. */
const KEEP_SNAPSHOTS = 20;

/** Same stored value? (Strings, string lists and missing fields.) */
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Apply atomically after saving an undo snapshot. Resolves with the snapshot id.
 * `metadata`: summaries, tags and titles Claude wrote while planning (see proposeOrganization);
 * each field is saved only if nobody changed it since, and Undo takes it back.
 */
export async function applyOrganizePlan(plan: OrganizePlan, label: string, opts: { metadata?: readonly DocMetaChange[] } = {}): Promise<ID> {
  return db.transaction('rw', [db.folders, db.docs, db.snapshots], async () => {
    const folders = await db.folders.toArray();
    const docs = await db.docs.toArray();
    // Re-check against the library as it is now: it may have changed since the preview.
    const { plan: p } = normalizeOrganizePlan(plan, folders, docs);

    const now = Date.now();
    const live = folders.filter((f) => !f.deletedAt);
    const byId = new Map(live.map((f) => [f.id, f]));
    const newIds = new Map(p.newFolders.map((n) => [n.ref, uid('f_')]));
    const real = (ref: string) => newIds.get(ref) ?? ref;
    const renames = new Map(p.folderRenames.map((r) => [r.folderId, r]));
    const moves = new Map(p.folderMoves.map((m) => [m.folderId, real(m.parentRef)]));
    const changedIds = [...new Set([...renames.keys(), ...moves.keys()])];

    const applied: AppliedChanges = {
      createdFolderIds: [...newIds.values()],
      removedFolderIds: p.deleteEmptyFolderIds,
      folders: changedIds.map((id) => {
        const f = byId.get(id)!;
        const emoji = renames.get(id)?.emoji ?? f.emoji;
        return { id, name: renames.get(id)?.name ?? f.name, ...(emoji ? { emoji } : {}), parentId: moves.get(id) ?? f.parentId };
      }),
      docs: p.docMoves.map((m) => ({ id: m.docId, folderId: real(m.folderRef) })),
    };
    const docById = new Map(docs.map((d) => [d.id, d]));
    const metadata: NonNullable<AppliedChanges['metadata']> = [];
    for (const change of opts.metadata ?? []) {
      const doc = docById.get(change.id);
      if (!doc || doc.deletedAt) continue;
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(change.patch)) {
        const current = doc[key as keyof Doc];
        // Only fields nobody changed since Claude read them.
        if (!sameValue(current, change.before[key as keyof Doc]) || sameValue(current, value)) continue;
        before[key] = current;
        after[key] = value;
      }
      if (Object.keys(after).length) metadata.push({ id: doc.id, before: before as Partial<Doc>, after: after as Partial<Doc> });
    }
    if (!planHasChanges(p) && !metadata.length) throw new Error('Nothing left to change: your library already matches this plan.');
    if (metadata.length) applied.metadata = metadata;
    const snapshot: StoredSnapshot = {
      id: uid('o_'),
      createdAt: now,
      label: label.trim() || 'Organised the library',
      folders: live,
      docPlacements: docs.filter((d) => !d.deletedAt).map((d) => ({ id: d.id, folderId: d.folderId })),
      applied,
    };
    await db.snapshots.add(snapshot);

    // New folders the plan left uncoloured get one their siblings don't use yet.
    const siblingColors = new Map<ID, (FolderColor | undefined)[]>();
    const colorFor = (parentId: ID, wanted?: FolderColor): FolderColor => {
      const used = siblingColors.get(parentId) ?? live.filter((f) => f.parentId === parentId).map((f) => f.color);
      const color = wanted ?? pickFolderColor(used, FOLDER_PALETTE);
      siblingColors.set(parentId, [...used, color]);
      return color;
    };
    // Parents come first in a normalised plan, so every parent exists before its children.
    await db.folders.bulkAdd(
      p.newFolders.map(
        (n): Folder => ({
          id: real(n.ref),
          parentId: real(n.parentRef),
          name: n.name,
          ...(n.emoji ? { emoji: n.emoji } : {}),
          color: colorFor(real(n.parentRef), n.color),
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          createdBy: 'ai',
        }),
      ),
    );
    for (const id of changedIds) {
      const r = renames.get(id);
      const parentId = moves.get(id);
      await db.folders.update(id, {
        ...(r ? { name: r.name, ...(r.emoji ? { emoji: r.emoji } : {}) } : {}),
        ...(parentId ? { parentId } : {}),
        updatedAt: now,
      });
    }
    // Filing doesn't change a document, so its "updated" time stays as it was.
    for (const [folderId, ids] of groupBy(applied.docs)) await db.docs.where('id').anyOf(ids).modify({ folderId });
    for (const m of metadata) await db.docs.update(m.id, m.after);

    if (p.deleteEmptyFolderIds.length) {
      const gone = new Set(p.deleteEmptyFolderIds);
      const docsLeft = await db.docs.where('folderId').anyOf([...gone]).filter((d) => !d.deletedAt).count();
      const foldersLeft = await db.folders.where('parentId').anyOf([...gone]).filter((f) => !f.deletedAt && !gone.has(f.id)).count();
      // Never remove a folder that still holds something (this undoes the whole transaction).
      if (docsLeft || foldersLeft) throw new Error('Couldn’t apply the plan because a folder it would remove isn’t empty. Nothing was changed.');
      await db.folders.bulkDelete([...gone]);
    }

    const old = await db.snapshots.orderBy('createdAt').reverse().offset(KEEP_SNAPSHOTS).primaryKeys();
    if (old.length) await db.snapshots.bulkDelete(old);
    return snapshot.id;
  });
}

/** Document ids grouped by destination folder. */
function groupBy(moves: { id: ID; folderId: ID }[]): Map<ID, ID[]> {
  const out = new Map<ID, ID[]>();
  for (const m of moves) out.set(m.folderId, [...(out.get(m.folderId) ?? []), m.id]);
  return out;
}

/** Would putting folder `id` inside `target` nest it inside itself? */
function wouldNest(id: ID, target: ID, folders: Map<ID, Folder>): boolean {
  const seen = new Set<ID>();
  for (let cur: ID | undefined = target; cur && cur !== ROOT_ID && !seen.has(cur); cur = folders.get(cur)?.parentId) {
    if (cur === id) return true;
    seen.add(cur);
  }
  return false;
}

/**
 * Put folders and document placements back as they were before a plan ran. Only what the plan
 * changed is reverted, and only where nobody changed it again since: documents added or moved
 * later stay where they are, and folders the plan created are removed only if still empty.
 */
export async function undoOrganize(snapshotId: ID): Promise<void> {
  await db.transaction('rw', [db.folders, db.docs, db.snapshots], async () => {
    const snap: StoredSnapshot | undefined = await db.snapshots.get(snapshotId);
    if (!snap) throw new Error('This organisation was already undone.');
    const applied = snap.applied;
    if (!applied) throw new Error('This organisation can’t be undone because its record is incomplete.');

    const now = Date.now();
    const folders = new Map((await db.folders.toArray()).map((f) => [f.id, f]));
    const isLive = (id: ID) => id === ROOT_ID || (folders.has(id) && !folders.get(id)!.deletedAt);
    const before = new Map(snap.folders.map((f) => [f.id, f]));
    const depth = (id: ID) => {
      const seen = new Set<ID>();
      for (let cur = before.get(id); cur && !seen.has(cur.id); cur = before.get(cur.parentId)) seen.add(cur.id);
      return seen.size;
    };

    // 1. Folders the plan removed come back, parents first.
    const removed = applied.removedFolderIds
      .map((id) => before.get(id))
      .filter((f): f is Folder => !!f && !folders.has(f.id))
      .sort((a, b) => depth(a.id) - depth(b.id));
    for (const f of removed) {
      const restored: Folder = { ...f, parentId: isLive(f.parentId) ? f.parentId : ROOT_ID, deletedAt: null, deletedBatch: null, updatedAt: now };
      await db.folders.put(restored);
      folders.set(f.id, restored);
    }

    // 2. Names and emojis go back, unless they were changed again since.
    const stillThere = applied.folders.filter((after) => {
      const cur = folders.get(after.id);
      return !!cur && !cur.deletedAt && before.has(after.id);
    });
    for (const after of stillThere) {
      const cur = folders.get(after.id)!;
      const old = before.get(after.id)!;
      const patch: Partial<Folder> = {};
      if (cur.name === after.name && cur.name !== old.name) patch.name = old.name;
      if ((cur.emoji ?? '') === (after.emoji ?? '') && (cur.emoji ?? '') !== (old.emoji ?? '')) patch.emoji = old.emoji;
      if (!Object.keys(patch).length) continue;
      await db.folders.update(cur.id, { ...patch, updatedAt: now });
      folders.set(cur.id, { ...cur, ...patch });
    }

    // 3. Folders go back to their old places. Retried in rounds: one move back can make room
    //    for another. A folder whose old place is gone (or would nest it in itself) stays put.
    let pending = stillThere.filter((after) => {
      const cur = folders.get(after.id)!;
      return cur.parentId === after.parentId && cur.parentId !== before.get(after.id)!.parentId;
    });
    while (pending.length) {
      const waiting: typeof pending = [];
      for (const after of pending) {
        const to = before.get(after.id)!.parentId;
        if (!isLive(to) || wouldNest(after.id, to, folders)) {
          waiting.push(after);
          continue;
        }
        await db.folders.update(after.id, { parentId: to, updatedAt: now });
        folders.set(after.id, { ...folders.get(after.id)!, parentId: to });
      }
      if (waiting.length === pending.length) break;
      pending = waiting;
    }

    // 4. Documents go back, unless they were moved again since.
    const home = new Map(snap.docPlacements.map((d) => [d.id, d.folderId]));
    const movedTo = new Map(applied.docs.map((d) => [d.id, d.folderId]));
    const back: { id: ID; folderId: ID }[] = [];
    for (const d of await db.docs.where('id').anyOf([...movedTo.keys()]).toArray()) {
      const folderId = home.get(d.id);
      if (folderId !== undefined && d.folderId === movedTo.get(d.id) && isLive(folderId)) back.push({ id: d.id, folderId });
    }
    for (const [folderId, ids] of groupBy(back)) await db.docs.where('id').anyOf(ids).modify({ folderId });

    // 4b. Summaries, tags and titles saved with the plan go back, field by field, unless edited since.
    for (const m of applied.metadata ?? []) {
      const doc = await db.docs.get(m.id);
      if (!doc) continue;
      const restore: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(m.after)) {
        if (sameValue(doc[key as keyof Doc], value)) restore[key] = m.before[key as keyof Doc];
      }
      if (Object.keys(restore).length) await db.docs.update(m.id, restore as Partial<Doc>);
    }

    // 5. Folders the plan created go, if nothing was added to them since (deepest first).
    let created = applied.createdFolderIds.filter(isLive);
    for (let removedSome = true; removedSome && created.length; ) {
      removedSome = false;
      const keep: ID[] = [];
      for (const id of created) {
        const busy =
          [...folders.values()].some((f) => f.parentId === id && !f.deletedAt) ||
          (await db.docs.where('folderId').equals(id).filter((d) => !d.deletedAt).count()) > 0;
        if (busy) keep.push(id);
        else {
          await db.folders.delete(id);
          folders.delete(id);
          removedSome = true;
        }
      }
      created = keep;
    }

    await db.snapshots.delete(snapshotId);
  });
}

/** Organisation undo history, newest first. */
export function useOrganizeSnapshots(): OrganizeSnapshot[] | undefined {
  return useLiveQuery(() => db.snapshots.orderBy('createdAt').reverse().toArray(), []);
}
