/**
 * Ready-to-insert examples for the Markdown editor's "Insert" menu. Rich-block examples are
 * taken from the guide the AI writer follows (src/doc/guide.ts), so they are always valid
 * Research Markdown; callouts and a plain table are added by hand.
 */
import { RESEARCH_MARKDOWN_GUIDE } from '@/doc/guide';
import { isBlockLang, parseBlock, scanFencedBlocks, type BlockLang } from '@/doc/spec';

export type InsertKind = BlockLang | 'callout' | 'table';

export interface InsertTemplate {
  /** Stable key (a block language, or e.g. "chart-2" for a second chart example). */
  id: string;
  kind: InsertKind;
  label: string;
  /** Markdown to insert, fences included. */
  markdown: string;
}

const LABELS: Record<BlockLang, string> = {
  chart: 'Chart',
  stats: 'Key figures',
  timeline: 'Timeline',
  mermaid: 'Diagram',
  scorecard: 'Scorecard',
  proscons: 'Pros and cons',
  faq: 'FAQ',
  calculator: 'Calculator',
  flashcards: 'Flashcards',
  quiz: 'Quiz',
  datatable: 'Data table',
};

/** A name for a chart example from its "type" ("Line chart", "Donut chart"). */
function chartLabel(body: string): string {
  const type = /"type"\s*:\s*"(\w+)"/.exec(body)?.[1];
  if (!type) return LABELS.chart;
  const words = type.replace(/([A-Z])/g, ' $1').toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} chart`;
}

/** Every valid rich-block example in a guide, in the order it presents them. */
export function blockExamples(guide: string = RESEARCH_MARKDOWN_GUIDE): InsertTemplate[] {
  const out: InsertTemplate[] = [];
  const counts = new Map<string, number>();
  for (const b of scanFencedBlocks(guide)) {
    if (b.unterminated || !isBlockLang(b.lang)) continue;
    if (!parseBlock(b.lang, b.body).ok) continue;
    const count = (counts.get(b.lang) ?? 0) + 1;
    counts.set(b.lang, count);
    out.push({
      id: count === 1 ? b.lang : `${b.lang}-${count}`,
      kind: b.lang,
      label: b.lang === 'chart' ? chartLabel(b.body) : LABELS[b.lang],
      markdown: `\`\`\`${b.lang}\n${b.body.trim()}\n\`\`\``,
    });
  }
  return out;
}

const EXTRAS: InsertTemplate[] = [
  {
    id: 'callout',
    kind: 'callout',
    label: 'Callout',
    markdown: '> [!INSIGHT]\n> The single most important idea of this section.',
  },
  {
    id: 'table',
    kind: 'table',
    label: 'Table',
    markdown: '| Option | Cost | Notes |\n| --- | ---: | --- |\n| First | $10 | Short note |\n| Second | $25 | Short note |',
  },
];

let cached: InsertTemplate[] | null = null;

/** Everything the Insert menu offers: callout and table first, then every rich block. */
export function insertTemplates(): InsertTemplate[] {
  cached ??= [...EXTRAS, ...blockExamples()];
  return cached;
}
