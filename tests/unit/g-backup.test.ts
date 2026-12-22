import { beforeEach, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db, kvGet } from '@/db/db';
import { setApiKey } from '@/stores/apiKey';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type ChatThread, type Doc, type DocVersion, type Folder, type Job, type UsageRecord } from '@/types';
import { BackupError, applyBackup, backupFileName, exportBackup, importBackup, inspectBackup, redactSecrets } from '@/features/data/backup';
import { LAST_BACKUP_KEY } from '@/features/data/safety';
import { foldersToReparent, parseBackup } from '@/features/data/backupFormat';
import { docToMarkdown, folderDirectories, markdownEntries, safeFileName } from '@/features/data/backupMarkdown';

const KEY = 'sk-ant-api03-TESTKEYabcdefghijklmnopqrstuvwxyz0123456789_-ABCDEFG';

const T0 = Date.UTC(2026, 0, 10);

function folder(id: string, name: string, parentId = ROOT_ID, extra: Partial<Folder> = {}): Folder {
  return { id, parentId, name, createdAt: T0, updatedAt: T0, deletedAt: null, ...extra };
}

function doc(id: string, title: string, folderId = ROOT_ID, extra: Partial<Doc> = {}): Doc {
  return {
    id,
    folderId,
    title,
    tags: ['energy'],
    content: `## Intro\n\nBody of ${title}.`,
    sources: [{ n: 1, url: 'https://example.com', title: 'Example' }],
    status: 'ready',
    kind: 'research',
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ...extra,
  };
}

const usage = (n: number): UsageRecord => ({
  at: T0 + n,
  model: 'claude-sonnet-4-5',
  kind: 'research',
  inputTokens: 100 + n,
  outputTokens: 50,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearches: 1,
  webFetches: 0,
  costUsd: 0.01,
});

function job(id: string, status: Job['status']): Job {
  return {
    id,
    kind: 'research',
    status,
    title: `Job ${id}`,
    agents: [],
    sources: [],
    log: [],
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, webFetches: 0, requests: 0, costUsd: 0 },
    createdAt: T0,
    updatedAt: T0,
    request: {} as Job['request'],
  };
}

async function seed() {
  await db.folders.bulkPut([folder('f_work', 'Work'), folder('f_clients', 'Clients', 'f_work'), folder('f_trash', 'Old', ROOT_ID, { deletedAt: T0 })]);
  await db.docs.bulkPut([
    doc('d_1', 'Solar market', 'f_clients', { summary: 'Short summary', takeaways: ['Cheap', 'Fast'], notes: 'My note', emoji: '☀️' }),
    doc('d_2', 'Top level note', ROOT_ID, { kind: 'note' }),
    doc('d_3', 'Trashed doc', ROOT_ID, { deletedAt: T0 }),
    doc('d_4', 'Leaky', ROOT_ID, { content: `Never ${KEY} here` }),
  ]);
  const v: DocVersion = { id: 'v_1', docId: 'd_1', createdAt: T0, title: 'Solar market', content: 'old', sources: [], reason: 'Before edit' };
  await db.versions.put(v);
  const c: ChatThread = { id: 'c_1', docId: 'd_1', messages: [{ id: 'm1', role: 'user', text: 'Hi', createdAt: T0 }], createdAt: T0, updatedAt: T0 };
  await db.chats.put(c);
  await db.jobs.bulkPut([job('j_done', 'done'), job('j_running', 'researching')]);
  await db.usage.bulkAdd([usage(1), usage(2)]);
  await db.snapshots.put({ id: 's_1', createdAt: T0, label: 'Organised', folders: [folder('f_work', 'Work')], docPlacements: [{ id: 'd_1', folderId: 'f_clients' }] });
}

async function clearAll() {
  await Promise.all([db.folders.clear(), db.docs.clear(), db.versions.clear(), db.chats.clear(), db.jobs.clear(), db.usage.clear(), db.snapshots.clear(), db.kv.clear()]);
}

async function exportFiles(): Promise<Record<string, Uint8Array>> {
  const blob = await exportBackup();
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

const asFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type });

beforeEach(async () => {
  await clearAll();
  setApiKey('');
  useSettings.getState().reset();
});

