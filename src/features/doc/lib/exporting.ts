/**
 * Export, share and print for the document page. The exporter module (charts rendered to
 * SVG for HTML export) loads on demand and is warmed up when a document opens, so sharing
 * still happens inside the tap that asked for it.
 */
import type { Doc } from '@/types';
import { toast } from '@/stores/ui';
import { downloadBlob } from '@/lib/utils';
import { copyWithToast } from './dom';

type ExportModule = typeof import('@/doc/export');

let loading: Promise<ExportModule> | null = null;

/** Load (once) the document exporter. */
export function loadExporter(): Promise<ExportModule> {
  loading ??= import('@/doc/export').catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

export type ExportFormat = 'md' | 'html' | 'json';

const FORMAT_LABEL: Record<ExportFormat, string> = { md: 'Markdown', html: 'web page', json: 'JSON' };

function fail(title: string, err: unknown) {
  console.error(`[doc] ${title}`, err);
  toast({ title, description: 'Please try again.', tone: 'danger' });
}

export async function downloadDoc(doc: Doc, format: ExportFormat): Promise<void> {
  try {
    const ex = await loadExporter();
    const base = ex.exportFileBase(doc);
    if (format === 'md') downloadBlob(new Blob([ex.exportMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
    else if (format === 'json') downloadBlob(new Blob([ex.exportJson(doc)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
    else {
      const html = await ex.exportHtml(doc);
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
    }
    toast({ title: `Saved as ${FORMAT_LABEL[format]}`, description: `${base}.${format}`, tone: 'success' });
  } catch (err) {
    fail(`Couldn’t export as ${FORMAT_LABEL[format]}`, err);
  }
}

export async function copyAsMarkdown(doc: Doc): Promise<void> {
  try {
    const ex = await loadExporter();
    await copyWithToast(ex.exportMarkdown(doc), 'Copied as Markdown');
  } catch (err) {
    fail('Couldn’t copy the document', err);
  }
}

/** The short text that goes with a share: summary and takeaways. */
export function shareText(doc: Pick<Doc, 'summary' | 'takeaways'>): string {
  const strip = (s: string) => s.replace(/\s*\[\d[\d,\s–-]*\]/g, '').trim();
  return [doc.summary ? strip(doc.summary) : '', ...(doc.takeaways ?? []).map((t) => `• ${strip(t)}`)].filter(Boolean).join('\n');
}

/** System share sheet (with the document as a .md file where supported); copies it otherwise. */
export async function shareDoc(doc: Doc): Promise<void> {
  let markdown = '';
  try {
    const ex = await loadExporter();
    markdown = ex.exportMarkdown(doc);
    const text = shareText(doc);
    if (typeof navigator.share === 'function') {
      const file = new File([markdown], `${ex.exportFileBase(doc)}.md`, { type: 'text/markdown' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ title: doc.title, text, files: [file] });
      else await navigator.share({ title: doc.title, text: [doc.title, text].filter(Boolean).join('\n\n') });
      return;
    }
    await copyWithToast(markdown, 'Copied as Markdown', 'Sharing isn’t available in this browser, so the document was copied instead.');
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'AbortError') return;
    if (markdown) await copyWithToast(markdown, 'Copied as Markdown', 'The share sheet didn’t open, so the document was copied instead.');
    else fail('Couldn’t share the document', err);
  }
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * Print / Save as PDF. Charts are drawn with the light theme for paper, then the reader's
 * theme comes back when the print dialog closes.
 */
export async function printDoc(): Promise<void> {
  const html = document.documentElement;
  const theme = html.dataset.theme;
  if (theme !== 'light') html.dataset.theme = 'light';
  // Let the menu or sheet that asked finish closing, and charts and diagrams redraw in their light colours.
  await wait(theme !== 'light' ? 450 : 250);
  const restore = () => {
    window.removeEventListener('afterprint', restore);
    if (theme && html.dataset.theme === 'light') html.dataset.theme = theme;
  };
  window.addEventListener('afterprint', restore);
  window.print();
  // Browsers without afterprint (or with a non-blocking print()) restore on the next interaction.
  window.setTimeout(() => {
    if (document.hasFocus()) restore();
  }, 1500);
}
