/**
 * Bring documents people already have into the library.
 *
 * Markdown, plain text, HTML, Word, Excel and CSV are converted on the device. PDFs are converted by
 * Claude when `useAI` is on. JSON exported by this app (one document, or a whole backup) is
 * restored as documents. A .zip of such files is imported with its folders recreated; a
 * backup .zip is merged.
 */
import { unzipSync } from 'fflate';
import { db } from '@/db/db';
import { createDoc, ensureFolderPath, liveFolderId } from '@/db/repo';
import { STORAGE_COPY, storageProblem } from '@/db/errors';
import type { Doc, ID } from '@/types';
import { BACKUP_FORMAT, parseBackup, safeJsonParse } from './backupFormat';
import { applyBackup, libraryJsonFromZip } from './backup';
import { decodeText, detectKind, formatBytes, IMPORT_LIMITS, readBytes, toBase64, type ImportKind } from './fileKinds';
import { parseMarkdownFile, textToMarkdown, titleFromFileName } from './convert/markdown';
import { htmlToMarkdown } from './convert/html';
import { DocxError, docxToMarkdown } from './convert/docx';
import { csvToMarkdown } from './convert/table';
import { XlsxError, xlsxToMarkdown } from './convert/xlsx';
import { HOSTED } from '@/lib/hosted';

/** accept= attribute for file inputs. */
export const IMPORT_ACCEPT =
  '.md,.markdown,.txt,.html,.htm,.json,.pdf,.docx,.xlsx,.csv,.tsv,.zip,text/markdown,text/plain,text/html,text/csv,text/tab-separated-values,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/zip';

export interface ImportResult {
  created: Doc[];
  skipped: { name: string; reason: string }[];
}

export const PDF_NEEDS_AI = HOSTED ? 'PDFs can’t be imported here. Save it as Word or text first.' : "PDFs need Claude to convert — turn on 'Use Claude for PDFs'";
export const IMPORT_CANCELLED = 'Import cancelled';

const LIMITS = IMPORT_LIMITS;
const MAX_ZIP_ENTRIES = 2000;
/** What a zip may take once unpacked: a small file can unpack to more than a device has memory for. */
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
const MAX_UNPACKED_JSON_BYTES = 50 * 1024 * 1024;
/** Folders in a zip nested deeper than this are joined into the last one. */
const MAX_ZIP_FOLDER_DEPTH = 64;

const EMOJI: Partial<Record<ImportKind, string>> = { markdown: '📝', text: '📄', html: '🌐', docx: '📘', csv: '📊', xlsx: '📊', pdf: '📕' };

/** A reason to skip a file, shown to the person as is. */
class Skip extends Error {}

interface DocDraft {
  /** The file it came from, for messages. */
  from: string;
  title: string;
  content: string;
  subtitle?: string;
  summary?: string;
  emoji?: string;
  tags?: string[];
  kind?: Doc['kind'];
  hue?: number;
  takeaways?: string[];
  sources?: Doc['sources'];
  notes?: string;
  meta?: Doc['meta'];
  /** When the original file was last changed (becomes createdAt). */
  createdAt?: number;
  /** Folder names below the target folder (from a zip's directories). */
  path?: string[];
}

interface Opts {
  folderId: ID;
  useAI?: boolean;
  signal?: AbortSignal;
  /** Name of the file (or archive entry) being worked on. */
  report: (name: string) => void;
}

interface Outcome {
  created: Doc[];
  skipped: ImportResult['skipped'];
}

/* ───────────── Converters ───────────── */

/** Files converted on the device. */
const CONVERT = {
  markdown: (b) => parseMarkdownFile(decodeText(b)),
  text: (b) => textToMarkdown(decodeText(b)),
  html: (b) => htmlToMarkdown(decodeText(b, { html: true })),
  docx: docxToMarkdown,
  csv: (b) => csvToMarkdown(decodeText(b)),
  xlsx: xlsxToMarkdown,
} satisfies Partial<Record<ImportKind, (bytes: Uint8Array) => Partial<DocDraft> & { content: string }>>;

