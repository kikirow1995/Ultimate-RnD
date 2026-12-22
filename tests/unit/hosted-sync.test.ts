/** One person, two devices: each "device" is a wiped local database, the account is shared. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hosted', () => ({ HOSTED: true }));

import { db } from '@/db/db';
import { createDoc, createFolder, deleteDocsForever, trashDocs, updateDoc } from '@/db/repo';
import { eraseAccount, pack, resetSync, startSync, syncNow, unpack } from '@/hosted/sync';
import { useSync } from '@/hosted/syncState';
import { useSettings } from '@/stores/settings';
import type { Doc } from '@/types';
import { FakeCloud, installClaude } from '../mocks/claude';

let cloud: FakeCloud;
type Saved = Record<string, unknown[]>;
const TABLES = ['folders', 'docs', 'versions', 'chats', 'jobs', 'docList', 'jobList', 'cloud'] as const;

/** Put this device away, to pick it up again later. */
async function putAway(): Promise<Saved> {
  resetSync();
  const saved: Saved = {};
  for (const t of TABLES) saved[t] = await db.table(t).toArray();
  await Promise.all(TABLES.map((t) => db.table(t).clear()));
  return saved;
}
async function pickUp(saved: Saved | null): Promise<void> {
  if (saved) for (const t of TABLES) await db.table(t).bulkPut(saved[t]);
  await startSync();
}
const entries = () => [...cloud.docs].filter(([k]) => k.includes('/index/')).map(([, v]) => JSON.parse(v) as { k: string; del?: boolean });
const doc = (over: Partial<Doc> = {}) => createDoc({ title: 'Tea', content: 'Old text', folderId: 'root', ...over } as Parameters<typeof createDoc>[0]);

beforeEach(async () => {
  cloud = new FakeCloud();
  installClaude({ db: cloud, user: { id: async () => 'u1' } });
  await Promise.all(TABLES.map((t) => db.table(t).clear()));
  useSettings.setState({ onboarded: true });
});
afterEach(() => resetSync());

