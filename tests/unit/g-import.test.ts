import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { db } from '@/db/db';
import { ROOT_ID, type Doc } from '@/types';
import { IMPORT_CANCELLED, PDF_NEEDS_AI, importFiles } from '@/features/data/importFiles';
import { detectKind, decodeText } from '@/features/data/fileKinds';

const convert = vi.hoisted(() => vi.fn());
vi.mock('@/ai/convert', () => ({ convertFileWithClaude: convert }));

const file = (name: string, body: string | Uint8Array, type = '', lastModified = Date.UTC(2025, 5, 1)) =>
  new File([typeof body === 'string' ? body : (body as BlobPart)], name, { type, lastModified });

function docx(title: string, body: string): Uint8Array {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (t: string, style?: string) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${t}</w:t></w:r></w:p>`;
  return zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${p(title, 'Heading1')}${p(body)}</w:body></w:document>`),
    'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles ${W}><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`),
  });
}

beforeEach(async () => {
  await Promise.all([db.folders.clear(), db.docs.clear()]);
  convert.mockReset();
});

describe('detectKind', () => {
  it('detects by extension, then MIME type, with friendly reasons otherwise', () => {
    expect(detectKind({ name: 'a.MD' })).toEqual({ kind: 'markdown' });
    expect(detectKind({ name: 'noext', type: 'text/html; charset=utf-8' })).toEqual({ kind: 'html' });
    expect(detectKind({ name: 'old.doc' })).toMatchObject({ kind: 'unsupported', reason: expect.stringMatching(/\.docx/) });
    expect(detectKind({ name: 'pic.png', type: 'image/png' })).toMatchObject({ kind: 'unsupported' });
  });

  it('decodes UTF-8, UTF-16 and legacy text', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe('hi');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00]))).toBe('hi');
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
  });
});

