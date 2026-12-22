/**
 * Turn a file the app cannot read natively (PDF) into a Research Markdown document by
 * sending it to Claude as a document content block.
 */
import { callClaude, callStructured, type Turn } from '@/ai/call';
import { isAbortError, RefusalError } from '@/ai/client';
import { isCutOff, resumable } from '@/ai/transport/blocks';
import { readLibrary } from '@/ai/research/placement';
import { cleanTitle, normalizeEmoji, normalizeTags, oneLine } from '@/ai/research/schemas';
import { liveModelInfo } from '@/lib/modelsLive';
import { CONTINUE_REQUEST, CONVERT_SYSTEM, convertRequest, TRUNCATED_NOTE } from './features/convert/prompt';
import { checkPdf, cleanBase64 } from './features/convert/pdf';
import { ENRICH_SYSTEM, enrichSchema, enrichUserContent } from './features/enrich/prompt';
import { isGenericTitle } from './features/enrich/titles';
import { repairInvalidBlocks } from './features/shared/blocks';
import { takeTitleHeading, tidyMarkdown, unwrapMarkdownFence } from './features/shared/cleanup';
import { cappedEffort, utilityModel } from './features/shared/config';
import { excerpt } from './features/shared/text';

/** Output per request (clamped to the model's limit); long files continue in more requests. */
const MAX_TOKENS = 128_000;
/** Extra requests after the first when the output is cut off by the length limit. */
const MAX_CONTINUATIONS = 3;
/** Plain text of the converted document shown to Claude when writing its catalogue entry. */
const META_CHARS = 4000;

export interface ConvertedFile {
  title: string;
  subtitle?: string;
  emoji?: string;
  summary?: string;
  tags: string[];
  content: string;
}

/**
 * Converts the whole file faithfully (more requests if the output is long), keeps rich
 * blocks valid, then writes a title, emoji, subtitle, summary and tags for it. Rejects with a
 * plain-English error when the file can't be sent (too big, too many pages, not a PDF), when
 * Claude declines or when nothing readable came back. The metadata step never fails the
 * conversion: it falls back to the file's own heading or name.
 */
export async function convertFileWithClaude(
  file: { name: string; mediaType: 'application/pdf'; base64: string },
  opts?: {
    signal?: AbortSignal;
    onText?: (delta: string) => void;
    /** Everything streamed so far is void: clear it (earlier, finished parts are sent again). */
    onRestart?: () => void;
  },
): Promise<ConvertedFile> {
  const { signal, onText, onRestart } = opts ?? {};
  if (file.mediaType !== 'application/pdf') throw new Error('Only PDF files can be converted with Claude.');
  const data = cleanBase64(file.base64);
  const model = utilityModel();
  checkPdf(data, liveModelInfo(model).contextWindow);

  const turns: Turn[] = [
    {
      role: 'user',
      content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data }, title: file.name },
        { type: 'text', text: convertRequest(file.name) },
      ],
    },
  ];
  const parts: string[] = [];
  let truncated = false;
  for (let pass = 0; pass <= MAX_CONTINUATIONS; pass++) {
    const result = await callClaude({
      kind: 'other',
      model,
      system: CONVERT_SYSTEM,
      messages: turns,
      maxTokens: MAX_TOKENS,
      effort: cappedEffort('medium'),
      signal,
      onText,
      onRestart: () => {
        onRestart?.();
        for (const part of parts) onText?.(part);
      },
    });
    if (result.refused) throw new RefusalError(result.refusalCategory, result.model);
    parts.push(result.text);
    truncated = isCutOff(result.stopReason);
    // Asking for more only helps when the reply was too long; a full context window stays full.
    const turn = result.stopReason === 'max_tokens' ? resumable(result.content) : [];
    if (!turn.length || pass === MAX_CONTINUATIONS) break;
    turns.push({ role: 'assistant', content: turn }, { role: 'user', content: CONTINUE_REQUEST });
  }

  const { body, heading } = takeTitleHeading(tidyMarkdown(unwrapMarkdownFence(parts.join(''))));
  const full = truncated ? `${body.trimEnd()}\n\n${TRUNCATED_NOTE}\n` : body;
  const content = tidyMarkdown((await repairInvalidBlocks(full, { kind: 'other', signal })).markdown);
  if (!content.trim() || content.trim() === TRUNCATED_NOTE) throw new Error('Claude couldn’t find any text in this PDF.');
  return { ...(await describeFile(content, heading, file.name, signal)), content };
}

/** "Quarterly_report-v2.pdf" → "Quarterly report-v2". */
function titleFromName(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || 'Imported PDF';
}

/** A catalogue entry for the converted file; falls back to its heading or file name. */
async function describeFile(content: string, heading: string | undefined, fileName: string, signal?: AbortSignal): Promise<Omit<ConvertedFile, 'content'>> {
  const fromHeading = cleanTitle(heading);
  const fallback = fromHeading && !isGenericTitle(fromHeading) ? fromHeading.slice(0, 90).trim() : titleFromName(fileName);
  try {
    const { tags } = await readLibrary(false);
    const { data } = await callStructured({
      kind: 'finalize',
      model: utilityModel(),
      effort: 'low',
      maxTokens: 4000,
      system: ENRICH_SYSTEM,
      messages: [
        {
          role: 'user',
          content: enrichUserContent([{ ref: 'D1', title: fallback, kind: 'imported', tags: [], wantTakeaways: false, text: excerpt(content, META_CHARS) }], tags),
        },
      ],
      schema: enrichSchema,
      schemaName: 'document_metadata',
      signal,
    });
    const entry = data.docs[0];
    if (!entry) return { title: fallback, tags: [] };
    const title = cleanTitle(entry.title).slice(0, 90).trim();
    const emoji = normalizeEmoji(entry.emoji, '');
    const subtitle = oneLine(entry.subtitle, 140);
    const summary = oneLine(entry.summary, 600);
    return {
      title: title && !isGenericTitle(title) ? title : fallback,
      ...(subtitle ? { subtitle } : {}),
      ...(emoji ? { emoji } : {}),
      ...(summary ? { summary } : {}),
      tags: normalizeTags(entry.tags, 5),
    };
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) throw err;
    return { title: fallback, tags: [] };
  }
}
