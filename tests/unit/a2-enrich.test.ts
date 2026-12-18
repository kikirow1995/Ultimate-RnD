import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));

import { callStructured } from '@/ai/call';
import { NoApiKeyError, OutputFormatError } from '@/ai/client';
import { enrichDocs } from '@/ai/enrich';
import { isGenericTitle, isPlaceholderEmoji } from '@/ai/features/enrich/titles';
import type { EnrichEntry } from '@/ai/features/enrich/prompt';
import { db } from '@/db/db';
import { doc, resetDb, result } from './a2-fixtures';

const structured = vi.mocked(callStructured);
type StructuredOptions = Parameters<typeof callStructured>[0];

const LONG = 'The committee reviewed the quarterly budget and agreed to cut travel spending. '.repeat(60);
const SHORT = 'A short note about grid batteries and how storage costs fell sharply in 2025.';

/** Answer every batch: one entry per <document ref> in the prompt. */
function answer(make: (ref: string, title: string) => Partial<EnrichEntry> = () => ({})) {
  structured.mockImplementation((async (opts: StructuredOptions) => {
    const prompt = String(opts.messages[0].content);
    const docs = [...prompt.matchAll(/<document ref="(D\d+)">\nCurrent title: (.*)/g)].map((m) => ({ ref: m[1], title: m[2] }));
    const data = {
      docs: docs.map((d) => ({
        ref: d.ref,
        title: `Findings on ${d.title}`,
        emoji: '🔋',
        subtitle: 'What the text covers',
        summary: 'It explains the main points.',
        tags: ['Energy', 'storage', 'energy'],
        takeaways: ['First point.', 'Second point.'],
        ...make(d.ref, d.title),
      })),
    };
    return { data, result: result(JSON.stringify(data)) };
  }) as never);
}

const docsIn = (opts: StructuredOptions) => [...String(opts.messages[0].content).matchAll(/<document ref=/g)].length;

beforeEach(async () => {
  await resetDb();
  structured.mockReset();
});

describe('isGenericTitle', () => {
  it.each([
    'Untitled',
    'Untitled note',
    'Untitled 3',
    'New document (2)',
    'Notes',
    'copy of Notes',
    'IMG 2045',
    'scan 2024-03-01',
    'Screenshot 2024-05-01 at 10.22.33',
    'PXL 20240101 123456',
    'report_v2.pdf',
    'my report final',
    'notes v2',
    '2024-03-01',
    '',
  ])('treats %j as a placeholder', (title) => {
    expect(isGenericTitle(title)).toBe(true);
  });

  it.each(['Quarterly budget review', 'Scan of the lease agreement', 'Grid batteries in 2026', 'Budget 2024-2025', 'Notes on Kant'])(
    'keeps %j',
    (title) => {
      expect(isGenericTitle(title)).toBe(false);
    },
  );

  it('knows the default emojis', () => {
    expect(isPlaceholderEmoji(undefined)).toBe(true);
    expect(isPlaceholderEmoji('📝')).toBe(true);
    expect(isPlaceholderEmoji('🚀')).toBe(false);
  });
});