function draftFromFile(kind: keyof typeof CONVERT, bytes: Uint8Array, name: string): DocDraft {
  const parsed: Partial<DocDraft> & { content: string } = CONVERT[kind](bytes);
  if (!parsed.content.trim() && !parsed.title) throw new Skip('This file is empty.');
  return {
    ...parsed,
    from: name,
    title: parsed.title?.trim() || titleFromFileName(name),
    emoji: parsed.emoji || EMOJI[kind],
  };
}

/** A document exported by this app ({ format: 'ultimate-rnd/doc', doc }) or a bare Doc object. */
function draftFromDocJson(raw: unknown, name: string): DocDraft | null {
  const doc = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!doc || typeof doc.title !== 'string' || typeof doc.content !== 'string') return null;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  const kind = doc.kind === 'research' || doc.kind === 'note' || doc.kind === 'imported' ? doc.kind : 'imported';
  const sources = Array.isArray(doc.sources)
    ? (doc.sources as unknown[]).filter((s): s is Doc['sources'][number] => !!s && typeof s === 'object' && typeof (s as { n?: unknown }).n === 'number' && typeof (s as { url?: unknown }).url === 'string')
    : [];
  return {
    from: name,
    title: doc.title.trim() || 'Untitled',
    content: doc.content,
    subtitle: str(doc.subtitle),
    summary: str(doc.summary),
    emoji: str(doc.emoji),
    tags: strings(doc.tags),
    takeaways: strings(doc.takeaways),
    hue: typeof doc.hue === 'number' ? doc.hue : undefined,
    notes: str(doc.notes),
    meta: doc.meta && typeof doc.meta === 'object' ? (doc.meta as Doc['meta']) : undefined,
    sources,
    // An app export keeps what it was (research, note…); anything else is "imported".
    kind,
    createdAt: typeof doc.createdAt === 'number' ? doc.createdAt : undefined,
  };
}

async function draftFromPdf(bytes: Uint8Array, name: string, opts: Opts): Promise<DocDraft> {
  if (!opts.useAI) throw new Skip(PDF_NEEDS_AI);
  if (bytes.length > LIMITS.pdf) throw new Skip(`This PDF is too big for Claude (over ${formatBytes(LIMITS.pdf)}).`);
  try {
    const { convertFileWithClaude } = await import('@/ai/convert');
    const res = await convertFileWithClaude({ name, mediaType: 'application/pdf', base64: toBase64(bytes) }, { signal: opts.signal });
    if (!res.content?.trim()) throw new Skip('Claude couldn’t find any text in this PDF.');
    return {
      from: name,
      title: res.title?.trim() || titleFromFileName(name),
      content: res.content,
      subtitle: res.subtitle,
      summary: res.summary,
      emoji: res.emoji || EMOJI.pdf,
      tags: res.tags,
    };
  } catch (err) {
    if (err instanceof Skip) throw err;
    if (opts.signal?.aborted || (err as Error)?.name === 'AbortError') throw new Skip(IMPORT_CANCELLED);
    const { describeError } = await import('@/ai/client');
    const friendly = describeError(err);
    throw new Skip(friendly.message || friendly.title);
  }
}

/* ───────────── Saving ───────────── */

