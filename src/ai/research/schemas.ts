/**
 * Structured-output schemas for the pipeline's JSON steps, and the normalisers that turn
 * the model's answers into safe app data. Schemas stay simple (no numeric or length limits,
 * no optional fields, no recursion) as structured outputs require; counts and lengths are
 * enforced here in code instead.
 */
import { z } from 'zod';
import { getTemplate } from '@/lib/templates';
import { truncate } from '@/lib/utils';
import type { AgentBrief, OutlineItem, ResearchPlan, ResearchRequest } from '@/types';

/* ───────────────────────── Plan ───────────────────────── */

export const planSchema = z.object({
  title: z.string().describe('Specific, informative document title, under 70 characters, no trailing full stop.'),
  subtitle: z.string().describe('One line, under 120 characters: what the reader will learn.'),
  emoji: z.string().describe('A single emoji that fits the topic.'),
  objective: z.string().describe('One or two sentences: the question the document answers, and for whom.'),
  agents: z
    .array(
      z.object({
        name: z.string().describe('Short persona name, e.g. "Market Analyst".'),
        role: z.string().describe('One line describing the role.'),
        focus: z.string().describe('The sub-question this agent owns.'),
        instructions: z.string().describe('What to find, which figures to collect (unit, period, geography) and which sources to trust.'),
        queries: z.array(z.string()).describe('2-4 seed web searches, 3-8 words each.'),
      }),
    )
    .describe('Exactly the number of agent briefs requested, with distinct, non-overlapping angles.'),
  outline: z
    .array(
      z.object({
        heading: z.string().describe('Short section heading (2-7 words).'),
        purpose: z.string().describe('What the section establishes for the reader.'),
        visuals: z.array(z.string()).describe('Visual blocks the section could use when the data exists, e.g. "chart: line of sales 2015-2025". Empty when none fit.'),
      }),
    )
    .describe('4-9 sections in reading order.'),
  dataWishlist: z.array(z.string()).describe('Specific figures or series worth finding and charting (measure, unit, period, geography).'),
});
export type PlanOutput = z.output<typeof planSchema>;

/* ───────────────────────── Review ───────────────────────── */

export const repairSchema = z.object({
  body: z
    .string()
    .describe('The corrected block body (JSON text, or Mermaid source for mermaid) without code fences. Empty string if it cannot be fixed without inventing data.'),
});

export const factCheckSchema = z.object({
  assessment: z.string().describe('One or two sentences on how well the draft matches the findings.'),
  edits: z
    .array(
      z.object({
        find: z.string().describe('Exact text copied from the draft, long enough to be unique (at most about 300 characters).'),
        replace: z.string().describe('The corrected text (empty string to delete).'),
        reason: z.string().describe('Short reason, e.g. "Findings say 41%, not 45% [3]".'),
      }),
    )
    .describe('Precise corrections. Empty when everything is supported.'),
});
export type FactCheckEdit = z.output<typeof factCheckSchema>['edits'][number];

/* ───────────────────────── Finalize ───────────────────────── */

const metadataShape = {
  title: z.string().describe('Specific, informative title under 70 characters, no trailing full stop.'),
  subtitle: z.string().describe('One line under 120 characters.'),
  emoji: z.string().describe('A single emoji.'),
  summary: z.string().describe('2-3 sentences stating the main conclusions with the key figures.'),
  takeaways: z.array(z.string()).describe('3-6 standalone, one-sentence takeaways with specific facts or recommendations.'),
  tags: z.array(z.string()).describe('3-6 short lowercase tags.'),
};

export const metadataSchema = z.object(metadataShape);

export const placementSchema = z.object({
  action: z.enum(['existing', 'new']).describe('"existing" to file into an existing folder, "new" to create a new folder path.'),
  folderId: z
    .string()
    .describe('For "existing": the id of the folder to file into. For "new": the id of the existing folder to create the new path inside, or "root" for the top level.'),
  newPath: z.array(z.string()).describe('For "new": 1-3 folder names, outermost first. Empty for "existing".'),
  newEmojis: z.array(z.string()).describe('For "new": one emoji per new folder name. Empty for "existing".'),
  reason: z.string().describe('One short sentence explaining the choice.'),
});
export type PlacementChoice = z.output<typeof placementSchema>;

export const metadataWithPlacementSchema = z.object({ ...metadataShape, placement: placementSchema });

export type DocMetadata = z.output<typeof metadataSchema>;

export const summaryUpdateSchema = z.object({
  summary: z.string().describe('2-3 sentences covering the whole document, including the new sections.'),
  takeaways: z.array(z.string()).describe('3-6 takeaways for the whole document.'),
  newTags: z.array(z.string()).describe('0-2 additional lowercase tags for topics the new sections add.'),
});
export type SummaryUpdate = z.output<typeof summaryUpdateSchema>;

/* ───────────────────────── Normalisers ───────────────────────── */

/** Collapse whitespace to a single line of at most `max` characters. */
export const oneLine = (s: string | undefined, max: number) => truncate((s ?? '').replace(/\s+/g, ' ').trim(), max);

