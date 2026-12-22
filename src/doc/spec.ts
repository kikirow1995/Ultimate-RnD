/**
 * Research Markdown — the document format shared by the AI writer and the renderer.
 *
 * A document body is GitHub-flavoured Markdown plus:
 *   • numeric citations like [3] or [2, 5] that point at Doc.sources[].n
 *   • GitHub alert callouts:  > [!NOTE] / [!TIP] / [!INSIGHT] / [!IMPORTANT] / [!WARNING] / [!CAUTION]
 *   • math: $inline$ and $$display$$ (KaTeX)
 *   • fenced "rich blocks" whose info string is one of BLOCK_LANGS. All except `mermaid`
 *     contain a single JSON value validated by the zod schemas below.
 *
 * This module is the single source of truth: the renderer (src/doc) parses blocks with
 * `parseBlock`, and the research pipeline (src/ai) validates/repairs the writer's output
 * with `validateBlocks` and teaches the format with RESEARCH_MARKDOWN_GUIDE
 * (src/doc/guide.ts). See docs/RESEARCH_MARKDOWN.md for the human-readable version.
 */
import { z } from 'zod';
import { compileFormula } from './formula';

export const BLOCK_LANGS = [
  'chart',
  'stats',
  'timeline',
  'mermaid',
  'scorecard',
  'proscons',
  'faq',
  'calculator',
  'flashcards',
  'quiz',
  'datatable',
] as const;
export type BlockLang = (typeof BLOCK_LANGS)[number];

export const isBlockLang = (lang: string | undefined | null): lang is BlockLang =>
  !!lang && (BLOCK_LANGS as readonly string[]).includes(lang);

export const CALLOUT_TYPES = ['NOTE', 'TIP', 'INSIGHT', 'IMPORTANT', 'WARNING', 'CAUTION'] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

/* ───────────────────────── Shared pieces ───────────────────────── */

const num = z.number().finite();
const numOrNull = z.union([num, z.null()]);
/** Labels may arrive as numbers (years); normalise to strings. */
const label = z.union([z.string(), num]).transform((v) => String(v));
const text = z.string();

const chartBase = {
  title: text.optional(),
  subtitle: text.optional(),
  /** Unit suffix shown on axes and tooltips, e.g. "%", "bn", "GW". */
  unit: text.optional(),
  /** Prefix for values, e.g. "$" or "£". */
  valuePrefix: text.optional(),
  /** Decimal places for values (default: automatic). */
  decimals: z.number().int().min(0).max(6).optional(),
  /** Where the numbers come from, with citations, e.g. "IEA World Energy Outlook 2025 [4]". */
  source: text.optional(),
  /** Caveats, e.g. "2026 figures are forecasts." */
  note: text.optional(),
};

const numericSeries = z.object({ name: text, data: z.array(numOrNull) });

/* ───────────────────────── chart ───────────────────────── */

