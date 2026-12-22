/**
 * Whole-library backup and restore. The API key is never included.
 *
 * A backup is a .zip with:
 *   library.json  – everything needed to restore (see backupFormat.ts)
 *   Library/…     – every document as Markdown in its folder path, for use in other apps
 *   README.txt    – what the files are
 * Restoring accepts that .zip or a bare library.json.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { EntityTable } from 'dexie';
import { db, kvSet } from '@/db/db';
import { getApiKey } from '@/stores/apiKey';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type ID, type UsageRecord } from '@/types';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  foldersToReparent,
  isTerminalJob,
  parseBackup,
  pickBackupSettings,
  safeJsonParse,
  type BackupData,
  type SettingsPatch,
} from './backupFormat';
import { docToMarkdown, markdownEntries } from './backupMarkdown';
import { decodeText, readBytes } from './fileKinds';

export { BackupError } from './backupFormat';

export interface BackupSummary {
  folders: number;
  docs: number;
  versions: number;
  chats: number;
  jobs: number;
  snapshots?: number;
  usage?: number;
}

/** Key in the kv table holding the time of the last backup (ms). */
export const LAST_BACKUP_KEY = 'data.lastBackupAt';

const MAX_LIBRARY_JSON_BYTES = 512 * 1024 * 1024;

/** "ultimate-rnd-backup-2026-12-18.zip" (local date). */
export function backupFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `ultimate-rnd-backup-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.zip`;
}

/* ───────────── Export ───────────── */

const KEY_PATTERN = /sk-ant-[a-z]+\d{2}-[A-Za-z0-9_-]{20,}/g;

/** Remove the saved API key (and anything shaped like a Claude key) from text going into a backup. */
export function redactSecrets(text: string, apiKey = getApiKey()): string {
  const out = apiKey && apiKey.length >= 16 ? text.split(apiKey).join('[API key removed]') : text;
  return out.replace(KEY_PATTERN, '[API key removed]');
}

async function collect(): Promise<BackupData> {
  const [folders, docs, versions, chats, snapshots, jobs, usage] = await db.transaction(
    'r',
    [db.folders, db.docs, db.versions, db.chats, db.snapshots, db.jobs, db.usage],
    () =>
      Promise.all([
        db.folders.toArray(),
        db.docs.toArray(),
        db.versions.toArray(),
        db.chats.toArray(),
        db.snapshots.toArray(),
        db.jobs.toArray(),
        db.usage.toArray(),
      ]),
  );
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'Ultimate R&D',
    folders,
    docs,
    versions,
    chats,
    snapshots,
    // Running research is not backed up: restoring it elsewhere could start spending on its own.
    jobs: jobs.filter(isTerminalJob),
    usage: usage.map(({ id: _id, ...u }) => u as UsageRecord),
    settings: pickBackupSettings(useSettings.getState()),
  };
}

/** Zip timestamps must fall between 1980 and 2099. */
const zipTime = (ts: number) => new Date(Math.min(Math.max(ts, Date.UTC(1980, 0, 2)), Date.UTC(2099, 11, 30)));

function readme(exportedAt: Date): string {
  return [
    `Ultimate R&D backup — ${exportedAt.toLocaleString('en-GB')}`,
    '',
    'library.json   Everything needed to restore: documents, folders, versions, chats,',
    '               research history and settings. Restore it in Ultimate R&D under',
    '               Settings → Data → Restore from backup.',
    'Library/       Every document as a Markdown file, in the same folders as in the app.',
    '               Open them in any text editor or notes app.',
    '',
    'Your Claude API key is never included in backups.',
    '',
  ].join('\n');
}

