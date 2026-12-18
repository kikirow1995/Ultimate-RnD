import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { createDoc, createFolder, moveDocs, trashDocs, updateDoc, updateFolder, restoreDocs } from '@/db/repo';
import { SearchStore } from '@/features/search/searchIndex';

/** Poll until `check` passes (liveQuery updates arrive asynchronously). */
async function until(store: SearchStore, check: () => void, timeout = 3000): Promise<void> {
  const start = Date.now();
  for (;;) {
    await store.settled();
    try {
      check();
      return;
    } catch (err) {
      if (Date.now() - start > timeout) throw err;
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

const ids = (store: SearchStore, q: string) => store.search(q).hits.map((h) => `${h.kind}:${h.id}`);

let store: SearchStore;
let release: () => void;

beforeEach(async () => {
  await Promise.all([db.docs.clear(), db.folders.clear()]);
  store = new SearchStore();
});

afterEach(() => release?.());

describe('search index sync with IndexedDB', () => {
  it('builds lazily on first use', async () => {
    const doc = await createDoc({ title: 'Tidal energy in Scotland', tags: ['energy'] });
    expect(store.getSnapshot().status).toBe('idle');
    release = store.acquire();
    await until(store, () => expect(ids(store, 'tidal')).toEqual([`doc:${doc.id}`]));
    expect(store.getSnapshot().status).toBe('ready');
    expect(ids(store, 'energy')).toContain('tag:energy');
  });

  it('follows edits, moves, folder renames, trash and restore', async () => {
    const work = await createFolder({ name: 'Work' });
    const doc = await createDoc({ title: 'Coffee roasting basics', content: '## Beans\n\nArabica beans roast evenly.' });
    release = store.acquire();
    await until(store, () => expect(ids(store, 'coffee')).toEqual([`doc:${doc.id}`]));

    await updateDoc(doc.id, { title: 'Espresso at home' });
    await until(store, () => {
      expect(ids(store, 'coffee')).toEqual([]);
      expect(ids(store, 'espresso')).toEqual([`doc:${doc.id}`]);
    });

    await updateDoc(doc.id, { content: 'Robusta has more caffeine.' });
    await until(store, () => {
      expect(ids(store, 'arabica')).toEqual([]);
      expect(ids(store, 'robusta')).toEqual([`doc:${doc.id}`]);
    });

    await moveDocs([doc.id], work.id);
    await until(store, () => expect(store.search('espresso').hits[0]?.path).toBe('Work'));

    await updateFolder(work.id, { name: 'Hobbies' });
    await until(store, () => {
      expect(store.search('espresso').hits[0]?.path).toBe('Hobbies');
      expect(ids(store, 'hobbies')).toContain(`folder:${work.id}`);
    });

    await trashDocs([doc.id]);
    await until(store, () => expect(ids(store, 'espresso')).toEqual([]));

    await restoreDocs([doc.id]);
    await until(store, () => expect(ids(store, 'espresso')).toEqual([`doc:${doc.id}`]));
  });

  it('stops listening when released and catches up when used again', async () => {
    release = store.acquire();
    await until(store, () => expect(store.getSnapshot().status).toBe('ready'));
    release();

    const doc = await createDoc({ title: 'Quantum sensors' });
    await new Promise((r) => setTimeout(r, 60));
    expect(ids(store, 'quantum')).toEqual([]);

    release = store.acquire();
    await until(store, () => expect(ids(store, 'quantum')).toEqual([`doc:${doc.id}`]));
  });

  it('warms up without a subscriber', async () => {
    const doc = await createDoc({ title: 'Warm start' });
    await store.warm();
    expect(ids(store, 'warm')).toEqual([`doc:${doc.id}`]);
  });
});