describe('exportBackup', () => {
  it('writes library.json and every live document as Markdown in its folder path', async () => {
    await seed();
    const files = await exportFiles();
    const names = Object.keys(files).sort();
    expect(names).toContain('library.json');
    expect(names).toContain('README.txt');
    expect(names).toContain('Library/Work/Clients/Solar market.md');
    expect(names).toContain('Library/Top level note.md');
    expect(names.some((n) => n.includes('Trashed doc'))).toBe(false);
    expect(names.some((n) => n.startsWith('Library/Old'))).toBe(false);

    const md = strFromU8(files['Library/Work/Clients/Solar market.md']);
    expect(md).toMatch(/^---\ntitle: "Solar market"\n/);
    expect(md).toContain('emoji: "☀️"');
    expect(md).toContain('\n# Solar market\n\n> Short summary\n');
    expect(md).toContain('## Key takeaways\n\n- Cheap\n- Fast');
    expect(md).toContain('## Sources\n\n1. [Example](https://example.com/)');
    expect(md).toContain('## My notes\n\nMy note');

    const lib = JSON.parse(strFromU8(files['library.json']));
    expect(lib.format).toBe('ultimate-rnd/backup');
    expect(lib.version).toBe(1);
    expect(typeof lib.exportedAt).toBe('string');
    expect(lib.docs).toHaveLength(4);
    expect(lib.folders).toHaveLength(3);
    expect(lib.jobs.map((j: Job) => j.id)).toEqual(['j_done']);
    expect(lib.usage.every((u: UsageRecord) => u.id === undefined)).toBe(true);
    expect(lib.settings.theme).toBe('dark');
    expect('onboarded' in lib.settings).toBe(false);
    expect('rememberKey' in lib.settings).toBe(false);
    expect(await kvGet<number>(LAST_BACKUP_KEY)).toBeGreaterThan(0);
  });

  it('never includes the API key', async () => {
    await seed();
    setApiKey(KEY, true);
    const files = await exportFiles();
    for (const [name, data] of Object.entries(files)) {
      const text = strFromU8(data);
      expect(text.includes(KEY), name).toBe(false);
      expect(/sk-ant-api03-[A-Za-z0-9_-]{20,}/.test(text), name).toBe(false);
    }
    expect(strFromU8(files['library.json'])).toContain('[API key removed]');
  });

  it('names files by local date', () => {
    expect(backupFileName(new Date(2026, 4, 7, 23, 30))).toBe('ultimate-rnd-backup-2026-05-07.zip');
  });

  it('redacts keys shaped like Claude keys even when none is saved', () => {
    expect(redactSecrets(`a ${KEY} b`, '')).toBe('a [API key removed] b');
  });
});

