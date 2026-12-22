import Dexie, { type EntityTable, type Transaction } from 'dexie';
import type { ChatThread, Doc, DocSummary, DocVersion, Folder, Job, JobSummary, OrganizeSnapshot, UsageRecord } from '@/types';
import { HOSTED } from '@/lib/hosted';
import { bookkeeping, docSummary, jobSummary } from './bookkeeping';

export interface KV {
  key: string;
  value: unknown;
}

/** What this device knows about one record's copy in the person's Claude account (src/hosted/sync.ts). */
export interface CloudRow {
  /** "docs.abc" */
  key: string;
  /** The copy last fetched or saved: "" while there is none. */
  rev: string;
  /** What the record looked like here then, to notice later changes. Null: it's deleted. */
  stamp: string | null;
  /** How many pieces that copy is stored in. */
  parts: number;
}

/**
 * Local-first storage. Nothing leaves the device except the requests the app sends to
 * the Claude API.
 *
 * `docList` and `jobList` are slim copies of `docs` and `jobs` for screens that list them. They
 * are written along with every change (see bookkeeping.ts): read them, never write them.
 *
 * Index notes: booleans and null are not valid IndexedDB keys, so favourites/pins and
 * deletedAt are filtered in memory (libraries are small), and parents use ROOT_ID.
 */
export class UltimateDB extends Dexie {
  folders!: EntityTable<Folder, 'id'>;
  docs!: EntityTable<Doc, 'id'>;
  versions!: EntityTable<DocVersion, 'id'>;
  jobs!: EntityTable<Job, 'id'>;
  chats!: EntityTable<ChatThread, 'id'>;
  usage!: EntityTable<UsageRecord, 'id'>;
  snapshots!: EntityTable<OrganizeSnapshot, 'id'>;
  kv!: EntityTable<KV, 'key'>;
  docList!: EntityTable<DocSummary, 'id'>;
  jobList!: EntityTable<JobSummary, 'id'>;
  /** Only in the version of the app that runs inside Claude. */
  cloud!: EntityTable<CloudRow, 'key'>;

  constructor(name = 'ultimate-rnd') {
    super(name);
    this.version(1).stores({
      folders: 'id, parentId, name, updatedAt, deletedAt',
      docs: 'id, folderId, updatedAt, createdAt, lastOpenedAt, status, deletedAt, *tags',
      versions: 'id, docId, createdAt',
      jobs: 'id, status, createdAt, updatedAt, docId',
      chats: 'id, docId, updatedAt',
      usage: '++id, at, model, kind, jobId',
      snapshots: 'id, createdAt',
      kv: 'key',
    });
    this.version(2)
      .stores({
        docList: 'id, folderId, updatedAt, *tags',
        jobList: 'id, status, createdAt, unseen',
      })
      .upgrade(async (tx) => {
        await fillList(tx, 'docs', 'docList', docSummary);
        await fillList(tx, 'jobs', 'jobList', jobSummary);
      });
    if (HOSTED) this.version(3).stores({ cloud: 'key' });
    this.use(bookkeeping);
  }
}

/** Make the slim copies of what was stored before there were any, a few records at a time. */
async function fillList<T>(tx: Transaction, from: string, to: string, summary: (row: T) => unknown): Promise<void> {
  const ids = await tx.table(from).toCollection().primaryKeys();
  for (let i = 0; i < ids.length; i += 50) {
    const rows = (await tx.table(from).bulkGet(ids.slice(i, i + 50))) as T[];
    await tx.table(to).bulkPut(rows.map(summary));
  }
}

export const db = new UltimateDB();

/** Ask the browser not to evict our data under storage pressure (best effort). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const row = await db.kv.get(key);
  return row?.value as T | undefined;
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value });
}
