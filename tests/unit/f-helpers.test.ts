import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareText } from '@/features/doc/lib/exporting';
import { onSourceRequest, requestSource } from '@/features/doc/lib/sourceJump';
import { clearDraft, pruneDrafts, readDraft } from '@/features/doc/edit/useDraft';

describe('shareText', () => {
  it('shares the summary and takeaways without citation marks', () => {
    expect(
      shareText({
        summary: 'Heat pumps are cheaper to run [1, 2].',
        takeaways: ['Bills fall by a third [3]', 'Grants cover most installs [4–6].'],
      }),
    ).toBe('Heat pumps are cheaper to run.\n• Bills fall by a third\n• Grants cover most installs.');
  });

  it('is empty for a document without either', () => {
    expect(shareText({})).toBe('');
  });
});

describe('source jumps', () => {
  it('tells every listener which source and where the reader was', () => {
    const seen = vi.fn();
    const stop = onSourceRequest(seen);
    window.scrollTo(0, 0);
    requestSource(3);
    expect(seen).toHaveBeenCalledWith({ n: 3, fromY: window.scrollY });
    stop();
    requestSource(4);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('editor drafts', () => {
  afterEach(() => localStorage.clear());

  it('reads back a stored draft and clears it', () => {
    localStorage.setItem('urnd-doc-draft:d1', JSON.stringify({ title: 'T', content: 'Body', at: 5 }));
    expect(readDraft('d1')).toEqual({ title: 'T', content: 'Body', at: 5 });
    clearDraft('d1');
    expect(readDraft('d1')).toBeNull();
  });

  it('ignores broken or incomplete drafts', () => {
    localStorage.setItem('urnd-doc-draft:d2', '{not json');
    expect(readDraft('d2')).toBeNull();
    localStorage.setItem('urnd-doc-draft:d3', JSON.stringify({ title: 'Only a title' }));
    expect(readDraft('d3')).toBeNull();
    expect(readDraft('missing')).toBeNull();
  });

  it('clears what is left of deleted documents, but not at once, and never an existing one', async () => {
    const DAY = 86_400_000;
    const now = 100 * DAY;
    const put = (id: string, at: number) => localStorage.setItem(`urnd-doc-draft:${id}`, JSON.stringify({ title: id, content: 'Text', at }));
    put('live', now - 90 * DAY);
    put('gone', now - 8 * DAY);
    put('just-gone', now - DAY);
    localStorage.setItem('urnd-doc-draft:broken', '{');
    localStorage.setItem('urnd-settings', '{}');
    await pruneDrafts(async () => new Set(['live']), now);
    expect(Object.keys(localStorage).sort()).toEqual(['urnd-doc-draft:just-gone', 'urnd-doc-draft:live', 'urnd-settings']);
  });
});
