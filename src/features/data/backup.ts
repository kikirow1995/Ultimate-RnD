/**
 * Whole-library backup and restore. The API key is never included.
 *
 * A backup is a .zip with:
 *   library.json  – everything needed to restore (see backupFormat.ts)
 *   Library/…     – every document as Markdown in its folder path, for use in other apps
 *   README.txt    – what the files are
 * Restoring accepts that .zip or a bare library.json.
 */
import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { EntityTable } from 'dexie';
import { db, kvSet } from '@/db/db';
import { snapshotVersion } from '@/db/repo';
import { getApiKey } from '@/stores/apiKey';
import { addTemplates } from '@/lib/savedTemplates';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type Destination, type Doc, type Folder, type ID, type SavedTemplate, type UsageRecord } from '@/types';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  foldersToReparent,
  isTerminalJob,
  matchFolders,
  mergeDoc,
  parseBackup,
  pickBackupSettings,
  safeJsonParse,
  type BackupData,
  type SettingsPatch,
} from './backupFormat';
import { docToMarkdown, markdownEntries } from './backupMarkdown';
import { decodeText, readBytes } from './fileKinds';
import { LAST_BACKUP_KEY } from './safety';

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

/** Bigger than any library a browser could hold in memory while restoring it. */
const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const TOO_BIG = 'This backup is too large to restore on this device.';

/** "ultimate-rnd-backup-2026-12-18.zip" (local date). */
export function backupFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `ultimate-rnd-backup-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.zip`;
}

/* ───────────── Export ───────────── */

const KEY_PATTERN = /sk-ant-[a-z]+\d{2}-[A-Za-z0-9_-]{20,}/g;

/** Remove the saved API key (and anything shaped like a Claude key) from text going into a backup. */
export function redactSecrets(text: string, apiKey = getApiKey()): string {
  const out = apiKey && apiKey.length >= 16 && text.includes(apiKey) ? text.replaceAll(apiKey, '[API key removed]') : text;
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

/** Lets the screen redraw now and then during long work. */
function breather(everyMs = 40): () => Promise<void> | undefined {
  let last = performance.now();
  return () => {
    if (performance.now() - last < everyMs) return undefined;
    return new Promise((resolve) =>
      setTimeout(() => {
        last = performance.now();
        resolve();
      }),
    );
  };
}

/**
 * A .zip with library.json plus every document as Markdown in its folder path. Written record
 * by record: a big library as one string, then as bytes, then zipped would need several times
 * its size in memory, which phones don't have.
 */
export async function exportBackup(): Promise<Blob> {
  const data = await collect();
  const now = new Date();
  const key = getApiKey();
  const rest = breather();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure ??= err;
    else chunks.push(chunk as Uint8Array<ArrayBuffer>);
  });
  const entry = (name: string, mtime: Date, file: ZipDeflate | ZipPassThrough = new ZipDeflate(name, { level: 6 })) => {
    file.mtime = mtime;
    zip.add(file);
    return file;
  };

  entry('README.txt', now).push(strToU8(readme(now)), true);

  const json = entry('library.json', now);
  const { folders, docs, versions, chats, snapshots, jobs, usage, ...head } = data;
  json.push(strToU8(redactSecrets(JSON.stringify(head), key).slice(0, -1)));
  for (const [name, rows] of Object.entries({ folders, docs, versions, chats, snapshots, jobs, usage })) {
    json.push(strToU8(`,\n"${name}":[`));
    for (let i = 0; i < rows.length; i++) {
      json.push(strToU8(`${i ? ',' : ''}\n${redactSecrets(JSON.stringify(rows[i]), key)}`));
      await rest();
    }
    json.push(strToU8(']'));
  }
  json.push(strToU8('}'), true);

  const { dirs, files } = markdownEntries(folders, docs);
  for (const dir of dirs) entry(dir, now, new ZipPassThrough(dir)).push(new Uint8Array(0), true);
  for (const f of files) {
    entry(f.path, zipTime(f.doc.updatedAt)).push(strToU8(redactSecrets(docToMarkdown(f.doc), key)), true);
    await rest();
  }
  zip.end();
  if (failure) throw failure as Error;
  await kvSet(LAST_BACKUP_KEY, now.getTime());
  return new Blob(chunks, { type: 'application/zip' });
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
  let tooBig = false;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!/(^|\/)library\.json$/i.test(f.name) || f.name.split('/').length > 2 || f.name.startsWith('__MACOSX/')) return false;
        if (f.originalSize <= MAX_BACKUP_BYTES) return true;
        tooBig = true;
        return false;
      },
    });
  } catch {
    throw new BackupError('This zip file is damaged and can’t be opened.');
  }
  const name = Object.keys(files).sort((a, b) => a.length - b.length)[0];
  if (!name && tooBig) throw new BackupError(TOO_BIG);
  return name ? strFromU8(files[name]) : null;
}

