import Dexie, { type EntityTable } from 'dexie';
import type {
  ChatThread,
  Doc,
  DocVersion,
  Folder,
  Job,
  OrganizeSnapshot,
  UsageRecord,
} from '@/types';

export interface KV {
  key: string;
  value: unknown;
}

/**
 * Local-first storage. Nothing leaves the device except the requests the app sends to
 * the Claude API.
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