export const CARTESIAN_CHART_TYPES = ['bar', 'horizontalBar', 'stackedBar', 'line', 'area', 'stackedArea'] as const;
export const PART_CHART_TYPES = ['pie', 'donut', 'funnel', 'treemap'] as const;
export const CHART_TYPES = [...CARTESIAN_CHART_TYPES, ...PART_CHART_TYPES, 'scatter', 'radar', 'gauge', 'heatmap'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

const cartesianChart = z
  .object({
    type: z.enum(CARTESIAN_CHART_TYPES),
    ...chartBase,
    /** Category labels along the x axis (or y axis for horizontalBar). */
    x: z.array(label).min(1),
    series: z.array(numericSeries).min(1),
    xLabel: text.optional(),
    yLabel: text.optional(),
    smooth: z.boolean().optional(),
    /** A category or series name to emphasise. */
    highlight: text.optional(),
    yMin: num.optional(),
    yMax: num.optional(),
  })
  .superRefine((c, ctx) => {
    c.series.forEach((s, i) => {
      if (s.data.length !== c.x.length)
        ctx.addIssue({
          code: 'custom',
          path: ['series', i, 'data'],
          message: `series “${s.name}” has ${s.data.length} values but x has ${c.x.length} labels`,
        });
    });
  });

const partItem = z.object({
  name: label,
  value: num,
  /** treemap only: one level of children. */
  children: z.array(z.object({ name: label, value: num })).optional(),
});

const partChart = z.object({
  type: z.enum(PART_CHART_TYPES),
  ...chartBase,
  data: z.array(partItem).min(1),
});

const scatterPoint = z.union([
  z.tuple([num, num]).transform(([x, y]) => ({ x, y, label: undefined as string | undefined })),
  z.object({ x: num, y: num, label: text.optional() }),
]);

const scatterChart = z.object({
  type: z.literal('scatter'),
  ...chartBase,
  xLabel: text.optional(),
  yLabel: text.optional(),
  xUnit: text.optional(),
  series: z.array(z.object({ name: text, points: z.array(scatterPoint).min(1) })).min(1),
});

const radarChart = z
  .object({
    type: z.literal('radar'),
    ...chartBase,
    indicators: z.array(z.object({ name: label, max: num.optional() })).min(3),
    series: z.array(numericSeries).min(1),
  })
  .superRefine((c, ctx) => {
    c.series.forEach((s, i) => {
      if (s.data.length !== c.indicators.length)
        ctx.addIssue({
          code: 'custom',
          path: ['series', i, 'data'],
          message: `series “${s.name}” has ${s.data.length} values but there are ${c.indicators.length} indicators`,
        });
    });
  });

const gaugeChart = z.object({
  type: z.literal('gauge'),
  ...chartBase,
  value: num,
  min: num.optional(),
  max: num.optional(),
  label: text.optional(),
});

const heatmapChart = z
  .object({
    type: z.literal('heatmap'),
    ...chartBase,
    x: z.array(label).min(1),
    y: z.array(label).min(1),
    /** matrix[row][col]: rows follow `y`, columns follow `x`. */
    matrix: z.array(z.array(numOrNull)),
  })
  .superRefine((c, ctx) => {
    if (c.matrix.length !== c.y.length)
      ctx.addIssue({ code: 'custom', path: ['matrix'], message: `matrix has ${c.matrix.length} rows but y has ${c.y.length} labels` });
    c.matrix.forEach((row, i) => {
      if (row.length !== c.x.length)
        ctx.addIssue({ code: 'custom', path: ['matrix', i], message: `row ${i} has ${row.length} values but x has ${c.x.length} labels` });
    });
  });

export const chartSpec = z.union([cartesianChart, partChart, scatterChart, radarChart, gaugeChart, heatmapChart]);
export type ChartSpec = z.output<typeof chartSpec>;
export type CartesianChartSpec = z.output<typeof cartesianChart>;
export type PartChartSpec = z.output<typeof partChart>;
export type ScatterChartSpec = z.output<typeof scatterChart>;
export type RadarChartSpec = z.output<typeof radarChart>;
export type GaugeChartSpec = z.output<typeof gaugeChart>;
export type HeatmapChartSpec = z.output<typeof heatmapChart>;

/* ───────────────────────── stats ───────────────────────── */

const statItem = z.object({
  label: text,
  value: label,
  /** e.g. "+18% YoY" */
  change: text.optional(),
  trend: z.enum(['up', 'down', 'flat']).optional(),
  /** Is the change good or bad news? Drives colour (with an icon, never colour alone). */
  sentiment: z.enum(['positive', 'negative', 'neutral']).optional(),
  /** Small print, may contain citations. */
  note: text.optional(),
});

export const statsSpec = z.union([
  z.object({ title: text.optional(), items: z.array(statItem).min(1) }),
  z.array(statItem).min(1).transform((items) => ({ title: undefined as string | undefined, items })),
]);
export type StatsSpec = z.output<typeof statsSpec>;

/* ───────────────────────── timeline ───────────────────────── */

export const timelineSpec = z.object({
  title: text.optional(),
  items: z
    .array(
      z.object({
        date: label,
        title: text,
        description: text.optional(),
        tag: text.optional(),
        highlight: z.boolean().optional(),
      }),
    )
    .min(1),
});
export type TimelineSpec = z.output<typeof timelineSpec>;

/* ───────────────────────── scorecard ───────────────────────── */

export const scorecardSpec = z
  .object({
    title: text.optional(),
    criteria: z.array(label).min(1),
    options: z
      .array(
        z.object({
          name: text,
          scores: z.array(numOrNull),
          note: text.optional(),
          verdict: text.optional(),
        }),
      )
      .min(1),
    /** Top of the scale (default 10). */
    max: num.optional(),
    /** Optional weight per criterion for a weighted total. */
    weights: z.array(num).optional(),
    /** false when lower scores are better (default true). */
    higherIsBetter: z.boolean().optional(),
    source: text.optional(),
  })
  .superRefine((s, ctx) => {
    s.options.forEach((o, i) => {
      if (o.scores.length !== s.criteria.length)
        ctx.addIssue({
          code: 'custom',
          path: ['options', i, 'scores'],
          message: `option “${o.name}” has ${o.scores.length} scores but there are ${s.criteria.length} criteria`,
        });
    });
    if (s.weights && s.weights.length !== s.criteria.length)
      ctx.addIssue({ code: 'custom', path: ['weights'], message: `weights has ${s.weights.length} values but there are ${s.criteria.length} criteria` });
  });
export type ScorecardSpec = z.output<typeof scorecardSpec>;

/* ───────────────────────── proscons ───────────────────────── */

const prosConsItem = z.object({
  name: text.optional(),
  pros: z.array(text),
  cons: z.array(text),
  verdict: text.optional(),
});

export const prosConsSpec = z.union([
  z.object({ title: text.optional(), items: z.array(prosConsItem).min(1) }),
  prosConsItem.extend({ title: text.optional() }).transform(({ title, ...item }) => ({ title, items: [item] })),
]);
export type ProsConsSpec = z.output<typeof prosConsSpec>;

/* ───────────────────────── faq ───────────────────────── */

export const faqSpec = z.object({
  title: text.optional(),
  /** `a` is Markdown (citations allowed). */
  items: z.array(z.object({ q: text, a: text })).min(1),
});
export type FaqSpec = z.output<typeof faqSpec>;

/* ───────────────────────── calculator ───────────────────────── */

const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'ids must be letters, digits and _ (not starting with a digit)');