/** Read and validate a backup without changing anything (for the restore preview). */
export async function inspectBackup(file: Blob): Promise<InspectedBackup> {
  if (file.size > MAX_BACKUP_BYTES) throw new BackupError(TOO_BIG);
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

/** When a record last changed. Moving a folder to the Bin is a change too. */
const stamp = (r: { updatedAt?: number; createdAt?: number; deletedAt?: number | null }) => Math.max(r.updatedAt ?? r.createdAt ?? 0, r.deletedAt ?? 0);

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

/**
 * Merge documents (see mergeDoc). When newer text from the backup replaces text that was
 * here, that text is kept as a version. Returns the ids added or visibly changed.
 */
async function mergeDocs(rows: Doc[]): Promise<ID[]> {
  const mine = await db.docs.bulkGet(rows.map((d) => d.id));
  const write: Doc[] = [];
  const changed: ID[] = [];
  for (const [i, theirs] of rows.entries()) {
    const here = mine[i];
    const merged = here ? mergeDoc(here, theirs) : { doc: theirs, replacesText: false, changed: true };
    if (!merged) continue;
    if (merged.replacesText && here?.content.trim()) await snapshotVersion(theirs.id, 'Before merging a backup');
    write.push(merged.doc);
    if (merged.changed) changed.push(theirs.id);
  }
  await db.docs.bulkPut(write);
  return changed;
}

/** What a backup holds that points at folders, with folders that are already here under another id swapped for ours. */
function intoOurFolders(data: BackupData, mine: Folder[]): Pick<BackupData, 'folders' | 'docs'> & { templates: SavedTemplate[] } {
  const same = matchFolders(mine, data.folders);
  const templates = data.settings.templates ?? [];
  if (!same.size) return { folders: data.folders, docs: data.docs, templates };
  const ours = (id: ID) => same.get(id) ?? id;
  return {
    folders: data.folders.filter((f) => !same.has(f.id)).map((f) => ({ ...f, parentId: ours(f.parentId) })),
    docs: data.docs.map((d) => ({ ...d, folderId: ours(d.folderId) })),
    templates: templates.map((t) => ({ ...t, destination: destinationIn(t.destination, ours) })),
  };
}

function destinationIn(to: Destination, ours: (id: ID) => ID): Destination {
  if (to.mode === 'folder') return { ...to, folderId: ours(to.folderId) };
  if (to.mode === 'new-folder') return { ...to, parentId: ours(to.parentId) };
  return to;
}

const usageSignature = (u: UsageRecord) => `${u.at}|${u.model}|${u.kind}|${u.inputTokens}|${u.outputTokens}|${u.costUsd}`;

/** Move folders and documents that ended up where nobody can see them to the top level. */
export async function repairIntegrity(): Promise<void> {
  const folders = await db.folders.toArray();
  await db.folders.where('id').anyOf(foldersToReparent(folders)).modify({ parentId: ROOT_ID });
  const byId = new Map(folders.map((f) => [f.id, f]));
  const lost = await db.docs
    .filter((d) => {
      const folder = byId.get(d.folderId);
      return d.folderId !== ROOT_ID && (!folder || (!!folder.deletedAt && !d.deletedAt));
    })
    .primaryKeys();
  await db.docs.where('id').anyOf(lost).modify({ folderId: ROOT_ID });
}

export function applySettings(patch: SettingsPatch): void {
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
 * Write a validated backup. merge: add what is missing and keep the newer copy of what is in
 * both, down to the parts of a document (see mergeDoc). Things deleted for good leave no
 * trace here, so an older backup brings them back. replace: clear the library first (running
 * research is kept) and restore the backup's settings too. Everything happens in one
 * transaction: it all lands, or nothing does.
 */
export async function applyBackup(data: BackupData, mode: 'merge' | 'replace'): Promise<AppliedBackup> {
  const tables = [db.folders, db.docs, db.versions, db.chats, db.snapshots, db.jobs, db.usage];
  let templates: SavedTemplate[] = [];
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
      const mapped = intoOurFolders(data, await db.folders.toArray());
      const { folders, docs } = mapped;
      templates = mapped.templates;
      const docIds = await mergeDocs(docs);
      out = {
        folders: (await mergeRows(db.folders, folders)).length,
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
  // This device's preferences stay as they are, but templates belong to the library as much as documents do.
  else addTemplates(templates);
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
