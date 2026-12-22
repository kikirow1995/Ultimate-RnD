/** What kind of file the importer is looking at, and how to read its text. */

export type ImportKind = 'markdown' | 'text' | 'html' | 'json' | 'docx' | 'csv' | 'xlsx' | 'pdf' | 'zip';

export type KindResult = { kind: ImportKind } | { kind: 'unsupported'; reason: string };

const BY_EXT: Record<string, ImportKind> = {
  md: 'markdown',
  markdown: 'markdown',
  mdown: 'markdown',
  mkd: 'markdown',
  mdx: 'markdown',
  txt: 'text',
  text: 'text',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  json: 'json',
  docx: 'docx',
  csv: 'csv',
  tsv: 'csv',
  tab: 'csv',
  xlsx: 'xlsx',
  xlsm: 'xlsx',
  pdf: 'pdf',
  zip: 'zip',
};

const BY_MIME: Record<string, ImportKind> = {
  'text/markdown': 'markdown',
  'text/x-markdown': 'markdown',
  'text/plain': 'text',
  'text/html': 'html',
  'application/xhtml+xml': 'html',
  'application/json': 'json',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/csv': 'csv',
  'text/tab-separated-values': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
};

const MB = 1024 * 1024;
/** The largest file of each kind the importer takes. */
export const IMPORT_LIMITS: Record<ImportKind, number> = {
  markdown: 15 * MB,
  text: 15 * MB,
  html: 15 * MB,
  docx: 60 * MB,
  csv: 30 * MB,
  xlsx: 60 * MB,
  pdf: 23 * MB, // base64 grows it by a third; the API takes requests up to 32 MB
  json: 512 * MB,
  zip: 512 * MB,
};

/** Friendly explanations for common formats we can't read. */
const UNSUPPORTED: [RegExp, string][] = [
  [/^(doc|dot)$/, 'Older Word files (.doc) aren’t supported. Save it as .docx and import that.'],
  [/^(rtf|odt|pages|wpd)$/, 'Save or export this file as Word (.docx) or plain text, then import it.'],
  [/^(xls|xlsb|numbers|ods)$/, 'Save or export this spreadsheet as Excel (.xlsx) or CSV, then import it.'],
  [/^(pptx?|key|odp)$/, 'Presentations can’t be imported yet. Export it as PDF instead.'],
  [/^(png|jpe?g|gif|webp|heic|heif|bmp|tiff?|svg)$/, 'Images can’t be imported yet.'],
  [/^(mp3|m4a|wav|aac|ogg|mp4|mov|webm|mkv)$/, 'Audio and video can’t be imported.'],
  [/^(epub|mobi|azw3?)$/, 'E-books can’t be imported yet.'],
];

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
}

export function detectKind(file: { name: string; type?: string }): KindResult {
  const ext = extensionOf(file.name);
  const byExt = BY_EXT[ext];
  if (byExt) return { kind: byExt };
  const mime = (file.type ?? '').split(';')[0].trim().toLowerCase();
  const byMime = BY_MIME[mime];
  if (byMime) return { kind: byMime };
  for (const [re, reason] of UNSUPPORTED) if (re.test(ext)) return { kind: 'unsupported', reason };
  return { kind: 'unsupported', reason: 'This type of file can’t be imported. Try Markdown, text, HTML, Word, Excel, CSV or PDF.' };
}

/**
 * Decode text files the way people actually have them: UTF-8 (with or without BOM), UTF-16
 * with BOM, an HTML <meta charset>, or legacy Windows-1252 as a last resort.
 */
export function decodeText(bytes: Uint8Array, opts: { html?: boolean } = {}): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (opts.html) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
    const label = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head)?.[1]?.toLowerCase();
    if (label && label !== 'utf-8' && label !== 'utf8') {
      try {
        return new TextDecoder(label).decode(bytes);
      } catch {
        /* unknown label: fall through */
      }
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Read a Blob's bytes (FileReader fallback for older WebKit). */
export async function readBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error ?? new Error('Could not read the file'));
    r.readAsArrayBuffer(blob);
  });
}

/** Base64 of binary data, in chunks so big files don't overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

/** "1.2 MB" */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log(n) / Math.log(1024))));
  const v = n / 1024 ** i;
  if (i === 0) return `${Math.round(v)} bytes`;
  return `${v >= 100 || i === 1 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')} ${units[i]}`;
}