export const calculatorSpec = z
  .object({
    title: text,
    description: text.optional(),
    inputs: z
      .array(
        z.object({
          id: identifier,
          label: text,
          value: num,
          min: num.optional(),
          max: num.optional(),
          step: num.optional(),
          unit: text.optional(),
          prefix: text.optional(),
          /** Slider when min and max are given, number field otherwise (default). */
          kind: z.enum(['slider', 'number']).optional(),
        }),
      )
      .min(1),
    outputs: z
      .array(
        z.object({
          /** Optional id so later outputs can use this result. */
          id: identifier.optional(),
          label: text,
          /** Arithmetic over input/output ids. See FORMULA_HELP. */
          formula: text,
          unit: text.optional(),
          prefix: text.optional(),
          decimals: z.number().int().min(0).max(6).optional(),
          highlight: z.boolean().optional(),
        }),
      )
      .min(1),
    note: text.optional(),
  })
  .superRefine((c, ctx) => {
    const ids = new Set<string>();
    c.inputs.forEach((i, idx) => {
      if (ids.has(i.id)) ctx.addIssue({ code: 'custom', path: ['inputs', idx, 'id'], message: `duplicate id “${i.id}”` });
      ids.add(i.id);
    });
    c.outputs.forEach((o, idx) => {
      if (o.id) {
        if (ids.has(o.id)) ctx.addIssue({ code: 'custom', path: ['outputs', idx, 'id'], message: `duplicate id “${o.id}”` });
        ids.add(o.id);
      }
    });
  });
export type CalculatorSpec = z.output<typeof calculatorSpec>;

/** The formula language understood by calculator blocks (implemented in src/doc/formula.ts). */
export const FORMULA_HELP =
  'numbers, the ids of inputs and of earlier outputs, + - * /, ^ (power), % (remainder, not percent: write rate / 100), ' +
  'parentheses, comparisons (< <= > >= == !=), and only these functions: min, max, round(x, digits?), floor, ceil, abs, sqrt, ' +
  'pow, log10, ln, exp, if(condition, then, else). There are no named constants (no pi) and no "? :".';

/* ───────────────────────── flashcards & quiz ───────────────────────── */

export const flashcardsSpec = z.object({
  title: text.optional(),
  cards: z.array(z.object({ front: text, back: text })).min(1),
});
export type FlashcardsSpec = z.output<typeof flashcardsSpec>;