describe('importBackup', () => {
  it('round-trips into an empty database (replace)', async () => {
    await seed();
    useSettings.getState().set({ accent: 'iris', readingSize: 'lg' });
    const blob = await exportBackup();
    await clearAll();
    useSettings.getState().reset();
    await db.jobs.put(job('j_live', 'writing'));

    const summary = await importBackup(asFile(blob, 'backup.zip'), 'replace');
    expect(summary).toMatchObject({ folders: 3, docs: 4, versions: 1, chats: 1, jobs: 1, snapshots: 1, usage: 2 });

    const d1 = await db.docs.get('d_1');
    expect(d1).toMatchObject({ title: 'Solar market', folderId: 'f_clients', summary: 'Short summary', takeaways: ['Cheap', 'Fast'] });
    expect(await db.folders.get('f_clients')).toMatchObject({ parentId: 'f_work' });
    expect((await db.docs.get('d_3'))?.deletedAt).toBe(T0);
    expect(await db.versions.count()).toBe(1);
    expect((await db.chats.get('c_1'))?.messages[0].text).toBe('Hi');
    expect(await db.usage.count()).toBe(2);
    // Running research on this device is kept; only finished jobs come from the backup.
    expect((await db.jobs.toArray()).map((j) => j.id).sort()).toEqual(['j_done', 'j_live']);
    expect(useSettings.getState().accent).toBe('iris');
    expect(useSettings.getState().readingSize).toBe('lg');
  });

  it('replace removes what is not in the backup; merge keeps it', async () => {
    await seed();
    const blob = await exportBackup();
    await db.docs.put(doc('d_local', 'Only here'));

    await importBackup(asFile(blob, 'b.zip'), 'merge');
    expect(await db.docs.get('d_local')).toBeTruthy();

    await importBackup(asFile(blob, 'b.zip'), 'replace');
    expect(await db.docs.get('d_local')).toBeUndefined();
    expect(await db.docs.count()).toBe(4);
  });

  it('merge keeps the newer copy of each record and does not duplicate usage', async () => {
    await seed();
    const blob = await exportBackup();
    await db.docs.update('d_1', { title: 'Edited here later', updatedAt: T0 + 5000 });
    await db.docs.update('d_2', { title: 'Older here', updatedAt: T0 - 5000 });
    await db.docs.delete('d_4');

    const summary = await importBackup(asFile(blob, 'b.zip'), 'merge');
    expect((await db.docs.get('d_1'))?.title).toBe('Edited here later');
    expect((await db.docs.get('d_2'))?.title).toBe('Top level note');
    expect(await db.docs.get('d_4')).toBeTruthy();
    expect(summary.docs).toBe(2);
    expect(summary.usage).toBe(0);
    expect(await db.usage.count()).toBe(2);
  });

  it('accepts a bare library.json', async () => {
    await seed();
    const files = await exportFiles();
    await clearAll();
    const json = new File([files['library.json']], 'library.json', { type: 'application/json' });
    const summary = await importBackup(json, 'merge');
    expect(summary.docs).toBe(4);
    expect(await db.folders.count()).toBe(3);
  });

  it('re-homes folders and documents whose parent is missing', async () => {
    const data = parseBackup({
      format: 'ultimate-rnd/backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      folders: [folder('f_a', 'A', 'f_missing')],
      docs: [doc('d_a', 'Doc A', 'f_gone')],
    });
    await applyBackup(data, 'merge');
    expect((await db.folders.get('f_a'))?.parentId).toBe(ROOT_ID);
    expect((await db.docs.get('d_a'))?.folderId).toBe(ROOT_ID);
  });

  it('rejects files that are not backups, damaged backups and newer versions without changing anything', async () => {
    await seed();
    const before = await db.docs.count();
    const notBackup = new File([JSON.stringify({ hello: 1 })], 'x.json');
    await expect(importBackup(notBackup, 'replace')).rejects.toThrow(BackupError);
    await expect(importBackup(notBackup, 'replace')).rejects.toThrow(/isn’t an Ultimate R&D backup/);

    const damaged = new File([JSON.stringify({ format: 'ultimate-rnd/backup', version: 1, exportedAt: 'x', docs: [{ id: 'd', title: 5 }] })], 'x.json');
    await expect(importBackup(damaged, 'replace')).rejects.toThrow(/damaged \(docs › item 1/);

    const newer = new File([JSON.stringify({ format: 'ultimate-rnd/backup', version: 99 })], 'x.json');
    await expect(importBackup(newer, 'replace')).rejects.toThrow(/newer version/);

    const zipNoLib = new File([zipSync({ 'a.txt': strToU8('hi') })], 'x.zip', { type: 'application/zip' });
    await expect(importBackup(zipNoLib, 'replace')).rejects.toThrow(/isn’t an Ultimate R&D backup/);

    const junk = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])], 'x.zip');
    await expect(importBackup(junk, 'replace')).rejects.toThrow(BackupError);
    expect(await db.docs.count()).toBe(before);
  });

  it('inspectBackup summarises live items without writing', async () => {
    await seed();
    const blob = await exportBackup();
    await clearAll();
    const info = await inspectBackup(blob);
    expect(info.summary).toMatchObject({ docs: 3, folders: 2, versions: 1, chats: 1 });
    expect(info.exportedAt).toBeGreaterThan(0);
    expect(await db.docs.count()).toBe(0);
  });

  it('drops invalid settings one by one and never restores device settings', async () => {
    const data = parseBackup({
      format: 'ultimate-rnd/backup',
      version: 1,
      exportedAt: 1,
      settings: { theme: 'light', accent: 'nope', onboarded: false, rememberKey: false, maxParallel: 500, defaults: { agents: 6, effort: 'warp' } },
    });
    expect(data.settings).toEqual({ theme: 'light', defaults: { agents: 6 } });
  });
});

describe('backup helpers', () => {
  it('makes safe, unique file names', () => {
    expect(safeFileName('a/b:c*?"<>|.')).toBe('a b c');
    expect(safeFileName('  ')).toBe('Untitled');
    expect(safeFileName('CON')).toBe('CON_');
    const { files } = markdownEntries([], [doc('x1', 'Same'), doc('x2', 'Same')]);
    expect(files.map((f) => f.path).sort()).toEqual(['Library/Same (2).md', 'Library/Same.md']);
  });

  it('maps folders to directory paths', () => {
    const dirs = folderDirectories([folder('a', 'A'), folder('b', 'B', 'a')]);
    expect(dirs.get('b')).toBe('Library/A/B/');
  });

  it('cuts folder cycles', () => {
    const fix = foldersToReparent([
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
      { id: 'c', parentId: 'a' },
    ]);
    expect(fix).toHaveLength(1);
  });

  it('renders a doc as Markdown with front matter', () => {
    const md = docToMarkdown(doc('d', 'Title: "quoted"', ROOT_ID, { subtitle: 'Sub' }));
    expect(md.startsWith('---\ntitle: "Title: \\"quoted\\""\n')).toBe(true);
    expect(md).toContain('\n*Sub*\n');
  });
});
