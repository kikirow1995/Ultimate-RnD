/**
 * Export, share and print, for the document page and the library's menus. The exporter module
 * (charts rendered to SVG for HTML export) loads on demand and is warmed up when a document
 * opens.
 */
import type { Doc } from '@/types';
import { toast, useUI } from '@/stores/ui';
import { downloadBlob } from '@/lib/utils';
import { toPaper, toScreen } from '@/doc/blocks/parts/paper';
import { copyWithToast } from './dom';
import { HOSTED } from '@/lib/hosted';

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
    let saved: boolean;
    if (format === 'md') saved = await downloadBlob(new Blob([ex.exportMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
    else if (format === 'json') saved = await downloadBlob(new Blob([ex.exportJson(doc)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
    else {
      const html = await ex.exportHtml(doc);
      saved = await downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
    }
    if (saved) toast({ title: `Saved as ${FORMAT_LABEL[format]}`, description: `${base}.${format}`, tone: 'success' });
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

/** Shared last, so sharing it again (or a second tap after "Ready to share") starts at once. */
let prepared: { key: string; data: ShareData } | null = null;

/**
 * What to hand to the share sheet. The web page is best: it opens anywhere with its charts
 * and diagrams drawn. Where a browser won't share one it is the text, as the first kind of file it
 * accepts (Android takes .txt but not .md), or the summary when it takes no files at all.
 */
async function prepareShare(doc: Doc): Promise<ShareData> {
  const key = `${doc.id}:${doc.updatedAt}`;
  if (prepared?.key === key) return prepared.data;
  const ex = await loadExporter();
  const base = ex.exportFileBase(doc);
  const text = shareText(doc);
  const accepts = (file: File) => !!navigator.canShare?.({ files: [file] });
  const page = (html: string) => new File([html], `${base}.html`, { type: 'text/html' });
  let data: ShareData = { title: doc.title, text: [doc.title, text].filter(Boolean).join('\n\n') };
  if (accepts(page('<p>'))) {
    data = { title: doc.title, text, files: [page(await ex.exportHtml(doc, { theme: 'light' }))] };
  } else {
    const markdown = ex.exportMarkdown(doc);
    const file = [new File([markdown], `${base}.md`, { type: 'text/markdown' }), new File([markdown], `${base}.txt`, { type: 'text/plain' })].find(accepts);
    if (file) data = { title: doc.title, text, files: [file] };
  }
  prepared = { key, data };
  return data;
}

async function copyInstead(doc: Doc, why: string): Promise<void> {
  try {
    await copyWithToast((await loadExporter()).exportMarkdown(doc), 'Copied as Markdown', why);
  } catch (err) {
    fail('Couldn’t share the document', err);
  }
}

async function openShareSheet(doc: Doc, data: ShareData, fresh = false): Promise<void> {
  try {
    await navigator.share(data);
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'AbortError') return;
    // Drawing the charts took longer than a tap counts for: one more tap opens the share sheet.
    if (name === 'NotAllowedError' && !fresh) {
      toast({ title: 'Ready to share', description: doc.title, duration: 20_000, action: { label: 'Share', onClick: () => void openShareSheet(doc, data, true) } });
      return;
    }
    await copyInstead(doc, 'The share sheet didn’t open, so the document was copied instead.');
  }
}

export const canShare = (): boolean => !HOSTED && typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** The system share sheet with the document as a web page (or text); copies it where there is none. */
export async function shareDoc(doc: Doc): Promise<void> {
  if (!canShare()) return copyInstead(doc, 'Sharing isn’t available in this browser, so the document was copied instead.');
  let waiting = '';
  const slow = window.setTimeout(() => (waiting = toast({ title: 'Preparing to share…', description: doc.title, duration: 0 })), 600);
  let data: ShareData;
  try {
    data = await prepareShare(doc);
  } catch (err) {
    return fail('Couldn’t share the document', err);
  } finally {
    window.clearTimeout(slow);
    if (waiting) useUI.getState().dismissToast(waiting);
  }
  await openShareSheet(doc, data);
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Wait (within reason) until every block is drawn, in the colours for paper. */
async function drawn(): Promise<void> {
  for (let i = 0; i < 60 && document.querySelector('.urnd-prose [aria-busy="true"]'); i++) await wait(100);
}

let backToScreen = 0;

/** Print / Save as PDF: always light, with every chart, diagram and table row (see `paper.ts`). */
export async function printDoc(): Promise<void> {
  // Printing again straight away: the last print's timer must not take the paper look away from this one.
  window.clearTimeout(backToScreen);
  toPaper();
  // Let the menu or sheet that asked finish closing, too.
  await wait(250);
  await drawn();
  window.print();
  // `afterprint` brings the reader's theme back; browsers where it doesn't come get it a little later.
  backToScreen = window.setTimeout(() => {
    if (document.hasFocus()) toScreen();
  }, 1500);
}
