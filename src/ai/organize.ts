/**
 * The AI organiser: Claude proposes a tidy folder structure for part of the library. The
 * plan is only a proposal: the review screen previews it and applyOrganizePlan applies it.
 */
import { db } from '@/db/db';
import { oneLine } from '@/ai/research/schemas';
import type { Doc, Folder, ID, OrganizePlan } from '@/types';
import { callStructured } from './call';
import { runEnrichment, type DocMetaChange } from './features/enrich/run';
import { buildAliases, compactDocLine, docLine, folderLines, pathLabels, type Aliases } from './features/organize/listing';
import { normalizePlan } from './features/organize/normalize';
import {
  FILING_SYSTEM,
  filingBatchText,
  filingSchema,
  filingStructureText,
  ORGANIZE_SYSTEM,
  organizeSchema,
  organizeUserContent,
  STRUCTURE_SYSTEM,
  structureSchema,
  structureUserContent,
} from './features/organize/prompts';
import { docMoves, RefResolver, structureListing, structurePlan } from './features/organize/refs';
import { buildWorkspace, type Workspace } from './features/organize/workspace';
import { cappedEffort, utilityModel } from './features/shared/config';
import { mapPool } from './features/shared/pool';
import { plural } from './features/shared/text';

export interface OrganizeScope {
  /** Folder to organise (ROOT_ID = the whole library). */
  folderId: ID;
  /** Include everything below the folder (default true). */
  deep?: boolean;
  /** Optional user guidance, e.g. "group by client", "max 2 levels". */
  instructions?: string;
  /** "Organise these": only these documents may move (folderId then only names the place). */
  docIds?: ID[];
  /** "Organise these": only these folders may be renamed, moved or removed. */
  folderIds?: ID[];
}

type Progress = (message: string) => void;
interface Library {
  folders: Folder[];
  docs: Doc[];
}
interface Draft {
  plan: OrganizePlan;
  warnings: string[];
}

export type { DocMetaChange };

export interface OrganizeProposal {
  plan: OrganizePlan;
  warnings: string[];
  /**
   * Summaries, tags and titles Claude wrote for documents that had none, so it knew what
   * they were about. Not saved yet: applyOrganizePlan saves them with the plan (and Undo
   * takes them back), so cancelling the review leaves every document as it was.
   */
  metadata: DocMetaChange[];
}

/** Above this many documents the plan is made in two stages. */
const SINGLE_STAGE_DOCS = 120;
/** At most this many documents in the compact listing of the first stage. */
const COMPACT_LIMIT = 3000;
const FILING_BATCH = 60;
const PARALLEL_FILING = 3;

const emptyPlan = (summary: string): OrganizePlan => ({
  summary,
  newFolders: [],
  folderMoves: [],
  folderRenames: [],
  docMoves: [],
  deleteEmptyFolderIds: [],
});

async function readLibrary(): Promise<Library> {
  return { folders: await db.folders.toArray(), docs: await db.docs.toArray() };
}

function unmatchedWarning(n: number): string[] {
  return n ? [`Skipped ${plural(n, 'suggestion')} that didn’t match anything in your library.`] : [];
}

function context(ws: Workspace, lib: Library): { aliases: Aliases; refs: RefResolver; folders: string[] } {
  const aliases = buildAliases(ws);
  const refs = new RefResolver(ws, aliases, pathLabels(lib.folders.filter((f) => !f.deletedAt)));
  return { aliases, refs, folders: folderLines(ws, aliases, lib.folders, lib.docs) };
}

async function planInOneGo(ws: Workspace, scope: OrganizeScope, lib: Library, signal: AbortSignal | undefined, progress: Progress): Promise<Draft> {
  progress('Designing a tidy structure…');
  const { aliases, refs, folders } = context(ws, lib);
  const { data } = await callStructured({
    kind: 'organize',
    model: utilityModel(),
    effort: cappedEffort('high'),
    maxTokens: 32000,
    system: ORGANIZE_SYSTEM,
    messages: [
      {
        role: 'user',
        content: organizeUserContent(
          { scope: ws.label, instructions: scope.instructions, folders, docs: ws.docs.map((d) => docLine(d, aliases)) },
          new Date(),
        ),
      },
    ],
    schema: organizeSchema,
    schemaName: 'organize_plan',
    signal,
  });
  const plan = structurePlan(data, refs, ws.rootRef);
  plan.docMoves = docMoves(data.moveDocs, refs);
  return { plan, warnings: unmatchedWarning(refs.unresolved) };
}