export const quizSpec = z
  .object({
    title: text.optional(),
    questions: z
      .array(
        z.object({
          q: text,
          options: z.array(text).min(2).max(6),
          /** 0-based index of the correct option. */
          answer: z.number().int().min(0),
          explanation: text.optional(),
        }),
      )
      .min(1),
  })
  .superRefine((qz, ctx) => {
    qz.questions.forEach((q, i) => {
      if (q.answer >= q.options.length)
        ctx.addIssue({ code: 'custom', path: ['questions', i, 'answer'], message: `answer ${q.answer} is out of range for ${q.options.length} options` });
    });
  });
export type QuizSpec = z.output<typeof quizSpec>;

/* ───────────────────────── datatable ───────────────────────── */

export const datatableSpec = z
  .object({
    title: text.optional(),
    caption: text.optional(),
    columns: z
      .array(
        z.object({
          key: text,
          label: text,
          type: z.enum(['text', 'number', 'percent', 'currency', 'date']).optional(),
          unit: text.optional(),
          prefix: text.optional(),
          decimals: z.number().int().min(0).max(6).optional(),
          /** Draw an inline bar for numeric columns. */
          bar: z.boolean().optional(),
        }),
      )
      .min(1),
    rows: z.array(z.record(z.string(), z.union([z.string(), num, z.null()]))).min(1),
    source: text.optional(),
    sortBy: text.optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .superRefine((t, ctx) => {
    const keys = new Set(t.columns.map((c) => c.key));
    if (t.sortBy && !keys.has(t.sortBy)) ctx.addIssue({ code: 'custom', path: ['sortBy'], message: `sortBy “${t.sortBy}” is not a column key` });
  });
export type DatatableSpec = z.output<typeof datatableSpec>;

/* ───────────────────────── Registry & parsing ───────────────────────── */

export interface BlockSpecs {
  chart: ChartSpec;
  stats: StatsSpec;
  timeline: TimelineSpec;
  /** Raw Mermaid source. */
  mermaid: string;
  scorecard: ScorecardSpec;
  proscons: ProsConsSpec;
  faq: FaqSpec;
  calculator: CalculatorSpec;
  flashcards: FlashcardsSpec;
  quiz: QuizSpec;
  datatable: DatatableSpec;
}

const SCHEMAS: { [K in Exclude<BlockLang, 'mermaid'>]: z.ZodType<BlockSpecs[K]> } = {
  chart: chartSpec as z.ZodType<ChartSpec>,
  stats: statsSpec as z.ZodType<StatsSpec>,
  timeline: timelineSpec as z.ZodType<TimelineSpec>,
  scorecard: scorecardSpec as z.ZodType<ScorecardSpec>,
  proscons: prosConsSpec as z.ZodType<ProsConsSpec>,
  faq: faqSpec as z.ZodType<FaqSpec>,
  calculator: calculatorSpec as z.ZodType<CalculatorSpec>,
  flashcards: flashcardsSpec as z.ZodType<FlashcardsSpec>,
  quiz: quizSpec as z.ZodType<QuizSpec>,
  datatable: datatableSpec as z.ZodType<DatatableSpec>,
};

export type ParseResult<T> = { ok: true; spec: T } | { ok: false; error: string };

/**
 * Parse JSON leniently: accepts trailing commas and a wrapping ```json fence or
 * leading/trailing prose that sometimes slips in. Throws on anything else.
 */
export function parseJsonLoose(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch (first) {
    // Take the outermost {...} or [...] span.
    const start = trimmed.search(/[[{]/);
    const end = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
    let body = start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed;
    body = body.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(body);
    } catch {
      throw first;
    }
  }
}

type Issue = z.core.$ZodIssue;

/** A union only says "Invalid input"; the branch with the fewest problems says what is wrong and where. */
function flattenIssue(issue: Issue, base: PropertyKey[] = []): Issue[] {
  const path = [...base, ...issue.path];
  if (issue.code !== 'invalid_union' || !issue.errors.length) return [{ ...issue, path } as Issue];
  const closest = issue.errors.reduce((a, b) => (b.length < a.length ? b : a));
  return closest.flatMap((i) => flattenIssue(i, path));
}

function zodMessage(err: z.ZodError): string {
  return err.issues
    .flatMap((i) => flattenIssue(i))
    .slice(0, 6)
    .map((i) => `${i.path.length ? i.path.join('.') + ': ' : ''}${i.message}`)
    .join('; ');
}

/** Parse and validate the body of a rich block. */
export function parseBlock<K extends BlockLang>(lang: K, raw: string): ParseResult<BlockSpecs[K]> {
  if (lang === 'mermaid') {
    const src = raw.trim();
    return src ? { ok: true, spec: src as BlockSpecs[K] } : { ok: false, error: 'empty diagram' };
  }
  let value: unknown;
  try {
    value = parseJsonLoose(raw);
  } catch (e) {
    return { ok: false, error: `invalid JSON: ${(e as Error).message}` };
  }
  const schema = SCHEMAS[lang as Exclude<BlockLang, 'mermaid'>] as z.ZodType<BlockSpecs[K]>;
  const res = schema.safeParse(value);
  return res.success ? { ok: true, spec: res.data } : { ok: false, error: zodMessage(res.error) };
}

/** Most series a chart can show before its lines or bars can't be told apart. */
export const MAX_SERIES = 6;

/**
 * Problems a reader would run into although the block parses: a formula that doesn't compile,
 * table cells under a column that doesn't exist, more series than the palette can keep apart.
 */
function lintBlock(lang: BlockLang, spec: unknown): string[] {
  const problems: string[] = [];
  if (lang === 'calculator') {
    const c = spec as CalculatorSpec;
    const scope = c.inputs.map((i) => i.id);
    c.outputs.forEach((o, i) => {
      try {
        compileFormula(o.formula, scope);
      } catch (e) {
        problems.push(`outputs.${i}.formula: ${(e as Error).message}`);
      }
      if (o.id) scope.push(o.id);
    });
  } else if (lang === 'datatable') {
    const t = spec as DatatableSpec;
    const keys = new Set(t.columns.map((c) => c.key));
    const unknown = new Set(t.rows.flatMap((r) => Object.keys(r).filter((k) => !keys.has(k))));
    if (unknown.size) problems.push(`rows: ${[...unknown].slice(0, 5).map((k) => `“${k}”`).join(', ')} ${unknown.size === 1 ? 'is' : 'are'} not among the column keys (${[...keys].join(', ')})`);
  } else if (lang === 'chart') {
    const series = (spec as { series?: unknown[] }).series;
    if (series && series.length > MAX_SERIES) problems.push(`series: ${series.length} series can’t be told apart; keep the ${MAX_SERIES} most important or split the chart in two`);
  }
  return problems.slice(0, 6);
}

/**
 * parseBlock plus the checks above, for blocks Claude has just written: these can still be
 * mended. The renderer uses parseBlock alone, so a saved block never turns into an error card
 * over something it can still show.
 */
export function checkBlock<K extends BlockLang>(lang: K, raw: string): ParseResult<BlockSpecs[K]> {
  const parsed = parseBlock(lang, raw);
  if (!parsed.ok) return parsed;
  const problems = lintBlock(lang, parsed.spec);
  return problems.length ? { ok: false, error: problems.join('; ') } : parsed;
}

/* ───────────────────────── Scanning a document ───────────────────────── */

export interface FencedBlock {
  /** Info-string language (lower-cased), '' when absent. */
  lang: string;
  /** Text between the fences. */
  body: string;
  /** Character offsets of the whole block (opening fence to end of closing fence line). */
  start: number;
  end: number;
  /** True when the closing fence is missing (e.g. while streaming). */
  unterminated: boolean;
}

/** Find every fenced code block (``` or ~~~) in a Markdown string. */
export function scanFencedBlocks(markdown: string): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  const lines = markdown.split('\n');
  let offset = 0;
  let open: { char: string; len: number; lang: string; start: number; bodyStart: number } | null = null;
  for (const line of lines) {
    const lineEnd = offset + line.length; // index of '\n' (or end)
    if (!open) {
      const m = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
      if (m) open = { char: m[1][0], len: m[1].length, lang: m[2].toLowerCase(), start: offset, bodyStart: lineEnd + 1 };
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (m && m[1][0] === open.char && m[1].length >= open.len) {
        blocks.push({
          lang: open.lang,
          body: markdown.slice(open.bodyStart, offset).replace(/\n$/, ''),
          start: open.start,
          end: Math.min(lineEnd + 1, markdown.length),
          unterminated: false,
        });
        open = null;
      }
    }
    offset = lineEnd + 1;
  }
  if (open) {
    blocks.push({
      lang: open.lang,
      body: markdown.slice(Math.min(open.bodyStart, markdown.length)),
      start: open.start,
      end: markdown.length,
      unterminated: true,
    });
  }
  return blocks;
}

export interface BlockIssue {
  /** Index among all fenced blocks in the document. */
  index: number;
  lang: BlockLang;
  /** The block body as written. */
  raw: string;
  error: string;
  start: number;
  end: number;
}

/**
 * Validate every rich block in a document (JSON blocks only; Mermaid syntax is checked
 * asynchronously by validateMermaidBlocks in src/doc/blocks/mermaidValidate.ts).
 */
export function validateBlocks(markdown: string): BlockIssue[] {
  const issues: BlockIssue[] = [];
  scanFencedBlocks(markdown).forEach((b, index) => {
    if (!isBlockLang(b.lang) || b.lang === 'mermaid') return;
    const res = checkBlock(b.lang, b.body);
    if (!res.ok || b.unterminated)
      issues.push({
        index,
        lang: b.lang,
        raw: b.body,
        error: b.unterminated ? 'block is missing its closing fence' : (res as { error: string }).error,
        start: b.start,
        end: b.end,
      });
  });
  return issues;
}

/** Replace a block's body (keeps its fences). Used to splice in repaired JSON. */
export function replaceBlockBody(markdown: string, block: { start: number; end: number; lang: string }, body: string): string {
  return `${markdown.slice(0, block.start)}\`\`\`${block.lang}\n${body.trim()}\n\`\`\`\n${markdown.slice(block.end)}`;
}

/** Remove a block entirely (last resort when it cannot be repaired). */
export function removeBlock(markdown: string, block: { start: number; end: number }): string {
  return markdown.slice(0, block.start) + markdown.slice(block.end);
}

/* ───────────────────────── Citations ───────────────────────── */

/**
 * Matches citation groups like [3], [2, 5], [2,5,7] or [4-6] that are not Markdown link
 * text (not followed by "(" or "[") and not footnotes.
 */
export const CITATION_RE = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\](?![([:])/g;

/** Expand "2, 4-6" into [2, 4, 5, 6]. */
export function expandCitationGroup(group: string): number[] {
  const out: number[] = [];
  for (const part of group.split(',')) {
    const [a, b] = part.split(/[–-]/).map((s) => parseInt(s.trim(), 10));
    if (Number.isNaN(a)) continue;
    if (b !== undefined && !Number.isNaN(b) && b >= a && b - a < 50) for (let n = a; n <= b; n++) out.push(n);
    else out.push(a);
  }
  return out;
}

const JSON_STRING_RE = /"(?:[^"\\\n]|\\.)*"/g;
const PROSE_SKIP_RE = /\$\$[\s\S]*?\$\$|`[^`\n]+`/g;

/**
 * The stretches of a document where citations can appear: prose (without inline code or
 * display maths) and the JSON strings of rich blocks. Code blocks, Mermaid diagrams and
 * numeric JSON arrays ("data":[8,12,19] looks like a citation group) are left out.
 */
export function citableText(markdown: string): string[] {
  const parts: string[] = [];
  const prose = (text: string) => parts.push(text.replace(PROSE_SKIP_RE, ' '));
  let cursor = 0;
  for (const block of scanFencedBlocks(markdown)) {
    prose(markdown.slice(cursor, block.start));
    if (isBlockLang(block.lang) && block.lang !== 'mermaid') {
      for (const m of markdown.slice(block.start, block.end).matchAll(JSON_STRING_RE)) parts.push(m[0]);
    }
    cursor = block.end;
  }
  prose(markdown.slice(cursor));
  return parts;
}

/** All citation numbers used in a document (prose and the text inside rich blocks). */
export function citedNumbers(markdown: string): Set<number> {
  const set = new Set<number>();
  for (const text of citableText(markdown)) {
    for (const m of text.matchAll(CITATION_RE)) for (const n of expandCitationGroup(m[1])) set.add(n);
  }
  return set;
}