/** Save documents one by one: a problem with one doesn't undo or stop the others. */
async function save(drafts: DocDraft[], folderId: ID): Promise<Outcome> {
  const out: Outcome = { created: [], skipped: [] };
  const now = Date.now();
  // Converting can take a while (PDFs), so the folder may have been deleted by now.
  const base = await liveFolderId(folderId);
  for (const [i, { from, path, createdAt, ...d }] of drafts.entries()) {
    try {
      const target = path?.length ? await ensureFolderPath(path.slice(0, MAX_ZIP_FOLDER_DEPTH), { parentId: base, createdBy: 'user' }) : base;
      out.created.push(
        await createDoc({
          ...d,
          kind: d.kind ?? 'imported',
          folderId: target,
          createdAt: createdAt && createdAt > 0 && createdAt < now ? createdAt : now,
          updatedAt: now,
        }),
      );
    } catch (err) {
      const reason = reasonFor(err);
      if (!storageProblem(err)) {
        out.skipped.push({ name: from, reason });
        continue;
      }
      // The rest won't fit either.
      out.skipped.push(...drafts.slice(i).map((x) => ({ name: x.from, reason })));
      break;
    }
  }
  return out;
}

async function mergeBackupJson(json: unknown): Promise<Doc[]> {
  const applied = await applyBackup(parseBackup(json), 'merge');
  const docs = await db.docs.bulkGet(applied.docIds);
  return docs.filter((d): d is Doc => !!d && !d.deletedAt);
}

/* ───────────── Per file ───────────── */

async function importJson(bytes: Uint8Array, name: string, opts: Opts): Promise<Outcome> {
  let json: unknown;
  try {
    json = safeJsonParse(decodeText(bytes));
  } catch {
    throw new Skip('This JSON file is damaged and can’t be read.');
  }
  const obj = json && typeof json === 'object' ? (json as { format?: unknown; doc?: unknown }) : {};
  if (obj.format === BACKUP_FORMAT) return { created: await mergeBackupJson(json), skipped: [] };
  const draft = draftFromDocJson(obj.format === 'ultimate-rnd/doc' ? obj.doc : json, name);
  if (!draft) throw new Skip('This JSON file isn’t a document or backup from Ultimate R&D.');
  return save([draft], opts.folderId);
}

async function importZip(bytes: Uint8Array, zipName: string, opts: Opts): Promise<Outcome> {
  const backupJson = libraryJsonFromZip(bytes);
  if (backupJson !== null) {
    let json: unknown;
    try {
      json = safeJsonParse(backupJson);
    } catch {
      throw new Skip('This backup is damaged and can’t be read.');
    }
    return { created: await mergeBackupJson(json), skipped: [] };
  }
  let ignored = 0;
  let tooBig = 0;
  let entries: Record<string, Uint8Array>;
  try {
    let count = 0;
    let unpacked = 0;
    entries = unzipSync(bytes, {
      filter: (f) => {
        const base = f.name.split('/').pop() ?? '';
        if (f.name.endsWith('/') || f.name.startsWith('__MACOSX/') || base.startsWith('.')) return false;
        const { kind } = detectKind({ name: base });
        if (kind === 'unsupported' || kind === 'zip' || count >= MAX_ZIP_ENTRIES) {
          ignored++;
          return false;
        }
        const limit = kind === 'json' ? MAX_UNPACKED_JSON_BYTES : LIMITS[kind];
        if (f.originalSize > limit || unpacked + f.originalSize > MAX_UNPACKED_BYTES) {
          tooBig++;
          return false;
        }
        count++;
        unpacked += f.originalSize;
        return true;
      },
    });
  } catch {
    throw new Skip('This zip file is damaged and can’t be opened.');
  }

  const drafts: DocDraft[] = [];
  const skipped: ImportResult['skipped'] = [];
  for (const [path, data] of Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))) {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop() ?? path;
    const label = `${zipName} › ${parts.length ? `${parts.join('/')}/` : ''}${name}`;
    if (opts.signal?.aborted) {
      skipped.push({ name: label, reason: IMPORT_CANCELLED });
      continue;
    }
    opts.report(label);
    try {
      const kind = detectKind({ name }).kind;
      if (kind === 'json') {
        const draft = draftFromDocJson((safeJsonParse(decodeText(data)) as { doc?: unknown })?.doc, label);
        if (!draft) throw new Skip('Only documents exported from Ultimate R&D can be imported from JSON.');
        drafts.push({ ...draft, path: parts });
      } else if (kind === 'pdf') {
        drafts.push({ ...(await draftFromPdf(data, name, opts)), from: label, path: parts });
      } else if (kind in CONVERT) {
        drafts.push({ ...draftFromFile(kind as keyof typeof CONVERT, data, name), from: label, path: parts });
      }
    } catch (err) {
      skipped.push({ name: label, reason: reasonFor(err) });
    }
  }
  const { created, skipped: unsaved } = await save(drafts, opts.folderId);
  skipped.push(...unsaved);
  if (tooBig) skipped.push({ name: zipName, reason: `${tooBig} ${tooBig === 1 ? 'file is' : 'files are'} too large once unpacked. Unpack the zip and import ${tooBig === 1 ? 'it' : 'them'} in smaller groups.` });
  if (ignored) skipped.push({ name: zipName, reason: `${ignored} other ${ignored === 1 ? 'file was' : 'files were'} left out (not a document type the app can read).` });
  if (!created.length && !skipped.length) throw new Skip('This zip has no documents the app can read.');
  return { created, skipped };
}