/** Large libraries: design the folders from a compact listing, then file documents in batches. */
async function planInStages(ws: Workspace, scope: OrganizeScope, lib: Library, signal: AbortSignal | undefined, progress: Progress): Promise<Draft> {
  progress('Designing the folder structure…');
  const { aliases, refs, folders } = context(ws, lib);
  const listed = ws.docs.slice(0, COMPACT_LIMIT);
  const { data: structure } = await callStructured({
    kind: 'organize',
    model: utilityModel(),
    effort: cappedEffort('high'),
    maxTokens: 32000,
    system: STRUCTURE_SYSTEM,
    messages: [
      {
        role: 'user',
        content: structureUserContent(
          {
            scope: ws.label,
            instructions: scope.instructions,
            folders,
            docs: listed.map((d) => compactDocLine(d, aliases)),
            omitted: ws.docs.length - listed.length,
          },
          new Date(),
        ),
      },
    ],
    schema: structureSchema,
    schemaName: 'organize_structure',
    signal,
  });
  const plan = structurePlan(structure, refs, ws.rootRef);
  const purposes = new Map(
    structure.newFolders.flatMap((n): [string, string][] => {
      const ref = refs.newRef(n.key);
      return ref && n.purpose.trim() ? [[ref, oneLine(n.purpose, 120)]] : [];
    }),
  );
  const structureText = filingStructureText(ws.label, scope.instructions, structureListing(plan, ws, aliases, refs, purposes), new Date());

  const batches: Doc[][] = [];
  for (let i = 0; i < ws.docs.length; i += FILING_BATCH) batches.push(ws.docs.slice(i, i + FILING_BATCH));
  let filed = 0;
  progress(`Filing documents (0 of ${ws.docs.length})…`);
  const file = async (batch: Doc[]) => {
    const { data } = await callStructured({
      kind: 'organize',
      model: utilityModel(),
      effort: cappedEffort('medium'),
      maxTokens: 16000,
      system: FILING_SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            // The same for every batch: cached after the first one.
            { type: 'text', text: structureText, cache_control: { type: 'ephemeral' } },
            { type: 'text', text: filingBatchText(batch.map((d) => docLine(d, aliases))) },
          ],
        },
      ],
      schema: filingSchema,
      schemaName: 'organize_filing',
      signal,
    });
    filed += batch.length;
    progress(`Filing documents (${filed} of ${ws.docs.length})…`);
    return data.placements;
  };
  // The first batch writes the prompt cache that the others then read.
  const first = await file(batches[0]);
  const placements = [first, ...(await mapPool(batches.slice(1), PARALLEL_FILING, file))].flat();
  plan.docMoves = docMoves(placements, refs);

  const placed = new Set(placements.map((p) => refs.doc(p.doc)));
  const missed = ws.docs.filter((d) => !placed.has(d.id)).length;
  const warnings = unmatchedWarning(refs.unresolved);
  if (missed) warnings.push(`${plural(missed, 'document')} stayed where ${missed === 1 ? 'it was' : 'they were'} because Claude didn’t place ${missed === 1 ? 'it' : 'them'}.`);
  return { plan, warnings };
}

/**
 * Ask Claude (utility model, structured output) for a tidy folder structure for the docs
 * and folders in scope. Missing summaries/tags are generated first (enrichDocs) so the
 * model knows what each document is about. The plan is normalised and validated against
 * the current library before it is returned. Large scopes (over 120 documents) are planned
 * in two stages: the structure first, then documents filed into it in batches.
 */
export async function proposeOrganization(
  scope: OrganizeScope,
  opts?: { signal?: AbortSignal; onProgress?: (message: string) => void },
): Promise<OrganizeProposal> {
  const signal = opts?.signal;
  const progress: Progress = (message) => opts?.onProgress?.(message);
  progress('Looking through your library…');
  let lib = await readLibrary();
  let ws = buildWorkspace(scope, lib.folders, lib.docs);
  if (!ws) throw new Error('This folder no longer exists. Pick another folder to organise.');
  if (!ws.docs.length && !ws.editable.size) return { plan: emptyPlan('There’s nothing here to organise yet.'), warnings: [], metadata: [] };

  // Claude needs to know what each document is about: summarise the ones that have no summary.
  // The summaries are only kept in memory here; they're saved if (and when) the plan is applied.
  const warnings: string[] = [];
  let metadata: DocMetaChange[] = [];
  const unsummarised = ws.docs.filter((d) => !d.summary?.trim()).map((d) => d.id);
  if (unsummarised.length) {
    const outcome = await runEnrichment(unsummarised, {
      signal,
      save: false,
      onProgress: (done, total) => progress(`Summarising documents (${done} of ${total})…`),
    });
    if (outcome.failed)
      warnings.push(`Couldn’t summarise ${plural(outcome.failed, 'document')}, so Claude went by ${outcome.failed === 1 ? 'its' : 'their'} title and opening text.`);
    if (outcome.changes.length) {
      metadata = outcome.changes;
      const patches = new Map(metadata.map((c) => [c.id, c.patch]));
      lib = { folders: lib.folders, docs: lib.docs.map((d) => (patches.has(d.id) ? { ...d, ...patches.get(d.id) } : d)) };
      ws = buildWorkspace(scope, lib.folders, lib.docs) ?? ws;
    }
  }

  const draft = ws.docs.length > SINGLE_STAGE_DOCS ? await planInStages(ws, scope, lib, signal, progress) : await planInOneGo(ws, scope, lib, signal, progress);
  progress('Checking the plan…');
  // Folders the plan leaves empty are offered for removal (the review screen can keep them).
  const { plan, warnings: checks } = normalizePlan(draft.plan, lib.folders, lib.docs, { removeEmptied: ws.editable });
  return { plan, warnings: [...warnings, ...draft.warnings, ...checks], metadata };
}