describe('the library in the account', () => {
  it('arrives whole on a second device, long documents included', async () => {
    const folder = await createFolder({ name: 'Drinks', parentId: 'root' });
    // Text that hardly compresses, so it takes several pieces.
    const long = Array.from({ length: 90_000 }, () => Math.random().toString(36).slice(2, 10)).join(' ');
    const d = await doc({ folderId: folder.id, content: long });
    await startSync();
    expect(useSync.getState().phase).toBe('saved');
    expect([...cloud.docs.keys()].filter((k) => k.includes('/parts/')).length).toBeGreaterThan(1);

    await putAway();
    useSettings.setState({ onboarded: false });
    await pickUp(null);
    expect((await db.docs.get(d.id))?.content).toBe(long);
    expect((await db.docs.get(d.id))?.folderId).toBe(folder.id);
    expect((await db.folders.get(folder.id))?.name).toBe('Drinks');
    expect(useSettings.getState().onboarded).toBe(true);
    expect(useSync.getState().opened).toBe(true);
  });

  it('settles: nothing is sent again when nothing changed', async () => {
    await doc();
    await startSync();
    const before = cloud.writes;
    await syncNow({ pull: true });
    const a = await putAway();
    await pickUp(null);
    await syncNow({ pull: true });
    await putAway();
    await pickUp(a);
    await syncNow({ pull: true });
    expect(cloud.writes).toBe(before);
  });

  it('carries edits and deletions both ways', async () => {
    const keep = await doc();
    const gone = await doc({ title: 'Gone' });
    await startSync();
    const a = await putAway();
    await pickUp(null);
    await updateDoc(keep.id, { content: 'New text' });
    await trashDocs([gone.id]);
    await deleteDocsForever([gone.id]);
    await syncNow();
    await putAway();
    await pickUp(a);
    expect((await db.docs.get(keep.id))?.content).toBe('New text');
    expect(await db.docs.get(gone.id)).toBeUndefined();
    expect(entries().find((e) => e.k === `docs.${gone.id}`)?.del).toBe(true);
  });

  it('keeps both texts when a document was edited on two devices', async () => {
    const d = await doc();
    await startSync();
    const a = await putAway();
    await pickUp(null);
    await updateDoc(d.id, { content: 'From the phone' });
    await syncNow();
    await putAway();
    // The computer was offline and edited later.
    for (const t of TABLES) await db.table(t).bulkPut(a[t]);
    await new Promise((r) => setTimeout(r, 5));
    await updateDoc(d.id, { content: 'From the computer' });
    await startSync();
    expect((await db.docs.get(d.id))?.content).toBe('From the computer');
    expect((await db.versions.where('docId').equals(d.id).toArray()).map((v) => v.content)).toContain('From the phone');
    await putAway();
    await pickUp(null);
    expect((await db.docs.get(d.id))?.content).toBe('From the computer');
  });

  it('a document changed here survives being deleted elsewhere', async () => {
    const d = await doc();
    await startSync();
    const a = await putAway();
    await pickUp(null);
    await deleteDocsForever([d.id]);
    await syncNow();
    expect(entries().find((e) => e.k === `docs.${d.id}`)?.del).toBe(true);
    await putAway();
    for (const t of TABLES) await db.table(t).bulkPut(a[t]);
    await updateDoc(d.id, { content: 'Still working on it' });
    await startSync();
    expect((await db.docs.get(d.id))?.content).toBe('Still working on it');
    expect(entries().find((e) => e.k === `docs.${d.id}`)?.del).toBeUndefined();
  });

  it('never takes an incomplete or failed answer for a deletion', async () => {
    const d = await doc();
    await startSync();
    const saved = new Map(cloud.docs);
    cloud.docs.clear();
    cloud.fromCache = true;
    await syncNow({ pull: true });
    expect(await db.docs.get(d.id)).toBeTruthy();
    expect(useSync.getState().phase).toBe('waiting');
    cloud.fromCache = false;
    cloud.docs = saved;
    cloud.down = { code: 'unavailable' };
    await syncNow({ pull: true });
    expect(await db.docs.get(d.id)).toBeTruthy();
    expect(useSync.getState().phase).toBe('waiting');
  });

  it('says when the space is full, and when there is none', async () => {
    await doc();
    cloud.doc = () => ({ get: async () => ({ id: '', exists: false, data: () => undefined, metadata: { fromCache: false } }), set: async () => Promise.reject({ code: 'quota_exceeded' }), delete: async () => {} });
    await startSync();
    expect(useSync.getState().phase).toBe('full');
    resetSync();
    installClaude({});
    await startSync();
    expect(useSync.getState()).toMatchObject({ phase: 'off', opened: true });
  });

  it('never sends an API key, and carries settings', async () => {
    localStorage.setItem('urnd-api-key', 'sk-ant-secret');
    useSettings.setState({ accent: 'ocean' } as never);
    await doc();
    await startSync();
    const all = [...cloud.docs.values()].map((v) => JSON.parse(v) as { d?: string });
    expect(all.map((v) => (v.d ? unpack(v.d) : '')).join('')).not.toContain('sk-ant');
    expect(entries().some((e) => e.k === 'settings.main')).toBe(true);
    localStorage.removeItem('urnd-api-key');
  });

  it('erasing marks everything as deleted, and fails loudly when it cannot', async () => {
    const d = await doc();
    await startSync();
    cloud.down = { code: 'unavailable' };
    await expect(eraseAccount()).rejects.toBeTruthy();
    cloud.down = null;
    await eraseAccount();
    expect(entries().every((e) => e.del)).toBe(true);
    expect([...cloud.docs.keys()].some((k) => k.includes('/parts/'))).toBe(false);
    await syncNow({ pull: true });
    expect(await db.docs.get(d.id)).toBeTruthy();
  });

  it('packs any text', () => {
    const text = 'é–漢字 👩‍🔬 '.repeat(20_000);
    expect(unpack(pack(text))).toBe(text);
  });
});