describe('enrichDocs', () => {
  it('sends at most eight documents per call and reports progress', async () => {
    const ids = Array.from({ length: 19 }, (_, i) => `d${i}`);
    await db.docs.bulkAdd(ids.map((id) => doc(id, 'root', { title: 'Untitled note', content: SHORT })));
    answer();
    const progress: [number, number][] = [];
    await enrichDocs(ids, { onProgress: (done, total) => progress.push([done, total]) });

    expect(structured.mock.calls.map(([o]) => docsIn(o)).sort((a, b) => a - b)).toEqual([3, 8, 8]);
    for (const [o] of structured.mock.calls) expect(o).toMatchObject({ kind: 'finalize', effort: 'low', schemaName: 'document_metadata' });
    expect(progress[0]).toEqual([0, 19]);
    expect(progress[progress.length - 1]).toEqual([19, 19]);
    expect((await db.docs.get('d5'))?.title).toBe('Findings on Untitled note');
  });

  it('skips documents that need nothing, or have no text to go on', async () => {
    await db.docs.bulkAdd([
      doc('done', 'root', { title: 'Grid storage', emoji: '🔋', subtitle: 'S', summary: 'Already.', tags: ['energy'], content: SHORT }),
      doc('empty', 'root', { title: 'Untitled note', content: '' }),
      doc('todo', 'root', { title: 'Untitled note', content: SHORT }),
      doc('trashed', 'root', { title: 'Untitled', content: SHORT, deletedAt: 5 }),
    ]);
    answer();
    const progress: [number, number][] = [];
    await enrichDocs(['done', 'empty', 'todo', 'todo', 'trashed', 'missing'], { onProgress: (d, t) => progress.push([d, t]) });
    expect(structured).toHaveBeenCalledTimes(1);
    expect(docsIn(structured.mock.calls[0][0])).toBe(1);
    expect(progress).toEqual([
      [2, 3],
      [3, 3],
    ]);
  });

  it('fills only missing fields, keeps chosen titles and merges tags', async () => {
    await db.docs.bulkAdd([
      doc('a', 'root', { title: 'Untitled note', emoji: '📝', tags: ['work'], content: SHORT }),
      doc('b', 'root', { title: 'Battery notes for Sam', emoji: '🚀', summary: 'Mine.', tags: [], content: LONG, wordCount: 800 }),
    ]);
    answer();
    await enrichDocs(['a', 'b']);
    const a = (await db.docs.get('a'))!;
    const b = (await db.docs.get('b'))!;

    expect(a).toMatchObject({ title: 'Findings on Untitled note', emoji: '🔋', subtitle: 'What the text covers', summary: 'It explains the main points.' });
    expect(a.tags).toEqual(['work', 'energy', 'storage']);
    expect(a.takeaways).toBeUndefined(); // short document
    expect(a.updatedAt).toBe(1); // saved without touching

    expect(b.title).toBe('Battery notes for Sam');
    expect(b.emoji).toBe('🚀');
    expect(b.summary).toBe('Mine.');
    expect(b.takeaways).toEqual(['First point.', 'Second point.']);
    const prompt = String(structured.mock.calls[0][0].messages[0].content);
    expect(prompt).toContain('Takeaways wanted: yes');
    expect(prompt).toContain('Takeaways wanted: no');
  });

  it('never replaces a title with a placeholder', async () => {
    await db.docs.add(doc('a', 'root', { title: 'IMG 2045', content: SHORT }));
    answer(() => ({ title: 'Untitled' }));
    await enrichDocs(['a']);
    expect((await db.docs.get('a'))?.title).toBe('IMG 2045');
  });

  it('replaces everything except tags when overwriting', async () => {
    await db.docs.add(doc('a', 'root', { title: 'Battery notes', emoji: '🚀', summary: 'Old.', subtitle: 'Old', tags: ['mine'], content: SHORT }));
    answer();
    await enrichDocs(['a'], { overwrite: true });
    const a = (await db.docs.get('a'))!;
    expect(a).toMatchObject({ title: 'Findings on Battery notes', emoji: '🔋', summary: 'It explains the main points.', subtitle: 'What the text covers' });
    expect(a.tags).toEqual(['mine', 'energy', 'storage']);
  });

  it('does not overwrite what a person typed while Claude was working', async () => {
    await db.docs.add(doc('a', 'root', { title: 'Untitled note', content: SHORT }));
    structured.mockImplementation((async () => {
      await db.docs.update('a', { title: 'Typed by hand', summary: 'Typed summary.' });
      const data = { docs: [{ ref: 'D1', title: 'Claude title', emoji: '🔋', subtitle: 'Sub', summary: 'Claude summary.', tags: [], takeaways: [] }] };
      return { data, result: result('{}') };
    }) as never);
    await enrichDocs(['a']);
    expect(await db.docs.get('a')).toMatchObject({ title: 'Typed by hand', summary: 'Typed summary.', subtitle: 'Sub' });
  });

  it('keeps going when one batch fails, and fails only when all do', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `d${i}`);
    await db.docs.bulkAdd(ids.map((id) => doc(id, 'root', { title: 'Untitled', content: SHORT })));
    answer();
    const ok = structured.getMockImplementation()!;
    structured.mockImplementationOnce(async () => {
      throw new OutputFormatError(['bad'], false);
    });
    structured.mockImplementation(ok);
    await expect(enrichDocs(ids)).resolves.toBeUndefined();
    const titles = (await db.docs.bulkGet(ids)).map((d) => d!.title);
    expect(titles.filter((t) => t === 'Untitled')).toHaveLength(8);

    structured.mockReset();
    structured.mockRejectedValue(new OutputFormatError(['bad'], false));
    await expect(enrichDocs(ids)).rejects.toBeInstanceOf(OutputFormatError);
  });

  it('stops at once when there is no API key', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `d${i}`);
    await db.docs.bulkAdd(ids.map((id) => doc(id, 'root', { title: 'Untitled', content: SHORT })));
    structured.mockRejectedValue(new NoApiKeyError());
    await expect(enrichDocs(ids)).rejects.toBeInstanceOf(NoApiKeyError);
    expect(structured.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('rejects when stopped', async () => {
    await db.docs.add(doc('a', 'root', { title: 'Untitled', content: SHORT }));
    const controller = new AbortController();
    structured.mockImplementation((async () => {
      controller.abort();
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }) as never);
    await expect(enrichDocs(['a'], { signal: controller.signal })).rejects.toThrow('aborted');
  });
});