async function importOne(file: File, opts: Opts): Promise<Outcome> {
  const detected = detectKind(file);
  if (detected.kind === 'unsupported') throw new Skip(detected.reason);
  const kind = detected.kind;
  if (kind === 'pdf' && !opts.useAI) throw new Skip(PDF_NEEDS_AI);
  if (file.size > LIMITS[kind]) throw new Skip(`This file is too big to import (over ${formatBytes(LIMITS[kind])}).`);
  const bytes = await readBytes(file);
  switch (kind) {
    case 'json':
      return importJson(bytes, file.name, opts);
    case 'zip':
      return importZip(bytes, file.name, opts);
    case 'pdf':
      return save([{ ...(await draftFromPdf(bytes, file.name, opts)), createdAt: file.lastModified }], opts.folderId);
    default:
      return save([{ ...draftFromFile(kind, bytes, file.name), createdAt: file.lastModified }], opts.folderId);
  }
}

function reasonFor(err: unknown): string {
  if (err instanceof Skip || err instanceof DocxError || err instanceof XlsxError) return err.message;
  if (err instanceof Error && err.name === 'BackupError') return err.message;
  const storage = storageProblem(err);
  if (storage) return `${STORAGE_COPY[storage].title}. ${STORAGE_COPY[storage].message}`;
  return 'This file couldn’t be read. It may be damaged.';
}

/**
 * Turn files into documents in `folderId`. Everything but PDFs is converted locally;
 * PDFs are converted by Claude when `useAI` (otherwise skipped with a reason). JSON files
 * exported by this app (single doc or backup) are restored as documents.
 *
 * Cancelling (signal) stops after the current file; what was imported so far is returned and
 * the rest are listed as skipped with the reason "Import cancelled".
 */
export async function importFiles(
  files: File[],
  opts: { folderId: ID; useAI?: boolean; onProgress?: (done: number, total: number, name: string) => void; signal?: AbortSignal },
): Promise<ImportResult> {
  const result: ImportResult = { created: [], skipped: [] };
  const total = files.length;
  for (let i = 0; i < total; i++) {
    const file = files[i];
    if (opts.signal?.aborted) {
      result.skipped.push(...files.slice(i).map((f) => ({ name: f.name, reason: IMPORT_CANCELLED })));
      break;
    }
    opts.onProgress?.(i, total, file.name);
    try {
      const out = await importOne(file, { folderId: opts.folderId, useAI: opts.useAI, signal: opts.signal, report: (name) => opts.onProgress?.(i, total, name) });
      result.created.push(...out.created);
      result.skipped.push(...out.skipped);
    } catch (err) {
      result.skipped.push({ name: file.name, reason: reasonFor(err) });
    }
  }
  opts.onProgress?.(total, total, '');
  return result;
}
