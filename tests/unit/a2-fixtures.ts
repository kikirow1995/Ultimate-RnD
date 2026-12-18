/** Shared test data for the A2 (AI features) tests. */
import type { CallResult } from '@/ai/call';
import { db } from '@/db/db';
import { ROOT_ID, type Doc, type Folder, type OrganizePlan, type UsageTotals } from '@/types';

export function folder(id: string, name: string, parentId: string = ROOT_ID, extra: Partial<Folder> = {}): Folder {
  return { id, name, parentId, createdAt: 1, updatedAt: 1, deletedAt: null, ...extra };
}

export function doc(id: string, folderId: string = ROOT_ID, extra: Partial<Doc> = {}): Doc {
  return {
    id,
    folderId,
    title: extra.title ?? `Doc ${id}`,
    tags: [],
    content: '',
    sources: [],
    status: 'ready',
    kind: 'note',
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    ...extra,
  };
}

export function plan(p: Partial<OrganizePlan> = {}): OrganizePlan {
  return { summary: '', newFolders: [], folderMoves: [], folderRenames: [], docMoves: [], deleteEmptyFolderIds: [], ...p };
}

export function usage(extra: Partial<UsageTotals> = {}): UsageTotals {
  return {
    inputTokens: 100,
    outputTokens: 50,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
    webFetches: 0,
    requests: 1,
    costUsd: 0.001,
    ...extra,
  };
}

/** A CallResult as callClaude / callStructured return it. */
export function result(text: string, extra: Partial<CallResult> = {}): CallResult {
  return {
    text,
    content: [{ type: 'text', text }],
    citations: [],
    searchResults: [],
    stopReason: 'end_turn',
    refused: false,
    model: 'claude-test',
    usage: usage(),
    ...extra,
  };
}

export async function resetDb(): Promise<void> {
  await Promise.all(db.tables.map((t) => t.clear()));
}

/** Seed folders and documents straight into the database. */
export async function seed(folders: Folder[], docs: Doc[]): Promise<void> {
  await db.folders.bulkAdd(folders);
  await db.docs.bulkAdd(docs);
}

/** A deferred promise, for controlling when mocked calls resolve. */
export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const flush = () => new Promise((r) => setTimeout(r, 0));
