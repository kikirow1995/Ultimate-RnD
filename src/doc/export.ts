// STUB — to be replaced by the document-renderer agent (B1). Keep the export names and signatures.
import type { Doc } from '@/types';

/** Markdown file: title, subtitle, summary, takeaways, body and a numbered source list. */
export function exportMarkdown(doc: Doc): string {
  return `# ${doc.title}\n\n${doc.content}`;
}

/**
 * A standalone, offline HTML file: inlined CSS, charts pre-rendered to SVG (ECharts SSR),
 * Mermaid diagrams as SVG, interactive blocks rendered in their static form, sources list.
 */
export async function exportHtml(doc: Doc, opts?: { theme?: 'light' | 'dark' }): Promise<string> {
  void opts;
  return `<!doctype html><title>${doc.title}</title><pre>${doc.content}</pre>`;
}

/** The document as JSON (the same shape the backup format uses for one doc). */
export function exportJson(doc: Doc): string {
  return JSON.stringify({ format: 'ultimate-rnd/doc', version: 1, doc }, null, 2);
}

/** File-name-safe base name for exports. */
export function exportFileBase(doc: Doc): string {
  return doc.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'document';
}
