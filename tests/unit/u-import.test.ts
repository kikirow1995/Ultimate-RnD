/** Importing when things go wrong: zips that unpack to too much, no room left, a folder deleted meanwhile. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { db } from '@/db/db';
import { createFolder, trashFolder } from '@/db/repo';
import { importFiles } from '@/features/data/importFiles';
import { docxToMarkdown } from '@/features/data/convert/docx';
import { ROOT_ID } from '@/types';

const convert = vi.hoisted(() => vi.fn());
vi.mock('@/ai/convert', () => ({ convertFileWithClaude: convert }));

const MB = 1024 * 1024;
const file = (name: string, body: string | Uint8Array) => new File([body as BlobPart], name);
const md = (title: string) => strToU8(`# ${title}\n\nText.`);

/** A zip whose directory says its entries unpack to these sizes, without the test having to make them. */
function claiming(entries: Record<string, Uint8Array>, sizes: Record<string, number>): Uint8Array {
  const zip = zipSync(entries, { level: 0 });
  const view = new DataView(zip.buffer);
  for (let i = 0; i + 46 < zip.length; i++) {
    if (view.getUint32(i, true) !== 0x02014b50) continue;
    const name = new TextDecoder().decode(zip.subarray(i + 46, i + 46 + view.getUint16(i + 28, true)));
    if (sizes[name]) view.setUint32(i + 24, sizes[name], true);
  }
  return zip;
}

beforeEach(async () => {
  await Promise.all([db.folders.clear(), db.docs.clear()]);
  convert.mockReset();
});

describe('zips', () => {
  it('leave out what is too large once unpacked, and say so', async () => {
    const names = Array.from({ length: 16 }, (_, i) => `n${String(i).padStart(2, '0')}.md`);
    const zip = claiming(Object.fromEntries([...names.map((n) => [n, md(n)]), ['big.json', strToU8('{}')]]), { ...Object.fromEntries(names.map((n) => [n, 14 * MB])), 'big.json': 51 * MB });
    const res = await importFiles([file('pile.zip', zip)], { folderId: ROOT_ID });
    expect(res.created).toHaveLength(14); // 14 × 14 MB fit in 200 MB
    expect(res.skipped).toEqual([{ name: 'pile.zip', reason: '3 files are too large once unpacked. Unpack the zip and import them in smaller groups.' }]);
  });

  it('keep folders, joining what is nested past any real folder tree', async () => {
    const deep = `${Array.from({ length: 90 }, (_, i) => `d${i}`).join('/')}/x.md`;
    const res = await importFiles([file('deep.zip', zipSync({ [deep]: md('Deep'), 'a/b/y.md': md('Y') }))], { folderId: ROOT_ID });
    expect(res.created).toHaveLength(2);
    expect((await db.folders.toArray()).filter((f) => /^d\d+$/.test(f.name))).toHaveLength(64);
    const y = res.created.find((d) => d.title === 'Y')!;
    expect((await db.folders.get(y.folderId))?.name).toBe('b');
  });

  it('do not make a Word file that unpacks to too much', () => {
    const parts = { 'word/document.xml': strToU8('<x/>'), 'word/styles.xml': strToU8('<x/>') };
    expect(() => docxToMarkdown(claiming(parts, { 'word/document.xml': 70 * MB, 'word/styles.xml': 70 * MB }))).toThrow(/too large once unpacked/);
  });
});

describe('saving', () => {
  it('goes on with the other files when one can’t be saved', async () => {
    const add = db.docs.add.bind(db.docs);
    const spy = vi.spyOn(db.docs, 'add').mockImplementation(((d: { title: string }) => (d.title === 'Bad' ? Promise.reject(new Error('odd')) : add(d as never))) as never);
    const res = await importFiles([file('z.zip', zipSync({ 'a.md': md('Good'), 'b.md': md('Bad'), 'c.md': md('Fine') }))], { folderId: ROOT_ID });
    spy.mockRestore();
    expect(res.created.map((d) => d.title)).toEqual(['Good', 'Fine']);
    expect(res.skipped.map((s) => s.name)).toEqual(['z.zip › b.md']);
  });

  it('stops when the device is full, keeping what was saved and naming the rest', async () => {
    const add = db.docs.add.bind(db.docs);
    let room = 1;
    const spy = vi.spyOn(db.docs, 'add').mockImplementation(((d: unknown) => (room-- > 0 ? add(d as never) : Promise.reject(Object.assign(new Error('full'), { name: 'QuotaExceededError' })))) as never);
    const res = await importFiles([file('z.zip', zipSync({ 'a.md': md('A'), 'b.md': md('B'), 'c.md': md('C') })), file('d.md', md('D'))], { folderId: ROOT_ID });
    expect(spy).toHaveBeenCalledTimes(3);
    spy.mockRestore();
    expect(res.created.map((d) => d.title)).toEqual(['A']);
    expect(res.skipped.map((s) => s.name)).toEqual(['z.zip › b.md', 'z.zip › c.md', 'd.md']);
    for (const s of res.skipped) expect(s.reason).toMatch(/^This device is out of storage space\. Nothing more can be saved/);
  });

  it('uses the top level when the folder is deleted while Claude reads a PDF', async () => {
    const f = await createFolder({ name: 'Target' });
    convert.mockImplementation(async () => {
      await trashFolder(f.id);
      return { title: 'From PDF', content: 'Text' };
    });
    const res = await importFiles([file('p.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46]))], { folderId: f.id, useAI: true });
    expect(res.created.map((d) => [d.title, d.folderId])).toEqual([['From PDF', ROOT_ID]]);
  });
});