describe('importFiles', () => {
  it('imports Markdown, text, HTML and Word files as imported documents', async () => {
    const progress: [number, number, string][] = [];
    const res = await importFiles(
      [
        file('notes.md', '# Heat pumps\n\nThey move heat.'),
        file('plain_notes.txt', 'Just a line of text.\n\nAnother.'),
        file('page.html', '<html><head><title>Page</title></head><body><h1>Wind</h1><p>Turbines <b>spin</b>.</p></body></html>'),
        file('report.docx', docx('Batteries', 'Cheaper every year.')),
      ],
      { folderId: ROOT_ID, onProgress: (d, t, n) => progress.push([d, t, n]) },
    );
    expect(res.skipped).toEqual([]);
    expect(res.created.map((d) => d.title)).toEqual(['Heat pumps', 'plain notes', 'Wind', 'Batteries']);
    expect(res.created.every((d) => d.kind === 'imported' && d.folderId === ROOT_ID)).toBe(true);
    expect(res.created[0].content).toBe('They move heat.');
    expect(res.created[2].content).toBe('Turbines **spin**.');
    expect(res.created[3].content).toBe('Cheaper every year.');
    expect(res.created[0].createdAt).toBe(Date.UTC(2025, 5, 1));
    expect(await db.docs.count()).toBe(4);
    expect(progress[0]).toEqual([0, 4, 'notes.md']);
    expect(progress.at(-1)).toEqual([4, 4, '']);
  });

  it('skips PDFs without Claude, with the reason', async () => {
    const res = await importFiles([file('paper.pdf', '%PDF-1.7', 'application/pdf')], { folderId: ROOT_ID });
    expect(res.created).toEqual([]);
    expect(res.skipped).toEqual([{ name: 'paper.pdf', reason: PDF_NEEDS_AI }]);
    expect(convert).not.toHaveBeenCalled();
  });

  it('converts PDFs with Claude when allowed', async () => {
    convert.mockResolvedValue({ title: 'The Paper', summary: 'About things', tags: ['science'], content: '## Findings\n\nThings.' });
    const res = await importFiles([file('paper.pdf', '%PDF-1.7', 'application/pdf')], { folderId: ROOT_ID, useAI: true });
    expect(res.skipped).toEqual([]);
    expect(res.created[0]).toMatchObject({ title: 'The Paper', summary: 'About things', tags: ['science'], kind: 'imported', emoji: '📕' });
    const arg = convert.mock.calls[0][0] as { name: string; mediaType: string; base64: string };
    expect(arg).toMatchObject({ name: 'paper.pdf', mediaType: 'application/pdf' });
    expect(atob(arg.base64)).toBe('%PDF-1.7');
  });

  it('turns a Claude failure into a friendly skip reason instead of throwing', async () => {
    convert.mockRejectedValue(new Error('not implemented'));
    const res = await importFiles([file('paper.pdf', '%PDF', 'application/pdf'), file('ok.md', '# OK')], { folderId: ROOT_ID, useAI: true });
    expect(res.created.map((d) => d.title)).toEqual(['OK']);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0].name).toBe('paper.pdf');
    expect(res.skipped[0].reason.length).toBeGreaterThan(5);
  });

  it('skips unsupported and empty files with reasons', async () => {
    const res = await importFiles([file('photo.jpg', 'x', 'image/jpeg'), file('empty.txt', '   \n'), file('old.doc', 'x')], { folderId: ROOT_ID });
    expect(res.created).toEqual([]);
    expect(res.skipped.map((s) => s.name)).toEqual(['photo.jpg', 'empty.txt', 'old.doc']);
    expect(res.skipped[0].reason).toMatch(/Images/);
    expect(res.skipped[1].reason).toMatch(/empty/);
  });

  it('restores a document exported by the app (JSON), keeping its kind', async () => {
    const exported = { format: 'ultimate-rnd/doc', version: 1, doc: { id: 'd_orig', folderId: 'f_x', title: 'Exported', content: 'Body', kind: 'research', tags: ['a'], sources: [{ n: 1, url: 'https://a.b', title: 'A' }], favorite: true, createdAt: 5, updatedAt: 6 } };
    const res = await importFiles([file('exported.json', JSON.stringify(exported), 'application/json')], { folderId: ROOT_ID });
    const d = res.created[0];
    expect(d).toMatchObject({ title: 'Exported', content: 'Body', kind: 'research', tags: ['a'], folderId: ROOT_ID, favorite: false });
    expect(d.id).not.toBe('d_orig');
    expect(d.sources).toHaveLength(1);
  });

  it('merges a backup JSON', async () => {
    const backup = {
      format: 'ultimate-rnd/backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      folders: [{ id: 'f_b', parentId: ROOT_ID, name: 'From backup', createdAt: 1, updatedAt: 1 }],
      docs: [{ id: 'd_b', folderId: 'f_b', title: 'Backed up', content: 'x', tags: [], sources: [], status: 'ready', kind: 'note', createdAt: 1, updatedAt: 1 }],
    };
    const res = await importFiles([file('library.json', JSON.stringify(backup))], { folderId: ROOT_ID });
    expect(res.created.map((d) => d.id)).toEqual(['d_b']);
    expect(await db.folders.get('f_b')).toBeTruthy();
  });

  it('rejects other JSON with a reason', async () => {
    const res = await importFiles([file('data.json', '{"a":1}'), file('bad.json', '{nope')], { folderId: ROOT_ID });
    expect(res.created).toEqual([]);
    expect(res.skipped.map((s) => s.reason)).toEqual([expect.stringMatching(/isn’t a document or backup/), expect.stringMatching(/damaged/)]);
  });

  it('imports a zip of documents into matching folders', async () => {
    const zip = zipSync({
      'Notes/Energy/solar.md': strToU8('# Solar\n\nSunny.'),
      'Notes/wind.txt': strToU8('Wind facts'),
      'Notes/image.png': new Uint8Array([1, 2, 3]),
      '__MACOSX/Notes/._solar.md': strToU8('junk'),
      'Notes/.DS_Store': strToU8('junk'),
    });
    const res = await importFiles([file('archive.zip', zip, 'application/zip')], { folderId: ROOT_ID });
    expect(res.created.map((d) => d.title).sort()).toEqual(['Solar', 'wind']);
    const solar = res.created.find((d) => d.title === 'Solar') as Doc;
    const energy = await db.folders.get(solar.folderId);
    expect(energy?.name).toBe('Energy');
    const notes = await db.folders.get(energy!.parentId);
    expect(notes).toMatchObject({ name: 'Notes', parentId: ROOT_ID });
    expect(res.created.find((d) => d.title === 'wind')?.folderId).toBe(notes!.id);
    expect(res.skipped).toEqual([{ name: 'archive.zip', reason: expect.stringMatching(/1 other file was left out/) }]);
  });

  it('imports into the chosen folder, or the top level when it no longer exists', async () => {
    await db.folders.put({ id: 'f_live', parentId: ROOT_ID, name: 'Live', createdAt: 1, updatedAt: 1, deletedAt: null });
    const a = await importFiles([file('a.md', '# A')], { folderId: 'f_live' });
    expect(a.created[0].folderId).toBe('f_live');
    const b = await importFiles([file('b.md', '# B')], { folderId: 'f_gone' });
    expect(b.created[0].folderId).toBe(ROOT_ID);
    // A caller without a folder (plain JavaScript, or a null target) lands in the library root too.
    const c = await importFiles([file('c.md', '# C')], { folderId: undefined as unknown as string });
    expect(c.created[0].folderId).toBe(ROOT_ID);
  });

  it('stops when cancelled and reports the rest as skipped', async () => {
    const ctrl = new AbortController();
    const res = await importFiles([file('1.md', '# One'), file('2.md', '# Two'), file('3.md', '# Three')], {
      folderId: ROOT_ID,
      signal: ctrl.signal,
      onProgress: (done) => {
        if (done === 1) ctrl.abort();
      },
    });
    expect(res.created.map((d) => d.title)).toEqual(['One', 'Two']);
    expect(res.skipped).toEqual([{ name: '3.md', reason: IMPORT_CANCELLED }]);
  });
});
