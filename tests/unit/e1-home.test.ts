import { describe, expect, it } from 'vitest';
import {
  budgetLevel,
  finishedJobs,
  fullRows,
  homeDocSections,
  isPartlyRead,
  libraryStats,
  readingLabel,
  SMALL_LIBRARY,
  topFolders,
  unfiledDocs,
} from '@/features/home/logic';
import type { Doc, Folder, Job } from '@/types';

const NOW = Date.UTC(2026, 11, 18, 12);
const DAY = 86_400_000;

let n = 0;
function doc(over: Partial<Doc> = {}): Doc {
  n++;
  return {
    id: `d${n}`,
    folderId: 'root',
    title: `Doc ${n}`,
    tags: [],
    content: 'text',
    sources: [],
    status: 'ready',
    kind: 'research',
    createdAt: NOW - 30 * DAY,
    updatedAt: NOW - n * 1000,
    ...over,
  };
}

function folder(id: string, parentId = 'root', over: Partial<Folder> = {}): Folder {
  return { id, parentId, name: id, createdAt: NOW - 90 * DAY, updatedAt: NOW - 90 * DAY, ...over };
}

describe('continue reading', () => {
  it('wants documents opened and partly read', () => {
    expect(isPartlyRead(doc({ readProgress: 0.5, lastOpenedAt: NOW }))).toBe(true);
    expect(isPartlyRead(doc({ readProgress: 0.02, lastOpenedAt: NOW }))).toBe(false);
    expect(isPartlyRead(doc({ readProgress: 0.98, lastOpenedAt: NOW }))).toBe(false);
    expect(isPartlyRead(doc({ readProgress: 0.5 }))).toBe(false);
  });

  it('says how far along and how long is left', () => {
    expect(readingLabel(doc({ readProgress: 0.34, readingMinutes: 9 }))).toBe('34% read · 6 min left');
    expect(readingLabel(doc({ readProgress: 0.96, readingMinutes: 4 }))).toBe('96% read · 1 min left');
    expect(readingLabel(doc({ readProgress: 0.5 }))).toBe('50% read');
  });
});

describe('home sections', () => {
  it('lists a small library once, newest first', () => {
    const docs = [doc({ updatedAt: NOW - 3 * DAY, pinned: true }), doc({ updatedAt: NOW - DAY, favorite: true }), doc({ updatedAt: NOW - 2 * DAY })];
    const s = homeDocSections(docs);
    expect(s.small).toBe(true);
    expect(s.pinned).toEqual([]);
    expect(s.favourites).toEqual([]);
    expect(s.recent.map((d) => d.updatedAt)).toEqual([NOW - DAY, NOW - 2 * DAY, NOW - 3 * DAY]);
  });

  it('shows each document in one section only', () => {
    const reading = doc({ readProgress: 0.4, lastOpenedAt: NOW - 1000, pinned: true, favorite: true });
    const pinned = doc({ pinned: true, favorite: true });
    const fav = doc({ favorite: true });
    const rest = Array.from({ length: SMALL_LIBRARY + 2 }, () => doc());
    const trashed = doc({ deletedAt: NOW, favorite: true });
    const s = homeDocSections([reading, pinned, fav, ...rest, trashed]);
    expect(s.small).toBe(false);
    expect(s.continueReading).toEqual([reading]);
    expect(s.pinned).toEqual([pinned]);
    expect(s.favourites).toEqual([fav]);
    const all = [...s.continueReading, ...s.pinned, ...s.favourites, ...s.recent].map((d) => d.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all).not.toContain(trashed.id);
  });

  it('orders continue reading by when it was last opened', () => {
    const older = doc({ readProgress: 0.3, lastOpenedAt: NOW - DAY });
    const newer = doc({ readProgress: 0.6, lastOpenedAt: NOW - 1000 });
    expect(homeDocSections([older, newer]).continueReading).toEqual([newer, older]);
  });

  it('finds documents loose at the top level', () => {
    const docs = [doc(), doc({ folderId: 'work' }), doc({ deletedAt: NOW })];
    expect(unfiledDocs(docs)).toEqual([docs[0]]);
  });
});

describe('numbers', () => {
  it('counts documents, new ones and sources', () => {
    const src = { id: 's', url: 'https://example.com', title: 'Example' } as Doc['sources'][number];
    const docs = [doc({ createdAt: NOW - DAY, sources: [src, src] }), doc({ createdAt: NOW - 10 * DAY, sources: [src] }), doc({ deletedAt: NOW, sources: [src] })];
    expect(libraryStats(docs, NOW)).toEqual({ documents: 2, addedThisWeek: 1, sources: 3 });
  });

  it('colours the budget by how much is used', () => {
    expect(budgetLevel(5, 0)).toBe('none');
    expect(budgetLevel(5, 20)).toBe('ok');
    expect(budgetLevel(16, 20)).toBe('warn');
    expect(budgetLevel(20, 20)).toBe('over');
  });
});

describe('library overview', () => {
  it('sums each top-level folder, most recently active first', () => {
    const folders = [folder('work'), folder('clients', 'work'), folder('acme', 'clients'), folder('home'), folder('old', 'root', { deletedAt: NOW })];
    const docs = [
      doc({ folderId: 'acme', updatedAt: NOW - DAY }),
      doc({ folderId: 'work', updatedAt: NOW - 5 * DAY }),
      doc({ folderId: 'home', updatedAt: NOW - 1000 }),
      doc({ folderId: 'root' }),
    ];
    const top = topFolders(folders, docs);
    expect(top.map((t) => t.folder.id)).toEqual(['home', 'work']);
    expect(top[1]).toMatchObject({ totalDocs: 2, subfolders: 2, lastActive: NOW - DAY });
    expect(top[0]).toMatchObject({ totalDocs: 1, subfolders: 0 });
  });
});

describe('layout helpers', () => {
  it('shows whole rows of cards only', () => {
    expect(fullRows(1, 3)).toBe(1);
    expect(fullRows(3, 3)).toBe(3);
    expect(fullRows(4, 3)).toBe(3);
    expect(fullRows(8, 3)).toBe(6);
    expect(fullRows(5, 2)).toBe(4);
    expect(fullRows(9, 2)).toBe(4);
  });

  it('lists finished runs only', () => {
    const job = (status: Job['status']) => ({ id: status, status }) as Job;
    const jobs = [job('researching'), job('done'), job('error'), job('interrupted'), job('cancelled'), job('queued')];
    expect(finishedJobs(jobs, 2).map((j) => j.id)).toEqual(['done', 'error']);
  });
});
