/** File helpers for the importer: what each file is, sizes, de-duplication and PDF cost. */
import { detectKind, formatBytes, IMPORT_LIMITS, type ImportKind } from '@/features/data/fileKinds';
import { HOSTED } from '@/lib/hosted';

export { formatBytes };

export type FileKind = ImportKind | 'unsupported';

export const KIND_LABELS: Record<FileKind, string> = {
  markdown: 'Markdown',
  text: 'Text',
  html: 'Web page',
  json: 'JSON',
  docx: 'Word',
  csv: 'Table',
  xlsx: 'Excel',
  pdf: 'PDF',
  zip: 'Zip archive',
  unsupported: 'Not supported',
};

export interface FileInfo {
  kind: FileKind;
  /** Why the file will be skipped. */
  problem?: string;
}

/** What a picked file is and whether it can be imported with the current options. */
export function describeFile(file: Pick<File, 'name' | 'type'> & { size?: number }, opts: { pdfWithClaude: boolean }): FileInfo {
  const k = detectKind(file);
  if (k.kind === 'unsupported') return { kind: 'unsupported', problem: k.reason };
  // Said up front, rather than only after the import ran.
  if ((file.size ?? 0) > IMPORT_LIMITS[k.kind]) return { kind: k.kind, problem: `This file is too big to import (over ${formatBytes(IMPORT_LIMITS[k.kind])}).` };
  if (k.kind === 'pdf' && !opts.pdfWithClaude) return { kind: 'pdf', problem: HOSTED ? 'PDFs can’t be imported here. Save it as Word or text first.' : 'Turn on “Use Claude for PDFs” to import this.' };
  return { kind: k.kind };
}

/** Stable identity for a picked file (the same file picked twice is listed once). */
export const fileId = (f: Pick<File, 'name' | 'size' | 'lastModified'>): string => `${f.name}:${f.size}:${f.lastModified}`;

export function mergeFiles(existing: readonly File[], incoming: readonly File[]): File[] {
  const seen = new Set(existing.map(fileId));
  const out = [...existing];
  for (const f of incoming) {
    const id = fileId(f);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(f);
  }
  return out;
}

/** Rough PDF page count from the file size when the page count is unknown (~100 KB/page). */
export const estimatePdfPages = (bytes: number): number => Math.max(1, Math.round(bytes / 100_000));

/**
 * Estimated cost of converting PDFs with Claude: each page is read as text plus an image
 * (~2,300 input tokens) and rewritten as Markdown (~700 output tokens).
 */
export function estimatePdfCost(pages: number, price: { inputPrice: number; outputPrice: number }): number {
  return (pages * (2300 * price.inputPrice + 700 * price.outputPrice)) / 1_000_000;
}

/** Skipped files grouped by reason, so "Import cancelled" × 20 reads as one line. */
/** Skip reasons come from several modules: keep them short, friendly and capitalised. */
export function friendlySkipReason(reason: string): string {
  const r = reason.trim();
  if (!r || /not implemented/i.test(r)) return 'This kind of file can’t be read in this version yet.';
  return r[0].toUpperCase() + r.slice(1);
}

export function groupSkipped(skipped: readonly { name: string; reason: string }[]): { reason: string; names: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const s of skipped) {
    const reason = friendlySkipReason(s.reason);
    const list = groups.get(reason);
    if (list) list.push(s.name);
    else groups.set(reason, [s.name]);
  }
  return [...groups].map(([reason, names]) => ({ reason, names }));
}

/** "report.pdf", "a.md, b.md" or "a.md and 4 more" */
export function namesLabel(names: readonly string[]): string {
  if (names.length <= 2) return names.join(', ');
  return `${names[0]} and ${names.length - 1} more`;
}