/** A clean title: no wrapping quotes, no trailing full stop, no Markdown heading marks. */
export function cleanTitle(s: string | undefined): string {
  return oneLine(s, 120)
    .replace(/^#+\s*/, '')
    .replace(/^["'“‘]+|["'”’]+$/g, '')
    .replace(/(?<!\.)\.$/, '')
    .trim();
}

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/** The first emoji of `s`, or `fallback` when there is none. */
export function normalizeEmoji(s: string | undefined, fallback: string): string {
  const text = (s ?? '').trim();
  if (!text) return fallback;
  const first =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)][0]?.segment
      : [...text][0];
  return first && PICTOGRAPHIC.test(first) ? first : fallback;
}

/** Lowercase, trimmed, de-duplicated tags without "#", at most `max`. */
export function normalizeTags(tags: string[], max = 6): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.toLowerCase().replace(/^#+/, '').replace(/[\s_]+/g, ' ').trim().slice(0, 32).trim();
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

/** Trimmed one-line items without list markers, at most `max`. */
export function normalizeList(items: string[], max: number, maxLength = 400): string[] {
  return items
    .map((s) => oneLine(s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''), maxLength))
    .filter(Boolean)
    .slice(0, max);
}

/** Longest folder name the app lets a person type (composer, folder editor). */
const FOLDER_NAME_MAX = 80;
/** AI-created folders get names like a person's: "Energy", "Electric Vehicles". */
const AI_FOLDER_NAME_MAX = 32;

/** Cut `s` to at most `max` characters at a word boundary (mid-word only for one long word). No ellipsis. */
function clipWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space >= 3 ? cut.slice(0, space) : s.slice(0, max)).trim();
}

/** A folder name a person typed: one line, no slashes (they separate paths), at most 80 characters. */
export function cleanFolderName(s: string): string {
  return clipWords(s.replace(/[\\/]+/g, ' ').replace(/\s+/g, ' ').trim(), FOLDER_NAME_MAX);
}

/** Words a name must not end on once it has been shortened ("Policy and", "Costs of"). */
const DANGLING = /\s+(?:and|or|of|for|the|in|on|at|to|by|with|from|vs\.?|versus|a|an|&|\+|[-–—])$/i;

/**
 * A folder name Claude proposed, kept short and general like one a person would make: no
 * quotes, leading emoji (folders have their own) or trailing punctuation. A long name loses
 * its subtitle (after a colon, bracket or dash), then is cut at a word boundary without a
 * dangling "and" or "of", and never with an ellipsis.
 */
export function shortFolderName(s: string): string {
  let name = cleanFolderName(s)
    .replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '')
    .replace(/^["'“‘«]+|["'”’»]+$/g, '')
    .replace(/[\s.,;:!?…\-–—]+$/u, '')
    .trim();
  if (name.length <= AI_FOLDER_NAME_MAX) return name;
  const head = name.split(/\s*[:|(]\s*|\s+[-–—]\s+/)[0]?.trim() ?? '';
  if (head.length >= 3) name = head;
  name = clipWords(name, AI_FOLDER_NAME_MAX);
  for (let prev = ''; prev !== name; ) {
    prev = name;
    name = name.replace(DANGLING, '').replace(/[\s,;:]+$/, '');
  }
  return name;
}

function uniqueName(name: string, taken: Set<string>): string {
  let candidate = name;
  for (let i = 2; taken.has(candidate.toLowerCase()); i++) candidate = `${name} ${i}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Turn the planner's answer into a ResearchPlan with exactly `req.agents` briefs (ids a1…aN).
 * Missing briefs are filled from outline sections so every requested agent has work.
 */
export function normalizePlan(raw: PlanOutput, req: ResearchRequest): ResearchPlan {
  const template = getTemplate(req.templateId);
  const topic = oneLine(req.topic, 300);
  const outline: OutlineItem[] = raw.outline
    .map((o) => ({ heading: cleanTitle(o.heading), purpose: oneLine(o.purpose, 300), visuals: normalizeList(o.visuals, 4, 160) }))
    .filter((o) => o.heading)
    .slice(0, 12);
  if (!outline.length) {
    const sections = template.sections.length ? template.sections : ['Overview', 'Key findings', 'Implications'];
    outline.push(...sections.map((heading) => ({ heading, purpose: heading, visuals: [] })));
  }

  const wanted = Math.max(1, Math.min(12, Math.round(req.agents)));
  const taken = new Set<string>();
  const agents: AgentBrief[] = raw.agents
    .filter((a) => a.focus.trim() || a.name.trim())
    .slice(0, wanted)
    .map((a, i) => ({
      id: `a${i + 1}`,
      name: uniqueName(oneLine(a.name, 40) || `Researcher ${i + 1}`, taken),
      role: oneLine(a.role, 160),
      focus: oneLine(a.focus || a.name, 300),
      instructions: a.instructions.trim().slice(0, 4000),
      queries: seedQueries(a.queries, topic, a.focus),
    }));
  for (let i = agents.length; i < wanted; i++) {
    const section = outline[i % outline.length];
    agents.push({
      id: `a${i + 1}`,
      name: uniqueName(`${truncate(section.heading, 28)} Researcher`, taken),
      role: `Researches “${section.heading}”`,
      focus: `${section.heading}: ${section.purpose}`,
      instructions: `Find the key facts, figures (with units, dates and who measured them) and expert views on “${section.heading}” for this topic. Prefer primary and recent sources.`,
      queries: seedQueries([], topic, section.heading),
    });
  }

  return {
    title: cleanTitle(raw.title) || truncate(topic, 70),
    subtitle: oneLine(raw.subtitle, 160),
    emoji: normalizeEmoji(raw.emoji, template.emoji),
    objective: oneLine(raw.objective, 500),
    agents,
    outline,
    dataWishlist: normalizeList(raw.dataWishlist, 12, 200),
  };
}

function seedQueries(queries: string[], topic: string, focus: string): string[] {
  const out = normalizeList(queries, 4, 120).filter((q, i, all) => all.findIndex((x) => x.toLowerCase() === q.toLowerCase()) === i);
  const fallbacks = [truncate(topic, 100), truncate(`${topic} ${focus}`, 120)];
  for (const q of fallbacks) if (out.length < 2 && q.trim() && !out.includes(q)) out.push(q);
  return out;
}