/** A .zip (fflate) with library.json plus every document as Markdown in its folder path. */
export async function exportBackup(): Promise<Blob> {
  const data = await collect();
  const now = new Date();
  const key = getApiKey();
  const entries: Zippable = {
    'README.txt': [strToU8(readme(now)), { mtime: now }],
    'library.json': [strToU8(redactSecrets(JSON.stringify(data, null, 1), key)), { mtime: now }],
  };
  const { dirs, files } = markdownEntries(data.folders, data.docs);
  for (const dir of dirs) entries[dir] = [new Uint8Array(0), { mtime: now }];
  for (const f of files) entries[f.path] = [strToU8(redactSecrets(docToMarkdown(f.doc), key)), { mtime: zipTime(f.doc.updatedAt) }];
  const zipped = zipSync(entries, { level: 6 });
  await kvSet(LAST_BACKUP_KEY, now.getTime());
  return new Blob([zipped], { type: 'application/zip' });
}

/* ───────────── Inspect ───────────── */

export interface InspectedBackup {
  data: BackupData;
  /** What the backup holds (documents and folders not in the trash). */
  summary: BackupSummary;
  /** When the backup was made (ms). */
  exportedAt: number;
}

const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const NOT_A_BACKUP = 'This file isn’t an Ultimate R&D backup. Choose a .zip or .json file made with “Back up now”.';

/** library.json from a backup zip (at the top level, or one folder down if the zip was re-packed). */
export function libraryJsonFromZip(bytes: Uint8Array): string | null {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => /(^|\/)library\.json$/i.test(f.name) && f.name.split('/').length <= 2 && !f.name.startsWith('__MACOSX/') && f.originalSize <= MAX_LIBRARY_JSON_BYTES,
    });
  } catch {
    throw new BackupError('This zip file is damaged and can’t be opened.');
  }
  const name = Object.keys(files).sort((a, b) => a.length - b.length)[0];
  return name ? strFromU8(files[name]) : null;
}

