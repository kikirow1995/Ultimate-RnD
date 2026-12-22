/** Sharing a document: which file goes to the share sheet, and what happens when it won't open. And printing it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { printDoc, shareDoc } from '@/features/doc/lib/exporting';
import { useUI } from '@/stores/ui';
import type { Doc } from '@/types';

const CONTENT = '## Costs\n\nAbout £8,000 [1].\n\n```chart\n{"type":"bar","x":["2023","2024"],"series":[{"name":"Cost","data":[8,9]}]}\n```\n';
let n = 0;
/** A new document each time: the last one shared is kept ready. */
const doc = (): Doc =>
  ({ id: `d_${++n}`, title: 'Heat pumps', summary: 'They pay back [1].', takeaways: [], content: CONTENT, sources: [{ n: 1, url: 'https://example.com', title: 'A' }], tags: [], updatedAt: 1 }) as unknown as Doc;

const share = vi.fn<(data: ShareData) => Promise<void>>();
const copied = vi.fn<(text: string) => Promise<void>>();
const accept = (...types: string[]) => {
  Object.assign(navigator, { share, canShare: (d: ShareData) => !!d.files?.length && d.files.every((f) => types.includes(f.type)) });
};
const shared = async () => {
  const data = share.mock.calls[0][0];
  const file = data.files?.[0];
  return { data, name: file?.name, text: file ? await file.text() : undefined };
};
const toasts = () => useUI.getState().toasts;

beforeEach(() => {
  share.mockReset().mockResolvedValue(undefined);
  copied.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } });
  useUI.setState({ toasts: [] });
});
afterEach(() => {
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
});

describe('shareDoc', () => {
  it('shares the web page, with its chart drawn, where files of that kind are allowed', async () => {
    accept('text/html', 'text/plain');
    await shareDoc(doc());
    expect(share).toHaveBeenCalledTimes(1);
    const { data, name, text } = await shared();
    expect(name).toBe('Heat-pumps.html');
    expect(text).toContain('<svg');
    expect(text).not.toContain('```chart');
    expect(data).toMatchObject({ title: 'Heat pumps', text: 'They pay back.' });
  });

  it('falls back to a text file, then to the summary', async () => {
    accept('text/plain');
    await shareDoc(doc());
    expect((await shared()).name).toBe('Heat-pumps.txt');
    expect((await shared()).text).toContain('## Costs');
    share.mockClear();
    accept();
    await shareDoc(doc());
    expect(share.mock.calls[0][0]).toEqual({ title: 'Heat pumps', text: 'Heat pumps\n\nThey pay back.' });
  });

  it('asks for another tap when the first one has run out, then shares the same file', async () => {
    accept('text/html');
    share.mockRejectedValueOnce(new DOMException('Too late', 'NotAllowedError'));
    await shareDoc(doc());
    const ready = toasts().find((t) => t.title === 'Ready to share')!;
    expect(ready.action?.label).toBe('Share');
    ready.action!.onClick();
    await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(share.mock.calls[1][0]).toBe(share.mock.calls[0][0]);
    expect(copied).not.toHaveBeenCalled();
  });

  it('says nothing after a cancelled share, and copies when the sheet fails or there is none', async () => {
    accept('text/html');
    share.mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'));
    await shareDoc(doc());
    expect(toasts()).toEqual([]);
    share.mockRejectedValueOnce(new DOMException('No', 'DataError'));
    await shareDoc(doc());
    expect(copied).toHaveBeenCalledTimes(1);
    delete (navigator as { share?: unknown }).share;
    await shareDoc(doc());
    expect(copied).toHaveBeenCalledTimes(2);
    expect(copied.mock.calls[1][0]).toContain('# Heat pumps');
  });
});

describe('printDoc', () => {
  it('prints on light paper every time, also straight after another print', async () => {
    vi.useFakeTimers();
    const root = document.documentElement;
    root.dataset.theme = 'dark';
    const printed: (string | undefined)[] = [];
    vi.stubGlobal('print', () => void printed.push(root.dataset.theme));
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    try {
      const first = printDoc();
      await vi.advanceTimersByTimeAsync(300);
      await first;
      window.dispatchEvent(new Event('afterprint'));
      expect(root.dataset.theme).toBe('dark');
      // Again, so that the first print's timer runs out while this one gets ready.
      await vi.advanceTimersByTimeAsync(1350);
      const second = printDoc();
      await vi.advanceTimersByTimeAsync(300);
      await second;
      expect(printed).toEqual(['light', 'light']);
      // No `afterprint` this time: the reader's theme comes back by itself.
      await vi.advanceTimersByTimeAsync(1600);
      expect(root.dataset.theme).toBe('dark');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      delete root.dataset.theme;
    }
  });
});
