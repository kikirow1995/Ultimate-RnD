/**
 * Fill in missing document metadata in batches (one structured call per batch of up to
 * eight documents, a few batches at a time). Only empty or placeholder fields are filled
 * unless `overwrite` is set; tags are always merged with the ones a document has.
 */
import { callStructured } from '@/ai/call';
import { describeError, isAbortError } from '@/ai/client';
import { readLibrary } from '@/ai/research/placement';
import { cleanTitle, normalizeEmoji, normalizeList, normalizeTags, oneLine } from '@/ai/research/schemas';
import { db } from '@/db/db';
import { updateDoc } from '@/db/repo';
import type { Doc, ID } from '@/types';
import { utilityModel } from '../shared/config';
import { mapPool } from '../shared/pool';
import { plainText } from '../shared/text';
import { ENRICH_SYSTEM, enrichSchema, enrichUserContent, type EnrichEntry, type EnrichInput } from './prompt';
import { isGenericTitle, isPlaceholderEmoji } from './titles';

const BATCH_SIZE = 8;
const PARALLEL_BATCHES = 3;
const TEXT_CHARS = 1500;
/** Documents shorter than this have too little text to describe. */
const MIN_TEXT_CHARS = 40;
/** Takeaways only for documents at least this long. */
const TAKEAWAY_WORDS = 400;
const MAX_NEW_TAGS = 5;
const MAX_TAGS = 10;

export interface EnrichOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  overwrite?: boolean;
  /**
   * false: work the metadata out but don't save it; it comes back as `changes` (the organiser
   * saves it only if its plan is applied, so Undo can take it back). Default true.
   */
  save?: boolean;
}

/** Metadata Claude worked out for a document, and what those fields held when it read them. */
export interface DocMetaChange {
  id: ID;
  patch: Partial<Doc>;
  before: Partial<Doc>;
}

export interface EnrichOutcome {
  /** Documents that got new metadata (or would have, when not saving). */
  updated: number;
  /** Documents in batches that failed. */
  failed: number;
  /** The first error from a failed batch. */
  error?: unknown;
  /** With `save: false`: the metadata that would have been saved. */
  changes: DocMetaChange[];
}

/** Errors that would hit every batch the same way: stop instead of trying the rest. */
const STOP_KINDS = new Set(['no_key', 'auth', 'permission', 'billing', 'plan_limit', 'not_found', 'storage', 'aborted']);

const wantsTakeaways = (doc: Doc, text: string) => (doc.wordCount ?? text.split(/\s+/).length) >= TAKEAWAY_WORDS;

function needsWork(doc: Doc, overwrite: boolean, text: string): boolean {
  if (text.length < MIN_TEXT_CHARS) return false;
  if (overwrite) return true;
  return (
    isGenericTitle(doc.title) ||
    isPlaceholderEmoji(doc.emoji) ||
    !doc.subtitle?.trim() ||
    !doc.summary?.trim() ||
    !doc.tags.length ||
    (wantsTakeaways(doc, text) && !doc.takeaways?.length)
  );
}

/** The changes an entry makes to a document (re-read just before saving). */
export function enrichPatch(doc: Doc, entry: EnrichEntry, opts: { overwrite: boolean; wantTakeaways: boolean }): Partial<Doc> {
  const { overwrite } = opts;
  const patch: Partial<Doc> = {};
  const title = cleanTitle(entry.title).slice(0, 90).trim();
  if (title && !isGenericTitle(title) && (overwrite || isGenericTitle(doc.title))) patch.title = title;
  const emoji = normalizeEmoji(entry.emoji, '');
  if (emoji && (overwrite || isPlaceholderEmoji(doc.emoji))) patch.emoji = emoji;
  const subtitle = oneLine(entry.subtitle, 140);
  if (subtitle && (overwrite || !doc.subtitle?.trim())) patch.subtitle = subtitle;
  const summary = oneLine(entry.summary, 700);
  if (summary && (overwrite || !doc.summary?.trim())) patch.summary = summary;
  const fresh = normalizeTags(entry.tags, MAX_NEW_TAGS).filter((t) => !doc.tags.includes(t));
  if (fresh.length) patch.tags = normalizeTags([...doc.tags, ...fresh], Math.max(MAX_TAGS, doc.tags.length));
  if (opts.wantTakeaways && (overwrite || !doc.takeaways?.length)) {
    const takeaways = normalizeList(entry.takeaways, 5, 300);
    if (takeaways.length) patch.takeaways = takeaways;
  }
  return patch;
}

async function enrichBatch(docs: Doc[], tags: readonly string[], opts: EnrichOptions, changes: DocMetaChange[]): Promise<number> {
  const inputs: (EnrichInput & { doc: Doc })[] = docs.map((doc, i) => {
    const text = plainText(doc.content);
    return {
      doc,
      ref: `D${i + 1}`,
      title: doc.title,
      kind: doc.kind,
      tags: doc.tags,
      wantTakeaways: wantsTakeaways(doc, text),
      text: text.slice(0, TEXT_CHARS),
    };
  });
  const { data } = await callStructured({
    kind: 'finalize',
    model: utilityModel(),
    effort: 'low',
    maxTokens: 8000,
    system: ENRICH_SYSTEM,
    messages: [{ role: 'user', content: enrichUserContent(inputs, tags) }],
    schema: enrichSchema,
    schemaName: 'document_metadata',
    signal: opts.signal,
  });
  const entries = new Map(data.docs.map((e) => [e.ref.trim().toUpperCase(), e]));
  let updated = 0;
  for (const input of inputs) {
    const entry = entries.get(input.ref);
    if (!entry) continue;
    // The document may have changed while Claude was working: fill only what is still missing.
    const current = await db.docs.get(input.doc.id);
    if (!current || current.deletedAt) continue;
    const patch = enrichPatch(current, entry, { overwrite: !!opts.overwrite, wantTakeaways: input.wantTakeaways });
    if (!Object.keys(patch).length) continue;
    if (opts.save === false) {
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, current[k as keyof Doc]])) as Partial<Doc>;
      changes.push({ id: current.id, patch, before });
    } else await updateDoc(current.id, patch, { touch: false });
    updated++;
  }
  return updated;
}

/** Enrich documents; failed batches are counted rather than thrown unless they would all fail. */
export async function runEnrichment(docIds: ID[], opts: EnrichOptions = {}): Promise<EnrichOutcome> {
  const ids = [...new Set(docIds)];
  const docs = (await db.docs.bulkGet(ids)).filter((d): d is Doc => !!d && !d.deletedAt);
  const total = docs.length;
  const todo = docs.filter((d) => needsWork(d, !!opts.overwrite, plainText(d.content)));
  let done = total - todo.length;
  opts.onProgress?.(done, total);
  if (!todo.length) return { updated: 0, failed: 0, changes: [] };

  const batches: Doc[][] = [];
  for (let i = 0; i < todo.length; i += BATCH_SIZE) batches.push(todo.slice(i, i + BATCH_SIZE));
  const outcome: EnrichOutcome = { updated: 0, failed: 0, changes: [] };
  const { tags } = await readLibrary(false);
  await mapPool(batches, PARALLEL_BATCHES, async (batch) => {
    try {
      outcome.updated += await enrichBatch(batch, tags, opts, outcome.changes);
    } catch (err) {
      if (isAbortError(err) || opts.signal?.aborted || STOP_KINDS.has(describeError(err).kind)) throw err;
      outcome.failed += batch.length;
      outcome.error ??= err;
    }
    done += batch.length;
    opts.onProgress?.(done, total);
  });
  return outcome;
}