/** Read and validate a backup without changing anything (for the restore preview). */
export async function inspectBackup(file: Blob): Promise<InspectedBackup> {
  const bytes = await readBytes(file);
  let text: string;
  if (isZip(bytes)) {
    const json = libraryJsonFromZip(bytes);
    if (json === null) throw new BackupError(NOT_A_BACKUP);
    text = json;
  } else {
    text = decodeText(bytes);
    if (!/^\s*\{/.test(text)) throw new BackupError(NOT_A_BACKUP);
  }
  let json: unknown;
  try {
    json = safeJsonParse(text);
  } catch {
    throw new BackupError('This backup file is damaged and can’t be read.');
  }
  const data = parseBackup(json);
  return {
    data,
    exportedAt: Date.parse(data.exportedAt) || 0,
    summary: {
      folders: data.folders.filter((f) => !f.deletedAt).length,
      docs: data.docs.filter((d) => !d.deletedAt).length,
      versions: data.versions.length,
      chats: data.chats.length,
      jobs: data.jobs.length,
      snapshots: data.snapshots.length,
      usage: data.usage.length,
    },
  };
}

/* ───────────── Apply ───────────── */

const stamp = (r: { updatedAt?: number; createdAt?: number }) => r.updatedAt ?? r.createdAt ?? 0;

/** Put rows that are new, or newer than the copy already here. Returns the ids written. */
async function mergeRows<T extends { id: ID; updatedAt?: number; createdAt?: number }>(table: EntityTable<T, 'id'>, rows: T[]): Promise<ID[]> {
  if (!rows.length) return [];
  const current = new Map((await table.where(':id').anyOf(rows.map((r) => r.id)).toArray()).map((r) => [r.id, r]));
  const write = rows.filter((r) => {
    const cur = current.get(r.id);
    return !cur || stamp(r) > stamp(cur);
  });
  if (write.length) await table.bulkPut(write);
  return write.map((r) => r.id);
}

const usageSignature = (u: UsageRecord) => `${u.at}|${u.model}|${u.kind}|${u.inputTokens}|${u.outputTokens}|${u.costUsd}`;

/** Fix parents that don't exist (or form a loop) after a restore. */
async function repairIntegrity(): Promise<void> {
  const folders = await db.folders.toArray();
  for (const id of foldersToReparent(folders)) await db.folders.update(id, { parentId: ROOT_ID });
  const folderIds = new Set(folders.map((f) => f.id));
  const orphans = await db.docs.filter((d) => d.folderId !== ROOT_ID && !folderIds.has(d.folderId)).primaryKeys();
  for (const id of orphans) await db.docs.update(id, { folderId: ROOT_ID });
}

function applySettings(patch: SettingsPatch): void {
  if (!Object.keys(patch).length) return;
  const s = useSettings.getState();
  const { defaults, ...rest } = patch;
  s.set({
    ...rest,
    ...(defaults ? { defaults: { ...s.defaults, ...defaults, models: { ...s.defaults.models, ...defaults.models } } } : {}),
  });
}

export interface AppliedBackup extends BackupSummary {
  /** Documents added or updated. */
  docIds: ID[];
}

/**
 * Write a validated backup. merge: add records, and replace ones whose backup copy is newer
 * (updatedAt). replace: clear the library first (running research is kept) and restore the
 * backup's settings too. Everything happens in one transaction: it all lands, or nothing does.
 */
export async function applyBackup(data: BackupData, mode: 'merge' | 'replace'): Promise<AppliedBackup> {
  const tables = [db.folders, db.docs, db.versions, db.chats, db.snapshots, db.jobs, db.usage];
  const result = await db.transaction('rw', tables, async (): Promise<AppliedBackup> => {
    let out: AppliedBackup;
    if (mode === 'replace') {
      await Promise.all([db.folders.clear(), db.docs.clear(), db.versions.clear(), db.chats.clear(), db.snapshots.clear(), db.usage.clear()]);
      await db.jobs.filter(isTerminalJob).delete();
      await db.folders.bulkPut(data.folders);
      await db.docs.bulkPut(data.docs);
      await db.versions.bulkPut(data.versions);
      await db.chats.bulkPut(data.chats);
      await db.snapshots.bulkPut(data.snapshots);
      await db.jobs.bulkPut(data.jobs);
      await db.usage.bulkAdd(data.usage);
      out = {
        folders: data.folders.length,
        docs: data.docs.length,
        versions: data.versions.length,
        chats: data.chats.length,
        snapshots: data.snapshots.length,
        jobs: data.jobs.length,
        usage: data.usage.length,
        docIds: data.docs.map((d) => d.id),
      };
    } else {
      const known = new Set((await db.usage.toArray()).map(usageSignature));
      const usage = data.usage.filter((u) => !known.has(usageSignature(u)));
      if (usage.length) await db.usage.bulkAdd(usage);
      const docIds = await mergeRows(db.docs, data.docs);
      out = {
        folders: (await mergeRows(db.folders, data.folders)).length,
        docs: docIds.length,
        versions: (await mergeRows(db.versions, data.versions)).length,
        chats: (await mergeRows(db.chats, data.chats)).length,
        snapshots: (await mergeRows(db.snapshots, data.snapshots)).length,
        jobs: (await mergeRows(db.jobs, data.jobs)).length,
        usage: usage.length,
        docIds,
      };
    }
    await repairIntegrity();
    return out;
  });
  if (mode === 'replace') applySettings(data.settings);
  return result;
}

/** Restore from a backup .zip or .json. merge: add/replace by id (newer wins); replace: wipe first. */
export async function importBackup(file: File, mode: 'merge' | 'replace'): Promise<BackupSummary> {
  const { data } = await inspectBackup(file);
  const { docIds: _docIds, ...summary } = await applyBackup(data, mode);
  return summary;
}

/* ───────────── Storage ───────────── */

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await storage.estimate();
    const persisted = (await storage.persisted?.()) ?? false;
    return { usage, quota, persisted };
  } catch {
    return null;
  }
}
